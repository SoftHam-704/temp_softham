/**
 * COFRE DA SENHA SMTP (F10e-3, spec §5.3): AES-256-GCM (`node:crypto`), chave do AMBIENTE do servidor (`SMTP_COFRE_CHAVE`),
 * nunca do banco. Formato do `bytea` (o que o CHECK `ck_parametros_senha_cifra` exige): `0x01` (versão) · IV 12 bytes ·
 * tag GCM 16 bytes · cifrado. O id do usuário E o schema do tenant entram como dado autenticado (AAD): a cifra de um usuário não decifra em outro,
 * e a de um tenant clonado para outro schema não abre (COFRE_ILEGIVEL).
 *
 * Sem chave (ou chave inválida) = 503 `COFRE_INDISPONIVEL`: NUNCA cai para texto plano. Nada aqui imprime senha nem chave.
 */
import { createCipheriv, createDecipheriv, randomBytes } from "crypto";
import type { Cx } from "../pedido.repositorio";
import { ErroPedido } from "../pedido.tipos";

const VERSAO = 1;
const TAM_IV = 12;
const TAM_TAG = 16;
export const NOME_DA_CHAVE = "SMTP_COFRE_CHAVE";

const indisponivel = (): ErroPedido =>
  new ErroPedido(
    "COFRE_INDISPONIVEL",
    "O cofre de senhas de e-mail não está configurado neste servidor. Avise o suporte; a senha não foi lida nem gravada.",
    503,
  );

/** 32 bytes em hexadecimal (64 caracteres) ou base64. Qualquer outra coisa = cofre indisponível. */
function chaveDoAmbiente(): Buffer {
  const bruto = (process.env[NOME_DA_CHAVE] ?? "").trim();
  if (bruto === "") throw indisponivel();
  const k = /^[0-9a-fA-F]{64}$/.test(bruto)
    ? Buffer.from(bruto, "hex")
    : Buffer.from(bruto, "base64");
  if (k.length !== 32) throw indisponivel();
  return k;
}

/** O schema vem do TOKEN (`req.user.schema`), sempre explícito: sem ele o cofre FALHA FECHADO (nunca um padrão silencioso). */
const aad = (userId: number, schema: string | undefined): Buffer => {
  if (typeof schema !== "string" || schema.trim() === "") throw indisponivel();
  return Buffer.from(`smtp:v1:${schema}:${userId}`);
};

export function cifrarSenha(
  senha: string,
  userId: number,
  schema: string | undefined,
): Buffer {
  if (senha === "") {
    throw new ErroPedido("ENTRADA_INVALIDA", "A senha está vazia.", 400);
  }
  const chave = chaveDoAmbiente();
  const iv = randomBytes(TAM_IV);
  const c = createCipheriv("aes-256-gcm", chave, iv, {
    authTagLength: TAM_TAG,
  });
  c.setAAD(aad(userId, schema));
  const dados = Buffer.concat([c.update(senha, "utf8"), c.final()]);
  return Buffer.concat([Buffer.from([VERSAO]), iv, c.getAuthTag(), dados]);
}

export function decifrarSenha(
  cifra: Buffer,
  userId: number,
  schema: string | undefined,
): string {
  const chave = chaveDoAmbiente();
  const ad = aad(userId, schema); // sem schema = falha fechado, ANTES de tentar abrir
  if (cifra.length < 1 + TAM_IV + TAM_TAG + 1 || cifra[0] !== VERSAO) {
    throw ilegivel();
  }
  try {
    const iv = cifra.subarray(1, 1 + TAM_IV);
    const tag = cifra.subarray(1 + TAM_IV, 1 + TAM_IV + TAM_TAG);
    const dados = cifra.subarray(1 + TAM_IV + TAM_TAG);
    const d = createDecipheriv("aes-256-gcm", chave, iv, {
      authTagLength: TAM_TAG,
    });
    d.setAAD(ad);
    d.setAuthTag(tag);
    return Buffer.concat([d.update(dados), d.final()]).toString("utf8");
  } catch {
    throw ilegivel();
  }
}

const ilegivel = (): ErroPedido =>
  new ErroPedido(
    "COFRE_ILEGIVEL",
    "A senha de e-mail guardada não pôde ser lida (chave do cofre trocada ou dado corrompido). Cadastre a senha de novo em Parâmetros.",
    503,
  );

/**
 * Grava a senha CIFRADA e zera a em claro no MESMO UPDATE (o CHECK `ck_parametros_senha_um_lugar` recusa as duas juntas).
 * Devolve `false` se o usuário não tem linha em `parametros`.
 */
export async function gravarSenhaCifrada(
  cx: Cx,
  userId: number,
  senha: string,
  schema: string | undefined,
): Promise<boolean> {
  const r = await cx.query(
    `UPDATE parametros SET par_emailsenha_cifra = $1, par_emailpassword = NULL WHERE par_usuario = $2`,
    [cifrarSenha(senha, userId, schema), userId],
  );
  return (r.rowCount ?? 0) > 0;
}

/**
 * Migração das senhas em claro (F10e-3, com «pode» do Hamilton; NÃO é chamada por nenhuma rota): cifra cada senha e zera a
 * coluna em claro no mesmo UPDATE; `''` (texto vazio) vale «sem senha» e vira NULL. Depois, o chamador roda
 * `VALIDATE CONSTRAINT ck_parametros_senha_um_lugar`. Devolve contagens, nunca a senha.
 */
export async function migrarSenhasEmClaro(
  cx: Cx,
  schema: string | undefined,
): Promise<{ cifradas: number; zeradas: number }> {
  const r = await cx.query(
    `SELECT par_id, par_usuario, par_emailpassword AS s FROM parametros
      WHERE par_emailpassword IS NOT NULL ORDER BY par_id`,
  );
  let cifradas = 0;
  let zeradas = 0;
  for (const l of r.rows as {
    par_id: number;
    par_usuario: number;
    s: string;
  }[]) {
    if (l.s.trim() === "") {
      await cx.query(
        `UPDATE parametros SET par_emailpassword = NULL WHERE par_id = $1`,
        [l.par_id],
      );
      zeradas++;
      continue;
    }
    await cx.query(
      `UPDATE parametros SET par_emailsenha_cifra = $1, par_emailpassword = NULL WHERE par_id = $2`,
      [cifrarSenha(l.s, l.par_usuario, schema), l.par_id],
    );
    cifradas++;
  }
  return { cifradas, zeradas };
}

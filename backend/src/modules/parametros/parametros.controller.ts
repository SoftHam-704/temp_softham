/**
 * PARÂMETROS — preferências operacionais por usuário.
 *
 * ── O RITO aplicado (Hamilton, 2026-08-30) ────────────────────────────────
 * Portado de `RepOne/backend/src/modules/parametros/`. Decisões dele nesta
 * rodada: **tudo junto** (preferências + SMTP + IMAP, como no V1) e **modo
 * gestão** (lista de usuários, o gestor escolhe quem editar). O recon está em
 * `corpus/referencia/prep-utilitarios-v1.md` §5.
 *
 * ── 🔴 A SENHA DE E-MAIL, e o que mudou ───────────────────────────────────
 * Medido no lab antes de escrever uma linha: **7 dos 8 usuários têm senha de
 * e-mail gravada em texto plano** — e o `GET /parametros` do V1 é
 * `requireLevel(GERENCIA)`, ou seja, qualquer gerente lê a senha do e-mail
 * pessoal de todos os outros.
 *
 * Hash não resolve: SMTP precisa da senha reversível para autenticar. O que
 * se corrige é **quem lê**:
 *
 *   · a senha NUNCA sai no GET — o payload traz `tem_senha: boolean`, que é
 *     o que a tela precisa saber para desenhar o campo;
 *   · no POST, campo de senha vazio PRESERVA a existente (a lei "EM BRANCO
 *     PRESERVA"). Trocar exige digitar.
 *
 * Sem isso, a tela de gestão do V1 vira um visualizador de senhas alheias.
 *
 * ── O key-value NÃO veio junto ────────────────────────────────────────────
 * A migration `052` do V1 acrescentou `par_chave`/`par_valor` na MESMA tabela,
 * para o WhatsApp guardar o número vinculado — dois propósitos sem relação na
 * mesma linha. Medido aqui: **0 linhas key-value neste tenant**. O acoplamento
 * é estrutural, não real; não herdamos.
 */
import { Request, Response } from "express";
import { colunaExiste } from "../../shared/catalogo";
import { db } from "../../shared/db";
import { levelOf, LEVEL } from "../../shared/roles";
import { cifrarSenha } from "../orders/envio/envio.cofre";
import { testarConexaoDoUsuario } from "../orders/envio/envio.service";
import { ErroPedido } from "../orders/pedido.tipos";

/**
 * As colunas do domínio — lista FECHADA, e `par_emailpassword` NÃO está aqui.
 *
 * A senha tem tratamento próprio: entra no UPDATE quando vem preenchida e
 * nunca sai no SELECT. Deixá-la nesta lista seria o suficiente para vazar no
 * primeiro `SELECT ${CAMPOS}`.
 */
const CAMPOS = [
  "par_id",
  "par_usuario",
  /* Interface e operação — os 9 `par_*` que o pedido de fato lê (raspa R2, item 5; ver `lib/pedido/preferencias.ts`) */
  "par_qtdenter",
  "par_fmtpesquisa",
  /* Regras de negócio e produtos */
  "par_itemduplicado",
  "par_usadecimais",
  "par_qtddecimais",
  "par_mostracodori",
  /* Processamento e logística */
  "par_iniciapedido",
  "par_tipofretepadrao",
  "par_pedidopadrao",
  "par_separalinhas",
  "par_baixa_xml_fecha",
  "par_obs_padrao",
  /* E-mail de envio (SMTP) — a SENHA fica de fora, de propósito */
  "par_emailserver",
  "par_email",
  "par_emailuser",
  "par_emailporta",
  "par_emailtls",
  "par_emailssl",
  "par_emailalternativo",
  /* Central de e-mails (IMAP) — a IRIS lê daqui */
  "par_email_central_ativo",
  "par_imap_server",
  "par_imap_porta",
  "par_imap_ssl",
] as const;

/**
 * 🔴 Os 11 parâmetros MORTOS (raspa R2, item 5): nem o V1 os lê (grep: só a ParametrosPage e o controller do V1). A tela os
 * mostrava e prometia um ajuste que ninguém obedecia. Saem da lista (nem lidos nem gravados): a coluna continua no banco
 * com o valor que tem — sem DDL, e «em branco preserva» vale também para o que a tela não mostra mais. Um corpo antigo que
 * ainda os mande é IGNORADO (não gera erro, não toca a coluna).
 */
export const PARAMETROS_MORTOS = [
  "par_ordemimpressao",
  "par_salvapedidoauto",
  "par_validapromocao",
  "par_zerapromo",
  "par_descontogrupo",
  "par_ordemped",
  "par_tipopesquisa",
  "par_telemkttipo",
  "par_solicitarconfemail",
  "par_mostraimpostos",
  "par_mostrapednovos",
] as const;

const EDITAVEIS = CAMPOS.filter((c) => c !== "par_id" && c !== "par_usuario");

/**
 * O domínio das colunas que o pedido obedece (V1 `ParametrosPage.tsx:67-74`). Valor fora dele = 400 com a frase pronta, antes
 * de tocar o banco (as colunas são `integer`/`char(1)`: o lixo viraria 500 genérico ou texto truncado).
 */
const DOMINIOS: Record<
  string,
  { rotulo: string; vale: (v: unknown) => boolean }
> = {
  par_qtdenter: {
    rotulo: "Enter avança (1 a 4)",
    vale: (v) => /^[1-4]$/.test(String(v).trim()),
  },
  par_qtddecimais: {
    rotulo: "Casas decimais (0 a 4)",
    vale: (v) => /^[0-4]$/.test(String(v).trim()),
  },
  par_pedidopadrao: {
    rotulo: "Modelo de impressão padrão",
    vale: (v) => /^[1-9]\d?$/.test(String(v).trim()),
  },
  par_fmtpesquisa: {
    rotulo: "Pesquisa de produto (C ou D)",
    vale: (v) => v === "C" || v === "D",
  },
  par_itemduplicado: { rotulo: "Item duplicado", vale: ehSimNao },
  par_usadecimais: { rotulo: "Usar decimais", vale: ehSimNao },
  par_mostracodori: { rotulo: "Mostrar código original", vale: ehSimNao },
  par_separalinhas: { rotulo: "Separar itens por grupo", vale: ehSimNao },
};

function ehSimNao(v: unknown): boolean {
  return v === "S" || v === "N";
}

/** Lança 400 se algum campo que o pedido obedece vier fora do domínio (puro: testável sem banco). */
export function validarDominios(body: Record<string, unknown>): void {
  for (const [col, d] of Object.entries(DOMINIOS)) {
    if (!(col in body)) continue;
    const v = body[col];
    if (
      v === null ||
      v === undefined ||
      (typeof v === "string" && v.trim() === "")
    )
      continue; // em branco preserva
    if (!d.vale(v)) {
      throw new ErroPedido(
        "ENTRADA_INVALIDA",
        `O valor de «${d.rotulo}» é inválido.`,
        400,
        { campos: [{ campo: col, mensagem: "Valor inválido." }] },
      );
    }
  }
}

/** Quem pode ver/editar os parâmetros de OUTRO usuário. */
function podeGerir(req: Request): boolean {
  return levelOf(req.user?.role) >= LEVEL.GERENCIA;
}

/** O alvo da operação: o `userId` da URL, ou o próprio usuário. */
/**
 * F10e-3 (parecer N-1): `par_emailsenha_cifra` existe só no schema de ENSAIO; no `softhamdev` (produção do V2) a tela de
 * Parâmetros tem de seguir EXATAMENTE como era antes da F10e-3. A sonda do catálogo escolhe o mundo, por schema.
 */
export const temCifraNoSchema = (req: Request): Promise<boolean> =>
  colunaExiste(db(req).query, "parametros", "par_emailsenha_cifra");

/** A expressão `tem_senha`: sem a coluna da cifra é a de SEMPRE; com ela, a senha pode estar em qualquer das duas. */
export const sqlTemSenha = (comCifra: boolean): string =>
  comCifra
    ? "(COALESCE(par_emailpassword, '') <> '' OR par_emailsenha_cifra IS NOT NULL)"
    : "(par_emailpassword IS NOT NULL AND par_emailpassword <> '')";

/**
 * As colunas que a SENHA preenchida acrescenta ao UPSERT. Sem a coluna da cifra (produção de hoje): grava `par_emailpassword`
 * como sempre gravou. Com ela: SÓ cifrada, e a em claro é zerada no mesmo comando (o CHECK recusa as duas juntas); sem chave
 * do cofre, `cifrarSenha` lança 503 `COFRE_INDISPONIVEL` antes de qualquer gravação.
 */
export function colunasDaSenha(
  comCifra: boolean,
  senha: string,
  usuario: number,
  schema: string | undefined,
): { cols: string[]; params: unknown[] } {
  if (!comCifra) return { cols: ["par_emailpassword"], params: [senha] };
  return {
    cols: ["par_emailsenha_cifra", "par_emailpassword"],
    params: [cifrarSenha(senha, usuario, schema), null],
  };
}

function alvo(req: Request): { id: number; proibido: boolean } {
  const meu = Number(req.user?.userId);
  const doUrl = req.params.userId ? Number(req.params.userId) : null;
  if (doUrl === null || doUrl === meu) return { id: meu, proibido: false };
  /* Ler o parâmetro de outra pessoa exige gerência — inclusive porque essas
     linhas carregam configuração de e-mail pessoal. */
  return { id: doUrl, proibido: !podeGerir(req) };
}

export async function listarUsuariosHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    if (!podeGerir(req)) {
      res.status(403).json({ success: false, message: "Acesso restrito." });
      return;
    }
    /* A lista de quem PODE ter parâmetro, não só de quem já tem: usuário sem
       linha ainda precisa aparecer para alguém configurá-lo. */
    /* A tabela é `user_nomes` (codigo/nome/sobrenome) — NÃO `usuarios`, que
       era o meu palpite e não existe neste schema. Conferido no banco antes
       de subir: o `tsc` não pega nome de tabela errado, só o runtime pega. */
    const r = await db(req).query(
      `SELECT u.codigo AS id,
              TRIM(COALESCE(u.nome, '') || ' ' || COALESCE(u.sobrenome, '')) AS nome_completo,
              COALESCE(NULLIF(TRIM(u.nome), ''), 'Usuário ' || u.codigo) AS nome,
              (p.par_id IS NOT NULL) AS configurado
         FROM user_nomes u
         LEFT JOIN parametros p ON p.par_usuario = u.codigo
        ORDER BY 3`,
    );
    res.json({ success: true, data: r.rows });
  } catch (error: any) {
    console.error(
      "❌ [PARAMETROS] usuarios: falha",
      error?.code ?? "sem código",
    );
    res.status(500).json({
      success: false,
      message: "Não foi possível concluir agora. Avise o suporte.",
    });
  }
}

export async function getParametrosHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const { id, proibido } = alvo(req);
    if (proibido) {
      res.status(403).json({ success: false, message: "Acesso restrito." });
      return;
    }

    const r = await db(req).query(
      `SELECT ${CAMPOS.join(", ")},
              ${sqlTemSenha(await temCifraNoSchema(req))} AS tem_senha
         FROM parametros WHERE par_usuario = $1`,
      [id],
    );

    if (r.rows.length === 0) {
      /* Usuário sem linha é situação real (nunca configurou): a tela abre nos
         padrões e o save cria. Não é erro. */
      res.json({ success: true, data: null, vazio: true, usuario: id });
      return;
    }
    res.json({ success: true, data: r.rows[0] });
  } catch (error: any) {
    console.error("❌ [PARAMETROS] get: falha", error?.code ?? "sem código");
    res.status(500).json({
      success: false,
      message: "Não foi possível concluir agora. Avise o suporte.",
    });
  }
}

export async function salvarParametrosHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const meu = Number(req.user?.userId);
    const doBody = body.par_usuario != null ? Number(body.par_usuario) : null;
    const usuario = doBody ?? meu;

    if (usuario !== meu && !podeGerir(req)) {
      res.status(403).json({ success: false, message: "Acesso restrito." });
      return;
    }

    validarDominios(body);

    /* UPSERT: quem nunca configurou ganha a linha no primeiro save. */
    const cols: string[] = ["par_usuario"];
    const params: unknown[] = [usuario];
    for (const col of EDITAVEIS) {
      if (!(col in body)) continue;
      const v = body[col];
      /* "EM BRANCO PRESERVA" (CLAUDE.md §6): string vazia não apaga. */
      if (typeof v === "string" && v.trim() === "") continue;
      cols.push(col);
      params.push(v);
    }

    /* A SENHA, o caso especial: só entra se veio preenchida. Vazio mantém a
       que está lá — senão abrir a tela e salvar qualquer outro campo apagaria
       a senha de e-mail de quem só queria mudar a ordenação do pedido. */
    const senha = body.par_emailpassword;
    if (typeof senha === "string" && senha.trim() !== "") {
      const dela = colunasDaSenha(
        await temCifraNoSchema(req),
        senha,
        usuario,
        req.user?.schema,
      );
      cols.push(...dela.cols);
      params.push(...dela.params);
    }

    if (cols.length === 1) {
      res.status(400).json({ success: false, message: "Nada para salvar." });
      return;
    }

    /* 🔴 UPSERT feito à mão, e não com `ON CONFLICT (par_usuario)`.
       Medido antes de escrever: a única constraint de `parametros` é a PK em
       `par_id` — **não há UNIQUE em `par_usuario`**. Um `ON CONFLICT` nessa
       coluna compila, passa no `tsc`, e estoura em runtime com "no unique or
       exclusion constraint matching".

       Criar o UNIQUE seria o certo a longo prazo — mas é DDL, vai pelo agente
       `dba`, e o V1 conviveu anos sem ele. Aqui: UPDATE primeiro, INSERT se
       não afetou linha. */
    const setDoUpdate = cols
      .filter((c) => c !== "par_usuario")
      .map((c, i) => `${c} = $${i + 2}`);

    const upd = await db(req).query(
      `UPDATE parametros SET ${setDoUpdate.join(", ")}, updated_at = NOW()
        WHERE par_usuario = $1`,
      [usuario, ...params.slice(1)],
    );

    if (upd.rowCount === 0) {
      const valores = cols.map((_, i) => `$${i + 1}`);
      await db(req).query(
        `INSERT INTO parametros (${cols.join(", ")}, updated_at)
              VALUES (${valores.join(", ")}, NOW())`,
        params,
      );
    }

    /* Devolve pelo mesmo caminho do GET — a senha não volta nem aqui. */
    const r = await db(req).query(
      `SELECT ${CAMPOS.join(", ")},
              ${sqlTemSenha(await temCifraNoSchema(req))} AS tem_senha
         FROM parametros WHERE par_usuario = $1`,
      [usuario],
    );
    res.json({ success: true, data: r.rows[0] ?? null });
  } catch (error: unknown) {
    if (error instanceof ErroPedido) {
      res.status(error.http).json({
        success: false,
        codigo: error.codigo,
        message: error.message,
      });
      return;
    }
    /* Nunca devolve `error.message` cru (pode citar coluna/constraint/valor); o log leva só o código do erro. */
    console.error(
      `❌ [PARAMETROS] salvar: falha (${(error as { code?: string })?.code ?? "sem código"})`,
    );
    res.status(500).json({
      success: false,
      message: "Não foi possível salvar agora. Avise o suporte.",
    });
  }
}

/**
 * `POST /parametros/email/testar` (F10e-3, spec §5.3): testa a configuração GRAVADA do usuário do token. Nada do corpo é
 * usado (nem host, nem senha, nem `userId`). Resposta `{ ok, codigo?, texto?, modo }`: nunca a senha, nunca o texto do servidor.
 */
export async function testarEmailHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    res.json({ success: true, data: await testarConexaoDoUsuario(req) });
  } catch (e) {
    if (e instanceof ErroPedido) {
      res.status(e.http).json({
        success: false,
        codigo: e.codigo,
        message: e.message,
      });
      return;
    }
    console.error("❌ [PARAMETROS] testar e-mail: falha inesperada");
    res.status(500).json({
      success: false,
      message: "Não foi possível testar agora. Avise o suporte.",
    });
  }
}

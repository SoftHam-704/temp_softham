/**
 * LIGAR e DESLIGAR o acesso de um usuário (Hamilton, 04/12/2026: «excluir virar inativar, com registro»).
 *
 * O «Excluir» apagava a linha de `user_nomes`: em 03/12 dez usuários sumiram e não havia como saber quem fez.
 * Agora o usuário fica, desligado, e cada mudança de acesso deixa quem fez e quando em `user_nomes_registro`.
 *
 * Tudo na MESMA transação: ou o acesso muda, o registro é gravado e as sessões são encerradas, ou nada acontece.
 */
import type { Request } from "express";
import { db } from "../../shared/db";

export type ResultadoAcesso = "mudou" | "ja-estava" | "nao-existe";

interface Consulta {
  query(sql: string, params?: unknown[]): Promise<{ rows: any[] }>;
}

/** Quem está fazendo. Sem autor ou empresa identificados não se mexe em acesso (recusa por padrão). */
function autorDaSessao(req: Request) {
  const codigo = Number(req.user?.userId);
  const empresaId = Number(req.user?.empresaId);
  if (!Number.isInteger(codigo) || !Number.isInteger(empresaId))
    throw new Error("Sessão sem usuário ou empresa identificados.");
  const nome = String(req.user?.name || req.user?.username || "").trim();
  return { codigo, empresaId, nome: nome || `usuário ${codigo}` };
}

/** Muda o acesso DENTRO de uma transação já aberta. */
export async function mudarAcessoNaTransacao(
  client: Consulta,
  req: Request,
  codigo: number,
  ativo: boolean,
): Promise<ResultadoAcesso> {
  const autor = autorDaSessao(req);
  const atual = await client.query(
    "SELECT nome, sobrenome, ativo FROM user_nomes WHERE codigo = $1 FOR UPDATE",
    [codigo],
  );
  const u = atual.rows[0];
  if (!u) return "nao-existe";

  /* `ativo` NULL é dado do legado e vale como LIGADO — é como o login lê. */
  const mudou = (u.ativo !== false) !== ativo;
  if (mudou) {
    await client.query("UPDATE user_nomes SET ativo = $1 WHERE codigo = $2", [
      ativo,
      codigo,
    ]);
    await client.query(
      `INSERT INTO user_nomes_registro
         (ureg_usuario, ureg_usuario_nome, ureg_acao, ureg_autor, ureg_autor_nome)
       VALUES ($1, $2, $3, $4, $5)`,
      [
        codigo,
        `${u.nome ?? ""} ${u.sobrenome ?? ""}`.trim(),
        ativo ? "reativou" : "inativou",
        autor.codigo,
        autor.nome,
      ],
    );
  }
  /* Desligar de novo quem já está desligado também encerra: sessão aberta de usuário inativo não deve sobrar. */
  if (!ativo) {
    await client.query(
      `UPDATE public.sessoes_ativas SET ativo = false
        WHERE empresa_id = $1 AND tenant_user_id = $2 AND ativo = true`,
      [autor.empresaId, codigo],
    );
  }
  return mudou ? "mudou" : "ja-estava";
}

export function mudarAcesso(
  req: Request,
  codigo: number,
  ativo: boolean,
): Promise<ResultadoAcesso> {
  return db(req).transaction((client) =>
    mudarAcessoNaTransacao(client, req, codigo, ativo),
  );
}

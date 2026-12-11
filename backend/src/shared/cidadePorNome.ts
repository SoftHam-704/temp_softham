/**
 * Acha o código da cidade (`public.cidades.cid_codigo`) pelo NOME e pela UF.
 *
 * Por que existe (04/12/2026, levantamento do check-list dos cadastros): a ficha do cliente do V2 manda a cidade só como
 * texto (`cli_cidade`) e nunca o código (`cli_idcidade`). Sem o código, o cliente fica fora dos roteiros, do mapa e do
 * dinheiro em risco por rota. O servidor passa a achar o código sozinho.
 *
 * Regra: igualdade EXATA do nome (sem acento, maiúsculo, espaços aparados) E a mesma UF, e só quando o resultado é UMA
 * cidade. Nunca por pedaço do nome: o V1 casava por substring e ligou SERRA a AMPARO DO SERRA/MG (ver
 * `estatisticas/cuboVendas.listaBranca.ts`). Sem casamento único → null (quem chama decide o que fazer).
 */
import type { Request } from "express";
import { db } from "./db";

const COM_ACENTO = "ÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇáàâãäéèêëíìîïóòôõöúùûüç";
const SEM_ACENTO = "AAAAAEEEEIIIIOOOOOUUUUCaaaaaeeeeiiiiooooouuuuc";

/** A expressão SQL que normaliza um nome de cidade (a mesma dos dois lados da comparação). */
export function nomeDeCidadeSQL(expr: string): string {
  return `upper(btrim(translate(${expr}, '${COM_ACENTO}', '${SEM_ACENTO}')))`;
}

export async function idDaCidadePorNome(
  req: Request,
  nome: unknown,
  uf: unknown,
): Promise<number | null> {
  const n = typeof nome === "string" ? nome.trim() : "";
  const u = typeof uf === "string" ? uf.trim().toUpperCase() : "";
  if (!n || !/^[A-Z]{2}$/.test(u)) return null;
  const r = await db(req).query<{ cid_codigo: number }>(
    `SELECT cid_codigo FROM public.cidades
      WHERE cid_uf = $2 AND ${nomeDeCidadeSQL("cid_nome")} = ${nomeDeCidadeSQL("$1::text")}
      LIMIT 2`,
    [n, u],
  );
  return r.rows.length === 1 ? Number(r.rows[0]!.cid_codigo) : null;
}

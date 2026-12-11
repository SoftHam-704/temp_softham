import { Request } from "express";
import { db } from "../../../shared/db";
import type { ProdutoParaMatch } from "./matcherCodigoProduto";

/** Catálogo da indústria canônica, usado só depois do de-para ativo. */
export async function carregarCatalogoDaIndustria(
  req: Request,
  industriaId: number,
): Promise<ProdutoParaMatch[]> {
  const resultado = await db(req).query<{
    pro_id: number;
    pro_codprod: string;
    pro_nome: string | null;
    pro_conversao: string | null;
  }>(
    `SELECT p.pro_id, p.pro_codprod, p.pro_nome, p.pro_conversao
       FROM cad_prod p
      WHERE NULLIF(TRIM(p.pro_codprod), '') IS NOT NULL
        AND p.pro_industria = $1`,
    [industriaId],
  );
  return resultado.rows.map((linha) => ({
    id: String(linha.pro_id),
    codigo: linha.pro_codprod,
    descricao: linha.pro_nome ?? "",
    conversao: linha.pro_conversao,
  }));
}

import { Request, Response } from "express";
import { queryMaster } from "../../config/db";

/**
 * Notícias da SoftHam — Raspa R1 (30/11/2026). Porte do V1 (`RepOne/backend/src/modules/noticias/noticias.controller.ts`):
 * a fonte é a MESMA, `public.noticias` do banco master (`salesmasters_master`), que a SoftHam escreve e todos os
 * representantes leem. Nenhuma notícia nasce aqui; o V2 só lê, pelo `masterPool` (o pool do tenant não enxerga o master).
 *
 * Medido em 30/11/2026 (E3): 32 linhas, 29 ativas, 0 fixadas, a mais nova de 15/07/2026; texto puro (sem HTML), sem
 * coluna de produto — a tabela é do RepOne. Duas rotas, as duas que a tela do V1 usava:
 *   GET /noticias/recentes — ativas dos últimos 2 dias + as fixadas (o aviso da home; vazio na maior parte do tempo);
 *   GET /noticias          — o histórico («Central de Novidades»), com busca, categoria e mês.
 *
 * Ajustes do Rito: categoria só da lista conhecida (outro valor = sem filtro, nunca SQL montado com texto do cliente);
 * `limit`/`offset` com teto e piso; o `conteudo` sai como TEXTO (a tela não interpreta HTML); `metadata` não sai (é da
 * SoftHam, não do representante).
 */

export const CATEGORIAS_NOTICIA = [
  "novidade",
  "release",
  "aviso",
  "evento",
  "tutorial",
  "bastidores",
] as const;

const COLUNAS = `id, categoria, titulo, conteudo, link, imagem_url, autor_nome, pinned, data_noticia`;

export async function noticiasRecentesHandler(
  _req: Request,
  res: Response,
): Promise<void> {
  try {
    const r = await queryMaster(
      `SELECT ${COLUNAS}
         FROM public.noticias
        WHERE ativo = TRUE
          AND (pinned = TRUE OR data_noticia >= NOW() - INTERVAL '2 days')
        ORDER BY pinned DESC, data_noticia DESC
        LIMIT 20`,
    );
    res.json({ success: true, data: r.rows });
  } catch (error: any) {
    console.error("❌ [NOTICIAS] recentes:", error.message);
    res
      .status(500)
      .json({
        success: false,
        message: "Não foi possível ler as notícias agora.",
      });
  }
}

/** Filtros da lista, já saneados (o handler só monta SQL com o que sai daqui). */
export function filtrosDaLista(q: Record<string, unknown>) {
  const busca = String(q.search ?? "")
    .trim()
    .slice(0, 120);
  const cat = String(q.categoria ?? "")
    .trim()
    .toLowerCase();
  const categoria = (CATEGORIAS_NOTICIA as readonly string[]).includes(cat)
    ? cat
    : "";
  const mesTxt = String(q.mes ?? "").trim();
  const mes = /^\d{4}-(0[1-9]|1[0-2])$/.test(mesTxt) ? mesTxt : "";
  const limit = Math.min(
    Math.max(Number.parseInt(String(q.limit ?? "50"), 10) || 50, 1),
    200,
  );
  const offset = Math.max(Number.parseInt(String(q.offset ?? "0"), 10) || 0, 0);
  return { busca, categoria, mes, limit, offset };
}

export async function noticiasListaHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const f = filtrosDaLista(req.query as Record<string, unknown>);
    const params: unknown[] = [];
    const where = ["ativo = TRUE"];
    if (f.categoria) {
      params.push(f.categoria);
      where.push(`categoria = $${params.length}`);
    }
    if (f.mes) {
      params.push(`${f.mes}-01`);
      where.push(
        `data_noticia >= $${params.length}::date AND data_noticia < ($${params.length}::date + INTERVAL '1 month')`,
      );
    }
    let ordem = "pinned DESC, data_noticia DESC";
    if (f.busca) {
      params.push(f.busca);
      const doc = `to_tsvector('portuguese', coalesce(titulo,'') || ' ' || coalesce(conteudo,''))`;
      where.push(`${doc} @@ plainto_tsquery('portuguese', $${params.length})`);
      ordem = `ts_rank(${doc}, plainto_tsquery('portuguese', $${params.length})) DESC, data_noticia DESC`;
    }
    params.push(f.limit, f.offset);
    const r = await queryMaster(
      `SELECT ${COLUNAS}, COUNT(*) OVER() AS total_count
         FROM public.noticias
        WHERE ${where.join(" AND ")}
        ORDER BY ${ordem}
        LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params,
    );
    const total = r.rows.length > 0 ? Number(r.rows[0].total_count) || 0 : 0;
    res.json({
      success: true,
      data: r.rows.map(({ total_count: _t, ...resto }) => resto),
      total,
    });
  } catch (error: any) {
    console.error("❌ [NOTICIAS] lista:", error.message);
    res
      .status(500)
      .json({
        success: false,
        message: "Não foi possível ler as notícias agora.",
      });
  }
}

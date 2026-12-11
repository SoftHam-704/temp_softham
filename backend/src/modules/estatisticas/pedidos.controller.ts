/**
 * Mapa de Pedidos — a LISTA de pedidos do período (o "Mapa de Pedidos" do V1, refeito) e as linhas de um pedido.
 *
 *   GET /estatisticas/pedidos?de=&ate=[&industria=][&cliente=][&vendedor=][&situacao=P,F]
 *   GET /estatisticas/pedidos/:industria/:pedido/itens
 *
 * Regras (as do cubo de Vendas, sem exceção): venda = situação P e F — COTAÇÃO (C, A, CC) nunca entra, nem por
 * número de pedido na rota de itens; líquido = soma dos ITENS (igual ao Mapa de Vendas; o `ped_totliq` do cabeçalho
 * é o que fazia o V1 divergir); JOIN pelo par (pedido, indústria), sem TRIM; data < 1990 fora.
 *
 * `dias_aberto` (pedido P, ainda sem faturar) conta a partir da ÚLTIMA data de venda da base, não do relógio:
 * é o mesmo "hoje" da fila de risco (no laboratório a base para antes de hoje; em produção coincidem).
 */
import { ultimaDataDeVendaSQL } from "../../shared/pedidoComItens";
import { Request, Response } from "express";
import { db } from "../../shared/db";
import { resumosDaLista, type LinhaPedido } from "./pedidos.derivados";

const MAX_LINHAS = 5000;

const ehData = (s: unknown): s is string =>
  typeof s === "string" &&
  /^\d{4}-\d{2}-\d{2}$/.test(s) &&
  new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;
const inteiro = (v: unknown): number | null => {
  const x = Number(v);
  return typeof v === "string" && /^\d+$/.test(v) && Number.isSafeInteger(x)
    ? x
    : null;
};

class ErroDePedido extends Error {
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message);
  }
}

export interface FiltrosPedidos {
  de: string;
  ate: string;
  situacoes: string[];
  industria?: number;
  cliente?: number;
  vendedor?: number;
}

export function lerFiltrosPedidos(q: Record<string, unknown>): FiltrosPedidos {
  if (!ehData(q.de) || !ehData(q.ate))
    throw new ErroDePedido("Informe o período em AAAA-MM-DD (de e ate).");
  if (q.de > q.ate)
    throw new ErroDePedido("O período está invertido: de é depois de ate.");
  const f: FiltrosPedidos = { de: q.de, ate: q.ate, situacoes: ["P", "F"] };
  if (q.situacao !== undefined) {
    const s = String(q.situacao)
      .split(",")
      .map((x) => x.trim())
      .filter(Boolean);
    // 🔴 só venda: cotação NUNCA entra em mapa (Hamilton, 2026-10-19)
    if (s.length === 0 || s.some((x) => x !== "P" && x !== "F"))
      throw new ErroDePedido(
        '"situacao" aceita só P (aguardando faturamento) e F (faturado).',
      );
    f.situacoes = [...new Set(s)];
  }
  for (const k of ["industria", "cliente", "vendedor"] as const) {
    if (q[k] === undefined || q[k] === "") continue;
    const n = inteiro(q[k]);
    if (n === null)
      throw new ErroDePedido(`"${k}" deve ser um número inteiro.`);
    f[k] = n;
  }
  return f;
}

export function construirSqlPedidos(f: FiltrosPedidos): {
  sql: string;
  params: unknown[];
} {
  const params: unknown[] = [f.de, f.ate, f.situacoes];
  const extra: string[] = [];
  const add = (cond: string, v: unknown) => {
    params.push(v);
    extra.push(cond.replace("$n", `$${params.length}`));
  };
  if (f.industria !== undefined) add("p.ped_industria = $n", f.industria);
  if (f.cliente !== undefined) add("p.ped_cliente = $n", f.cliente);
  if (f.vendedor !== undefined) add("p.ped_vendedor = $n", f.vendedor);
  params.push(MAX_LINHAS + 1);
  const sql = `
WITH ref AS (
  SELECT ${ultimaDataDeVendaSQL("p.ped_situacao IN ('P','F') AND p.ped_data >= DATE '1990-01-01'")} AS hoje
),
base AS (
  SELECT p.ped_pedido, p.ped_industria, p.ped_data, p.ped_situacao, p.ped_cliente, p.ped_vendedor,
         COALESCE(NULLIF(btrim(p.ped_oc), ''), NULLIF(btrim(p.ped_pedcli), '')) AS oc,
         p.ped_totalipi, p.ped_datafat, p.ped_nffat
    FROM pedidos p
   WHERE p.ped_situacao = ANY($3::varchar[])
     AND p.ped_data >= $1::date AND p.ped_data <= $2::date AND p.ped_data >= DATE '1990-01-01'
     ${extra.map((c) => `AND ${c}`).join("\n     ")}
),
it AS (
  SELECT i.ite_pedido, i.ite_industria, COUNT(*)::int AS itens, SUM(i.ite_quant)::numeric AS qtd,
         SUM(i.ite_totbruto)::numeric AS bruto, SUM(i.ite_totliquido)::numeric AS liquido
    FROM itens_ped i
    JOIN base b ON i.ite_pedido = b.ped_pedido AND i.ite_industria = b.ped_industria
   GROUP BY 1, 2
)
SELECT b.ped_pedido AS pedido, b.ped_industria::int AS industria_id,
       COALESCE(NULLIF(btrim(f.for_nomered), ''), btrim(f.for_nome), '(indústria #' || b.ped_industria || ')') AS industria,
       to_char(b.ped_data, 'YYYY-MM-DD') AS data, b.ped_situacao AS situacao, b.oc,
       b.ped_cliente::int AS cliente_id,
       COALESCE(NULLIF(btrim(c.cli_nomred), ''), btrim(c.cli_nome), '(cliente #' || b.ped_cliente || ')') AS cliente,
       NULLIF(btrim(v.ven_nome), '') AS vendedor,
       COALESCE(it.itens, 0) AS itens, COALESCE(it.qtd, 0)::float8 AS qtd,
       round(COALESCE(it.bruto, 0), 4)::float8 AS bruto, COALESCE(b.ped_totalipi, 0)::float8 AS ipi,
       round(COALESCE(it.liquido, 0), 4)::float8 AS liquido,
       to_char(b.ped_datafat, 'YYYY-MM-DD') AS faturado_em, NULLIF(btrim(b.ped_nffat), '') AS nf,
       CASE WHEN b.ped_situacao = 'P' THEN ((SELECT hoje FROM ref) - b.ped_data)::int END AS dias_aberto,
       to_char((SELECT hoje FROM ref), 'YYYY-MM-DD') AS referencia,
       COUNT(*) OVER ()::int AS total_linhas
  FROM base b
  LEFT JOIN it ON it.ite_pedido = b.ped_pedido AND it.ite_industria = b.ped_industria
  LEFT JOIN fornecedores f ON f.for_codigo = b.ped_industria
  LEFT JOIN clientes c ON c.cli_codigo = b.ped_cliente
  LEFT JOIN vendedores v ON v.ven_codigo = b.ped_vendedor
 ORDER BY industria, b.ped_data DESC, b.ped_pedido
 LIMIT $${params.length}`;
  return { sql, params };
}

export async function pedidosHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const f = lerFiltrosPedidos(req.query);
    const { sql, params } = construirSqlPedidos(f);
    const t0 = Date.now();
    const rows = await db(req).transaction(async (client) => {
      await client.query("SET TRANSACTION READ ONLY");
      await client.query("SET LOCAL statement_timeout = '20s'");
      return (await client.query(sql, params)).rows as Array<
        Record<string, unknown>
      >;
    });
    const total = Number(rows[0]?.total_linhas ?? 0);
    const truncado = total > MAX_LINHAS;
    const entregues = (truncado ? rows.slice(0, MAX_LINHAS) : rows).map(
      ({ total_linhas: _t, referencia: _r, ...r }) => r,
    );
    res.json({
      success: true,
      data: entregues,
      // o resumo e a frase de cada limite de "parado" (7, 15, 30), da MESMA lista entregue: a tela só exibe
      resumos: resumosDaLista(entregues as unknown as LinhaPedido[]),
      meta: {
        total,
        truncado,
        limite: MAX_LINHAS,
        referencia: (rows[0]?.referencia as string | undefined) ?? null,
        tempoMs: Date.now() - t0,
      },
    });
  } catch (error: unknown) {
    if (error instanceof ErroDePedido) {
      res.status(error.status).json({ success: false, message: error.message });
      return;
    }
    console.error(
      "❌ [ESTATISTICAS] pedidos:",
      error instanceof Error ? error.message : error,
    );
    res
      .status(500)
      .json({ success: false, message: "Não foi possível listar os pedidos." });
  }
}

/** As linhas de UM pedido (drill do Mapa de Pedidos). Cotação não abre: só P e F. */
export async function itensDoPedidoHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const industria = inteiro(req.params.industria);
    const pedido = req.params.pedido;
    if (industria === null) throw new ErroDePedido("Indústria inválida.");
    if (
      typeof pedido !== "string" ||
      pedido.length === 0 ||
      pedido.length > 120
    )
      throw new ErroDePedido("Pedido inválido.");
    const rows = await db(req).transaction(async (client) => {
      await client.query("SET TRANSACTION READ ONLY");
      await client.query("SET LOCAL statement_timeout = '10s'");
      return (
        await client.query(
          `SELECT btrim(i.ite_produto) AS codigo, NULLIF(btrim(i.ite_nomeprod), '') AS nome,
                  i.ite_quant::float8 AS qtd, round(i.ite_puni::numeric, 4)::float8 AS preco_tabela,
                  round(i.ite_puniliq::numeric, 4)::float8 AS preco_liquido,
                  ARRAY[i.ite_des1, i.ite_des2, i.ite_des3, i.ite_des4, i.ite_des5,
                        i.ite_des6, i.ite_des7, i.ite_des8, i.ite_des9, i.ite_des10]::float8[] AS descontos,
                  round(i.ite_totbruto::numeric, 4)::float8 AS bruto, round(i.ite_totliquido::numeric, 4)::float8 AS liquido
             FROM pedidos p
             JOIN itens_ped i ON i.ite_pedido = p.ped_pedido AND i.ite_industria = p.ped_industria
            WHERE p.ped_pedido = $1 AND p.ped_industria = $2 AND p.ped_situacao IN ('P','F')
            ORDER BY i.ite_seq NULLS LAST, i.ite_lancto`,
          [pedido, industria],
        )
      ).rows;
    });
    if (rows.length === 0)
      throw new ErroDePedido(
        "Pedido não encontrado (ou não é uma venda).",
        404,
      );
    res.json({ success: true, data: rows });
  } catch (error: unknown) {
    if (error instanceof ErroDePedido) {
      res.status(error.status).json({ success: false, message: error.message });
      return;
    }
    console.error(
      "❌ [ESTATISTICAS] itens do pedido:",
      error instanceof Error ? error.message : error,
    );
    res
      .status(500)
      .json({ success: false, message: "Não foi possível abrir o pedido." });
  }
}

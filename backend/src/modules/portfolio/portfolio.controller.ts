/**
 * `GET /portfolio/cliente` e `GET /portfolio/clientes` — Portfólio × Cliente (o que ele compra, o que parou e o que
 * nunca comprou do catálogo de uma indústria). SQL e prova: `portfolio.sql.ts` (dba, 0 centavo contra o cubo).
 *
 * ESCOPO (o mesmo do churn): REP vê SÓ cliente da própria carteira (`cli_vendedor`); master/gerência vê todos. A
 * indústria precisa estar na carteira do REP (`temAcessoIndustria`). Leitura pura: transação READ ONLY + timeout.
 * Um cliente por vez: carteira inteira × catálogo dá centenas de milhares de linhas e minutos (medido pelo dba).
 */
import { Request, Response } from "express";
import { db } from "../../shared/db";
import { temAcessoIndustria } from "../../shared/scope";
import { carteiraClienteClause, escopoDoRequest } from "../../shared/carteira";
import { SQL_PORTFOLIO_CLIENTE } from "./portfolio.sql";
import {
  organizarPortfolio,
  ordenarParaTrabalho,
  type LinhaPortfolio,
} from "./portfolio.service";

/** Piso do "já comprou": corte por data fixa (2025-01-01); decisão firmada do Hamilton (22/10/2026): pedidos anteriores a 2025 não são necessários. */
const HISTORICO_PADRAO = "2025-01-01";
/** Quantos itens "NUNCA_COMPROU" seguem na resposta (os mais vendidos no mercado); o total vai no resumo. */
const MAX_NUNCA = 300;

export const ehData = (s: unknown): s is string =>
  typeof s === "string" &&
  /^\d{4}-\d{2}-\d{2}$/.test(s) &&
  !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) &&
  new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;
export const inteiro = (v: unknown): number | null => {
  const x = Number(v);
  return typeof v === "string" && /^\d+$/.test(v) && Number.isSafeInteger(x)
    ? x
    : null;
};

export class ErroDePedido extends Error {
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message);
  }
}

/** O cliente é do REP? (master/gerência: sempre.) */
export async function garantirClienteNoEscopo(
  req: Request,
  clienteId: number,
): Promise<void> {
  const escopo = await escopoDoRequest(req);
  if (escopo.modo === "livre") return;
  if (escopo.modo === "vazio")
    throw new ErroDePedido("Este cliente não está na sua carteira.", 403);
  const r = await db(req).query(
    "SELECT 1 FROM clientes WHERE cli_codigo = $1 AND cli_vendedor = $2 LIMIT 1",
    [clienteId, escopo.venId],
  );
  if ((r.rowCount ?? 0) === 0)
    throw new ErroDePedido("Este cliente não está na sua carteira.", 403);
}

export async function portfolioClienteHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const cliente = inteiro(req.query.cliente);
    const industria = inteiro(req.query.industria);
    const de = req.query.de;
    const ate = req.query.ate;
    const historico = req.query.historico ?? HISTORICO_PADRAO;
    if (cliente === null)
      throw new ErroDePedido("Informe o cliente (número inteiro).");
    if (industria === null)
      throw new ErroDePedido("Informe a indústria (número inteiro).");
    if (!ehData(de) || !ehData(ate))
      throw new ErroDePedido("Informe o período em AAAA-MM-DD (de e ate).");
    if (!ehData(historico))
      throw new ErroDePedido('"historico" deve ser AAAA-MM-DD.');
    if (de > ate)
      throw new ErroDePedido("O período está invertido: de é depois de ate.");
    const histEfetivo = historico < de ? historico : de; // o histórico nunca começa depois do período

    if (
      !(await temAcessoIndustria(req.user?.userId, req.user?.role, industria, req))
    )
      throw new ErroDePedido("Esta indústria não está na sua carteira.", 403);
    await garantirClienteNoEscopo(req, cliente);

    const t0 = Date.now();
    const rows = await db(req).transaction(async (client) => {
      await client.query("SET TRANSACTION READ ONLY");
      await client.query("SET LOCAL statement_timeout = '20s'");
      return (
        await client.query(SQL_PORTFOLIO_CLIENTE, [
          industria,
          [cliente],
          de,
          ate,
          histEfetivo,
        ])
      ).rows as LinhaPortfolio[];
    });

    const { resumo, itens } = organizarPortfolio(rows);
    const nunca = ordenarParaTrabalho(
      itens.filter((i) => i.status === "NUNCA_COMPROU"),
    );
    const resto = itens.filter((i) => i.status !== "NUNCA_COMPROU");
    res.json({
      success: true,
      resumo,
      itens: [...resto, ...nunca.slice(0, MAX_NUNCA)],
      meta: {
        tempoMs: Date.now() - t0,
        periodo: { de, ate, historico: histEfetivo },
        nuncaOcultos: Math.max(0, nunca.length - MAX_NUNCA),
      },
    });
  } catch (error: unknown) {
    if (error instanceof ErroDePedido) {
      res.status(error.status).json({ success: false, message: error.message });
      return;
    }
    console.error(
      "❌ [PORTFOLIO] cliente:",
      error instanceof Error ? error.message : error,
    );
    res.status(500).json({
      success: false,
      message: "Não foi possível montar o portfólio do cliente.",
    });
  }
}

/** A carteira do REP para o seletor (ativos, nome reduzido). Master/gerência: todos os ativos. */
export async function portfolioClientesHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const params: unknown[] = [];
    const roster = await carteiraClienteClause(req, params, "c.cli_vendedor");
    const r = await db(req).query(
      `SELECT c.cli_codigo::int AS value,
              COALESCE(NULLIF(btrim(c.cli_nomred), ''), btrim(c.cli_nome)) AS label
         FROM clientes c
        WHERE c.cli_tipopes = 'A'${roster}
        ORDER BY 2`,
      params,
    );
    res.json({ success: true, data: r.rows });
  } catch (error: unknown) {
    console.error(
      "❌ [PORTFOLIO] clientes:",
      error instanceof Error ? error.message : error,
    );
    res
      .status(500)
      .json({ success: false, message: "Não foi possível listar a carteira." });
  }
}

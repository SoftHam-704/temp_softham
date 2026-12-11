import { Request, Response } from "express";
import { query } from "../../config/db";
import {
  escopoDeTela,
  escopoDoRequest,
  rosterDoEscopo,
} from "../../shared/carteira";
import {
  SQL_RADAR_PRODUTOS,
  SQL_RADAR_PLACAR,
  montarProdutos,
  montarPlacar,
} from "./radarVendas.consultas";

/**
 * Rotas ADITIVAS do Radar de Vendas (F6, melhoria do Radar, 03/11/2026). Nada do
 * contrato de `GET /bi/radar-vendas` é removido; estas duas rotas só acrescentam o
 * que o painel lateral e o placar precisam. Mesmo middleware (`authMiddleware` +
 * `requirePermission("bi")`, ver `bi.routes.ts`) e MESMO escopo de vendedor do Radar:
 * master/gerência veem tudo; REP só os pedidos dele (`ped_vendedor`); REP sem
 * vendedor vinculado recebe resposta vazia (como a fila), nunca erro.
 */

// ════════════════════════════════════════════════════════════════════
// GET /bi/radar-vendas/produtos?cliente=&industria=
// ════════════════════════════════════════════════════════════════════
/**
 * O que o cliente comprava da indústria, por produto (com o CÓDIGO do produto).
 * Resposta: `{ success, produtos:[{codigo,nome,pedidos,quantidade,valor,ultima_compra}]
 * (até 8, por valor), total_produtos, valor_marca, truncado }`. `valor` = soma de
 * `ite_totliquido` dos pedidos P/F; `total_produtos`/`valor_marca` são o total REAL do
 * par, não só do que a lista traz.
 */
export async function radarProdutosHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const cliente = parseInt(String(req.query.cliente ?? ""), 10);
    const industria = parseInt(String(req.query.industria ?? ""), 10);
    if (!Number.isInteger(cliente) || !Number.isInteger(industria)) {
      res.status(400).json({
        code: "BAD_REQUEST",
        message: "Informe cliente e industria (números).",
      });
      return;
    }

    const { venId, isMaster } = await escopoDeTela(req);
    if (!isMaster && venId === null) {
      res.json({
        success: true,
        ...montarProdutos([]),
      });
      return;
    }

    const roster = rosterDoEscopo(await escopoDoRequest(req));
    const r = await query(SQL_RADAR_PRODUTOS, [cliente, industria, roster]);
    res.json({ success: true, ...montarProdutos(r.rows as never) });
  } catch (e: any) {
    console.error("❌ [BI] radar-vendas/produtos:", e?.message ?? e);
    res
      .status(500)
      .json({ code: "INTERNAL_ERROR", message: e?.message ?? "Erro interno" });
  }
}

// ════════════════════════════════════════════════════════════════════
// GET /bi/radar-vendas/placar
// ════════════════════════════════════════════════════════════════════
/**
 * Dos pares cliente × marca que estavam na fila no 1º dia do mês, quantos já voltaram
 * a comprar a marca neste mês e quanto isso rendeu. Resposta: `{ success, pares_inicio,
 * clientes_inicio, pares_voltaram, clientes_voltaram, pedidos, rendeu, foto_em,
 * mes_inicio }`. Definição completa em `radarVendas.consultas.ts`. NÃO traz meta nem
 * projeção: o "em jogo" do Radar é régua de prioridade, não previsão de venda.
 */
export async function radarPlacarHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const { venId, isMaster } = await escopoDeTela(req);
    if (!isMaster && venId === null) {
      res.json({
        success: true,
        ...montarPlacar({
          pares_inicio: 0,
          clientes_inicio: 0,
          pares_voltaram: 0,
          clientes_voltaram: 0,
          pedidos: 0,
          rendeu: 0,
          foto_em: null,
          mes_inicio: "",
        }),
      });
      return;
    }

    const roster = rosterDoEscopo(await escopoDoRequest(req));
    const r = await query(SQL_RADAR_PLACAR, [roster, null]);
    res.json({ success: true, ...montarPlacar(r.rows[0] as never) });
  } catch (e: any) {
    console.error("❌ [BI] radar-vendas/placar:", e?.message ?? e);
    res
      .status(500)
      .json({ code: "INTERNAL_ERROR", message: e?.message ?? "Erro interno" });
  }
}

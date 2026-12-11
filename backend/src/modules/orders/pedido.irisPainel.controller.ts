/**
 * ROTAS HTTP DO PAINEL IRIS DO PEDIDO (raspa R2, item 13). Camada fina: valida a entrada, chama o serviço e responde no formato
 * da casa (`guardado` = a mesma tradução de erro das demais rotas de pedido, RN-52). Nenhuma regra aqui.
 *   GET  /orders/iris-painel/recomprar  — a aba Recomprar (`pedido.recomprar.ts`)
 *   GET  /orders/iris-painel/briefing   — a faixa de briefing de visita (IRIS, só leitura)
 *   GET  /orders/iris-painel/analisa    — a IRIS Analisa (IRIS, só leitura; cache de 30 min)
 *   POST /orders/iris-painel/rascunho   — «Criar pedido com N produtos» (rascunho do REP; passa por `escrita(...)`)
 */
import { inteiroPositivo } from "../../shared/entrada";
import { guardado } from "./pedido.controller";
import { descontosDaQuery } from "./pedido.consultaCliente";
import { recomprar } from "./pedido.recomprar";
import {
  analisarComIris,
  briefingDeVisita,
  criarRascunhoDoPainel,
  type CorpoDoRascunhoDoPainel,
} from "./pedido.irisPainel";
import { ErroPedido } from "./pedido.tipos";

function chaveDaQuery(q: Record<string, unknown>): {
  cliente: string;
  industria: string;
  tabela: unknown;
} {
  const { cliente, industria, tabela } = q;
  if (typeof cliente !== "string" || typeof industria !== "string") {
    throw new ErroPedido(
      "ENTRADA_INVALIDA",
      "Informe o cliente e a indústria.",
      400,
    );
  }
  inteiroPositivo(cliente, "cliente");
  inteiroPositivo(industria, "industria");
  return { cliente, industria, tabela };
}

export const irisRecomprarHandler = guardado(async (req, res) => {
  const { cliente, industria, tabela } = chaveDaQuery(req.query);
  res.status(200).json({
    success: true,
    data: await recomprar(
      req,
      cliente,
      industria,
      tabela,
      descontosDaQuery(req.query),
    ),
  });
});

export const irisBriefingHandler = guardado(async (req, res) => {
  const { cliente, industria, tabela } = chaveDaQuery(req.query);
  res.status(200).json({
    success: true,
    data: await briefingDeVisita(
      req,
      cliente,
      industria,
      tabela,
      descontosDaQuery(req.query),
    ),
  });
});

export const irisAnalisaHandler = guardado(async (req, res) => {
  const { cliente, industria, tabela } = chaveDaQuery(req.query);
  res.status(200).json({
    success: true,
    data: await analisarComIris(
      req,
      cliente,
      industria,
      tabela,
      descontosDaQuery(req.query),
    ),
  });
});

export const irisRascunhoHandler = guardado(async (req, res) => {
  const b: unknown = req.body;
  const corpo =
    b !== null && typeof b === "object" && !Array.isArray(b)
      ? (b as CorpoDoRascunhoDoPainel)
      : {};
  const r = await criarRascunhoDoPainel(req, corpo);
  res.setHeader("ETag", `"v${r.versao}"`);
  res.status(201).json({ success: true, data: r });
});

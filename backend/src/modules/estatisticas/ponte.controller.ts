/**
 * `POST /estatisticas/vendas/ponte-trimestral` — a Ponte trimestral (E2 dos Mapas, 21/11/2026).
 *
 * Roda UMA consulta do cubo (cliente × trimestre; medidas valor, peças, pedidos e última compra; nenhuma consulta a
 * mais: o cubo já calcula as três métricas, E3a) e devolve a ponte JÁ montada, em Valores (campos de sempre) e em
 * Peças e Pedidos (`metricas`): cada transição com as partes, os clientes de cada parte, a frase de abertura e a
 * cascata pronta. A tela só exibe. As contas moram em `ponteTrimestral.derivados.ts`.
 *
 * O período começa em 2025-01-01: corte por data fixa; decisão firmada do Hamilton (22/10/2026).
 */
import { Request, Response } from "express";
import { ErroDeEspec, lerEspec } from "./cuboVendas.espec";
import { mapearLinhas } from "./cuboVendas.sql";
import { executarCubo } from "./estatisticas.controller";
import {
  derivadosDaPonte,
  type LinhaDoCubo,
} from "./ponteTrimestral.derivados";

export const INICIO_SERIE = "2025-01-01";

const hojeLocalIso = (): string => {
  const d = new Date();
  const p2 = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
};

export async function ponteTrimestralHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const corpo = (req.body ?? {}) as Record<string, unknown>;
    if (typeof corpo !== "object" || Array.isArray(corpo))
      throw new ErroDeEspec("Corpo inválido: envie um objeto.");
    const fim =
      corpo["data_fim"] === undefined ? hojeLocalIso() : corpo["data_fim"];
    const industria = corpo["industria"];
    const espec = lerEspec({
      linhas: ["cliente"],
      colunas: ["trimestre"],
      medidas: ["valor", "qtd", "pedidos", "ultimaCompra"],
      filtros: {
        data_ini: INICIO_SERIE,
        data_fim: fim,
        ...(industria === undefined || industria === null || industria === ""
          ? {}
          : { industria: [Number(industria)] }),
      },
    });
    const t0 = Date.now();
    const { c, rows } = await executarCubo(req, espec);
    const linhas = mapearLinhas(rows, c) as unknown as LinhaDoCubo[];
    res.json({
      success: true,
      data: {
        ...derivadosDaPonte(linhas, espec.filtros.data_fim as string),
        inicio_serie: INICIO_SERIE,
      },
      meta: { linhas: rows.length, tempoMs: Date.now() - t0 },
    });
  } catch (error: any) {
    if (error instanceof ErroDeEspec) {
      res.status(error.status).json({
        success: false,
        code: error.status === 422 ? "CUBO_RECUSADO" : "ESPEC_INVALIDA",
        message: error.message,
      });
      return;
    }
    if (error?.code === "57014") {
      res.status(504).json({
        success: false,
        code: "CUBO_LENTO",
        message:
          "A consulta demorou demais. Restrinja o período ou a indústria.",
      });
      return;
    }
    console.error(
      "❌ [ESTATISTICAS] vendas/ponte-trimestral:",
      error?.message ?? error,
    );
    res.status(500).json({
      success: false,
      message: "Não foi possível montar a ponte agora.",
    });
  }
}

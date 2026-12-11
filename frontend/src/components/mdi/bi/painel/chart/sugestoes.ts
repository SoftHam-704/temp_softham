/**
 * Ações sugeridas acima do campo de pergunta: `ChartSpec`s reais, tiradas do catálogo e ancoradas no último mês com
 * venda do dado carregado. Cada uma passa por `validar` — só entra na faixa o que o motor sabe responder.
 */
import type { Dataset } from "../data/load";
import type { Camada } from "../engine/types";
import { intervaloDeMeses, type Intervalo } from "./catalog";
import { validar, type ChartSpec } from "./spec";

export interface Sugestao {
  rotulo: string;
  camada: Camada;
  spec: ChartSpec;
}

/** Aceita a planilha ou só o intervalo de meses (quando o dado vem do banco). */
export function sugestoesDoCatalogo(fonte: Dataset | Intervalo | null): Sugestao[] {
  const iv = fonte == null ? null : "min" in fonte ? fonte : intervaloDeMeses(fonte);
  if (!iv) return [];
  const ate = iv.max;
  const de12 = Math.max(iv.min, ate - 11);
  const lista: Sugestao[] = [
    {
      rotulo: "Faturamento por indústria no mês",
      camada: "FATO",
      spec: {
        kind: "donut",
        dims: ["industria"],
        measures: ["faturamento"],
        filtros: { de: ate, ate },
      },
    },
    {
      rotulo: "Top 20 clientes do mês",
      camada: "FATO",
      spec: {
        kind: "hbar",
        dims: ["cliente"],
        measures: ["faturamento"],
        filtros: { de: ate, ate },
        top: 20,
      },
    },
    {
      rotulo: "Produtos mais vendidos do mês",
      camada: "FATO",
      spec: {
        kind: "hbar",
        dims: ["produto"],
        measures: ["faturamento"],
        filtros: { de: ate, ate },
        top: 10,
      },
    },
    {
      rotulo: "Faturamento mensal vs. ano anterior",
      camada: "FATO",
      spec: {
        kind: "line",
        dims: ["mes"],
        measures: ["faturamento"],
        filtros: { de: de12, ate },
        comparar: "ano_anterior",
      },
    },
    {
      rotulo: "Curva ABC dos clientes",
      camada: "FATO",
      spec: {
        kind: "pareto",
        dims: ["cliente"],
        measures: ["faturamento"],
        filtros: { de: de12, ate },
      },
    },
  ];
  return lista.filter((s) => validar(s.spec).ok);
}

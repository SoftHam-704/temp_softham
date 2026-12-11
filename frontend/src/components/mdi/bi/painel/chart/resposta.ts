import type { Resposta, Widget } from "../engine/types";
import { periodLabel } from "../engine/format";
import { MEDIDAS } from "./catalog";
import type { ChartResult } from "./run";
import { formatar, tituloDe, type WidgetsDoGrafico } from "./toWidget";

/**
 * Cartão de indicador do gráfico no tempo COM comparação: só existe quando a consulta devolveu a base (o mesmo
 * período do ano anterior). Valor, base e variação saem do `total` do resultado — nada é recalculado aqui.
 */
function indicadorDe(r: ChartResult): Widget | null {
  const { spec } = r;
  const m0 = spec.measures[0];
  const { de, ate } = spec.filtros;
  if (spec.kind !== "line" || spec.measures.length !== 1 || !m0 || spec.comparar !== "ano_anterior")
    return null;
  if (de == null || ate == null) return null;
  const atual = r.total[m0];
  const ant = r.total[`${m0}__ant`];
  if (typeof atual !== "number" || typeof ant !== "number" || ant === 0) return null;
  const dpct = r.total[`${m0}__dpct`];
  const ref = periodLabel(de - 12, ate - 12).replace("–", " – ");
  return {
    kind: "kpi",
    title: `${MEDIDAS[m0].rotulo} no período`,
    value: formatar(MEDIDAS[m0].fmt, atual),
    delta: typeof dpct === "number" ? dpct : null,
    deltaLabel: `vs. mesmo período do ano anterior (${ref})`,
    medida: MEDIDAS[m0].rotulo,
    fmt: MEDIDAS[m0].fmt,
    valorNum: atual,
    anterior: ant,
    refRotulo: `mesmo período do ano anterior, ${ref}`,
  };
}

/** A resposta que entra na conversa: o gráfico, a tabela por trás (se o gráfico não for a própria tabela) e a origem do número. */
export function respostaDoGrafico(r: ChartResult, w: WidgetsDoGrafico): Resposta {
  const indicador = w.grafico.kind === "line" && w.grafico.passo ? indicadorDe(r) : null;
  return {
    camada: "FATO",
    confianca: "alta",
    texto: `${tituloDe(r)} — ${r.periodo}.`,
    widgets: [
      w.grafico,
      ...(indicador ? [indicador] : []),
      ...(w.grafico.kind === "table" ? [] : [w.tabela]),
    ],
    uses: { sistema: true, externa: false, inferencia: false },
    footnote: `${r.fonte} • Consulta: ${r.consulta}`,
    ...(r.avisos.length ? { limites: r.avisos } : {}),
  };
}

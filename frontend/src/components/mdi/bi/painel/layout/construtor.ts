/**
 * A parte PURA do "Montar gráfico": o que o construtor monta a partir dos seletores. Fica fora do componente para ser
 * testada sem tela. A especificação sai SEMPRE da lista fechada do catálogo (tipo, dimensões, medidas) mais filtros; o
 * navegador nunca monta consulta: o servidor revalida a spec inteira e é o único que compila a consulta.
 */
import type { Ym } from "../data/load";
import { DIMENSOES, type ChartKind, type DimId, type MeasureId } from "../chart/catalog";
import type { ChartSpec } from "../chart/spec";

export const TIPOS: ChartKind[] = [
  "line",
  "bar",
  "hbar",
  "stacked",
  "donut",
  "pareto",
  "heatmap",
  "scatter",
  "table",
  "kpi",
];

/** Tipo + dimensões iniciais que fazem sentido quando o usuário troca de tipo. */
export const PADRAO_POR_TIPO: Record<ChartKind, { dims: DimId[]; measures: MeasureId[] }> = {
  line: { dims: ["mes"], measures: ["faturamento"] },
  bar: { dims: ["mes"], measures: ["faturamento"] },
  hbar: { dims: ["industria"], measures: ["faturamento"] },
  stacked: { dims: ["mes", "industria"], measures: ["faturamento"] },
  donut: { dims: ["industria"], measures: ["faturamento"] },
  pareto: { dims: ["cliente"], measures: ["faturamento"] },
  heatmap: { dims: ["industria", "mes"], measures: ["faturamento"] },
  scatter: { dims: ["cliente"], measures: ["faturamento", "pedidos"] },
  table: { dims: ["industria"], measures: ["faturamento", "pedidos"] },
  kpi: { dims: [], measures: ["faturamento", "pedidos", "ticket"] },
};

export interface EscolhasDoConstrutor {
  kind: ChartKind;
  dims: DimId[];
  measures: MeasureId[];
  de: Ym;
  ate: Ym;
  industria: string;
  /** Código do cliente como texto do seletor (vazio = todos). */
  cliente: string;
  /** "Mostrar os maiores" como texto do campo (vazio = padrão). */
  top: string;
  comparar: boolean;
}

/** Os seletores viram a especificação. Campo vazio não entra; número inválido não vira `NaN` na spec. */
export function montarSpec(e: EscolhasDoConstrutor): ChartSpec {
  const cliente = e.cliente ? Number(e.cliente) : NaN;
  const top = e.top ? Number(e.top) : NaN;
  return {
    kind: e.kind,
    dims: e.dims,
    measures: e.measures,
    filtros: {
      de: e.de,
      ate: e.ate,
      ...(e.industria ? { industria: [e.industria] } : {}),
      ...(Number.isFinite(cliente) ? { cliente: [cliente] } : {}),
    },
    ...(Number.isFinite(top) ? { top } : {}),
    ...(e.comparar ? { comparar: "ano_anterior" as const } : {}),
  };
}

/**
 * Enquanto o usuário não mexeu no período, ele segue o PADRÃO: o mês corrente (Hamilton, 21/10/2026) — exceto quando o
 * tempo está no eixo (evolução precisa de vários meses: os últimos 12).
 */
export function periodoPadrao(dims: DimId[], primeiroMes: Ym | undefined, ultimo: Ym): [Ym, Ym] {
  return dims.some((x) => DIMENSOES[x].tempo)
    ? [Math.max(primeiroMes ?? ultimo, ultimo - 11), ultimo]
    : [ultimo, ultimo];
}

/** Forma estrutural para auditoria de intenção. Nunca inclui labels ou valores. */
export interface FormaGrafico {
  readonly eixo: "tempo" | "categoria";
  readonly pontos: number;
  readonly series: number;
  readonly formato: "currency_brl" | "count" | "number" | "percent";
  readonly rotulosLongos: boolean;
  readonly chartKindDaTool: string;
}

/** Mês por extenso ou abreviado, SOZINHO ("Abr", "Abril", "Mar.") ou com ano ("abr/26", "Abril 2026").
 *  Antes o mês exigia um número depois: o eixo do gráfico "Mês a mês" do V2 sai só com "Abr", "Mai"
 *  (`rotuloMes`) e era classificado como `categoria` — medido em 02/10/2026. */
const MES_RE =
  "(?:jan(?:eiro)?|fev(?:ereiro)?|mar(?:[cç]o)?|abr(?:il)?|mai(?:o)?|jun(?:ho)?|jul(?:ho)?|ago(?:sto)?|set(?:embro)?|out(?:ubro)?|nov(?:embro)?|dez(?:embro)?)\\.?";
const TEMPORAL_RE = new RegExp(
  `^(?:${MES_RE}(?:[./ -]?(?:19|20)?\\d{2})?|\\d{1,2}[./-](?:19|20)\\d{2}|\\d{1,2}[./-]\\d{1,2}(?:[./-](?:19|20)?\\d{2})?|(?:19|20)\\d{2})$`,
  "i",
);

export function labelsSaoTemporais(labels: unknown[]): boolean {
  if (labels.length === 0) return false;
  const temporais = labels.filter((label) => typeof label === "string" && TEMPORAL_RE.test(label.trim())).length;
  return temporais / labels.length >= 0.6;
}

/** Extrai somente metadados seguros do primeiro gráfico; não devolve conteúdo do dado. */
export function formaGraficoDoAmbiente(ambiente: unknown): FormaGrafico | undefined {
  const objects = (ambiente as { objects?: unknown[] } | null)?.objects;
  if (!Array.isArray(objects)) return undefined;
  for (const value of objects) {
    if (!value || typeof value !== "object") continue;
    const object = value as Record<string, unknown>;
    if (object.kind !== "grafico") continue;
    const payload = object.payload as Record<string, unknown> | undefined;
    if (!payload || payload.kind !== "grafico" || typeof payload.chartKind !== "string" || payload.gauge) continue;
    const x = Array.isArray(payload.x) ? payload.x : [];
    const series = Array.isArray(payload.series) ? payload.series : [];
    if (x.length === 0 || series.length === 0) continue;
    const first = series[0] as Record<string, unknown> | undefined;
    const valueFormat = first?.valueFormat;
    const formatos = ["currency_brl", "count", "number", "percent"] as const;
    return {
      eixo: labelsSaoTemporais(x) ? "tempo" : "categoria",
      pontos: Math.min(x.length, 100),
      series: Math.min(series.length, 20),
      formato: formatos.includes(valueFormat as (typeof formatos)[number]) ? valueFormat as FormaGrafico["formato"] : "number",
      rotulosLongos: x.some((label) => typeof label === "string" && label.length > 18),
      chartKindDaTool: payload.chartKind,
    };
  }
  return undefined;
}

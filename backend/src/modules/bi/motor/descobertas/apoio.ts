/**
 * Peças comuns às lentes: rótulos de período, evidência ("fonte • período • filtros"), ação de abrir um gráfico e o
 * helper que monta cartões de tabela. Tudo puro.
 */
import type { Widget } from "../engine/types";
import { monthLabel, periodLabel } from "../engine/format";
import type { Ym } from "../data/load";
import { fonteDe } from "../chart/run";
import { validar, type ChartSpec } from "../chart/spec";
import { MESES_DA_SERIE_AGIR_AGORA } from "./pisos";
import type { BaseId, Calendario, Dia, Janela } from "./tempo";
import { lerDia, textoDia, ymDe } from "./tempo";
import type { Foco } from "./tipos";

export const ORIGEM = "banco do RepOne";

export const rotuloDeJanela = (j: Janela) =>
  j.de === j.ate ? monthLabel(j.de) : periodLabel(j.de, j.ate).replace("–", " – ");

/** "o mês anterior (Set/2026)", "os 12 meses anteriores (…)", "o mesmo mês do ano anterior (Out/2025)". */
export function rotuloDaBase(id: BaseId, base: Janela, n: number): string {
  const j = rotuloDeJanela(base);
  if (id === "anterior")
    return n === 1 ? `o mês anterior (${j})` : `os ${n} meses anteriores (${j})`;
  return n === 1 ? `o mesmo mês do ano anterior (${j})` : `o mesmo período do ano anterior (${j})`;
}

/** "20/10, hoje" quando o corte é o dia de hoje; "20/10, último dia com venda" quando é anterior; "20/10" se o hoje não é conhecido. */
export function ateDiaDe(cal: Calendario): string | null {
  if (cal.corte == null || !cal.ultimoDia) return null;
  const d = textoDia(cal.ultimoDia);
  if (!cal.hoje) return d;
  const igual = ymDe(cal.hoje) === ymDe(cal.ultimoDia) && cal.hoje.d === cal.ultimoDia.d;
  return igual ? `${d}, hoje` : `${d}, último dia com venda`;
}

/** "Fonte: banco do RepOne • Pedidos de venda (P/F) • <período> [• comparação] [• filtros]". */
export function evidenciaDe(foco: Foco, periodo: string, extra?: string): string {
  return fonteDe(ORIGEM, extra ? `${periodo} • ${extra}` : periodo, foco.filtrosTxt);
}

/** Abre o ranking de uma dimensão como gráfico (a mesma ChartSpec do gráfico livre, já validada). */
export function acaoRanking(
  spec: ChartSpec,
  dim: "industria" | "cliente" | "grupo" | "uf",
  rotulo: string,
  kind: "hbar" | "pareto" = "hbar",
): { rotulo: string; spec: ChartSpec } | undefined {
  const { de, ate, ...resto } = spec.filtros;
  const alvo: ChartSpec = {
    kind,
    dims: [dim],
    measures: ["faturamento"],
    filtros: { ...resto, ...(de != null ? { de } : {}), ...(ate != null ? { ate } : {}) },
    top: kind === "pareto" ? 20 : 10,
  };
  return validar(alvo).ok ? { rotulo, spec: alvo } : undefined;
}

export const acaoSerie = (spec: ChartSpec, ate: Ym) => {
  const { de: _de, ate: _ate, ...resto } = spec.filtros;
  void _de;
  void _ate;
  const alvo: ChartSpec = {
    kind: "line",
    dims: ["mes"],
    measures: ["faturamento"],
    filtros: { ...resto, de: ate - 11, ate },
    comparar: "ano_anterior",
  };
  return validar(alvo).ok
    ? { rotulo: "Ver os últimos 12 meses contra o ano anterior", spec: alvo }
    : undefined;
};

export type Tabela = Extract<Widget, { kind: "table" }>;
export function tabela(title: string, cols: string[], rows: string[][], footnote?: string): Tabela {
  return {
    kind: "table",
    title,
    cols: cols.map((label, i) => ({ label, ...(i > 0 ? { num: true } : {}) })),
    rows,
    ...(footnote ? { footnote } : {}),
  };
}

/* ── Lentes de "agir agora" ─────────────────────────────────────────────────────────────────────────────────────────── */

/**
 * O "agora" das lentes de agir agora é o "dados até". Elas só falam quando o período do pedido termina no mês dele ou no
 * anterior: quem pergunta por 2024 não quer uma fila de trabalho de hoje no meio da resposta.
 */
export function referenciaDeAgirAgora(cal: Calendario): Dia | null {
  if (!cal.ultimoDia) return null;
  return cal.atual.ate >= ymDe(cal.ultimoDia) - 1 ? cal.ultimoDia : null;
}

/** Os 18 meses lidos pelas lentes de agir agora, para a evidência e para o gráfico mensal. */
export const janelaDaSerie = (ref: Dia): Janela => ({
  de: ymDe(ref) - (MESES_DA_SERIE_AGIR_AGORA - 1),
  ate: ymDe(ref),
});

/** "Fonte: … • <18 meses> • <filtros> • clientes e indústrias ativos • …": a origem de quem lê a lente. */
export const evidenciaAgirAgora = (foco: Foco, ref: Dia, extra: string) =>
  evidenciaDe(
    foco,
    `${rotuloDeJanela(janelaDaSerie(ref))}, dados até ${textoDia(ref)}`,
    `clientes e indústrias ativos • ${extra}`,
  );

/**
 * Abre o faturamento mensal da unidade (a rede, pelos ids dos clientes dela) nos 18 meses lidos. `comIndustria`:
 * mantém o filtro de indústria do pedido (L4/L6); na L5 o gráfico é de todas as marcas.
 */
export function acaoMensalDaUnidade(
  spec: ChartSpec,
  ids: number[],
  ref: Dia,
  rotulo: string,
  comIndustria: boolean,
): { rotulo: string; spec: ChartSpec } | undefined {
  const lista = [...new Set(ids)]
    .filter(Number.isInteger)
    .sort((a, b) => a - b)
    .slice(0, 200);
  if (!lista.length) return undefined;
  const { de: _de, ate: _ate, cliente: _cliente, industria, ...resto } = spec.filtros;
  void _de;
  void _ate;
  void _cliente;
  const j = janelaDaSerie(ref);
  const alvo: ChartSpec = {
    kind: "line",
    dims: ["mes"],
    measures: ["faturamento"],
    filtros: {
      ...resto,
      ...(comIndustria && industria?.length ? { industria } : {}),
      cliente: lista,
      de: j.de,
      ate: j.ate,
    },
  };
  return validar(alvo).ok ? { rotulo, spec: alvo } : undefined;
}

/** Dias entre duas datas aaaa-mm-dd. */
export function diasEntreTxt(a: string, b: string): number {
  const da = lerDia(a);
  const db = lerDia(b);
  if (!da || !db) return 0;
  return Math.round((Date.UTC(db.y, db.m - 1, db.d) - Date.UTC(da.y, da.m - 1, da.d)) / 86_400_000);
}

/** "2026-10-06" → "06/10". */
export const diaMesDe = (s: string) => {
  const d = lerDia(s);
  return d ? textoDia(d) : s;
};

/** Tabela com colunas de texto e de número à escolha (`tabela` só deixa a 1ª coluna como texto). */
export function tabelaDe(
  title: string,
  cols: Array<{ label: string; num?: boolean }>,
  rows: string[][],
  footnote?: string,
): Tabela {
  return { kind: "table", title, cols, rows, ...(footnote ? { footnote } : {}) };
}

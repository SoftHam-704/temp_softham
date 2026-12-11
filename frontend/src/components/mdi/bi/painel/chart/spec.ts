/**
 * A especificação de um gráfico é DADO (não código nem SQL): o usuário monta com chips, e o Jev traduz a frase
 * para esta mesma estrutura. Antes de executar, `validar` confere a combinação contra o catálogo e as regras de
 * adequação — e, quando recusa, diz o motivo e o que serve no lugar.
 */
import type { Ym } from "../data/load";
import {
  DIMENSOES,
  MEDIDAS,
  ROTULO_TIPO,
  type ChartKind,
  type DimId,
  type MeasureId,
} from "./catalog";

export interface Filtros {
  de?: Ym;
  ate?: Ym;
  industria?: string[];
  uf?: string[];
  cliente?: number[];
  vendedor?: string[];
  /** Filtros globais por ID/coluna crua (aditivos; os campos por nome acima continuam). Array vazio = nada casa. */
  industriaId?: number[];
  vendedorId?: number[];
  rede?: string[];
  /** Linha de produto (chaves de `filtros/linhas.ts`): OU entre as escolhidas. Array vazio = nada casa. */
  linha?: string[];
  /** Meses-calendário 1..12 (residual sobre o intervalo de/ate, para seleção não contígua). */
  meses?: number[];
}
export interface ChartSpec {
  kind: ChartKind;
  dims: DimId[];
  measures: MeasureId[];
  filtros: Filtros;
  /** Quantas categorias mostrar (as maiores pela 1ª medida). Padrão por tipo. */
  top?: number;
  /** Só para linha/barras por mês: acrescenta a mesma medida no mesmo período do ano anterior. */
  comparar?: "ano_anterior";
}
export interface Validacao {
  ok: boolean;
  erros: string[];
  /** Sugestões de tipo que servem para as dimensões e medidas escolhidas. */
  sugestoes: ChartKind[];
  spec: ChartSpec;
}

export const TOP_PADRAO: Partial<Record<ChartKind, number>> = {
  bar: 12,
  hbar: 10,
  stacked: 12,
  donut: 8,
  pareto: 20,
  heatmap: 12,
  scatter: 30,
  table: 50,
};
/** Limites duros: acima disso o gráfico deixa de ser legível, e a tabela é o jeito certo. */
export const TOP_MAXIMO: Partial<Record<ChartKind, number>> = {
  donut: 8,
  hbar: 30,
  pareto: 30,
  bar: 24,
  stacked: 24,
  heatmap: 20,
  scatter: 60,
  table: 200,
};
/** 4 camadas + "Outros": com mais que isso as cores deixam de se distinguir. */
export const SERIES_MAXIMO = 5;

const tempo = (d: DimId) => DIMENSOES[d].tempo;

function checarTipo(spec: ChartSpec): string[] {
  const { kind, dims, measures } = spec;
  const e: string[] = [];
  const nDim = dims.length;
  const nMed = measures.length;
  const todasAditivas = measures.every((m) => MEDIDAS[m].aditiva);
  const mesmaUnidade = new Set(measures.map((m) => MEDIDAS[m].fmt)).size <= 1;
  const r = ROTULO_TIPO[kind];
  const eixoNaoTempo = () => {
    if (nDim !== 1) e.push(`${r} usa exatamente 1 dimensão (por exemplo, Indústria ou Cliente).`);
    else if (tempo(dims[0]!))
      e.push(`${r} compara categorias, não o tempo: para o tempo use Linha ou Barras.`);
  };
  switch (kind) {
    case "line":
      if (nDim < 1 || !tempo(dims[0]!))
        e.push("Linha precisa do tempo (mês, trimestre ou ano) no eixo.");
      if (nDim === 2 && tempo(dims[1]!)) e.push("Linha usa só um eixo de tempo.");
      if (nDim > 2) e.push("Linha aceita no máximo 2 dimensões (tempo e uma série).");
      if (nDim === 2 && nMed !== 1) e.push("Com uma série por categoria, escolha uma só medida.");
      if (nMed > 2) e.push("Linha aceita até 2 medidas.");
      if (nMed === 2 && !mesmaUnidade)
        e.push(
          "As duas medidas têm unidades diferentes (R$ e quantidade) e não cabem no mesmo eixo.",
        );
      break;
    case "bar":
      if (nDim < 1 || nDim > 2) e.push("Barras usa 1 dimensão, ou 2 para agrupar.");
      if (nDim === 2 && tempo(dims[0]!) && tempo(dims[1]!))
        e.push("Barras usa só um eixo de tempo.");
      if (nDim === 2 && nMed !== 1) e.push("Com 2 dimensões, escolha uma só medida.");
      if (nMed > 2) e.push("Barras aceita até 2 medidas.");
      if (nMed === 2 && !mesmaUnidade)
        e.push(
          "As duas medidas têm unidades diferentes (R$ e quantidade) e não cabem no mesmo eixo.",
        );
      break;
    case "hbar":
      eixoNaoTempo();
      if (nMed !== 1) e.push("Ranking usa 1 medida.");
      break;
    case "stacked":
      if (nDim !== 2) e.push("Barras empilhadas usam 2 dimensões (o eixo e as camadas).");
      else if (tempo(dims[1]!)) e.push("As camadas não podem ser o tempo: ponha o tempo no eixo.");
      if (nMed !== 1) e.push("Empilhar usa 1 medida.");
      else if (!todasAditivas)
        e.push(
          `${MEDIDAS[measures[0]!].rotulo} não se soma entre camadas: empilhar mostraria um total errado. Use Barras agrupadas.`,
        );
      break;
    case "donut":
      eixoNaoTempo();
      if (nMed !== 1) e.push("Rosca usa 1 medida.");
      else if (!todasAditivas)
        e.push(
          `${MEDIDAS[measures[0]!].rotulo} não forma um todo (as partes não somam o total): use Ranking.`,
        );
      break;
    case "pareto":
      eixoNaoTempo();
      if (nMed !== 1) e.push("Pareto usa 1 medida.");
      else if (!todasAditivas)
        e.push(
          `${MEDIDAS[measures[0]!].rotulo} não se acumula: a curva ABC precisa de uma medida que soma (Faturamento ou Quantidade).`,
        );
      break;
    case "heatmap":
      if (nDim !== 2) e.push("Mapa de calor cruza 2 dimensões.");
      if (nMed !== 1) e.push("Mapa de calor usa 1 medida.");
      break;
    case "scatter":
      eixoNaoTempo();
      if (nMed !== 2) e.push("Dispersão compara exatamente 2 medidas (uma em cada eixo).");
      break;
    case "kpi":
      if (nDim !== 0) e.push("Indicadores não têm dimensão: são o total do recorte.");
      if (nMed < 1 || nMed > 4) e.push("Indicadores mostram de 1 a 4 medidas.");
      break;
    case "table":
      if (nDim > 2) e.push("Tabela aceita até 2 dimensões.");
      if (nMed < 1 || nMed > 4) e.push("Tabela mostra de 1 a 4 medidas.");
      break;
  }
  return e;
}

/** Tipos (fora a tabela) que servem para as dimensões e medidas já escolhidas. */
export function tiposPossiveis(dims: DimId[], measures: MeasureId[]): ChartKind[] {
  const todos: ChartKind[] = [
    "line",
    "bar",
    "hbar",
    "stacked",
    "donut",
    "pareto",
    "heatmap",
    "scatter",
    "kpi",
  ];
  return todos.filter((kind) => checarTipo({ kind, dims, measures, filtros: {} }).length === 0);
}

export function validar(spec: ChartSpec): Validacao {
  const erros: string[] = [];
  const dims = [...new Set(spec.dims)];
  const measures = [...new Set(spec.measures)];
  for (const d of dims) if (!DIMENSOES[d]) erros.push(`Dimensão desconhecida: ${String(d)}.`);
  for (const m of measures) if (!MEDIDAS[m]) erros.push(`Medida desconhecida: ${String(m)}.`);
  if (erros.length) return { ok: false, erros, sugestoes: [], spec: { ...spec, dims, measures } };
  if (dims.length !== spec.dims.length) erros.push("A mesma dimensão foi escolhida duas vezes.");
  if (measures.length === 0) erros.push("Escolha pelo menos uma medida (o que somar ou contar).");
  if (dims.filter((d) => DIMENSOES[d].tempo).length > 1)
    erros.push("Escolha só um nível de tempo (mês, trimestre ou ano).");
  const { de, ate } = spec.filtros;
  if (de != null && ate != null && de > ate)
    erros.push("O período está invertido: o início é depois do fim.");
  if (spec.top != null && (!Number.isInteger(spec.top) || spec.top < 1))
    erros.push("O limite de itens precisa ser um número inteiro maior que zero.");
  if (!erros.length) erros.push(...checarTipo({ ...spec, dims, measures }));
  if (spec.comparar === "ano_anterior") {
    const ok =
      (spec.kind === "line" || spec.kind === "bar") &&
      dims.length === 1 &&
      dims[0] === "mes" &&
      measures.length === 1;
    if (!ok)
      erros.push(
        "Comparar com o ano anterior só vale para Linha ou Barras por mês, com uma medida.",
      );
    else if (de == null || ate == null)
      erros.push("Para comparar com o ano anterior, informe o período (de e até).");
  }
  const max = TOP_MAXIMO[spec.kind];
  if (spec.top != null && max != null && spec.top > max)
    erros.push(
      `${ROTULO_TIPO[spec.kind]} mostra no máximo ${max} itens; acima disso a tabela é mais legível.`,
    );
  const ok = erros.length === 0;
  return {
    ok,
    erros,
    sugestoes: ok ? [] : tiposPossiveis(dims, measures),
    spec: { ...spec, dims, measures },
  };
}

const mesTxt = (v: Ym) => `${Math.floor(v / 12)}-${String((v % 12) + 1).padStart(2, "0")}`;

/** Texto curto e estável da consulta (a "origem do número": qual recorte produziu isto). */
export function consultaDe(spec: ChartSpec): string {
  const f = spec.filtros;
  const partes = [
    "vendas",
    `dim=${spec.dims.join("+") || "-"}`,
    `med=${spec.measures.join("+")}`,
    f.de != null || f.ate != null
      ? `periodo=${f.de != null ? mesTxt(f.de) : ""}..${f.ate != null ? mesTxt(f.ate) : ""}`
      : "",
    f.industria?.length ? `industria=${[...f.industria].sort().join("|")}` : "",
    f.uf?.length ? `uf=${[...f.uf].sort().join("|")}` : "",
    f.cliente?.length ? `cliente=${[...f.cliente].sort((a, b) => a - b).join("|")}` : "",
    f.vendedor?.length ? `vendedor=${[...f.vendedor].sort().join("|")}` : "",
    f.industriaId ? `industria_id=${[...f.industriaId].sort((a, b) => a - b).join("|")}` : "",
    f.vendedorId ? `vendedor_id=${[...f.vendedorId].sort((a, b) => a - b).join("|")}` : "",
    f.rede ? `rede=${[...f.rede].sort().join("|")}` : "",
    f.linha ? `linha=${[...f.linha].sort().join("|")}` : "",
    f.meses ? `meses=${[...f.meses].sort((a, b) => a - b).join("|")}` : "",
    spec.comparar ? `comparar=${spec.comparar}` : "",
    spec.top != null ? `top=${spec.top}` : "",
  ].filter(Boolean);
  return partes.join(";");
}

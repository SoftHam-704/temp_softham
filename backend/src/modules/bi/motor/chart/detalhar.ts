/**
 * "Detalhar" — PURO. Do gráfico de UMA dimensão para a próxima da hierarquia do V1 (Indústrias → Meses → Clientes →
 * Famílias → SKUs): gera uma `ChartSpec` derivada, com os mesmos filtros e a mesma medida. Nada de SQL aqui; a spec
 * derivada passa pelo mesmo `validar` e pelo mesmo motor de qualquer gráfico.
 *
 * Fora desta primeira entrega (anotado no ledger): detalhar a partir do tempo (Meses → Clientes) e Famílias → SKUs
 * por clique no item (aqui o detalhe vale para o gráfico inteiro, no recorte atual).
 */
import { DIMENSOES, filtraPorClique, FILTRO_DA_DIM, MEDIDAS, type DimId } from "./catalog";
import { validar, type ChartSpec, type Filtros } from "./spec";
import type { FiltroGlobal } from "../filtros/tipos";

/** Para onde cada dimensão detalha, na ordem em que o menu mostra. */
const PROXIMAS: Partial<Record<DimId, DimId[]>> = {
  industria: ["mes", "cliente", "grupo"],
  cliente: ["mes", "grupo", "produto"],
  grupo: ["produto"],
  uf: ["cliente"],
  vendedor: ["cliente"],
};
const TIPOS_QUE_DETALHAM = new Set(["hbar", "donut", "pareto", "bar"]);

export interface Detalhe {
  /** "Detalhar por cliente" — o texto do menu. */
  rotulo: string;
  /** Título da pergunta/entrada que o detalhe abre ("Faturamento por cliente"). */
  titulo: string;
  /** Dimensão de onde se parte (a seleção do filtro global nela entra no detalhe). */
  origem: DimId;
  spec: ChartSpec;
}

export function detalhesDe(spec: ChartSpec): Detalhe[] {
  const origem = spec.dims[0];
  if (spec.dims.length !== 1 || origem == null || !TIPOS_QUE_DETALHAM.has(spec.kind)) return [];
  if (DIMENSOES[origem].tempo) return [];
  const m0 = spec.measures[0];
  if (m0 == null) return [];
  const { comparar: _comparar, top: _top, ...base } = spec;
  void _comparar;
  void _top;
  return (PROXIMAS[origem] ?? []).flatMap((alvo) => {
    const derivada: ChartSpec = {
      ...base,
      kind: DIMENSOES[alvo].tempo ? "bar" : "hbar",
      dims: [alvo],
      measures: [m0],
      filtros: { ...spec.filtros },
    };
    const v = validar(derivada);
    if (!v.ok) return [];
    const dim = DIMENSOES[alvo].rotulo.toLowerCase();
    return [
      {
        rotulo: `Detalhar por ${dim}`,
        titulo: `${MEDIDAS[m0].rotulo} por ${dim}`,
        origem,
        spec: v.spec,
      },
    ];
  });
}

const cruzar = <T>(a: T[] | undefined, b: T[]): T[] => {
  if (a === undefined) return b;
  const s = new Set(b);
  const r = a.filter((x) => s.has(x));
  return r.length ? r : [];
};

/**
 * O gráfico de origem mostra TODOS os itens e só destaca a seleção (o filtro da própria dimensão não o recorta); o
 * detalhe, ao contrário, vale para o que está selecionado. Soma a seleção da dimensão de origem aos filtros da spec
 * (interseção com o que ela já tinha; vazia = nada casa, como no filtro global).
 */
export function comSelecao(d: Detalhe, filtro: FiltroGlobal): ChartSpec {
  if (!filtraPorClique(d.origem)) return d.spec;
  const campo = FILTRO_DA_DIM[d.origem];
  const sel = filtro[campo];
  if (!sel?.length) return d.spec;
  const f: Filtros = { ...d.spec.filtros };
  const vazio = <T>(l: T[], impossivel: T[]) => (l.length ? l : impossivel);
  if (campo === "industria") f.industriaId = vazio(cruzar(f.industriaId, sel as number[]), [-1]);
  else if (campo === "vendedor") f.vendedorId = vazio(cruzar(f.vendedorId, sel as number[]), [-1]);
  else if (campo === "cliente") f.cliente = vazio(cruzar(f.cliente, sel as number[]), [-1]);
  else f.uf = vazio(cruzar(f.uf, sel as string[]), ["??"]);
  return { ...d.spec, filtros: f };
}

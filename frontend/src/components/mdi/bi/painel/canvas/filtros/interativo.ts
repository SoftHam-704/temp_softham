/** O clique num item do gráfico como filtro — PURO. A regra (padrão do V1: clicar liga/desliga) mora num lugar só. */
import type { DimFiltravel } from "../../engine/types";
import type { FiltroGlobal } from "../../filtros/tipos";

export type ChaveDeItem = number | string;

/**
 * Próxima seleção da dimensão. Clique simples: item novo SUBSTITUI a seleção; item já filtrado SAI dela (desliga).
 * Ctrl/⌘+clique: soma o item, ou o tira se já estava. Devolve a forma canônica pedida pelo filtro (lista ordenada).
 */
export function proximaSelecao(
  atual: ReadonlyArray<ChaveDeItem> | undefined,
  chave: ChaveDeItem,
  soma: boolean,
): ChaveDeItem[] {
  const sel = atual ?? [];
  const jaTem = sel.includes(chave);
  if (jaTem) return sel.filter((x) => x !== chave);
  return soma ? [...sel, chave] : [chave];
}

/** Parcial de `FiltroGlobal` com a dimensão trocada (lista vazia = sem filtro naquela dimensão). */
export function filtroAposClique(
  filtro: FiltroGlobal,
  dim: DimFiltravel,
  chave: ChaveDeItem,
  soma: boolean,
): FiltroGlobal {
  const prox = proximaSelecao(filtro[dim] as ChaveDeItem[] | undefined, chave, soma);
  return { [dim]: prox } as FiltroGlobal;
}

export const selecionadosDe = (filtro: FiltroGlobal, dim: DimFiltravel): ChaveDeItem[] =>
  (filtro[dim] as ChaveDeItem[] | undefined) ?? [];

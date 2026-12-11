import type { FiltroGlobal } from "./tipos";

/** Limite próprio dos slicers: 60/min por sessão (a busca digitada gera vários pedidos; o do gráfico livre é 30). */
const JANELA_MS = 60_000;
export const LIMITE_DOS_SLICERS = 60;
const pedidos = new Map<string, number[]>();
export function limiteDosSlicers(chave: string, agora = Date.now()): boolean {
  const recentes = (pedidos.get(chave) ?? []).filter((t) => agora - t < JANELA_MS);
  if (recentes.length >= LIMITE_DOS_SLICERS) {
    pedidos.set(chave, recentes);
    return false;
  }
  recentes.push(agora);
  pedidos.set(chave, recentes);
  return true;
}

/** Chaves de cache: o filtro já vem canônico (`lerFiltroGlobal`), então o JSON é estável. */
export const ChaveDeCache = {
  opcoes: (schema: string, dim: string, filtro: FiltroGlobal, busca?: string) =>
    `opc:${schema}:${dim}:${JSON.stringify(filtro)}:${busca?.toLowerCase() ?? ""}`,
  rotulos: (schema: string, g: object) => `rot:${schema}:${JSON.stringify(g)}`,
};

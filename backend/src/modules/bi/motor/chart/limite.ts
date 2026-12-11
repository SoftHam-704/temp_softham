/** Limite simples por sessão para o gráfico livre (em memória; processo único, como o `jti`). */
const JANELA_MS = 60_000;
export const LIMITE_POR_JANELA = 30;
const pedidos = new Map<string, number[]>();
export function dentroDoLimite(chave: string, agora = Date.now()): boolean {
  const recentes = (pedidos.get(chave) ?? []).filter((t) => agora - t < JANELA_MS);
  if (recentes.length >= LIMITE_POR_JANELA) {
    pedidos.set(chave, recentes);
    return false;
  }
  recentes.push(agora);
  pedidos.set(chave, recentes);
  return true;
}

import type { OpcoesDeExecucao } from "../filtros/pergunta";
import type { ChartResult } from "./run";
import type { ChartSpec } from "./spec";

/** Guarda as respostas e limita a fila: repetir o mesmo pedido em 30 s reaproveita a resposta; no máximo 3 pedidos em voo. */
export function comMemoria(
  buscar: (spec: ChartSpec, opc?: OpcoesDeExecucao) => Promise<ChartResult>,
  opc: { ttlMs?: number; paralelos?: number; agora?: () => number } = {},
): (spec: ChartSpec, opc?: OpcoesDeExecucao) => Promise<ChartResult> {
  const ttl = opc.ttlMs ?? 30_000;
  const max = opc.paralelos ?? 3;
  const agora = opc.agora ?? Date.now;
  const guardados = new Map<string, { ate: number; p: Promise<ChartResult> }>();
  let emVoo = 0;
  const fila: Array<() => void> = [];
  const liberar = () => {
    emVoo--;
    fila.shift()?.();
  };
  const vez = () =>
    new Promise<void>((ok) => {
      if (emVoo < max) {
        emVoo++;
        ok();
      } else fila.push(() => (emVoo++, ok()));
    });
  return (spec, opc) => {
    // O filtro global faz parte da chave: o mesmo pedido com outro filtro nunca divide resposta.
    const chave = JSON.stringify(opc ? [spec, opc] : spec);
    const hit = guardados.get(chave);
    if (hit && hit.ate > agora()) return hit.p;
    const p = vez()
      .then(() => buscar(spec, opc))
      .finally(liberar);
    guardados.set(chave, { ate: agora() + ttl, p });
    // Falha não fica guardada: a próxima tentativa vai de novo ao servidor.
    p.catch(() => guardados.get(chave)?.p === p && guardados.delete(chave));
    return p;
  };
}

/**
 * Disciplina do Pgpool compartilhado (11/11/2026). Módulo SEM dependência de `config/env.ts`, de
 * propósito: o runner da IRIS (`shared/iris-sql-runner`) não pode acoplar o boot ao env estrito.
 *
 * Todo pool do V2 passa pelo Pgpool do cluster salesmaster: cada conexão aberta, mesmo ociosa, prende um
 * dos 80 processos que a frota inteira divide, e quando os 80 lotam o cliente seguinte fica na fila até o
 * timeout dele (o "connection timeout" do AduanExp). Diagnóstico: `dados/diagnostico-conexoes-salesmaster-2026-11-11.md`.
 */

/** Conexão ociosa volta ao Pgpool em 10 s (era 30 s). */
export const OCIOSA_DEVOLVE_MS = 10_000;

/** Pool principal do repone: 5 (era 8). O painel abria 8 conexões em 3 ms; as excedentes agora esperam no V2. */
export const MAX_CONEXOES_DO_POOL_PRINCIPAL = 5;

/** O próprio banco encerra a sessão parada dentro de uma transação aberta há 60 s (o repone acumulava 25,7 h
 *  de "idle in transaction"). Vai nas `options` de conexão de cada pool. */
export const SEM_TRANSACAO_ESQUECIDA =
  "-c idle_in_transaction_session_timeout=60000";

/* ── Fechar os pools no desligamento (11/11/2026) ──────────────────────────────────────────────────
   Cada pool se REGISTRA aqui ao nascer; o `server.ts` só chama `fecharTodosOsPools()`. Assim o servidor
   não precisa importar cada módulo dono de pool (a `porta/` da IRIS tem lista fechada de importadores). */
const fechadores: Array<() => Promise<unknown>> = [];

export function fecharAoDesligar(fechar: () => Promise<unknown>): void {
  fechadores.push(fechar);
}

export async function fecharTodosOsPools(): Promise<void> {
  await Promise.allSettled(fechadores.map((f) => f()));
}

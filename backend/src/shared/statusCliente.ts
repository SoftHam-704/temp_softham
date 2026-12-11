/**
 * A régua ÚNICA de status comercial do cliente — quem está ativo, morno, frio.
 *
 * ── Trazida do V1 (2026-08-28) no porte das tools da IRIS ─────────────────
 * Origem: `RepOne/backend/src/shared/utils/status-cliente.ts`. Não é utilitário
 * de formatação: é a correção de um erro medido, e a lição que ela carrega vale
 * para o V2 inteiro.
 *
 * ── O caso que a originou (auditoria do Curador, 2026-07-31) ──────────────
 * A IRIS acertava o NÚMERO de dias e errava o RÓTULO em cima dele. O caso
 * claro foi o RODOCARDAN, 595 dias parado: saiu 🟡 numa data e 🔴 em outra.
 * Mesmo cliente, mesmo documento, duas cores.
 *
 * A causa não era limiar errado. Era que NENHUMA tool devolvia status — elas
 * devolviam `dias_sem_compra`, e o modelo derivava rótulo e cor na hora de
 * escrever, inventando até a legenda a cada resposta. Acertar 9 e errar 3 é
 * assinatura de julgamento do modelo, não de bug de conta.
 *
 * ── A LEI DA CASA que sai daqui ───────────────────────────────────────────
 *   **Rótulo derivado de número sai da TOOL, nunca do modelo.**
 * Vale para status de cliente, faixa de risco, classificação ABC, semáforo de
 * meta — qualquer lugar onde um número vira uma palavra. O modelo narra o que
 * a tool decidiu; ele não decide.
 *
 * ── Janela móvel pura (decisão de Hamilton, 2026-07-31) ───────────────────
 * Cada cliente cai em EXATAMENTE uma faixa. A versão anterior misturava
 * "comprou no ano civil" com "parado há N dias" — quem comprou em janeiro era
 * ao mesmo tempo "ativo do ano" e "parado há +180 dias", e o modelo
 * desempatava sozinho. Sobreposição de critério é convite ao palpite.
 */

/** Status comercial do cliente. Ordem = severidade crescente. */
export type StatusCliente = "ativo" | "morno" | "frio" | "prospeccao";

/** Limiares da janela móvel, em dias. Mexer AQUI muda o sistema inteiro. */
export const LIMIAR_ATIVO_DIAS = 60; // < 60  → ativo
export const LIMIAR_FRIO_DIAS = 180; // > 180 → frio

/**
 * Classifica pelo nº de dias desde a última compra.
 * `null`/`undefined` = nunca comprou → prospecção (não é "frio": nunca esteve
 * quente, e tratar os dois igual manda o REP reconquistar quem nunca teve).
 */
export function statusPorDias(
  diasSemCompra: number | null | undefined,
): StatusCliente {
  if (diasSemCompra === null || diasSemCompra === undefined)
    return "prospeccao";
  if (diasSemCompra < LIMIAR_ATIVO_DIAS) return "ativo";
  if (diasSemCompra <= LIMIAR_FRIO_DIAS) return "morno";
  return "frio";
}

/** Mapa determinístico status → emoji. A IRIS usa ESTE, não escolhe cor. */
export const EMOJI_STATUS: Record<StatusCliente, string> = {
  ativo: "🟢",
  morno: "🟡",
  frio: "🔴",
  prospeccao: "🆕",
};

/** Rótulo em português, para a IRIS imprimir sem reescrever. */
export const ROTULO_STATUS: Record<StatusCliente, string> = {
  ativo: "ATIVO",
  morno: "MORNO",
  frio: "FRIO",
  prospeccao: "PROSPECÇÃO",
};

/**
 * Bloco pronto para anexar em cada linha devolvida por tool.
 * Os três campos juntos: assim o modelo não tem que combinar nada.
 */
export function statusCompleto(diasSemCompra: number | null | undefined): {
  status: StatusCliente;
  status_rotulo: string;
  status_emoji: string;
} {
  const status = statusPorDias(diasSemCompra);
  return {
    status,
    status_rotulo: ROTULO_STATUS[status],
    status_emoji: EMOJI_STATUS[status],
  };
}

/**
 * A legenda que a IRIS reproduz — derivada dos MESMOS limiares, nunca digitada
 * à mão. Se alguém mudar `LIMIAR_FRIO_DIAS`, a legenda muda junto; a alternativa
 * (texto fixo em algum prompt) é como a legenda começou a divergir da régua.
 */
export function legendaStatus(): string {
  return [
    `${EMOJI_STATUS.ativo} ${ROTULO_STATUS.ativo} — comprou há menos de ${LIMIAR_ATIVO_DIAS} dias`,
    `${EMOJI_STATUS.morno} ${ROTULO_STATUS.morno} — parado entre ${LIMIAR_ATIVO_DIAS} e ${LIMIAR_FRIO_DIAS} dias`,
    `${EMOJI_STATUS.frio} ${ROTULO_STATUS.frio} — parado há mais de ${LIMIAR_FRIO_DIAS} dias`,
    `${EMOJI_STATUS.prospeccao} ${ROTULO_STATUS.prospeccao} — nunca comprou`,
  ].join(" · ");
}

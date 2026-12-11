/**
 * F11 R-1 — a confirmação de `preparar_rascunho_pedido` exige que a PRÉVIA tenha sido mostrada num turno ANTERIOR do
 * usuário. Um «turno» é uma requisição de `/iris/chat` (uma mensagem do REP): o `chat.controller` carimba `ctx.turnoId`
 * (uuid novo por requisição). O laço de tool-use roda DENTRO de uma requisição, então prévia e confirmação no mesmo
 * `turnoId` = o modelo pediu a prévia e confirmou sozinho, sem o REP ter lido nem dito «pode».
 *
 * Guardado em memória (por processo), com validade. Perdeu (reinício, outra instância, expirou) = a confirmação é
 * recusada e a prévia é mostrada de novo: o erro cai sempre para o lado seguro (nada gravado sem o REP ter visto).
 */
const VALIDADE_MS = 2 * 3600 * 1000;
const TETO = 2000;

const emitidas = new Map<string, Map<string, number>>();

const chave = (tenant: string, userId: number, previaId: string) =>
  `${tenant}|${userId}|${previaId}`;

function podar(agora: number): void {
  for (const [k, turnos] of emitidas) {
    for (const [t, quando] of turnos)
      if (agora - quando > VALIDADE_MS) turnos.delete(t);
    if (turnos.size === 0) emitidas.delete(k);
  }
  while (emitidas.size > TETO) emitidas.delete(emitidas.keys().next().value!);
}

/** Registra que esta prévia foi mostrada no turno `turnoId`. Sem `turnoId` não registra (não há como provar o turno). */
export function registrarPreviaEmitida(
  tenant: string,
  userId: number,
  previaId: string,
  turnoId: string | undefined,
  agora: number = Date.now(),
): void {
  if (!turnoId) return;
  podar(agora);
  const k = chave(tenant, userId, previaId);
  const turnos = emitidas.get(k) ?? new Map<string, number>();
  turnos.set(turnoId, agora);
  emitidas.set(k, turnos);
}

/**
 * A prévia foi mostrada em algum turno DIFERENTE do atual (e ainda vale) E não foi (re)emitida neste turno? Se o modelo
 * pediu a prévia de novo agora, o REP ainda não viu esta versão: não vale. Sem `turnoId` atual = não.
 */
export function previaVistaEmTurnoAnterior(
  tenant: string,
  userId: number,
  previaId: string,
  turnoAtual: string | undefined,
  agora: number = Date.now(),
): boolean {
  if (!turnoAtual) return false;
  podar(agora);
  const turnos = emitidas.get(chave(tenant, userId, previaId));
  if (!turnos) return false;
  if (turnos.has(turnoAtual)) return false;
  return turnos.size > 0;
}

/**
 * Prévia das ferramentas de escrita (`confirmacaoComPrevia.ts`). Só vale o que foi mostrado na ÚLTIMA mensagem com
 * prévia daquela ferramenta: a de um turno novo descarta as anteriores (o REP que viu outra proposta não confirma a velha).
 */
export function registrarPreviaDaFerramenta(
  tenant: string,
  userId: number,
  ferramenta: string,
  previaId: string,
  turnoId: string | undefined,
  agora: number = Date.now(),
): void {
  if (!turnoId) return;
  const prefixo = chave(tenant, userId, `${ferramenta}:`);
  for (const [k, turnos] of emitidas)
    if (k.startsWith(prefixo) && !turnos.has(turnoId)) emitidas.delete(k);
  registrarPreviaEmitida(tenant, userId, previaId, turnoId, agora);
}

/** Uma prévia vale uma gravação. */
export function consumirPrevia(
  tenant: string,
  userId: number,
  previaId: string,
): void {
  emitidas.delete(chave(tenant, userId, previaId));
}

/** Só para teste. */
export function limparPreviasEmitidas(): void {
  emitidas.clear();
}

/**
 * Entitlement SERVER-SIDE da IRIS-de-chat (F5, D-09 do F2-spec-conversa.md §2,
 * revisado pelo D-11).
 *
 * "não confiar só no frontend — lição do fail-open" (2026-07-07, o auth
 * middleware do V1 comparava tipos errados e sempre devolvia `true`). Aqui o
 * gate roda no backend, sobre o JWT, antes de qualquer chamada ao modelo.
 *
 * D-11 (Hamilton, 2026-07-11 — "auto-atendimento do REP → entitle o REP"): o
 * chat da IRIS é AUTO-ATENDIMENTO DO REPRESENTANTE (D-01), então o gate é o
 * PLANO DE IA ATIVO (`iaAtiva`) — NÃO "role ≥ gerência". O D-09 original pedia
 * gerência+, mas a prova ao vivo da F5 escancarou a contradição: quem é ≥
 * gerência cai como `isMaster` (sem carteira própria) em `resolveVendedorScope`,
 * e o REP (role `user`, o alvo do produto) era justamente quem NÃO passava —
 * construíamos pro REP e o trancávamos pra fora. Corrigido: o plano de IA é o
 * porteiro; QUEM é a carteira é decidido depois, pelo escopo do JWT
 * (`resolveVendedorScope` no handler): REP com `venId` conversa; master/
 * sem-vínculo recebe recusa honesta até o seletor de vendedor chegar (F7).
 *
 * Ou seja: este gate responde "esse usuário PAGA a IRIS?" — não "de quem é a
 * carteira dele?". São dois concerns distintos, de propósito (o segundo é o
 * escopo, no handler).
 */
import { JwtPayload } from "../../middleware/auth";

export function podeUsarIrisChat(user: JwtPayload | undefined): boolean {
  if (!user) return false;
  // O plano de IA (flag do master, vinda do token) é o ÚNICO gate de acesso ao
  // recurso. Sem role mínima: o alvo é o REP (role `user`), e barrá-lo por role
  // era a contradição que o D-11 desfez.
  return user.iaAtiva === true;
}

/**
 * QUEM PERGUNTA — a única função que monta o `Quem` das conversas guardadas (F6b).
 *
 * O chat e as três rotas de `/iris/conversas` chamam ESTA função. Duas cópias desta conta seriam duas chances de
 * vazar: uma delas esqueceria o `vendedorId`, a outra leria `ehGestor` do lugar errado, e a diferença só apareceria
 * no dia em que um REP visse a conversa do colega.
 *
 * A regra é a que já existe, sem inventar nada: `escopo = "propria"` quando `recorteDeCarteira(ctx)` é verdadeiro
 * (interruptor `IRIS_CARTEIRA_PROPRIA` ligado, quem pergunta não é gestor, tem carteira e a empresa recorta por
 * vendedor) — e aí o `vendedorId` vem de `resolvePersonalVendedor`. Qualquer outro caso é `"empresa"`.
 *
 * `vendedorId` chega separado do `ctx` de propósito: no chat ele já é o resultado de `resolvePersonalVendedor`, e no
 * `ctx` ele vira `SEM_CARTEIRA` (0) quando o gestor não tem vínculo. Ler do `ctx` transformaria "sem carteira" em
 * "vendedor 0".
 */
import {
  recorteDeCarteira,
  type ContextoDeRecorte,
} from "../tools/_carteira-propria";
import type { Quem } from "./tipos";

/**
 * `escopo: "propria"` exige vendedor: sem vínculo não há carteira própria para recortar, então cai em `"empresa"`.
 * O banco também recusa (`ck_iris_turno_escopo_vendedor`), mas a recusa certa é aqui — antes de qualquer SQL.
 */
export function montarQuem(p: {
  usuarioId: number;
  vendedorId: number | null;
  ctx: ContextoDeRecorte;
}): Quem {
  if (p.vendedorId !== null && recorteDeCarteira(p.ctx)) {
    return {
      usuarioId: p.usuarioId,
      escopo: "propria",
      vendedorId: p.vendedorId,
    };
  }
  return { usuarioId: p.usuarioId, escopo: "empresa" };
}

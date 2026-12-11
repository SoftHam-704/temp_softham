import type { Request } from "express";
import { ADMIN_ROLES } from "./scope";

/**
 * Quem VÊ a meta (D-13, Hamilton 04/12/2026: a D-PF-03 vale no sistema todo — o REP não vê meta; D-17, Hamilton
 * 07/12/2026: fecha a parte de meta da D-10 do war game de níveis). SÓ o PAPEL de gestor (`ADMIN_ROLES`) vê, SEMPRE:
 * o interruptor «carteira por vendedor» / «todos atendem todos» NÃO abre mais a meta (ele continua valendo para a
 * carteira, não para a meta). Todo portão de meta do sistema passa por aqui.
 * GRAVAR a meta é outra regra, pelo PAPEL (`requireLevel(LEVEL.GERENCIA)` na rota).
 * Passe o request ORIGINAL (o do JWT), nunca o rebaixado a pessoal. Sem banco: não há o que falhar.
 */
export async function podeVerMeta(req: Request): Promise<boolean> {
  return ADMIN_ROLES.has(String(req.user?.role ?? ""));
}

export const CODIGO_META_SO_GESTOR = "META_SO_CARTEIRA_INTEIRA";
export const MENSAGEM_META_SO_GESTOR =
  "A meta aparece só para quem enxerga a carteira inteira. Peça ao responsável pelo escritório.";

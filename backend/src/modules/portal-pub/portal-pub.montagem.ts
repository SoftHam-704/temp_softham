/**
 * MONTAGEM CONDICIONAL do portal público. O `app.ts` só chega aqui (por `require`) com o interruptor ligado: desligado, este
 * arquivo e o resto do módulo nem entram na memória do processo. A montagem repete a pergunta (interruptor E schema na lista)
 * e cada requisição a repete de novo em `comLink`: desligar é editar o ambiente, sem deploy de código.
 */
import type { Express } from "express";
import { env } from "../../config/env";
import { portalAbertoPara } from "./portal-pub.interruptores";
import { portalPubRoutes } from "./portal-pub.routes";

export const CAMINHO_DO_PORTAL = "/portal-pub";

/** `true` se montou. Desligado ou schema fora da lista = nada é montado (404 em qualquer caminho). */
export function montarPortalPub(app: Express): boolean {
  if (!portalAbertoPara(env.TENANT_SCHEMA)) return false;
  app.use(CAMINHO_DO_PORTAL, portalPubRoutes);
  return true;
}

import { Router } from "express";
import { authMiddleware } from "../../middleware/auth";
import { sigiloComissao } from "../../shared/sigiloComissao";
import { requirePermission } from "../../shared/permissoes";
import {
  listGruposHandler,
  getGrupoHandler,
  createGrupoHandler,
  updateGrupoHandler,
  deleteGrupoHandler,
} from "./grupos.controller";

/**
 * Namespace /grupos — porte dos 5 endpoints do V1
 * (`RepOne/backend/src/modules/grupos/grupos.routes.ts`). Ver
 * `grupos.controller.ts` pras correções do Rito.
 *
 * Sem `writeGuard`/escopo de carteira, mesma decisão de `setores.routes.ts`.
 */
export const gruposRoutes = Router();

gruposRoutes.use(authMiddleware);
/* Sigilo do % de comissão: só master vê/grava (shared/sigiloComissao.ts). */
gruposRoutes.use(sigiloComissao);
gruposRoutes.use(requirePermission("grupos-produtos"));

gruposRoutes.get("/", listGruposHandler);
gruposRoutes.get("/:id", getGrupoHandler);
gruposRoutes.post("/", createGrupoHandler);
gruposRoutes.put("/:id", updateGrupoHandler);
gruposRoutes.delete("/:id", deleteGrupoHandler);

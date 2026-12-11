import { Router } from "express";
import { authMiddleware } from "../../middleware/auth";
import { requirePermission } from "../../shared/permissoes";
import {
  listGrupoDescHandler,
  getGrupoDescHandler,
  createGrupoDescHandler,
  updateGrupoDescHandler,
  deleteGrupoDescHandler,
} from "./grupo-desc.controller";

/**
 * Namespace /grupo-desc — porte dos 5 endpoints do V1
 * (`RepOne/backend/src/modules/grupo-desc/grupo-desc.routes.ts`). Ver
 * `grupo-desc.controller.ts` pras correções do Rito.
 *
 * Sem `writeGuard`/escopo de carteira, mesma decisão de `setores.routes.ts`.
 */
export const grupoDescRoutes = Router();

grupoDescRoutes.use(authMiddleware);
grupoDescRoutes.use(requirePermission("grupos-descontos"));

grupoDescRoutes.get("/", listGrupoDescHandler);
grupoDescRoutes.get("/:id", getGrupoDescHandler);
grupoDescRoutes.post("/", createGrupoDescHandler);
grupoDescRoutes.put("/:id", updateGrupoDescHandler);
grupoDescRoutes.delete("/:id", deleteGrupoDescHandler);

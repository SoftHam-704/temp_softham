import { Router } from "express";
import { authMiddleware } from "../../middleware/auth";
import { requirePermission } from "../../shared/permissoes";
import {
  listTransportadorasHandler,
  getTransportadoraHandler,
  createTransportadoraHandler,
  updateTransportadoraHandler,
  deleteTransportadoraHandler,
} from "./transportadoras.controller";

/**
 * Namespace /transportadoras — porte dos 5 endpoints do V1
 * (`RepOne/backend/src/modules/transportadoras/transportadoras.routes.ts`).
 * Ver `transportadoras.controller.ts` pras correções do Rito.
 *
 * Sem `writeGuard`/escopo de carteira, mesma decisão de `setores.routes.ts`.
 */
export const transportadorasRoutes = Router();

transportadorasRoutes.use(authMiddleware);
transportadorasRoutes.use(requirePermission("transportadoras"));

transportadorasRoutes.get("/", listTransportadorasHandler);
transportadorasRoutes.get("/:id", getTransportadoraHandler);
transportadorasRoutes.post("/", createTransportadoraHandler);
transportadorasRoutes.put("/:id", updateTransportadoraHandler);
transportadorasRoutes.delete("/:id", deleteTransportadoraHandler);

import { Router } from "express";
import { authMiddleware } from "../../middleware/auth";
import { requirePermission } from "../../shared/permissoes";
import { escritaDe } from "../../shared/permissoesRotas";
import {
  listSetoresHandler,
  getSetorHandler,
  createSetorHandler,
  updateSetorHandler,
  deleteSetorHandler,
} from "./setores.controller";

/**
 * Namespace /setores — porte dos 5 endpoints do V1
 * (`RepOne/backend/src/modules/setores/setores.routes.ts`). Ver
 * `setores.controller.ts` pras correções do Rito.
 *
 * Sem `writeGuard`/escopo de carteira de propósito (decisão da spec da
 * missão): catálogo é ferramenta de trabalho do REP (setor/região/grupo),
 * não registro administrativo como vendedor — restringir a escrita
 * quebraria o uso normal do dia a dia.
 */
export const setoresRoutes = Router();

setoresRoutes.use(authMiddleware);
setoresRoutes.use(requirePermission(escritaDe("setores")));

setoresRoutes.get("/", listSetoresHandler);
setoresRoutes.get("/:id", getSetorHandler);
setoresRoutes.post("/", createSetorHandler);
setoresRoutes.put("/:id", updateSetorHandler);
setoresRoutes.delete("/:id", deleteSetorHandler);

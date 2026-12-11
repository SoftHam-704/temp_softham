import { Router } from "express";
import { authMiddleware } from "../../middleware/auth";
import { requirePermission } from "../../shared/permissoes";
import { escritaDe } from "../../shared/permissoesRotas";
import {
  listRegioesHandler,
  getRegiaoHandler,
  createRegiaoHandler,
  updateRegiaoHandler,
  deleteRegiaoHandler,
  listCidadesRegiaoHandler,
  addCidadeRegiaoHandler,
  removeCidadeRegiaoHandler,
} from "./regioes.controller";

/**
 * Namespace /regioes — porte dos 6 endpoints do V1 (SEM `GET /api/cidades`,
 * que virou `/aux/cidades` — catálogo global, não pertence a `/regioes`, ver
 * `auxiliary.routes.ts`). Ver `regioes.controller.ts` pras correções do Rito.
 *
 * Sem `writeGuard`/escopo de carteira, mesma decisão de `setores.routes.ts`.
 */
export const regioesRoutes = Router();

regioesRoutes.use(authMiddleware);
regioesRoutes.use(requirePermission(escritaDe("regioes")));

regioesRoutes.get("/", listRegioesHandler);
regioesRoutes.get("/:id", getRegiaoHandler);
regioesRoutes.post("/", createRegiaoHandler);
regioesRoutes.put("/:id", updateRegiaoHandler);
regioesRoutes.delete("/:id", deleteRegiaoHandler);

// ── cidades_regioes — vínculo M:M região×cidades (sem PUT no V1) ────────────
regioesRoutes.get("/:id/cidades", listCidadesRegiaoHandler);
regioesRoutes.post("/:id/cidades", addCidadeRegiaoHandler);
regioesRoutes.delete("/:id/cidades/:cidId", removeCidadeRegiaoHandler);

import { Router } from "express";
import { authMiddleware } from "../../middleware/auth";
import { requirePermission } from "../../shared/permissoes";
import {
  atualizarHandler,
  coberturaHandler,
  criarHandler,
  escritaHandler,
  listarHandler,
  opcoesHandler,
  porIdHandler,
  progressoHandler,
  simularHandler,
} from "./campanhas.controller";

/**
 * Namespace /campanhas — Campanhas (Onda 3). Porte do V1 `/api/campaigns` (list, simulate, create, update, auto-progress,
 * sellout-coverage). O lançamento manual de progresso (`/tracking`) NÃO foi portado (R-5 do controller). Sem DELETE,
 * como no V1: campanha que não vale mais vira CANCELADA. Tela `campanhas` (índice 204 do V1). Rotas fixas antes de `/:id`.
 */
export const campanhasRoutes = Router();

campanhasRoutes.use(authMiddleware);

const ver = requirePermission("campanhas", { flag: "ver" });
const tela = requirePermission("campanhas");

campanhasRoutes.get("/escrita", tela, escritaHandler);
campanhasRoutes.get("/opcoes", tela, opcoesHandler);
campanhasRoutes.get("/cobertura-sellout", tela, coberturaHandler);
// POST que só LÊ (a simulação não grava nada): exige `ver`, não `incluir`
campanhasRoutes.post("/simular", ver, simularHandler);
campanhasRoutes.get("/", tela, listarHandler);
campanhasRoutes.post("/", tela, criarHandler);
campanhasRoutes.get("/:id", tela, porIdHandler);
campanhasRoutes.put("/:id", tela, atualizarHandler);
campanhasRoutes.get("/:id/progresso", tela, progressoHandler);

import { Router } from "express";
import { authMiddleware } from "../../middleware/auth";
import { requirePermission } from "../../shared/permissoes";
import {
  listAreaAtuacaoHandler,
  getAreaAtuacaoHandler,
  createAreaAtuacaoHandler,
  updateAreaAtuacaoHandler,
  deleteAreaAtuacaoHandler,
} from "./area-atuacao.controller";

/**
 * Namespace `/area-atuacao` — catálogo FECHADO (ver o cabeçalho do controller).
 *
 * Só `authMiddleware`: a leitura é livre pra qualquer logado e a escrita tem
 * porteiro PRÓPRIO dentro dos handlers (`exigeSuperadmin`), não o
 * `requireMasterWrite` que usamos em `sellers`/`price-tables`. É deliberado:
 * aqui não basta ser master do tenant — a lista é da FROTA, e mexer nela é da
 * equipe SoftHam. Master é dono do próprio negócio; superadmin é dono do
 * catálogo compartilhado.
 */
export const areaAtuacaoRoutes = Router();

areaAtuacaoRoutes.use(authMiddleware);
areaAtuacaoRoutes.use(requirePermission("area-atuacao"));

areaAtuacaoRoutes.get("/", listAreaAtuacaoHandler);
areaAtuacaoRoutes.get("/:id", getAreaAtuacaoHandler);
areaAtuacaoRoutes.post("/", createAreaAtuacaoHandler);
areaAtuacaoRoutes.put("/:id", updateAreaAtuacaoHandler);
areaAtuacaoRoutes.delete("/:id", deleteAreaAtuacaoHandler);

import { Router } from "express";
import { authMiddleware } from "../../middleware/auth";
import { requirePermission } from "../../shared/permissoes";
import {
  atualizarHandler,
  categoriasHandler,
  criarHandler,
  escritaHandler,
  excluirHandler,
  listarHandler,
  porIdHandler,
  resumoHandler,
} from "./despesas.controller";

/**
 * Namespace /despesas — Despesas de Viagem (Onda 3). Porte dos 4 endpoints do V1 + edição, resumo no banco, categorias e
 * o estado da escrita. Tela `despesas` (catálogo de permissões). Rotas fixas ANTES de `/:id`.
 */
export const despesasRoutes = Router();

despesasRoutes.use(authMiddleware);
despesasRoutes.use(requirePermission("despesas"));

despesasRoutes.get("/categorias", categoriasHandler);
despesasRoutes.get("/escrita", escritaHandler);
despesasRoutes.get("/resumo", resumoHandler);
despesasRoutes.get("/", listarHandler);
despesasRoutes.post("/", criarHandler);
despesasRoutes.get("/:id", porIdHandler);
despesasRoutes.put("/:id", atualizarHandler);
despesasRoutes.delete("/:id", excluirHandler);

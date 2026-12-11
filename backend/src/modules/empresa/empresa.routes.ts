/**
 * Namespace /empresa — os DADOS DA EMPRESA do tenant.
 *
 * 🔴 As duas rotas exigem MASTER (Hamilton, 2026-08-30). No V1 o `GET` era
 * liberado a qualquer autenticado, e devolvia CNPJ, inscrição estadual e as
 * colunas de credencial de banco — o menu dizia `minLevel: 3` e a API não
 * sabia. Ver o comentário do controller.
 */
import { Router } from "express";
import { authMiddleware } from "../../middleware/auth";
import { requireLevel, LEVEL } from "../../shared/roles";
import { getEmpresaHandler, updateEmpresaHandler } from "./empresa.controller";

export const empresaRoutes = Router();

empresaRoutes.use(authMiddleware, requireLevel(LEVEL.MASTER));

empresaRoutes.get("/", getEmpresaHandler);
empresaRoutes.put("/", updateEmpresaHandler);

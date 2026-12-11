import { Router } from "express";
import { authMiddleware } from "../../middleware/auth";
import {
  industriasHandler,
  vendedoresHandler,
  regioesHandler,
  regiaoByCidadeHandler,
  transportadorasHandler,
  gruposHandler,
  priceTablesHandler,
  clientesHandler,
  redesLojaHandler,
  grupoDescHandler,
  cnpjHandler,
  cidadesHandler,
} from "./auxiliary.controller";

/**
 * Namespace /aux — Fase 2 (missão "HOME VIVA"). Endpoints de APOIO a
 * formulário (selects/autocomplete/consulta de CNPJ) consumidos pelos forms
 * de `frontend/src/lib/forms/*.ts` — porte VERBATIM dos 11 endpoints do V1
 * (`RepOne/backend/src/modules/auxiliary/auxiliary.routes.ts`). Todos exigem
 * `authMiddleware` (o V1 também pedia `tenantMiddleware`, que este projeto
 * não tem — o pool já nasce fixo no schema do tenant do laboratório).
 */
export const auxiliaryRoutes = Router();

auxiliaryRoutes.use(authMiddleware);

auxiliaryRoutes.get("/industrias", industriasHandler);
auxiliaryRoutes.get("/vendedores", vendedoresHandler);
auxiliaryRoutes.get("/regioes", regioesHandler);
auxiliaryRoutes.get("/regiao-by-cidade/:cidId", regiaoByCidadeHandler);
auxiliaryRoutes.get("/transportadoras", transportadorasHandler);
auxiliaryRoutes.get("/grupos/:industria", gruposHandler);
auxiliaryRoutes.get("/price-tables/:industria", priceTablesHandler);
auxiliaryRoutes.get("/clientes", clientesHandler);
auxiliaryRoutes.get("/redes-loja", redesLojaHandler);
auxiliaryRoutes.get("/grupo-desc", grupoDescHandler);
auxiliaryRoutes.get("/cnpj/:cnpj", cnpjHandler);
// Missão "5 catálogos" (2026-08-03) — catálogo global de cidades, ver
// `cidadesHandler` pra por que mora aqui e não em /regioes.
auxiliaryRoutes.get("/cidades", cidadesHandler);

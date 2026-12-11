import { Router } from "express";
import { authMiddleware } from "../../middleware/auth";
import { sigiloComissao } from "../../shared/sigiloComissao";
import { requirePermission } from "../../shared/permissoes";
import { requireMasterWrite } from "../../shared/writeGuard";
import { LEVEL, requireLevel } from "../../shared/roles";
import {
  listSellersHandler,
  listSellerUserOptionsHandler,
  getSellerHandler,
  createSellerHandler,
  updateSellerHandler,
  deleteSellerHandler,
  listSellerIndustriesHandler,
  addSellerIndustryHandler,
  updateSellerIndustryHandler,
  deleteSellerIndustryHandler,
  listSellerRegionsHandler,
  addSellerRegionHandler,
  deleteSellerRegionHandler,
  listSellerMetasHandler,
  createSellerMetaHandler,
  updateSellerMetaHandler,
  deleteSellerMetaHandler,
} from "./sellers.controller";

/**
 * Namespace /sellers — porte dos 16 endpoints do V1
 * (`RepOne/backend/src/modules/sellers/sellers.routes.ts`). Ver
 * `sellers.controller.ts` pras correções do Rito (R-1..R-8).
 *
 * 🔴 R-2 — o V1 só tinha `authMiddleware`: qualquer autenticado criava,
 * editava e EXCLUÍA qualquer vendedor. `requireMasterWrite` (montado no
 * TOPO do router, igual `authMiddleware`) barra POST/PUT/DELETE pra quem
 * não é master/gerência — leitura continua livre pro tenant. Montado uma
 * vez aqui em vez de decorado rota a rota: sub-rota nova nasce protegida
 * por estar pendurada neste router (mesmo espírito do `guardIndustriaNoEscopo`
 * de `suppliers.routes.ts`, adaptado pro caso em que READ e WRITE têm
 * regras diferentes no mesmo path — ver `shared/writeGuard.ts`).
 */
export const sellersRoutes = Router();

sellersRoutes.use(authMiddleware);
/* Sigilo do % de comissão: só master vê/grava (shared/sigiloComissao.ts). */
sellersRoutes.use(sigiloComissao);
sellersRoutes.use(requirePermission("vendedores"));
sellersRoutes.use(
  requireMasterWrite("Apenas master/gerência pode alterar vendedores."),
);

// ── CRUD principal ───────────────────────────────────────────────────────────
sellersRoutes.get("/", listSellersHandler);
/* ANTES de `/:id`. Quem pode ligar vendedor a usuário (gerência para cima) é quem vê a lista de escolha. */
sellersRoutes.get(
  "/user-options",
  requireLevel(LEVEL.GERENCIA),
  listSellerUserOptionsHandler,
);
sellersRoutes.get("/:id", getSellerHandler);
sellersRoutes.post("/", createSellerHandler);
sellersRoutes.put("/:id", updateSellerHandler);
sellersRoutes.delete("/:id", deleteSellerHandler);

// ── vendedor_ind — indústrias que o vendedor atende + % comissão ─────────────
sellersRoutes.get("/:id/industries", listSellerIndustriesHandler);
sellersRoutes.post("/:id/industries", addSellerIndustryHandler);
sellersRoutes.put("/:id/industries/:industryId", updateSellerIndustryHandler);
sellersRoutes.delete(
  "/:id/industries/:industryId",
  deleteSellerIndustryHandler,
);

// ── vendedor_reg — regiões de atuação (sem PUT no V1 — só incluir/remover) ───
sellersRoutes.get("/:id/regions", listSellerRegionsHandler);
sellersRoutes.post("/:id/regions", addSellerRegionHandler);
sellersRoutes.delete("/:id/regions/:regionId", deleteSellerRegionHandler);

// ── vend_metas — metas anuais por indústria ───────────────────────────────────
sellersRoutes.get("/:id/metas", listSellerMetasHandler);
sellersRoutes.post("/:id/metas", createSellerMetaHandler);
sellersRoutes.put("/:id/metas/:metaId", updateSellerMetaHandler);
sellersRoutes.delete("/:id/metas/:metaId", deleteSellerMetaHandler);

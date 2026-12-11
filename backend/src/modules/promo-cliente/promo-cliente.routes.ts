import { Router } from "express";
import { authMiddleware } from "../../middleware/auth";
import { requirePermission } from "../../shared/permissoes";
import { leituraEscrita } from "../../shared/permissoesRotas";
import {
  desativarPromoHandler,
  importarPromoHandler,
  lerPromoHandler,
  listarPromosHandler,
  reimportarPromoHandler,
} from "./promo-cliente.controller";

/**
 * Namespace /promo-cliente — raspa R3b (V1 `promo-cliente.routes.ts`: list, import, desativar). A promo é do CLIENTE:
 * mesma permissão de `/clients` (leitura por Clientes ou Pedidos; escrita pela tela Clientes) e mesma carteira.
 */
export const promoClienteRoutes = Router();

promoClienteRoutes.use(authMiddleware);
promoClienteRoutes.use(
  requirePermission(leituraEscrita(["clientes", "pedidos"], "clientes")),
);

promoClienteRoutes.get("/", listarPromosHandler);
promoClienteRoutes.get("/:id", lerPromoHandler);
promoClienteRoutes.post("/", importarPromoHandler);
promoClienteRoutes.put("/:id", reimportarPromoHandler);
promoClienteRoutes.delete("/:id", desativarPromoHandler);

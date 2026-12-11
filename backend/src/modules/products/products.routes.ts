import { Router } from "express";
import { authMiddleware } from "../../middleware/auth";
import { marcarRotaAdministrativa } from "../../shared/carteira";
import { requirePermission } from "../../shared/permissoes";
import { produtosPorRota } from "../../shared/permissoesRotas";
import { requireMasterWrite } from "../../shared/writeGuard";
import {
  getPriceTablesHandler,
  getCatalogHandler,
  getProductDetailHandler,
  getPricesForOrderHandler,
  getProductsWithPricesHandler,
  saveProductHandler,
  deleteProductHandler,
  getProductPurchaseHistoryHandler,
  getProductSalesSummaryHandler,
  guardProdutoNoEscopo,
} from "./products.controller";

/**
 * Namespace /products — porte dos 9 endpoints do V1
 * (`RepOne/backend/src/modules/products/products.routes.ts`). Ver
 * `products.controller.ts` pras correções do Rito.
 *
 * 🔴 `requireMasterWrite` (mesmo helper de `sellers.routes.ts`) montado no
 * TOPO do router: barra POST/DELETE pra quem não é master/gerência — leitura
 * (catálogo, tabelas, detalhe, preços do pedido) continua livre pro tenant,
 * filtrada por carteira em cada handler/guard. O V1 não tinha NENHUMA
 * restrição de escrita aqui (`qualquer autenticado apaga produto de
 * qualquer indústria` — spec da missão, item 1).
 *
 * Ordem das rotas É a mesma do V1 de propósito (mais específica primeiro):
 * `/tables/:x`, `/catalog/:x`, `/detail/:x`, `/prices-for-order`, `/save`
 * ANTES da rota genérica `/:industria` (GET) — senão `/tables/7` seria
 * capturado como `industria = "tables"`.
 */
export const productsRoutes = Router();

productsRoutes.use(authMiddleware);
/* Escritas deste roteador são ADMINISTRATIVAS: declaradas aqui, explicitamente (o verbo HTTP sozinho não decide). */
productsRoutes.use(marcarRotaAdministrativa);
productsRoutes.use(requirePermission(produtosPorRota));
productsRoutes.use(
  requireMasterWrite("Apenas master/gerência pode alterar produtos."),
);

productsRoutes.get("/tables/:industria", getPriceTablesHandler);
productsRoutes.get("/catalog/:industria", getCatalogHandler);
productsRoutes.get("/prices-for-order", getPricesForOrderHandler);
// tabela passada como ?tabela= pra evitar problema com "/" no nome da tabela
productsRoutes.get("/detail/:proId", getProductDetailHandler);
productsRoutes.post("/save", saveProductHandler);

// 🔴 RITO — sub-rotas de `:proId` que não tocam `cad_prod` na query de
// negócio (`purchase-history`, `sales-summary`) passam pelo porteiro de
// escopo ANTES do handler — sub-rota nova nasce protegida. `/detail/:proId`
// e `DELETE /:proId` resolvem o escopo DENTRO da própria query (tocam
// `cad_prod` direto), mesmo padrão de `suppliers.routes.ts`.
productsRoutes.use("/:proId/purchase-history", guardProdutoNoEscopo);
productsRoutes.use("/:proId/sales-summary", guardProdutoNoEscopo);

productsRoutes.get("/:industria", getProductsWithPricesHandler);
productsRoutes.delete("/:proId", deleteProductHandler);
productsRoutes.get(
  "/:proId/purchase-history",
  getProductPurchaseHistoryHandler,
);
productsRoutes.get("/:proId/sales-summary", getProductSalesSummaryHandler);

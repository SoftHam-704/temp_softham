import { Router } from "express";
import { authMiddleware } from "../../middleware/auth";
import { marcarRotaAdministrativa } from "../../shared/carteira";
import { requirePermission } from "../../shared/permissoes";
import { tabelaOuCatalogo } from "../../shared/permissoesRotas";
import { requireMasterWrite } from "../../shared/writeGuard";
import {
  listAllPriceTablesHandler,
  getPriceTablesByIndustriaHandler,
  getPriceTableItemsHandler,
  getPriceTableGruposHandler,
  deletePriceTableProductHandler,
  deleteCatalogHandler,
  deletePriceTableHandler,
  renamePriceTableHandler,
  adjustLinearHandler,
  updateIpiHandler,
  updateStHandler,
  clearPrecoHandler,
  setDiscountGroupHandler,
  removeDiscountGroupHandler,
  removeProductGroupHandler,
  setPriceTableItemStatusHandler,
  setPriceTableStatusHandler,
  desativarTabelasVencidasHandler,
  importPriceTableHandler,
} from "./price-tables.controller";
import {
  gravarImportacaoArquivoHandler,
  previaImportacaoArquivoHandler,
} from "./importar-arquivo.controller";

/**
 * Namespace /price-tables — porte da LEVA 1 (17 dos 18 endpoints) do V1
 * (`RepOne/backend/src/modules/price-tables/price-tables.routes.ts`). O 18º
 * (`POST /import`) fica pra uma 2ª leva, sozinho — ~700 linhas de lógica de
 * colisão war-gameada (spec da missão). Ver `price-tables.controller.ts`
 * pras correções do Rito.
 *
 * 🔴 No V1 só `GET /` e `POST /desativar-vencidas` filtravam por carteira;
 * `DELETE /catalog/:industria` era master-only (`requireLevel(LEVEL.MASTER)`);
 * as outras 14 rotas não tinham restrição NENHUMA — qualquer autenticado
 * renomeava/reajustava/apagava tabela de preço de QUALQUER indústria.
 * `requireMasterWrite` (mesmo helper de `sellers.routes.ts`/`products.routes.ts`)
 * montado no TOPO do router — method-aware, barra TODO POST/PUT/PATCH/DELETE
 * pra quem não é master/gerência (superset do antigo master-only do catalog).
 * Leitura (GET) continua livre pro tenant, escopada por carteira DENTRO de
 * cada handler (`shared/scope.ts::temAcessoIndustria` /
 * `shared/orderScope.ts::buildIndustryScope`) — sub-rota nova nasce
 * protegida por estar pendurada neste router, sem depender de decorar cada
 * rota uma a uma (mesmo espírito de `sellers.routes.ts`).
 */
export const priceTablesRoutes = Router();

priceTablesRoutes.use(authMiddleware);
/* Escritas deste roteador são ADMINISTRATIVAS: declaradas aqui, explicitamente (o verbo HTTP sozinho não decide). */
priceTablesRoutes.use(marcarRotaAdministrativa);
priceTablesRoutes.use(requirePermission(tabelaOuCatalogo));
priceTablesRoutes.use(
  requireMasterWrite("Apenas master/gerência pode alterar tabelas de preço."),
);

// ── GETs — escopo por carteira dentro de cada handler ────────────────────────
priceTablesRoutes.get("/", listAllPriceTablesHandler);
priceTablesRoutes.get("/:industria/items", getPriceTableItemsHandler);
/* ⚠️ `/:industria/grupos` ANTES de `/:industria` — o aviso é do V1 e continua
   valendo: a rota genérica casaria primeiro e engoliria esta. */
priceTablesRoutes.get("/:industria/grupos", getPriceTableGruposHandler);
priceTablesRoutes.get("/:industria", getPriceTablesByIndustriaHandler);

// ── DELETEs — mais específico primeiro (mesma ordem do V1) ───────────────────
priceTablesRoutes.delete(
  "/product/:industria/:productId",
  deletePriceTableProductHandler,
);
// Apaga produtos + preços da indústria INTEIRA, em cascata — irreversível.
// Master-only via requireMasterWrite (topo) + confirmação explícita
// `?confirmar=<nome-da-indústria>` dentro do handler (correção do Rito, item 7).
priceTablesRoutes.delete("/catalog/:industria", deleteCatalogHandler);
priceTablesRoutes.delete("/:industria", deletePriceTableHandler);

// ── PUTs ───────────────────────────────────────────────────────────────────
priceTablesRoutes.put("/rename/:industria", renamePriceTableHandler);
priceTablesRoutes.put("/adjust-linear/:industria", adjustLinearHandler);
priceTablesRoutes.put("/update-ipi/:industria", updateIpiHandler);
priceTablesRoutes.put("/update-st/:industria", updateStHandler);
priceTablesRoutes.put("/clear-preco/:industria", clearPrecoHandler);
priceTablesRoutes.put(
  "/set-discount-group/:industria",
  setDiscountGroupHandler,
);
priceTablesRoutes.put(
  "/remove-discount-group/:industria",
  removeDiscountGroupHandler,
);
priceTablesRoutes.put(
  "/remove-product-group/:industria",
  removeProductGroupHandler,
);

// ── PATCHes — status (tabela inteira / item único) ─────────────────────────────
priceTablesRoutes.patch(
  "/product/:industria/:productId/status",
  setPriceTableItemStatusHandler,
);
priceTablesRoutes.patch("/:industria/status", setPriceTableStatusHandler);

// ── POST — desativação em massa de tabelas vencidas (é escrita → master-only) ──
priceTablesRoutes.post("/desativar-vencidas", desativarTabelasVencidasHandler);

// ── POST /import — LEVA 2, a rota mais perigosa do módulo (sobrescreve preço) ──
// `requireMasterWrite` (topo do router) já barra quem não é master/gerência
// ANTES de chegar no handler — nenhuma checagem de escopo extra por indústria
// é necessária aqui (master tem a carteira inteira por definição, mesma
// disciplina do `deleteCatalogHandler`/`saveProductHandler`). Ver o cabeçalho
// de `importPriceTableHandler` (`price-tables.controller.ts`) pras 4
// correções do Rito + o achado extra (fn_upsert_produto sem p_permite_sufixo
// → ramo 'suffix' bloqueado com 501, TODO(DDL)).
priceTablesRoutes.post("/import", importPriceTableHandler);

// ── Enviar arquivo + prévia antes de gravar (Onda 2, 2.7): a prévia NUNCA grava; o gravar exige o `previaId` dela ──
priceTablesRoutes.post(
  "/importar-arquivo/previa",
  previaImportacaoArquivoHandler,
);
priceTablesRoutes.post(
  "/importar-arquivo/gravar",
  gravarImportacaoArquivoHandler,
);

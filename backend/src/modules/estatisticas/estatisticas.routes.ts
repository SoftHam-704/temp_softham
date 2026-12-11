/**
 * Namespace /estatisticas — o motor de pivot (substitui as 24 rotinas de "Estatísticos" do V1).
 *
 * Todos podem ver os mapas (decisão do Hamilton, 02/10/2026): sem restrição além do login. A tela
 * `estatisticas` continua existindo no catálogo de permissões, e um grupo PODE bloqueá-la — mas, sem grupo, libera.
 *
 * É uma LEITURA mesmo sendo POST (a espec é grande demais para a URL): por isso a flag é `ver`, e não `incluir`
 * (que é o que o verbo POST exigiria e bloquearia quem só pode ver).
 */
import { Router } from "express";
import { authMiddleware } from "../../middleware/auth";
import { requirePermission } from "../../shared/permissoes";
import { pivotVendasHandler } from "./estatisticas.controller";
import { ponteTrimestralHandler } from "./ponte.controller";
import { metaPorIndustriaHandler } from "./metaPorIndustria.controller";
import { itensDoPedidoHandler, pedidosHandler } from "./pedidos.controller";

export const estatisticasRoutes = Router();

estatisticasRoutes.use(authMiddleware);
estatisticasRoutes.use(requirePermission("estatisticas", { flag: "ver" }));

estatisticasRoutes.post("/vendas/pivot", pivotVendasHandler);
/* Ponte trimestral: a mesma consulta do cubo, com a ponte já montada (a tela só exibe). */
estatisticasRoutes.post("/vendas/ponte-trimestral", ponteTrimestralHandler);

/* Metas por Indústria (E4): meta × vendido × ritmo de cada indústria, com as contas da aba Metas do BI. */
/* Raspa R1 (30/11/2026): além de `estatisticas` (o roteador), a chave `metas` — a tela «Metas» do V1. */
estatisticasRoutes.post(
  "/vendas/meta-por-industria",
  requirePermission("metas", { flag: "ver" }),
  metaPorIndustriaHandler,
);

/* Mapa de Pedidos: a lista de vendas do período e as linhas de um pedido (só P e F — cotação nunca). */
estatisticasRoutes.get("/pedidos", pedidosHandler);
estatisticasRoutes.get(
  "/pedidos/:industria/:pedido/itens",
  itensDoPedidoHandler,
);

import { Router } from "express";
import { authMiddleware } from "../../middleware/auth";
import { requirePermission } from "../../shared/permissoes";
import {
  radarVendasHandler,
  homeDesempenhoHandler,
  homeAcompanhamentoHandler,
  homePorQueVariouHandler,
  homeCarteiraHandler,
  homeEvolucaoVendasHandler,
  homePeriodosHandler,
  homeMovimentosHandler,
  homeEvolucaoDiariaHandler,
  irisDescobriuHandler,
  irisDescobriuNarrarHandler,
} from "./bi.controller";
import {
  radarProdutosHandler,
  radarPlacarHandler,
} from "./radarVendas.controller";

/**
 * Namespace /bi — Estação 04 da Fábrica de BI (bi-designer), lado backend. Nasce fino
 * com o Radar de Vendas (fila de indústrias adormecidas por cliente, escopada por
 * vendedor); os próximos painéis de BI entram aqui do mesmo jeito.
 */
export const biRoutes = Router();

// ── Radar de Vendas (leitura) ─────────────────────────────────────────────────
biRoutes.get(
  "/radar-vendas",
  authMiddleware,
  requirePermission("bi"),
  radarVendasHandler,
);
// Aditivas (painel lateral e placar do Radar) — mesmo gate e mesmo escopo da fila.
biRoutes.get(
  "/radar-vendas/produtos",
  authMiddleware,
  requirePermission("bi"),
  radarProdutosHandler,
);
biRoutes.get(
  "/radar-vendas/placar",
  authMiddleware,
  requirePermission("bi"),
  radarPlacarHandler,
);

// ── Portal Home — vitais do gestor/REP no período selecionado (?ano=&mes=) ────
biRoutes.get("/home/desempenho", authMiddleware, homeDesempenhoHandler);
/* Rankings de acompanhamento (indústrias + grupos de loja) — ocupam o espaço
   dos cards vazios do home. Mesmo escopo/período dos outros vitais. */
biRoutes.get("/home/acompanhamento", authMiddleware, homeAcompanhamentoHandler);
/* Causa da variação (DMAIC etapa A): qual indústria explica quanto do movimento
   do mês. Comparação justa — os dois lados truncados no mesmo dia. */
biRoutes.get("/home/por-que-variou", authMiddleware, homePorQueVariouHandler);
biRoutes.get("/home/carteira", authMiddleware, homeCarteiraHandler);
biRoutes.get(
  "/home/evolucao-vendas",
  authMiddleware,
  homeEvolucaoVendasHandler,
);
biRoutes.get("/home/periodos", authMiddleware, homePeriodosHandler);
biRoutes.get("/home/movimentos", authMiddleware, homeMovimentosHandler);
biRoutes.get(
  "/home/evolucao-diaria",
  authMiddleware,
  homeEvolucaoDiariaHandler,
);

// ── IRIS descobriu — Fase 1: os detectores (o caldeirão de sinais) ────────────
biRoutes.get("/iris-descobriu", authMiddleware, irisDescobriuHandler);
// ── IRIS descobriu — Fase 2: o cérebro (LLM cura + narra o topo do caldeirão) ─
biRoutes.get(
  "/iris-descobriu/narrar",
  authMiddleware,
  irisDescobriuNarrarHandler,
);

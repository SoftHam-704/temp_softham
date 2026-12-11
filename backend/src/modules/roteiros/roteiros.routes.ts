import { Router } from "express";
import { authMiddleware } from "../../middleware/auth";
import { requirePermission } from "../../shared/permissoes";
import {
  clientesDoRoteiroHandler,
  sugerirRoteirosHandler,
  trajetoHandler,
  vendedoresDaViagemHandler,
} from "./roteiros.controller";

/**
 * Namespace `/roteiros` — o roteiro que já nasce pronto (ver o controller).
 * Só `authMiddleware`: é LEITURA de agregado da própria carteira, e o escopo
 * por vendedor entra dentro do handler via `buildIndustryScope`.
 */
export const roteirosRoutes = Router();

roteirosRoutes.use(authMiddleware);
roteirosRoutes.use(requirePermission("itinerarios"));
roteirosRoutes.get("/sugeridos", sugerirRoteirosHandler);
roteirosRoutes.get("/clientes", clientesDoRoteiroHandler);
roteirosRoutes.get("/vendedores", vendedoresDaViagemHandler);
roteirosRoutes.get("/trajeto", trajetoHandler);

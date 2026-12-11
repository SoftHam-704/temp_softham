import { Router } from "express";
import { authMiddleware } from "../../middleware/auth";
import {
  analisarCarteiraHandler,
  analisarSelloutHandler,
} from "./churn.controller";

/** `/churn` — leitura de agregado da própria carteira; o escopo por vendedor
 *  entra dentro do handler via `buildIndustryScope`. */
export const churnRoutes = Router();

churnRoutes.use(authMiddleware);
churnRoutes.get("/carteira", analisarCarteiraHandler);

/* Sell-out × sell-in — o que o cliente REVENDEU contra o que comprou de nós.
   Vive sob `/churn` porque responde à mesma pergunta ("quem estou perdendo?"),
   por outro ângulo: o churn olha o nosso histórico, este olha a prateleira. */
churnRoutes.get("/sellout", analisarSelloutHandler);

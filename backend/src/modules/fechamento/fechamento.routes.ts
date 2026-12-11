/**
 * `/fechamento` — o Fechamento do mês (D-PF-01: a janela mora em Estatísticos). Leitura de agregado da própria carteira:
 * o escopo entra no handler (`escopoDoRequest`). A tela que libera é a de Estatísticos (`estatisticas`, flag `ver`),
 * como os mapas: sem grupo de permissão, libera.
 */
import { Router } from "express";
import { authMiddleware } from "../../middleware/auth";
import { requirePermission } from "../../shared/permissoes";
import {
  fechamentoHandler,
  planilhaDoFechamentoHandler,
  sinalDoFechamentoHandler,
} from "./fechamento.controller";

/**
 * A porta da tela (Estatísticos, `ver`). Exportada para a tool `fechamento_do_mes` da IRIS passar pela MESMA porta da rota
 * (F5): quem não vê a janela também não recebe o fechamento pela conversa.
 */
export const portaDoFechamento = requirePermission("estatisticas", {
  flag: "ver",
});

export const fechamentoRoutes = Router();

fechamentoRoutes.use(authMiddleware);
fechamentoRoutes.use(portaDoFechamento);
fechamentoRoutes.get("/", fechamentoHandler);
/* F5 (25/11/2026): a linha do Feed na home — só o sinal (do dia 15 em diante, com fato forte), do mesmo cache. */
fechamentoRoutes.get("/sinal", sinalDoFechamentoHandler);
/* F9a (28/11/2026): as abas da planilha do plano de fechamento (o download é da F9b), do mesmo cache. */
fechamentoRoutes.get("/planilha", planilhaDoFechamentoHandler);

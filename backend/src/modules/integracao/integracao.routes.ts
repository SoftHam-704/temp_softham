import { Router } from "express";
import { autenticarConsumidor } from "./integracao.util";
import {
  clientesHandler,
  clientesIdsHandler,
  industriasIdsHandler,
  produtosIdsHandler,
  reconciliacaoCadastrosHandler,
  industriasHandler,
  pedidosHandler,
  pedidosIdsHandler,
  produtosHandler,
  reconciliacaoHandler,
  saudeHandler,
  usuariosHandler,
  vendedoresHandler,
} from "./integracao.controller";

/**
 * `/v1` — API de integração (fora a URL pública é `/api/v1`: o nginx tira o `/api`). Só GET. Autenticação por CHAVE DE
 * SERVIÇO (`INTEGRACAO_CHAVES`), nunca pelo JWT do usuário. Sem a variável, a API fica desligada (503).
 */
export const integracaoRoutes = Router();

integracaoRoutes.use(autenticarConsumidor);
integracaoRoutes.get("/saude", saudeHandler);
integracaoRoutes.get("/industrias", industriasHandler);
integracaoRoutes.get("/produtos", produtosHandler);
integracaoRoutes.get("/clientes", clientesHandler);
integracaoRoutes.get("/vendedores", vendedoresHandler);
integracaoRoutes.get("/usuarios", usuariosHandler);
integracaoRoutes.get("/pedidos", pedidosHandler);
integracaoRoutes.get("/pedidos/reconciliacao", reconciliacaoHandler);
integracaoRoutes.get("/pedidos/ids", pedidosIdsHandler);
integracaoRoutes.get("/reconciliacao/cadastros", reconciliacaoCadastrosHandler);
integracaoRoutes.get("/industrias/ids", industriasIdsHandler);
integracaoRoutes.get("/produtos/ids", produtosIdsHandler);
integracaoRoutes.get("/clientes/ids", clientesIdsHandler);

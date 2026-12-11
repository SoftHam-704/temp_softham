/**
 * Namespace `/iris` (F5, war-game IRIS-de-chat) — a rota de conversa e a
 * visibilidade da trava de orçamento. A `authMiddleware` valida o JWT
 * (assinatura); o entitlement (gerência+ e IA ativa) roda DENTRO do
 * `chatHandler` (D-09, servidor decide, não o frontend). F3
 * (`consultar_dados_livre`, dormente) e F4 (as nomeadas) já existem como
 * handlers; o catálogo ativo só anuncia tools tipadas.
 * importadas pelo controller — nada de rota própria pra elas.
 *
 * `GET /consumo` (Hamilton, 2026-07-31 — trava de orçamento de IA): só exige
 * `authMiddleware` (qualquer usuário logado vê o PRÓPRIO consumo) — não passa
 * por `podeUsarIrisChat` porque ler "quanto eu já gastei" não é usar a IRIS.
 */
import { schemaAtual } from "../../config/tenant";
import { Router } from "express";
import { authMiddleware } from "../../middleware/auth";
import { pool } from "../../config/db";
import { chatHandler } from "./chat.controller";
import { consumoHandler } from "./consumo.controller";
import { contratosHandler } from "./contratos.controller";
import { environmentHandler } from "./environment.controller";
import { panoramaHandler } from "./panorama.controller";
import { portaSombraEstadoHandler } from "./porta/estado";
import {
  confirmarHandler,
  consultarHandler,
  itensHandler,
  refazerHandler,
} from "./previas/previas.controller";
import { ligarPortaSombra } from "./porta/ligar";
import { criarRotasDeConversas } from "./conversas/rota";

export const irisRoutes = Router();

/* PORTA SOMBRA (war game Jev, Fase 5): registra o executor. Ligar/desligar
   continua sendo configuração de ambiente; tenants seguem limitados à allowlist. */
ligarPortaSombra();

/** `GET /iris/porta-sombra/estado` — contadores e avisos da sombra (sem conteúdo, sem chave). */
irisRoutes.get(
  "/porta-sombra/estado",
  authMiddleware,
  portaSombraEstadoHandler,
);

irisRoutes.post("/chat", authMiddleware, chatHandler);

/** Confirmação por botão das escritas (D3). Desligada por padrão (`IRIS_CONFIRMACAO_POR_BOTAO`). */
irisRoutes.get("/previas/:id", authMiddleware, consultarHandler);
irisRoutes.get("/previas/:id/itens", authMiddleware, itensHandler);
irisRoutes.post("/previas/:id/confirmar", authMiddleware, confirmarHandler);
irisRoutes.post("/previas/:id/refazer", authMiddleware, refazerHandler);
irisRoutes.get("/consumo", authMiddleware, consumoHandler);

/**
 * `GET /environment?q=` (2026-08-05) — a ponte com a CASCA (protótipo `aurora`).
 * Devolve um **Environment** (composição de objetos vivos), não texto. Só
 * `authMiddleware`: por enquanto é leitura de agregados da própria carteira,
 * o mesmo material que o BI já serve — não passa pelo entitlement de IA
 * porque não consome modelo nenhum, é SQL. Quando virar resposta gerada,
 * passa a valer a mesma trava do `chatHandler` (D-09).
 */
irisRoutes.get("/environment", authMiddleware, environmentHandler);

/**
 * `GET /panorama` (2026-10-05) — o "panorama do dia" que o modal mostra ao abrir, antes de qualquer pergunta (war game
 * `iris-cara` da casca). Determinístico: o painel da carteira, sem modelo, em cache de memória (10 min). Só
 * `authMiddleware`, como o `/environment` de carteira. Ver `panorama.controller.ts`.
 */
irisRoutes.get("/panorama", authMiddleware, panoramaHandler);

/**
 * `GET /contratos` (2026-09-15) — o registro de contratos de consulta, que a
 * casca usa para MEDIR o turno (C-03, C-10). Leitura de constante: não toca
 * banco nem modelo, só `authMiddleware`. O porquê da rota, e não do embutido,
 * está no `contratos.controller.ts`.
 */
irisRoutes.get("/contratos", authMiddleware, contratosHandler);

/**
 * CONVERSAS GUARDADAS (F6b) — `GET /iris/conversas`, `GET /iris/conversas/:id`,
 * `POST /iris/conversas/:id/esconder` (§3.4). Todas com `authMiddleware`, como o
 * resto do namespace. Com `IRIS_CONVERSAS` desligado (o padrão) as três respondem
 * 404 — igual a rota inexistente: não se anuncia caminho desligado. O gate de
 * schema e o entitlement rodam DENTRO dos handlers (`conversas/rota.ts`), que é
 * onde o `Quem` é montado pela mesma função que o chat usa.
 */
const conversas = criarRotasDeConversas({
  pool,
  /* Lido a cada requisição, já depois do `authMiddleware`. */
  get schemaDoTenant() {
    return schemaAtual();
  },
});
irisRoutes.get("/conversas", authMiddleware, conversas.listar);
irisRoutes.get("/conversas/:id", authMiddleware, conversas.ler);
irisRoutes.post("/conversas/:id/esconder", authMiddleware, conversas.esconder);

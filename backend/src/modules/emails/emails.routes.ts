import { Router } from "express";
import { authMiddleware } from "../../middleware/auth";
import { requirePermission } from "../../shared/permissoes";
import {
  destinatariosHandler,
  enviarHandler,
  opcoesHandler,
} from "./emails.controller";
import {
  anexoHandler,
  caixaHandler,
  estadoHandler,
  mensagemHandler,
  testarHandler,
} from "./emails.central.controller";

/**
 * Namespace /emails (Onda 3) — Envio de E-mails (tela `envio-emails`) e Central de E-mails (tela `central-emails`, só
 * leitura). Porte do V1 `/api/email` (filter-options, filter-clients, send-bulk) e `/api/email-central` (inbox-raw,
 * anexo, test-connection). O envio do PEDIDO continua no módulo de pedidos (não mora aqui).
 */
export const emailsRoutes = Router();

emailsRoutes.use(authMiddleware);

const envio = requirePermission("envio-emails");
const central = requirePermission("central-emails", { flag: "ver" });

emailsRoutes.get("/opcoes", envio, opcoesHandler);
emailsRoutes.get("/destinatarios", envio, destinatariosHandler);
emailsRoutes.post("/enviar", envio, enviarHandler);

emailsRoutes.get("/central/estado", central, estadoHandler);
emailsRoutes.get("/central/caixa", central, caixaHandler);
emailsRoutes.get("/central/mensagens/:uid", central, mensagemHandler);
emailsRoutes.get(
  "/central/mensagens/:uid/anexos/:indice",
  central,
  anexoHandler,
);
// POST que só LÊ (conecta e faz LOGIN; não grava nada): `ver`
emailsRoutes.post("/central/testar", central, testarHandler);

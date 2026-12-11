import { Router } from "express";
import { authMiddleware } from "../../middleware/auth";
import { requirePermission } from "../../shared/permissoes";
import { leituraEscrita } from "../../shared/permissoesRotas";
import { exigirClienteNaCarteira } from "../../shared/carteira";
import {
  listClientsHandler,
  getClientHandler,
  createClientHandler,
  updateClientHandler,
  deleteClientHandler,
  listContactsHandler,
  createContactHandler,
  updateContactHandler,
  deleteContactHandler,
  listIndustriesHandler,
  upsertIndustryHandler,
  deleteIndustryHandler,
  listDiscountsHandler,
  upsertDiscountHandler,
  deleteDiscountHandler,
  listProspeccaoHandler,
  upsertProspeccaoHandler,
  listAreasHandler,
  upsertAreasHandler,
  vincularRegioesHandler,
  clienteHistoricoHandler,
  clientePulsoHandler,
} from "./clients.controller";
import {
  estadoDoPortalLinkHandler,
  gerarPortalLinkHandler,
  portalLojistaStatusHandler,
  revogarPortalLinkHandler,
} from "./clients.portalLink";

/**
 * Namespace /clients — Fase 3, porte dos 22 endpoints do V1
 * (`RepOne/backend/src/modules/clients/clients.routes.ts`). Cadastro que
 * alimenta PREÇO e PEDIDO — ver `clients.controller.ts` pras correções do
 * Rito (R-1..R-6). Só exige `authMiddleware` (o V1 também pedia
 * `tenantMiddleware`, que este projeto não tem — o pool já nasce fixo no
 * schema do tenant do laboratório, `shared/db.ts`).
 */
export const clientsRoutes = Router();

clientsRoutes.use(authMiddleware);
clientsRoutes.use(
  requirePermission(leituraEscrita(["clientes", "pedidos"], "clientes")),
);

/* 🔒 Carteira: o `param("id")` prova só que o CLIENTE do :id é do operador (404 idêntico para fora
   da carteira/inexistente; leitura E escrita em toda rota /:id/*). NÃO prova que o registro FILHO é
   desse cliente: por isso cada handler filho amarra o UPDATE/DELETE também a `:id`
   (ani_cliente / cli_codigo) e responde 404 se nenhuma linha casar. Fora do param: a lista
   (`escopoDeCarteira` no handler) e POST /vincular-regioes (UPDATE em massa, restrito à carteira do
   operador; master/gerência = todos). Atendimento de cliente segue o interruptor
   "todos atendem todos" em TODOS os métodos (desligado = qualquer operador lê e edita qualquer cliente);
   só o vincular-regioes (administrativo) fica preso à carteira também com o interruptor desligado. Ver
   `shared/scope.ts#escopoDeCarteira`. */
clientsRoutes.param("id", exigirClienteNaCarteira);

// `/vincular-regioes` ANTES de `/:id` — rota mais específica primeiro, senão
// "vincular-regioes" seria capturado como :id.
clientsRoutes.post("/vincular-regioes", vincularRegioesHandler);
// `/portal-lojista/status` também ANTES de `/:id`: a tela pergunta se o portal está ligado neste tenant.
clientsRoutes.get("/portal-lojista/status", portalLojistaStatusHandler);

clientsRoutes.get("/", listClientsHandler);
clientsRoutes.get("/:id", getClientHandler);
clientsRoutes.post("/", createClientHandler);
clientsRoutes.put("/:id", updateClientHandler);
clientsRoutes.delete("/:id", deleteClientHandler);

// ── cli_aniv — contatos aniversariantes ──────────────────────────────────────
clientsRoutes.get("/:id/contacts", listContactsHandler);
clientsRoutes.post("/:id/contacts", createContactHandler);
clientsRoutes.put("/:id/contacts/:lancto", updateContactHandler);
clientsRoutes.delete("/:id/contacts/:lancto", deleteContactHandler);

// ── cli_ind — condições comerciais por indústria ─────────────────────────────
clientsRoutes.get("/:id/industries", listIndustriesHandler);
clientsRoutes.post("/:id/industries", upsertIndustryHandler);
clientsRoutes.delete("/:id/industries/:lancamento", deleteIndustryHandler);

// ── cli_descpro — descontos por grupo de produto ─────────────────────────────
clientsRoutes.get("/:id/discounts", listDiscountsHandler);
clientsRoutes.post("/:id/discounts", upsertDiscountHandler);
clientsRoutes.delete(
  "/:id/discounts/:industryId/:groupId",
  deleteDiscountHandler,
);

// ── indclientes — indústrias de prospecção (opt-in) ──────────────────────────
clientsRoutes.get("/:id/prospeccao", listProspeccaoHandler);
clientsRoutes.put("/:id/prospeccao", upsertProspeccaoHandler);

// ── atua_cli — áreas de atuação (opt-in) ─────────────────────────────────────
clientsRoutes.get("/:id/areas", listAreasHandler);
clientsRoutes.put("/:id/areas", upsertAreasHandler);

// ── portal_clientes — link do lojista (F4: validade, gerar novo, revogar; o token nunca volta) ──
clientsRoutes.get("/:id/portal-link", estadoDoPortalLinkHandler);
clientsRoutes.post("/:id/portal-link", gerarPortalLinkHandler);
clientsRoutes.delete("/:id/portal-link", revogarPortalLinkHandler);

// ── histórico — indústrias e pedidos do cliente ───────────────────────────────
clientsRoutes.get("/:id/historico", clienteHistoricoHandler);

// ── pulso — série de 12 meses de compras (valor = soma dos itens) ─────────────
clientsRoutes.get("/:id/pulso", clientePulsoHandler);

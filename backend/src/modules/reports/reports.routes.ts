/**
 * Namespace /reports — os relatórios do V2.
 *
 * Nasce com UM (cotações pendentes, 2026-08-29). Os demais entram quando a
 * frente de relatórios chegar; portar o menu inteiro de uma vez traria as
 * telas que ninguém pediu junto com as que alguém usa.
 */
import { Router } from "express";
import { authMiddleware } from "../../middleware/auth";
import { requirePermission } from "../../shared/permissoes";
import { cotacoesPendentesHandler } from "./reports.controller";

export const reportsRoutes = Router();

reportsRoutes.use(authMiddleware);

/* Cotação É pedido (situação C/A) — herda a chave `pedidos` (decisão de 02/10/2026): quem não vê Pedidos
   não vê as cotações pendentes. */
reportsRoutes.get(
  "/cotacoes-pendentes",
  requirePermission("pedidos"),
  cotacoesPendentesHandler,
);

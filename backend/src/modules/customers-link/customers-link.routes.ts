import { Router } from "express";
import { authMiddleware } from "../../middleware/auth";
import {
  disponivelHandler,
  emitirLinkHandler,
} from "./customers-link.controller";

/** `/customers` — só o que o RepOne emite para o Customers (PartsCRM). Exige JWT do usuário. */
export const customersLinkRoutes = Router();
customersLinkRoutes.post("/link", authMiddleware, emitirLinkHandler);
customersLinkRoutes.get("/disponivel", authMiddleware, disponivelHandler);

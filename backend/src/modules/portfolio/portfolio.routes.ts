import { Router } from "express";
import { authMiddleware } from "../../middleware/auth";
import {
  portfolioClienteHandler,
  portfolioClientesHandler,
} from "./portfolio.controller";

/** `/portfolio` — Portfólio × Cliente. Leitura; o escopo por vendedor/indústria entra dentro do handler. */
export const portfolioRoutes = Router();

portfolioRoutes.use(authMiddleware);
portfolioRoutes.get("/clientes", portfolioClientesHandler);
portfolioRoutes.get("/cliente", portfolioClienteHandler);

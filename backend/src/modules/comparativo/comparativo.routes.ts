import { Router } from "express";
import { authMiddleware } from "../../middleware/auth";
import {
  comparativoClientesHandler,
  comparativoLeituraHandler,
  comparativoRedesHandler,
} from "./comparativo.controller";

/** `/comparativo` — Comparativo de Clientes. Leitura; o escopo por vendedor/indústria entra dentro do handler. */
export const comparativoRoutes = Router();

comparativoRoutes.use(authMiddleware);
comparativoRoutes.get("/clientes", comparativoClientesHandler);
comparativoRoutes.get("/redes", comparativoRedesHandler);
comparativoRoutes.get("/leitura", comparativoLeituraHandler);

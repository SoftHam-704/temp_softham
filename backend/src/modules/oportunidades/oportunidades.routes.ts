import { Router } from "express";
import { authMiddleware } from "../../middleware/auth";
import {
  oportunidadesClienteHandler,
  oportunidadesLeituraHandler,
} from "./oportunidades.controller";

/** `/oportunidades` — Mapa de Oportunidades. Leitura; o escopo por vendedor/indústria entra dentro do handler. */
export const oportunidadesRoutes = Router();

oportunidadesRoutes.use(authMiddleware);
oportunidadesRoutes.get("/cliente", oportunidadesClienteHandler);
oportunidadesRoutes.get("/leitura", oportunidadesLeituraHandler);

import { Router } from "express";
import { authMiddleware } from "../../middleware/auth";
import {
  noticiasListaHandler,
  noticiasRecentesHandler,
} from "./noticias.controller";

/**
 * Namespace /noticias — as notícias da SoftHam (Raspa R1, 30/11/2026; ver o controller). Só leitura, só login: é o
 * mural que a SoftHam publica para todos os representantes (no V1 também não havia permissão de tela para ele).
 */
export const noticiasRoutes = Router();

noticiasRoutes.use(authMiddleware);

noticiasRoutes.get("/recentes", noticiasRecentesHandler);
noticiasRoutes.get("/", noticiasListaHandler);

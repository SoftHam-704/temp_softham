import { Router } from "express";
import { authMiddleware } from "../../middleware/auth";
import { AuthService } from "./auth-service";
import { createAuthController } from "./auth.controller";
import { passwordGateway } from "./password-gateway";
import { resumoPermissoes } from "../../shared/permissoes";
import {
  masterGateway,
  sessionRepository,
  tenantGateway,
} from "./postgres-gateways";

/**
 * Namespace /auth — Fase 1 (login V2-nativo, PLANO-MIGRACAO-V2-NATIVO.md §4).
 * `POST /login` (sem auth) · `GET /verify` (boot-guard + heartbeat 60s do frontend)
 * · `POST /logout` — os 2 últimos passam por `authMiddleware` (JWT válido) antes
 * do controller checar a sessão em `sessoes_ativas` (fail-closed).
 */
const authService = new AuthService(
  masterGateway,
  tenantGateway,
  passwordGateway,
);
const controller = createAuthController({
  authService,
  master: masterGateway,
  tenant: tenantGateway,
  sessions: sessionRepository,
  permissions: (userId, role, schema) => resumoPermissoes(userId, role, schema),
});

export const authRoutes = Router();

authRoutes.post("/login", controller.login);
authRoutes.get("/verify", authMiddleware, controller.verify);
authRoutes.post("/logout", authMiddleware, controller.logout);

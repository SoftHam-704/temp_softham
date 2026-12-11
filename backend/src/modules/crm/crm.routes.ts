import { Router, Request, Response } from "express";
import { query } from "../../config/db";
import { authMiddleware } from "../../middleware/auth";
import { requirePermission } from "../../shared/permissoes";
import { exigirClienteDoParam } from "../../shared/carteira";
import {
  radarHandler,
  carteiraHandler,
  fichaHandler,
  criarVisitaHandler,
  syncVisitasHandler,
  listarVisitasHandler,
  excluirVisitaHandler,
  listarFollowupsHandler,
  concluirFollowupHandler,
  cancelarFollowupHandler,
} from "./crm.controller";

/**
 * Namespace /crm — Fase 1 (casca) + Fase 2 (Radar, leitura) + Fase 4a (captura, escrita)
 * + Fase 5b (gestão de follow-ups, escrita).
 *
 * Fase 2: GET /radar, GET /carteira, GET /carteira/:cli_codigo/ficha — porte verbatim
 * dos 3 handlers do V1 (ver crm.controller.ts e corpus/referencia/crm-projeto/crm-03-arquitetura.md §3).
 * Fase 4a: POST /visitas (upsert por client_uuid, idempotente — grava no PAR
 * `visitas_campo` + `registro_visitas` na MESMA transação (2026-08-26) e
 * fecha o laço visita→followup), POST /visitas/sync (lote offline), GET /visitas
 * (histórico), DELETE /visitas/:id.
 * Fase 5b: GET /followups (lista escopada, default status=pendente), PATCH /followups/:id/concluir
 * (fecha e opcionalmente já cria o próximo — o loop "concluir → agenda o retorno"),
 * PATCH /followups/:id/cancelar (soft, preserva histórico). Fase 5a (ficha 360º) já
 * vive em fichaHandler. Fase 6: /pipeline, /oportunidades, WhatsApp-config.
 */
export const crmRoutes = Router();

/** Sem auth — prova que o serviço está de pé (usado por monitoramento/smoke test). */
crmRoutes.get("/health", (_req: Request, res: Response) => {
  res.json({ ok: true, service: "crm-v2", ts: new Date().toISOString() });
});

/**
 * Com auth — prova a cadeia inteira: token válido → pool `repone` → search_path
 * `softhamdev` → tabela do par (`visitas_campo`) respondendo. Um count numérico
 * aqui é a evidência de que a casca está ATIVA, não só escrita.
 */
crmRoutes.get("/ping", authMiddleware, async (req: Request, res: Response) => {
  try {
    const result = await query<{ count: string }>(
      "SELECT count(*)::text AS count FROM visitas_campo",
    );
    res.json({
      user: req.user,
      // nome do campo preservado (contrato do /ping); a fonte é `visitas_campo`
      crm_visita_count: Number(result.rows[0].count),
    });
  } catch (err: any) {
    res.status(500).json({ code: "INTERNAL_ERROR", message: err.message });
  }
});

// ── Fase 2: Radar (leitura) ──────────────────────────────────────────────────
crmRoutes.get(
  "/radar",
  authMiddleware,
  requirePermission("crm-radar"),
  radarHandler,
);
crmRoutes.get(
  "/carteira",
  authMiddleware,
  requirePermission("crm-radar"),
  carteiraHandler,
);
crmRoutes.get(
  "/carteira/:cli_codigo/ficha",
  authMiddleware,
  requirePermission("crm-radar"),
  /* 🔒 Ficha 360º lê qualquer cliente por id: mesma guarda de carteira de /clients/:id (404 idêntico). */
  exigirClienteDoParam("cli_codigo"),
  fichaHandler,
);

// ── Fase 4a: Captura de visita (escrita) ─────────────────────────────────────
crmRoutes.post(
  "/visitas",
  authMiddleware,
  requirePermission("crm-radar"),
  criarVisitaHandler,
);
crmRoutes.post(
  "/visitas/sync",
  authMiddleware,
  requirePermission("crm-radar"),
  syncVisitasHandler,
);
crmRoutes.get(
  "/visitas",
  authMiddleware,
  requirePermission("crm-radar"),
  listarVisitasHandler,
);
crmRoutes.delete(
  "/visitas/:crm_visita_id",
  authMiddleware,
  excluirVisitaHandler,
);

// ── Fase 5b: Follow-ups (gestão) ─────────────────────────────────────────────
crmRoutes.get("/followups", authMiddleware, listarFollowupsHandler);
crmRoutes.patch(
  "/followups/:id/concluir",
  authMiddleware,
  concluirFollowupHandler,
);
crmRoutes.patch(
  "/followups/:id/cancelar",
  authMiddleware,
  cancelarFollowupHandler,
);

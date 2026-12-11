import { Router } from "express";
import { authMiddleware } from "../../middleware/auth";
import { requirePermission } from "../../shared/permissoes";
import { aniversariantesPeriodoHandler } from "./agenda.aniversariantes";
import {
  resumoAgendaHandler,
  agendaDoMesHandler,
  agendaDoDiaHandler,
} from "./agenda.controller";
import {
  listaAgendaHandler,
  agendaPorIdHandler,
  criarAgendaHandler,
  atualizarAgendaHandler,
  statusAgendaHandler,
  adiarAgendaHandler,
  excluirAgendaHandler,
  avisosAgendaHandler,
  dispensarAvisoHandler,
  escritaLiberadaHandler,
} from "./agenda.escrita.controller";

/**
 * Namespace /agenda — Fase 2 (missão "HOME VIVA"), SÓ `GET /resumo` (o home
 * não lê mais nada do módulo Agenda ainda). CRUD de tarefas, aniversariantes
 * do mês e delegação entram com o módulo Agenda completo (frente futura).
 */
export const agendaRoutes = Router();

agendaRoutes.use(authMiddleware);

agendaRoutes.get("/resumo", resumoAgendaHandler);

/* O calendário do home (2026-08-29): `/mes` pinta os dias marcados,
   `/dia` traz o detalhe quando o REP clica. Ver o comentário do handler. */
agendaRoutes.get("/mes", agendaDoMesHandler);
agendaRoutes.get("/dia", agendaDoDiaHandler);

/* Onda 2 (item 2.2): lista, aviso e escrita da agenda do próprio usuário. Escrita atrás de
   `AGENDA_ESCRITA_ENABLED` + `AGENDA_TENANTS_ESCRITA` (falha fechada). Rotas fixas ANTES de `/:id`. */
agendaRoutes.get("/avisos", avisosAgendaHandler);
agendaRoutes.patch("/:id/aviso", dispensarAvisoHandler);

/* Raspa R1 (30/11/2026): aniversariantes por período (o modal da home do V1, com Excel). É da HOME, não da tela
   Agenda: fica fora da chave `agenda`, como o resumo e o calendário. Escopo de carteira dentro do handler. */
agendaRoutes.get("/aniversariantes-periodo", aniversariantesPeriodoHandler);

/* Raspa R1: a TELA «Minha Agenda» tem chave de permissão própria (`agenda`, catálogo em `shared/permissoesTelas.ts`).
   Vale para o que é da tela: lista, ficha e escrita. Ficam LIVRES (acima) o que a home e o cromo leem para o próprio
   usuário: resumo, calendário, aniversariantes e o lembrete na tela (`/avisos` e o «dispensar» dele); senão um grupo
   sem Agenda receberia 403 a cada consulta do lembrete. Grupo sem linha para a tela = libera (lista de negação). */
const telaAgenda = requirePermission("agenda");
agendaRoutes.get("/escrita", telaAgenda, escritaLiberadaHandler);
agendaRoutes.get("/", telaAgenda, listaAgendaHandler);
agendaRoutes.post("/", telaAgenda, criarAgendaHandler);
agendaRoutes.get("/:id", telaAgenda, agendaPorIdHandler);
agendaRoutes.put("/:id", telaAgenda, atualizarAgendaHandler);
agendaRoutes.patch("/:id/status", telaAgenda, statusAgendaHandler);
agendaRoutes.patch("/:id/adiar", telaAgenda, adiarAgendaHandler);
agendaRoutes.delete("/:id", telaAgenda, excluirAgendaHandler);

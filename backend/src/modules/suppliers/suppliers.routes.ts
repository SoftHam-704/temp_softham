import { Router } from "express";
import { authMiddleware } from "../../middleware/auth";
import { sigiloComissao } from "../../shared/sigiloComissao";
import { marcarRotaAdministrativa } from "../../shared/carteira";
import { requirePermission } from "../../shared/permissoes";
import { leituraEscrita } from "../../shared/permissoesRotas";
import { guardIndustriaNoEscopo } from "../../shared/industriaGuard";
import { LEVEL, requireLevel } from "../../shared/roles";
import {
  listSuppliersHandler,
  getSupplierHandler,
  createSupplierHandler,
  updateSupplierHandler,
  deleteSupplierHandler,
  listContactsHandler,
  createContactHandler,
  updateContactHandler,
  deleteContactHandler,
  listSupplierCustomersHandler,
  getSupplierGoalsHandler,
  upsertSupplierGoalsHandler,
  getIaKnowledgeHandler,
  upsertIaKnowledgeHandler,
} from "./suppliers.controller";

/**
 * Namespace /suppliers — porte dos 14 endpoints do V1
 * (`RepOne/backend/src/modules/suppliers/suppliers.routes.ts`). Ver
 * `suppliers.controller.ts` pras correções do Rito (R-1..R-6). Só exige
 * `authMiddleware` (o V1 também pedia `tenantMiddleware`, que este projeto
 * não tem — o pool já nasce fixo no schema do tenant do laboratório,
 * `shared/db.ts`), mesmo padrão de `clients.routes.ts`.
 */
export const suppliersRoutes = Router();

suppliersRoutes.use(authMiddleware);
/* Sigilo do % de comissão: só master vê/grava (shared/sigiloComissao.ts). */
suppliersRoutes.use(sigiloComissao);
/* Escritas deste roteador são ADMINISTRATIVAS: declaradas aqui, explicitamente (o verbo HTTP sozinho não decide). */
suppliersRoutes.use(marcarRotaAdministrativa);
suppliersRoutes.use(
  requirePermission(leituraEscrita(["industrias", "pedidos"], "industrias")),
);

suppliersRoutes.get("/", listSuppliersHandler);
suppliersRoutes.get("/:id", getSupplierHandler);
suppliersRoutes.post("/", createSupplierHandler);
suppliersRoutes.put("/:id", updateSupplierHandler);
suppliersRoutes.delete("/:id", deleteSupplierHandler);

// 🔴 RITO — TODA sub-rota de `/:id` passa pelo porteiro de carteira ANTES do
// handler. Os handlers de `/suppliers/:id` (get/put/delete) resolvem o escopo
// dentro da própria query; as sub-rotas consultam outras tabelas (contato_for,
// pedidos, ind_metas, ia_conhecimento), onde não há coluna de indústria pra
// pendurar a cláusula — por isso a checagem vem antes, no `:id`.
// Montado como middleware de propósito: sub-rota nova nasce protegida.
// (No V1 NADA disso era checado — ver shared/industriaGuard.ts.)
suppliersRoutes.use("/:id/contacts", guardIndustriaNoEscopo);
suppliersRoutes.use("/:id/customers", guardIndustriaNoEscopo);
suppliersRoutes.use("/:id/goals", guardIndustriaNoEscopo);
suppliersRoutes.use("/:id/ia-knowledge", guardIndustriaNoEscopo);

// ── contato_for — contatos da indústria ──────────────────────────────────────
suppliersRoutes.get("/:id/contacts", listContactsHandler);
suppliersRoutes.post("/:id/contacts", createContactHandler);
suppliersRoutes.put("/:id/contacts/:contactId", updateContactHandler);
suppliersRoutes.delete("/:id/contacts/:contactId", deleteContactHandler);

// ── clientes que já compraram desta indústria (READ-ONLY) ────────────────────
suppliersRoutes.get("/:id/customers", listSupplierCustomersHandler);

// ── ind_metas — meta anual por indústria ──────────────────────────────────────
suppliersRoutes.get("/:id/goals/:year", getSupplierGoalsHandler);
/* D-13: gravar meta é do gestor pelo PAPEL (o interruptor «todos atendem todos» não concede). */
suppliersRoutes.put(
  "/:id/goals/:year",
  requireLevel(LEVEL.GERENCIA),
  upsertSupplierGoalsHandler,
);

// ── ia_conhecimento — curadoria de marca (IA/WhatsApp) ────────────────────────
suppliersRoutes.get("/:id/ia-knowledge", getIaKnowledgeHandler);
suppliersRoutes.post("/:id/ia-knowledge", upsertIaKnowledgeHandler);

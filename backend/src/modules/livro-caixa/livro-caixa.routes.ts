import { Router } from "express";
import { authMiddleware } from "../../middleware/auth";
import { requirePermission } from "../../shared/permissoes";
import { requireLevel, LEVEL } from "../../shared/roles";
import {
  listContasCaixaHandler,
  createContaCaixaHandler,
  updateContaCaixaHandler,
  deleteContaCaixaHandler,
  resumoCaixaHandler,
  configCaixaHandler,
  listLancamentosHandler,
  createLancamentoHandler,
  updateLancamentoHandler,
  deleteLancamentoHandler,
  transferenciaHandler,
} from "./livro-caixa.controller";

const router = Router();
/* O Livro Caixa é do Financeiro: só MASTER, inclusive a lista de contas e o teto que a baixa de CP/CR lê (a baixa
   também é só do Master desde a D-09, 04/12/2026). */
router.use(authMiddleware, requireLevel(LEVEL.MASTER));
router.use(requirePermission("fin-livro-caixa"));

router.get("/contas", listContasCaixaHandler); // a baixa CP/CR escolhe o caixa
router.post("/contas", createContaCaixaHandler);
router.put("/contas/:id", updateContaCaixaHandler);
router.delete("/contas/:id", deleteContaCaixaHandler);

router.get("/resumo", resumoCaixaHandler);
router.get("/config", configCaixaHandler); // a baixa lê o teto de imposto

router.get("/lancamentos", listLancamentosHandler);
router.post("/lancamentos", createLancamentoHandler);
router.put("/lancamentos/:id", updateLancamentoHandler);
router.delete("/lancamentos/:id", deleteLancamentoHandler);

router.post("/transferencia", transferenciaHandler);

export default router;

/* Export nomeado — padrão do V2; o `default` segue igual ao V1. */
export { router as livroCaixaRoutes };

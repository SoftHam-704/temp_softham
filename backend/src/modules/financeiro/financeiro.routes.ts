import { Router } from "express";
import { authMiddleware } from "../../middleware/auth";
import { requirePermission } from "../../shared/permissoes";
import { financeiroPorRota } from "../../shared/permissoesRotas";
import { requireLevel, LEVEL } from "../../shared/roles";
import {
  // Plano de Contas
  listPlanoContasHandler,
  createPlanoContasHandler,
  updatePlanoContasHandler,
  deletePlanoContasHandler,
  // Centro de Custo
  listCentroCustoHandler,
  createCentroCustoHandler,
  updateCentroCustoHandler,
  deleteCentroCustoHandler,
  // Clientes Financeiros
  listFinClientsHandler,
  getFinClientHandler,
  createFinClientHandler,
  updateFinClientHandler,
  deleteFinClientHandler,
  // Fornecedores Financeiros
  listFinSuppliersHandler,
  getFinSupplierHandler,
  createFinSupplierHandler,
  updateFinSupplierHandler,
  deleteFinSupplierHandler,
  // Contas a Pagar
  listContasPagarHandler,
  getContaPagarHandler,
  createContaPagarHandler,
  updateContaPagarHandler,
  baixaContaPagarHandler,
  deleteContaPagarHandler,
  cancelarParcelasAbertasContaPagarHandler,
  relatorioContasPagarHandler,
  relatorioPagamentosConsolidadoHandler,
  estornoBaixaPagarHandler,
  extratoContaPagarHandler,
  // Contas a Receber
  listContasReceberHandler,
  getContaReceberHandler,
  createContaReceberHandler,
  updateContaReceberHandler,
  baixaContaReceberHandler,
  deleteContaReceberHandler,
  estornoBaixaReceberHandler,
  extratoContaReceberHandler,
  relatorioContasReceberHandler,
  // Relatórios
  fluxoCaixaHandler,
  dreHandler,
  // Dashboard
  financeiroDashboardHandler,
} from "./financeiro.controller";
import { baixaLoteHandler, criarLoteContasHandler } from "./lote.controller";
import { empresaCabecalhoHandler } from "./empresa-cabecalho";
import { comissaoRoutes } from "./comissao.routes";

const router = Router();

/* Cabeçalho do papel (nome, CNPJ, logotipo: projeção mínima e fechada). Fica ANTES da trava do Financeiro porque a
   impressão do roteiro e da ficha do cliente, que a Gerência usa, também o lê (D-09, 04/12/2026). */
router.get(
  "/empresa-cabecalho",
  authMiddleware,
  requireLevel(LEVEL.GERENCIA),
  empresaCabecalhoHandler,
);

/* Financeiro inteiro: só MASTER (Hamilton, 28/09/2026 — «a Gerência vê tudo menos o Financeiro»; restaurado no V2
   pela D-09 de 04/12/2026). A regra de grupo abaixo não restringe ninguém enquanto a trava for MASTER (o
   administrador passa livre em `requirePermission`); fica para o dia em que o nível voltar a ser mais largo. */
router.use(authMiddleware, requireLevel(LEVEL.MASTER));
router.use(requirePermission(financeiroPorRota));

// Dashboard Hub
router.get("/dashboard/summary", financeiroDashboardHandler);

// Conta-corrente das representadas (P4): só MASTER (portão próprio, o do sigilo dos cadastros). Nunca na tela do REP.
router.use("/conta-corrente", comissaoRoutes);

// Relatórios do Hub (Master)
router.get("/relatorios/fluxo-caixa", fluxoCaixaHandler);
router.get("/relatorios/dre", dreHandler);

// Plano de Contas
router.get("/plano-contas", listPlanoContasHandler);
router.post("/plano-contas", createPlanoContasHandler);
router.put("/plano-contas/:id", updatePlanoContasHandler);
router.delete("/plano-contas/:id", deletePlanoContasHandler);

// Centro de Custo
router.get("/centro-custo", listCentroCustoHandler);
router.post("/centro-custo", createCentroCustoHandler);
router.put("/centro-custo/:id", updateCentroCustoHandler);
router.delete("/centro-custo/:id", deleteCentroCustoHandler);

// Clientes Financeiros
router.get("/fin-clientes", listFinClientsHandler);
router.post("/fin-clientes", createFinClientHandler);
router.get("/fin-clientes/:id", getFinClientHandler);
router.put("/fin-clientes/:id", updateFinClientHandler);
router.delete("/fin-clientes/:id", deleteFinClientHandler);

// Fornecedores Financeiros
router.get("/fin-fornecedores", listFinSuppliersHandler);
router.post("/fin-fornecedores", createFinSupplierHandler);
router.get("/fin-fornecedores/:id", getFinSupplierHandler);
router.put("/fin-fornecedores/:id", updateFinSupplierHandler);
router.delete("/fin-fornecedores/:id", deleteFinSupplierHandler);

// Contas a Pagar — rotas específicas antes de /:id
router.get("/contas-pagar", listContasPagarHandler);
router.get("/contas-pagar/relatorio", relatorioContasPagarHandler);
router.get("/pagamentos/consolidado", relatorioPagamentosConsolidadoHandler); // CP + caixa manual, por centro de custo, sem duplicar
router.post("/contas-pagar", createContaPagarHandler);
router.post("/contas-pagar/lote", criarLoteContasHandler("pagar")); // várias contas de uma vez (?simular=1 = prévia)
router.get("/contas-pagar/:id", getContaPagarHandler);
router.put("/contas-pagar/:id", updateContaPagarHandler);
router.post("/contas-pagar/:id/baixa", baixaContaPagarHandler);
router.get("/contas-pagar/:id/extrato", extratoContaPagarHandler);
router.post("/contas-pagar/baixa/:idBaixa/estornar", estornoBaixaPagarHandler);
router.post(
  "/contas-pagar/:id/cancelar-abertas",
  cancelarParcelasAbertasContaPagarHandler,
);
router.delete("/contas-pagar/:id", deleteContaPagarHandler);

// Contas a Receber
router.get("/contas-receber", listContasReceberHandler);
router.get("/contas-receber/relatorio", relatorioContasReceberHandler);
router.post("/contas-receber", createContaReceberHandler);
router.post("/contas-receber/lote", criarLoteContasHandler("receber"));
// Baixa em lote (quitação total das parcelas abertas selecionadas; ?simular=1 = prévia)
router.post("/baixa-lote", baixaLoteHandler);
router.get("/contas-receber/:id", getContaReceberHandler);
router.get("/contas-receber/:id/extrato", extratoContaReceberHandler);
router.put("/contas-receber/:id", updateContaReceberHandler);
router.post("/contas-receber/:id/baixa", baixaContaReceberHandler);
router.post(
  "/contas-receber/baixa/:idBaixa/estornar",
  estornoBaixaReceberHandler,
);
router.delete("/contas-receber/:id", deleteContaReceberHandler);

export default router;

/* Export nomeado — padrão do V2 (`app.ts` importa por nome). O `default`
   fica para não divergir do V1, que é a referência da frota. */
export { router as financeiroRoutes };

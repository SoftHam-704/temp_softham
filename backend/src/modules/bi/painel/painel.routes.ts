import { Router } from "express";

import { authMiddleware } from "../../../middleware/auth";
import { exigirSessaoAtiva } from "./sessao";
import { LEVEL, requireLevel } from "../../../shared/roles";
import { requirePermission } from "../../../shared/permissoes";
import { capacidadesHandler } from "./capacidades.controller";
import { perguntarHandler } from "./conversa.controller";
import {
  carregarCurvaSkuHandler,
  carregarNaoCompraHandler,
  carregarPenetracaoHandler,
} from "./curvaSku.controller";
import { descobrirRelacionadosHandler } from "./descobertas.controller";
import { opcoesDoFiltroHandler, rotulosDoFiltroHandler } from "./filtros.controller";
import {
  contextoDoDadoHandler,
  executarGraficoHandler,
  opcoesDeFiltroHandler,
} from "./grafico.controller";
import { carregarRotinaHandler, resumoDasAbasHandler } from "./rotinas.controller";

/**
 * `/bi/painel/*` — o BI como janela do RepOne (war game bi-janela-mdi, F2). Montado por `app.ts` SÓ com `BI_JANELA=1`
 * (desligado: o caminho nem existe, 404). TODA rota passa por: assinatura + trava de tenant (`authMiddleware`) → sessão ATIVA em `sessoes_ativas` (`exigirSessaoAtiva`) → nível de gestão
 * (D-01: gestor vê a empresa inteira) → `requirePermission("bi")` (tela liberada no grupo). Sem exceção: o buraco antigo de
 * `/bi/home/*` (sem permissão) NÃO se repete aqui. O schema vem do ambiente do servidor, nunca do pedido.
 */
export const painelRoutes = Router();

/* Os POST daqui só LEEM (mandam filtros e spec): a flag é `ver`, não `incluir` (o padrão do verbo POST). */
const guarda = [authMiddleware, exigirSessaoAtiva, requireLevel(LEVEL.GERENCIA), requirePermission("bi", { flag: "ver" })];

painelRoutes.get("/capacidades", ...guarda, capacidadesHandler);
painelRoutes.post("/contexto", ...guarda, contextoDoDadoHandler);
painelRoutes.post("/opcoes-grafico", ...guarda, opcoesDeFiltroHandler);
painelRoutes.post("/grafico", ...guarda, executarGraficoHandler);
painelRoutes.post("/rotinas/resumo", ...guarda, resumoDasAbasHandler);
painelRoutes.post("/rotinas/rotina", ...guarda, carregarRotinaHandler);
painelRoutes.post("/curva-sku", ...guarda, carregarCurvaSkuHandler);
painelRoutes.post("/penetracao", ...guarda, carregarPenetracaoHandler);
painelRoutes.post("/penetracao/nao-compra", ...guarda, carregarNaoCompraHandler);
painelRoutes.post("/filtros/opcoes", ...guarda, opcoesDoFiltroHandler);
painelRoutes.post("/filtros/rotulos", ...guarda, rotulosDoFiltroHandler);
painelRoutes.post("/descobertas", ...guarda, descobrirRelacionadosHandler);
painelRoutes.post("/conversa/pergunta", ...guarda, perguntarHandler);

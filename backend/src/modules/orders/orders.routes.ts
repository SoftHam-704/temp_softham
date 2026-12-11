import { schemaAtual } from "../../config/tenant";
import { Router, raw, type RequestHandler } from "express";
import { authMiddleware } from "../../middleware/auth";
import {
  escritaDePedidoLigada,
  tenantPodeEscrever,
} from "./pedido.interruptores";
import { requireLabTenant } from "../../middleware/requireLabTenant";
import {
  requirePermission,
  type ResolvedorAlvo,
} from "../../shared/permissoes";
import {
  aceitarPortalHandler,
  calcularHandler,
  converterHandler,
  criarHandler,
  defaultsHandler,
  catalogoResolvidoHandler,
  expandirMixHandler,
  filaConsolidacaoHandler,
  previaConsolidacaoHandler,
  consolidarHandler,
  desfazerConsolidacaoHandler,
  historicoClienteHandler,
  vendedoresHandler,
  documentoHandler,
  documentoPdfHandler,
  envioResumoHandler,
  confirmarEnvioHandler,
  duplicarHandler,
  duplicarRascunhoHandler,
  trocarClienteHandler,
  editarHandler,
  enviarEmailHandler,
  listarEnviosHandler,
  registrarEnvioHandler,
  excluirHandler,
  excluirNotaHandler,
  editarNotaHandler,
  encerrarSaldoHandler,
  reabrirSaldoHandler,
  faturamentoHandler,
  lancarNotaHandler,
  exigirFaturarHabilitado,
  exigirTenantDeEnsaio,
  lerHandler,
  rascunhoAtualizarHandler,
  rascunhoCriarHandler,
  rascunhoDescartarHandler,
  rascunhoLerHandler,
  rascunhoListarHandler,
  reabrirHandler,
  situacaoHandler,
  transmitirHandler,
} from "./pedido.controller";
import {
  irisAnalisaHandler,
  irisBriefingHandler,
  irisRascunhoHandler,
  irisRecomprarHandler,
} from "./pedido.irisPainel.controller";
import {
  importarCasarHandler,
  importarRascunhoHandler,
} from "./importar/importar.controller";
import { impressaoHandler } from "./documento/impressaoV1.handler";
import {
  portalArquivoHandler,
  portalInfoHandler,
} from "./portalIndustria/portal.handler";
import {
  LIMITE_PARAFLU_BYTES,
  parafluImportarHandler,
  parafluPreviaHandler,
  tratarErroDoParaflu,
} from "./paraflu/paraflu.controller";
import {
  listOrdersHandler,
  countWhatsappHandler,
  orderStatsHandler,
} from "./orders.controller";
import { clienteResumoHandler } from "./pedido.resumoCliente";
import {
  ultimoPrecoHandler,
  multiplosHandler,
  complementosHandler,
} from "./pedido.produtividade";
import {
  previaPedidoPdfHandler,
  LIMITE_PDF_BYTES,
} from "./pdf/previaPedidoPdf.controller";
import {
  criarDeParaHandler,
  revogarDeParaHandler,
  listarDeParaHandler,
} from "./pdf/deParaClienteProduto.controller";
import {
  exigirPdfNoCorpo,
  tratarErroDoPdf,
} from "./pdf/previaPedidoPdf.middleware";
import { validarContextoPreviaPedidoPdf } from "./pdf/contextoPreviaPedidoPdf.middleware";
import {
  analisarPedidoPdfComIaHandler,
  exigirAnalisePdfIaConfigurada,
} from "./pdf/analisePedidoComIa.controller";

/**
 * Namespace /orders — Fase 2 (missão "HOME VIVA"), SÓ os 3 endpoints que o
 * home consome hoje (`homeDiaShared.tsx`). O módulo Pedidos completo (CRUD,
 * consolidação, IA) é a frente FINAL do roteiro (CLAUDE.md — "coração do
 * sistema") e entra depois, com o resto dos handlers do V1
 * (`RepOne/backend/src/modules/orders/orders.routes.ts`).
 */
export const ordersRoutes = Router();

ordersRoutes.use(authMiddleware);

/* 🔒 PEDIDOS é tela restringível por grupo (Hamilton, 02/10/2026 — o caso da RBO: 2 promotoras não
   podem ver Pedidos). O bloqueio é POR ROTA e não `router.use`, porque a prévia de PDF é um POST que só
   LÊ: com o verbo padrão ela exigiria `incluir`, e quem só pode ver o grid ficaria sem a prévia.
   `/stats` e `/count-whatsapp` alimentam os cards da HOME — o front esconde os cards de quem não vê
   Pedidos; sem isso a home dessa pessoa viraria uma chuva de 403. */
const pedidos = requirePermission("pedidos"); // GET=ver · POST=incluir · PUT/PATCH=modificar · DELETE=excluir
const pedidosLer = requirePermission("pedidos", { flag: "ver" }); // POST que não grava nada

/* O pedido V2 grava NESTE tenant? (a tela esconde «Pedido»/«Mix» da fila do Fechamento quando não; nunca devolve o nome do schema) */
ordersRoutes.get("/escrita-status", pedidos, (_req, res) => {
  res.json({
    success: true,
    data: {
      ligada: escritaDePedidoLigada() && tenantPodeEscrever(schemaAtual()),
    },
  });
});
ordersRoutes.get("/count-whatsapp", pedidos, countWhatsappHandler);
ordersRoutes.get("/stats", pedidos, orderStatsHandler);
ordersRoutes.get("/", pedidos, listOrdersHandler);

/* ── Prévia de importação de pedido em PDF (Fase 1 do war game) ─────────────
   `raw` e não multipart: o PDF vem no corpo com `Content-Type: application/pdf`.
   Evita dependência nova (multer/busboy) para um piloto que recebe UM arquivo.

   ⚠️ `requireLabTenant` NÃO é opcional aqui e não é zelo excessivo: o pool fixa
   o `search_path` na conexão, então esta rota lê SEMPRE o mesmo catálogo,
   qualquer que seja o REP do token. Sem a trava, o pedido de um REP casaria
   contra a carteira de outro — e o war game mediu o que isso produz: 0 de 128,
   em silêncio. Ela sai quando o V2 resolver tenant por requisição (PDF-D-08). */
ordersRoutes.post(
  "/previa-pdf",
  pedidosLer,
  requireLabTenant,
  validarContextoPreviaPedidoPdf,
  exigirPdfNoCorpo,
  raw({ type: "application/pdf", limit: LIMITE_PDF_BYTES }),
  previaPedidoPdfHandler,
);

/* Fallback opt-in da Fase 2: deliberadamente é OUTRA rota. A seleção do
   arquivo nunca gasta IA, e layout já reconhecido recebe 409 sem ir ao
   provedor. Sem `PDF_IA_ENABLED=true` + contrato confirmado, esta rota recusa
   antes de ler o corpo. Não há Vision nem fallback entre provedores.

   ⚠️ DECISÃO PENDENTE DE HAMILTON (A3, war game `tenant-por-cnpj`): `requireLabTenant` também abre esta rota para
   a empresa com o módulo `lab` liberado em `TENANT_MODULOS_LIBERADOS`, e aqui isso significa GASTO COM IA (PDF por IA). Quem
   libera `lab` para uma empresa libera, junto, esse custo. Se isto deve ser um módulo próprio, é decisão dele. */
ordersRoutes.post(
  "/previa-pdf/analisar-com-ia",
  pedidosLer,
  requireLabTenant,
  validarContextoPreviaPedidoPdf,
  exigirAnalisePdfIaConfigurada,
  exigirPdfNoCorpo,
  raw({ type: "application/pdf", limit: LIMITE_PDF_BYTES }),
  analisarPedidoPdfComIaHandler,
);

// Fica depois da rota para receber somente falhas encaminhadas pelo `raw`.
ordersRoutes.use(tratarErroDoPdf);

/* ── DE-PARA cliente × produto ──────────────────────────────────────────────
   A correção humana do matcher vira cadastro reutilizável.

   Sob `requireLabTenant` pelo MESMO motivo da prévia: o pool fixa o
   `search_path` na conexão, então estas rotas escrevem sempre no schema
   configurado. Um de-para gravado no tenant errado é pior que a prévia errada
   — ele PERSISTE e passa a decidir sozinho os próximos pedidos.

   Não há PUT nem DELETE de propósito: a decisão anterior é histórico, não
   rascunho. Corrigir = revogar e criar outra (spec, invariante 3). */
ordersRoutes.get("/de-para", pedidos, requireLabTenant, listarDeParaHandler);
ordersRoutes.post("/de-para", pedidos, requireLabTenant, criarDeParaHandler);
ordersRoutes.patch(
  "/de-para/:id/revogar",
  pedidos,
  requireLabTenant,
  revogarDeParaHandler,
);

/* ══════════════════════════════════════════════════════════════════════════════
   PEDIDO V2 — API de escrita e ciclo de vida (F7 do war game `pedido-insert-edit`, SPEC-PEDIDO-v5 §5).
   As rotas acima (lista, stats, count-whatsapp, prévia de PDF, de-para) NÃO mudaram (S-17): o V1 de leitura segue igual.

   ORDEM DAS CHECAGENS (RN-57), em TODA rota nova: authMiddleware (no topo do router) → requirePermission (403) →
   requireLabTenant (403) → [escrita] exigirTenantDeEnsaio (403) → formato dos parâmetros (400) → escopo K1..K3 no
   serviço (404 idêntico) → chave de idempotência → versão/If-Match (428/409) → regra (422).

   ⚠️ TODA rota de ESCRITA passa por `escrita(...)` = permissão + `requireLabTenant` + `exigirTenantDeEnsaio`: o V2 nunca
   grava em schema que não seja de ensaio (decisão do Hamilton, 05/11/2026). O teste de arquitetura
   (`__tests__/orders.routes.escrita.test.ts`) reprova rota POST/PUT/DELETE que fuja disso.
   Escopo de carteira: o pedido é ATENDIMENTO, não área administrativa (RN-40): nenhuma rota marca escopo administrativo.
   `/rascunhos*`, `/defaults` e `/calcular` vêm ANTES de `/:pedido/:industria` (RN-50).
   ══════════════════════════════════════════════════════════════════════════════ */

/** Permissão de tela + trava do laboratório + trava de ensaio: o pacote de toda rota de ESCRITA de pedido. */
const escrita = (
  alvo: "ver" | "incluir" | "modificar" | "excluir" | ResolvedorAlvo,
  /** VR-4: guardas extras logo DEPOIS da permissão (ex.: o interruptor do Faturar), antes das travas de tenant (RN-57) */
  ...depoisDaPermissao: RequestHandler[]
) => [
  typeof alvo === "function"
    ? requirePermission(alvo)
    : requirePermission("pedidos", { flag: alvo }),
  ...depoisDaPermissao,
  requireLabTenant,
  exigirTenantDeEnsaio,
];

/** Leitura do pedido V2 (os dados vivem no ensaio): permissão `ver` + trava do laboratório. */
const leituraV2 = [pedidosLer, requireLabTenant];

/**
 * `situacao` para `E` OU `X` é exclusão (flag `excluir`); as demais, `modificar` (RN-47). `X` tem o mesmo rótulo ("Excluído") e o
 * mesmo efeito na lista que `E` (`NOT IN ('E','X')`): sem isto, quem não pode excluir excluiria por `X` (F7, parecer I-1).
 */
const DESTINOS_DE_EXCLUSAO = new Set(["E", "X"]);
const flagDaSituacao: ResolvedorAlvo = (req) => ({
  chaves: ["pedidos"],
  flag: DESTINOS_DE_EXCLUSAO.has(
    String((req.body as { para?: unknown } | undefined)?.para ?? "")
      .trim()
      .toUpperCase(),
  )
    ? "excluir"
    : "modificar",
});

/** Rascunho novo = `incluir`; de edição = `modificar` (RN-47). */
const flagDoRascunho: ResolvedorAlvo = (req) => ({
  chaves: ["pedidos"],
  flag:
    (req.body as { tipo?: unknown } | undefined)?.tipo === "edicao"
      ? "modificar"
      : "incluir",
});

// leituras e prévia (nunca escrevem)
ordersRoutes.get("/defaults", ...leituraV2, defaultsHandler);
ordersRoutes.get("/vendedores", ...leituraV2, vendedoresHandler);
ordersRoutes.get("/catalogo-resolvido", ...leituraV2, catalogoResolvidoHandler);
ordersRoutes.get("/historico-cliente", ...leituraV2, historicoClienteHandler);
/* R2 item 9: curva ABC do cliente na indústria + histórico mensal dos 12 meses (detalhe da lista). Só leitura. */
ordersRoutes.get("/cliente-resumo", ...leituraV2, clienteResumoHandler);
ordersRoutes.get("/expandir-mix", ...leituraV2, expandirMixHandler);
/* Painel IRIS do pedido (raspa R2, item 13): Recomprar (leitura), Briefing e Analisa (leitura + modelo; a IRIS tem o gate
   próprio dentro do serviço) e o rascunho do «Criar pedido com N produtos» (ESCRITA: pacote `escrita`, só no ensaio). */
ordersRoutes.get("/iris-painel/recomprar", ...leituraV2, irisRecomprarHandler);
ordersRoutes.get("/iris-painel/briefing", ...leituraV2, irisBriefingHandler);
ordersRoutes.get("/iris-painel/analisa", ...leituraV2, irisAnalisaHandler);
ordersRoutes.post(
  "/iris-painel/rascunho",
  ...escrita("incluir"),
  irisRascunhoHandler,
);
/* R4 B1 — funil «Importar para o pedido»: `casar` só LÊ (transação READ ONLY, como `/calcular`: POST porque leva até 1.000
   linhas); `rascunho` GRAVA o rascunho com origem `importacao` (pacote `escrita`, só no ensaio). Escopo de carteira no serviço. */
ordersRoutes.post("/importar/casar", ...leituraV2, importarCasarHandler);
ordersRoutes.post(
  "/importar/rascunho",
  ...escrita("incluir"),
  importarRascunhoHandler,
);
/* PARAFLU (LAG; 01/12/2026): carga do faturamento do portal, porte FIEL do V1. O arquivo vem no corpo (`raw`, até 15 MB, em memória).
   As duas rotas são de ESCRITA (a prévia só lê, mas só quem pode gravar vê o que gravaria): `incluir` + `modificar` (a importação
   reescreve pedidos existentes), laboratório e tenant de escrita. ANTES de /:pedido/:industria. */
ordersRoutes.post(
  "/paraflu/previa",
  ...escrita("incluir", requirePermission("pedidos", { flag: "modificar" })),
  raw({ type: "application/octet-stream", limit: LIMITE_PARAFLU_BYTES }),
  parafluPreviaHandler,
);
ordersRoutes.post(
  "/paraflu/importar",
  ...escrita("incluir", requirePermission("pedidos", { flag: "modificar" })),
  raw({ type: "application/octet-stream", limit: LIMITE_PARAFLU_BYTES }),
  parafluImportarHandler,
);
ordersRoutes.use("/paraflu", tratarErroDoParaflu);
ordersRoutes.get("/fila-consolidacao", ...leituraV2, filaConsolidacaoHandler);
/* D-31 (C2): prévia (leitura) e consolidar (escrita: muda a situação de vários pedidos = `modificar`). ANTES de /:pedido/:industria. */
ordersRoutes.get(
  "/fila-consolidacao/previa",
  ...leituraV2,
  previaConsolidacaoHandler,
);
ordersRoutes.post(
  "/fila-consolidacao/consolidar",
  ...escrita("modificar"),
  consolidarHandler,
);
ordersRoutes.post("/calcular", ...leituraV2, calcularHandler);
/* Raspa R2 item 7 (ações de produtividade do editor): POST só porque levam a LISTA de produtos/quantidades; só LEEM (transação
   READ ONLY). Como `/calcular`, passam por `leituraV2` — o teste de arquitetura as lista como exceção de leitura. */
ordersRoutes.post("/ultimo-preco", ...leituraV2, ultimoPrecoHandler);
ordersRoutes.post("/multiplos", ...leituraV2, multiplosHandler);
ordersRoutes.post("/complementos", ...leituraV2, complementosHandler);

// rascunhos (D-22): ANTES de /:pedido/:industria
ordersRoutes.post(
  "/rascunhos",
  ...escrita(flagDoRascunho),
  rascunhoCriarHandler,
);
ordersRoutes.get("/rascunhos", ...leituraV2, rascunhoListarHandler);
ordersRoutes.get("/rascunhos/:id", ...leituraV2, rascunhoLerHandler);
/* PUT/DELETE de rascunho: o tipo (novo × edição) só se sabe lendo o rascunho. A rota exige `ver` + as travas de tenant e o
   HANDLER lê o rascunho (404 se não for do dono) e então exige a permissão do TIPO: `incluir` para o novo, `modificar` para o de
   edição (F7, parecer I-3: quem só tem {ver, modificar} cria rascunho de edição e agora também o salva e o descarta). */
ordersRoutes.put("/rascunhos/:id", ...escrita("ver"), rascunhoAtualizarHandler);
ordersRoutes.delete(
  "/rascunhos/:id",
  ...escrita("ver"),
  rascunhoDescartarHandler,
);

// criar e pedido existente
ordersRoutes.post("/", ...escrita("incluir"), criarHandler);
ordersRoutes.get("/:pedido/:industria", ...leituraV2, lerHandler);
// F10e-1: o documento (PDF) do pedido GRAVADO. Só leitura; mesmas travas do GET do pedido.
ordersRoutes.get(
  "/:pedido/:industria/documento",
  ...leituraV2,
  documentoHandler,
);
ordersRoutes.get(
  "/:pedido/:industria/documento.pdf",
  ...leituraV2,
  documentoPdfHandler,
);
// Raspa R2 (item 4): a folha dos modelos 13/1 do V1 para imprimir no NAVEGADOR (e os dados do Excel). Só leitura.
ordersRoutes.get(
  "/:pedido/:industria/impressao",
  ...leituraV2,
  impressaoHandler,
);
ordersRoutes.get(
  "/:pedido/:industria/envio-resumo",
  ...leituraV2,
  envioResumoHandler,
);
/* Onda R4 (A1): o arquivo para o PORTAL DA INDÚSTRIA (hoje só a IGUAÇU) e o que a tela mostra antes de baixar. Só leitura;
   o registro «enviei pelo portal» é o `envios/registrar` com o canal `arquivo_portal` (escrita, atrás da F12). */
ordersRoutes.get(
  "/:pedido/:industria/portal/info",
  ...leituraV2,
  portalInfoHandler,
);
ordersRoutes.get(
  "/:pedido/:industria/portal",
  ...leituraV2,
  portalArquivoHandler,
);
ordersRoutes.put("/:pedido/:industria", ...escrita("modificar"), editarHandler);
ordersRoutes.post(
  "/:pedido/:industria/situacao",
  ...escrita(flagDaSituacao),
  situacaoHandler,
);
ordersRoutes.post(
  "/:pedido/:industria/transmitir",
  ...escrita("modificar"),
  transmitirHandler,
);
// F10e-3: envio do pedido à indústria por e-mail (o SISTEMA envia e anota) e registro do que saiu por fora
ordersRoutes.get(
  "/:pedido/:industria/envios",
  ...leituraV2,
  listarEnviosHandler,
);
ordersRoutes.post(
  "/:pedido/:industria/envios/registrar",
  ...escrita("modificar"),
  registrarEnvioHandler,
);
ordersRoutes.post(
  "/:pedido/:industria/envios",
  ...escrita("modificar"),
  enviarEmailHandler,
);
ordersRoutes.post(
  "/:pedido/:industria/envios/:id/confirmar",
  ...escrita("modificar"),
  confirmarEnvioHandler,
);
ordersRoutes.post(
  "/:pedido/:industria/reabrir",
  ...escrita("modificar"),
  reabrirHandler,
);
ordersRoutes.post(
  "/:pedido/:industria/duplicar",
  ...escrita("incluir"),
  duplicarHandler,
);
// Onda 1 B2: trocar o cliente de um pedido gravado (prévia → confirma) e duplicar para outro cliente como RASCUNHO
ordersRoutes.post(
  "/:pedido/:industria/trocar-cliente",
  ...escrita("modificar"),
  trocarClienteHandler,
);
ordersRoutes.post(
  "/:pedido/:industria/duplicar-rascunho",
  ...escrita("incluir"),
  duplicarRascunhoHandler,
);
ordersRoutes.post(
  "/:pedido/:industria/converter",
  ...escrita("modificar"),
  converterHandler,
);
ordersRoutes.post(
  "/:pedido/:industria/aceitar-portal",
  ...escrita("modificar"),
  aceitarPortalHandler,
);
ordersRoutes.post(
  "/:pedido/:industria/excluir",
  ...escrita("excluir"),
  excluirHandler,
);
// D-31 (C3): desfazer a consolidação no MESTRE (as origens voltam à fila).
ordersRoutes.post(
  "/:pedido/:industria/desfazer-consolidacao",
  ...escrita("modificar"),
  desfazerConsolidacaoHandler,
);

// Faturar (F10b): registrar a NOTA da indústria. A nota é parte do pedido: lançar e excluir pedem `modificar`.
// VR-4: as três rotas passam por `exigirFaturarHabilitado` (interruptor próprio, desligado por padrão) logo DEPOIS da permissão (RN-57).
ordersRoutes.get(
  "/:pedido/:industria/faturamento",
  pedidosLer,
  exigirFaturarHabilitado,
  requireLabTenant,
  faturamentoHandler,
);
ordersRoutes.post(
  "/:pedido/:industria/notas",
  ...escrita("modificar", exigirFaturarHabilitado),
  lancarNotaHandler,
);
ordersRoutes.delete(
  "/:pedido/:industria/notas/:lancto",
  ...escrita("modificar", exigirFaturarHabilitado),
  excluirNotaHandler,
);
// Raspa R3b: editar a nota e encerrar/reabrir o saldo a faturar — o MESMO interruptor do Faturar (D-VR-09: desligado na R.O)
ordersRoutes.put(
  "/:pedido/:industria/notas/:lancto",
  ...escrita("modificar", exigirFaturarHabilitado),
  editarNotaHandler,
);
ordersRoutes.post(
  "/:pedido/:industria/faturamento/saldo/encerrar",
  ...escrita("modificar", exigirFaturarHabilitado),
  encerrarSaldoHandler,
);
ordersRoutes.post(
  "/:pedido/:industria/faturamento/saldo/reabrir",
  ...escrita("modificar", exigirFaturarHabilitado),
  reabrirSaldoHandler,
);

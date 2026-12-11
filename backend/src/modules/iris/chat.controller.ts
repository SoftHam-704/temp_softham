/**
 * POST /iris/chat — o loop de conversa da IRIS-de-chat (WAR-GAME F5, ver
 * `corpus/referencia/war-game-iris-chat/outputs/fases/F2-spec-conversa.md`
 * §2/§4/§8). Aqui a IRIS CONVERSA: recebe a pergunta do REP, monta o system
 * prompt de contexto adaptativo + 2 blocos fixos (`systemPrompt.ts`), chama o
 * provedor configurado (OpenAI por padrão, Anthropic por rollback explícito) num
 * loop de tool-use (as 9 tools de `modules/iris/tools`,
 * F3/F4), e devolve tudo — texto + eventos de tool — em tempo real ao cliente.
 *
 * Não persiste conversa (D-04 stateless): o histórico vem do corpo da
 * requisição, sanitizado e limitado a 20 mensagens; o servidor não guarda
 * sessão nenhuma entre requests.
 *
 * `runIrisTurnLoop` é exportado separado do handler HTTP DE PROPÓSITO — é o
 * MESMO código que roda em produção (o handler só pluga os eventos no SSE),
 * mas fica testável por fora do transporte (ver `scripts/prove-iris-chat.ts`
 * prova B, que chama o loop direto com um `ctx` real pra isolar "o loop com
 * tools funciona" de "a resolução de escopo pra gerência" — ver nota de
 * segurança abaixo).
 *
 * SEGURANÇA (o que o Opus revisa no F6): escopo (`tenantSchema`/`vendedorId`)
 * SÓ vem do JWT (nunca do body) — resolvido uma vez, no topo do handler, e
 * passado pronto (`ctx`) pros handlers das tools, que por sua vez NUNCA leem
 * o JWT nem decidem o vendedor sozinhas (confused-deputy protection, já
 * documentado em `tools/ctx.ts`). Entitlement (`podeUsarIrisChat`) roda
 * ANTES de qualquer chamada ao modelo — a lição do fail-open (2026-07-07)
 * foi "nunca confiar só no frontend".
 *
 * ✅ RESOLVIDO PELO D-11 (Hamilton, 2026-07-11 — "auto-atendimento do REP →
 * entitle o REP"). A prova ao vivo da F5 tinha escancarado uma contradição: o
 * entitlement D-09 exigia "role ≥ gerência" (`ADMIN_ROLES`), mas
 * `resolveVendedorScope` marca EXATAMENTE esse conjunto como `isMaster`
 * (venId null) — logo quem passava no entitlement não tinha carteira, e o REP
 * (role `user`, o ALVO do produto, D-01) não passava no entitlement. Ninguém
 * conseguia as duas coisas. O D-11 desfez isso: o gate virou só o PLANO DE IA
 * (`podeUsarIrisChat` = `iaAtiva`, ver entitlement.ts), e QUEM é a carteira
 * segue decidido pelo escopo do JWT abaixo — REP com `venId` conversa;
 * master/sem-vínculo recebe recusa honesta até o seletor de vendedor da F7.
 */
import { schemaAtual } from "../../config/tenant";
import { cotaPorEmpresaValida } from "./preparoPorTenant";
import { db } from "../../shared/db";
import { pool } from "../../config/db";
import { env } from "../../config/env";
import { ColetorDePrevias, criarColetor } from "./previas/coletor";
/* F6b — conversas guardadas. Tudo atrás de `IRIS_CONVERSAS` (desligado): `caminhoDeConversasAtivo` decide se algo
   disto roda. Desligado, nenhuma consulta a mais, nenhum evento a mais, nenhuma coluna a mais na telemetria. */
import {
  abrirTurno,
  caminhoDeConversasAtivo,
  comRegistro,
  concluirDoChat,
  eventosDaReproducao,
  historicoParaModelo,
  mensagensDoHistorico,
  montarQuem,
  type ColetorComRegistro,
  type Quem,
} from "./conversas";
import {
  AVISO_PROMESSA_SEM_PREVIA,
  promessaSemPrevia,
} from "./previas/promessaSemPrevia";
import { randomUUID } from "node:crypto";
import { Request, Response } from "express";
import { podeUsarIrisChat } from "./entitlement";
import { buildSystemBlocks, SystemBlock } from "./systemPrompt";
import { INTENCAO_RISCO_RE } from "./guarda/regraDeRisco";
import { assuntoDaPergunta } from "./guarda/assuntos";
import { guardaLigada } from "./guarda/medicao";
import { escolheModelo, ehPerguntaDeMeta, MODEL_HAIKU } from "./router";
import { runOpenAITurn } from "./openaiStream";
import { runGeminiTurn } from "./geminiStream";
import {
  streamAnthropicTurn,
  AnthropicContentBlock,
  AnthropicMessage,
  AnthropicToolDef,
  StreamResult,
} from "./anthropicStream";
import {
  getIrisContextForQuestion,
  getIrisCorpusStatus,
} from "../../shared/corpus/irisCorpus";
import { resolvePersonalVendedor } from "../../shared/scope";
import { comoPessoal } from "../../shared/escopoPessoal";
import { camposDePapelDoCtx } from "./ambienteRiscoIndustria";
import { carteiraPorVendedorDoTurno } from "./tools/_carteira-propria";
import { podeVerMeta } from "../../shared/meta";
import {
  recusaSemCarteira,
  SEM_CARTEIRA,
  TOOLS_SEM_CARTEIRA,
} from "./tools/ctx";
import { avaliarOrcamento } from "../../shared/iris-orcamento";
import { registrarUso } from "../../shared/iris-uso";
import { calcularCustoUsd } from "../../shared/iris-custo";
import {
  CONSULTAR_DADOS_LIVRE_TOOL,
  consultarDadosLivre,
  MINHA_CARTEIRA_TOOL,
  minhaCarteira,
  MEUS_PEDIDOS_TOOL,
  meusPedidos,
  MINHAS_VENDAS_TOOL,
  minhasVendas,
  PANORAMA_VENDAS_TOOL,
  panoramaVendas,
  CLIENTES_NUNCA_COMPRARAM_TOOL,
  clientesNuncaCompraram,
  CLIENTES_QUE_SUMIRAM_TOOL,
  clientesQueSumiram,
  CLIENTES_OCULTOS_TOOL,
  clientesOcultosEstatisticas,
  ITENS_INEDITOS_TOOL,
  itensIneditos,
  CONSULTAR_VENDAS_PERIODO_TOOL,
  consultarVendasPeriodo,
  COMPARAR_ANOS_TOOL,
  compararAnos,
  CONSULTAR_VENDAS_CRUZADO_TOOL,
  consultarVendasCruzado,
  CURVA_ABC_TOOL,
  curvaAbc,
  CURVA_ABC_CRUZADA_TOOL,
  curvaAbcCruzada,
  RANKING_CLIENTES_TOOL,
  rankingClientes,
  CONSULTAR_ITENS_PERIODO_TOOL,
  consultarItensPeriodo,
  CONSULTAR_PEDIDOS_TOOL,
  consultarPedidos,
  CONSULTAR_PEDIDOS_POR_ITEM_TOOL,
  consultarPedidosPorItem,
  AGRUPAR_CLIENTES_REDE_TOOL,
  agruparClientesRede,
  ULTIMO_PRECO_TOOL,
  ultimoPreco,
  META_DA_INDUSTRIA_TOOL,
  metaDaIndustria,
  CATALOGO_TOOL,
  catalogo,
  REGISTRAR_LACUNA_TOOL,
  registrarLacuna,
  CLIENTES_EM_RISCO_TOOL,
  clientesEmRisco,
  FECHAMENTO_DO_MES_TOOL,
  fechamentoDoMes,
  PRONTIDAO_DOS_CADASTROS_TOOL,
  prontidaoDosCadastros,
  INATIVAR_SEM_MOVIMENTO_TOOL,
  inativarSemMovimento,
  CADASTRAR_CADASTRO_TOOL,
  cadastrarCadastro,
  ATUALIZAR_DESCONTOS_TOOL,
  atualizarDescontos,
  REMOVER_ITENS_TOOL,
  removerItens,
  MESCLAR_ITENS_TOOL,
  mesclarItens,
  PEDIDOS_A_TRANSMITIR_TOOL,
  pedidosATransmitir,
  HISTORICO_DE_ENVIOS_TOOL,
  historicoDeEnvios,
  ENVIOS_PENDENTES_DE_DECISAO_TOOL,
  enviosPendentesDeDecisao,
  EXPLICAR_PRECO_ITEM_TOOL,
  explicarPrecoItem,
  PREPARAR_RASCUNHO_PEDIDO_TOOL,
  prepararRascunhoPedido,
  toolsDePedidoV2Ligadas,
  ToolContext,
} from "./tools";
import { definirTool, validarArgsDaTool } from "./toolContract";
import { iniciarSombra } from "./porta/sombra";
import { criarGuardaDoChat } from "./guardaDaSerie";
import {
  auditoriaDoTextoLigada,
  criarGuardaDoTexto,
  guardaDoTextoAtiva,
  leituraDeApoioAtiva,
  linhaDeAuditoria,
  type GuardaDoChat,
} from "./guardaDoTexto";
import {
  celulasDasRelacoes,
  numerosDesenhados,
  criarGuardaDaTabela,
} from "./blocos/guardaDaTabela";
import { caminhoDeBlocosAtivo, lerCapacidades } from "./blocos/capacidades";
import {
  criarCapturaDeBlocos,
  montarEnvelopeDoTurno,
  precisaDeDadosAte,
} from "./blocos/noTurno";
import { criarFiltroDeDesenho } from "./blocos/filtroDeDesenho";
import {
  AVISO_VALOR_RETIRADO,
  criarGuardaDoDinheiro,
} from "./guardaDoDinheiro";
import {
  AVISO_DE_FORMATO,
  ehPedidoSobreAConversa,
  lerPedidoDeFormato,
  semConsultaSemQuadro,
} from "./blocos/pedidoDeFormato";
import {
  avisoDePeriodo,
  mesesDoTurno,
  semComparacaoEntreAnos,
} from "./blocos/periodoRelativo";
import { dadosAteDoTurno } from "./fontes/montar";
import {
  calcularDesfecho,
  INTERVALO_PING_MS,
  payloadVazio,
  rotuloDaFerramenta,
  sinalDeVidaLigado,
  type Desfecho,
  type FatosDoTurno,
} from "./sinalDeVida";

// D-08: MAX_TURNS=5, max_tokens 4096. O provedor/modelo são configuração de
// ambiente; OpenAI é o caminho econômico padrão e Anthropic permanece rollback.
const MODEL = "claude-sonnet-5";
const MAX_TOKENS = 4096;
const MAX_TURNS = 5;
// Cap defensivo de tamanho de mensagem — higiene de input, não é regra de negócio
// da spec (que não define um limite); generoso o bastante pra qualquer pergunta
// real de REP, curto o bastante pra não virar vetor de abuso de custo.
const MAX_MESSAGE_CHARS = 4000;
// D-04: histórico do CLIENTE, cap 20 — o servidor não guarda sessão.
const MAX_HISTORY = 20;

type IrisProvider = "openai" | "anthropic" | "gemini";

export function configuredProvider(): IrisProvider {
  const provider = process.env.IRIS_PROVIDER?.trim().toLowerCase();
  if (provider === "anthropic") return "anthropic";
  if (provider === "gemini") return "gemini";
  return "openai";
}

export function providerApiKey(provider: IrisProvider): string | undefined {
  if (provider === "openai") return process.env.OPENAI_API_KEY;
  if (provider === "gemini") return process.env.GEMINI_API_KEY;
  return process.env.ANTHROPIC_API_KEY;
}

function providerForTurn(model: string): IrisProvider {
  if (process.env.IRIS_PROVIDER?.trim()) return configuredProvider();
  // Mantém scripts de prova antigos que passam explicitamente um modelo Claude,
  // sem transformar uma chave Anthropic em uma chamada OpenAI por acidente.
  const nome = model.toLowerCase();
  if (nome.startsWith("claude-")) return "anthropic";
  if (nome.startsWith("gemini-")) return "gemini";
  return "openai";
}

async function runProviderTurn(
  provider: IrisProvider,
  params: Parameters<typeof streamAnthropicTurn>[0],
  callbacks: Parameters<typeof streamAnthropicTurn>[1],
) {
  if (provider === "openai") return runOpenAITurn(params, callbacks);
  if (provider === "gemini") return runGeminiTurn(params, callbacks);
  return streamAnthropicTurn(params, callbacks);
}

/** Catálogo nomeado e tipado. Consulta livre não entra no caminho normal. */
const TOOLS_NOMEADAS: AnthropicToolDef[] = [
  MINHA_CARTEIRA_TOOL,
  MEUS_PEDIDOS_TOOL,
  MINHAS_VENDAS_TOOL,
  PANORAMA_VENDAS_TOOL,
  CLIENTES_NUNCA_COMPRARAM_TOOL,
  CLIENTES_QUE_SUMIRAM_TOOL,
  CLIENTES_OCULTOS_TOOL,
  ITENS_INEDITOS_TOOL,
  CONSULTAR_VENDAS_PERIODO_TOOL,
  COMPARAR_ANOS_TOOL,
  CONSULTAR_VENDAS_CRUZADO_TOOL,
  CURVA_ABC_TOOL,
  CURVA_ABC_CRUZADA_TOOL,
  RANKING_CLIENTES_TOOL,
  CONSULTAR_ITENS_PERIODO_TOOL,
  CONSULTAR_PEDIDOS_TOOL,
  CONSULTAR_PEDIDOS_POR_ITEM_TOOL,
  AGRUPAR_CLIENTES_REDE_TOOL,
  ULTIMO_PRECO_TOOL,
  /* Saiu do ar e voltou no MESMO dia (2026-08-29). Na 1ª versão cruzava
     escopos diferentes — meta da marca ÷ venda de um REP — e dava 8,8%
     onde o painel dava 95%. Agora as duas pontas vêm da marca inteira, e
     a paridade com o BI é provada na migration da view do realizado. */
  META_DA_INDUSTRIA_TOOL,
  CATALOGO_TOOL,
  CLIENTES_EM_RISCO_TOOL,
  /* F5 do Fechamento do mês (25/11/2026): o mês corrente pronto no servidor — a IRIS narra, não recalcula. */
  FECHAMENTO_DO_MES_TOOL,
  /* Check-list dos cadastros (04/12/2026): a IRIS avisa o que falta e onde resolver — só agregados, leitura. */
  PRONTIDAO_DOS_CADASTROS_TOOL,
  INATIVAR_SEM_MOVIMENTO_TOOL,
  CADASTRAR_CADASTRO_TOOL,
  ATUALIZAR_DESCONTOS_TOOL,
  REMOVER_ITENS_TOOL,
  MESCLAR_ITENS_TOOL,
  REGISTRAR_LACUNA_TOOL,
];

/** Recurso experimental, deliberadamente desligado. Só volta após novo gate. */
export function consultaLivreHabilitada(): boolean {
  return process.env.IRIS_CONSULTA_LIVRE_ENABLED === "true";
}

/**
 * F11 (Pedidos V2): as tools que só funcionam onde o schema de escrita dos pedidos existe (hoje, só o ensaio). Entram no
 * catálogo SÓ com `IRIS_TOOLS_PEDIDO_V2=true` — desligado por padrão, e desligar é a recuperação da fase. Mesmo ligadas,
 * cada uma sonda o catálogo e responde «ainda não disponível» onde o DDL não existe.
 */
const TOOLS_PEDIDO_V2: AnthropicToolDef[] = [
  PEDIDOS_A_TRANSMITIR_TOOL,
  HISTORICO_DE_ENVIOS_TOOL,
  ENVIOS_PENDENTES_DE_DECISAO_TOOL,
  EXPLICAR_PRECO_ITEM_TOOL,
  PREPARAR_RASCUNHO_PEDIDO_TOOL,
];

export function catalogoAtivo(): AnthropicToolDef[] {
  const nomeadas = toolsDePedidoV2Ligadas()
    ? [...TOOLS_NOMEADAS, ...TOOLS_PEDIDO_V2]
    : TOOLS_NOMEADAS;
  return consultaLivreHabilitada()
    ? [...nomeadas, CONSULTAR_DADOS_LIVRE_TOOL]
    : nomeadas;
}

/**
 * A capability de churn só entra no catálogo do modelo quando a pergunta
 * expressa essa intenção. Isto é uma trava de roteamento, não uma regra de
 * negócio: os limiares continuam exclusivamente em `analisarChurn`. Além de
 * evitar custo, impede que o modelo use o resultado de churn para responder
 * ranking ABC ou "nunca compraram".
 */
export { INTENCAO_RISCO_RE };

export function toolsForIrisQuestion(
  question: string,
  /** Guarda de medição: a reexecução oferece o cardápio inteiro. */
  cardapioCheio = false,
): AnthropicToolDef[] {
  const tools = catalogoAtivo();
  if (cardapioCheio) return tools;
  const normalizada = question
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
  if (INTENCAO_RISCO_RE.test(normalizada)) return tools;
  /* Guarda de medição (I6): a rede ampla de ASSUNTO também roteia o cardápio —
     vale para o chat SSE e para a ponte. Sem reexecução (barato). */
  if (guardaLigada() && assuntoDaPergunta(question) === "risco") return tools;
  return tools.filter((tool) => tool.name !== "clientes_em_risco");
}

/** Registro nome→handler — único ponto de despacho do loop. Todo handler tem o
 * MESMO contrato `(input, ctx) => Promise<resultado>` (ver `tools/*.ts`) — o
 * `input` de cada um é um tipo mais específico (ex. `MinhaCarteiraInput`), por
 * isso o registro usa `any` aqui (não `unknown`): é só o ponto de despacho
 * genérico, cada handler valida o próprio input internamente. */
type ToolHandler = (
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  input: any,
  ctx: ToolContext,
) => Promise<unknown>;
export type ToolRegistry = Record<string, ToolHandler>;

/** Exportado só para a bancada de escopo (F2.1) chamar a tool REAL pelo mesmo registro do loop. */
export const TOOLS_REGISTRY: ToolRegistry = {
  minha_carteira: minhaCarteira,
  meus_pedidos: meusPedidos,
  minhas_vendas: minhasVendas,
  panorama_vendas: panoramaVendas,
  clientes_nunca_compraram: clientesNuncaCompraram,
  clientes_que_sumiram: clientesQueSumiram,
  clientes_ocultos_estatisticas: clientesOcultosEstatisticas,
  itens_ineditos: itensIneditos,
  consultar_vendas_periodo: consultarVendasPeriodo,
  comparar_anos: compararAnos,
  consultar_vendas_cruzado: consultarVendasCruzado,
  curva_abc: curvaAbc,
  curva_abc_cruzada: curvaAbcCruzada,
  ranking_clientes: rankingClientes,
  consultar_itens_periodo: consultarItensPeriodo,
  consultar_pedidos: consultarPedidos,
  consultar_pedidos_por_item: consultarPedidosPorItem,
  agrupar_clientes_rede: agruparClientesRede,
  ultimo_preco: ultimoPreco,
  meta_da_industria: metaDaIndustria,
  catalogo: catalogo,
  consultar_dados_livre: consultarDadosLivre,
  registrar_lacuna: registrarLacuna,
  clientes_em_risco: clientesEmRisco,
  fechamento_do_mes: fechamentoDoMes,
  prontidao_dos_cadastros: prontidaoDosCadastros,
  inativar_sem_movimento: inativarSemMovimento,
  cadastrar_cadastro: cadastrarCadastro,
  atualizar_descontos: atualizarDescontos,
  remover_itens: removerItens,
  mesclar_itens: mesclarItens,
  // F11: só são despachadas se estiverem no catálogo do turno (interruptor); cada handler também confere o interruptor.
  pedidos_a_transmitir: pedidosATransmitir,
  historico_de_envios: historicoDeEnvios,
  envios_pendentes_de_decisao: enviosPendentesDeDecisao,
  explicar_preco_item: explicarPrecoItem,
  preparar_rascunho_pedido: prepararRascunhoPedido,
};

export type ProviderTurn = (
  provider: IrisProvider,
  params: Parameters<typeof streamAnthropicTurn>[0],
  callbacks: Parameters<typeof streamAnthropicTurn>[1],
) => Promise<StreamResult>;

function sanitizeHistory(raw: unknown): AnthropicMessage[] {
  if (!Array.isArray(raw)) return [];
  const clean: AnthropicMessage[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const role = (item as Record<string, unknown>).role;
    const content = (item as Record<string, unknown>).content;
    if (
      (role === "user" || role === "assistant") &&
      typeof content === "string" &&
      content.trim()
    ) {
      clean.push({ role, content });
    }
  }
  return clean.slice(-MAX_HISTORY);
}

function startSse(res: Response): void {
  res.status(200);
  res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("Connection", "keep-alive");
  // Desliga buffering de proxy reverso (nginx etc.) — o stream chega ao
  // cliente conforme é gerado, não em lote no fim.
  res.setHeader("X-Accel-Buffering", "no");
  res.flushHeaders();
}

function sseSend(res: Response, event: string, data: unknown): void {
  res.write(`event: ${event}\n`);
  res.write(`data: ${JSON.stringify(data)}\n\n`);
}

/** Um erro de tool sempre tem a forma `{erro, mensagem, dica}` (ver `tools/ctx.ts`
 * `ToolErrorResult` e cada handler) — sucesso nunca tem a chave `erro`. */
function toolFalhou(payload: unknown): boolean {
  return (
    !!payload &&
    typeof payload === "object" &&
    "erro" in (payload as Record<string, unknown>)
  );
}

/** O que o navegador recebe de um resultado de tool: só identidade e êxito.
 *  Projeção por LISTA PERMITIDA — campo novo no resultado não vaza por acaso
 *  (auditoria do revisor, 07/12/2026, item 13). */
export function frameToolResult(tool: {
  id: string;
  name: string;
  ok: boolean;
}): {
  id: string;
  name: string;
  ok: boolean;
} {
  return { id: tool.id, name: tool.name, ok: tool.ok };
}

export interface IrisLoopEvents {
  onTextDelta?: (text: string) => void;
  onToolCall?: (tool: { id: string; name: string; input: unknown }) => void;
  /** `dados` é o resultado CRU da tool e fica NO SERVIDOR: a guarda da série,
   *  o desfecho (`payloadVazio`) e a ponte do `/iris/environment` o leem em
   *  memória. O frame SSE `tool_result` leva só `{id, name, ok}`
   *  (`frameToolResult`) — o navegador nunca recebe CNPJ, ids ou erro cru de
   *  banco. O trace NUNCA o registra. */
  onToolResult?: (tool: {
    id: string;
    name: string;
    ok: boolean;
    dados?: unknown;
  }) => void;
  /** Trace seguro: não contém input, output, prompt ou resultado de tool. */
  onTrace?: (trace: IrisLoopTrace) => void;
}

export interface IrisModelTrace {
  round: number;
  /** Subconjunto da saída, somente quando informado pelo provedor. */
  reasoningTokens?: number;
  durationMs: number;
  timeToFirstTextMs: number | null;
  toolsRequested: number;
  stopReason: string | null;
  failed: boolean;
}

export interface IrisToolTrace {
  round: number;
  index: number;
  name: string;
  durationMs: number;
  ok: boolean;
  /** Parâmetros da chamada: só os NOMES (e o valor dos que são enum/número de controle, nunca texto livre nem dado de cliente). */
  args?: Record<string, string | number | boolean | null>;
}

/** Parâmetros cujo valor é de controle (enum, contagem, período) e pode ir ao log; o resto vai só o nome (valor `null`). */
const PARAMS_DE_CONTROLE = new Set([
  "por",
  "limite",
  "agrupar_por",
  "modo",
  "eixo",
  "ordem",
  "dimensao",
  "ano_a",
  "ano_b",
  "data_inicio",
  "data_fim",
]);

/** Resumo seguro dos argumentos de uma chamada de ferramenta para o log de diagnóstico. */
export function argsParaTrace(
  args: unknown,
): Record<string, string | number | boolean | null> | undefined {
  if (args === null || typeof args !== "object" || Array.isArray(args))
    return undefined;
  const out: Record<string, string | number | boolean | null> = {};
  for (const [k, v] of Object.entries(args as Record<string, unknown>)) {
    const simples =
      typeof v === "number" ||
      typeof v === "boolean" ||
      (typeof v === "string" && v.length <= 24);
    out[k] =
      PARAMS_DE_CONTROLE.has(k) && simples
        ? (v as string | number | boolean)
        : null;
  }
  return out;
}

export interface IrisLoopTrace {
  durationMs: number;
  modelCalls: number;
  toolCalls: number;
  rounds: IrisModelTrace[];
  tools: IrisToolTrace[];
  forcedFinal: boolean;
  failed: boolean;
}

export interface IrisLoopResult {
  stopReason: string | null;
  usage: unknown;
  trace: IrisLoopTrace;
}

/** Metadados seguros da fatia enviada ao modelo neste turno. Não contém texto,
 * prompt, argumento, resultado de tool ou dado de cliente. */
export interface IrisContextTrace {
  selector: "lexico-v1";
  selectedKeys: string[];
  totalKeys: number;
  chars: number;
}

/**
 * O laço de tool-use em si — MAX_TURNS turnos chamando o Sonnet em streaming,
 * executando as tools pedidas via `TOOLS_REGISTRY`, devolvendo o resultado ao
 * modelo, até `end_turn` (ou MAX_TURNS, com 1 chamada final sem tools pra
 * nunca deixar o REP sem resposta — nunca loop infinito). `messages` é
 * mutado em lugar (acumula o histórico do turno) — quem chama já deve ter
 * colocado a pergunta do REP nele antes de invocar.
 *
 * Não sabe nada de HTTP/SSE — só chama os callbacks de `events` conforme os
 * eventos acontecem. O handler HTTP (`chatHandler`, abaixo) é quem liga isso
 * no SSE; a prova ao vivo (`scripts/prove-iris-chat.ts`) liga direto num
 * `ctx` de teste, sem passar pela resolução de escopo via JWT.
 */
export async function runIrisTurnLoop(
  apiKey: string,
  system: SystemBlock[],
  messages: AnthropicMessage[],
  ctx: ToolContext,
  events: IrisLoopEvents = {},
  model: string = MODEL,
  opts: {
    semConsultaLivre?: boolean;
    /** Guarda de medição (guarda/medicao.ts): reexecução com o cardápio cheio. */
    cardapioCheio?: boolean;
    /** Intercepta uma chamada de tool ANTES de executá-la: devolver um payload
     *  substitui a execução (a ponte adia `registrar_lacuna` de rodada que
     *  pode ser descartada). `undefined` = executa normalmente. */
    interceptar?: (nome: string, args: unknown) => unknown;
    /** F3 — façade de cancelamento (relatório 18 §3.1). Ausente = nunca cancela
     *  (comportamento idêntico ao anterior; retrocompatível). Checado em três
     *  pontos: topo do turno, antes de despachar cada tool, e depois que uma
     *  tool já em execução volta (resultado tardio é descartado). NÃO interrompe
     *  uma tool em voo — `abort` não alcança o interior do handler. */
    sinal?: { aborted(): boolean };
    /** Injeções internas para testes sem rede/banco; não são aceitas pelo HTTP. */
    providerTurn?: ProviderTurn;
    toolRegistry?: ToolRegistry;
  } = {},
): Promise<IrisLoopResult> {
  // CAMADA 3 da trava de orçamento (`shared/iris-orcamento.ts`, nível
  // "tools_only"): quando o tenant está em 90%+ do teto do mês, tira a tool
  // MAIS CARA (`consultar_dados_livre`, SQL livre) da lista — a IRIS continua
  // respondendo com as tools nomeadas (mais baratas), só perde o último
  // recurso. Isso reescreve o prefixo de cache do prompt UMA vez (a ordem das
  // tools faz parte do que é cacheado — `PADRAO-economia-llm-cache`: "tools em
  // ordem determinística"), mas é aceitável e TRANSIENTE: as demais tools
  // mantêm a MESMA ordem relativa, só a última entra/sai da lista conforme o
  // nível do orçamento naquele turno.
  const perguntaAtual = [...messages]
    .reverse()
    .find(
      (message) =>
        message.role === "user" && typeof message.content === "string",
    );
  const toolsDaPergunta = toolsForIrisQuestion(
    typeof perguntaAtual?.content === "string" ? perguntaAtual.content : "",
    opts.cardapioCheio === true,
  );
  const toolsDoOrcamento = opts.semConsultaLivre
    ? toolsDaPergunta.filter((t) => t.name !== "consultar_dados_livre")
    : toolsDaPergunta;
  /* «em barras», «da maior para a menor» sobre a conversa: só consultas que a tela sabe desenhar. */
  const textoDaPergunta =
    typeof perguntaAtual?.content === "string" ? perguntaAtual.content : "";
  const toolsDoTurno = semComparacaoEntreAnos(
    textoDaPergunta,
    ehPedidoSobreAConversa(textoDaPergunta, messages.length)
      ? semConsultaSemQuadro(toolsDoOrcamento)
      : toolsDoOrcamento,
  );
  const nomesAnunciados = new Set(toolsDoTurno.map((tool) => tool.name));
  const definicoes = new Map(
    toolsDoTurno.map((tool) => [tool.name, definirTool(tool)]),
  );
  const providerTurn = opts.providerTurn ?? runProviderTurn;
  const toolRegistry = opts.toolRegistry ?? TOOLS_REGISTRY;
  const registryInjetado = opts.toolRegistry !== undefined;
  // F3 — façade de cancelamento. Ausente = nunca cancela.
  const sinal = opts.sinal ?? { aborted: () => false };

  let lastStopReason: string | null = null;
  // Uso ACUMULADO de TODOS os turnos internos (não só o último) — a conta de custo
  // real soma todas as chamadas ao modelo do laço de tool-use.
  const total: Record<string, number> = {
    input_tokens: 0,
    output_tokens: 0,
    cache_read_input_tokens: 0,
    cache_creation_input_tokens: 0,
  };

  const loopStartedAt = Date.now();
  const trace: IrisLoopTrace = {
    durationMs: 0,
    modelCalls: 0,
    toolCalls: 0,
    rounds: [],
    tools: [],
    forcedFinal: false,
    failed: false,
  };
  let traceEmitted = false;
  const emitTrace = (): void => {
    if (traceEmitted) return;
    traceEmitted = true;
    trace.durationMs = Date.now() - loopStartedAt;
    events.onTrace?.(trace);
  };
  const finish = (stopReason: string | null): IrisLoopResult => {
    emitTrace();
    return { stopReason, usage: total, trace };
  };
  const addUsage = (u: unknown) => {
    if (u && typeof u === "object") {
      // Soma apenas o detalhamento informado; a ausência segue visível no traço.
      // output_tokens continua contendo TODO o output, inclusive raciocínio.
      if (typeof (u as Record<string, unknown>).reasoning_tokens === "number") {
        total.reasoning_tokens ??= 0;
      }
      for (const k of Object.keys(total)) {
        total[k] += Number((u as Record<string, unknown>)[k]) || 0;
      }
    }
  };

  try {
    for (let turn = 0; turn < MAX_TURNS; turn++) {
      // F3 (1) — topo do turno: cancela ANTES de gastar token com o provedor.
      if (sinal.aborted()) {
        return finish("cancelled");
      }
      const modelStartedAt = Date.now();
      let firstTextAt: number | null = null;
      trace.modelCalls += 1;
      let result;
      try {
        result = await providerTurn(
          providerForTurn(model),
          {
            apiKey,
            model,
            maxTokens: MAX_TOKENS,
            system,
            tools: toolsDoTurno,
            messages,
          },
          {
            onTextDelta: (text) => {
              if (firstTextAt === null) firstTextAt = Date.now();
              // F3 — delta tardio: se o cancelamento já foi sinalizado, NÃO
              // repassa texto ao chamador (o cliente já saiu / foi cancelado).
              if (!sinal.aborted()) {
                events.onTextDelta?.(text);
              }
            },
          },
        );
      } catch (error) {
        trace.rounds.push({
          round: turn,
          durationMs: Date.now() - modelStartedAt,
          timeToFirstTextMs:
            firstTextAt === null ? null : firstTextAt - modelStartedAt,
          toolsRequested: 0,
          stopReason: null,
          failed: true,
        });
        trace.failed = true;
        throw error;
      }
      trace.rounds.push({
        round: turn,
        ...(result.usage.reasoning_tokens === undefined
          ? {}
          : { reasoningTokens: result.usage.reasoning_tokens }),
        durationMs: Date.now() - modelStartedAt,
        timeToFirstTextMs:
          firstTextAt === null ? null : firstTextAt - modelStartedAt,
        toolsRequested: result.content.filter(
          (block) => block.type === "tool_use",
        ).length,
        stopReason: result.stopReason,
        failed: false,
      });
      lastStopReason = result.stopReason;
      addUsage(result.usage);
      messages.push({ role: "assistant", content: result.content });

      // F3 (1c) — provedor voltou com texto/end_turn: se o cancelamento foi
      // sinalizado enquanto o provedor estava em voo, NÃO conclui o turno.
      if (sinal.aborted()) {
        return finish("cancelled");
      }

      if (result.stopReason !== "tool_use") {
        return finish(result.stopReason);
      }

      const toolUseBlocks = result.content.filter(
        (b): b is Extract<AnthropicContentBlock, { type: "tool_use" }> =>
          b.type === "tool_use",
      );

      const toolResults: {
        type: "tool_result";
        tool_use_id: string;
        content: string;
      }[] = [];
      for (const [toolIndex, tu] of toolUseBlocks.entries()) {
        // F3 (2) — antes de despachar: se cancelou, NÃO despacha esta tool
        // nem as seguintes. Retorna sem adicionar tool_result.
        if (sinal.aborted()) {
          return finish("cancelled");
        }
        const toolStartedAt = Date.now();
        trace.toolCalls += 1;
        events.onToolCall?.({ id: tu.id, name: tu.name, input: tu.input });

        const handler = toolRegistry[tu.name];
        const foraDoCatalogo =
          !registryInjetado && !nomesAnunciados.has(tu.name);
        let payload: unknown;
        const definicao = definicoes.get(tu.name);
        const validacao = definicao
          ? validarArgsDaTool(definicao, tu.input)
          : { ok: true as const, args: tu.input };
        if (!handler || foraDoCatalogo) {
          payload = {
            erro: "tool_desconhecida",
            mensagem: `A ferramenta '${tu.name}' não existe.`,
            dica: "Use apenas as ferramentas listadas.",
          };
        } else if (ctx.semCarteira && !TOOLS_SEM_CARTEIRA.has(tu.name)) {
          /* PORTÃO ÚNICO do gestor sem carteira (D-17): o handler nem é chamado. */
          payload = recusaSemCarteira();
        } else if (!validacao.ok) {
          payload = {
            erro: "entrada_invalida",
            mensagem: validacao.motivo,
            dica: "Respeite os parâmetros da ferramenta listada.",
          };
        } else if (
          opts.interceptar &&
          (payload = opts.interceptar(tu.name, validacao.args)) !== undefined
        ) {
          /* execução adiada/substituída pelo chamador */
        } else {
          try {
            payload = await handler(validacao.args, ctx);
          } catch (e: unknown) {
            const msg =
              e instanceof Error ? e.message : "falha ao executar a ferramenta";
            console.error(`❌ [iris/chat tool:${tu.name}]`, msg);
            payload = {
              erro: "excecao_tool",
              mensagem: msg,
              dica: "tente novamente ou refine o pedido",
            };
          }
        }

        const ok = !toolFalhou(payload);
        const nomeSeguro = toolRegistry[tu.name] ? tu.name : "desconhecida";
        trace.tools.push({
          round: turn,
          index: toolIndex,
          name: nomeSeguro,
          durationMs: Date.now() - toolStartedAt,
          ok,
          args: argsParaTrace(validacao.ok ? validacao.args : undefined),
        });
        // F3 (3) — depois que a tool voltou: se o sinal disparou durante a
        // execução (tool em voo quando cancela), o resultado é DESCARTADO —
        // não vira tool_result, não entra no histórico para o provedor, e o
        // `onToolResult` não é emitido (nada late chega a quem já ouviu o
        // cancelamento). O efeito externo da tool, se consumado, NÃO é desfeito
        // aqui — isso é responsabilidade do observador de efeito do chamador.
        if (sinal.aborted()) {
          return finish("cancelled");
        }
        events.onToolResult?.({
          id: tu.id,
          name: tu.name,
          ok,
          /* O `trace` acima recebe só nome/duração/ok — nunca o payload. Aqui
           o dado cru vai apenas para quem escutou o evento em memória (a
           ponte que monta o painel); nada disso é logado. */
          dados: payload,
        });
        toolResults.push({
          type: "tool_result",
          tool_use_id: tu.id,
          content: JSON.stringify(payload),
        });
      }
      messages.push({ role: "user", content: toolResults });
    }

    // Atingiu MAX_TURNS ainda pedindo tool — nunca loop infinito: 1 chamada
    // final SEM tools, força a IRIS a responder em texto com o que já apurou
    // (mesmo padrão de fechamento do tool-loop do V1, `tool-loop.ts:123-144`).
    if (lastStopReason === "tool_use") {
      // F3 (1b) — mesmo cancelamento vale antes da chamada final sem tools.
      if (sinal.aborted()) {
        return finish("cancelled");
      }
      trace.forcedFinal = true;
      const modelStartedAt = Date.now();
      let firstTextAt: number | null = null;
      trace.modelCalls += 1;
      let final: StreamResult;
      try {
        final = await providerTurn(
          providerForTurn(model),
          {
            apiKey,
            model,
            maxTokens: MAX_TOKENS,
            system,
            tools: [],
            messages,
          },
          {
            onTextDelta: (text) => {
              if (firstTextAt === null) firstTextAt = Date.now();
              // F3 — delta tardio: se o cancelamento já foi sinalizado, NÃO
              // repassa texto ao chamador (o cliente já saiu / foi cancelado).
              if (!sinal.aborted()) {
                events.onTextDelta?.(text);
              }
            },
          },
        );
      } catch (error) {
        trace.rounds.push({
          round: MAX_TURNS,
          durationMs: Date.now() - modelStartedAt,
          timeToFirstTextMs:
            firstTextAt === null ? null : firstTextAt - modelStartedAt,
          toolsRequested: 0,
          stopReason: null,
          failed: true,
        });
        trace.failed = true;
        throw error;
      }
      trace.rounds.push({
        round: MAX_TURNS,
        ...(final.usage.reasoning_tokens === undefined
          ? {}
          : { reasoningTokens: final.usage.reasoning_tokens }),
        durationMs: Date.now() - modelStartedAt,
        timeToFirstTextMs:
          firstTextAt === null ? null : firstTextAt - modelStartedAt,
        toolsRequested: 0,
        stopReason: final.stopReason,
        failed: false,
      });
      addUsage(final.usage);
      // F3 (1d) — se o cancelamento chegou durante a chamada final em voo,
      // não conclui com resposta tardia.
      if (sinal.aborted()) {
        return finish("cancelled");
      }
      return finish(final.stopReason ?? "max_turns");
    }

    return finish(lastStopReason);
  } catch (error) {
    trace.failed = true;
    emitTrace();
    throw error;
  }
}

export async function chatHandler(req: Request, res: Response): Promise<void> {
  // Cronômetro do turno inteiro — vira `duracaoMs` na telemetria de custo
  // (passo 9, no fim). Medido aqui (não só ao redor do loop) de propósito:
  // inclui a checagem de orçamento e o roteamento, que também são tempo de
  // resposta real pro REP.
  const inicio = Date.now();
  // ── F3 — estado de desconexão/conclusão vive NO ESCOPO DO HANDLER (fora do
  // `try`), para que o `catch` também consiga limpar listeners e não relatar
  // erro como entregue num socket já morto. ────────────────────────────────
  let desconectado = false;
  let concluido = false;
  /* F1 (sinal de vida): `IRIS_SINAL_DE_VIDA=off` desliga ping, atividade e `desfecho`. O `ping`/`atividade` só saem
     se o corpo declarar `sinal_de_vida_v1`; o `desfecho` sai em todo `done`. Nada disto guarda texto nem toca no banco. */
  const sinalLigado = sinalDeVidaLigado();
  let comAtividade = false;
  let timerPing: ReturnType<typeof setInterval> | undefined;
  function pararPing() {
    if (timerPing) clearInterval(timerPing);
    timerPing = undefined;
  }
  const ferramentasDoTurno: FatosDoTurno["ferramentas"] = [];
  let desfechoLogado = false;
  /** Uma linha de log por turno — sem texto da pergunta nem valores. */
  const logarDesfecho = (d: Desfecho, guardaTrocou: boolean) => {
    if (!sinalLigado || desfechoLogado) return;
    desfechoLogado = true;
    console.log(
      `🏁 [iris/chat desfecho] ${d} · ferramentas ${ferramentasDoTurno.length} · guarda trocou ${guardaTrocou ? "s" : "n"} · ${Date.now() - inicio} ms`,
    );
  };
  /** Saída antecipada: o `done` leva `desfecho: "limitacao"`. */
  const doneAntecipado = (stopReason: string) => {
    sseSend(res, "done", {
      stopReason,
      usage: null,
      ...(sinalLigado ? { desfecho: "limitacao" satisfies Desfecho } : {}),
    });
    logarDesfecho("limitacao", false);
  };
  const marcacarDesc = () => {
    if (!concluido) desconectado = true;
    pararPing();
  };
  const reqOn = typeof req.on === "function" ? req.on.bind(req) : undefined;
  const reqOff = typeof req.off === "function" ? req.off.bind(req) : undefined;
  const resOn = typeof res.on === "function" ? res.on.bind(res) : undefined;
  const resOff = typeof res.off === "function" ? res.off.bind(res) : undefined;
  /* Handler NOMEADO do `res.on("close")` — precisa ter referência estável para
     o `off` removê-lo em BOM estado e no `catch`. */
  const noDescNoClose = () => {
    if (!res.writableEnded) marcacarDesc();
  };
  const limparListeners = () => {
    pararPing();
    reqOff?.("aborted", marcacarDesc);
    resOff?.("close", noDescNoClose);
  };
  /* Prévias com botão deste turno: fora do `try` para o `catch` poder descartá-las. */
  let previas: ColetorDePrevias | undefined;
  /* F6b — o turno reservado e o registro das prévias dele. Fora do `try` pelo mesmo motivo de `previas`: o `catch`
     precisa concluir o turno como `falhou`. `null`/`undefined` = caminho novo desligado, nada muda. */
  let reserva: { turnoId: string; conversaId: string; quem: Quem } | null =
    null;
  let registro: ColetorComRegistro | undefined;
  try {
    // ── 1. Entitlement server-side (D-09/D-11) — ANTES de qualquer coisa.
    //    O gate é o PLANO DE IA ativo (o chat é auto-atendimento do REP);
    //    QUEM é a carteira vem do escopo do JWT no passo 5. ────────────────
    if (!podeUsarIrisChat(req.user)) {
      res.status(403).json({
        code: "IRIS_FORBIDDEN",
        message: "IRIS conversacional exige o plano de IA ativo na sua conta.",
      });
      return;
    }

    // ── 2. Corpus vazio → 503 (a IRIS não conversa sem cérebro). ──────────
    const corpusStatus = await getIrisCorpusStatus();
    if (!corpusStatus.ok) {
      res.status(503).json({
        code: "IRIS_CORPUS_UNAVAILABLE",
        message:
          "IRIS sem cérebro no momento (corpus indisponível) — tente novamente em instantes.",
      });
      return;
    }

    // ── 3. Chave do provedor configurado. ──────────────────────────────────
    const provider = configuredProvider();
    const apiKey = providerApiKey(provider);
    if (!apiKey) {
      res.status(503).json({
        code: "IRIS_SEM_CHAVE",
        message: `IRIS indisponível — chave do provedor ${provider} não configurada.`,
      });
      return;
    }

    // ── 4. Corpo: `{ message, history? }`. ─────────────────────────────────
    const body = req.body as { message?: unknown; history?: unknown };
    const message =
      typeof body?.message === "string" ? body.message.trim() : "";
    if (!message) {
      res.status(400).json({
        code: "MENSAGEM_OBRIGATORIA",
        message: "Informe a mensagem para a IRIS.",
      });
      return;
    }
    if (message.length > MAX_MESSAGE_CHARS) {
      res.status(400).json({
        code: "MENSAGEM_MUITO_LONGA",
        message: `Mensagem excede o limite de ${MAX_MESSAGE_CHARS} caracteres.`,
      });
      return;
    }
    const history = sanitizeHistory(body?.history);

    // ── 5. Escopo PESSOAL — SEMPRE do JWT, nunca do body (D-09/confused-deputy).
    // D-11: a IRIS é AUTO-ATENDIMENTO → responde sobre a carteira DO PRÓPRIO usuário
    // (o vendedor vinculado ao user), independente do role. Um gerente que TAMBÉM é
    // vendedor vê a SUA carteira; sem vínculo → recusa honesta. A visão agregada de
    // gerência (isMaster) é outro recurso (seletor de vendedor, faixa futura). ──
    const userId = req.user?.userId;
    const vendedorId = await resolvePersonalVendedor(userId);

    // ── 5.0 O TENANT VEM PRIMEIRO (Hamilton, 2026-08-28) ────────────────────
    // *"quando a IRIS for fazer qualquer análise, antes de tudo ela deve saber e
    //  considerar o CNPJ do tenant, isso em primeiro lugar, para não correr
    //  risco de embaralhar informações ou pior, mostrar dados de outro tenant"*
    //
    // 🔴 Até aqui a linha era `req.user?.schema || "softhamdev"`. O fallback não
    // é um schema vazio nem um erro: é um TENANT REAL, com dados reais da RO
    // CONSULT. `schema` é OPCIONAL no `JwtPayload` (middleware/auth.ts:15) —
    // um token sem ele fazia a IRIS responder com a carteira de outra empresa,
    // sem erro, sem log, com cara de resposta certa.
    //
    // Vazamento entre tenants não tem grau: ou o escopo é conhecido, ou não se
    // responde. Sem tenant a IRIS RECUSA — mesmo padrão da recusa por falta de
    // vendedor logo abaixo, e da lei da casa: "parar e perguntar > fingir
    // certeza".
    const tenantSchema = (req.user?.schema ?? "").trim();
    if (!tenantSchema) {
      startSse(res);
      sseSend(res, "delta", {
        text:
          "Não consegui identificar a empresa da sua sessão, e sem isso eu não " +
          "consulto nada — o risco de misturar dados de outra empresa é grande " +
          "demais. Faça login de novo; se persistir, avise o suporte.",
      });
      doneAntecipado("sem_tenant");
      res.end();
      return;
    }

    /* Cota por empresa (`tenant-por-cnpj`): `public.iris_uso` é compartilhada e o código do usuário se repete entre
       empresas. Empresa que não é a do servidor sem `empresaId` no token leria (e gravaria sem dono) o consumo de todas:
       recusa antes de qualquer gasto. A empresa do servidor segue como sempre (token antigo sem `empresaId` passa). */
    if (!cotaPorEmpresaValida(tenantSchema, req.user?.empresaId)) {
      startSse(res);
      sseSend(res, "delta", {
        text:
          "Não consegui identificar a empresa da sua sessão para medir o uso da IRIS, e sem isso eu não respondo. " +
          "Faça login de novo; se persistir, avise o suporte.",
      });
      doneAntecipado("sem_empresa");
      res.end();
      return;
    }

    /* D-17 (04/12/2026): gestor sem vendedor vinculado conversa sobre a EMPRESA; operador sem vínculo segue recusado. */
    const papel = camposDePapelDoCtx(req);
    const semCarteira = vendedorId === null && papel.ehGestor;
    if (vendedorId === null && !semCarteira) {
      startSse(res);
      sseSend(res, "delta", {
        text: "Não achei uma carteira de vendedor vinculada ao seu usuário — sem isso eu não sei de quem falar. Confira o cadastro do vendedor no sistema.",
      });
      doneAntecipado("sem_escopo");
      res.end();
      return;
    }
    /* D-11: as tools que leem escopo pelo request (risco/churn) também são PESSOAIS — o interruptor
       "todos atendem todos" não pode virar a empresa inteira em "meus clientes". O papel não muda. */
    /* `ehGestor` sai do request ORIGINAL (o JWT), antes de `comoPessoal`: o gestor recebe `requestDaEmpresa` como na
       ponte `/iris/environment` (war game níveis-de-usuário F1-1) — sem isso `clientes_em_risco` e
       `prontidao_dos_cadastros` davam ao gestor só a própria carteira. As demais tools seguem com `ctx.request` pessoal. */
    /* F6b: com o caminho novo ativo, este id vem da reserva — o MESMO que vai para o coletor de prévias e para o
       `ctx`. Desligado, continua sendo o `randomUUID()` solto de hoje. */
    let turnoId: string = randomUUID();
    /* D-33 (a): o interruptor «carteira por vendedor» da empresa, lido uma vez por turno (ausente se a leitura falhar). */
    const carteiraPorVendedor = await carteiraPorVendedorDoTurno(req);
    /* Parser ÚNICO das capacidades (F2.5): lido uma vez, o mesmo conjunto serve ao cartão, ao sinal de vida e aos blocos. */
    const capacidades = lerCapacidades(
      (req.body as { capacidades?: unknown })?.capacidades,
    );
    /* F4.1: o conferidor de frases só liga com `IRIS_GUARDA_TEXTO=true` E `blocos_v1`. Desligado, nada abaixo muda. */
    const guardaDoTexto = guardaDoTextoAtiva(capacidades);
    /* IRIS-LEITURA-001: fora o interruptor exato `"true"`, a leitura de apoio não entra e o texto segue byte a byte. */
    const leituraDeApoio = leituraDeApoioAtiva(capacidades);

    /* ── 5.1 CONVERSAS GUARDADAS (F6b) — atrás de `IRIS_CONVERSAS`, DESLIGADO. ──────────────────────────────
       As três condições (`interruptor.ts`): `IRIS_CONVERSAS === "true"`, capacidade `conversas_v1` declarada e
       `req.user.schema === schemaAtual()`. Fora disso este bloco inteiro é uma expressão booleana e nada mais.
       A reserva vem DEPOIS das recusas acima (plano, corpus, chave, mensagem, empresa, vendedor — que continuam sem
       reservar) e ANTES do orçamento, do roteador e do `startSse`: erro de reserva é JSON com status, e reprodução
       não custa um token. ───────────────────────────────────────────────────────────────────────────────── */
    const conversasAtivas = caminhoDeConversasAtivo({
      capacidades,
      tenantSchema,
      schemaDoTenant: schemaAtual(),
      papel: req.user?.role,
    });
    if (conversasAtivas) {
      const quem = montarQuem({
        usuarioId: Number(userId),
        vendedorId,
        ctx: { ehGestor: papel.ehGestor, semCarteira, carteiraPorVendedor },
      });
      const abertura = await abrirTurno({
        pool,
        quem,
        conversaId: (req.body as { conversaId?: unknown })?.conversaId,
        clientRequestId: (req.body as { clientRequestId?: unknown })
          ?.clientRequestId,
        pergunta: message,
      });
      if (abertura.tipo === "recusado") {
        /* 404/409/400/503 — a tabela da missão. O modelo não é chamado e nada foi reservado. */
        res.status(abertura.status).json(abertura.corpo);
        return;
      }
      if (abertura.tipo === "reproducao") {
        /* §3.3.1: MESMO transporte (SSE), sem modelo, sem orçamento, sem telemetria, sem prévia. */
        startSse(res);
        for (const e of eventosDaReproducao(abertura, capacidades)) {
          sseSend(res, e.evento, e.dados);
        }
        res.end();
        return;
      }
      turnoId = abertura.turnoId;
      reserva = { turnoId, conversaId: abertura.conversaId, quem };
    }

    /* F6b: com `conversas_v1` o histórico vem do BANCO (D-10) e o `history` do corpo é DESCARTADO — é o que impede
       uma conversa forjada no cliente de virar contexto do modelo. O teto é `MAX_HISTORY`, contado em MENSAGENS
       (cada turno são duas). Desligado, `historicoDoModelo` é exatamente o `history` sanitizado de hoje. */
    let historicoDoModelo: AnthropicMessage[] = history;
    if (reserva) {
      const h = await historicoParaModelo(
        pool,
        reserva.quem,
        reserva.conversaId,
        Math.floor(MAX_HISTORY / 2),
      );
      historicoDoModelo = h.ok
        ? mensagensDoHistorico(h.dados, MAX_HISTORY)
        : [];
      if (!h.ok) {
        console.log(
          `📚 [iris/conversas] histórico indisponível (${h.codigo}): turno segue sem contexto anterior`,
        );
      }
    }

    const coletor = criarColetor({
      capacidades: (req.body as { capacidades?: unknown })?.capacidades,
      banco: () => db(req),
      pessoa: {
        usuarioId: Number(userId),
        role: req.user?.role,
        schema: tenantSchema,
      },
      turnoId,
      emitir: (evento, dados) => {
        if (!desconectado) sseSend(res, evento, dados);
      },
    });
    /* F6b: com o caminho novo, o coletor é embrulhado só para lembrar quais prévias este turno criou (§3.6) — o
       objeto que vai ao `ctx` continua sendo o coletor, o embrulho é transparente. Desligado, `previas` é o de hoje. */
    registro = conversasAtivas && coletor ? comRegistro(coletor) : undefined;
    previas = registro ? registro.coletor : coletor;
    const ctx: ToolContext = {
      tenantSchema,
      vendedorId: vendedorId ?? SEM_CARTEIRA,
      request: comoPessoal(req),
      ...papel,
      veMeta: await podeVerMeta(req),
      ...(carteiraPorVendedor !== undefined ? { carteiraPorVendedor } : {}),
      ...(semCarteira ? { semCarteira } : {}),
      turnoId,
      ...(previas ? { previas } : {}),
      ...(guardaDoTexto ? { destaquesDaSerie: true } : {}),
    };

    // ── 5.5 TRAVA DE ORÇAMENTO DE IA (Hamilton, 2026-07-31 — camadas 2-4,
    // `shared/iris-orcamento.ts`) — medida ANTES de gastar 1 token com o
    // modelo. PRINCÍPIO Nº1: nunca cortar o REP NO MEIO do trabalho — por
    // isso isto roda só aqui, no INÍCIO do turno, nunca dentro do loop de
    // streaming. `bloqueado` é o único nível que interrompe; os demais só
    // degradam o turno adiante (passo 8.5 escolhe o modelo, `runIrisTurnLoop`
    // recebe a flag de tools). Mensagem sempre HONESTA em PT-BR — nunca um
    // erro técnico, nunca silêncio. ──────────────────────────────────────────
    const orcamento = await avaliarOrcamento(req.user?.empresaId, userId);
    if (orcamento.nivel === "bloqueado") {
      /* F6b: a reserva já aconteceu, então este turno também conclui — como `limitacao`, com o motivo como texto.
         Grava ANTES do `done`, como todo caminho de saída depois da reserva. */
      if (reserva) {
        await concluirDoChat({
          pool,
          ...reserva,
          desfecho: "limitacao",
          texto: orcamento.motivo,
        });
      }
      startSse(res);
      if (reserva) {
        sseSend(res, "turno", {
          turnoId: reserva.turnoId,
          conversaId: reserva.conversaId,
        });
      }
      sseSend(res, "delta", { text: orcamento.motivo });
      doneAntecipado("orcamento");
      res.end();
      return;
    }
    if (orcamento.nivel !== "ok") {
      console.log(
        `💰 [iris/chat] orçamento ${orcamento.nivel} · ven ${vendedorId} · ` +
          `tenant ${orcamento.percentualTeto.toFixed(0)}% do teto`,
      );
    }

    /* PORTA SOMBRA (war game Jev, Fase 0 — D-09: o gancho mora no HANDLER,
       nunca em `runIrisTurnLoop`). Pergunta e tenant já são conhecidos aqui.
       Fire-and-forget: sem `await`, travado por teste estático. */
    iniciarSombra({
      superficie: "chat",
      pergunta: message,
      tenant: tenantSchema,
      empresaId: req.user?.empresaId,
      userId,
      temHistorico: historicoDoModelo.length > 0,
    });

    // ── 6. System prompt (3 blocos, cacheáveis). ───────────────────────────
    const contexto = await getIrisContextForQuestion(message);
    /* O primeiro nome basta e é o que soa natural: "Hamilton", não
       "Hamilton Silva Master". `name` vem do token, então é o nome de quem
       está logado AGORA — nunca de outro REP. */
    const primeiroNome = (req.user?.name ?? "").trim().split(/\s+/)[0];
    const system = buildSystemBlocks(
      contexto.text,
      primeiroNome,
      semCarteira,
      caminhoDeBlocosAtivo(capacidades),
    );
    if (
      caminhoDeBlocosAtivo(capacidades) &&
      ehPedidoSobreAConversa(message, historicoDoModelo.length + 1)
    )
      system.push({ type: "text", text: AVISO_DE_FORMATO });
    /* «últimos N meses»: as datas saem do servidor, contadas do último dia com venda (não de hoje). */
    const meses = mesesDoTurno([
      ...historicoDoModelo,
      { role: "user", content: message },
    ]);
    const vendasAte = meses ? await dadosAteDoTurno(req) : null;
    if (meses && vendasAte)
      system.push({ type: "text", text: avisoDePeriodo(meses, vendasAte) });
    const contextoTrace: IrisContextTrace = {
      selector: "lexico-v1",
      selectedKeys: contexto.selectedKeys,
      totalKeys: contexto.totalKeys,
      chars: contexto.text.length,
    };
    console.log(
      `🧠 [iris/chat] contexto adaptativo: ${contexto.selectedKeys.length}/${contexto.totalKeys} docs · ` +
        `${contexto.text.length} chars · provedor ${provider}`,
    );

    // ── 7. Histórico + pergunta atual. ─────────────────────────────────────
    /* F6b: `historicoDoModelo` é o `history` do corpo quando o caminho novo está desligado, e o histórico do BANCO
       quando está ligado (o do corpo é descartado — D-10). */
    const messages: AnthropicMessage[] = [
      ...historicoDoModelo,
      { role: "user", content: message },
    ];

    // ── 8. SSE — a partir daqui, tudo que sair é evento, nunca mais JSON cru. ──
    startSse(res);
    /* F6b: o `turno` é o PRIMEIRO evento do stream, antes do `ping` (§3.3) — a casca precisa saber o id do turno e da
       conversa antes de qualquer outra coisa, inclusive para reencontrar o turno depois. Desligado, não sai nada. */
    if (reserva) {
      sseSend(res, "turno", {
        turnoId: reserva.turnoId,
        conversaId: reserva.conversaId,
      });
    }
    comAtividade = sinalLigado && capacidades.has("sinal_de_vida_v1");
    /* F2.5: `IRIS_BLOCOS_V1` ligado (lido a cada turno) E `blocos_v1` declarada. Fora disso nada novo roda. */
    const blocosV1 = caminhoDeBlocosAtivo(capacidades)
      ? criarCapturaDeBlocos()
      : undefined;
    if (comAtividade) {
      /* Primeiro `ping` já na abertura: proxy que segura o cabeçalho até o primeiro byte (o do vite no ensaio de
         07/12/2026 segurou por 15 s) deixaria a casca em "Verificando a sessão…" até o ping seguinte. */
      sseSend(res, "ping", {});
      timerPing = setInterval(() => {
        if (desconectado || concluido || res.writableEnded) return pararPing();
        try {
          sseSend(res, "ping", {});
        } catch {
          pararPing();
        }
      }, INTERVALO_PING_MS);
      timerPing.unref?.();
    }

    // ── F3 — sinal de cancelamento por desconexão do cliente ───────────────
    // SEMÂNTICA DO `http.IncomingMessage`/`ServerResponse` (verificado por
    // experimento com Node 22): `req.on("close")` dispara quando o corpo do
    // request termina de chegar — ou seja, num POST CONCLUÍDO normalmente.
    // Usá-lo como "desconexão" classificava uma resposta completa como aborto.
    // Os sinais corretos são:
    //   • `req.on("aborted")`  — o cliente abortou o request ANTES de concluir;
    //   • `res.on("close")`    — só conta como desconexão se a resposta NÃO foi
    //     finalizada por nós (`!res.writableEnded`): num `res.end()` normal o
    //     `writableEnded` vira `true` e este `close` é o fechamento legítimo.
    // Um "requisição concluída normalmente" NUNCA marca desconexão.
    const sinalDoChat = { aborted: () => desconectado };
    reqOn?.("aborted", marcacarDesc);
    resOn?.("close", noDescNoClose);

    // ── 8.5 ROTEAMENTO DE MODELO (Opção A / D-02) — classifica barato com Haiku e
    // escolhe quem responde: SIMPLES→Haiku, COMPLEXA→Sonnet, dúvida/erro→Sonnet.
    // Telemetria no log (alimenta a "Maestro" futura). Não toca escopo nem prefixo.
    // CAMADA 3 do orçamento (nível "haiku_only", tenant em 80%+ do teto do mês)
    // FORÇA o Haiku e PULA o roteador — não faz sentido gastar uma chamada de
    // classificação se o modelo já está decidido pela trava. ──────────────────
    let model: string;
    let classe: string;
    if (provider === "openai") {
      const base = process.env.IRIS_OPENAI_MODEL || "gpt-4o-mini";
      /* 🔴 O ramo OpenAI não tinha roteamento NENHUM (2026-08-29): pergunta
         simples e pergunta difícil recebiam o mesmo `gpt-4o-mini`, o modelo
         mais fraco da casa. Foi ele que respondeu *"Como está a IMA em relação
         à meta?"* com a CARTEIRA de clientes — 582 ativos, 298 que nunca
         compraram. Números reais, do banco, e de outra pergunta.

         Perdi uma hora blindando o `escolheModelo`, que decide entre Haiku e
         Sonnet — modelos da Anthropic, que ESTE caminho não usa. O detector
         estava certo, os testes passavam, e ele não tocava a linha por onde a
         pergunta do Hamilton passava. Ler o log ("provedor openai") teria
         mostrado isso em dois minutos.

         Meta é onde o REP compara a resposta com o número do painel na mesma
         tela: errar ali não vira dúvida, vira desconfiança no sistema inteiro.
         Por isso ela sobe de modelo, com o mesmo detector determinístico que já
         existe — a decisão não fica a cargo de um classificador. */
      const metaPrecisaDoModeloBom =
        ehPerguntaDeMeta(message) && orcamento.nivel !== "haiku_only";
      model = metaPrecisaDoModeloBom
        ? process.env.IRIS_OPENAI_MODEL_FORTE || "gpt-4o"
        : base;
      classe = metaPrecisaDoModeloBom
        ? "openai_meta(forte)"
        : orcamento.nivel === "haiku_only"
          ? "openai_only(orcamento)"
          : "openai_default";
      console.log(
        `🧭 [iris/chat] roteamento: ${classe} → ${model} · ven ${vendedorId} · "${message.slice(0, 60)}"`,
      );
    } else if (orcamento.nivel === "haiku_only") {
      model = MODEL_HAIKU;
      classe = "haiku_only(orcamento)";
      console.log(
        `💰 [iris/chat] orçamento forçou Haiku (pulou o roteador) · ven ${vendedorId}`,
      );
    } else {
      const roteado = await escolheModelo(apiKey, message);
      model = roteado.model;
      classe = roteado.classe;
      console.log(
        `🧭 [iris/chat] roteamento: ${classe} → ${model} · ven ${vendedorId} · "${message.slice(0, 60)}"`,
      );
      // TODO(orçamento — fração não medida): `escolheModelo` faz 1 chamada Haiku
      // pra classificar (max_tokens 8) e HOJE não devolve `usage` — mudar a
      // assinatura dela fica fora do escopo desta missão (spec explícita: "NÃO
      // mude a assinatura"). Essa fração de custo (pequena, max_tokens 8) fica
      // SEM registrar em `iris_uso` por ora; quando `escolheModelo` passar a
      // expor `usage`, gravar aqui uma linha com `origem:'roteador'`.
    }

    // CAMADA 3 do orçamento (nível "tools_only", tenant em 90%+ do teto do mês)
    // remove a tool mais cara (`consultar_dados_livre`) do turno — ver comentário
    // completo em `runIrisTurnLoop`. ──────────────────────────────────────────
    /* GUARDA DA CURVA (11/11/2026): quando a tool `consultar_vendas_cruzado` responde em `serie_mensal`, o
       texto que o modelo escreve DEPOIS fica retido e só sai conferido contra o payload (mesma função da
       tela do ambiente — `guardaDaSerie.ts`). Sem `serie_mensal` no turno nada é retido. */
    /* Texto que SAIU para o REP neste turno (depois da guarda da curva): base da guarda da promessa sem prévia. */
    let textoDoTurno = "";
    /* F6b — o que o turno guardado leva (§3.6). Desligado, nada disto é lido. */
    const nomesDasFerramentas: string[] = [];
    let envelopeEmitido: Record<string, unknown> | null = null;
    const enviarDelta = (text: string) => {
      textoDoTurno += text;
      sseSend(res, "delta", { text });
    };
    /* Item 21: com os blocos, a tabela em markdown no texto fica retida até o envelope dizer se desenhou a `relacao`. */
    /* Último filtro antes do socket: gráfico desenhado com caracteres não sai (inclusive o que a guarda reteve). */
    const filtroDeDesenho = criarFiltroDeDesenho(enviarDelta);
    const enviarSemDesenho = (text: string) => filtroDeDesenho.onTexto(text);
    const guardaDaTabela = blocosV1
      ? criarGuardaDaTabela(enviarSemDesenho)
      : undefined;
    const enviarAoPasso = guardaDaTabela
      ? (text: string) => guardaDaTabela.onTexto(text)
      : enviarSemDesenho;
    /* Valor em reais sem consulta não sai (`guardaDoDinheiro`). Fica DEPOIS da guarda da curva, que troca texto. */
    const guardaDoDinheiro = criarGuardaDoDinheiro(enviarAoPasso, [
      ...historicoDoModelo.map((m) => m.content),
      message,
    ]);
    const enviarConferido = (text: string) => guardaDoDinheiro.onTexto(text);
    /* F4.1: com o conferidor ativo ele fica NO LUGAR da guarda da curva (mesma posição na cadeia, mesma forma). */
    const guardaDaSerie: GuardaDoChat = guardaDoTexto
      ? criarGuardaDoTexto(enviarConferido, {
          pergunta: message,
          leituraDeApoio,
        })
      : criarGuardaDoChat(enviarConferido);
    const { stopReason, usage, trace } = await runIrisTurnLoop(
      apiKey,
      system,
      messages,
      ctx,
      {
        onTextDelta: (text) => guardaDaSerie.onTextDelta(text),
        onToolCall: (tool) => {
          /* o que o modelo escreveu antes da consulta sai antes do cartão dela */
          guardaDoDinheiro.finalizar();
          guardaDaSerie.onToolCall?.(tool);
          blocosV1?.registrarChamada(tool.id, tool.name, tool.input);
          sseSend(res, "tool_call", tool);
          if (comAtividade)
            sseSend(res, "atividade", {
              id: tool.id,
              rotulo: rotuloDaFerramenta(tool.name),
              estado: "em_curso",
            });
        },
        onToolResult: (tool) => {
          if (tool.ok) guardaDoDinheiro.permitir(tool.dados);
          guardaDaSerie.onToolResult(tool);
          blocosV1?.registrarResultado(tool);
          sseSend(res, "tool_result", frameToolResult(tool));
          ferramentasDoTurno.push({
            ok: tool.ok,
            vazio: payloadVazio(tool.dados),
          });
          /* F6b: só o NOME vai para o turno guardado — nunca `tool.dados` (§5: o servidor não guarda resultado). */
          if (reserva) nomesDasFerramentas.push(tool.name);
          if (comAtividade)
            sseSend(res, "atividade", {
              id: tool.id,
              rotulo: rotuloDaFerramenta(tool.name),
              estado: tool.ok ? "feito" : "falhou",
            });
        },
        onTrace: (loopTrace) =>
          console.log("📏 [iris/chat trace]", JSON.stringify(loopTrace)),
      },
      model,
      {
        semConsultaLivre: orcamento.nivel === "tools_only",
        sinal: sinalDoChat,
      },
    );

    /* O botão só habilita se o turno terminou com o cliente presente. */
    await previas?.encerrar(
      desconectado || stopReason === "cancelled" ? "descartada" : "confirmavel",
    );

    // F3 — o turno assentou; marca a conclusão EXPLÍCITA e remove os listeners
    // de desconexão. A partir daqui, qualquer `close`/`aborted` tardio não pode
    // reclassificar a resposta (a trava `concluido` no `marcacarDesc` garante
    // isso mesmo se o listener já tivesse sido removido fora de ordem).
    concluido = true;
    limparListeners();

    /* Com o cliente fora, a guarda confere o texto retido do mesmo jeito, mas não escreve no socket. */
    const guardaFinal = guardaDaSerie.finalizar({
      enviar: !desconectado,
    });
    const guardaTrocou = guardaFinal.trocou;
    const { retiradas } = guardaDoDinheiro.finalizar({
      enviar: !desconectado,
    });
    if (guardaTrocou) {
      console.log(
        guardaFinal.reprovas
          ? "🛡️ [iris/chat guarda-serie] texto com número fora do payload: trocado pela leitura do payload"
          : "🛡️ [iris/chat guarda-texto] texto de cartão trocado pela leitura de apoio",
      );
    }
    /* D-03: só contagens, nunca texto nem valor. */
    if (guardaFinal.contagens) {
      const c = guardaFinal.contagens;
      console.log(
        `🛡️ [iris/chat guarda-texto] afirmacoes=${c.afirmacoes} reprovadas N=${c.reprovadas.N} X=${c.reprovadas.X} T=${c.reprovadas.T} A=${c.reprovadas.A} trocou=${guardaTrocou}`,
      );
    }
    /* F4.1b — AUDITORIA do lote: o texto ORIGINAL do turno trocado (o REP nunca o vê). Só com
       `IRIS_GUARDA_TEXTO_AUDITORIA=true`; sem a flag o log segue só com contagens (D-03). Uma linha, ≤ 4000 caracteres. */
    if (
      guardaTrocou &&
      auditoriaDoTextoLigada() &&
      guardaFinal.original !== undefined
    ) {
      console.log(
        linhaDeAuditoria(guardaFinal.original, guardaFinal.reprovas ?? []),
      );
    }
    /* O texto prometeu cartão/botão, mas o turno não criou prévia: o servidor desmente (só com o cartão ativo). */
    if (
      !desconectado &&
      previas &&
      stopReason !== "cancelled" &&
      promessaSemPrevia(textoDoTurno, previas.total())
    ) {
      console.log(
        "🛡️ [iris/chat guarda-previa] texto promete cartão/botão sem prévia criada: aviso acrescentado",
      );
      sseSend(res, "delta", { text: AVISO_PROMESSA_SEM_PREVIA });
      /* Sai direto no socket (fora de `enviarDelta`): entra no texto guardado aqui, na ordem em que o REP viu. */
      textoDoTurno += AVISO_PROMESSA_SEM_PREVIA;
    }
    /* F3 — nunca relata "done" como entregue depois que a conexão caiu.
       `desconectado` é `false` aqui em dois casos: (a) o turno terminou
       normalmente, ou (b) o cliente caiu DEPOIS do laço assentar mas ANTES do
       `off` — neste caso não mandamos `done` e encerramos o stream em
       silêncio: a resposta parcial já saiu, e rotular "concluída" num socket
       morto seria mentir. */
    /* F2.5 — o evento `blocos`: depois do último `delta` e do último `tool_result` (acima), antes do `done`; um por
       turno; nunca em turno cancelado ou com o cliente fora. Qualquer falha aqui custa o bloco, nunca o texto. */
    const emitiriaBlocos =
      !!blocosV1 &&
      !desconectado &&
      !res.destroyed &&
      stopReason !== "cancelled";
    if (emitiriaBlocos) {
      try {
        const capturas = blocosV1.capturas();
        const resultado = montarEnvelopeDoTurno({
          capturas,
          ctx: { tenantSchema, vendedorId: ctx.vendedorId },
          dadosAte: precisaDeDadosAte(capturas)
            ? await dadosAteDoTurno(req)
            : null,
          segredo: env.JWT_SECRET,
          pedido: lerPedidoDeFormato(message),
        });
        console.log(
          `🧱 [iris/blocos] ${resultado.ok ? "emitido" : `sem evento (${resultado.motivo}${"codigo" in resultado && resultado.codigo ? `:${resultado.codigo}` : ""})`} ` +
            `capturas=${resultado.resumo.capturas} blocos=${resultado.resumo.blocos} fontes=${resultado.resumo.fontes}` +
            (resultado.resumo.recusas.length
              ? ` recusas=${resultado.resumo.recusas.join(",")}`
              : ""),
        );
        if (resultado.ok && !desconectado && !res.destroyed) {
          /* Item 21: o texto retido é decidido ANTES do evento `blocos`. */
          const { descartadas, itensDeLista } = guardaDaTabela?.finalizar({
            tabelaDesenhada: resultado.envelope.blocos.some(
              (b) => b.tipo === "relacao",
            ),
            celulas: celulasDasRelacoes(resultado.envelope.blocos),
            numeros: numerosDesenhados(resultado.envelope.blocos),
          }) ?? { descartadas: 0, itensDeLista: 0 };
          if (itensDeLista > 0)
            console.log(
              `🧱 [iris/blocos] lista do texto retida: ${itensDeLista} itens`,
            );
          if (descartadas > 0)
            console.log(
              `🧱 [iris/blocos] tabela do texto retida: ${descartadas} linhas`,
            );
          sseSend(res, "blocos", resultado.envelope);
          /* F6b: só o envelope que FOI emitido vai para o turno guardado — recusa, falha e cancelado guardam `null`. */
          if (reserva) {
            envelopeEmitido = resultado.envelope as unknown as Record<
              string,
              unknown
            >;
          }
        }
      } catch (e) {
        console.log(
          `🧱 [iris/blocos] falhou sem derrubar o turno: ${e instanceof Error ? e.name : "erro"}`,
        );
      }
    }
    /* Sem envelope emitido (recusa, falha, cancelado, cliente fora): o retido sai como texto, ou não sai se o turno acabou. */
    guardaDaTabela?.finalizar({
      tabelaDesenhada: false,
      enviar: !desconectado && !res.destroyed && stopReason !== "cancelled",
    });
    const desenho = filtroDeDesenho.finalizar({
      enviar: !desconectado && !res.destroyed && stopReason !== "cancelled",
    });
    if (desenho.descartados > 0)
      console.log(
        `🧱 [iris/blocos] desenho em texto retirado: ${desenho.descartados}`,
      );
    /* Avisa o REP que saiu valor do texto. Texto do servidor: direto ao socket, como o aviso de prévia. */
    if (retiradas > 0) {
      console.log(
        `🛡️ [iris/chat guarda-dinheiro] trechos retirados: ${retiradas}`,
      );
      if (!desconectado && !res.destroyed && stopReason !== "cancelled")
        enviarDelta(AVISO_VALOR_RETIRADO);
    }
    const desfecho = calcularDesfecho({
      cancelado: stopReason === "cancelled",
      desconectado,
      erro: false,
      ferramentas: ferramentasDoTurno,
      houveTexto: textoDoTurno.trim().length > 0,
    });
    /* F6b — a CONCLUSÃO, antes do `done`: o turno guardado é a fonte da reprodução (§3.3.1) e do histórico do modelo
       (D-10). O texto é o que de fato saiu (depois das guardas, com o aviso de prévia quando houve); os blocos, só o
       envelope emitido; as ferramentas, só nomes. `interrompido` e `falhou` gravam sem texto e sem blocos. Falha aqui
       vira log e não derruba a resposta. */
    if (reserva) {
      await concluirDoChat({
        pool,
        ...reserva,
        desfecho,
        texto: textoDoTurno,
        blocos: envelopeEmitido,
        ferramentas: nomesDasFerramentas,
        previas: registro?.registradas(),
      });
    }
    if (!desconectado) {
      sseSend(res, "done", {
        stopReason,
        usage,
        trace,
        contexto: contextoTrace,
        ...(sinalLigado ? { desfecho } : {}),
      });
    }
    logarDesfecho(desfecho, guardaTrocou);
    res.end();

    // ── 9. TELEMETRIA DE CUSTO (CAMADA 0, `shared/iris-uso.ts`) — depois do
    // `res.end()`, SEM atrasar a resposta. FIRE-AND-FORGET de propósito (sem
    // `await`): `registrarUso` nunca lança (catch interno), então mesmo sem
    // aguardar aqui o processo não corre risco — é só telemetria. ────────────
    const u = (usage ?? {}) as {
      input_tokens?: number;
      output_tokens?: number;
      cache_read_input_tokens?: number;
      cache_creation_input_tokens?: number;
    };
    registrarUso({
      empresaId: req.user?.empresaId,
      tenantSchema,
      userId,
      vendedorId: semCarteira ? null : vendedorId,
      modelo: model,
      classe,
      inputTokens: u.input_tokens ?? 0,
      outputTokens: u.output_tokens ?? 0,
      cacheReadTokens: u.cache_read_input_tokens ?? 0,
      cacheWriteTokens: u.cache_creation_input_tokens ?? 0,
      custoUsd: calcularCustoUsd(model, u),
      stopReason,
      duracaoMs: Date.now() - inicio,
      origem: "chat",
      /* D-12: só com o caminho novo. Sem ele o SQL é o de hoje, byte a byte (e `42703` regrava sem a coluna). */
      ...(reserva ? { turnoId: reserva.turnoId } : {}),
    });
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : "erro inesperado";
    // F3 — limpa listeners mesmo no caminho de erro (sem vazamento por request),
    // e trava a conclusão para um `close` tardio não reclassificar nada.
    concluido = true;
    limparListeners();
    console.error("❌ [iris/chat]", msg);
    logarDesfecho(desconectado ? "interrompido" : "falhou", false);
    await previas?.encerrar("descartada");
    /* F6b — o caminho de erro também conclui o turno (senão ele ficaria `em_andamento` e travaria a conversa até a
       recuperação por idade). `falhou` grava SEM texto e sem blocos. */
    if (reserva) {
      await concluirDoChat({
        pool,
        ...reserva,
        /* Quem saiu antes do erro fica `interrompido`, como no log e no cancelamento. */
        desfecho: desconectado ? "interrompido" : "falhou",
        previas: registro?.registradas(),
      });
    }
    if (!res.headersSent) {
      res
        .status(500)
        .json({ code: "IRIS_ERRO", message: "Erro ao conversar com a IRIS." });
    } else if (!desconectado) {
      /* F3 — não relata "error" como entregue num socket já morto. */
      try {
        sseSend(res, "error", { code: "IRIS_ERRO", message: msg });
      } catch {
        /* conexão já pode ter caído — nada a fazer */
      }
      res.end();
    } else {
      res.end();
    }
  }
}

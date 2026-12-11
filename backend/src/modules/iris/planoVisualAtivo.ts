/**
 * PLANO VISUAL ATIVO — o Jev escolhe COMO cada bloco da resposta é desenhado.
 *
 * Contrato do SDK (`@softham/iris-ui@0.1.0-alpha.39`, `PLANO-VISUAL.md`): depois de montar TODOS os
 * objetos do Environment e ANTES de responder, o backend monta um candidato por objeto, faz UMA
 * chamada ao Jev e põe o resultado em `environment.visualPlan` (modo `ativo`). O renderizador então
 * aplica, por gráfico: pedido explícito do REP → Jev com confiança ≥ 0,70 → `chartKind` da tool.
 * Falha, timeout ou plano inválido: o Environment sai igual ao original.
 *
 * ── O QUE ESTE ARQUIVO GARANTE ───────────────────────────────────────────────
 * · NUNCA lança e NUNCA atrasa além do timeout do cliente (1,5 s): qualquer problema devolve o
 *   `ambiente` original. O REP não percebe falha do planejador.
 * · A pergunta vai MASCARADA e o corpo final passa pela varredura de documento; o que sobe ao Jev
 *   são finalidades GENÉRICAS por tipo de bloco, forma estrutural (eixo, contagens) e o pedido de
 *   tipo — nunca nome, valor, série ou título real.
 * · `pedidoExplicito` é POR OBJETO e vem do texto do REP (`tipoDeGraficoPedido`), só para blocos de
 *   eixo temporal: "linha mensal" não vira linha numa participação por indústria. Uma decisão do Jev
 *   nunca é disfarçada de ordem do usuário.
 * · Só atua para tenant da allowlist, em respostas que TÊM gráfico, e com o interruptor
 *   `IRIS_PLANO_VISUAL` (`off` | `sombra` | `ativo`; padrão `ativo`). `sombra` consulta e registra mas
 *   NÃO altera a resposta; `off` não faz nada. Rollback = `IRIS_PLANO_VISUAL=off` e reiniciar.
 * · Cliente do Jev PRÓPRIO (tetos próprios) e a mesma rota direta, versão fixada e chave da sombra.
 *
 * O módulo do planejador do SDK é carregado de `vendor/visual-planner.mjs` — cópia byte a byte,
 * com o hash travado por teste (ver `vendor/visual-planner.d.mts`).
 */
import { criarClienteJev, type PedidoAoJev, type ResultadoDoJev } from "./porta/clienteJev";
import { mascararDocumentos } from "./porta/mascara";
import { PORTA_CONFIG } from "./porta/porta.config";
import { varrerDocumento } from "./porta/varreDocumento";
import { labelsSaoTemporais } from "./formaGrafico";
import { tipoDeGraficoPedido } from "./pedidoDeSerie";
import type { AplicacaoVisual, CandidatoVisual, PlanoVisual } from "./vendor/visual-planner.mjs" with { "resolution-mode": "import" };

export const VERSAO_DO_PACOTE_VISUAL = "0.1.0-alpha.39";

type Planner = typeof import("./vendor/visual-planner.mjs", { with: { "resolution-mode": "import" } });
let planner: Promise<Planner> | null = null;
/** Import dinâmico: o `.mjs` é ESM e o backend é CommonJS (node16 mantém o `import()` como está). */
function carregarPlanner(): Promise<Planner> {
  planner ??= import("./vendor/visual-planner.mjs");
  return planner;
}

export type ModoPlanoVisual = "off" | "sombra" | "ativo";
export function modoDoPlanoVisual(env: NodeJS.ProcessEnv = process.env): ModoPlanoVisual {
  const v = (env.IRIS_PLANO_VISUAL ?? "").trim().toLowerCase();
  return v === "off" || v === "sombra" ? v : "ativo";
}

export const contagemDoPlanoVisual = {
  consultas: 0,
  aplicadas: 0,
  sem_grafico: 0,
  fora_da_allowlist: 0,
  falhas: 0,
  bloqueadas_doc: 0,
};

/** Cliente PRÓPRIO do plano visual (tetos próprios; não disputa os da sombra). */
export const clienteDoPlanoVisual = criarClienteJev({ ligada: () => modoDoPlanoVisual() !== "off" });

/* ── finalidades GENÉRICAS: o que o bloco É, sem nome, valor ou título ──────── */
const FINALIDADE_POR_ID: Readonly<Record<string, string>> = {
  total: "Total de faturamento do período solicitado",
  achado: "Leitura resumida do que mais mudou no período",
  evolucao: "Faturamento por mês no período solicitado",
  industrias: "Participação de cada indústria no mesmo período",
  clientes: "Maiores clientes do mesmo período",
  "antecipacao-comparacao": "Comparação do período com o período anterior",
  "antecipacao-top-clientes": "Clientes de maior destaque no mesmo recorte",
  "antecipacao-industrias": "Indústrias de maior destaque no mesmo recorte",
  "vendas-total": "Total de vendas do período solicitado",
  "vendas-tabela": "Detalhamento das vendas do período",
  "vendas-grafico": "Vendas do período por grupo ou por mês",
  "vendas-ticket": "Ticket médio do período",
  "comparativo-tabela": "Detalhamento do comparativo entre períodos",
  "comparativo-grafico": "Comparativo de vendas entre períodos",
  "comparativo-anual": "Comparativo de vendas entre anos",
  "meta-velocimetro": "Indicador de meta com alvo e escala conhecidos",
};
const FINALIDADE_POR_TIPO: Readonly<Record<string, string>> = {
  metrica: "Indicador numérico do mesmo tema",
  grafico: "Gráfico do mesmo tema",
  lista: "Lista de apoio do mesmo tema",
  relacao: "Relação de apoio do mesmo tema",
  narrativa: "Leitura resumida da resposta",
  alerta: "Alerta ou ressalva sobre o dado",
  comparacao: "Comparação do mesmo tema",
  gap: "Lacuna de dados do mesmo tema",
};
export function finalidadeDoObjeto(o: { id: string; kind?: string }): string {
  return FINALIDADE_POR_ID[o.id] ?? FINALIDADE_POR_TIPO[o.kind ?? ""] ?? "Bloco complementar do mesmo tema";
}
/** Todas as finalidades fixas deste arquivo — a trava de deploy as confere (nome real / documento). */
export function textosDoPlanoVisual(): { onde: string; texto: string }[] {
  return [
    ...Object.entries(FINALIDADE_POR_ID).map(([id, texto]) => ({ onde: `planoVisual · finalidade ${id}`, texto })),
    ...Object.entries(FINALIDADE_POR_TIPO).map(([tipo, texto]) => ({ onde: `planoVisual · finalidade tipo ${tipo}`, texto })),
  ];
}

interface ObjetoDoAmbiente {
  id: string;
  kind?: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  payload?: any;
}

/** Um candidato por objeto, na ordem emitida. `null` se não há plano possível (sem objetos, IDs repetidos). */
export function montarCandidatos(objetos: readonly ObjetoDoAmbiente[], pergunta: string): CandidatoVisual[] | null {
  if (objetos.length === 0 || objetos.length > 30) return null;
  const ids = new Set(objetos.map((o) => o.id));
  if (ids.size !== objetos.length) return null;
  const pedido = tipoDeGraficoPedido(pergunta);
  return objetos.map((o): CandidatoVisual => {
    const c: CandidatoVisual = { objectId: o.id, finalidade: finalidadeDoObjeto(o) };
    const p = o.payload;
    if (p?.kind !== "grafico") return c;
    const x: unknown[] = Array.isArray(p.x) ? p.x : [];
    const series: unknown[] = Array.isArray(p.series) ? p.series : [];
    const indicador = p.chartKind === "gauge" || !!p.gauge;
    const matriz = p.chartKind === "heatmap";
    const eixo = indicador ? "indicador" : matriz ? "matriz" : labelsSaoTemporais(x) ? "tempo" : "categoria";
    c.forma = {
      eixo,
      pontos: Math.min(x.length, 100),
      series: Math.min(series.length, 20),
      rotulosLongos: x.some((l) => typeof l === "string" && l.length > 18),
      totalCompleto: false,
    };
    /* O pedido de tipo vale só para a série NO TEMPO (a que o REP descreveu): "linha mensal" não
       pode transformar a participação por indústria em linha. */
    if (pedido && eixo === "tempo") c.pedidoExplicito = pedido;
    return c;
  });
}

export interface RegistroPlanoVisual {
  readonly versao_pacote: string;
  readonly modo: "sombra" | "ativo";
  /** `ok` | classe do cliente (`timeout`, `5xx`…) | `pulado:<motivo>` | `bloqueado_doc` | `plano_invalido` | `bug_nosso`. */
  readonly status: string;
  readonly latencia_ms?: number;
  readonly tokens_entrada?: number | null;
  readonly tokens_saida?: number | null;
  readonly custo_usd?: number | null;
  readonly modelo_servido?: string | null;
  /** O JSON BRUTO do Jev (escolhas, confianças, probabilidades): só ids de tipo e números. */
  readonly respostas?: unknown;
  /** O que o resolver do SDK aplicaria/aplicou por objeto (original, sugerido, aplicado, origem, motivo, papel). */
  readonly aplicacao?: readonly AplicacaoVisual[];
}

export interface EntradaPlanoVisual {
  readonly ambiente: unknown;
  readonly pergunta: string;
  readonly tenant: string | undefined;
  readonly userId: number | undefined;
}
export interface SaidaPlanoVisual {
  readonly ambiente: unknown;
  readonly registro: RegistroPlanoVisual | null;
}

export interface DependenciasPlanoVisual {
  readonly cliente?: { chamar(p: PedidoAoJev): Promise<ResultadoDoJev> };
  readonly modo?: ModoPlanoVisual;
  readonly tenantsPermitidos?: readonly string[];
  readonly log?: (msg: string, extra?: unknown) => void;
}

export async function planejarVisual(entrada: EntradaPlanoVisual, deps: DependenciasPlanoVisual = {}): Promise<SaidaPlanoVisual> {
  const original: SaidaPlanoVisual = { ambiente: entrada.ambiente, registro: null };
  const modo = deps.modo ?? modoDoPlanoVisual();
  if (modo === "off") return original;
  const log = deps.log ?? ((m: string, e?: unknown) => console.error(`[iris/plano-visual] ${m}`, e ?? ""));
  try {
    const permitidos = deps.tenantsPermitidos ?? PORTA_CONFIG.tenantsPermitidos;
    if (!entrada.tenant || !permitidos.includes(entrada.tenant)) {
      contagemDoPlanoVisual.fora_da_allowlist++;
      return original;
    }
    const amb = entrada.ambiente as { objects?: ObjetoDoAmbiente[] } | null;
    const objetos = Array.isArray(amb?.objects) ? amb!.objects! : [];
    if (!objetos.some((o) => o?.payload?.kind === "grafico")) {
      contagemDoPlanoVisual.sem_grafico++;
      return original; // nada a decidir: sem gráfico a resposta não passa por aqui (e o painel da carteira segue intacto)
    }
    const candidatos = montarCandidatos(objetos, entrada.pergunta);
    if (!candidatos) return original;

    const lib = await carregarPlanner();
    const masc = mascararDocumentos(entrada.pergunta);
    const corpo = lib.prepararPerguntasVisuais(masc.texto, candidatos);
    const modoDoPlano: "sombra" | "ativo" = modo === "ativo" ? "ativo" : "sombra";
    if (!varrerDocumento(JSON.stringify(corpo)).limpo) {
      contagemDoPlanoVisual.bloqueadas_doc++;
      return { ambiente: entrada.ambiente, registro: { versao_pacote: VERSAO_DO_PACOTE_VISUAL, modo: modoDoPlano, status: "bloqueado_doc" } };
    }

    contagemDoPlanoVisual.consultas++;
    const cliente = deps.cliente ?? clienteDoPlanoVisual;
    const r = await cliente.chamar({
      state: corpo.state,
      questions: corpo.questions,
      tenant: entrada.tenant,
      usuario: `${entrada.tenant}:${entrada.userId ?? "?"}`,
    });
    if (!r.ok) {
      contagemDoPlanoVisual.falhas++;
      const status = "classe" in r ? r.classe : `pulado:${r.pulou}`;
      const lat = "latenciaMs" in r ? Math.round(r.latenciaMs) : undefined;
      return { ambiente: entrada.ambiente, registro: { versao_pacote: VERSAO_DO_PACOTE_VISUAL, modo: modoDoPlano, status, latencia_ms: lat } };
    }

    const plano: PlanoVisual = lib.planoVisualDasRespostas(candidatos, r.answers, "ativo");
    const comPlano = { ...(entrada.ambiente as object), visualPlan: plano };
    const valido = lib.validarPlanoVisual(plano);
    /* O resolver é o MESMO do renderizador: o que ele registra é o que a tela fará. Em modo `sombra`
       calcula-se igual (hipotético) e não se entrega o plano. */
    const aplicacao = valido ? lib.resolverPlanoVisual(comPlano as never).registros : [];
    const registro: RegistroPlanoVisual = {
      versao_pacote: VERSAO_DO_PACOTE_VISUAL,
      modo: modoDoPlano,
      status: valido ? "ok" : "plano_invalido",
      latencia_ms: Math.round(r.latenciaMs),
      tokens_entrada: r.uso?.entrada ?? null,
      tokens_saida: r.uso?.saida ?? null,
      custo_usd: r.custo_usd,
      modelo_servido: r.modelo_servido,
      respostas: r.answers,
      aplicacao,
    };
    if (modo === "ativo" && valido) {
      contagemDoPlanoVisual.aplicadas++;
      return { ambiente: comPlano, registro };
    }
    return { ambiente: entrada.ambiente, registro };
  } catch (e) {
    contagemDoPlanoVisual.falhas++;
    log("falha INESPERADA no plano visual — a resposta sai como estava", (e as Error)?.stack ?? String(e));
    return { ambiente: entrada.ambiente, registro: { versao_pacote: VERSAO_DO_PACOTE_VISUAL, modo: modo === "ativo" ? "ativo" : "sombra", status: "bug_nosso" } };
  }
}

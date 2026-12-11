/**
 * A conversa sobre o BANCO REAL: o texto livre vira a MESMA `ChartSpec` do "Peça em português" e a resposta entra na
 * conversa como FATO. Função assíncrona com as dependências injetadas (Jev, consulta, listas de nomes): não conhece
 * rede, banco nem React — por isso se testa sem nenhum dos três.
 *
 * Passos: (1) pergunta sobre assunto que o banco NÃO tem → recusa honesta, sem gastar chamada ao Jev; (2) nomes de
 * indústria e cliente reconhecidos AQUI e trocados por marcadores (`extrairEntidades`); (3) o Jev escolhe entre as
 * opções (`perguntarAoJev`); (4) `especDasRespostas` → `validar` → `executar` → `respostaDoGrafico`.
 *
 * Regra de ouro (Art. 17): a saída nunca traz número, causa ou frase que não tenha vindo da consulta ou do pipeline.
 * Toda recusa explica que é limite do que o BI lê hoje, não erro, e diz o que ele sabe responder.
 */
import { norm } from "../engine/format";
import type { Descoberta, Resposta } from "../engine/types";
import type { ChartResult } from "./run";
import type { OpcoesDeFiltro } from "./fonte";
import {
  especDasRespostas,
  extrairEntidades,
  type ContextoDoDado,
  type RespostasDoJev,
} from "./interpretar";
import { MENSAGEM_DE_FALHA } from "./mensagens";
import type { ResumoDaAba } from "../rotinas/tipos";
import {
  comAplicacao,
  DICA_DO_VAZIO,
  filtroAtivo,
  filtroTemPeriodo,
  MOTIVO_PERIODO_DA_PERGUNTA,
  rotuloDoPeriodoGlobal,
  vazioPorFiltro,
  type OpcoesDeExecucao,
} from "../filtros/pergunta";
import type { FiltroGlobal } from "../filtros/tipos";
import { respostaDoGrafico } from "./resposta";
import { validar, type ChartSpec } from "./spec";
import { paraWidgets } from "./toWidget";

export type ResultadoDaPergunta =
  { ok: true; answers: RespostasDoJev } | { ok: false; classe: string };

export interface DependenciasDaConversa {
  perguntar: (frase: string) => Promise<ResultadoDaPergunta>;
  executar: (spec: ChartSpec, opc?: OpcoesDeExecucao) => Promise<ChartResult>;
  opcoes: OpcoesDeFiltro;
  ctx: ContextoDoDado;
  /** Motor de descobertas (modo real): recebe a spec do pedido e os ids já mostrados. Falha dele NUNCA derruba a resposta. */
  descobrir?: (
    spec: ChartSpec,
    jaMostradas: string[],
    opc?: OpcoesDeExecucao,
  ) => Promise<{ descobertas: Descoberta[]; explorar?: Descoberta[] }>;
  /** Filtro global em vigor: a pergunta o HERDA (o servidor funde). NUNCA vai ao Jev: ele só recebe a frase. */
  filtro?: FiltroGlobal;
  /** Ids de descobertas já exibidas nesta conversa (a memória que evita repetir o mesmo achado). */
  jaMostradas?: string[];
  /** Resumo das abas fixas (opcional): só serve para trazer o atingimento da meta no texto. Falha dele é ignorada. */
  resumoDasAbas?: () => Promise<ResumoDaAba[]>;
}

export type MotivoDaRecusa =
  "sem_dado" | "fora_do_escopo" | "falha_do_jev" | "spec_invalida" | "falha_na_consulta";

export type SaidaDaConversa =
  | { tipo: "resposta"; resposta: Resposta }
  | { tipo: "recusa"; motivo: MotivoDaRecusa; resposta: Resposta };

/** O que o BI sabe responder hoje — a lista é a do catálogo (`catalog.ts`), não um desejo. */
export const O_QUE_O_BI_SABE =
  "Hoje o BI responde sobre vendas: faturamento, pedidos, ticket médio, clientes e produtos vendidos, por indústria, cliente, produto, vendedor, UF, cidade, mês, trimestre ou ano, com comparação com o ano anterior. Por exemplo: “faturamento por indústria neste mês”. Também dá para usar “Montar gráfico” ou as ações sugeridas.";

/** Assuntos que NÃO estão nos dados que o BI lê (só o fato de venda). Cada um com o nome que aparece na recusa. */
const SEM_DADO: Array<{ tema: string; re: RegExp }> = [
  {
    tema: "mercado e notícias externas",
    re: /\b(mercado|noticias?|concorrentes?|concorrencia|cenario economico|inflacao|dolar|abras)\b/,
  },
  { tema: "descontos", re: /\bdescontos?\b/ },
  { tema: "estoque", re: /\b(estoque|saldo de produtos?|ruptura)\b/ },
  {
    tema: "financeiro",
    re: /\b(financeiro|financeira|contas? a (pagar|receber)|inadimpl\w*|fluxo de caixa|lucro|margem)\b/,
  },
  {
    tema: "clientes em queda ou que pararam de comprar",
    re: /\b(em queda|clientes? (que )?(sumiram|sumiu|pararam|inativos?)|(sumiram|inativos?) )/,
  },
];

/** A resposta de recusa (sem número): o motivo escrito e o que o BI sabe responder. */
export function respostaDeRecusa(texto: string, limites: string[]): Resposta {
  return {
    camada: "FATO",
    confianca: "baixa",
    texto,
    widgets: [],
    uses: { sistema: true, externa: false, inferencia: false },
    ...(limites.length ? { limites } : {}),
    recusa: true,
  };
}

function recusar(motivo: MotivoDaRecusa, texto: string, limites: string[]): SaidaDaConversa {
  return { tipo: "recusa", motivo, resposta: respostaDeRecusa(texto, limites) };
}

const LIMITE_DE_DADOS = "Isso é um limite dos dados que o BI lê hoje, não um erro.";

/** Primeiro tema sem dado que a frase menciona (ou null). A frase é comparada sem acento. */
export function temaSemDado(frase: string): string | null {
  const alvo = norm(frase);
  return SEM_DADO.find((s) => s.re.test(alvo))?.tema ?? null;
}

/** Pergunta sobre meta: a resposta está na aba Metas (não é assunto sem dado). */
export function ehPerguntaDeMeta(frase: string): boolean {
  return /\bmetas?\b/.test(norm(frase));
}

/** A resposta que aponta para a aba Metas; o atingimento entra no texto só se o resumo das abas o trouxe. */
async function respostaDeMeta(resumo?: () => Promise<ResumoDaAba[]>): Promise<Resposta> {
  let atingimento = "";
  if (resumo) {
    try {
      const m = (await resumo()).find((a) => a.id === "metas");
      if (m?.ativa && m.metrica && m.metrica.valor !== "—")
        atingimento = ` ${m.metrica.rotulo}: ${m.metrica.valor}.`;
    } catch {
      atingimento = "";
    }
  }
  return {
    camada: "FATO",
    confianca: "alta",
    texto: `A meta de vendas está na aba Metas.${atingimento}`,
    widgets: [],
    uses: { sistema: true, externa: false, inferencia: false },
    abrirAba: "metas",
  };
}

export async function responderEmPortugues(
  texto: string,
  deps: DependenciasDaConversa,
): Promise<SaidaDaConversa> {
  const frase = texto.trim();

  if (ehPerguntaDeMeta(frase))
    return { tipo: "resposta", resposta: await respostaDeMeta(deps.resumoDasAbas) };

  const tema = temaSemDado(frase);
  if (tema)
    return recusar(
      "sem_dado",
      `O assunto “${tema}” ainda não está conectado ao BI, então não posso responder isso.`,
      [LIMITE_DE_DADOS, O_QUE_O_BI_SABE],
    );

  const ent = extrairEntidades(
    { industrias: deps.opcoes.industrias, clients: deps.opcoes.clientes },
    frase,
  );

  let res: ResultadoDaPergunta;
  try {
    res = await deps.perguntar(ent.fraseParaEnvio);
  } catch {
    res = { ok: false, classe: "rede" };
  }
  if (!res.ok)
    return recusar(
      "falha_do_jev",
      MENSAGEM_DE_FALHA[res.classe] ?? "Não consegui entender o pedido agora.",
      [O_QUE_O_BI_SABE],
    );

  const filtro = filtroAtivo(deps.filtro) ? deps.filtro : null;
  const i = especDasRespostas(
    res.answers,
    ent,
    deps.ctx,
    filtro && filtroTemPeriodo(filtro)
      ? { periodoGlobal: rotuloDoPeriodoGlobal(filtro, deps.ctx.ultimoDia) }
      : {},
  );
  if (i.recusa) return recusar("fora_do_escopo", i.recusa, [LIMITE_DE_DADOS, O_QUE_O_BI_SABE]);

  const v = validar(i.spec);
  if (!v.ok)
    return recusar(
      "spec_invalida",
      `Entendi o pedido, mas essa combinação não funciona: ${v.erros.join(" ")}`,
      [...(i.entendi.length ? [`Entendi: ${i.entendi.join(", ")}.`] : []), O_QUE_O_BI_SABE],
    );

  // O período dito na pergunta vence o do filtro; sem período dito, o servidor põe o recorte global no lugar do padrão.
  const opc: OpcoesDeExecucao | undefined = filtro
    ? { filtro, periodo: i.periodoFalado ? "falado" : "padrao" }
    : undefined;
  let resultado: ChartResult;
  try {
    resultado = await (opc ? deps.executar(v.spec, opc) : deps.executar(v.spec));
  } catch (e) {
    return recusar(
      "falha_na_consulta",
      e instanceof Error && e.message ? e.message : "Não consegui consultar os dados agora.",
      [],
    );
  }

  // Filtro que zera a pergunta: recusa honesta que CITA o filtro, nunca um número cheio (nem descobertas).
  const zerou = filtro ? vazioPorFiltro(resultado, ent.rotulos.join(" e ") || "esse pedido") : null;
  if (zerou)
    return recusar("sem_dado", zerou, [
      DICA_DO_VAZIO,
      ...(resultado.aplicacao?.periodoSubstituido ? [`${MOTIVO_PERIODO_DA_PERGUNTA}.`] : []),
    ]);

  const base0 = respostaDoGrafico(resultado, paraWidgets(resultado));
  const base = filtro ? comAplicacao({ ...base0, entendi: i.entendi }, resultado, filtro) : base0;
  // Descobertas relacionadas: depois da resposta principal e sem poder derrubá-la (o erro é engolido; o servidor já registra).
  let descobertas: Descoberta[] = [];
  let explorar: Descoberta[] = [];
  if (deps.descobrir) {
    try {
      const out = await (opc
        ? deps.descobrir(v.spec, deps.jaMostradas ?? [], opc)
        : deps.descobrir(v.spec, deps.jaMostradas ?? []));
      descobertas = out.descobertas.slice(0, 3);
      explorar = out.explorar ?? [];
    } catch {
      descobertas = [];
      explorar = [];
    }
  }
  const duvidas = [...i.duvidas, ...(base.duvidas ?? [])];
  return {
    tipo: "resposta",
    resposta: {
      ...base,
      // O aviso de "dados até <dia>" é sempre dado; qualquer outra dúvida significa que o pedido foi interpretado com palpite.
      ...(duvidas.some((x) => !x.startsWith("Dados até")) ? { confianca: "média" as const } : {}),
      entendi: base.entendi ?? i.entendi,
      ...(duvidas.length ? { duvidas } : {}),
      spec: v.spec,
      ...(descobertas.length ? { descobertas } : {}),
      ...(explorar.length ? { explorar } : {}),
    },
  };
}

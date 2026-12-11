/**
 * O filtro global na PERGUNTA LIVRE e nas DESCOBERTAS — PURO (nada de rede, banco ou React: o servidor injeta datas e
 * rótulos). Regras (PLANO F6):
 *  - período FALADO na pergunta vence o do filtro, e a resposta diz isso por escrito;
 *  - sem período falado, o recorte global entra no lugar do padrão ("mês corrente") — só quando o filtro tem período;
 *  - filtros de dimensão são interseção (E) com o que a pergunta já pedia; interseção vazia vira recusa honesta que CITA o
 *    filtro, nunca um número cheio;
 *  - lentes de "agir agora" mantêm a janela fixa e declaram o selo; as de histórico ficam ancoradas ao recorte.
 * O filtro NUNCA vai ao Jev: a frase que sai é só a frase (nomes já trocados por marcadores em `extrairEntidades`).
 */
import type { ChartResult } from "../chart/run";
import type { ChartSpec } from "../chart/spec";
import type { Resposta } from "../engine/types";
import { aplicacaoJanelaFixa } from "../rotinas/aplicacao";
import { escopoDe, nomesDosMeses, type Escopo } from "../rotinas/escopo";
import { janelasDe, type Janelas } from "../rotinas/periodo";
import type { AplicacaoDoCartao } from "../rotinas/tipos";
import { MESES_DA_SERIE_AGIR_AGORA } from "../descobertas/pisos";
import type { Dia } from "../descobertas/tempo";
import { aplicarFiltroGlobal } from "./aplicar";
import { rotuloDaLinha } from "./linhas";
import type { RotulosDoFiltro } from "./consultas";
import { CHAVES_DO_FILTRO, type FiltroGlobal } from "./tipos";

/** O período da pergunta foi dito pelo usuário (vence o do filtro) ou é o padrão do BI (o filtro pode ocupar o lugar). */
export type PeriodoDaOrigem = "falado" | "padrao";

/** O que a consulta recebe além da especificação: o filtro global em vigor e de onde veio o período da pergunta. */
export interface OpcoesDeExecucao {
  filtro?: FiltroGlobal;
  periodo?: PeriodoDaOrigem;
}

export const MOTIVO_PERIODO_DA_PERGUNTA = "o período da pergunta substituiu o do filtro";

export const filtroAtivo = (f: FiltroGlobal | null | undefined): f is FiltroGlobal =>
  !!f && CHAVES_DO_FILTRO.some((k) => f[k]?.length);
export const filtroTemPeriodo = (f: FiltroGlobal) => !!f.anos?.length || !!f.meses?.length;

/** O que a resposta/cartão da pergunta declara sobre o filtro global (prova negativa, como nas rotinas). */
export interface AplicacaoDaPergunta extends AplicacaoDoCartao {
  /** Filtros globais em texto legível ("Indústria: Zupan • UF: SP"), nunca ids. */
  filtrosTxt: string;
  /** Campos cuja interseção com a pergunta ficou vazia (nada casa). */
  semIntersecao: string[];
  /** O período do filtro era o que valia e não tem nenhum dia realizado. */
  recorteVazio: boolean;
  /** O período da pergunta (falado) tomou o lugar do período do filtro. */
  periodoSubstituido: boolean;
}

/* ── Texto ────────────────────────────────────────────────────────────────────────────────────────────────────────── */

const NAO_IDENTIFICADO = "não identificado";
const lista = (xs: string[], max = 3) =>
  xs.length <= max ? xs.join(", ") : `${xs.slice(0, max).join(", ")} e mais ${xs.length - max}`;

/** Os filtros globais por extenso: ids viram nomes pelos rótulos que o servidor trouxe (id sem nome fica "não identificado"). */
export function textoDosFiltros(
  g: FiltroGlobal,
  rotulos: RotulosDoFiltro,
  periodoRotulo?: string,
): string {
  const nomes = (dim: keyof RotulosDoFiltro, ids: number[]) =>
    ids.map((id) => rotulos[dim][String(id)] ?? NAO_IDENTIFICADO);
  const p: string[] = [];
  if (periodoRotulo) p.push(`Período: ${periodoRotulo}`);
  if (g.industria?.length) p.push(`Indústria: ${lista(nomes("industria", g.industria))}`);
  if (g.cliente?.length) p.push(`Cliente: ${lista(nomes("cliente", g.cliente))}`);
  if (g.vendedor?.length) p.push(`Vendedor: ${lista(nomes("vendedor", g.vendedor))}`);
  if (g.uf?.length) p.push(`UF: ${lista(g.uf)}`);
  if (g.rede?.length) p.push(`Rede: ${lista(g.rede)}`);
  if (g.linha?.length) p.push(`Linha: ${lista(g.linha.map(rotuloDaLinha))}`);
  return p.join(" • ");
}

/** "dd/mm/aaaa" (o "dados até" do contexto do navegador) → Dia. */
export function diaDeBr(s: string | undefined): Dia | null {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(s ?? "");
  return m ? { y: Number(m[3]), m: Number(m[2]), d: Number(m[1]) } : null;
}

/** O rótulo do período do filtro ("Jan/2026 a Mar/2026"), para o "Entendi". Sem o "dados até", fica genérico. */
export function rotuloDoPeriodoGlobal(g: FiltroGlobal, ultimoDia: string | undefined): string {
  const dia = diaDeBr(ultimoDia);
  if (!dia) return "do filtro";
  return escopoDe(g, janelasDe(dia)).rotulos.periodo;
}

/* ── Fusão (servidor) ─────────────────────────────────────────────────────────────────────────────────────────────── */

export interface EntradaDaFusao {
  spec: ChartSpec;
  filtro: FiltroGlobal;
  periodo: PeriodoDaOrigem;
  /** O "dados até" e o "hoje" do banco; sem vendas realizadas, `ultimoDia` é null. */
  ultimoDia: Dia | null;
  hoje: Dia | null;
  rotulos: RotulosDoFiltro;
}

export interface Fusao {
  /** A especificação EFETIVA: a da pergunta com o filtro global já fundido (é a que roda e a que "Fixar" guarda). */
  spec: ChartSpec;
  aplicacao: AplicacaoDaPergunta;
  /** Avisos escritos que mudam o número (meses salteados, ano-base que não entra). */
  avisos: string[];
  /** Não há o que consultar: recorte sem dia realizado ou interseção vazia. A consulta NÃO roda. */
  bloqueado: boolean;
  /** Meses salteados: só as lentes de janela própria rodam (as de comparação pedem série contínua). */
  lentesRestritas: boolean;
  janelas: Janelas | null;
  esc: Escopo | null;
}

const semPeriodo = (spec: ChartSpec): ChartSpec => {
  const { de: _de, ate: _ate, ...resto } = spec.filtros;
  void _de;
  void _ate;
  return { ...spec, filtros: resto };
};

export function fundirNaPergunta(e: EntradaDaFusao): Fusao {
  const { spec, filtro } = e;
  if (!e.ultimoDia) {
    return {
      spec,
      aplicacao: {
        aplicados: [],
        ignorados: [],
        periodo: "recorte",
        filtrosTxt: textoDosFiltros(filtro, e.rotulos),
        semIntersecao: [],
        recorteVazio: true,
        periodoSubstituido: false,
      },
      avisos: [],
      bloqueado: true,
      lentesRestritas: false,
      janelas: null,
      esc: null,
    };
  }
  const j = janelasDe(e.ultimoDia, e.hoje);
  const esc = escopoDe(filtro, j);
  const filtroOcupaOPeriodo = esc.comPeriodo && e.periodo === "padrao";
  const { spec: efetiva, aplicacao: ap } = aplicarFiltroGlobal(
    filtroOcupaOPeriodo ? semPeriodo(spec) : spec,
    filtro,
    esc.recorte,
  );
  const periodoSubstituido = esc.comPeriodo && ap.periodo === "spec";
  const recorteVazio = filtroOcupaOPeriodo && esc.recorte.vazio;
  const doFiltro = ap.periodo === "filtro";
  const avisos: string[] = [];
  if (doFiltro && esc.recorte.mesesResiduais)
    avisos.push(`Considera só os meses selecionados: ${nomesDosMeses(filtro.meses!)}.`);
  if (doFiltro && filtro.anos && filtro.anos.length > 1 && esc.recorte.anoBase != null)
    avisos.push(
      `A pergunta mostra só ${esc.recorte.anoPrincipal}: o ano-base ${esc.recorte.anoBase} do filtro não entra aqui.`,
    );
  const periodoRotulo = doFiltro ? esc.rotulos.periodo : undefined;
  return {
    spec: efetiva,
    aplicacao: {
      aplicados: ap.aplicados,
      ignorados: ap.ignorados.map((x) => ({
        filtro: x.campo,
        motivo:
          periodoSubstituido && (x.campo === "anos" || x.campo === "meses")
            ? MOTIVO_PERIODO_DA_PERGUNTA
            : x.motivo,
      })),
      periodo: "recorte",
      ...(periodoRotulo ? { rotuloPeriodo: periodoRotulo } : {}),
      filtrosTxt: textoDosFiltros(filtro, e.rotulos, periodoRotulo),
      semIntersecao: ap.semIntersecao,
      recorteVazio,
      periodoSubstituido,
    },
    avisos,
    bloqueado: recorteVazio || ap.semIntersecao.length > 0,
    lentesRestritas: doFiltro && !!esc.recorte.mesesResiduais,
    janelas: j,
    esc,
  };
}

/* ── Lentes ───────────────────────────────────────────────────────────────────────────────────────────────────────── */

const impossivel = ["\u0000"];

/**
 * O que as lentes recebem: as lentes focam a indústria por NOME (`focoDe`), então o id do filtro vira nome aqui; se a
 * pergunta já citava indústrias, vale a interseção (id sem venda ou interseção vazia = nome impossível: lista vazia
 * significaria "sem filtro"). Os meses salteados NÃO vão (R5: as lentes de comparação pedem série contínua).
 */
export function especDasLentes(spec: ChartSpec, nomesDasIndustrias: string[] | null): ChartSpec {
  const { meses: _m, industriaId, ...resto } = spec.filtros;
  void _m;
  const filtros: ChartSpec["filtros"] = { ...resto };
  if (industriaId?.length) {
    const global = [...new Set(nomesDasIndustrias ?? [])];
    const pedidas = resto.industria;
    const alvo = pedidas?.length ? global.filter((n) => pedidas.includes(n)) : global;
    filtros.industria = alvo.length ? alvo : impossivel;
  }
  return { ...spec, filtros };
}

/** A janela própria das lentes de "agir agora" (R3), como as abas a escrevem. */
export const janelaDasLentes = (j: Janelas) =>
  `últimos ${MESES_DA_SERIE_AGIR_AGORA} meses até ${j.rotulos.dadosAte}`;

/** O selo de cada lente: as de histórico ficam ancoradas ao recorte da pergunta; as de agir agora declaram a janela fixa. */
export function aplicacaoDaLente(f: Fusao, janelaFixa: boolean): AplicacaoDoCartao {
  if (janelaFixa && f.esc && f.janelas)
    return aplicacaoJanelaFixa(f.esc, janelaDasLentes(f.janelas));
  return f.aplicacao;
}

/* ── Resposta ─────────────────────────────────────────────────────────────────────────────────────────────────────── */

/** Há filtro de dimensão ou de período ocupando o recorte (senão o vazio não é culpa do filtro). */
const contribuiu = (a: AplicacaoDaPergunta) => a.aplicados.length > 0 || a.recorteVazio;

/**
 * Recusa honesta quando o filtro global zera a pergunta. Nunca devolve número: cita o filtro. `null` = o resultado não é
 * vazio por causa do filtro (o fluxo normal segue, com o aviso de recorte vazio que já existe).
 */
export function vazioPorFiltro(r: ChartResult, assunto: string): string | null {
  const a = r.aplicacao;
  if (!a || !contribuiu(a)) return null;
  if (!(r.vazio || a.semIntersecao.length || a.recorteVazio)) return null;
  const filtros = a.filtrosTxt || "os filtros em vigor";
  return `Nenhuma venda de ${assunto} com os filtros: ${filtros}.`;
}

export const DICA_DO_VAZIO =
  "Tire ou troque um filtro na faixa de filtros para ver mais, ou refaça a pergunta com outro recorte.";

/**
 * A resposta com a declaração do filtro: `aplicacao`, o filtro de quando foi respondida, a especificação EFETIVA e o que
 * o "Entendi" precisa dizer (filtros aplicados e período substituído). Sem `aplicacao` do servidor (modo sem banco), o
 * filtro não foi aplicado — e a resposta diz isso, nunca finge.
 */
export function comAplicacao(base: Resposta, r: ChartResult, filtro: FiltroGlobal): Resposta {
  const a = r.aplicacao;
  if (!a)
    return {
      ...base,
      filtro,
      duvidas: [
        ...(base.duvidas ?? []),
        "Os filtros globais não foram aplicados a esta resposta (este modo não os usa).",
      ],
    };
  const extras = [
    ...(a.aplicados.length ? [`filtros globais: ${a.filtrosTxt}`] : []),
    ...(a.periodoSubstituido ? [MOTIVO_PERIODO_DA_PERGUNTA] : []),
  ];
  return {
    ...base,
    filtro,
    aplicacao: a,
    especEfetiva: r.spec,
    ...(extras.length ? { entendi: [...(base.entendi ?? []), ...extras] } : {}),
  };
}

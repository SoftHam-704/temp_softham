/**
 * NARRATIVAS (F10) — "o BI diz ao representante o que ele talvez não esteja vendo". Detectores PUROS: cada um recebe os
 * números que as consultas já devolveram, confere o piso e devolve UMA frase ou `null` (silêncio: quando nada passa, a faixa
 * some inteira; nunca "sem insights").
 *
 * Regras (testadas em `narrativas.test.ts`):
 *  - todo número do texto sai do dado do detector por soma, razão ou contagem; os números citados vão em `numeros`
 *    (inclusive ano, "90" e "12") e `conferirNarrativa` (conferencia.ts) volta a checar isso sobre a narrativa pronta;
 *  - decomposição não é causa: nenhuma palavra de `PALAVRAS_PROIBIDAS` (nem "comissão"); só VENDAS/faturamento;
 *  - nada de benchmark externo: a comparação do ticket é com a média das indústrias DO PRÓPRIO recorte;
 *  - a LLM não entra: o texto é determinístico.
 */
import { ymY } from "../data/load";
import { brl, int, monthLabel, pct } from "../engine/format";
import {
  CLIENTES_MINIMOS,
  PEDIDOS_MINIMOS_NA_BASE,
  TOP3_NOTAVEL,
  TOP5_NOTAVEL,
} from "../descobertas/pisos";
import { aplicacaoJanelaFixa, aplicacaoRecorte } from "./aplicacao";
import type { Escopo } from "./escopo";
import { mesesDasFaixas } from "./industrias";
import type {
  ClientesSemComprar,
  LinhaDeCategoria,
  LinhaDoResumo,
  Narrativa,
  PontoMensal,
  RotinaId,
} from "./tipos";

/* ── Pisos (todos com o porquê) ───────────────────────────────────────────────────────────────────────────────────── */

/** Ticket só é dito acima/abaixo da média geral quando a diferença é de 10% ou mais (menos que isso é oscilação). */
export const DIFERENCA_MINIMA_DO_TICKET = 0.1;
/** Um cliente que pesa 25% ou mais do recorte já é dependência, mesmo com os 3 maiores abaixo de `TOP3_NOTAVEL`. */
export const CLIENTE_PESADO = 0.25;
/** Pico sazonal: precisa de um ano inteiro (12 meses contíguos) para falar de "mês de maior venda". */
export const MESES_MINIMOS_DO_PICO = 12;
/** CORTE PROVISÓRIO (Hamilton, 24/10/2026, a calibrar): o mês só é pico com 1,5× a média mensal ou mais. */
export const RAZAO_DO_PICO = 1.5;
export const ROTULO_DO_CORTE_PROVISORIO = "corte provisório 1,5×";
/** Cliente "sem comprar": a última compra tem 90 dias ou mais até o "dados até"; o histórico olhado é de 12 meses. */
export const DIAS_SEM_COMPRAR = 90;
export const MESES_DO_HISTORICO_SEM_COMPRAR = 12;
/** Piso do detector 5: pelo menos 1 cliente e algum valor histórico (sem cliente nada a dizer). */
export const CLIENTES_MINIMOS_SEM_COMPRAR = 1;
/** A faixa mostra até 2 frases; o resto vai no "+N". */
export const FRASES_NA_LINHA = 2;

/* ── Quais detectores valem em cada aba ───────────────────────────────────────────────────────────────────────────── */

export type DetectorId = "ticket" | "participacao" | "concentracao" | "pico" | "sem_comprar";

/** Por aba (decisão do Hamilton, 24/10): Visão Geral = 3,4,5; Indústrias = 1,2,3; Clientes = 3,5; as demais, nenhum por ora. */
export const DETECTORES_DA_ABA: Partial<Record<RotinaId, DetectorId[]>> = {
  visao_geral: ["concentracao", "pico", "sem_comprar"],
  industrias: ["ticket", "participacao", "concentracao"],
  clientes: ["concentracao", "sem_comprar"],
};

/* ── Contexto comum ───────────────────────────────────────────────────────────────────────────────────────────────── */

export interface ContextoDeNarrativa {
  esc: Escopo;
  /** "banco do RepOne". */
  origem: string;
  /** "dados até dd/mm/aaaa". */
  dadosAte: string;
}

const soma = (xs: number[]) => xs.reduce((s, x) => s + x, 0);
/** 12,3% (sem sinal): a fração vira percentual com 1 casa, como em todo o BI. */
const pctDe = (fracao: number) => pct(fracao * 100, false);
const origemDe = (c: ContextoDeNarrativa, detalhe: string) =>
  `Fonte: ${c.origem} • Pedidos de venda (P/F) • ${c.esc.rotulos.periodo} • ${detalhe}`;

/* ── 1) Ticket ────────────────────────────────────────────────────────────────────────────────────────────────────── */

export interface DadosDaIndustria {
  nome: string;
  /** O resumo (janela de meses) com o filtro de indústria aplicado. */
  resumo: Pick<LinhaDoResumo, "fatM" | "pedM" | "fatA" | "fatP" | "pedP">;
}
export interface DadosGerais {
  /** O mesmo resumo SEM o filtro de indústria (as demais dimensões e o período continuam valendo). */
  resumo: Pick<LinhaDoResumo, "fatM" | "pedM" | "fatA" | "fatP" | "pedP">;
}

export function detectarTicket(
  ind: DadosDaIndustria,
  geral: DadosGerais,
  c: ContextoDeNarrativa,
): Narrativa | null {
  if (ind.resumo.pedM <= 0 || geral.resumo.pedM <= 0) return null;
  const t = ind.resumo.fatM / ind.resumo.pedM;
  const g = geral.resumo.fatM / geral.resumo.pedM;
  if (!(g > 0) || !(t > 0)) return null;
  const dif = t / g - 1;
  // Tolerância de ponto flutuante: 90 contra 100 é exatamente 10% e tem de falar (0,9 − 1 dá −0,09999…98).
  if (Math.abs(dif) < DIFERENCA_MINIMA_DO_TICKET - 1e-9) return null;
  const sentido = dif > 0 ? "acima" : "abaixo";
  const p = Math.abs(dif);
  return {
    id: "narrativa.ticket",
    texto: `Ticket médio da ${ind.nome} ${brl(t)}, ${pctDe(p)} ${sentido} da média geral das indústrias (${brl(g)})`,
    numeros: [t, p * 100, g],
    nomes: [ind.nome],
    origem: origemDe(
      c,
      `ticket = faturamento ÷ pedidos; média geral = ticket do recorte sem o filtro de indústria; só diz acima/abaixo com diferença de ${pctDe(DIFERENCA_MINIMA_DO_TICKET)} ou mais`,
    ),
    aplicacao: aplicacaoRecorte(c.esc),
    gravidade: "info",
  };
}

/* ── 2) Participação ──────────────────────────────────────────────────────────────────────────────────────────────── */

/** Variação em pontos percentuais, só com base pelos pisos (pedidos mínimos dos dois lados); senão `null`. */
function variacaoDeParticipacao(ind: DadosDaIndustria, geral: DadosGerais): number | null {
  const a = ind.resumo;
  const g = geral.resumo;
  if (a.pedP < PEDIDOS_MINIMOS_NA_BASE || g.pedP < PEDIDOS_MINIMOS_NA_BASE) return null;
  if (!(g.fatP > 0) || !(g.fatA > 0)) return null;
  return (a.fatA / g.fatA - a.fatP / g.fatP) * 100;
}

export function detectarParticipacao(
  ind: DadosDaIndustria,
  geral: DadosGerais,
  c: ContextoDeNarrativa,
): Narrativa | null {
  if (!(geral.resumo.fatM > 0) || !(ind.resumo.fatM > 0)) return null;
  const parte = ind.resumo.fatM / geral.resumo.fatM;
  const vpp = variacaoDeParticipacao(ind, geral);
  const comVariacao = vpp != null && Math.abs(vpp) >= 0.05;
  const sinal = vpp == null ? "" : vpp > 0 ? "+" : "−";
  const texto =
    `A ${ind.nome} responde por ${pctDe(parte)} do faturamento do recorte` +
    (comVariacao
      ? ` (variação de ${sinal}${pct(Math.abs(vpp), false).replace("%", "")} p.p. contra a base)`
      : "");
  return {
    id: "narrativa.participacao",
    texto,
    numeros: [parte * 100, ...(comVariacao ? [Math.abs(vpp)] : [])],
    nomes: [ind.nome],
    origem: origemDe(
      c,
      `participação = faturamento da indústria ÷ faturamento do recorte sem o filtro de indústria; variação = participação realizada (${c.esc.rotulos.realizado}) menos a dos ${c.esc.rotulos.vsBase}, só com ${PEDIDOS_MINIMOS_NA_BASE}+ pedidos na base`,
    ),
    aplicacao: aplicacaoRecorte(c.esc),
    gravidade: "info",
  };
}

/* ── 3) Concentração ──────────────────────────────────────────────────────────────────────────────────────────────── */

export function detectarConcentracao(
  clientes: LinhaDeCategoria[],
  c: ContextoDeNarrativa,
): Narrativa | null {
  const vs = clientes.filter((x) => x.v > 0).sort((a, b) => b.v - a.v);
  const total = soma(vs.map((x) => x.v));
  if (vs.length < CLIENTES_MINIMOS || !(total > 0)) return null;
  const topo = (k: number) => soma(vs.slice(0, k).map((x) => x.v)) / total;
  const t1 = topo(1);
  const t3 = topo(3);
  const t5 = topo(5);
  const pesado = t1 >= CLIENTE_PESADO;
  const por3 = t3 >= TOP3_NOTAVEL;
  const por5 = t5 >= TOP5_NOTAVEL;
  if (!pesado && !por3 && !por5) return null;
  const nome = vs[0]!.l;
  let texto: string;
  let numeros: number[];
  if (pesado) {
    texto = `O cliente ${nome} representa ${pctDe(t1)} do faturamento; os 3 maiores somam ${pctDe(t3)}`;
    numeros = [t1 * 100, 3, t3 * 100];
  } else if (por3) {
    texto = `Os 3 maiores clientes somam ${pctDe(t3)} do faturamento; o maior, ${nome}, representa ${pctDe(t1)}`;
    numeros = [3, t3 * 100, t1 * 100];
  } else {
    texto = `Os 5 maiores clientes somam ${pctDe(t5)} do faturamento; o maior, ${nome}, representa ${pctDe(t1)}`;
    numeros = [5, t5 * 100, t1 * 100];
  }
  return {
    id: "narrativa.concentracao",
    texto,
    numeros,
    nomes: [nome],
    origem: origemDe(
      c,
      `${int(vs.length)} clientes com venda; avisa com 1 cliente a partir de ${pctDe(CLIENTE_PESADO)}, ou 3 maiores a partir de ${pctDe(TOP3_NOTAVEL)}, ou 5 maiores a partir de ${pctDe(TOP5_NOTAVEL)}`,
    ),
    aplicacao: aplicacaoRecorte(c.esc),
    gravidade: "atencao",
  };
}

/* ── 4) Pico sazonal ──────────────────────────────────────────────────────────────────────────────────────────────── */

export function detectarPico(serie: PontoMensal[], c: ContextoDeNarrativa): Narrativa | null {
  // Série contínua: meses salteados no filtro não têm "o mês de maior venda do ano".
  if (c.esc.recorte.mesesResiduais) return null;
  const meses = mesesDasFaixas(c.esc.M);
  if (meses.length < MESES_MINIMOS_DO_PICO) return null;
  for (let i = 1; i < meses.length; i++) if (meses[i] !== meses[i - 1]! + 1) return null;
  const porMes = new Map(serie.map((p) => [p.ym, p.inteiro]));
  const valores = meses.map((m) => porMes.get(m));
  // Mês do recorte sem leitura na série: não se afirma pico sobre um ano com buraco.
  if (valores.some((v) => v == null)) return null;
  const vs = valores as number[];
  const total = soma(vs);
  const media = total / vs.length;
  if (!(media > 0)) return null;
  let imax = 0;
  vs.forEach((v, i) => {
    if (v > vs[imax]!) imax = i;
  });
  if (vs[imax]! < RAZAO_DO_PICO * media) return null;
  const mes = meses[imax]!;
  return {
    id: "narrativa.pico",
    texto: `Mês de maior venda: ${monthLabel(mes)} com ${pctDe(vs[imax]! / total)} do período (média por mês: ${brl(media)})`,
    numeros: [ymY(mes), (vs[imax]! / total) * 100, media],
    origem: origemDe(
      c,
      `${vs.length} meses contíguos; o mês aberto conta inteiro, com pedido de data futura; pico = mês com ${String(RAZAO_DO_PICO).replace(".", ",")}× a média mensal ou mais (${ROTULO_DO_CORTE_PROVISORIO})`,
    ),
    aplicacao: aplicacaoRecorte(c.esc),
    gravidade: "info",
  };
}

/* ── 5) Clientes ativos sem comprar há 90 dias ou mais ───────────────────────────────────────────────────────────── */

export function detectarSemComprar(
  s: ClientesSemComprar,
  c: ContextoDeNarrativa,
): Narrativa | null {
  if (s.clientes < CLIENTES_MINIMOS_SEM_COMPRAR || !(s.valor > 0)) return null;
  const k = s.clientes;
  const texto =
    `${int(k)} ${k === 1 ? "cliente ativo sem comprar" : "clientes ativos sem comprar"} há ${DIAS_SEM_COMPRAR} dias ou mais; ` +
    `${k === 1 ? "comprou" : "compraram"} ${brl(s.valor)} nos últimos ${MESES_DO_HISTORICO_SEM_COMPRAR} meses`;
  const janela = `${MESES_DO_HISTORICO_SEM_COMPRAR} meses até ${c.dadosAte}`;
  return {
    id: "narrativa.sem_comprar",
    texto,
    numeros: [k, DIAS_SEM_COMPRAR, s.valor, MESES_DO_HISTORICO_SEM_COMPRAR],
    origem:
      `Fonte: ${c.origem} • Pedidos de venda (P/F) • ${janela} • só clientes ativos (indústrias ativas) que compraram na janela ` +
      `e estão há ${DIAS_SEM_COMPRAR} dias ou mais sem comprar; o valor é o histórico deles na janela, não uma estimativa`,
    aplicacao: aplicacaoJanelaFixa(c.esc, janela),
    gravidade: "atencao",
  };
}

/* ── Ordem e conferência dos números ──────────────────────────────────────────────────────────────────────────────── */

/** Atenção primeiro, depois info; dentro de cada gravidade vale a ordem dos detectores (ordenação estável). */
export function ordenarNarrativas(xs: Narrativa[]): Narrativa[] {
  const peso = (n: Narrativa) => (n.gravidade === "atencao" ? 0 : 1);
  return xs
    .map((n, i) => ({ n, i }))
    .sort((a, b) => peso(a.n) - peso(b.n) || a.i - b.i)
    .map((x) => x.n);
}

/** Os formatos em que um número pode aparecer no texto (dígitos de `int`, `brl`, `pct`, 1 casa decimal). */
function formatosDe(v: number): string[] {
  const a = Math.abs(v);
  const solto = (s: string) => s.replace(/^[^\d]*/, "").replace(/[^\d]*$/, "");
  return [
    String(a),
    solto(int(a)),
    solto(brl(a)),
    solto(pct(a, false)),
    solto(a.toFixed(1).replace(".", ",")),
    String(Math.round(a)),
  ];
}

/** Os números do texto (fora os nomes citados) que NÃO saem de `numeros`. Vazio = tudo derivável. */
export function numerosNaoDerivados(n: Pick<Narrativa, "texto" | "numeros" | "nomes">): string[] {
  let texto = n.texto;
  for (const nome of n.nomes ?? []) texto = texto.split(nome).join(" ");
  const ok = new Set(n.numeros.flatMap(formatosDe));
  return (texto.match(/\d[\d.,]*/g) ?? [])
    .map((x) => x.replace(/[.,]$/, ""))
    .filter((x) => !ok.has(x));
}

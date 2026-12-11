/**
 * TÍTULO QUE CONCLUI (F7) — função PURA: do dado que o cartão já mostra sai UMA frase que diz o que ACONTECEU
 * ("Faturamento 12m: +92% sobre o ano anterior"), em vez do que está no eixo. O título descritivo continua existindo
 * (vira subtítulo); aqui só nasce a conclusão.
 *
 * Regras (testadas em `titulos.test.ts`):
 *  - todo número sai do `dados` do MESMO cartão por soma, razão ou contagem (nada de número digitado);
 *  - piorou, diz que piorou (queda ≥ `LIMIAR_DE_TOM` é "queda"; menor é "recuo");
 *  - sem sustentação (base pequena, variação nula, meses salteados, recorte vazio…) → `modo: "descreve"` + `faltou`
 *    com o motivo, e `texto` vazio: quem chama mantém o título descritivo;
 *  - sem palavra causal ou proibida (`PALAVRAS_PROIBIDAS`: decomposição não é causa) e sempre VENDAS, nunca comissão;
 *  - cabe em ~70 caracteres: escolhe a redação mais completa que cabe; se nenhuma cabe, devolve a mais curta (a tela
 *    trunca com reticências e leva o título completo no tooltip).
 */
import { int, pct } from "../engine/format";
import {
  CLIENTES_MINIMOS,
  CLIENTES_MINIMOS_NA_CARTEIRA,
  DIAS_PARA_INATIVO,
  LIMIAR_DE_TOM,
  PEDIDOS_MINIMOS_NA_BASE,
} from "../descobertas/pisos";
import { PALAVRAS_PROIBIDAS } from "../descobertas/textos";
import { primeiroNome } from "./equipe";
import type { Escopo } from "./escopo";
import { criterioDe, type IndustriaConcentrada } from "./industrias";
import { LIMITE_DO_NEUTRO, pontos, type LinhaDoMovimento } from "./movimento";
import { curtoComSinalNaMetrica, curtoNaMetrica, DO_DA_METRICA, NOME_DA_METRICA } from "./metrica";
import type { PassoDaPonte } from "./ponte";
import type { Metrica } from "./tipos";

/**
 * Tamanho do título que conclui, DERIVADO da medição em 1366×768 (BI-titulos-curtos.md): o título é serifado de 18px
 * (~PX_POR_CARACTERE px por caractere, medido no canvas com a fonte do cartão) e o cabeçalho cede até 2 linhas (D-BI-05).
 * Cabe em 2 linhas: 2 × largura ÷ px por caractere, com 20% de folga para a quebra de palavra. Medido: o cartão mais
 * estreito que leva conclusão comprida (a ponte) dá ~333px ao título e o de descoberta ~419px, então ~59 e ~74; 70 segue
 * sendo o teto de todo título que conclui. O que passa disso é DETALHE: vai para a leitura (ⓘ), não para o título.
 */
export const LIMITE_DO_TITULO = 70;
/** A ponte tem o cartão de 333px: o título é só a conclusão com o total (a decomposição por indústria vai no detalhe). */
export const LIMITE_DO_TITULO_DA_PONTE = 62;

export type TipoDeTitulo =
  | "visao_geral.linha_mensal"
  | "industrias.tabela"
  | "industrias.participacao"
  | "industrias.movimento"
  | "industrias.ponte"
  | "industrias.concentracao"
  | "clientes.ranking"
  | "curva_abc"
  | "metas.por_mes"
  | "equipe.pct_inativos"
  | "equipe.carteira"
  | "equipe.ranking";

/** O que o título lê do filtro global (o `Escopo` inteiro serve). */
export type EscopoDoTitulo = Pick<Escopo, "comPeriodo" | "parcial" | "rotulos"> & {
  recorte: Pick<Escopo["recorte"], "mesesResiduais">;
};

export interface DadosLinhaMensal {
  /** Totais do período e do período base (soma exata dos meses exibidos, os dois lados cortados no mesmo dia). */
  totalAtual: number;
  totalAnterior: number;
  /** Os meses do gráfico: `atual` null = mês sem leitura. */
  pontos: Array<{ atual: number | null; anterior: number | null }>;
  /** Pedidos do realizado na base de comparação (piso de `pisos.ts`); null = a fonte não informa. */
  pedidosBase: number | null;
  /** O último mês é parcial: "Out" e "22/10". */
  ultimoParcial: { mes: string; ate: string } | null;
}
export interface DadosTabela {
  /** Linhas exibidas (a tabela devolve só as maiores), com o realizado e a base. */
  linhas: Array<{ nome: string; atual: number; anterior: number }>;
  /** Totais do recorte inteiro e quantas categorias existem ao todo. */
  totalAtual: number;
  totalAnterior: number;
  n: number;
}
export interface DadosMovimento {
  /** Todas as indústrias da tabela (com e sem base), já com variação e diferença de participação. */
  linhas: LinhaDoMovimento[];
  /** A tabela devolveu só as maiores: contar altas e quedas de um pedaço seria afirmar sobre o todo. */
  cortada: boolean;
}
export interface DadosPonte {
  /** Os passos da ponte (base, indústrias, Outras, atual), como `calcularPonte` os devolve. */
  passos: PassoDaPonte[];
  totalAtual: number;
  totalAnterior: number;
  /** A ponte fecha (base + Σ deltas = atual): título nunca afirma sobre ponte quebrada. */
  fecha: boolean;
  /** Pedidos do realizado na base (piso de `pisos.ts`); null = a fonte não informa (a tabela de indústrias não traz). */
  pedidosBase: number | null;
}
export interface DadosConcentracaoDeIndustrias {
  /** Indústrias com clientes suficientes (piso da lente `dependencia`), com as frações e se passam do piso. */
  candidatas: IndustriaConcentrada[];
}
export interface DadosConcentracao {
  /** Itens exibidos, do maior para o menor (a linha "Outros" é aceita e ignorada no topo). */
  itens: Array<{ nome: string; valor: number }>;
  /** Total do recorte (a soma de todas as partes, inclusive "Outros"). */
  total: number;
  /** Quantos itens do topo entram na frase. */
  topo: number;
  /** "indústrias", "clientes". */
  plural: string;
}
export interface DadosAbc {
  /** "clientes", "SKUs", "indústrias". */
  plural: string;
  /** Itens do recorte e os da classe A (0..100 = percentuais da classe A sobre itens e valor). */
  n: number;
  itensA: number;
  pctItensA: number;
  pctValorA: number;
}
export interface DadosMetas {
  /** Só os meses FECHADOS visíveis. */
  meses: Array<{ mes: number; meta: number; realizado: number }>;
}

export interface DadosPctInativos {
  /** Base inteira (ativos + inativos) e quantos estão inativos. */
  base: number;
  inativos: number;
}
export interface DadosCarteira {
  /** As carteiras que as barras mostram (dono cumpre metas), com ativos e inativos de cada uma. */
  carteiras: Array<{ nome: string; ativos: number; inativos: number }>;
}
export interface DadosRankingDeVendedores {
  /** Vendedores exibidos (por autoria), com o realizado e a base; totais e quantos existem ao todo. */
  linhas: Array<{ nome: string; atual: number; anterior: number }>;
  totalAtual: number;
  totalAnterior: number;
  n: number;
}

export interface DadosPorTipo {
  "visao_geral.linha_mensal": DadosLinhaMensal;
  "industrias.tabela": DadosTabela;
  "industrias.participacao": DadosConcentracao;
  "industrias.movimento": DadosMovimento;
  "industrias.ponte": DadosPonte;
  "industrias.concentracao": DadosConcentracaoDeIndustrias;
  "clientes.ranking": DadosConcentracao;
  curva_abc: DadosAbc;
  "metas.por_mes": DadosMetas;
  "equipe.pct_inativos": DadosPctInativos;
  "equipe.carteira": DadosCarteira;
  "equipe.ranking": DadosRankingDeVendedores;
}

export interface TituloQueConclui {
  /** A conclusão; vazio quando `modo` é "descreve". */
  texto: string;
  /** Os números que aparecem no texto, na ordem. */
  numeros: number[];
  modo: "conclui" | "descreve";
  /**
   * O detalhe que NÃO cabe no título (decomposição, nomes, contas): a tela o põe na leitura do ⓘ. Mesmas regras do texto
   * (só aritmética do dado, sem palavra proibida); `numerosDoDetalhe` são os números dele, na ordem.
   */
  detalhe?: string;
  numerosDoDetalhe?: number[];
  /** Por que não concluiu (só em `modo: "descreve"`). */
  faltou?: string;
}

export const FALTOU_MESES_SALTEADOS = "meses salteados: a conclusão exige série contínua";
const OUTROS = "Outros";

const descreve = (faltou: string): TituloQueConclui => ({
  texto: "",
  numeros: [],
  modo: "descreve",
  faltou,
});

type Redacao =
  string | { texto: string; numeros: number[]; detalhe?: string; numerosDoDetalhe?: number[] };

/** A redação mais completa que cabe em `LIMITE_DO_TITULO`; se nenhuma cabe, a mais curta (a tela trunca). */
function escolher(
  candidatas: Redacao[],
  numerosPadrao?: number[],
  limite = LIMITE_DO_TITULO,
): TituloQueConclui {
  const lista = candidatas.map((c) =>
    typeof c === "string" ? { texto: c, numeros: numerosPadrao ?? [] } : c,
  );
  const escolhida = lista.find((c) => c.texto.length <= limite) ?? lista[lista.length - 1]!;
  const { texto, numeros, detalhe, numerosDoDetalhe } = escolhida as {
    texto: string;
    numeros: number[];
    detalhe?: string;
    numerosDoDetalhe?: number[];
  };
  const minusculo = `${texto} ${detalhe ?? ""}`.toLowerCase();
  const proibida = PALAVRAS_PROIBIDAS.find((p) => minusculo.includes(p));
  if (proibida) return descreve(`o texto trouxe um termo que o BI não usa ("${proibida}")`);
  return {
    texto,
    numeros,
    modo: "conclui",
    ...(detalhe ? { detalhe, numerosDoDetalhe: numerosDoDetalhe ?? [] } : {}),
  };
}

/** Fração → "92" (arredondado). Mantém uma casa quando menor que 1% (nunca "0%"). */
const inteiro = (fracao: number) => Math.round(Math.abs(fracao) * 100);
const arredondaAZero = (fracao: number) => inteiro(fracao) === 0;
const percentual = (fracao: number) =>
  Math.abs(fracao) * 100 < 1 ? pct(Math.abs(fracao) * 100, false) : `${int(inteiro(fracao))}%`;

/** Variação de `atual` sobre `base` (fração); null sem base. */
const variacao = (atual: number, base: number) => (base > 0 ? atual / base - 1 : null);

/* ── Faturamento mensal contra o ano anterior ─────────────────────────────────────────────────────────────────────── */

function linhaMensal(d: DadosLinhaMensal, esc: EscopoDoTitulo, metrica: Metrica): TituloQueConclui {
  if (!d.pontos.some((p) => p.atual != null))
    return descreve("recorte vazio: nenhum mês com leitura");
  if (!(d.totalAnterior > 0)) return descreve("sem base de comparação: o período base não faturou");
  if (d.pedidosBase != null && d.pedidosBase < PEDIDOS_MINIMOS_NA_BASE)
    return descreve(
      `base com ${int(d.pedidosBase)} pedido(s): abaixo do piso de ${PEDIDOS_MINIMOS_NA_BASE}`,
    );
  const v = variacao(d.totalAtual, d.totalAnterior)!;
  if (arredondaAZero(v)) return descreve("variação nula: o período empata com a base");
  const p = inteiro(v);
  const rotulo = esc.comPeriodo ? esc.rotulos.curto : "12m";
  const base = esc.comPeriodo ? "o período base" : "o ano anterior";
  const baseCurta = esc.comPeriodo ? "período base" : "ano anterior";
  const mov =
    v > 0 ? `+${int(p)}%` : v <= -LIMIAR_DE_TOM ? `queda de ${int(p)}%` : `recuo de ${int(p)}%`;
  const parcial = d.ultimoParcial
    ? `; ${d.ultimoParcial.mes} parcial até ${d.ultimoParcial.ate}`
    : "";
  const numeros = [p];
  if (d.ultimoParcial) {
    const [dia, mes] = d.ultimoParcial.ate.split("/").map(Number);
    numeros.push(dia!, mes!);
  }
  return escolher(
    [
      `${NOME_DA_METRICA[metrica]} ${rotulo}: ${mov} sobre ${base}${parcial}`,
      `${NOME_DA_METRICA[metrica]} ${rotulo}: ${mov} vs. ${baseCurta}${parcial}`,
    ],
    numeros,
  );
}

/* ── Indústrias: quem lidera, para onde vai, quantas caem ─────────────────────────────────────────────────────────── */

function tabela(d: DadosTabela): TituloQueConclui {
  if (!(d.totalAtual > 0) || !d.linhas.length) return descreve("recorte vazio: nada faturado");
  if (d.n < 2 || d.linhas.length < 2) return descreve("só uma indústria no recorte: não há líder");
  const ordem = [...d.linhas].sort(
    (a, b) => b.atual - a.atual || a.nome.localeCompare(b.nome, "pt-BR"),
  );
  const lider = ordem[0]!;
  const parte = lider.atual / d.totalAtual;
  const v = variacao(lider.atual, lider.anterior);
  const comVariacao = v != null && !arredondaAZero(v);
  const caem =
    d.totalAnterior > 0 && d.linhas.length === d.n
      ? d.linhas.filter((x) => x.anterior > 0 && x.atual < x.anterior).length
      : 0;
  const abre = `${lider.nome} lidera com ${percentual(parte)}`;
  const mov = comVariacao ? ` e ${v! > 0 ? "cresce" : "cai"} ${percentual(v!)}` : "";
  const queda =
    caem > 0 ? `; ${int(caem)} ${caem === 1 ? "indústria cai" : "indústrias caem"}` : "";
  const nParte = inteiro(parte);
  const nMov = comVariacao ? [inteiro(v!)] : [];
  return escolher([
    { texto: `${abre}${mov}${queda}`, numeros: [nParte, ...nMov, ...(caem > 0 ? [caem] : [])] },
    { texto: `${abre}${mov}`, numeros: [nParte, ...nMov] },
    // Líder que piorou nunca perde o "cai": a redação só com a abertura é para quem subiu ou ficou sem base.
    ...(v != null && v < 0 && comVariacao ? [] : [{ texto: abre, numeros: [nParte] }]),
  ]);
}

/* ── Ascensão × declínio e mix das indústrias (F8a) ─────────────────────────────────────────────────────────────────── */

function movimento(d: DadosMovimento): TituloQueConclui {
  if (d.linhas.length === 0) return descreve("recorte vazio: nenhuma indústria vendeu");
  const com = d.linhas.filter((x) => x.comBase);
  if (d.cortada) return descreve("tabela cortada: a contagem de indústrias não fecha");
  if (com.length < 2) return descreve("menos de 2 indústrias com base de comparação");
  const cresce = com.filter((x) => x.variacao! >= LIMITE_DO_NEUTRO).length;
  const cai = com.filter((x) => x.variacao! <= -LIMITE_DO_NEUTRO).length;
  if (cresce + cai === 0) return descreve("variação nula: nenhuma indústria se move sobre a base");
  const sobe =
    cresce === 0
      ? "nenhuma cresce"
      : cresce === 1
        ? "1 indústria cresce"
        : `${int(cresce)} indústrias crescem`;
  const desce = cai === 0 ? "nenhuma cai" : cai === 1 ? "1 cai" : `${int(cai)} caem`;
  const contagem = `${sobe}, ${desce}`;
  const nContagem = [...(cresce > 0 ? [cresce] : []), ...(cai > 0 ? [cai] : [])];
  // A indústria que mais mexeu na participação (só quem tem base; o mix soma zero e não é "bom" nem "ruim").
  const mexeu = com
    .filter((x) => x.mix != null && Math.abs(x.mix) >= LIMITE_DO_NEUTRO)
    .sort(
      (a, b) => Math.abs(b.mix!) - Math.abs(a.mix!) || a.nome.localeCompare(b.nome, "pt-BR"),
    )[0];
  const redacoes: Redacao[] = [];
  if (mexeu) {
    const p = pontos(Math.abs(mexeu.mix!), false);
    redacoes.push({
      texto: `${contagem}; ${mexeu.nome} ${mexeu.mix! > 0 ? "ganha" : "perde"} ${p} de participação`,
      numeros: [...nContagem, Math.round(Math.abs(mexeu.mix!) * 10) / 10],
    });
  }
  redacoes.push({ texto: contagem, numeros: nContagem });
  return escolher(redacoes);
}

/* ── Ponte em cascata da variação por indústria ─────────────────────────────────────────────────────────────────────── */

/**
 * "Faturamento +R$ 34,9 mi sobre o ano anterior: MOBENSANI soma +R$ 12,1 mi; IMA recua R$ 600 mil". Decomposição não é causa:
 * a indústria "soma" ou "recua", nunca "explica". Abre pelo maior contribuinte do MESMO sinal do total e, se houver, o maior do
 * sinal oposto. Só indústrias com barra própria (Outras e totais nunca são citados como protagonistas).
 */
function ponte(d: DadosPonte, esc: EscopoDoTitulo, metrica: Metrica): TituloQueConclui {
  const comSinal = (v: number) => curtoComSinalNaMetrica(metrica, v);
  const curto = (v: number) => curtoNaMetrica(metrica, v);
  const inds = d.passos.filter((x) => x.tipo === "industria");
  if (!(d.totalAtual > 0) && !(d.totalAnterior > 0))
    return descreve("recorte vazio: nada faturado");
  if (!(d.totalAnterior > 0)) return descreve("sem base de comparação: o período base não faturou");
  if (d.pedidosBase != null && d.pedidosBase < PEDIDOS_MINIMOS_NA_BASE)
    return descreve(
      `base com ${int(d.pedidosBase)} pedido(s): abaixo do piso de ${PEDIDOS_MINIMOS_NA_BASE}`,
    );
  if (!d.fecha) return descreve("a ponte não fecha: sem conclusão sobre uma ponte quebrada");
  const delta = Math.round((d.totalAtual - d.totalAnterior) * 100) / 100;
  if (delta === 0) return descreve("variação nula: o período empata com a base");
  if (inds.length < 2) return descreve("menos de 2 indústrias na ponte");
  const v = delta / d.totalAnterior;
  const base = esc.comPeriodo ? "o período base" : "o ano anterior";
  const total =
    delta > 0
      ? comSinal(delta)
      : v <= -LIMIAR_DE_TOM
        ? `com queda de ${curto(Math.abs(delta))}`
        : `com recuo de ${curto(Math.abs(delta))}`;
  const verbo = (x: PassoDaPonte) =>
    x.valor > 0 ? `soma ${comSinal(x.valor)}` : `recua ${curto(Math.abs(x.valor))}`;
  const lead = inds.find((x) => Math.sign(x.valor) === Math.sign(delta)) ?? inds[0]!;
  const contra = inds.find((x) => Math.sign(x.valor) === -Math.sign(delta));
  const cabeca = `${NOME_DA_METRICA[metrica]} ${total} sobre ${base}`;
  const nCabeca = Math.abs(delta);
  // O título é só a conclusão (o total sobre a base); quem soma e quem recua é o detalhe, na leitura do ⓘ.
  const detalhe = contra
    ? `${lead.nome} ${verbo(lead)}; ${contra.nome} ${verbo(contra)}`
    : `${lead.nome} ${verbo(lead)}`;
  return escolher(
    [
      {
        texto: cabeca,
        numeros: [nCabeca],
        detalhe,
        numerosDoDetalhe: contra
          ? [Math.abs(lead.valor), Math.abs(contra.valor)]
          : [Math.abs(lead.valor)],
      },
    ],
    undefined,
    LIMITE_DO_TITULO_DA_PONTE,
  );
}

/* ── Concentração (participação por indústria, ranking de clientes) ───────────────────────────────────────────────── */

function concentracao(d: DadosConcentracao, metrica: Metrica): TituloQueConclui {
  if (!(d.total > 0)) return descreve("recorte vazio: nada faturado");
  const reais = d.itens.filter((x) => x.nome !== OUTROS);
  if (reais.length <= d.topo || reais.length < CLIENTES_MINIMOS)
    return descreve(`poucos itens (${int(reais.length)}) para falar de concentração do topo`);
  const topo = [...reais].sort((a, b) => b.valor - a.valor).slice(0, d.topo);
  const parte = topo.reduce((s, x) => s + x.valor, 0) / d.total;
  return escolher(
    [`Top ${int(d.topo)} ${d.plural} somam ${percentual(parte)} ${DO_DA_METRICA[metrica]}`],
    [d.topo, inteiro(parte)],
  );
}

/* ── Concentração em clientes por indústria (F8c) ────────────────────────────────────────────────────────────────── */

function concentracaoDeIndustrias(d: DadosConcentracaoDeIndustrias): TituloQueConclui {
  const passam = d.candidatas.filter((x) => x.passa);
  if (!passam.length) return descreve("nenhuma indústria passa do piso de dependência");
  // A mais pesada no próprio critério (a fração do corte que ela cumpre); empate: a de maior venda.
  const lider = [...passam].sort(
    (a, b) => criterioDe(b).fracao - criterioDe(a).fracao || b.total - a.total,
  )[0]!;
  const { k, fracao } = criterioDe(lider);
  const base = `Em ${lider.industria}, ${k} clientes somam ${percentual(fracao)} das vendas`;
  const numeros = [k, inteiro(fracao)];
  const mais = passam.length - 1;
  return escolher([
    ...(mais > 0
      ? [{ texto: `${base}; mais ${int(mais)} acima do piso`, numeros: [...numeros, mais] }]
      : []),
    { texto: base, numeros },
  ]);
}

/* ── Curva ABC ────────────────────────────────────────────────────────────────────────────────────────────────────── */

function abc(d: DadosAbc, metrica: Metrica): TituloQueConclui {
  if (d.n < CLIENTES_MINIMOS)
    return descreve(`só ${int(d.n)} ${d.plural} no recorte: a curva não separa classes`);
  if (!(d.pctValorA > 0)) return descreve("recorte vazio: nada faturado");
  const itens = d.pctItensA < 1 ? pct(d.pctItensA, false) : `${int(Math.round(d.pctItensA))}%`;
  const valor = d.pctValorA < 1 ? pct(d.pctValorA, false) : `${int(Math.round(d.pctValorA))}%`;
  // A conclusão é "N itens fazem X% do total"; quanto eles pesam no número de itens é o detalhe (cartão de 163px na curva por SKU).
  return escolher([
    {
      texto: `${int(d.itensA)} ${d.plural} fazem ${valor} ${DO_DA_METRICA[metrica]}`,
      numeros: [d.itensA, Math.round(d.pctValorA)],
      detalhe: `Os ${int(d.itensA)} ${d.plural} da classe A são ${itens} dos ${int(d.n)} ${d.plural} do recorte.`,
      numerosDoDetalhe: [d.itensA, Math.round(d.pctItensA), d.n],
    },
  ]);
}

/* ── Meta × realizado por mês ─────────────────────────────────────────────────────────────────────────────────────── */

function metas(d: DadosMetas): TituloQueConclui {
  const meses = d.meses.filter((m) => m.meta > 0);
  if (!meses.length) return descreve("sem mês fechado com meta no recorte");
  const meta = meses.reduce((s, m) => s + m.meta, 0);
  const real = meses.reduce((s, m) => s + m.realizado, 0);
  const acumulado = (real / meta) * 100;
  const bateu = meses.filter((m) => m.realizado >= m.meta).length;
  const abaixo = acumulado < (1 - LIMIAR_DE_TOM) * 100;
  const fechados = `${int(meses.length)} ${meses.length === 1 ? "mês fechado" : "meses fechados"}`;
  const ac = pct(acumulado, false);
  const cabeca = `Meta batida em ${int(bateu)} de`;
  // Abaixo da meta, TODA redação diz que ficou abaixo (a mais curta troca "fechados" por "(abaixo)").
  return escolher(
    abaixo
      ? [
          `${cabeca} ${fechados}; acumulado em ${ac}, abaixo da meta`,
          `${cabeca} ${fechados}; acumulado em ${ac} (abaixo)`,
        ]
      : [`${cabeca} ${fechados}; acumulado em ${ac}`],
    [bateu, meses.length, Math.round(acumulado * 10) / 10],
  );
}

/* ── Equipe: % de inativos, carteira e ranking de vendedores ─────────────────────────────────────────────────────────── */

/** "42% dos clientes inativos: 112 de 266, mais de 180 dias sem comprar". Base abaixo do piso: descreve. */
function pctInativos(d: DadosPctInativos): TituloQueConclui {
  if (!(d.base >= CLIENTES_MINIMOS_NA_CARTEIRA))
    return descreve(
      `base com ${int(d.base)} cliente(s): abaixo do piso de ${CLIENTES_MINIMOS_NA_CARTEIRA}`,
    );
  if (d.inativos <= 0)
    return escolher([
      { texto: `Nenhum dos ${int(d.base)} clientes da base está inativo`, numeros: [d.base] },
    ]);
  const p = percentual(d.inativos / d.base);
  const nP =
    d.inativos / d.base < 0.01
      ? Math.round((d.inativos / d.base) * 1000) / 10
      : inteiro(d.inativos / d.base);
  return escolher([
    {
      texto: `${p} dos clientes inativos: ${int(d.inativos)} de ${int(d.base)}, mais de ${DIAS_PARA_INATIVO} dias sem comprar`,
      numeros: [nP, d.inativos, d.base, DIAS_PARA_INATIVO],
    },
    {
      texto: `${p} dos clientes estão inativos (${int(d.inativos)} de ${int(d.base)})`,
      numeros: [nP, d.inativos, d.base],
    },
  ]);
}

/** A redação da carteira cabe em mais de uma linha: o cartão é de largura inteira (a tela ainda trunca e leva o título no tooltip). */
export const LIMITE_DO_TITULO_DA_CARTEIRA = 80;

/**
 * "28% dos clientes de carteira estão inativos; Ricardo cobre 43% da carteira". O % é o das barras (soma das carteiras
 * mostradas); a carteira citada é a de MENOR cobertura (ativos ÷ base) entre as que passam do piso de clientes.
 */
function carteira(d: DadosCarteira): TituloQueConclui {
  const base = d.carteiras.reduce((s, x) => s + x.ativos + x.inativos, 0);
  const inativos = d.carteiras.reduce((s, x) => s + x.inativos, 0);
  if (!(base >= CLIENTES_MINIMOS_NA_CARTEIRA))
    return descreve(
      `base com ${int(base)} cliente(s) de carteira: abaixo do piso de ${CLIENTES_MINIMOS_NA_CARTEIRA}`,
    );
  const p = percentual(inativos / base);
  const nP =
    inativos / base < 0.01 ? Math.round((inativos / base) * 1000) / 10 : inteiro(inativos / base);
  const aptas = d.carteiras
    .map((x) => ({
      nome: x.nome,
      base: x.ativos + x.inativos,
      cob: x.ativos / (x.ativos + x.inativos),
    }))
    .filter((x) => x.base >= CLIENTES_MINIMOS_NA_CARTEIRA)
    .sort((a, b) => a.cob - b.cob || b.base - a.base || a.nome.localeCompare(b.nome, "pt-BR"));
  const pior = aptas[0];
  const redacoes: Redacao[] = [];
  if (pior) {
    const c = percentual(pior.cob);
    const nC = pior.cob < 0.01 ? Math.round(pior.cob * 1000) / 10 : inteiro(pior.cob);
    redacoes.push(
      {
        texto: `${p} dos clientes de carteira estão inativos; ${primeiroNome(pior.nome)} cobre ${c} da carteira`,
        numeros: [nP, nC],
      },
      {
        texto: `${p} dos clientes de carteira estão inativos; ${primeiroNome(pior.nome)} cobre ${c}`,
        numeros: [nP, nC],
      },
    );
  }
  redacoes.push({ texto: `${p} dos clientes de carteira estão inativos`, numeros: [nP] });
  return escolher(redacoes, undefined, LIMITE_DO_TITULO_DA_CARTEIRA);
}

/** "Camila lidera com 31% das vendas e cresce 12%; 2 vendedores caem": só vendedores que cumprem metas, por autoria. */
function rankingDeVendedores(d: DadosRankingDeVendedores): TituloQueConclui {
  if (!(d.totalAtual > 0) || !d.linhas.length) return descreve("recorte vazio: nada vendido");
  if (d.n < 2 || d.linhas.length < 2) return descreve("só um vendedor no recorte: não há líder");
  const ordem = [...d.linhas].sort(
    (a, b) => b.atual - a.atual || a.nome.localeCompare(b.nome, "pt-BR"),
  );
  const lider = ordem[0]!;
  const parte = lider.atual / d.totalAtual;
  const v = variacao(lider.atual, lider.anterior);
  const comVariacao = v != null && !arredondaAZero(v);
  const caem =
    d.totalAnterior > 0 && d.linhas.length === d.n
      ? d.linhas.filter((x) => x.anterior > 0 && x.atual < x.anterior).length
      : 0;
  const abre = `${primeiroNome(lider.nome)} lidera com ${percentual(parte)} das vendas`;
  const mov = comVariacao ? ` e ${v! > 0 ? "cresce" : "cai"} ${percentual(v!)}` : "";
  const queda = caem > 0 ? `; ${int(caem)} ${caem === 1 ? "vendedor cai" : "vendedores caem"}` : "";
  const nParte = inteiro(parte);
  const nMov = comVariacao ? [inteiro(v!)] : [];
  return escolher([
    { texto: `${abre}${mov}${queda}`, numeros: [nParte, ...nMov, ...(caem > 0 ? [caem] : [])] },
    { texto: `${abre}${mov}`, numeros: [nParte, ...nMov] },
    // Líder que piorou nunca perde o "cai": a redação só com a abertura é para quem subiu ou ficou sem base.
    ...(v != null && v < 0 && comVariacao ? [] : [{ texto: abre, numeros: [nParte] }]),
  ]);
}

/** O título que conclui de um cartão. Puro: o mesmo dado e o mesmo filtro dão sempre a mesma frase. */
export function tituloDe<T extends TipoDeTitulo>(
  tipo: T,
  dados: DadosPorTipo[T],
  esc: EscopoDoTitulo,
  metrica: Metrica = "valores",
): TituloQueConclui {
  // R5: com meses salteados as janelas contíguas não existem; nenhuma conclusão de comparação se sustenta.
  if (esc.recorte.mesesResiduais) return descreve(FALTOU_MESES_SALTEADOS);
  switch (tipo) {
    case "visao_geral.linha_mensal":
      return linhaMensal(dados as DadosLinhaMensal, esc, metrica);
    case "industrias.tabela":
      return tabela(dados as DadosTabela);
    case "industrias.movimento":
      return movimento(dados as DadosMovimento);
    case "industrias.ponte":
      return ponte(dados as DadosPonte, esc, metrica);
    case "industrias.concentracao":
      return concentracaoDeIndustrias(dados as DadosConcentracaoDeIndustrias);
    case "industrias.participacao":
    case "clientes.ranking":
      return concentracao(dados as DadosConcentracao, metrica);
    case "curva_abc":
      return abc(dados as DadosAbc, metrica);
    case "metas.por_mes":
      return metas(dados as DadosMetas);
    case "equipe.pct_inativos":
      return pctInativos(dados as DadosPctInativos);
    case "equipe.carteira":
      return carteira(dados as DadosCarteira);
    case "equipe.ranking":
      return rankingDeVendedores(dados as DadosRankingDeVendedores);
    default:
      return descreve("tipo de cartão sem título que conclui");
  }
}

/**
 * Montagem das rotinas fixas (as abas do V1) — PURA em relação a I/O: a fonte é injetada (banco em produção, dados
 * sintéticos nos testes). Cada cartão traz widgets + leitura (só números) + evidência + avisos; o que nasce de uma
 * `ChartSpec` passa pelo MESMO motor do gráfico livre (`fonte.grafico` → `paraWidgets`) e leva a spec.
 *
 * Regras que valem em todas as rotinas:
 *  - período = 12 meses até o último dia realizado; variação SEMPRE contra os mesmos dias do ano anterior (nunca mês parcial
 *    contra cheio). O VALOR de um número da janela de meses é o do motor (pedido futuro conta no mês, e é avisado);
 *  - ranking/rosca respeitam o `top` e o "Outros" do motor; histórico de dinheiro NUNCA filtra ativos;
 *  - aba desligada (sell in/out, metas sem view) não consulta nada.
 */
import { dimDoClique, FILTRO_DA_DIM } from "../chart/catalog";
import type { ChartSpec } from "../chart/spec";
import { validar } from "../chart/spec";
import { avisoDeFuturos, avisoDeMetas, fonteDe, textoDeFuturos, type Futuros } from "../chart/run";
import { paraWidgets } from "../chart/toWidget";
import { analiseDe, analiseNumerica } from "../engine/analise";
import { brl, brlShort, int, monthName, monthShort, pct } from "../engine/format";
import type { Descoberta, FaixaDoKpi, Resposta, Series, Tone, Widget } from "../engine/types";
import type { Ym } from "../data/load";
import {
  DIAS_PARA_INATIVO,
  LENTES_DE_JANELA_FIXA,
  MESES_DA_BASE_DA_CARTEIRA,
  MESES_DA_SERIE_AGIR_AGORA,
} from "../descobertas/pisos";
import { diasNoMes, ymDe } from "../descobertas/tempo";
import { aplicarFiltroGlobal } from "../filtros/aplicar";
import type { FiltroGlobal } from "../filtros/tipos";
import {
  aplicacaoDeSpec,
  aplicacaoJanelaFixa,
  aplicacaoCarteira,
  aplicacaoMetas,
  aplicacaoMetasDoMesAberto,
  aplicacaoNaoSeAplica,
  aplicacaoProjecao,
  aplicacaoRanking,
  aplicacaoRecorte,
} from "./aplicacao";
import {
  AVISO_DO_CORTE_ABC,
  calcularMetas,
  classificarAbc,
  type Abc,
  type ResultadoDeMetas,
} from "./calculos";
import { conferirCartao } from "./conferencia";
import { REGUA_CURTA } from "./diasUteis";
import {
  REGRA_DA_CARTEIRA,
  avisoDeCarteirasForaDeMetas,
  calcularCarteira,
  contaDosInativos,
  fraseDoAlerta,
  inicioDaBase,
  leituraDaCarteira,
  tabelaDaCarteira,
  widgetDaCarteira,
  type TotalDaCarteira,
} from "./equipe";
import { narrativasSemRisco } from "./narrativas.montar";
import { escopoDe, nomesDosMeses, type Escopo } from "./escopo";
import { FAIXAS } from "./faixas";
import { escopoDaFaixa, faixaDoKpi } from "./faixas.kpi";
import type { IndicadorComSerie } from "./faixas.serie";
import {
  concentracaoDe,
  leituraDeConcentracao,
  mesesDasFaixas,
  montarHeatmap,
  widgetDeConcentracao,
} from "./industrias";
import {
  calcularMovimento,
  legendaDoMovimento,
  leituraDoMovimento,
  recortarMovimento,
} from "./movimento";
import { separarRotuloProduto } from "../chart/rotulo";
import { brData, janelasDe, umAnoAntes, variacaoPct, type Janelas } from "./periodo";
import {
  DIA_MINIMO_DA_PROJECAO,
  PERFIL_MINIMO,
  acumuladosPorMes,
  fracoesDoPerfil,
  leituraDaProjecao,
  mediana,
  mesesFechadosTxt,
  projetarMes,
  projetarMeta,
  type ProjecaoDaMeta,
} from "./projecao";
import type { LinhaDiaria } from "./projecao.serie";
import { calcularPonte, leituraDaPonte, widgetDaPonte } from "./ponte";
import { tituloDe, type DadosPorTipo, type TipoDeTitulo } from "./titulos";
import {
  DO_DA_METRICA,
  FMT_DA_METRICA,
  MOTIVO_CONTA_CLIENTES,
  MOTIVO_CONTA_SKUS,
  MOTIVO_NARRATIVA_EM_VALOR,
  MOTIVO_SO_EM_VALOR,
  MOTIVO_TICKET_SO_EM_VALOR,
  motivoDoCartaoFixo,
  seloDoMotivo,
  NOME_DA_METRICA,
  curtoNaMetrica,
  numeroNaMetrica,
  specDaMetrica,
} from "./metrica";
import type { LeituraDeContato } from "./contato";
import {
  ORDEM_DAS_ABAS,
  type AplicacaoDoCartao,
  type Cartao,
  type FonteDeRotinas,
  type LeituraDaCarteira,
  type LenteDaRotina,
  type Metrica,
  MEDIDA_DA_METRICA,
  METRICA_PADRAO,
  type ResumoDaAba,
  type Rotina,
  type RotinaId,
  type TabelaComVariacao,
} from "./tipos";

export const ORIGEM = "banco do RepOne";
const ORIGEM_METAS = "banco do RepOne";

export const TITULOS: Record<RotinaId, string> = {
  hoje: "Hoje",
  visao_geral: "Visão Geral",
  industrias: "Indústrias",
  clientes: "Clientes",
  curva_abc: "Curva ABC",
  produtos: "Produtos",
  metas: "Metas",
  equipe: "Equipe",
  sell_in_out: "Sell In/Out",
};
export const MOTIVO_META_POR_COLABORADOR =
  "ainda não há meta cadastrada por vendedor. Quando a sua empresa cadastrar as metas de cada vendedor, este cartão mostrará o atingimento de cada um.";
export const MOTIVO_ULTIMA_VISITA = "a última visita ainda não está disponível neste painel.";
export const MOTIVO_CARTEIRA_OUTRO_MODO =
  "não se aplica ao seu cadastro: cada cliente pode ter vários vendedores, e a carteira exige um vendedor responsável por cliente";
export const MOTIVO_CARTEIRA_SEM_COLUNAS =
  "a carteira de clientes por vendedor ainda não está disponível para a sua empresa";
export const MOTIVO_SELL_IN_OUT = "o sell-out ainda não está disponível neste painel";
export const MOTIVO_SEM_METAS = "as metas da sua empresa ainda não estão cadastradas";
export const MOTIVO_SEM_VENDAS = "ainda não há vendas realizadas para mostrar";
export const motivoRecorteVazio = (dadosAte: string) =>
  `o período escolhido não tem nenhum dia realizado (dados até ${dadosAte})`;
/** R5: sem série contínua, as leituras que comparam janelas contíguas não têm o que comparar. */
export const MOTIVO_MESES_SALTEADOS = "não se aplica a meses salteados: exige série contínua";

interface Ctx {
  fonte: FonteDeRotinas;
  j: Janelas;
  /** O filtro global resolvido: recorte, dimensões, faixas e rótulos. */
  esc: Escopo;
  futuros: Futuros | null;
  /** Termina quando `futuros` foi lido (corre em paralelo com o resto; cada rotina o espera antes de montar os avisos). */
  pronto: Promise<void>;
  /** Marcada quando alguma leitura falhou e foi engolida (cartão sem números, aviso no lugar): a rota não guarda no cache. */
  degradada: boolean;
  /** A métrica pedida pela chave do painel (ausente no pedido = "valores"). */
  metrica: Metrica;
}

/** Título do cartão em cada métrica: o descritivo diz a palavra da métrica (nunca "Faturamento" com número em peças). */
interface TitulosPorMetrica {
  valores: string;
  pecas: string;
  pedidos: string;
}

/* ── Peças comuns ─────────────────────────────────────────────────────────────────────────────────────────────────── */

const minima = (widgets: Widget[]): Resposta => ({
  camada: "FATO",
  confianca: "alta",
  texto: "",
  widgets,
  uses: { sistema: true, externa: false, inferencia: false },
});
const unicos = (xs: string[]) => [...new Set(xs)];
const dd_mm = (j: Janelas) =>
  `${String(j.ultimoDia.d).padStart(2, "0")}/${String(j.ultimoDia.m).padStart(2, "0")}`;
/** Rótulo de métrica: "… no período" quando o filtro traz período; senão o texto de sempre. */
const noPeriodo = (c: Ctx, txt: string) => (c.esc.comPeriodo ? `${txt} no período` : txt);
/** Variação que arredonda a 0,0% é neutra (cinza): vermelho/verde só para movimento real (|v| ≥ 0,05 p.p.). */
export const tomDe = (v: number | null): Tone =>
  v == null || Math.abs(v) < 0.05 ? "muted" : v > 0 ? "ok" : "danger";
const pctTxt = (v: number | null) => (v == null ? "—" : pct(v));

function avisosDe(c: Ctx, o: { meses?: boolean; realizado?: boolean }): string[] {
  const a = [`Dados até ${c.j.rotulos.dadosAte}.`];
  if (o.realizado) {
    if (c.esc.parcial)
      a.push(
        `O último mês (${monthName(c.j.ultimoDia.m)}) vai só até ${dd_mm(c.j)}: a comparação usa os ${c.esc.rotulos.vsBase} (${c.esc.rotulos.anterior}).`,
      );
    if (c.esc.dias.atual !== c.esc.dias.anterior)
      a.push(
        `As janelas de comparação têm ${int(c.esc.dias.atual)} e ${int(c.esc.dias.anterior)} dias (o 29/02 cai só de um lado).`,
      );
  }
  if (c.futuros) {
    if (o.meses && o.realizado)
      a.push(
        `${c.metrica === "valores" ? "O valor" : "O número"} inclui ${textoDeFuturos(c.futuros, c.metrica === "valores")}; a variação compara só o realizado até ${dd_mm(c.j)}.`,
      );
    else if (o.meses) a.push(avisoDeFuturos(c.futuros, c.metrica === "valores"));
    else if (o.realizado)
      a.push(`Não inclui ${textoDeFuturos(c.futuros, c.metrica === "valores")}.`);
  }
  return a;
}

const evidMeses = (c: Ctx) => fonteDe(ORIGEM, c.esc.rotulos.periodo, "");
const evidRealizado = (c: Ctx) =>
  fonteDe(ORIGEM, `${c.esc.rotulos.realizado} (realizado) contra ${c.esc.rotulos.anterior}`, "");
const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

/** Título que conclui (F7): sai do dado do cartão; sem sustentação o cartão fica só com o descritivo e o motivo é registrado. */
function comConclusao<T extends TipoDeTitulo>(
  card: Cartao,
  esc: Escopo,
  tipo: T,
  dados: DadosPorTipo[T] | null,
  faltou = "cartão sem dados",
): Cartao {
  if (!dados) return { ...card, conclusaoFaltou: faltou };
  // A palavra e o formato da frase seguem a métrica que o NÚMERO do cartão é (peças e pedidos nunca falam em R$).
  const r = tituloDe(tipo, dados, esc, card.metrica ?? "valores");
  // O título leva só a conclusão; o detalhe (decomposição, nomes, contas) abre a leitura do ⓘ.
  return r.modo === "conclui"
    ? {
        ...card,
        conclusao: r.texto,
        ...(r.detalhe ? { leitura: [`Detalhe: ${r.detalhe}`, ...(card.leitura ?? [])] } : {}),
      }
    : { ...card, conclusaoFaltou: r.faltou ?? faltou };
}

/** Itens (nome × valor) do 1º widget de barras/rosca do cartão e o total que ele declara (rosca: a soma das partes). */
function itensDoGrafico(
  card: Cartao,
): { itens: Array<{ nome: string; valor: number }>; total: number } | null {
  const w = card.widgets[0];
  if (w?.kind === "bar" && w.series.length === 1 && !w.stacked) {
    const k = w.series[0]!.key;
    const itens = w.data.map((d) => ({
      nome: String(d["label"]),
      valor: Number(d[k]) || 0,
    }));
    return { itens, total: w.total ?? itens.reduce((s, x) => s + x.valor, 0) };
  }
  if (w?.kind === "donut") {
    const itens = w.data.map((d) => ({ nome: d.name, valor: d.value }));
    return { itens, total: itens.reduce((s, x) => s + x.valor, 0) };
  }
  return null;
}

/** Sem período no filtro a spec leva os 12 meses de sempre; com período, o `aplicarFiltroGlobal` põe o recorte. */
const periodoDoSpec = (c: Ctx) => (c.esc.comPeriodo ? {} : { de: c.j.de, ate: c.j.ate });
function spec(
  c: Ctx,
  kind: ChartSpec["kind"],
  dims: ChartSpec["dims"],
  measures: ChartSpec["measures"],
  top?: number,
  filtros: Partial<ChartSpec["filtros"]> = {},
  comparar?: ChartSpec["comparar"],
): ChartSpec {
  return {
    kind,
    dims,
    measures,
    filtros: { ...periodoDoSpec(c), ...filtros },
    ...(top != null ? { top } : {}),
    ...(comparar ? { comparar } : {}),
  };
}

/** Um cartão que falha não derruba a aba nem some em silêncio: vira cartão sem widgets e com o aviso escrito. */
async function seguro(
  c: Ctx,
  base: Pick<Cartao, "id" | "titulo" | "tamanho" | "aplicacao">,
  fazer: () => Promise<Cartao>,
): Promise<Cartao> {
  try {
    return await fazer();
  } catch (e) {
    console.warn(`[rotinas] cartão ${base.id} falhou: ${e instanceof Error ? e.name : "erro"}`);
    c.degradada = true;
    return {
      id: base.id,
      titulo: base.titulo,
      tamanho: base.tamanho,
      aplicacao: base.aplicacao,
      widgets: [],
      evidencia: evidMeses(c),
      avisos: ["Não consegui carregar este cartão agora. Tente de novo em instantes."],
    };
  }
}

/** O filtro sem um campo (cópia). */
function omitir(f: FiltroGlobal, campo: keyof FiltroGlobal): FiltroGlobal {
  const resto = { ...f };
  delete resto[campo];
  return resto;
}

/** Cartão que nasce de uma `ChartSpec`: o MESMO motor do gráfico livre; o gráfico e a tabela por trás. */
function cartaoDeSpec(
  c: Ctx,
  o: {
    id: string;
    /** Objeto = o cartão SEGUE a métrica (a spec vem em faturamento e a medida é trocada); texto = cartão fixo em Valores. */
    titulo: string | TitulosPorMetrica;
    tamanho: Cartao["tamanho"];
    spec: ChartSpec;
    soGrafico?: boolean;
    avisosExtra?: string[];
    /** Cartão fixo (título em texto): por que ele não troca com a chave (selo da tela). */
    motivoFixo?: string;
  },
): Promise<Cartao> {
  const segue = typeof o.titulo !== "string";
  const adaptada = segue
    ? specDaMetrica(o.spec, c.metrica)
    : { spec: o.spec, metrica: "valores" as Metrica };
  const metricaDoCartao = adaptada.metrica;
  const metricaMotivo =
    metricaDoCartao === c.metrica
      ? undefined
      : segue
        ? adaptada.motivo
        : (o.motivoFixo ?? MOTIVO_SO_EM_VALOR);
  const tituloDoCartao = typeof o.titulo === "string" ? o.titulo : o.titulo[metricaDoCartao];
  const selo = {
    metrica: metricaDoCartao,
    ...(metricaMotivo ? { metricaMotivo } : {}),
  };
  // O filtro global entra aqui, num lugar só: o que `aplicarFiltroGlobal` declara é o que o `onde()` recebe.
  // Gráfico de uma dimensão clicável (ranking/rosca/curva/barras): o filtro dessa dimensão NÃO o recorta — ele mostra
  // todos os itens e destaca os selecionados (clicar liga/desliga; sem isso só restaria o item filtrado). Fica declarado.
  const propria = dimDoClique(adaptada.spec);
  const campoProprio = propria ? FILTRO_DA_DIM[propria] : null;
  const filtroDoCartao =
    campoProprio && c.esc.filtro[campoProprio]?.length
      ? omitir(c.esc.filtro, campoProprio)
      : c.esc.filtro;
  const { spec: filtrada, aplicacao: ap } = aplicarFiltroGlobal(
    adaptada.spec,
    filtroDoCartao,
    c.esc.recorte,
  );
  if (campoProprio && filtroDoCartao !== c.esc.filtro)
    ap.ignorados.push({
      campo: campoProprio,
      motivo:
        "O próprio gráfico mostra todos os itens e destaca a seleção; o filtro vale para os outros cartões.",
    });
  const aplicacao = aplicacaoDeSpec(c.esc, ap);
  const salteados = c.esc.recorte.mesesResiduais
    ? [`Considera só os meses selecionados: ${nomesDosMeses(c.esc.filtro.meses!)}.`]
    : [];
  const base = {
    id: o.id,
    titulo: tituloDoCartao,
    tamanho: o.tamanho,
    aplicacao,
  };
  return seguro(c, base, async () => {
    const v = validar(filtrada);
    if (!v.ok) throw new Error(`spec inválida: ${v.erros.join(" ")}`);
    const r = await c.fonte.grafico(v.spec);
    const w = paraWidgets(r);
    const widgets = o.soGrafico || w.grafico.kind === "table" ? [w.grafico] : [w.grafico, w.tabela];
    const leitura = analiseDe(minima([w.grafico]));
    return {
      id: o.id,
      titulo: tituloDoCartao,
      tamanho: o.tamanho,
      widgets,
      ...(leitura.length ? { leitura } : {}),
      evidencia: r.fonte,
      avisos: unicos([
        `Dados até ${c.j.rotulos.dadosAte}.`,
        ...r.avisos,
        ...(o.avisosExtra ?? []),
        ...salteados,
      ]),
      spec: v.spec,
      aplicacao,
      ...selo,
    };
  }).then((k) => (k.metrica ? k : { ...k, ...selo }));
}

function cartaoKpi(o: {
  id: string;
  titulo: string;
  value: string;
  delta?: number | null;
  deltaLabel?: string;
  sub?: string;
  /** Segunda linha de apoio, curta e própria (ex.: "No ritmo atual: …"). */
  refRotulo?: string;
  leitura?: string[];
  evidencia: string;
  avisos: string[];
  aplicacao: AplicacaoDoCartao;
  faixa?: FaixaDoKpi;
}): Cartao {
  return {
    id: o.id,
    titulo: o.titulo,
    tamanho: "kpi",
    widgets: [
      {
        kind: "kpi",
        title: o.titulo,
        value: o.value,
        ...(o.delta !== undefined ? { delta: o.delta } : {}),
        ...(o.deltaLabel ? { deltaLabel: o.deltaLabel } : {}),
        ...(o.sub ? { sub: o.sub } : {}),
        ...(o.refRotulo ? { refRotulo: o.refRotulo } : {}),
        ...(o.faixa ? { faixa: o.faixa } : {}),
      },
    ],
    ...(o.leitura?.length ? { leitura: o.leitura } : {}),
    evidencia: o.evidencia,
    avisos: o.avisos,
    aplicacao: o.aplicacao,
  };
}

/** A janela própria das lentes de "agir agora" (R3): não acompanha o período do filtro. */
const janelaDasLentes = (c: Ctx) =>
  `últimos ${MESES_DA_SERIE_AGIR_AGORA} meses até ${c.j.rotulos.dadosAte}`;
/** Aviso escrito dos cartões de janela fixa quando o filtro traz período (sem período, a janela de sempre fala por si). */
const avisoDeJanelaFixa = (c: Ctx, janela: string) =>
  c.esc.comPeriodo ? [`Não afetado pelo período: ${janela}.`] : [];

function cartaoDeDescoberta(id: string, d: Descoberta, c: Ctx): Cartao {
  const fixa = LENTES_DE_JANELA_FIXA.includes(d.lente);
  const janela = janelaDasLentes(c);
  return {
    id,
    titulo: d.titulo,
    tamanho: "medio",
    widgets: d.widgets,
    leitura: d.leitura,
    evidencia: d.evidencia,
    avisos: [`Dados até ${c.j.rotulos.dadosAte}.`, ...(fixa ? avisoDeJanelaFixa(c, janela) : [])],
    ...(d.acao ? { spec: d.acao.spec } : {}),
    descoberta: d,
    aplicacao: fixa ? aplicacaoJanelaFixa(c.esc, janela) : aplicacaoRecorte(c.esc),
  };
}

/** O que as lentes recebem: dimensões do filtro global e o recorte; os meses salteados NÃO vão (R5). */
function specDasLentes(c: Ctx, base: ChartSpec): ChartSpec {
  const { spec: s } = aplicarFiltroGlobal(base, c.esc.filtro, c.esc.recorte);
  const { meses: _meses, ...resto } = s.filtros;
  void _meses;
  return { ...s, filtros: resto };
}

/* ── Tabela com variação (indústrias, produtos) ───────────────────────────────────────────────────────────────────── */

function widgetDeTabela(
  c: Ctx,
  titulo: string,
  t: TabelaComVariacao,
  tipo: "industria" | "produto" | "vendedor",
  m: Metrica = "valores",
): Widget {
  const num = (v: number) => numeroNaMetrica(m, v);
  // Pedido não se soma entre produtos: o total é o de pedidos DISTINTOS e a participação é "% dos pedidos que têm o produto".
  const pedidoPorProduto = m === "pedidos" && tipo === "produto";
  const cols = [
    // Produto: o CÓDIGO é o identificador (o nome se repete), então tem coluna própria, antes do nome.
    ...(tipo === "produto" ? [{ label: "Código" }] : []),
    {
      label: tipo === "industria" ? "Indústria" : tipo === "vendedor" ? "Vendedor" : "Produto",
    },
    ...(tipo === "produto" ? [{ label: "Indústria" }] : []),
    { label: NOME_DA_METRICA[m], num: true },
    { label: cap(c.esc.rotulos.vsBase), num: true },
    { label: "Variação", num: true },
    { label: pedidoPorProduto ? "% dos pedidos" : "Participação", num: true },
  ];
  const rows = t.linhas.map((x) => {
    const v = variacaoPct(x.atual, x.anterior);
    // Produto: `x.l` já é "<código> · <nome>" (o código vem primeiro; a indústria tem coluna própria).
    const nome = tipo === "industria" ? `${x.l}${x.ativa ? "" : " (inativa)"}` : x.l;
    const partes = tipo === "produto" ? separarRotuloProduto(x.l) : null;
    return [
      ...(partes ? [partes.codigo] : []),
      partes ? partes.nome || partes.codigo : nome,
      ...(tipo === "produto" ? [x.industria ?? "—"] : []),
      num(x.atual),
      num(x.anterior),
      { v: pctTxt(v), tone: tomDe(v) },
      t.totalAtual ? pct((x.atual / t.totalAtual) * 100, false) : "—",
    ];
  });
  const vt = variacaoPct(t.totalAtual, t.totalAnterior);
  return {
    kind: "table",
    title: titulo,
    cols,
    rows,
    total: [
      "TOTAL",
      ...(tipo === "produto" ? ["", ""] : []),
      num(t.totalAtual),
      num(t.totalAnterior),
      pctTxt(vt),
      "",
    ],
    footnote: `${evidRealizado(c)} ${avisosDe(c, { realizado: true }).join(" ")}${
      pedidoPorProduto
        ? " Um pedido com vários produtos conta em cada um deles: as linhas não somam o total, que é de pedidos distintos."
        : ""
    }`,
    wide: true,
  };
}

function leituraDaTabela(
  t: TabelaComVariacao,
  itens: string,
  rotuloBase: string,
  m: Metrica = "valores",
  /** Pedidos por produto: as linhas não somam o total, então "as N maiores somam X%" seria falso (e passaria de 100%). */
  semConcentracao = false,
): string[] {
  return analiseNumerica({
    comparacao: {
      medida: NOME_DA_METRICA[m],
      fmt: FMT_DA_METRICA[m],
      valor: t.totalAtual,
      base: t.totalAnterior,
      rotuloBase,
    },
    ...(semConcentracao
      ? {}
      : {
          concentracao: {
            fmt: FMT_DA_METRICA[m],
            itens,
            categorias: t.linhas.map((x) => ({ nome: x.l, valor: x.atual })),
            total: t.totalAtual,
          },
        }),
  });
}

/* ── Contexto, KPIs e metas compartilhados ────────────────────────────────────────────────────────────────────────── */

async function contextoDe(
  fonte: FonteDeRotinas,
  filtro: FiltroGlobal,
  metrica: Metrica,
): Promise<Ctx | null> {
  const k = await fonte.contexto();
  if (!k.ultimoDia) return null;
  const j = janelasDe(k.ultimoDia, k.hoje);
  const esc = escopoDe(filtro, j);
  const c: Ctx = {
    fonte,
    j,
    esc,
    futuros: null,
    pronto: Promise.resolve(),
    degradada: false,
    metrica,
  };
  // Recorte sem nenhum dia realizado: nada a consultar (quem chama devolve a aba desligada).
  if (esc.vazio) return c;
  // O aviso de pedido futuro olha o MESMO recorte e os MESMOS filtros do resto da aba.
  const { spec: fx } = aplicarFiltroGlobal(
    {
      kind: "table",
      dims: [],
      measures: ["faturamento"],
      filtros: periodoDoSpec(c),
    },
    filtro,
    esc.recorte,
  );
  c.pronto = fonte.futuros(fx.filtros.de ?? j.de, fx.filtros.ate ?? j.ate, fx.filtros).then((f) => {
    c.futuros = f;
  });
  // Sem ninguém esperando ainda, uma falha não pode virar rejeição solta.
  c.pronto.catch(() => undefined);
  return c;
}

/** Ano das metas (R4) e quantos meses dele estão fechados: o ano principal do filtro, ou o do "dados até". */
function metaDe(c: Pick<Ctx, "j" | "esc">) {
  const ano = c.esc.anoDasMetas;
  const atual = ano >= c.j.ano;
  return {
    ano,
    fechados: atual ? c.j.mesesFechados : 12,
    /** Último mês com realizado e se ele ainda está aberto. */
    ate: atual ? c.j.ultimoDia.m : 12,
    aberto: atual && c.j.parcial,
  };
}

function textoDeMesesFechados(c: Ctx): string {
  const n = metaDe(c).fechados;
  if (c.esc.filtro.meses?.length) return nomesDosMeses(c.esc.filtro.meses.filter((m) => m <= n));
  return n === 1 ? `${monthName(1)}` : `${monthName(1)}–${monthName(n)}`;
}

/**
 * Série dos últimos 12 fechamentos que calibra a faixa de um KPI. `null` = o KPI fica sem faixa de cor, e `aviso` diz por quê
 * (escopo fora do que a faixa cobre, fonte sem série ou falha ao ler): nenhum silêncio, e a falha NUNCA derruba o cartão.
 */
async function serieDaFaixa(
  c: Ctx,
  indicador: IndicadorComSerie,
): Promise<{ serie: number[] | null; aviso?: string }> {
  const e = escopoDaFaixa(indicador, c.esc);
  if (!e.aplica) return { serie: null, aviso: e.motivo };
  if (!c.fonte.serieDeFaixa) return { serie: null };
  try {
    return { serie: await c.fonte.serieDeFaixa(indicador, c.j, c.esc) };
  } catch (err) {
    console.warn(`[rotinas] faixa falhou: ${err instanceof Error ? err.name : "erro"}`);
    c.degradada = true;
    return {
      serie: null,
      aviso: "Não foi possível ler o histórico agora; os cortes de cor ficam provisórios.",
    };
  }
}

/**
 * Projeção da meta (F6): lê o perfil diário SÓ quando há mês aberto do ano das metas e calcula (`projecao.ts`, puro). Falha ao
 * ler o perfil nunca derruba o cartão: segue sem perfil e o aviso diz por quê. `m` é o `calcularMetas` SEM filtro de meses.
 */
async function calcularProjecao(
  c: Ctx,
  m: ResultadoDeMetas,
  mc: ReturnType<typeof metaDe>,
): Promise<{ p: ProjecaoDaMeta; aviso?: string }> {
  const aberto = mc.aberto && mc.ano === c.j.ano;
  let linhas: LinhaDiaria[] | null = null;
  let aviso: string | undefined;
  if (aberto && c.fonte.serieDiariaDaProjecao) {
    try {
      linhas = await c.fonte.serieDiariaDaProjecao(
        c.j,
        m.porIndustria.map((x) => x.id),
      );
    } catch (err) {
      console.warn(
        `[rotinas] perfil da projeção falhou: ${err instanceof Error ? err.name : "erro"}`,
      );
      c.degradada = true;
      aviso = "Sem perfil do mês: não consegui ler o histórico diário agora.";
    }
  }
  const p = projetarMeta({
    m,
    ano: mc.ano,
    fechados: mc.fechados,
    mesAberto: aberto ? c.j.ultimoDia.m : null,
    dia: c.j.ultimoDia.d,
    linhas,
  });
  return { p, ...(aviso ? { aviso } : {}) };
}

/* ── 0) Hoje (Aba Persuasiva de Ação) ───────────────────────────────────────────────────────────────────────────── */

async function hoje(c: Ctx): Promise<Rotina> {
  const { fonte, j } = c;
  const esc = c.esc;
  // A meta da Hoje é SEMPRE a do mês aberto ("dados até"): ano e meses do filtro global não a movem (só as dimensões).
  const escMeta: Escopo = {
    ...esc,
    filtro: omitir(omitir(esc.filtro, "anos"), "meses"),
    anoDasMetas: j.ano,
  };
  const mc = metaDe({ j, esc: escMeta });

  const [resMes, metas, listaSemResult] = await Promise.all([
    fonte.resumoDoMes
      ? fonte.resumoDoMes(j, esc, c.metrica)
      : fonte.resumo(j, esc, c.metrica).then((r) => ({
          fatAtual: r.fatA,
          fatAnterior: r.fatP,
          cliAtual: r.cliA,
          cliAnterior: r.cliP,
          pedAtual: r.pedA,
          pedAnterior: r.pedP,
          ...(r.qtdA != null && r.qtdP != null ? { qtdAtual: r.qtdA, qtdAnterior: r.qtdP } : {}),
        })),
    fonte.metas(j, escMeta),
    fonte.listaClientesSemComprar
      ? fonte
          .listaClientesSemComprar(j, 15, esc)
          .then((dados) => ({ dados, erro: undefined as string | undefined }))
          .catch((err) => {
            console.warn(
              `[rotinas] listaClientesSemComprar falhou: ${err instanceof Error ? err.name : "erro"}`,
            );
            c.degradada = true;
            return {
              dados: null,
              erro: "Não consegui carregar a lista de clientes sem comprar agora.",
            };
          })
      : Promise.resolve({
          dados: { itens: [], totalClientes: 0, valorTotal12m: 0 },
          erro: undefined as string | undefined,
        }),
  ]);

  const erroListaSem = listaSemResult.erro;
  const listaSem = listaSemResult.dados ?? {
    itens: [],
    totalClientes: 0,
    valorTotal12m: 0,
  };

  const mesAberto = j.ultimoDia.m;
  const nomeMesAberto = monthName(mesAberto);
  // Consistência com a aba Metas (F5 P-9): o mês do "dados até" só é "aberto" se o dado para antes do último dia dele;
  // com o dado até o último dia a aba Metas já o conta entre os meses FECHADOS, e a Hoje diz o mesmo.
  const estadoDoMes = j.parcial ? "mês aberto" : "mês fechado";
  const rotuloEstadoDoMes = j.parcial ? "Mês aberto" : "Mês fechado";
  const m = metas.temMetas ? calcularMetas(metas, mc.ano, mc.fechados) : null;
  const rotuloJanelaMes = `mês de ${nomeMesAberto}/${j.ultimoDia.y}`;
  const apMesAberto = aplicacaoJanelaFixa(esc, rotuloJanelaMes);
  const apMet = aplicacaoMetasDoMesAberto(esc, rotuloJanelaMes);
  const apJan12 = aplicacaoJanelaFixa(esc, "12 meses até " + j.rotulos.dadosAte);

  const p2 = (n: number) => String(n).padStart(2, "0");
  const rotuloAtual = `01/${p2(mesAberto)} a ${brData(j.ultimoDia)}`;
  const rotuloAnt = `01/${p2(mesAberto)} a ${brData(umAnoAntes(j.ultimoDia))}`;
  const rotuloBaseCurta = `mesmo dia de ${j.ultimoDia.y - 1}`;
  const ev = fonteDe(ORIGEM, rotuloAtual, rotuloAnt);

  const dFatMes = variacaoPct(resMes.fatAtual, resMes.fatAnterior);
  const dCliMes = variacaoPct(resMes.cliAtual, resMes.cliAnterior);
  const ticketAtualMes =
    resMes.pedAtual > 0 ? Math.round((resMes.fatAtual / resMes.pedAtual) * 100) / 100 : 0;
  const ticketAntMes =
    resMes.pedAnterior > 0 ? Math.round((resMes.fatAnterior / resMes.pedAnterior) * 100) / 100 : 0;
  const dTicketMes = variacaoPct(ticketAtualMes, ticketAntMes);

  // Metas do mês aberto
  const mesMeta = m?.porMes.find((x) => x.mes === mesAberto);
  const metaMesAberto = mesMeta?.meta ?? 0;
  const realMesAberto = mesMeta?.realizado ?? 0;
  const pctMesAberto = metaMesAberto > 0 ? (realMesAberto / metaMesAberto) * 100 : null;

  // 1. Ritmo histórico diário da meta (projecao.ts)
  let erroSerieDiaria: string | undefined;
  let linhasDiarias: LinhaDiaria[] = [];
  if (fonte.serieDiariaDaProjecao && m?.porIndustria.length) {
    try {
      linhasDiarias = await fonte.serieDiariaDaProjecao(
        j,
        m.porIndustria.map((x) => x.id),
      );
    } catch (err) {
      console.warn(
        `[rotinas] serieDiariaDaProjecao falhou: ${err instanceof Error ? err.name : "erro"}`,
      );
      c.degradada = true;
      erroSerieDiaria = "Não consegui carregar a série diária do mês agora.";
    }
  }

  const diasMesAberto = diasNoMes(j.ultimoDia.y, mesAberto);
  const diaMaxReal = j.parcial ? j.ultimoDia.d : diasMesAberto;
  const abertoYm: Ym = j.ultimoDia.y * 12 + mesAberto - 1;
  const metaDoMes = metaMesAberto;

  const acum = linhasDiarias.length ? acumuladosPorMes(linhasDiarias) : new Map<Ym, number[]>();
  const realizadoDoAberto = acum.get(abertoYm)?.[diaMaxReal - 1] ?? realMesAberto;
  const fracoesHoje = fracoesDoPerfil(acum, abertoYm, diaMaxReal);

  const projMes = projetarMes({
    ano: j.ultimoDia.y,
    mes: mesAberto,
    dia: diaMaxReal,
    realizado: Math.round(realizadoDoAberto * 100) / 100,
    fracoes: fracoesHoje,
    meta: metaDoMes > 0 ? metaDoMes : null,
  });

  const podeDesenharRitmo =
    projMes.tipo === "projetada" && metaDoMes > 0 && diaMaxReal >= DIA_MINIMO_DA_PROJECAO;

  let leituraRitmoKpi: string | undefined;
  let refRotuloRitmoKpi: string | undefined;
  if (podeDesenharRitmo && fracoesHoje.length) {
    const medHoje = mediana(fracoesHoje);
    const minHoje = Math.min(...fracoesHoje);
    const maxHoje = Math.max(...fracoesHoje);
    const metaPerfilHoje = Math.round(medHoje * metaDoMes * 100) / 100;
    const metaMinHoje = Math.round(minHoje * metaDoMes * 100) / 100;
    const metaMaxHoje = Math.round(maxHoje * metaDoMes * 100) / 100;
    leituraRitmoKpi = `${brl(realMesAberto)} até o dia ${diaMaxReal}; ritmo histórico para esta data: ${brl(metaPerfilHoje)} (faixa mín ${brl(metaMinHoje)} a máx ${brl(metaMaxHoje)}).`;
    refRotuloRitmoKpi = `Ritmo histórico: ${brlShort(metaPerfilHoje)}\n(faixa ${brlShort(metaMinHoje)} a ${brlShort(metaMaxHoje)})`;
  } else if (metaDoMes > 0) {
    if (
      projMes.tipo === "aritmetica" &&
      projMes.falta != null &&
      projMes.falta > 0 &&
      projMes.porDiaUtil != null
    ) {
      leituraRitmoKpi = `Faltam ${brl(projMes.falta)}; ${brl(projMes.porDiaUtil)} por dia útil nos ${projMes.diasUteis} dias úteis restantes.`;
      refRotuloRitmoKpi = `Faltam ${brlShort(projMes.falta)} (${brlShort(projMes.porDiaUtil)}/dia)`;
    } else {
      leituraRitmoKpi = `${brl(realMesAberto)} realizados de ${brl(metaMesAberto)} (meta atingida).`;
    }
  }

  // 2. Manchete operacional do dia (Ação primeiro, vendas e meta enxutos, critério no tooltip)
  const bullets: string[] = [];

  // (a) Primeiro a AÇÃO com destaque visual e âncora para a tabela "Quem parou de comprar"
  if (!erroListaSem) {
    if (listaSem.totalClientes > 0) {
      bullets.push(
        `${int(listaSem.totalClientes)} clientes ativos sem comprar há 90 dias ou mais; histórico de ${brl(listaSem.valorTotal12m)} nos 12 meses.`,
      );
    } else {
      bullets.push("Nenhum cliente ativo sem compras há 90 dias ou mais no recorte.");
    }
  }

  // (b) Linha de vendas do mês (enxuta)
  const varTexto = dFatMes != null ? pct(dFatMes, true) : "sem base";
  bullets.push(
    `Vendas de ${nomeMesAberto}: ${brl(resMes.fatAtual)} faturados até o dia ${j.ultimoDia.d} (${varTexto} vs. ${rotuloBaseCurta}).`,
  );

  // (c) Linha da meta do mês (enxuta)
  if (pctMesAberto != null && metaMesAberto > 0) {
    const diff = Math.round((realMesAberto - metaMesAberto) * 100) / 100;
    bullets.push(
      `Meta de ${nomeMesAberto}: ${pct(pctMesAberto, false)} atingido (${brl(realMesAberto)} de ${brl(metaMesAberto)}; ${diff >= 0 ? `${brl(diff)} acima` : `faltam ${brl(-diff)}`}).`,
    );
  }

  // (d) Mover "Critério da meta" para o Fonte/tooltip (avisos do cartão)
  const avisosManchete: string[] = [`Dados até ${j.rotulos.dadosAte}.`];
  if (
    pctMesAberto != null &&
    metaMesAberto > 0 &&
    Math.abs(realMesAberto - resMes.fatAtual) >= 0.01
  ) {
    const dif = Math.round(Math.abs(realMesAberto - resMes.fatAtual) * 100) / 100;
    avisosManchete.push(
      `Critério da meta: considera exclusivamente indústrias ativas com meta cadastrada e inclui pedidos do mês (diferença de ${brl(dif)} em relação aos ${brl(resMes.fatAtual)} faturados até o dia ${j.ultimoDia.d}).`,
    );
  }

  const manchete: Widget = {
    kind: "summary",
    title: `Síntese operacional do dia (${nomeMesAberto}/${j.ultimoDia.y})`,
    lines: [
      { label: "Horizonte", value: `${rotuloEstadoDoMes} (${rotuloAtual})` },
      { label: "Dados até", value: j.rotulos.dadosAte },
    ],
    bullets,
  };

  // 3. Vitais do MÊS (horizonte = mês aberto; sem repetir KPIs de 12 meses)
  // KPI 1: Meta do mês aberto (neutro: sem faixa 80/100, com leitura do ritmo histórico e denominador escrito)
  const kpiMeta = cartaoKpi({
    id: "hoje.kpi_meta",
    titulo: `Meta de ${nomeMesAberto}`,
    value: pctMesAberto != null ? pct(pctMesAberto, false) : "—",
    sub:
      metaMesAberto > 0
        ? `Realizado ${brlShort(realMesAberto)} ÷ Meta ${brlShort(metaMesAberto)}`
        : `Sem meta cadastrada no ${estadoDoMes}`,
    ...(refRotuloRitmoKpi ? { refRotulo: refRotuloRitmoKpi } : {}),
    ...(leituraRitmoKpi ? { leitura: [leituraRitmoKpi] } : {}),
    evidencia: fonteDe(ORIGEM_METAS, `${rotuloEstadoDoMes} de ${mc.ano}`, ""),
    avisos: [
      `Dados até ${j.rotulos.dadosAte}.`,
      `Atingimento apurado para o mês de ${nomeMesAberto}/${j.ultimoDia.y}.`,
    ],
    aplicacao: apMet,
  });

  // KPI 2: Vendas do mês aberto contra o mesmo dia do ano anterior — SEGUE a métrica (valores, peças ou pedidos).
  const parDaMetrica = (m: Metrica): [number, number] | null =>
    m === "valores"
      ? [resMes.fatAtual, resMes.fatAnterior]
      : m === "pecas"
        ? resMes.qtdAtual != null && resMes.qtdAnterior != null
          ? [resMes.qtdAtual, resMes.qtdAnterior]
          : null
        : [resMes.pedAtual, resMes.pedAnterior];
  // Fonte que não trouxe a métrica pedida: o cartão fica em valores e diz por quê (nunca número trocado em silêncio).
  const mVendas: Metrica = parDaMetrica(c.metrica) ? c.metrica : "valores";
  const [vendasAtual, vendasAnterior] = parDaMetrica(mVendas)!;
  const dVendasMes = mVendas === "valores" ? dFatMes : variacaoPct(vendasAtual, vendasAnterior);
  const kpiVendas: Cartao = {
    ...cartaoKpi({
      id: "hoje.kpi_vendas",
      titulo:
        mVendas === "valores"
          ? `Vendas em ${nomeMesAberto}`
          : `${NOME_DA_METRICA[mVendas]} em ${nomeMesAberto}`,
      value: curtoNaMetrica(mVendas, vendasAtual),
      delta: dVendasMes,
      deltaLabel: "vs. ano anterior",
      sub: `Realizado: ${numeroNaMetrica(mVendas, vendasAtual)} contra ${numeroNaMetrica(mVendas, vendasAnterior)} (${rotuloAnt})`,
      refRotulo: rotuloBaseCurta,
      evidencia: ev,
      avisos: [
        `Dados até ${j.rotulos.dadosAte}.`,
        mVendas === "valores"
          ? `Vendas realizadas de ${rotuloAtual} comparadas com ${rotuloAnt}.`
          : mVendas === "pecas"
            ? `Peças pedidas nas vendas realizadas de ${rotuloAtual} comparadas com ${rotuloAnt}.`
            : `Pedidos de venda realizados de ${rotuloAtual} comparados com ${rotuloAnt}.`,
      ],
      aplicacao: apMesAberto,
    }),
    metrica: mVendas,
    ...(mVendas !== c.metrica ? { metricaMotivo: "a fonte não trouxe esta métrica" } : {}),
  };

  // KPI 3: Clientes que compraram no mês
  const kpiCobertura = cartaoKpi({
    id: "hoje.kpi_cobertura",
    titulo: "Clientes que compraram",
    value: int(resMes.cliAtual),
    delta: dCliMes,
    deltaLabel: "vs. ano anterior",
    sub: `Base anterior: ${int(resMes.cliAnterior)} clientes (${rotuloAnt})`,
    refRotulo: rotuloBaseCurta,
    evidencia: ev,
    avisos: [
      `Dados até ${j.rotulos.dadosAte}.`,
      `Clientes distintos com pelo menos 1 pedido de venda (P ou F) de ${rotuloAtual}; conta todos os clientes, ativos ou não no cadastro.`,
    ],
    aplicacao: apMesAberto,
  });

  // KPI 4: Ticket médio do mês
  const kpiTicket = cartaoKpi({
    id: "hoje.kpi_ticket",
    titulo: `Ticket médio em ${nomeMesAberto}`,
    value: brl(ticketAtualMes),
    delta: dTicketMes,
    deltaLabel: "vs. ano anterior",
    sub: `Faturamento (${brlShort(resMes.fatAtual)}) ÷ ${int(resMes.pedAtual)} pedidos (base: ${brl(ticketAntMes)})`,
    refRotulo: rotuloBaseCurta,
    evidencia: ev,
    avisos: [
      `Dados até ${j.rotulos.dadosAte}.`,
      `Razão entre o faturamento e a quantidade de pedidos realizados em ${nomeMesAberto}/${j.ultimoDia.y}.`,
    ],
    aplicacao: apMesAberto,
  });

  // 4. Gráfico de corrida do mês contra o ritmo da meta
  const pontosCorrida: Record<string, number | string | null>[] = [];
  const seriesCorrida: Series[] = [{ key: "realizado", name: "Realizado acumulado", tone: "cyan" }];

  if (podeDesenharRitmo) {
    seriesCorrida.push(
      {
        key: "metaPerfil",
        name: "Ritmo histórico (mediana)",
        tone: "teal",
        dashed: true,
      },
      {
        key: "metaMin",
        name: "Piso histórico (mín)",
        tone: "muted",
        dashed: true,
      },
      {
        key: "metaMax",
        name: "Teto histórico (máx)",
        tone: "muted",
        dashed: true,
      },
    );
  }

  for (let d = 1; d <= diasMesAberto; d++) {
    const acDia = acum.get(abertoYm)?.[d - 1];
    const valorRealizado =
      d <= diaMaxReal
        ? acDia != null
          ? Math.round(acDia * 100) / 100
          : d === diaMaxReal
            ? Math.round(realizadoDoAberto * 100) / 100
            : null
        : null;

    const ponto: Record<string, number | string | null> = {
      label: `Dia ${d}`,
      realizado: valorRealizado,
    };

    if (podeDesenharRitmo) {
      const fracsD = fracoesDoPerfil(acum, abertoYm, d);
      if (fracsD.length) {
        const medD = mediana(fracsD);
        const minD = Math.min(...fracsD);
        const maxD = Math.max(...fracsD);
        ponto["metaPerfil"] = Math.round(medD * metaDoMes * 100) / 100;
        ponto["metaMin"] = Math.round(minD * metaDoMes * 100) / 100;
        ponto["metaMax"] = Math.round(maxD * metaDoMes * 100) / 100;
      } else {
        ponto["metaPerfil"] = null;
        ponto["metaMin"] = null;
        ponto["metaMax"] = null;
      }
    }

    pontosCorrida.push(ponto);
  }

  const leituraCorrida: string[] = [];
  const avisosCorrida: string[] = [`Dados até ${j.rotulos.dadosAte}.`];
  if (erroSerieDiaria) {
    avisosCorrida.push(erroSerieDiaria);
  }

  if (podeDesenharRitmo && projMes.tipo === "projetada") {
    leituraCorrida.push(
      `Ritmo histórico: mediana das frações acumuladas até o dia em ${projMes.nPerfil} meses fechados anteriores aplicada à meta de ${brl(metaDoMes)}. A faixa vai do piso histórico (mín) ao teto histórico (máx).`,
    );
    avisosCorrida.push(
      `Ritmo histórico: mediana das frações acumuladas nos 12 meses fechados anteriores aplicadas à meta mensal (${brl(metaDoMes)}).`,
    );
  } else {
    if (metaDoMes > 0) {
      if (
        projMes.tipo === "aritmetica" &&
        projMes.falta != null &&
        projMes.falta > 0 &&
        projMes.porDiaUtil != null
      ) {
        avisosCorrida.push(
          `Faltam ${brl(projMes.falta)} para a meta do mês (${brl(projMes.porDiaUtil)} por dia útil nos ${projMes.diasUteis} dias úteis restantes).`,
        );
      } else {
        avisosCorrida.push(`A meta do mês (${brl(metaDoMes)}) já foi atingida no acumulado.`);
      }
    } else {
      avisosCorrida.push(`Sem meta cadastrada no ${estadoDoMes}.`);
    }
  }

  const corridaWidget: Widget = {
    kind: "line",
    title: podeDesenharRitmo
      ? `Corrida diária de ${nomeMesAberto}/${j.ultimoDia.y} contra o ritmo histórico da meta`
      : `Acumulado diário de ${nomeMesAberto}/${j.ultimoDia.y}`,
    data: pontosCorrida,
    series: seriesCorrida,
    fmt: "brl",
  };

  // 5. Tabela "Quem parou de comprar"
  const avisosQuemParou: string[] = [`Dados até ${j.rotulos.dadosAte}.`];
  if (erroListaSem) {
    avisosQuemParou.push(erroListaSem);
  }
  avisosQuemParou.push(
    `Janela fixa de 12 meses até ${j.rotulos.dadosAte}.`,
    "Apenas clientes ativos e indústrias ativas.",
    `Critério: clientes com status ativo na carteira cujo pedido mais recente (P ou F) ocorreu há 90 dias ou mais em relação a ${j.rotulos.dadosAte}.`,
  );

  // Telefones: UMA consulta em lote pelos ids da página; só a camada de apresentação — a lista e os números não mudam.
  const leituraContato: LeituraDeContato =
    fonte.contatoDosClientes && listaSem.itens.length > 0
      ? await fonte.contatoDosClientes(listaSem.itens.map((i) => i.cliente_id)).catch((err) => {
          console.warn(
            `[rotinas] contatoDosClientes falhou: ${err instanceof Error ? err.name : "erro"}`,
          );
          c.degradada = true;
          return { estado: "indisponivel" } as LeituraDeContato;
        })
      : { estado: "indisponivel" };
  if (
    fonte.contatoDosClientes &&
    listaSem.itens.length > 0 &&
    leituraContato.estado === "indisponivel"
  )
    avisosQuemParou.push(
      "Telefones dos clientes indisponíveis neste ambiente: os botões Ligar e WhatsApp ficam desligados.",
    );

  const quemParouWidget: Widget = {
    kind: "clientes_sem_comprar",
    title: "Quem parou de comprar (90+ dias sem pedido)",
    itens:
      leituraContato.estado === "ok"
        ? listaSem.itens.map((i) => ({
            ...i,
            ligar: leituraContato.porId[i.cliente_id]?.ligar ?? null,
            whats: leituraContato.porId[i.cliente_id]?.whats ?? null,
          }))
        : listaSem.itens,
    totalClientes: listaSem.totalClientes,
    valorTotal12m: listaSem.valorTotal12m,
    ...(fonte.contatoDosClientes && listaSem.itens.length > 0
      ? { contato: leituraContato.estado }
      : {}),
  };

  return {
    id: "hoje",
    titulo: TITULOS.hoje,
    metrica: {
      rotulo: `Vendas em ${nomeMesAberto}`,
      valor: brlShort(resMes.fatAtual),
    },
    ativa: true,
    cartoes: [
      {
        id: "hoje.manchete",
        titulo: "Manchete operacional",
        tamanho: "grande",
        widgets: [manchete],
        evidencia: ev,
        avisos: avisosManchete,
        aplicacao: apMesAberto,
      },
      kpiMeta,
      kpiVendas,
      kpiCobertura,
      kpiTicket,
      {
        id: "hoje.corrida_meta",
        titulo: "Corrida do mês contra a meta",
        tamanho: "grande",
        widgets: [corridaWidget],
        leitura: leituraCorrida.length ? leituraCorrida : undefined,
        evidencia: fonteDe(ORIGEM_METAS, `${rotuloEstadoDoMes} de ${mc.ano}`, ""),
        avisos: avisosCorrida,
        aplicacao: apMet,
      },
      {
        id: "hoje.quem_parou_de_comprar",
        titulo: "Quem parou de comprar",
        tamanho: "grande",
        widgets: [quemParouWidget],
        evidencia: fonteDe(ORIGEM, `12 meses até ${j.rotulos.dadosAte}`, ""),
        avisos: avisosQuemParou,
        aplicacao: apJan12,
      },
    ],
  };
}

/* ── 1) Visão geral ───────────────────────────────────────────────────────────────────────────────────────────────── */

async function visaoGeral(c: Ctx): Promise<Rotina> {
  const { fonte, j, esc } = c;
  const base = spec(c, "line", ["mes"], ["faturamento"]);
  const salteados = !!esc.recorte.mesesResiduais;
  const [res, serie, metas, descobertas, faixaVar, faixaMeta, , ...cartoesDeSpec] =
    await Promise.all([
      fonte.resumo(j, esc, c.metrica),
      fonte.serieMensal(j, esc, c.metrica),
      fonte.metas(j, esc),
      // R5: com meses salteados só as lentes de janela própria rodam; as de comparação pedem série contínua.
      fonte
        .descobertas(
          specDasLentes(c, base),
          salteados ? (LENTES_DE_JANELA_FIXA as LenteDaRotina[]) : undefined,
        )
        .catch((e: unknown) => {
          console.warn(`[rotinas] descobertas falhou: ${e instanceof Error ? e.name : "erro"}`);
          c.degradada = true;
          return [] as Descoberta[];
        }),
      serieDaFaixa(c, "variacao"),
      serieDaFaixa(c, "atingimento_meta"),
      c.pronto,
      cartaoDeSpec(c, {
        id: "visao_geral.clientes_top",
        titulo: {
          valores: "Maiores clientes",
          pecas: "Clientes com mais peças",
          pedidos: "Clientes com mais pedidos",
        },
        tamanho: "medio",
        spec: spec(c, "hbar", ["cliente"], ["faturamento"], 10),
      }),
      cartaoDeSpec(c, {
        id: "visao_geral.industrias_participacao",
        titulo: {
          valores: "Participação por indústria",
          pecas: "Participação por indústria (peças)",
          pedidos: "Pedidos por indústria",
        },
        tamanho: "medio",
        spec: spec(c, "donut", ["industria"], ["faturamento"], 8),
      }),
      cartaoDeSpec(c, {
        id: "visao_geral.uf",
        titulo: {
          valores: "Faturamento por UF",
          pecas: "Peças por UF",
          pedidos: "Pedidos por UF",
        },
        tamanho: "medio",
        spec: spec(c, "hbar", ["uf"], ["faturamento"], 10),
      }),
      cartaoDeSpec(c, {
        id: "visao_geral.produtos_top",
        titulo: {
          valores: "Produtos mais vendidos",
          pecas: "Produtos com mais peças",
          pedidos: "Produtos em mais pedidos",
        },
        tamanho: "medio",
        spec: spec(c, "hbar", ["produto"], ["faturamento"], 10),
      }),
    ]);

  const comp = (
    medida: string,
    valor: number,
    anterior: number,
    rotulo: string,
    fmt: "brl" | "num",
  ) =>
    analiseNumerica({
      comparacao: { medida, fmt, valor, base: anterior, rotuloBase: rotulo },
    });
  const avM = avisosDe(c, { meses: true, realizado: true });
  const baseTxt = `os ${esc.rotulos.baseCurta}`;
  const apRecorte = aplicacaoRecorte(esc);
  const janela28 = `28 dias: ${j.rotulos.s28}`;
  const apJanela28 = aplicacaoJanelaFixa(esc, janela28);

  // Os dois KPIs de vendas SEGUEM a métrica: o número vem pronto do servidor (valor, peças ou pedidos da mesma janela).
  const kpiNaMetrica = (): {
    m: Metrica;
    M: number;
    A: number;
    P: number;
    s28: number;
    s28P: number;
  } => {
    const m = c.metrica;
    if (m === "pecas" && res.qtdM != null)
      return {
        m,
        M: res.qtdM,
        A: res.qtdA!,
        P: res.qtdP!,
        s28: res.qtd28!,
        s28P: res.qtd28P!,
      };
    if (m === "pedidos" && res.ped28 != null)
      return {
        m,
        M: res.pedM,
        A: res.pedA,
        P: res.pedP,
        s28: res.ped28,
        s28P: res.ped28P!,
      };
    return {
      m: "valores",
      M: res.fatM,
      A: res.fatA,
      P: res.fatP,
      s28: res.fat28,
      s28P: res.fat28P,
    };
  };
  const kv = kpiNaMetrica();
  const seloKpi = {
    metrica: kv.m,
    ...(kv.m !== c.metrica ? { metricaMotivo: "a fonte não trouxe esta métrica" } : {}),
  };
  const dFat = variacaoPct(kv.A, kv.P);
  const kpiFat: Cartao = {
    ...cartaoKpi({
      id: "visao_geral.faturamento_12m",
      titulo: `${NOME_DA_METRICA[kv.m]} — ${esc.rotulos.curto}`,
      value: curtoNaMetrica(kv.m, kv.M),
      delta: dFat,
      deltaLabel: `vs. ${esc.rotulos.vsBase}`,
      sub: `${numeroNaMetrica(kv.m, kv.M)} • ${esc.rotulos.periodo}. Variação sobre o realizado ${esc.rotulos.ate}: ${numeroNaMetrica(kv.m, kv.A)} contra ${numeroNaMetrica(kv.m, kv.P)}.`,
      leitura: comp(
        `${NOME_DA_METRICA[kv.m]} (realizado)`,
        kv.A,
        kv.P,
        baseTxt,
        FMT_DA_METRICA[kv.m] as "brl" | "num",
      ),
      evidencia: evidMeses(c),
      // A faixa de cor é calibrada na série de R$: só vale em valores.
      avisos: kv.m === "valores" && faixaVar.aviso && dFat != null ? [...avM, faixaVar.aviso] : avM,
      aplicacao: apRecorte,
      ...(kv.m === "valores" && faixaVar.serie ? faixaDe("variacao", dFat, faixaVar.serie) : {}),
    }),
    ...seloKpi,
  };
  const d28 = variacaoPct(kv.s28, kv.s28P);
  const kpi28: Cartao = {
    ...cartaoKpi({
      id: "visao_geral.faturamento_28_dias",
      titulo: `${NOME_DA_METRICA[kv.m]} — últimos 28 dias`,
      value: curtoNaMetrica(kv.m, kv.s28),
      delta: d28,
      deltaLabel: "vs. mesmos 28 dias do ano anterior",
      sub: `${j.rotulos.s28} contra ${j.rotulos.s28Anterior} (${numeroNaMetrica(kv.m, kv.s28)} × ${numeroNaMetrica(kv.m, kv.s28P)})`,
      leitura: comp(
        kv.m === "valores" ? "Faturamento de 28 dias" : `${NOME_DA_METRICA[kv.m]} de 28 dias`,
        kv.s28,
        kv.s28P,
        `${j.rotulos.s28Anterior}`,
        FMT_DA_METRICA[kv.m] as "brl" | "num",
      ),
      evidencia: fonteDe(ORIGEM, `${j.rotulos.s28} contra ${j.rotulos.s28Anterior}`, ""),
      avisos: avisosDe(c, { realizado: false })
        .concat(
          c.futuros ? [`Não inclui ${textoDeFuturos(c.futuros, c.metrica === "valores")}.`] : [],
        )
        .concat(avisoDeJanelaFixa(c, janela28)),
      aplicacao: apJanela28,
    }),
    ...seloKpi,
  };
  const dCli = variacaoPct(res.cliA, res.cliP);
  const kpiCli = cartaoKpi({
    id: "visao_geral.clientes_12m",
    titulo: `Clientes que compraram — ${esc.rotulos.curto}`,
    value: int(res.cliM),
    delta: dCli,
    deltaLabel: `vs. ${esc.rotulos.vsBase}`,
    sub: `${int(res.cliA)} no realizado contra ${int(res.cliP)} em ${esc.rotulos.anterior}`,
    leitura: comp("Clientes que compraram", res.cliA, res.cliP, baseTxt, "num"),
    evidencia: evidMeses(c),
    avisos: avM,
    aplicacao: apRecorte,
  });
  const ticketA = res.pedA ? res.fatA / res.pedA : null;
  const ticketP = res.pedP ? res.fatP / res.pedP : null;
  const dPed = variacaoPct(res.pedA, res.pedP);
  const dTic = ticketA != null && ticketP != null ? variacaoPct(ticketA, ticketP) : null;
  const ticketM = res.pedM ? res.fatM / res.pedM : null;
  const kpiPed: Cartao = {
    id: "visao_geral.pedidos_ticket",
    titulo: `Pedidos e ticket médio — ${esc.rotulos.curto}`,
    tamanho: "kpi",
    widgets: [
      {
        kind: "kpis",
        title: "Pedidos e ticket médio",
        items: [
          {
            label: "Pedidos",
            value: int(res.pedM),
            sub: `${pctTxt(dPed)} vs. ${esc.rotulos.vsBase} (${int(res.pedA)} × ${int(res.pedP)})`,
            tone: tomDe(dPed),
          },
          {
            label: "Ticket médio",
            value: ticketM != null ? brl(ticketM) : "—",
            sub:
              ticketA != null && ticketP != null
                ? `${pctTxt(dTic)} vs. ${esc.rotulos.vsBase} (${brl(ticketA)} × ${brl(ticketP)})`
                : "sem base de comparação",
            tone: tomDe(dTic),
          },
        ],
      },
    ],
    leitura: [
      ...comp("Pedidos", res.pedA, res.pedP, baseTxt, "num"),
      ...(ticketA != null && ticketP != null
        ? comp("Ticket médio", ticketA, ticketP, baseTxt, "brl")
        : []),
    ],
    evidencia: evidMeses(c),
    avisos: avM.concat([
      `Ticket médio = faturamento ÷ pedidos distintos; a variação compara o realizado com os ${esc.rotulos.vsBase}.`,
    ]),
    aplicacao: apRecorte,
  };

  const cartoes: Cartao[] = [kpiFat, kpi28, kpiCli, kpiPed];

  if (metas.temMetas) {
    const mc = metaDe(c);
    const m = calcularMetas(metas, mc.ano, mc.fechados);
    if (m.porIndustria.length && m.totais.pct != null) {
      // Com meses selecionados a meta é de só esses meses: não há ano para projetar (declarado no cartão de Metas).
      const proj = esc.filtro.meses?.length ? null : (await calcularProjecao(c, m, mc)).p.ano;
      const noRitmo =
        proj?.pctDaMeta != null
          ? `No ritmo atual: ${pct(proj.pctDaMeta, false)} da meta do ano`
          : "";
      cartoes.push(
        cartaoKpi({
          id: "visao_geral.meta_do_ano",
          titulo: `Atingimento da meta de ${mc.ano}`,
          value: pct(m.totais.pct, false),
          sub: `${brl(m.totais.realizadoFechados)} de ${brl(m.totais.metaFechados)} (${textoDeMesesFechados(c)}, meses fechados, indústrias ativas)`,
          ...(noRitmo ? { refRotulo: noRitmo } : {}),
          evidencia: fonteDe(
            ORIGEM_METAS,
            `${textoDeMesesFechados(c)}/${mc.ano} (meses fechados)`,
            "",
          ),
          avisos: [
            ...metaAvisos(c, m),
            ...(noRitmo ? [AVISO_NO_RITMO] : []),
            ...(faixaMeta.aviso ? [faixaMeta.aviso] : []),
          ],
          aplicacao: aplicacaoMetas(esc),
          ...(faixaMeta.serie ? faixaDe("atingimento_meta", m.totais.pct, faixaMeta.serie) : {}),
        }),
      );
    }
  }

  cartoes.push(await cartaoLinhaMensal(c, serie, base, res.pedP));
  cartoes.push(...cartoesDeSpec);
  descobertas
    .slice(0, 3)
    .forEach((d, i) => cartoes.push(cartaoDeDescoberta(`visao_geral.descoberta_${i + 1}`, d, c)));
  if (salteados)
    cartoes.push({
      id: "visao_geral.descobertas_do_periodo",
      titulo: "Descobertas do período",
      tamanho: "medio",
      widgets: [],
      evidencia: evidMeses(c),
      avisos: [
        `Dados até ${j.rotulos.dadosAte}.`,
        `As leituras de comparação, explicação e dependência ficam de fora: ${MOTIVO_MESES_SALTEADOS}.`,
      ],
      aplicacao: aplicacaoNaoSeAplica(esc, MOTIVO_MESES_SALTEADOS),
    });

  return {
    id: "visao_geral",
    titulo: TITULOS.visao_geral,
    metrica: {
      rotulo: esc.comPeriodo ? "Faturamento no período" : "Faturamento 12m",
      valor: brlShort(res.fatM),
    },
    ativa: true,
    cartoes,
  };
}

/** `{ faixa }` do KPI (ou nada quando o valor não tem base de comparação). */
function faixaDe(indicador: IndicadorComSerie, valor: number | null, serie: number[]) {
  const faixa = faixaDoKpi(indicador, valor, serie);
  return faixa ? { faixa } : {};
}

const AVISO_NO_RITMO =
  "'No ritmo atual' é a projeção do ano da aba Metas (estimativa): mantém o atingimento dos meses fechados e projeta o mês aberto pelo perfil dos 12 meses anteriores.";

function metaAvisos(c: Ctx, m: ReturnType<typeof calcularMetas>): string[] {
  const a = [
    `Dados até ${c.j.rotulos.dadosAte}. Só meses fechados (${textoDeMesesFechados(c)}/${metaDe(c).ano}); realizado = vendas P e F das indústrias ativas que têm meta, soma dos itens.`,
  ];
  if (m.metaDeInativas.industrias)
    a.push(
      `Metas de ${m.metaDeInativas.industrias} indústria(s) inativa(s) (${brl(m.metaDeInativas.valor)} no ano) ficam fora do atingimento.`,
    );
  if (m.semMeta.length) {
    const tot = m.semMeta.reduce((s, x) => s + x.valor, 0);
    a.push(
      `Vendido sem meta (indústria ativa sem meta no ano e inativas): ${brl(tot)} em ${int(m.semMeta.length)} indústria(s), à parte.`,
    );
  }
  return a;
}

async function cartaoLinhaMensal(
  c: Ctx,
  serie: Awaited<ReturnType<FonteDeRotinas["serieMensal"]>>,
  base: ChartSpec,
  pedidosBase: number,
): Promise<Cartao> {
  const { j, esc } = c;
  // A série vem do servidor NA métrica pedida (a leitura recebe a métrica): a palavra e o formato seguem.
  const m = c.metrica;
  const nome = NOME_DA_METRICA[m];
  const por = new Map(serie.map((p) => [p.ym, p]));
  // O último mês do período e o seu correspondente do ano anterior entram só até o dia do "dados até".
  const mesDoCorte = j.ate;
  const valor = (ym: number, ultimo: boolean) => {
    const p = por.get(ym);
    if (!p) return null;
    return ultimo && j.corte != null ? p.cortado : p.inteiro;
  };
  // Padrão: os 12 meses até o "dados até". Com período: os meses do recorte (só os que já começaram), na base certa.
  const { anoPrincipal, anoBase } = esc.recorte;
  const desloc =
    esc.comPeriodo && anoPrincipal != null && anoBase != null ? (anoPrincipal - anoBase) * 12 : 12;
  const meses = esc.comPeriodo ? mesesDoRecorte(c) : Array.from({ length: 12 }, (_, i) => j.de + i);
  const arred = (v: number | null) => (v == null ? null : Math.round(v * 100) / 100);
  const brutoAtual = meses.map((ym) => valor(ym, ym === mesDoCorte));
  const brutoAnt = meses.map((ym) => valor(ym - desloc, ym === mesDoCorte));
  const data = meses.map((ym, i) => ({
    label: ym === mesDoCorte && j.parcial ? `${monthShort(ym)} (até ${dd_mm(j)})` : monthShort(ym),
    atual: arred(brutoAtual[i]!),
    anterior: arred(brutoAnt[i]!),
  }));
  const pontos = data.flatMap((d) =>
    d.atual != null ? [{ rotulo: d.label, valor: d.atual }] : [],
  );
  // Os totais saem da soma exata (sem arredondar mês a mês) e fecham com o do motor.
  const totalAtual = arred(brutoAtual.reduce<number>((t, v) => t + (v ?? 0), 0))!;
  const totalAnt = arred(brutoAnt.reduce<number>((t, v) => t + (v ?? 0), 0))!;
  const leitura = analiseNumerica({
    serie: {
      medida: nome,
      fmt: FMT_DA_METRICA[m],
      aditiva: true,
      passo: "mês",
      pontos,
      total: totalAtual,
    },
    comparacao: {
      medida: nome,
      fmt: FMT_DA_METRICA[m],
      valor: totalAtual,
      base: totalAnt,
      rotuloBase: esc.comPeriodo
        ? `mesmos meses do período base, ${esc.rotulos.anterior}`
        : `mesmos meses do ano anterior, ${j.rotulos.anterior}`,
    },
  });
  const widget: Widget = {
    kind: "line",
    title: `${nome} mensal contra o ano anterior`,
    data,
    series: [
      { key: "atual", name: nome, tone: "cyan" },
      {
        key: "anterior",
        name: "Mesmo mês do ano anterior",
        tone: "muted",
        dashed: true,
      },
    ],
    fmt: FMT_DA_METRICA[m],
    area: false,
    passo: "mês",
    aditiva: true,
    totalRecorte: totalAtual,
  };
  const card: Cartao = {
    id: "visao_geral.linha_mensal",
    titulo: `${nome} mensal contra o ano anterior`,
    tamanho: "grande",
    widgets: [widget],
    leitura,
    evidencia: evidRealizado(c),
    avisos: avisosDe(c, { realizado: true }).concat(
      esc.parcial ? [`O último mês é parcial nos dois lados (até o dia ${j.corte}).`] : [],
    ),
    // A spec do cartão leva a medida da métrica ("Abrir no construtor" abre o mesmo número).
    spec: {
      ...base,
      measures: base.measures.map((x) => (x === "faturamento" ? MEDIDA_DA_METRICA[m] : x)),
      comparar: "ano_anterior",
    },
    aplicacao: aplicacaoRecorte(esc),
    metrica: m,
  };
  return comConclusao(card, esc, "visao_geral.linha_mensal", {
    totalAtual,
    totalAnterior: totalAnt,
    pontos: data.map((d) => ({ atual: d.atual, anterior: d.anterior })),
    pedidosBase,
    ultimoParcial: esc.parcial ? { mes: monthName(j.ultimoDia.m)!, ate: dd_mm(j) } : null,
  });
}

/** Os meses (Ym) do recorte principal que já começaram, em ordem (o gráfico mensal lê só esses). */
function mesesDoRecorte(c: Ctx): number[] {
  const out: number[] = [];
  for (const f of c.esc.A) {
    const ini = f.de.split("-").map(Number) as [number, number, number];
    const fim = f.ateExclusivo.split("-").map(Number) as [number, number, number];
    const a = ini[0] * 12 + ini[1] - 1;
    const b = fim[0] * 12 + fim[1] - 1 - (fim[2] === 1 ? 1 : 0);
    for (let v = a; v <= b; v++) out.push(v);
  }
  return out;
}

/* ── 2) Indústrias ────────────────────────────────────────────────────────────────────────────────────────────────── */

async function industrias(c: Ctx): Promise<Rotina> {
  const { fonte, j, esc } = c;
  // As maiores indústrias (mesma janela de meses do motor) saem de uma consulta leve e liberam os dois cartões que dependem delas.
  const dependentes = fonte.categorias(j, "industria", esc, c.metrica).then((cats) => {
    const maiores = cats.slice(0, 5).map((x) => x.l);
    const maior = cats[0]?.l;
    return Promise.all([
      maiores.length
        ? cartaoDeSpec(c, {
            id: "industrias.evolucao_mensal",
            titulo: {
              valores: `Evolução mensal das ${maiores.length} maiores indústrias`,
              pecas: `Peças por mês das ${maiores.length} maiores indústrias`,
              pedidos: `Pedidos por mês das ${maiores.length} maiores indústrias`,
            },
            tamanho: "grande",
            spec: spec(c, "stacked", ["mes", "industria"], ["faturamento"], undefined, {
              industria: maiores,
            }),
          })
        : null,
      maior
        ? cartaoDeSpec(c, {
            id: "industrias.mix_por_grupo",
            titulo: {
              valores: `Mix por grupo de produto — ${maior}`,
              pecas: `Peças por grupo de produto — ${maior}`,
              pedidos: `Pedidos por grupo de produto — ${maior}`,
            },
            tamanho: "medio",
            spec: spec(c, "donut", ["grupo"], ["faturamento"], 8, {
              industria: [maior],
            }),
          })
        : null,
    ]);
  });
  const [res, tabela, participacao, ticket, positivacao, [evolucao, mix], heatmap, concentracao] =
    await Promise.all([
      fonte.metricas(j, esc),
      fonte.tabela(j, "industria", 60, esc, c.metrica),
      cartaoDeSpec(c, {
        id: "industrias.participacao",
        titulo: {
          valores: "Participação por indústria",
          pecas: "Participação por indústria (peças)",
          pedidos: "Pedidos por indústria",
        },
        tamanho: "medio",
        spec: spec(c, "donut", ["industria"], ["faturamento"], 8),
      }),
      cartaoDeSpec(c, {
        id: "industrias.ticket_medio",
        titulo: "Ticket médio por indústria",
        tamanho: "medio",
        spec: spec(c, "hbar", ["industria"], ["ticket"], 10),
        motivoFixo: MOTIVO_TICKET_SO_EM_VALOR,
      }),
      cartaoDeSpec(c, {
        id: "industrias.positivacao",
        titulo: "Positivação: clientes por indústria",
        tamanho: "medio",
        spec: spec(c, "hbar", ["industria"], ["clientes"], 10),
        motivoFixo: MOTIVO_CONTA_CLIENTES,
      }),
      dependentes,
      cartaoDoHeatmap(c),
      cartaoDaConcentracao(c),
      c.pronto,
    ]);
  const aviso =
    "Inclui indústrias inativas com venda no período (o histórico de dinheiro não filtra).";
  const mTab = c.metrica;
  const tabBase: Cartao = {
    id: "industrias.tabela",
    titulo: `Indústrias: ${mTab === "valores" ? "faturamento" : mTab === "pecas" ? "peças" : "pedidos"}, variação e participação`,
    tamanho: "grande",
    widgets: [
      widgetDeTabela(
        c,
        `Indústrias — realizado contra os ${esc.rotulos.vsBase}`,
        tabela,
        "industria",
        mTab,
      ),
    ],
    leitura: leituraDaTabela(tabela, "indústrias", esc.rotulos.baseCurta, mTab),
    evidencia: evidRealizado(c),
    avisos: avisosDe(c, { realizado: true }).concat([aviso]),
    aplicacao: aplicacaoRecorte(esc),
    metrica: mTab,
  };
  const tab = comConclusao(tabBase, esc, "industrias.tabela", {
    linhas: tabela.linhas.map((x) => ({
      nome: x.l,
      atual: x.atual,
      anterior: x.anterior,
    })),
    totalAtual: tabela.totalAtual,
    totalAnterior: tabela.totalAnterior,
    n: tabela.n,
  });
  for (const x of [participacao, ticket, positivacao]) x.avisos = unicos([...x.avisos, aviso]);
  const g = itensDoGrafico(participacao);
  const comTitulo = comConclusao(
    participacao,
    esc,
    "industrias.participacao",
    g ? { ...g, topo: 3, plural: "indústrias" } : null,
  );
  const mov = cartaoDoMovimento(c, tabela, aviso);
  const pnt = cartaoDaPonte(c, tabela, aviso);
  const cartoes = [
    comTitulo,
    ticket,
    positivacao,
    mov,
    pnt,
    evolucao,
    mix,
    heatmap,
    concentracao,
    tab,
  ].filter((x): x is Cartao => x != null);
  return {
    id: "industrias",
    titulo: TITULOS.industrias,
    metrica: {
      rotulo: noPeriodo(c, "Indústrias ativas com venda"),
      valor: int(res.indAtivasM),
    },
    ativa: true,
    cartoes,
  };
}

/* ── 2b) Indústrias: ascensão × declínio, mapa de calor e concentração (F8) ──────────────────────────────────────────── */

/**
 * F8a — SEM consulta nova: deriva da tabela de indústrias já lida (realizado atual × os mesmos dias da base). Indústria sem
 * base (vendeu agora e não vendia, ou a base pesa menos que o piso) aparece como "sem base de comparação".
 */
function cartaoDoMovimento(c: Ctx, tabela: TabelaComVariacao, aviso: string): Cartao {
  const m = calcularMovimento(tabela);
  const r = recortarMovimento(m);
  const nomeDe = (x: { nome: string; ativa: boolean }) => `${x.nome}${x.ativa ? "" : " (inativa)"}`;
  const titulo = "Ascensão e declínio por indústria";
  const base: Cartao = {
    id: "industrias.movimento",
    titulo,
    tamanho: "grande",
    widgets: [
      {
        kind: "movimento",
        title: `Variação sobre os ${c.esc.rotulos.vsBase}, e mudança de participação`,
        linhas: r.visiveis.map((x) => ({
          nome: nomeDe(x),
          variacao: x.variacao,
          tom: x.tom,
          participacao: x.partAtual,
          participacaoBase: x.comBase ? x.partBase : null,
          mix: x.mix,
        })),
        legenda: legendaDoMovimento(r, c.esc.rotulos.vsBase, c.metrica),
      },
    ],
    leitura: leituraDoMovimento(m),
    evidencia: evidRealizado(c),
    avisos: avisosDe(c, { realizado: true }).concat([aviso]),
    aplicacao: aplicacaoRecorte(c.esc),
    metrica: c.metrica,
  };
  return comConclusao(base, c.esc, "industrias.movimento", {
    linhas: m.linhas,
    cortada: m.cortada,
  });
}

/** Com UMA indústria filtrada a ponte por indústria perde o sentido (uma só barra): o cartão não é montado e diz por quê. */
export const MOTIVO_PONTE_UMA_INDUSTRIA =
  "ponte por indústria não se aplica com uma indústria filtrada (use Detalhar)";

/**
 * Ponte em cascata (waterfall) da variação por indústria — SEM consulta nova: a MESMA tabela do movimento. Base → um delta por
 * indústria (as 6 maiores por |delta|, o resto em "Outras") → atual; a conferência confere que a ponte fecha.
 */
function cartaoDaPonte(c: Ctx, tabela: TabelaComVariacao, aviso: string): Cartao {
  const { esc } = c;
  const titulo = "Ponte da variação por indústria";
  if (esc.filtro.industria?.length === 1)
    return {
      id: "industrias.ponte",
      titulo,
      tamanho: "grande",
      widgets: [],
      evidencia: evidRealizado(c),
      avisos: [`Dados até ${c.j.rotulos.dadosAte}.`, `${cap(MOTIVO_PONTE_UMA_INDUSTRIA)}.`],
      aplicacao: aplicacaoNaoSeAplica(esc, MOTIVO_PONTE_UMA_INDUSTRIA),
      metrica: c.metrica,
    };
  const vazia = !tabela.linhas.length || (!(tabela.totalAtual > 0) && !(tabela.totalAnterior > 0));
  const p = vazia ? null : calcularPonte(tabela);
  const base: Cartao = {
    id: "industrias.ponte",
    titulo,
    tamanho: "grande",
    widgets: p
      ? [
          widgetDaPonte(p, {
            titulo: `Da base ao atual, por indústria — realizado contra os ${esc.rotulos.vsBase}`,
            rotuloBase: esc.rotulos.vsBase,
            metrica: c.metrica,
          }),
        ]
      : [],
    ...(p ? { leitura: leituraDaPonte(p, c.metrica) } : {}),
    evidencia: evidRealizado(c),
    avisos: avisosDe(c, { realizado: true }).concat([
      aviso,
      ...(p?.cortada
        ? [
            `A tabela traz só as maiores indústrias: "Outras" é o restante dos totais (${int(p.industrias)} indústrias no recorte).`,
          ]
        : []),
      ...(p ? [] : ["Nenhuma indústria com venda neste recorte."]),
    ]),
    aplicacao: aplicacaoRecorte(esc),
    metrica: c.metrica,
  };
  return comConclusao(
    base,
    esc,
    "industrias.ponte",
    p
      ? {
          passos: p.passos,
          totalAtual: p.atual,
          totalAnterior: p.base,
          fecha: p.fecha,
          pedidosBase: null,
        }
      : null,
    "recorte vazio: nenhuma indústria vendeu",
  );
}

/** F8b — vendas por indústria ATIVA × mês do recorte (as 12 maiores); com meses salteados, só os escolhidos (e declara). */
async function cartaoDoHeatmap(c: Ctx): Promise<Cartao | null> {
  const { fonte, esc, j } = c;
  if (!fonte.heatmapDeIndustrias) return null;
  const base = {
    id: "industrias.heatmap",
    titulo:
      c.metrica === "valores"
        ? "Vendas por indústria e mês"
        : `${NOME_DA_METRICA[c.metrica]} por indústria e mês`,
    tamanho: "grande" as const,
    aplicacao: aplicacaoRecorte(esc),
  };
  return seguro(c, base, async () => {
    const [linhas] = await Promise.all([fonte.heatmapDeIndustrias!(j, esc, c.metrica), c.pronto]);
    const meses = mesesDasFaixas(esc.M);
    const parcial =
      esc.parcial && meses.includes(ymDe(j.ultimoDia))
        ? { ym: ymDe(j.ultimoDia), ate: dd_mm(j) }
        : null;
    const h = montarHeatmap(linhas, meses, {
      parcial,
      titulo: `${base.titulo} — ${esc.rotulos.periodo}`,
      metrica: c.metrica,
    });
    const salteados = esc.recorte.mesesResiduais
      ? [`Mostra só os meses selecionados: ${nomesDosMeses(esc.filtro.meses!)}.`]
      : [];
    return {
      ...base,
      metrica: c.metrica,
      widgets: h ? [h.widget] : [],
      evidencia: evidMeses(c),
      avisos: unicos([
        ...avisosDe(c, { meses: true }),
        "Só indústrias ativas (as inativas ficam fora do mapa).",
        ...(h && h.n > h.mostradas
          ? [`Mostra as ${int(h.mostradas)} maiores de ${int(h.n)} indústrias ativas com venda.`]
          : []),
        ...(h ? [] : ["Nenhuma indústria ativa com venda neste recorte."]),
        ...salteados,
      ]),
    };
  });
}

/** F8c — quanto das vendas de cada indústria ativa vem dos maiores clientes; cala por escrito quando ninguém passa do piso. */
async function cartaoDaConcentracao(c: Ctx): Promise<Cartao | null> {
  const { fonte, esc, j } = c;
  if (!fonte.concentracaoPorIndustria) return null;
  const base = {
    id: "industrias.concentracao",
    titulo: "Quanto de cada indústria vem dos maiores clientes",
    tamanho: "grande" as const,
    aplicacao: aplicacaoRecorte(esc),
  };
  return seguro(c, base, async () => {
    const [linhas] = await Promise.all([
      fonte.concentracaoPorIndustria!(j, esc, c.metrica),
      c.pronto,
    ]);
    const conc = concentracaoDe(linhas);
    const salteados = esc.recorte.mesesResiduais
      ? [`Considera só os meses selecionados: ${nomesDosMeses(esc.filtro.meses!)}.`]
      : [];
    const card: Cartao = {
      ...base,
      metrica: c.metrica,
      widgets: [widgetDeConcentracao(conc)],
      leitura: leituraDeConcentracao(conc),
      evidencia: evidMeses(c),
      avisos: unicos([
        ...avisosDe(c, { meses: true }),
        "Só indústrias ativas, com clientes distintos no recorte.",
        ...(conc.poucosClientes && conc.passam.length
          ? [`${int(conc.poucosClientes)} indústria(s) com poucos clientes ficaram fora da conta.`]
          : []),
        ...salteados,
      ]),
    };
    return comConclusao(card, esc, "industrias.concentracao", {
      candidatas: conc.candidatas,
    });
  });
}

/** O aviso do corte da curva ABC na unidade da curva (o pareto de pedidos cai em valores, e o aviso acompanha). */
function avisoDoCorteAbc(c: Ctx, mDaCurva?: Metrica): string {
  const m =
    mDaCurva ??
    specDaMetrica(spec(c, "pareto", ["cliente"], ["faturamento"], 30), c.metrica).metrica;
  const acumulado = {
    valores: "do faturamento acumulado",
    pecas: "das peças acumuladas",
    pedidos: "dos pedidos acumulados",
  }[m];
  return AVISO_DO_CORTE_ABC.replace("do faturamento acumulado", acumulado);
}

/* ── 3) Clientes ──────────────────────────────────────────────────────────────────────────────────────────────────── */

const LENTES_DOS_CLIENTES: LenteDaRotina[] = ["encolhendo_em_silencio", "relogio_de_recompra"];

async function clientes(c: Ctx): Promise<Rotina> {
  const { fonte, esc } = c;
  const base = spec(c, "line", ["mes"], ["faturamento"]);
  const [res, ranking, pareto, uf, lentes] = await Promise.all([
    fonte.metricas(c.j, esc),
    cartaoDeSpec(c, {
      id: "clientes.ranking",
      titulo: {
        valores: "Ranking de clientes",
        pecas: "Peças por cliente",
        pedidos: "Pedidos por cliente",
      },
      tamanho: "medio",
      spec: spec(c, "hbar", ["cliente"], ["faturamento"], 10),
    }),
    cartaoDeSpec(c, {
      id: "clientes.pareto",
      titulo: {
        valores: "Pareto de clientes",
        pecas: "Pareto de clientes (peças)",
        pedidos: "Pareto de clientes",
      },
      tamanho: "grande",
      spec: spec(c, "pareto", ["cliente"], ["faturamento"], 30),
      avisosExtra: [avisoDoCorteAbc(c)],
    }),
    cartaoDeSpec(c, {
      id: "clientes.por_uf",
      titulo: "Clientes por UF",
      tamanho: "medio",
      spec: spec(c, "hbar", ["uf"], ["clientes"], 10),
      motivoFixo: MOTIVO_CONTA_CLIENTES,
    }),
    fonte.descobertas(specDasLentes(c, base), LENTES_DOS_CLIENTES).catch((e: unknown) => {
      console.warn(`[rotinas] descobertas falhou: ${e instanceof Error ? e.name : "erro"}`);
      c.degradada = true;
      return [] as Descoberta[];
    }),
  ]);
  const gr = itensDoGrafico(ranking);
  const cartoes: Cartao[] = [
    comConclusao(
      ranking,
      esc,
      "clientes.ranking",
      gr ? { ...gr, topo: 5, plural: "clientes" } : null,
    ),
    pareto,
    uf,
  ];
  for (const lente of LENTES_DOS_CLIENTES) {
    const d = lentes.find((x) => x.lente === lente);
    if (d) cartoes.push(cartaoDeDescoberta(`clientes.${lente}`, d, c));
  }
  return {
    id: "clientes",
    titulo: TITULOS.clientes,
    metrica: {
      rotulo: noPeriodo(c, "Clientes que compraram"),
      valor: int(res.cliM),
    },
    ativa: true,
    cartoes,
  };
}

/* ── 4) Curva ABC ─────────────────────────────────────────────────────────────────────────────────────────────────── */

const ITENS_ABC = {
  cliente: { plural: "clientes", titulo: "clientes", dim: "cliente" },
  produto: {
    plural: "SKUs",
    titulo: "produtos (SKU = indústria + código)",
    dim: "produto",
  },
  industria: { plural: "indústrias", titulo: "indústrias", dim: "industria" },
} as const;

function widgetDeClasses(c: Ctx, titulo: string, plural: string, abc: Abc, m: Metrica): Widget {
  return {
    kind: "table",
    title: titulo,
    cols: [
      { label: "Classe" },
      {
        label: plural === "SKUs" ? "SKUs" : plural[0]!.toUpperCase() + plural.slice(1),
        num: true,
      },
      { label: `% dos ${plural}`, num: true },
      { label: NOME_DA_METRICA[m], num: true },
      { label: `% ${DO_DA_METRICA[m]}`, num: true },
    ],
    rows: abc.classes.map((x) => [
      x.cls,
      int(x.itens),
      pct(x.pctItens, false),
      numeroNaMetrica(m, x.valor),
      pct(x.pctValor, false),
    ]),
    total: ["TOTAL", int(abc.n), "100,0%", numeroNaMetrica(m, abc.total), "100,0%"],
    footnote: `${evidMeses(c)} ${avisoDoCorteAbc(c, m)}`,
  };
}

async function curvaAbc(c: Ctx): Promise<Rotina> {
  const { fonte, j, esc } = c;
  const dims = ["cliente", "produto", "industria"] as const;
  // As classes A/B/C saem das MESMAS categorias do gráfico: a curva é na métrica do cartão. Em pedidos a curva não existe
  // (pedido não se soma entre os itens): o cartão fica em valores, com o motivo da M1, e as classes também.
  const mCurva: Metrica = specDaMetrica(
    spec(c, "pareto", ["cliente"], ["faturamento"], 30),
    c.metrica,
  ).metrica;
  const [cats, paretos] = await Promise.all([
    Promise.all(dims.map((d) => fonte.categorias(j, d, esc, mCurva))),
    Promise.all(
      dims.map((d) =>
        cartaoDeSpec(c, {
          id: `curva_abc.${d}`,
          titulo: {
            valores: `Curva ABC de ${ITENS_ABC[d].titulo}`,
            pecas: `Curva ABC de ${ITENS_ABC[d].titulo} em peças`,
            pedidos: `Curva ABC de ${ITENS_ABC[d].titulo}`,
          },
          tamanho: "grande",
          spec: spec(c, "pareto", [ITENS_ABC[d].dim], ["faturamento"], 30),
          soGrafico: true,
          avisosExtra: [avisoDoCorteAbc(c)],
        }),
      ),
    ),
    c.pronto,
  ]);
  const abcs = cats.map((linhas) => classificarAbc(linhas));
  const cartoes = paretos.map((card, i) => {
    const d = dims[i]!;
    const abc = abcs[i]!;
    const pl = ITENS_ABC[d].plural;
    const [a, b, cc] = abc.classes;
    const nm = (v: number) => numeroNaMetrica(mCurva, v);
    const de = DO_DA_METRICA[mCurva];
    const leitura = [
      `Classe A: ${int(a!.itens)} ${pl} (${pct(a!.pctItens, false)} dos ${int(abc.n)}) somam ${pct(a!.pctValor, false)} ${de} (${nm(a!.valor)} de ${nm(abc.total)}).`,
      `Classe B: ${int(b!.itens)} ${pl} (${pct(b!.pctItens, false)}) somam ${pct(b!.pctValor, false)} ${de} (${nm(b!.valor)}).`,
      `Classe C: ${int(cc!.itens)} ${pl} (${pct(cc!.pctItens, false)}) somam ${pct(cc!.pctValor, false)} ${de} (${nm(cc!.valor)}).`,
    ];
    return comConclusao(
      {
        ...card,
        widgets: [
          ...card.widgets,
          widgetDeClasses(c, `Classes A/B/C de ${ITENS_ABC[d].titulo}`, pl, abc, mCurva),
        ],
        leitura,
        avisos: unicos([...card.avisos, ...avisosDe(c, { meses: true })]),
      },
      esc,
      "curva_abc",
      {
        plural: pl,
        n: abc.n,
        itensA: a!.itens,
        pctItensA: a!.pctItens,
        pctValorA: a!.pctValor,
      },
    );
  });
  const aClientes = abcs[0]!.classes[0]!.itens;
  return {
    id: "curva_abc",
    titulo: TITULOS.curva_abc,
    metrica: {
      rotulo: noPeriodo(c, "Clientes classe A"),
      valor: `A: ${int(aClientes)}`,
    },
    ativa: true,
    cartoes,
  };
}

/* ── 5) Produtos ──────────────────────────────────────────────────────────────────────────────────────────────────── */

async function produtos(c: Ctx): Promise<Rotina> {
  const { fonte, j, esc } = c;
  const [res, topo, grupo, porMes, tabela] = await Promise.all([
    fonte.metricas(j, esc),
    cartaoDeSpec(c, {
      id: "produtos.top_skus",
      titulo: {
        valores: "Maiores SKUs (indústria + código)",
        pecas: "SKUs com mais peças (indústria + código)",
        pedidos: "SKUs em mais pedidos (indústria + código)",
      },
      tamanho: "medio",
      spec: spec(c, "hbar", ["produto"], ["faturamento"], 10),
    }),
    cartaoDeSpec(c, {
      id: "produtos.por_grupo",
      titulo: {
        valores: "Faturamento por grupo de produto",
        pecas: "Peças por grupo de produto",
        pedidos: "Pedidos por grupo de produto",
      },
      tamanho: "medio",
      spec: spec(c, "hbar", ["grupo"], ["faturamento"], 10),
    }),
    cartaoDeSpec(c, {
      id: "produtos.skus_por_mes",
      titulo: "SKUs distintos vendidos por mês",
      tamanho: "grande",
      spec: spec(c, "line", ["mes"], ["produtos"]),
      motivoFixo: MOTIVO_CONTA_SKUS,
    }),
    fonte.tabela(j, "produto", 20, esc, c.metrica),
    c.pronto,
  ]);
  const mTab = c.metrica;
  // Pedido não se soma entre produtos: em pedidos a coluna é "pedidos que têm o SKU" e o total é o de pedidos distintos.
  const tab: Cartao = {
    id: "produtos.tabela_top_20",
    titulo:
      mTab === "valores"
        ? "Os 20 maiores SKUs, com variação"
        : mTab === "pecas"
          ? "Os 20 SKUs com mais peças, com variação"
          : "Os 20 SKUs em mais pedidos, com variação",
    tamanho: "grande",
    widgets: [
      widgetDeTabela(
        c,
        mTab === "valores"
          ? `20 maiores SKUs — realizado contra os ${esc.rotulos.vsBase}`
          : `20 SKUs ${mTab === "pecas" ? "com mais peças" : "em mais pedidos"} — realizado contra os ${esc.rotulos.vsBase}`,
        tabela,
        "produto",
        mTab,
      ),
    ],
    leitura: leituraDaTabela(tabela, "SKUs", esc.rotulos.baseCurta, mTab, mTab === "pedidos"),
    evidencia: evidRealizado(c),
    avisos: avisosDe(c, { realizado: true }).concat([
      mTab === "pedidos"
        ? "Pedidos que têm o SKU: um pedido com vários SKUs conta em cada um; o total é de pedidos distintos e a tabela mostra só os 20 SKUs em mais pedidos."
        : `Participação sobre ${{ valores: "o faturamento", pecas: "as peças", pedidos: "os pedidos" }[mTab]} de todos os SKUs do período; a tabela mostra só os 20 ${mTab === "valores" ? "maiores" : "com mais peças"}.`,
    ]),
    aplicacao: aplicacaoRecorte(esc),
    metrica: mTab,
  };
  return {
    id: "produtos",
    titulo: TITULOS.produtos,
    metrica: { rotulo: noPeriodo(c, "SKUs vendidos"), valor: int(res.skuM) },
    ativa: true,
    cartoes: [topo, grupo, porMes, tab],
  };
}

/* ── 6) Metas ─────────────────────────────────────────────────────────────────────────────────────────────────────── */

async function metasRotina(c: Ctx): Promise<Rotina> {
  const { fonte, j, esc } = c;
  const mc = metaDe(c);
  const dados = await fonte.metas(j, esc);
  const ap = aplicacaoMetas(esc);
  // Com meses escolhidos, só eles aparecem nos gráficos mensais (os outros ficam zerados na consulta).
  const mesesDaMeta = esc.filtro.meses?.length ? new Set(esc.filtro.meses) : null;
  const desligada = (motivo: string): Rotina => ({
    id: "metas",
    titulo: TITULOS.metas,
    ativa: false,
    motivo,
    cartoes: [],
  });
  if (!dados.temMetas) return desligada(MOTIVO_SEM_METAS);
  const m = calcularMetas(dados, mc.ano, mc.fechados);
  if (!m.porIndustria.length)
    return desligada(`não há meta de indústria ativa cadastrada para ${mc.ano}`);
  const aviso = metaAvisos(c, m);
  const evidencia = fonteDe(
    ORIGEM_METAS,
    `${mc.ano} (meses fechados: ${textoDeMesesFechados(c)})`,
    "",
  );
  const mesesVisiveis = m.porMes.filter((x) => !mesesDaMeta || mesesDaMeta.has(x.mes));

  const barras: Widget = {
    kind: "bar",
    title: `Meta × realizado por mês — ${mc.ano}`,
    data: mesesVisiveis.map((x) => ({
      label: x.mes === mc.ate && mc.aberto ? `${monthName(x.mes)} (aberto)` : monthName(x.mes),
      meta: x.meta,
      realizado: x.mes > mc.ate ? 0 : x.realizado,
    })),
    series: [
      { key: "meta", name: "Meta", tone: "muted" },
      { key: "realizado", name: "Realizado", tone: "cyan" },
    ],
    fmt: "brl",
    wide: true,
  };
  // Projeção (F6): só sem meses selecionados (a meta é do ano inteiro; com meses não há ano a projetar, e o cartão diz isso).
  const semProjecao = !!esc.filtro.meses?.length;
  const calc = semProjecao ? null : await calcularProjecao(c, m, mc);
  const proj = calc?.p ?? null;
  const trajetoria = proj?.trajetoria ?? null;
  let acM = 0;
  let acR = 0;
  const acumulado: Widget = {
    kind: "line",
    title: `Acumulado do ano — ${mc.ano}`,
    data: mesesVisiveis.map((x) => {
      acM += x.meta;
      const ate = x.mes <= mc.ate;
      if (ate) acR += x.realizado;
      return {
        label: monthName(x.mes),
        realizado: ate ? Math.round(acR * 100) / 100 : null,
        meta: Math.round(acM * 100) / 100,
        ...(trajetoria ? { projecao: trajetoria[x.mes - 1] ?? null } : {}),
      };
    }),
    series: [
      { key: "realizado", name: "Realizado acumulado", tone: "cyan" },
      { key: "meta", name: "Meta acumulada", tone: "muted", dashed: true },
      ...(trajetoria
        ? [
            {
              key: "projecao",
              name: "Projeção",
              tone: "cyan" as const,
              dashed: true,
            },
          ]
        : []),
    ],
    fmt: "brl",
  };
  const tabela: Widget = {
    kind: "table",
    title: `Meta × realizado por indústria ativa — ${textoDeMesesFechados(c)}/${mc.ano} (meses fechados)`,
    cols: [
      { label: "Indústria" },
      { label: "Meta do ano", num: true },
      { label: "Meta (meses fechados)", num: true },
      { label: "Realizado", num: true },
      { label: "% atingido", num: true },
      { label: "Falta", num: true },
    ],
    rows: m.porIndustria.map((x) => [
      x.industria,
      brl(x.metaAno),
      brl(x.metaFechados),
      brl(x.realizadoFechados),
      {
        v: x.pct == null ? "—" : pct(x.pct, false),
        tone: x.pct == null ? "muted" : x.pct >= 100 ? "ok" : x.pct >= 80 ? "amber" : "danger",
      },
      brl(x.falta),
    ]),
    total: [
      "TOTAL",
      brl(m.totais.metaAno),
      brl(m.totais.metaFechados),
      brl(m.totais.realizadoFechados),
      m.totais.pct == null ? "—" : pct(m.totais.pct, false),
      brl(
        Math.max(0, Math.round((m.totais.metaFechados - m.totais.realizadoFechados) * 100) / 100),
      ),
    ],
    footnote: aviso.join(" "),
    wide: true,
  };
  const semMeta: Widget = {
    kind: "table",
    title: `Vendido sem meta — ${mc.ano} (até ${j.rotulos.dadosAte})`,
    cols: [{ label: "Indústria" }, { label: "Situação" }, { label: "Vendido no ano", num: true }],
    rows: m.semMeta.map((x) => [
      x.industria,
      x.ativa ? "ativa, sem meta no ano" : "inativa",
      brl(x.valor),
    ]),
    total: ["TOTAL", "", brl(m.semMeta.reduce((s, x) => s + x.valor, 0))],
    footnote:
      "Fica fora do atingimento da meta: indústria ativa sem meta cadastrada no ano e indústrias inativas.",
    wide: true,
  };
  const dif = Math.round((m.totais.realizadoFechados - m.totais.metaFechados) * 100) / 100;
  const abaixo = m.porIndustria.filter((x) => x.pct != null && x.pct < 100);
  const leituraMeta =
    m.totais.pct != null
      ? [
          `Realizado de ${brl(m.totais.realizadoFechados)} contra meta de ${brl(m.totais.metaFechados)} nos meses fechados: ${pct(m.totais.pct, false)} (${dif >= 0 ? `${brl(dif)} acima da meta` : `faltam ${brl(-dif)}`}).`,
          `Meta do ano: ${brl(m.totais.metaAno)}; realizado até ${j.rotulos.dadosAte} (${j.parcial ? "inclui o mês aberto" : "todos os meses já fechados"}): ${brl(acR)}.`,
        ]
      : [`Meta do ano: ${brl(m.totais.metaAno)}. Ainda não há mês fechado em ${mc.ano}.`];
  const leituraIndustrias =
    m.totais.pct != null
      ? [
          `${int(abaixo.length)} de ${int(m.porIndustria.length)} indústrias ativas estão abaixo da meta dos meses fechados (soma do que falta nelas: ${brl(abaixo.reduce((t, x) => t + x.falta, 0))}).`,
        ]
      : [];
  const base = { evidencia, avisos: aviso, aplicacao: ap };
  const cartaoProjecao = cartaoDeProjecao(c, mc, proj, calc?.aviso, semProjecao, aviso);
  return {
    id: "metas",
    titulo: TITULOS.metas,
    metrica: {
      rotulo: `Atingimento ${mc.ano}`,
      valor: m.totais.pct == null ? "—" : pct(m.totais.pct, false),
    },
    ativa: true,
    cartoes: [
      comConclusao(
        {
          id: "metas.por_mes",
          titulo: "Meta × realizado por mês",
          tamanho: "grande",
          widgets: [barras],
          leitura: leituraMeta,
          ...base,
        },
        esc,
        "metas.por_mes",
        {
          meses: mesesVisiveis
            .filter((x) => x.mes <= m.mesesFechados)
            .map((x) => ({ mes: x.mes, meta: x.meta, realizado: x.realizado })),
        },
      ),
      {
        id: "metas.acumulado",
        titulo: "Acumulado do ano",
        tamanho: "grande",
        widgets: [acumulado],
        ...(trajetoria
          ? {
              ...base,
              avisos: [
                ...aviso,
                "O trecho tracejado 'Projeção' é estimativa (ver o cartão Projeção da meta), não é realizado.",
              ],
            }
          : base),
      },
      cartaoProjecao,
      {
        id: "metas.por_industria",
        titulo: "Meta × realizado por indústria ativa",
        tamanho: "grande",
        widgets: [tabela],
        ...(leituraIndustrias.length ? { leitura: leituraIndustrias } : {}),
        ...base,
      },
      {
        id: "metas.sem_meta",
        titulo: "Vendido sem meta",
        tamanho: "medio",
        widgets: [semMeta],
        evidencia: fonteDe(ORIGEM, `${mc.ano} até ${j.rotulos.dadosAte}`, ""),
        avisos: [
          `Dados até ${j.rotulos.dadosAte}.`,
          "Vendas P e F de indústria ativa sem meta no ano e de indústrias inativas: ficam FORA do atingimento da meta e são mostradas à parte.",
          ...(m.semMeta.length ? [] : ["Nenhuma venda fora das metas neste ano."]),
        ],
        aplicacao: ap,
      },
    ],
  };
}

/** O cartão `metas.projecao`: texto + mini-indicadores, com a base e o método declarados (F6). */
function cartaoDeProjecao(
  c: Ctx,
  mc: ReturnType<typeof metaDe>,
  p: ProjecaoDaMeta | null,
  avisoDoPerfil: string | undefined,
  semProjecao: boolean,
  avisosDaMeta: string[],
): Cartao {
  const { j } = c;
  const aplicacao = aplicacaoProjecao(c.esc);
  const base = {
    id: "metas.projecao",
    titulo: "Projeção da meta",
    tamanho: "medio" as const,
    aplicacao,
  };
  const evidencia = fonteDe(
    ORIGEM_METAS,
    `${mc.ano} (meses fechados: ${textoDeMesesFechados(c)}; perfil do mês: 12 meses fechados anteriores)`,
    "",
  );
  if (semProjecao || !p)
    return {
      ...base,
      widgets: [],
      evidencia,
      avisos: [
        `Dados até ${j.rotulos.dadosAte}.`,
        "A projeção não se aplica com meses selecionados: ela é do ano inteiro (meses fechados e perfil do mês aberto).",
      ],
    };
  const leitura = leituraDaProjecao(p, { ano: mc.ano });
  const items: Extract<Widget, { kind: "kpis" }>["items"] = [];
  const a = p.ano;
  if (a)
    items.push({
      label: "Projeção do ano",
      value: brl(a.projecao),
      sub:
        a.pctDaMeta != null
          ? `${pct(a.pctDaMeta, false)} da meta do ano (${brl(a.metaAno)})`
          : "meta do ano zerada",
      tone:
        a.pctDaMeta == null
          ? "muted"
          : a.pctDaMeta >= 100
            ? "ok"
            : a.pctDaMeta >= 80
              ? "amber"
              : "danger",
    });
  const m = p.mes;
  if (m && p.mesAberto != null) {
    const nome = monthName(p.mesAberto);
    if (m.tipo === "projetada")
      items.push({
        label: `${nome} (aberto): fechamento`,
        value: brl(m.central),
        sub: `entre ${brl(m.min)} e ${brl(m.max)}${m.meta != null ? ` · ${pct((m.central / m.meta) * 100, false)} da meta do mês` : " · mês sem meta"}`,
        tone: "cyan",
      });
    else if (m.meta == null)
      items.push({
        label: `${nome} (aberto): vendido`,
        value: brl(m.realizado),
        sub: `até o dia ${m.dia} · mês sem meta`,
        tone: "muted",
      });
    else if (m.falta === 0)
      items.push({
        label: `${nome} (aberto): meta do mês`,
        value: "Atingida",
        sub: `${brl(m.realizado)} de ${brl(m.meta)}`,
        tone: "ok",
      });
    else
      items.push({
        label: `${nome} (aberto): falta`,
        value: brl(m.falta!),
        sub:
          m.porDiaUtil != null
            ? `${brl(m.porDiaUtil)} por dia útil (${m.diasUteis} dias úteis, seg–sex, sem feriado nacional)`
            : "sem dia útil restante (seg–sex, sem feriado nacional)",
        tone: "cyan",
      });
  }
  if (a)
    items.push({
      label: "Atingimento mantido",
      value: pct(a.atingimento, false),
      sub: `${mesesFechadosTxt(a.fechados)}, meses fechados`,
      tone: "muted",
    });
  return {
    ...base,
    widgets: items.length ? [{ kind: "kpis", title: `Projeção da meta — ${mc.ano}`, items }] : [],
    leitura,
    evidencia,
    avisos: [
      ...avisosDaMeta,
      "Projeção é estimativa, não é realizado. Ano: realizado dos meses fechados + mês aberto projetado + meta dos meses restantes × atingimento dos meses fechados (a sazonalidade vem da meta mensal).",
      `Mês aberto: realizado até o dia ÷ mediana da fração já vendida nesse dia nos 12 meses fechados anteriores (faixa = menor e maior fração); só projeta a partir do dia ${DIA_MINIMO_DA_PROJECAO} e com ${PERFIL_MINIMO} meses de perfil. Dias úteis = ${REGUA_CURTA}.`,
      ...(avisoDoPerfil ? [avisoDoPerfil] : []),
    ],
  };
}

/* ── 7) Equipe ────────────────────────────────────────────────────────────────────────────────────────────────────── */

/** O KPI "Clientes inativos" escreve a conta inteira (inativos ÷ base): ocupa a linha toda da grade de 12. */
const COLUNAS_DO_KPI_DA_CARTEIRA = 12;

/** A janela FIXA dos cartões de carteira, por extenso (o período do filtro global não a muda). */
const janelaDaCarteira = (c: Ctx) =>
  `base: últimos ${MESES_DA_BASE_DA_CARTEIRA} meses (${brData(inicioDaBase(c.j.ultimoDia))} a ${c.j.rotulos.dadosAte}); inativo: mais de ${DIAS_PARA_INATIVO} dias sem comprar`;

/** Cartão que não mostra número (desligado, não se aplica, sem coluna no tenant): o motivo escrito DENTRO do cartão e nos avisos. */
function cartaoSemNumero(
  c: Ctx,
  o: {
    id: string;
    titulo: string;
    estado: "Desligado" | "Não se aplica";
    motivo: string;
    aplicacao: AplicacaoDoCartao;
  },
): Cartao {
  const rotulo = o.estado === "Desligado" ? "Cartão desligado" : "Não se aplica";
  return {
    id: o.id,
    titulo: o.titulo,
    tamanho: "medio",
    widgets: [
      {
        kind: "summary",
        title: o.titulo,
        lines: [{ label: "Estado", value: o.estado }],
        bullets: [cap(o.motivo)],
      },
    ],
    evidencia: `Fonte: ${ORIGEM} • cartão sem números`,
    avisos: [`Dados até ${c.j.rotulos.dadosAte}.`, `${rotulo}: ${o.motivo}.`],
    aplicacao: o.aplicacao,
  };
}

/** O cartão que falhou ao ler: o aviso padrão (o mesmo de `seguro`), nunca silêncio. */
function cartaoQueFalhou(c: Ctx, id: string, titulo: string, aplicacao: AplicacaoDoCartao): Cartao {
  return {
    id,
    titulo,
    tamanho: "medio",
    widgets: [],
    evidencia: evidMeses(c),
    avisos: ["Não consegui carregar este cartão agora. Tente de novo em instantes."],
    aplicacao,
  };
}

/** Lê a carteira sem deixá-la derrubar a aba: erro vira `null` e uma linha de log (sem valor nem nome). */
async function lerCarteira(c: Ctx): Promise<LeituraDaCarteira | null> {
  if (!c.fonte.carteiraDeClientes || c.esc.recorte.mesesResiduais) return null;
  try {
    return await c.fonte.carteiraDeClientes(c.j, c.esc);
  } catch (e) {
    console.warn(`[rotinas] carteira falhou: ${e instanceof Error ? e.name : "erro"}`);
    c.degradada = true;
    return null;
  }
}

/** Os dois cartões da carteira (% de inativos e barras por carteira), ou o motivo de eles não existirem. */
function cartoesDaCarteira(
  c: Ctx,
  leitura: LeituraDaCarteira | null,
  faixa: { serie: number[] | null; aviso?: string },
): {
  kpi: Cartao | null;
  barras: Cartao | null;
  geral: TotalDaCarteira | null;
} {
  const { esc, j } = c;
  const idKpi = "equipe.pct_inativos";
  const idBarras = "equipe.carteira";
  const tKpi = "Clientes inativos";
  const tBarras = "Clientes ativos × inativos por carteira";
  const janela = janelaDaCarteira(c);
  const semNumero = (estado: "Desligado" | "Não se aplica", motivo: string) => {
    const aplicacao = aplicacaoNaoSeAplica(esc, motivo);
    return {
      kpi: cartaoSemNumero(c, {
        id: idKpi,
        titulo: tKpi,
        estado,
        motivo,
        aplicacao,
      }),
      barras: cartaoSemNumero(c, {
        id: idBarras,
        titulo: tBarras,
        estado,
        motivo,
        aplicacao,
      }),
      geral: null,
    };
  };
  // R5: sem série contínua não há como comparar o que a carteira mostra; a leitura nem é pedida.
  if (esc.recorte.mesesResiduais) return semNumero("Não se aplica", MOTIVO_MESES_SALTEADOS);
  if (!c.fonte.carteiraDeClientes) return { kpi: null, barras: null, geral: null };
  if (!leitura) {
    const ap = aplicacaoCarteira(esc, janela);
    return {
      kpi: cartaoQueFalhou(c, idKpi, tKpi, ap),
      barras: cartaoQueFalhou(c, idBarras, tBarras, ap),
      geral: null,
    };
  }
  if (leitura.situacao === "modo") return semNumero("Não se aplica", MOTIVO_CARTEIRA_OUTRO_MODO);
  if (leitura.situacao === "sem_colunas")
    return semNumero("Desligado", MOTIVO_CARTEIRA_SEM_COLUNAS);

  const r = calcularCarteira(leitura.clientes, j.ultimoDia);
  const ap = aplicacaoCarteira(esc, janela);
  const fixa = avisoDeJanelaFixa(c, janela);
  const comFiltro = esc.camposDeDimensao.length
    ? [
        `Com filtro, conta só as compras do recorte: a base e a última compra de cada cliente são as de dentro do filtro (ex.: com uma indústria, inativo é quem não compra DELA há mais de ${DIAS_PARA_INATIVO} dias).`,
      ]
    : [];
  const evid = fonteDe(ORIGEM, janela, "");
  const g = r.geral;
  const comFaixa =
    faixa.serie && g.pctInativos != null ? faixaDe("pct_inativos", g.pctInativos, faixa.serie) : {};
  const fora = [
    ...(r.foraDeMetas.clientes
      ? [`${int(r.foraDeMetas.clientes)} de carteiras que não cumprem metas`]
      : []),
  ];
  const kpi = cartaoKpi({
    id: idKpi,
    titulo: tKpi,
    value: g.pctInativos == null ? "—" : pct(g.pctInativos, false),
    sub:
      g.base > 0
        ? `${fraseDoAlerta(g.inativos).slice(0, -1)} · ${int(g.inativos)} ÷ ${int(g.base)} clientes da base (ativos + inativos)`
        : `nenhum cliente comprou nos últimos ${MESES_DA_BASE_DA_CARTEIRA} meses neste recorte`,
    leitura: g.base > 0 ? [fraseDoAlerta(g.inativos), ...contaDosInativos(g)] : [],
    evidencia: evid,
    avisos: unicos([
      `Dados até ${j.rotulos.dadosAte}.`,
      REGRA_DA_CARTEIRA,
      ...(fora.length
        ? [`O indicador conta todos os clientes da base, inclusive ${fora.join(" e ")}.`]
        : []),
      ...comFiltro,
      ...(faixa.aviso && g.pctInativos != null ? [faixa.aviso] : []),
      ...fixa,
    ]),
    aplicacao: ap,
    ...comFaixa,
  });
  const kpiComTitulo = comConclusao(
    kpi,
    esc,
    "equipe.pct_inativos",
    g.base > 0 ? { base: g.base, inativos: g.inativos } : null,
    "base vazia",
  );

  const temBarras = r.carteiras.length > 0 || r.semCarteira > 0;
  const barrasBase: Cartao = {
    id: idBarras,
    titulo: tBarras,
    tamanho: "grande",
    widgets: temBarras
      ? [
          widgetDaCarteira(r, `${tBarras} — cobertura = ativos ÷ base de cada carteira`),
          tabelaDaCarteira(
            r,
            "Carteiras: ativos, inativos e cobertura",
            FAIXAS.pct_inativos.cortes.vermelho,
          ),
        ]
      : [],
    leitura: leituraDaCarteira(r, FAIXAS.pct_inativos.cortes.vermelho),
    evidencia: evid,
    avisos: unicos([
      `Dados até ${j.rotulos.dadosAte}.`,
      REGRA_DA_CARTEIRA,
      "Cobertura = ativos ÷ base da carteira; o rótulo de cada barra mostra ativos/base = cobertura.",
      ...(r.foraDeMetas.clientes ? [avisoDeCarteirasForaDeMetas(r.foraDeMetas)] : []),
      ...(r.semCarteira
        ? [
            `A última barra, em cinza, reúne ${int(r.semCarteira)} ${r.semCarteira === 1 ? "cliente sem vendedor de carteira" : "clientes sem vendedor de carteira"} (ativos e inativos): a soma das barras fecha com o indicador.`,
          ]
        : []),
      ...(temBarras
        ? []
        : [`Nenhuma venda neste recorte nos últimos ${MESES_DA_BASE_DA_CARTEIRA} meses.`]),
      ...comFiltro,
      ...fixa,
    ]),
    aplicacao: ap,
  };
  const barras = comConclusao(
    barrasBase,
    esc,
    "equipe.carteira",
    r.carteiras.length
      ? {
          carteiras: r.carteiras.map((x) => ({
            nome: x.nome,
            ativos: x.ativos,
            inativos: x.inativos,
          })),
        }
      : null,
    "sem carteira com cliente no recorte",
  );
  // A conta do indicador é escrita por extenso: o cartão ocupa a largura inteira para ela ficar legível sem cortar.
  return {
    kpi: { ...kpiComTitulo, colunas: COLUNAS_DO_KPI_DA_CARTEIRA },
    barras,
    geral: g,
  };
}

/** Vendas por vendedor (AUTORIA, só quem cumpre metas): realizado × mesmos dias da base; ancorado ao recorte. */
async function cartaoDoRanking(c: Ctx): Promise<Cartao | null> {
  const { fonte, esc, j } = c;
  if (!fonte.rankingDeVendedores) return null;
  const base = {
    id: "equipe.vendas_por_vendedor",
    titulo:
      c.metrica === "valores"
        ? "Vendas por vendedor"
        : `${NOME_DA_METRICA[c.metrica]} por vendedor`,
    tamanho: "grande" as const,
    aplicacao: aplicacaoRanking(esc),
  };
  return seguro(c, base, async () => {
    const [t] = await Promise.all([fonte.rankingDeVendedores!(j, 60, esc, c.metrica), c.pronto]);
    const m = c.metrica;
    const salteados = esc.recorte.mesesResiduais
      ? [`Considera só os meses selecionados: ${nomesDosMeses(esc.filtro.meses!)}.`]
      : [];
    // Só some quem não tem NADA nos dois lados (realizado 0 e base 0). Vendedor que vendeu na base e caiu a ZERO fica na
    // lista: é exatamente a informação que o representante precisa ver (e o título conta quem cai).
    const exibidas = t.linhas.filter((x) => x.atual !== 0 || x.anterior > 0);
    const semVenda = t.linhas.length - exibidas.length;
    const tv: TabelaComVariacao = { ...t, linhas: exibidas, n: t.n - semVenda };
    const avisos = unicos([
      ...avisosDe(c, { realizado: true }),
      "Ranking por AUTORIA (quem fechou o pedido), só vendedores que cumprem metas; o histórico de vendas não filtra ativos.",
      ...(t.foraDeMetas.valor > 0
        ? [
            m === "valores"
              ? avisoDeMetas(t.foraDeMetas.valor)
              : `Vendedores que não cumprem metas ficaram fora do ranking: ${numeroNaMetrica(m, t.foraDeMetas.valor)} ${m === "pecas" ? "peças pedidas" : "pedidos"} (${int(t.foraDeMetas.vendedores)} ${t.foraDeMetas.vendedores === 1 ? "vendedor" : "vendedores"}).`,
          ]
        : []),
      ...(semVenda > 0
        ? [
            `${int(semVenda)} ${semVenda === 1 ? "vendedor sem venda no recorte ficou" : "vendedores sem venda no recorte ficaram"} de fora do gráfico e da tabela.`,
          ]
        : []),
      ...(tv.n === 0 ? ["Nenhuma venda neste recorte."] : []),
      ...salteados,
    ]);
    if (tv.n === 0)
      return {
        ...base,
        widgets: [],
        evidencia: evidRealizado(c),
        avisos,
        metrica: m,
      };
    const nomeDoRanking = m === "valores" ? "Vendas" : NOME_DA_METRICA[m];
    const barras: Widget = {
      kind: "bar",
      title: `${nomeDoRanking} por vendedor — ${esc.rotulos.realizado}`,
      data: exibidas.slice(0, 10).map((x) => ({ label: x.l, atual: x.atual })),
      series: [{ key: "atual", name: nomeDoRanking, tone: "cyan" }],
      fmt: FMT_DA_METRICA[m],
      horizontal: true,
      total: t.totalAtual,
      itens: "vendedores",
    };
    const card: Cartao = {
      ...base,
      widgets: [
        barras,
        widgetDeTabela(
          c,
          `Vendedores — realizado contra os ${esc.rotulos.vsBase}`,
          tv,
          "vendedor",
          m,
        ),
      ],
      leitura: leituraDaTabela(tv, "vendedores", esc.rotulos.baseCurta, m),
      evidencia: evidRealizado(c),
      avisos,
      metrica: m,
    };
    return comConclusao(card, esc, "equipe.ranking", {
      linhas: exibidas.map((x) => ({
        nome: x.l,
        atual: x.atual,
        anterior: x.anterior,
      })),
      totalAtual: t.totalAtual,
      totalAnterior: t.totalAnterior,
      n: tv.n,
    });
  });
}

async function equipe(c: Ctx): Promise<Rotina> {
  const { esc } = c;
  const [leitura, faixa, ranking] = await Promise.all([
    lerCarteira(c),
    esc.recorte.mesesResiduais
      ? Promise.resolve({ serie: null as number[] | null })
      : serieDaFaixa(c, "pct_inativos"),
    cartaoDoRanking(c),
    c.pronto,
  ]);
  const { kpi, barras, geral } = cartoesDaCarteira(c, leitura, faixa);
  const desligado = (id: string, titulo: string, motivo: string) =>
    cartaoSemNumero(c, {
      id,
      titulo,
      estado: "Desligado",
      motivo,
      aplicacao: aplicacaoNaoSeAplica(esc, "cartão desligado"),
    });
  const cartoes = [
    kpi,
    barras,
    ranking,
    desligado("equipe.meta_por_colaborador", "Meta por colaborador", MOTIVO_META_POR_COLABORADOR),
    desligado("equipe.ultima_visita", "Última visita", MOTIVO_ULTIMA_VISITA),
  ].filter((x): x is Cartao => x != null);
  return {
    id: "equipe",
    titulo: TITULOS.equipe,
    ...(geral?.pctInativos != null
      ? {
          metrica: {
            rotulo: "% inativos",
            valor: pct(geral.pctInativos, false),
          },
        }
      : {}),
    ativa: true,
    cartoes,
  };
}

/* ── 8) Aba desligada ─────────────────────────────────────────────────────────────────────────────────────────────── */

const desligada = (id: RotinaId, motivo: string): Rotina => ({
  id,
  titulo: TITULOS[id],
  ativa: false,
  motivo,
  cartoes: [],
});

/* ── Entradas ─────────────────────────────────────────────────────────────────────────────────────────────────────── */

/**
 * Todo cartão declara a métrica que o seu número É. Os de consulta própria (sem selo próprio) ficam em Valores e, quando a
 * chave pede outra métrica, levam o motivo (a tela mostra o selo; nenhum cartão some).
 */
function comSelo(k: Cartao, pedida: Metrica): Cartao {
  if (k.metrica) return k;
  return {
    ...k,
    metrica: "valores",
    ...(pedida !== "valores" ? { metricaMotivo: motivoDoCartaoFixo(k.id) } : {}),
  };
}

/** Monta uma rotina completa. Aba desligada NÃO consulta nada. */
export async function montarRotina(
  id: RotinaId,
  fonte: FonteDeRotinas,
  filtro: FiltroGlobal = {},
  metrica: Metrica = METRICA_PADRAO,
): Promise<Rotina> {
  // A faixa de narrativas corre em paralelo e FORA do caminho crítico: ela nunca lança e tem orçamento de tempo.
  const [r, narrativas] = await Promise.all([
    montarBruta(id, fonte, filtro, metrica),
    narrativasSemRisco(id, fonte, filtro, ORIGEM),
  ]);
  return {
    ...r,
    cartoes: r.cartoes.map((k) => {
      const s = comSelo(k, metrica);
      return {
        ...s,
        ...(s.metricaMotivo ? { metricaSelo: seloDoMotivo(s.metricaMotivo) } : {}),
        conferencia: conferirCartao(k, filtro),
      };
    }),
    // Silêncio: sem frase que passou no piso o campo nem existe (a faixa some inteira). As frases são SEMPRE em valores:
    // com a chave em peças/pedidos elas dizem isso (a tela mostra o selo), nunca passam por números da métrica pedida.
    ...(r.ativa && r.cartoes.length > 0 && narrativas.length > 0
      ? {
          narrativas:
            metrica === "valores"
              ? narrativas
              : narrativas.map((n) => ({
                  ...n,
                  metrica: "valores" as const,
                  metricaMotivo: MOTIVO_NARRATIVA_EM_VALOR,
                })),
        }
      : {}),
  };
}

async function montarBruta(
  id: RotinaId,
  fonte: FonteDeRotinas,
  filtro: FiltroGlobal,
  metrica: Metrica,
): Promise<Rotina> {
  if (id === "sell_in_out") return desligada(id, MOTIVO_SELL_IN_OUT);
  const c = await contextoDe(fonte, filtro, metrica);
  if (!c) return desligada(id, MOTIVO_SEM_VENDAS);
  if (c.esc.vazio) return desligada(id, motivoRecorteVazio(c.j.rotulos.dadosAte));
  const r = await montarDaAba(id, c);
  // Marca aditiva: só existe quando algo falhou (o JSON do caminho feliz não muda).
  return c.degradada ? { ...r, degradada: true } : r;
}

function montarDaAba(id: Exclude<RotinaId, "sell_in_out">, c: Ctx): Promise<Rotina> {
  switch (id) {
    case "hoje":
      return hoje(c);
    case "visao_geral":
      return visaoGeral(c);
    case "industrias":
      return industrias(c);
    case "clientes":
      return clientes(c);
    case "curva_abc":
      return curvaAbc(c);
    case "produtos":
      return produtos(c);
    case "metas":
      return metasRotina(c);
    case "equipe":
      return equipe(c);
  }
}

/** O resumo das 8 abas (a métrica viva de cada botão) numa única rodada de consultas agregadas. */
/** `aoDegradar`: chamado quando uma leitura falhou e foi engolida (a rota não deve guardar esse resumo no cache). */
export async function montarResumo(
  fonte: FonteDeRotinas,
  filtro: FiltroGlobal = {},
  aoDegradar?: () => void,
  metrica: Metrica = "valores",
): Promise<ResumoDaAba[]> {
  const k = await fonte.contexto();
  const fixa = (id: RotinaId, motivo: string): ResumoDaAba => ({
    id,
    titulo: TITULOS[id],
    ativa: false,
    motivo,
  });
  if (!k.ultimoDia)
    return ORDEM_DAS_ABAS.map((id) =>
      fixa(id, id === "sell_in_out" ? MOTIVO_SELL_IN_OUT : MOTIVO_SEM_VENDAS),
    );
  const j = janelasDe(k.ultimoDia, k.hoje);
  const esc = escopoDe(filtro, j);
  if (esc.vazio) {
    const motivo = motivoRecorteVazio(j.rotulos.dadosAte);
    return ORDEM_DAS_ABAS.map((id) => fixa(id, id === "sell_in_out" ? MOTIVO_SELL_IN_OUT : motivo));
  }
  const [res, metas, clientes, carteira, resMes, linha] = await Promise.all([
    fonte.metricas(j, esc),
    fonte.metas(j, esc),
    fonte.categorias(j, "cliente", esc),
    // O botão da Equipe mostra o % de inativos; sem leitura (falha, 1xN, tenant sem colunas, meses salteados) fica sem métrica.
    esc.recorte.mesesResiduais || !fonte.carteiraDeClientes
      ? null
      : fonte.carteiraDeClientes(j, esc).catch((e: unknown) => {
          console.warn(`[rotinas] carteira falhou: ${e instanceof Error ? e.name : "erro"}`);
          aoDegradar?.();
          return null;
        }),
    fonte.resumoDoMes
      ? fonte.resumoDoMes(j, esc, metrica).catch(() => {
          aoDegradar?.();
          return null;
        })
      : Promise.resolve(null),
    // Só quando a chave não é Valores: o número dos botões Hoje e Visão geral vem da leitura nessa métrica.
    metrica === "valores"
      ? Promise.resolve(null)
      : fonte.resumo(j, esc, metrica).catch(() => {
          aoDegradar?.();
          return null;
        }),
  ]);
  const inativos =
    carteira?.situacao === "ok" ? calcularCarteira(carteira.clientes, j.ultimoDia).geral : null;
  const aClientes = classificarAbc(clientes).classes[0]!.itens;
  const mc = metaDe({ j, esc });
  const m = metas.temMetas ? calcularMetas(metas, mc.ano, mc.fechados) : null;
  const np = (txt: string) => (esc.comPeriodo ? `${txt} no período` : txt);
  const metasAtiva = !!m && m.porIndustria.length > 0;
  const ativa = (id: RotinaId, rotulo: string, valor: string): ResumoDaAba => ({
    id,
    titulo: TITULOS[id],
    ativa: true,
    metrica: { rotulo, valor },
  });
  return ORDEM_DAS_ABAS.map((id): ResumoDaAba => {
    switch (id) {
      case "hoje": {
        // O botão segue a chave: Valores = "Vendas em …" em R$; Peças e Pedidos trocam o nome e o número (inteiro).
        const nome = metrica === "valores" ? "Vendas" : NOME_DA_METRICA[metrica];
        const rotulo = esc.comPeriodo
          ? `${nome} no período`
          : `${nome} em ${monthName(j.ultimoDia.m)}`;
        const doMes =
          metrica === "pecas"
            ? resMes?.qtdAtual
            : metrica === "pedidos"
              ? resMes?.pedAtual
              : resMes?.fatAtual;
        const doRecorte =
          metrica === "pecas" ? linha?.qtdM : metrica === "pedidos" ? linha?.pedM : res.fatM;
        const v = doMes ?? doRecorte;
        return metrica !== "valores" && v == null
          ? { id, titulo: TITULOS[id], ativa: true }
          : ativa(id, rotulo, curtoNaMetrica(metrica, v ?? 0));
      }
      case "visao_geral": {
        const nome = NOME_DA_METRICA[metrica];
        const rotulo = esc.comPeriodo ? `${nome} no período` : `${nome} 12m`;
        const v =
          metrica === "pecas" ? linha?.qtdM : metrica === "pedidos" ? linha?.pedM : res.fatM;
        return metrica !== "valores" && v == null
          ? { id, titulo: TITULOS[id], ativa: true }
          : ativa(id, rotulo, curtoNaMetrica(metrica, v ?? 0));
      }
      case "industrias":
        return ativa(id, np("Indústrias ativas com venda"), int(res.indAtivasM));
      case "clientes":
        return ativa(id, np("Clientes que compraram"), int(res.cliM));
      case "curva_abc":
        return ativa(id, np("Clientes classe A"), `A: ${int(aClientes)}`);
      case "produtos":
        return ativa(id, np("SKUs vendidos"), int(res.skuM));
      case "metas":
        return metasAtiva
          ? ativa(
              id,
              `Atingimento ${mc.ano}`,
              m!.totais.pct == null ? "—" : pct(m!.totais.pct, false),
            )
          : fixa(
              id,
              !metas.temMetas
                ? MOTIVO_SEM_METAS
                : `não há meta de indústria ativa cadastrada para ${mc.ano}`,
            );
      case "equipe":
        return inativos?.pctInativos != null
          ? ativa(id, "% inativos", pct(inativos.pctInativos, false))
          : { id, titulo: TITULOS[id], ativa: true };
      case "sell_in_out":
        return fixa(id, MOTIVO_SELL_IN_OUT);
    }
  });
}

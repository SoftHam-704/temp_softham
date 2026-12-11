/**
 * Tipos do motor de descobertas. A FONTE é uma interface: em produção lê o banco (`fonte.server.ts`), nos testes é
 * um objeto com dados sintéticos — por isso as lentes e a pontuação se testam sem banco.
 */
import type { Ym } from "../data/load";
import type { Descoberta, LenteId } from "../engine/types";
import type { Futuros } from "../chart/run";
import type { ChartSpec } from "../chart/spec";
import type { BaseDeComparacao, Calendario, Dia, Janela } from "./tempo";

/** Um mês da série: valores do mês inteiro e do mês cortado no dia D (mesmo intervalo, dia 1..D). */
export interface LinhaMes {
  ym: Ym;
  fat: number;
  ped: number;
  cli: number;
  fatC: number;
  pedC: number;
  cliC: number;
}

/** Dimensões que a lente "quem explica" sabe decompor (todas existem na lista branca do compilador). */
export type DimDecomp = "industria" | "cliente" | "grupo" | "uf";

/** Uma categoria da decomposição: faturamento no período atual e na base (mesmo intervalo de dias). */
export interface LinhaDecomp {
  dim: DimDecomp;
  k: string;
  l: string;
  cur: number;
  base: number;
  /** Nº de categorias da dimensão com movimento nos dois períodos juntos. */
  ncat: number;
}

export interface TopClientes {
  /** Os maiores clientes do período, do maior para o menor. */
  linhas: Array<{ k: string; l: string; v: number }>;
  /** Clientes distintos com venda no período e o faturamento total. */
  n: number;
  total: number;
}

export interface ParametrosDeDecomposicao {
  atual: Janela;
  base: Janela;
  /** Dia de corte aplicado ao último mês de cada janela (null = meses inteiros). */
  corte: number | null;
  dims: DimDecomp[];
}

/** Parâmetros das lentes de "agir agora": o "hoje" (último dia com venda) e se a unidade é o cliente (pedido com cliente). */
export interface ParametrosAgirAgora {
  ref: Dia;
  /** true = o pedido fixou cliente: a unidade é o cliente; false = a unidade é a rede (cliente sem rede = ele mesmo). */
  porCliente: boolean;
}

/** L4: uma unidade que ainda compra e cujo ritmo mensal dos últimos 90 dias caiu contra a base (já dentro dos cortes no SQL). */
export interface LinhaEncolhendo {
  k: string;
  l: string;
  /** Clientes (ids) da unidade que compraram na série; servem para abrir o gráfico da rede. */
  ids: number[];
  /** R$ por mês (30 dias) na base: da 1ª compra da série até 90 dias atrás. */
  base: number;
  /** R$ por mês nos últimos 90 dias. */
  recente: number;
  /** Última compra (aaaa-mm-dd) e dias até o "dados até". */
  ultima: string;
  diasSem: number;
  mesesBase: number;
  diasCompraBase: number;
  /** Vendas dos últimos 12 meses do recorte (todas as unidades): o denominador do "dinheiro". */
  total12: number;
}

/** L5: uma marca (indústria) que a unidade parou de comprar. */
export interface MarcaLargada {
  industria: string;
  ultima: string;
  diasSem: number;
  /** R$ nos 12 meses até a última compra da marca. */
  v12: number;
  compras12: number;
  /** Mediana dos intervalos entre compras (dias) nos mesmos 12 meses. */
  ciclo: number | null;
}
export interface LinhaLargou {
  k: string;
  l: string;
  ids: number[];
  /** Marcas que a unidade comprava com regularidade (as largadas incluídas). */
  regulares: number;
  marcas: MarcaLargada[];
  /** Dias desde a última compra da unidade em qualquer marca ativa. */
  diasSemUnidade: number;
  total12: number;
}

/** L6: um par (unidade × indústria) com ciclo medido e a compra vencida. */
export interface LinhaRelogio {
  k: string;
  l: string;
  ids: number[];
  industria: string;
  /** Mediana e desvio padrão dos intervalos (dias) e nº de recompras. */
  ciclo: number;
  desvio: number;
  recompras: number;
  ultima: string;
  diasSem: number;
  /** R$ nos últimos 12 meses desta marca na unidade. */
  v12: number;
  /** Pares vencidos no recorte inteiro (a consulta devolve só os maiores). */
  nTotal: number;
  total12: number;
}

export interface FonteDeDescobertas {
  /** Último dia com dado que não está no futuro (o "dados até"). */
  ultimoDia(): Promise<Dia | null>;
  /** O "hoje" do banco (para dizer se o corte é hoje ou o último dia com venda). Ausente = não se sabe. */
  hoje?(): Promise<Dia | null>;
  /** Vendas do recorte (filtros + período do pedido) com data posterior a hoje; null se não há: UMA consulta agregada. */
  futuros(spec: ChartSpec): Promise<Futuros | null>;
  /** Série mensal [de..ate] do recorte do pedido (filtros do pedido, sem o período): UMA consulta agregada. */
  serie(spec: ChartSpec, de: Ym, ate: Ym, corte: number | null): Promise<LinhaMes[]>;
  /** Faturamento por categoria no período e na base (as maiores quedas e altas por dimensão): UMA consulta agregada. */
  decomposicao(spec: ChartSpec, p: ParametrosDeDecomposicao): Promise<LinhaDecomp[]>;
  /** Os maiores clientes do período e o nº de clientes: UMA consulta agregada. */
  topClientes(spec: ChartSpec, de: Ym, ate: Ym): Promise<TopClientes>;
  /** Nomes dos clientes do filtro (para texto e evidência). */
  nomesDeClientes(cods: number[]): Promise<Map<number, string>>;
  /** L4: unidades ativas que ainda compram com o ritmo em queda: UMA consulta agregada. */
  encolhendo(spec: ChartSpec, q: ParametrosAgirAgora): Promise<LinhaEncolhendo[]>;
  /** L5: unidades ativas que ainda compram mas largaram marcas ativas: UMA consulta agregada. */
  largou(spec: ChartSpec, q: ParametrosAgirAgora): Promise<LinhaLargou[]>;
  /** L6: pares (unidade × indústria) com a compra vencida: UMA consulta agregada. */
  relogio(spec: ChartSpec, q: ParametrosAgirAgora): Promise<LinhaRelogio[]>;
}

/** O que cada lente recebe: o pedido, o calendário e a fonte (com a série mensal memoizada, que L1 e L3 dividem). */
export interface ContextoDeLente {
  spec: ChartSpec;
  /** Período do pedido (já checado: tem de/ate e cabe no calendário). */
  cal: Calendario;
  fonte: FonteDeDescobertas;
  /** Série mensal de [min(bases, ate-12) .. ate]; uma só consulta por pedido, dividida entre as lentes. */
  serie(): Promise<LinhaMes[]>;
  /** Decomposição e maiores clientes: consultas próprias, em paralelo com a série (cada lente espera só a sua). */
  decomposicao(): Promise<LinhaDecomp[]>;
  topClientes(): Promise<TopClientes>;
  /** Vendas do recorte com data posterior a hoje (null = nenhuma). */
  futuros(): Promise<Futuros | null>;
  /** Lentes de agir agora: uma consulta cada, preguiçosa (vazio quando não se sabe o "dados até"). */
  encolhendo(): Promise<LinhaEncolhendo[]>;
  largou(): Promise<LinhaLargou[]>;
  relogio(): Promise<LinhaRelogio[]>;
  /** Foco do pedido: indústria(s)/cliente(s) filtrados (vazio = recorte geral). */
  foco: Foco;
}

export interface Foco {
  industria: string[];
  cliente: number[];
  /** Nomes legíveis do foco ("IMA", "cliente 123") para os textos. */
  rotulo: string | null;
  /** Identificador estável do foco (entra no id da descoberta). */
  chave: string;
  /** Filtros do pedido em texto, para a linha de evidência ("indústria: IMA • UF: SP"). */
  filtrosTxt: string;
}

/** Descoberta ainda sem peso: a lente informa os ingredientes (0..1) e a pontuação combina. */
export interface Candidata extends Omit<Descoberta, "peso"> {
  /** 0..1: quão fora do usual. */
  surpresa: number;
  /** |impacto em R$| ÷ faturamento do recorte (pode passar de 1; a pontuação satura). */
  dinheiro: number;
  /** A lente usa a mesma entidade do foco do pedido (indústria/cliente filtrados). */
  comFoco: boolean;
}

export interface LenteDef {
  id: LenteId;
  aplicaQuando(spec: ChartSpec): boolean;
  executar(ctx: ContextoDeLente): Promise<Candidata | null>;
}

export type { BaseDeComparacao, Calendario };

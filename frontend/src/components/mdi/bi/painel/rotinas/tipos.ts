/**
 * ROTINAS FIXAS do BI (as abas do V1): o contrato que a casca nova consome e a fonte de dados que a monta.
 * Só DADO — nada de layout aqui. Cada aba é uma `Rotina` (cartões prontos: widgets + leitura + evidência + avisos); o
 * cartão que nasce de uma `ChartSpec` leva a spec (serve a "Abrir no construtor" e "Pedir variação") e o que é uma
 * lente do motor de descobertas leva a `Descoberta`.
 */
import type { ChartResult, Futuros } from "../chart/run";
import type { MeasureId } from "../chart/catalog";
import type { ChartSpec, Filtros } from "../chart/spec";
import type { Descoberta, LenteId, Widget } from "../engine/types";
import type { Dia } from "../descobertas/tempo";
import type { Escopo } from "./escopo";
import type { IndicadorComSerie } from "./faixas.serie";
import type { LinhaDiaria } from "./projecao.serie";
import type { Janelas } from "./periodo";
import type { LeituraDeContato } from "./contato";

export type RotinaId =
  | "hoje"
  | "visao_geral"
  | "industrias"
  | "clientes"
  | "curva_abc"
  | "produtos"
  | "metas"
  | "equipe"
  | "sell_in_out";

/**
 * A MÉTRICA DO REP (chave global do painel): lista fechada. O servidor monta tudo; a tela só pede e mostra.
 * valores = faturamento (R$) · pecas = soma de `ite_quant` (peças PEDIDAS) · pedidos = pedidos distintos (indústria + número).
 */
export type Metrica = "valores" | "pecas" | "pedidos";
export const METRICAS: readonly Metrica[] = ["valores", "pecas", "pedidos"];
export const METRICA_PADRAO: Metrica = "valores";
/** A medida do motor de gráfico que cada métrica usa. */
export const MEDIDA_DA_METRICA: Record<Metrica, MeasureId> = {
  valores: "faturamento",
  pecas: "quantidade",
  pedidos: "pedidos",
};
/** Palavras da tela: o rótulo da chave e a unidade do número. */
export const ROTULO_DA_METRICA: Record<Metrica, { rotulo: string; unidade: string }> = {
  valores: { rotulo: "Valores", unidade: "R$" },
  pecas: { rotulo: "Peças", unidade: "peças pedidas" },
  pedidos: { rotulo: "Pedidos", unidade: "pedidos" },
};
export const ehMetrica = (x: unknown): x is Metrica =>
  typeof x === "string" && (METRICAS as readonly string[]).includes(x);

/** A ordem das abas na casca. */
export const ORDEM_DAS_ABAS: RotinaId[] = [
  "hoje",
  "visao_geral",
  "industrias",
  "clientes",
  "curva_abc",
  "produtos",
  "metas",
  "equipe",
  "sell_in_out",
];

/**
 * O que o cartão FEZ com o filtro global — prova negativa preenchida no SERVIDOR a partir do que de fato chegou ao
 * `onde()`: cada campo do filtro aparece em `aplicados` OU em `ignorados` com o motivo. Nenhum silêncio.
 */
export interface AplicacaoDoCartao {
  /** Campos do filtro que valeram ("industria", "cliente", "vendedor", "uf", "rede", "anos", "meses"). */
  aplicados: string[];
  ignorados: Array<{ filtro: string; motivo: string }>;
  /** "recorte" = ancorado ao período do filtro; "janela fixa" = pulso curto/agir agora; "não se aplica" = sem período. */
  periodo: "recorte" | "janela fixa" | "não se aplica";
  /** O recorte ou a janela, por extenso ("Nov/2025 a Out/2026", "28 dias: 23/09/2026 a 20/10/2026"). */
  rotuloPeriodo?: string;
  /** Como um filtro APLICADO vale neste cartão, quando o sentido não é o óbvio (ex.: vendedor = dono da carteira). */
  notas?: Array<{ filtro: string; nota: string }>;
}

/** O resultado da conferência automática do cartão (`conferencia.ts`): falha vira aviso escrito, nunca silêncio. */
export interface ConferenciaDoCartao {
  ok: boolean;
  falhas: string[];
}

export interface Cartao {
  id: string;
  /** O título DESCRITIVO (o que está no eixo). Com `conclusao`, a tela o mostra como subtítulo. */
  titulo: string;
  /** TÍTULO QUE CONCLUI (`titulos.ts`): o que aconteceu, derivado do dado do recorte. Ausente = só o descritivo. */
  conclusao?: string;
  /** Por que o cartão ficou só com o título descritivo (base pequena, meses salteados…): registrado, não exibido. */
  conclusaoFaltou?: string;
  tamanho: "kpi" | "medio" | "grande";
  /** Colunas da grade de 12 que o cartão pede, quando o `tamanho` não basta (KPI com a conta por extenso). */
  colunas?: number;
  widgets: Widget[];
  /** Frases da "leitura dos números": só aritmética sobre o que a consulta devolveu. */
  leitura?: string[];
  /** "Fonte: banco do RepOne • período • …": a origem do número. */
  evidencia: string;
  /** Dados até, pedido futuro, promotores fora, cortes… sempre escritos. */
  avisos: string[];
  /** Quando o cartão nasce de um ChartSpec: serve para "Abrir no construtor" e "Pedir variação". */
  spec?: ChartSpec;
  /** Quando o cartão é uma lente do motor de descobertas. */
  descoberta?: Descoberta;
  /** O que o cartão aplicou/ignorou do filtro global (obrigatório: sem declaração o cartão não existe). */
  aplicacao: AplicacaoDoCartao;
  /** Partes × total, % fechando 100, período, filtro declarado e unidade — conferido sobre o cartão pronto. */
  conferencia?: ConferenciaDoCartao;
  /**
   * A métrica que o NÚMERO do cartão é (a tela nunca adivinha: o selo sai de `metrica` × a chave pedida). Sempre
   * preenchida por `montarRotina`; opcional no tipo só porque os montadores internos nascem sem ela.
   */
  metrica?: Metrica;
  /** Quando `metrica` difere da pedida: por que o cartão ficou em outra (texto curto para o selo). */
  metricaMotivo?: string;
  /** O texto do selo ("Em valores", "Conta clientes", "Conta SKUs"): o que o número do cartão É, decidido no servidor. */
  metricaSelo?: string;
}

/**
 * NARRATIVA (F10): uma frase DETERMINÍSTICA da faixa "o que você talvez não esteja vendo". Nasce de um detector com piso
 * (`narrativas.ts`); sem piso, não existe (a faixa some). Todo número do texto sai do dado do detector.
 */
export interface Narrativa {
  id: string;
  /** Aditivo: só aparece quando a chave pede peças/pedidos — as narrativas são SEMPRE em valores e o dizem aqui. */
  metrica?: Metrica;
  metricaMotivo?: string;
  texto: string;
  /** Todos os números citados no texto (percentuais em 0..100, valores em R$, contagens, ano). */
  numeros: number[];
  /** Nomes próprios citados no texto (indústria, cliente): a conferência não os lê como número ("3M"). */
  nomes?: string[];
  /** "Fonte: … • período • regra/piso": de onde a frase vem. */
  origem: string;
  /** O que a frase fez com o filtro global (mesma prova negativa dos cartões). */
  aplicacao: AplicacaoDoCartao;
  gravidade: "info" | "atencao";
}

export interface Rotina {
  id: RotinaId;
  titulo: string;
  /** A métrica viva do botão da aba ("Faturamento 12m" · "R$ 75,2 mi"). */
  metrica?: { rotulo: string; valor: string };
  ativa: boolean;
  /** Por que a aba está desligada (só quando `ativa` é falso). */
  motivo?: string;
  cartoes: Cartao[];
  /** Presente (true) só quando alguma leitura falhou e a aba saiu incompleta: a rota não guarda no cache e a tela avisa. */
  degradada?: boolean;
  /** Faixa de narrativas da aba (atenção primeiro). Ausente = nenhuma passou no piso: a faixa não existe. */
  narrativas?: Narrativa[];
}

export interface ResumoDaAba {
  id: RotinaId;
  titulo: string;
  ativa: boolean;
  motivo?: string;
  metrica?: { rotulo: string; valor: string };
}

/* ── A fonte de dados das rotinas (injetada: banco em produção, dados sintéticos nos testes) ───────────────────────── */

/** Janelas de datas (aaaa-mm-dd) já resolvidas a partir do "dados até". Ver `periodo.ts`. */
export interface JanelaDeDatas {
  de: string;
  ate: string;
}

/** O "dados até" e o "hoje" do banco (sem venda realizada não há rotina). */
export interface ContextoDasRotinas {
  ultimoDia: Dia | null;
  hoje: Dia | null;
  /** De onde veio o "dados até": tabelas de resumo (último refresh) ou a view. Ausente nas fontes em memória. */
  fonteDosDados?: "resumo" | "view";
  /** Horário do último refresh do resumo. Nulo por enquanto: o papel do BI não lê `pg_matviews` (carimbo futuro). */
  atualizadoEm?: string | null;
}

/** Agregados de uma só varredura: o mês-calendário atual (M, com pedido futuro), e o REALIZADO atual (A) × anterior (P). */
/** Vitais do MÊS ABERTO (aba Hoje): realizado do dia 1 até o "dados até" × os mesmos dias no ano anterior. */
export interface ResumoDoMes {
  fatAtual: number;
  fatAnterior: number;
  cliAtual: number;
  cliAnterior: number;
  pedAtual: number;
  pedAnterior: number;
  /** Peças pedidas (aditivo): só vêm quando a leitura foi pedida na métrica "pecas". */
  qtdAtual?: number;
  qtdAnterior?: number;
}

export interface LinhaDoResumo {
  /** Janela de meses (conta o pedido com data futura no mês: é o número do motor). */
  fatM: number;
  cliM: number;
  pedM: number;
  skuM: number;
  indAtivasM: number;
  /** Realizado (data ≤ último dia) × os mesmos dias do ano anterior. */
  fatA: number;
  cliA: number;
  pedA: number;
  fatP: number;
  cliP: number;
  pedP: number;
  /** Últimos 28 dias × os mesmos 28 dias do ano anterior. */
  fat28: number;
  fat28P: number;
  /**
   * Aditivos, só quando a leitura foi pedida em outra métrica: peças (`qtd*`, métrica "pecas") e pedidos dos 28 dias
   * (`ped28*`, métrica "pedidos"; os pedidos das janelas M, A e P já vêm em `ped*`).
   */
  qtdM?: number;
  qtdA?: number;
  qtdP?: number;
  qtd28?: number;
  qtd28P?: number;
  ped28?: number;
  ped28P?: number;
}

/** As métricas do botão de cada aba (janela de meses; uma varredura enxuta, sem o ano anterior). */
export interface Metricas {
  fatM: number;
  cliM: number;
  skuM: number;
  indAtivasM: number;
}

/** Uma categoria já somada, para Pareto/ABC (janela de meses, com pedido futuro). */
export interface LinhaDeCategoria {
  k: string;
  l: string;
  v: number;
}

/** Uma linha da tabela com variação: realizado atual × os mesmos dias do ano anterior. */
export interface LinhaDeTabela {
  k: string;
  l: string;
  /** Indústria e código (só produtos). */
  industria?: string;
  codigo?: string;
  /** Só indústrias: o id do cadastro quando o NOME aponta para um único cadastro (null = vários cadastros ou sem cadastro). */
  industriaId?: number | null;
  ativa: boolean;
  atual: number;
  anterior: number;
}
export interface TabelaComVariacao {
  linhas: LinhaDeTabela[];
  /** Totais do recorte inteiro (não só das linhas devolvidas). */
  totalAtual: number;
  totalAnterior: number;
  /** Quantas categorias existem ao todo. */
  n: number;
}

/** Um mês da série: valor do mês inteiro e do mês cortado no dia D (sem corte, igual ao inteiro). */
export interface PontoMensal {
  ym: number;
  inteiro: number;
  cortado: number;
}

export interface LinhaDeMeta {
  industriaId: number;
  industria: string;
  ativa: boolean;
  mes: number;
  meta: number;
}
export interface LinhaDeRealizado {
  industriaId: number;
  industria: string;
  ativa: boolean;
  mes: number;
  valor: number;
}
export interface DadosDeMetas {
  /** A view de metas existe para o tenant e tem linhas. */
  temMetas: boolean;
  metas: LinhaDeMeta[];
  realizado: LinhaDeRealizado[];
}

/** Uma célula do mapa de calor: venda (na métrica pedida) de uma indústria ATIVA num mês (Ym), com a posição dela no ranking do recorte. */
export interface LinhaDoHeatmap {
  industriaId: number;
  industria: string;
  ym: number;
  valor: number;
  /** Posição da indústria por faturamento no recorte (1 = maior) e quantas indústrias ativas têm venda ao todo. */
  pos: number;
  n: number;
}

/** Concentração de UMA indústria ativa no recorte, em R$: total, clientes distintos e a soma dos 1, 3 e 5 maiores clientes. */
export interface LinhaDeConcentracao {
  industriaId: number;
  industria: string;
  total: number;
  clientes: number;
  top1: number;
  top3: number;
  top5: number;
}

/** Clientes ATIVOS que compraram nos últimos 12 meses e estão há `dias` ou mais sem comprar (valor = histórico deles). */
export interface ClientesSemComprar {
  clientes: number;
  valor: number;
  dias: number;
}

export interface ClienteSemComprarItem {
  cliente_id: number;
  cliente: string;
  dias_sem_comprar: number;
  ultima_compra: string;
  valor_12m: number;
}

export interface ListaClientesSemComprar {
  itens: ClienteSemComprarItem[];
  totalClientes: number;
  valorTotal12m: number;
}

/** Um cliente da base da carteira (aba Equipe): comprou nos últimos `MESES_DA_BASE_DA_CARTEIRA` meses; `ult` = a última compra (aaaa-mm-dd) no recorte. */
export interface ClienteDaCarteira {
  id: number;
  /** Vendedor da carteira (o dono do cliente); null = cliente sem vendedor de carteira. */
  carteiraId: number | null;
  carteira: string;
  /** O dono da carteira cumpre metas (falso = o coringa legado, ex.: x99). */
  cumpre: boolean;
  ult: string;
}
/** O que a leitura da carteira devolveu: os clientes, ou o motivo de a carteira não existir neste banco/modo. */
export type LeituraDaCarteira =
  | { situacao: "ok"; clientes: ClienteDaCarteira[] }
  /** O BI está em modo de vendedor diferente de 1x1 (1xN): o cliente não tem UM dono, então não há carteira. */
  | { situacao: "modo"; modo: string }
  /** O banco ainda não tem as colunas de carteira (PERF3B não aplicado neste tenant). */
  | { situacao: "sem_colunas" };

/** Ranking de vendedores por AUTORIA: a tabela com variação mais o que a regra "cumpre metas" deixou de fora. */
export interface RankingDeVendedores extends TabelaComVariacao {
  foraDeMetas: { vendedores: number; valor: number };
}

export type LenteDaRotina = Extract<
  LenteId,
  "encolhendo_em_silencio" | "largou_marcas" | "relogio_de_recompra"
>;

/**
 * Todas as leituras recebem o escopo do filtro global (`esc`); ausente = como sempre (12 meses, sem dimensões).
 *
 * A MÉTRICA do REP (`metrica`, último parâmetro; ausente = "valores" = o SQL de sempre, byte a byte): nas leituras de
 * categorias, tabela, série mensal, mapa de calor, concentração e ranking de vendedores os campos numéricos (`v`, `atual`,
 * `anterior`, totais, `inteiro`/`cortado`, `valor`, `total`/`top*`) vêm NA métrica pedida (R$, peças pedidas ou pedidos
 * distintos), com o mesmo formato e a mesma ordem. Resumo e vitais do mês mantêm o valor e trazem a métrica a mais (campos
 * aditivos), porque outros números do cartão (ticket médio) precisam do valor.
 */
export interface FonteDeRotinas {
  contexto(): Promise<ContextoDasRotinas>;
  /** Vendas com data posterior a hoje na janela de meses (null = nenhuma), sob os mesmos filtros. */
  futuros(de: number, ate: number, filtros?: Filtros): Promise<Futuros | null>;
  /** Roda uma `ChartSpec` (o MESMO motor do gráfico livre). */
  grafico(spec: ChartSpec): Promise<ChartResult>;
  resumo(j: Janelas, esc?: Escopo, metrica?: Metrica): Promise<LinhaDoResumo>;
  metricas(j: Janelas, esc?: Escopo): Promise<Metricas>;
  /** Todas as categorias da janela de meses, da maior para a menor (Pareto/ABC). */
  categorias(
    j: Janelas,
    dim: "cliente" | "produto" | "industria",
    esc?: Escopo,
    metrica?: Metrica,
  ): Promise<LinhaDeCategoria[]>;
  tabela(
    j: Janelas,
    dim: "industria" | "produto",
    limite: number | null,
    esc?: Escopo,
    metrica?: Metrica,
  ): Promise<TabelaComVariacao>;
  /** Mês a mês, do ano anterior ao período até o último mês (fatia inteira e cortada no dia D). */
  serieMensal(j: Janelas, esc?: Escopo, metrica?: Metrica): Promise<PontoMensal[]>;
  metas(j: Janelas, esc?: Escopo): Promise<DadosDeMetas>;
  /**
   * Série cronológica do indicador nos últimos 12 FECHAMENTOS mensais (só os que têm base), sob as dimensões do filtro:
   * calibra a faixa do KPI. Ausente (dublê de teste) = KPI sem faixa. O escopo em que a faixa vale é de `faixas.kpi.ts`.
   */
  serieDeFaixa?(indicador: IndicadorComSerie, j: Janelas, esc: Escopo): Promise<number[]>;
  /**
   * Faturamento por dia dos 12 meses fechados anteriores ao mês aberto e do mês aberto até o "dados até", só das
   * indústrias informadas (as da meta): alimenta a projeção da meta. Ausente (dublê de teste) = sem perfil do mês.
   */
  serieDiariaDaProjecao?(j: Janelas, industriaIds: number[]): Promise<LinhaDiaria[]>;
  /**
   * Venda por indústria ATIVA × mês do recorte (as 12 maiores por faturamento): alimenta o mapa de calor da aba Indústrias.
   * Ausente (dublê de teste) = o cartão não é montado.
   */
  heatmapDeIndustrias?(j: Janelas, esc?: Escopo, metrica?: Metrica): Promise<LinhaDoHeatmap[]>;
  /** Concentração em clientes de cada indústria ATIVA do recorte (maiores primeiro). Ausente (dublê de teste) = sem o cartão. */
  concentracaoPorIndustria?(
    j: Janelas,
    esc?: Escopo,
    metrica?: Metrica,
  ): Promise<LinhaDeConcentracao[]>;
  /**
   * Narrativa 5: clientes ativos sem comprar há 90+ dias (janela fixa de 12 meses até o "dados até"; as dimensões do filtro
   * valem). Ausente (dublê de teste) = a narrativa não existe. Falha aqui nunca derruba a aba.
   */
  clientesSemComprar?(j: Janelas, esc?: Escopo): Promise<ClientesSemComprar>;
  /**
   * Tabela 'Quem parou de comprar' (aba Hoje): lista nominal dos clientes ativos sem comprar há 90+ dias.
   */
  /** Vitais do mês aberto (aba Hoje): do dia 1 até o "dados até" contra o mesmo período no ano anterior. */
  resumoDoMes?(j: Janelas, esc?: Escopo, metrica?: Metrica): Promise<ResumoDoMes>;
  listaClientesSemComprar?(
    j: Janelas,
    limite?: number,
    esc?: Escopo,
  ): Promise<ListaClientesSemComprar>;
  /**
   * Telefones (Ligar = fone1, WhatsApp = fone3) dos clientes da página, numa consulta em lote à view `vw_clientes_contato`.
   * Nunca lança: tenant sem a view/sem acesso = `indisponivel`. Ausente (dublê de teste) = botões desligados.
   */
  contatoDosClientes?(ids: number[]): Promise<LeituraDeContato>;
  /**
   * Aba Equipe: um cliente por linha (comprou nos últimos `MESES_DA_BASE_DA_CARTEIRA` meses até o "dados até"; só cliente e indústria ativos), com a
   * carteira dele. Ausente (dublê de teste) = os cartões de carteira não são montados. Janela fixa: o período do filtro não vale.
   */
  carteiraDeClientes?(j: Janelas, esc?: Escopo): Promise<LeituraDaCarteira>;
  /** Aba Equipe: vendas por vendedor (AUTORIA, só quem cumpre metas), realizado × mesmos dias da base. Ausente = sem o cartão. */
  rankingDeVendedores?(
    j: Janelas,
    limite: number,
    esc?: Escopo,
    metrica?: Metrica,
  ): Promise<RankingDeVendedores>;
  /** Descobertas do recorte geral (curadas, do maior peso para o menor). `lentes` restringe quais lentes contam. */
  descobertas(spec: ChartSpec, lentes?: LenteDaRotina[]): Promise<Descoberta[]>;
}

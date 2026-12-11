/**
 * FECHAMENTO DO MÊS — o PLANO DE FECHAMENTO (F9a, 28/11/2026). PURO: sem banco, sem relógio.
 *
 * Hamilton, 28/11/2026, sobre o plano de 24/11 enviado ao gestor do piloto (HTML + planilha + `METODO.md`): «completíssimo»,
 * foi decisivo para a empresa crescer as vendas; a janela do app «não está à altura dele» — «faça igual». Este arquivo põe
 * no SERVIDOR tudo o que aquele HTML tinha, como DADO PRONTO (a F9b refaz a janela; a tela só mostra):
 *   A. o retrato com os cinco cartões e o parágrafo «O que o retrato diz» (só fatos medidos, com o endereço da queda);
 *   B. «O que fazer amanhã cedo» — as ações em ordem, em frases com nomes, valores e vendedores, e o rótulo do momento;
 *   C. «Quanto vale de verdade» — em jogo sem contar o mesmo cliente duas vezes, quanto costuma virar (as taxas medidas,
 *      com a base escrita), o que a projeção já espera; os retratos por indústria e por vendedor;
 *   D. as listas com as COLUNAS DE TRABALHO (Converter, Fiéis, Indústria que faltou — com «agrupado por rede» —, Recompra,
 *      Indústrias abaixo da meta, Ampliar);
 *   E. «Por vendedor — as 10 primeiras ações de cada um» (só gestor);
 *   F. «O que não deu para medir»;
 *   G. a planilha (`planilhaDoFechamento`), uma aba por lista, igual à de 24/11.
 *
 * NADA DE REGRA NOVA ONDE A CASA JÁ TEM UMA: o plano só COMPÕE o que `fechamento.derivados.ts` já montou — a fila (motivos
 * F3/F6, rede antes da loja, em jogo = o MAIOR dos motivos), a aferição (a regra reaplicada no mesmo ponto dos meses
 * anteriores), a projeção do BI (por indústria também), os dias úteis com feriado. O que o HTML fazia diferente está
 * registrado em `war-games/plano-fechamento/outputs/F9a.md` §3 (qual vale e por quê).
 *
 * 🔴 ESCOPO: o REP recebe só a carteira dele e NENHUM rastro de meta (D-PF-03/D-PF-08): a lista «Indústrias abaixo da
 * meta», o motivo, a linha «falta para a meta», o cartão da meta e o recorte por vendedor NÃO EXISTEM na resposta dele (as
 * chaves nem aparecem). Telefone só de cliente da carteira de quem pede (a leitura zera os outros).
 *
 * Linguagem: VENDAS, nunca comissão; cliente sempre com código; produto sempre com código.
 */
import type {
  AfericaoDoMotivo,
  CtxDoFechamento,
  DocumentoDaFila,
  FechamentoPronto,
  Fila,
  LinhaDaFila,
  Manchete,
  MesDaAfericao,
  MotivoDaFila,
  ProjecaoDaIndustria,
  Retrato,
  RetratoPorVendedor,
  Valor,
} from "./fechamento.derivados";
import { pct } from "../bi/motor/engine/format";
import {
  diasUteisDepoisDe,
  ehDiaUtil,
  ultimoDiaDoMes,
} from "../../shared/diasUteis";
import {
  anoDo,
  arred2,
  cotacoesQueContam,
  dataBr,
  dataBrAno,
  diasEntre,
  isoDe,
  mesDo,
  p2,
  pontoDoMes,
  somaArred,
  somaDias,
  valorQueConta,
  variacaoPct,
  veMetaDaEntrada,
  veMetaDoPronto,
  ymDaData,
} from "./fechamento.util";

/* ── Constantes do plano ──────────────────────────────────────────────────────────────────────────────────────────── */

/** A partir desta hora (São Paulo) o plano fala do PRÓXIMO dia útil («amanhã cedo»); antes, «agora». */
export const HORA_DO_FIM_DO_EXPEDIENTE = 17;
/** Quantos clientes a lista «Ampliar» trabalha (os mais prováveis, pela ordem das prioridades — o plano de 24/11: 20). */
export const ALVOS_DO_AMPLIAR = 20;
/** Quantos produtos por cliente no «Ampliar» (o plano de 24/11: 5) e quantos vão na frase «O que oferecer» (3). */
export const PRODUTOS_DO_AMPLIAR = 5;
const PRODUTOS_NA_FRASE = 3;
/** Quantas ações por vendedor (o plano de 24/11: as 10 primeiras de cada um). */
export const ACOES_POR_VENDEDOR = 10;
/** «Fechar as cotações grandes em aberto»: quantas a frase cita. */
const COTACOES_NA_ACAO = 3;
/** «Cobrar quem compra todo mês»: quantos fiéis a frase cita pelo nome. */
const FIEIS_NA_ACAO = 4;
/** «Cada vendedor abre a sua lista»: quantos vendedores a frase cita. */
const VENDEDORES_NA_ACAO = 3;
/** O rótulo do «sem dono» no plano (o de 24/11 dizia o código do promotor do piloto; aqui, a regra). Desde 04/12/2026
 *  (Hamilton) `ven_cumpremetas = 'N'` é funcionário de SERVIÇO INTERNO — não vende, não visita —, não «promotor». */
export const ROTULO_SEM_DONO = "Sem dono (interno ou sem vendedor)";

const MESES = [
  "janeiro",
  "fevereiro",
  "março",
  "abril",
  "maio",
  "junho",
  "julho",
  "agosto",
  "setembro",
  "outubro",
  "novembro",
  "dezembro",
];
const DIAS_DA_SEMANA = [
  "domingo",
  "segunda",
  "terça",
  "quarta",
  "quinta",
  "sexta",
  "sábado",
];

/** Os rótulos do plano de 24/11 para cada motivo (o vocabulário que o gestor conhece) e a ordem do «Por quê» dele. */
export const MOTIVO_NO_PLANO: Record<MotivoDaFila, string> = {
  portal: "Pedido do portal",
  cotacao: "Converter",
  fiel_sem_compra: "Fiel parado",
  de_sempre_que_faltou: "Indústria que faltou",
  recompra_vencendo: "Recompra",
  industria_abaixo_da_meta: "Meta da indústria",
};
const ORDEM_DO_POR_QUE: readonly MotivoDaFila[] = [
  "portal",
  "cotacao",
  "fiel_sem_compra",
  "de_sempre_que_faltou",
  "recompra_vencendo",
  "industria_abaixo_da_meta",
];

/* ── Entrada ──────────────────────────────────────────────────────────────────────────────────────────────────────── */

type Aferido = Omit<AfericaoDoMotivo, "frase">;

export interface EntradaDoPlano {
  ctx: CtxDoFechamento;
  retrato: Retrato;
  manchete: Manchete;
  fila: Fila;
  valor: Valor;
  /** Só gestor. */
  porVendedor?: RetratoPorVendedor;
  /** As aferições de cada motivo (a mesma regra no mesmo ponto dos meses anteriores); ausente/null = sem aferição. */
  afericoes: {
    deSempre: Aferido | null;
    fiel: Aferido | null;
    recompra: Aferido | null;
    /** Só gestor (o motivo só existe nele). */
    meta?: Aferido;
  };
  /** A projeção do BI por indústria (`projecoesDasIndustrias`). */
  projecoes: Map<number, ProjecaoDaIndustria>;
  grupoDe: (clienteId: number) => {
    chave: string;
    nome: string;
    tipo: "rede" | "cliente";
  };
  donoDe: (clienteId: number) => {
    chave: string;
    id: number | null;
    nome: string;
    semDono: boolean;
  };
  regra: {
    mesesDoCostume: number;
    mesesMinimos: number;
    mesesDaAfericao: number;
    baseMinima: number;
    diasDaCotacaoViva: number;
    mesesMinimosDaRetaFinal: number;
    valorMinimoDaManchete: number;
  };
}

/* ── Saída ────────────────────────────────────────────────────────────────────────────────────────────────────────── */

/** Um cliente (loja) numa linha do plano: código, nome reduzido e os telefones do cadastro (só da carteira de quem pede). */
export interface ClienteDoPlano {
  id: number;
  nome: string;
  /** `cli_fone1` (o do Ligar da casa). */
  telefone: string | null;
  /**
   * F9c: `cli_fone3` (o do WhatsApp da casa — decisão de 27/10/2026: WhatsApp usa o fone3, SEM cair no fone1), cru como no
   * cadastro; a tela só monta o link wa.me quando ele é um número válido. Mesma guarda do telefone (só da carteira).
   */
  celular: string | null;
}
/** A rede ou o cliente avulso a que a linha pertence (a unidade da fila). */
export interface GrupoDoPlano {
  tipo: "rede" | "cliente";
  chave: string;
  nome: string;
  /** Lojas do grupo no escopo de quem pede. */
  lojas: number;
}
/** O dono da carteira (só gestor): «sem dono» = sem vendedor, fora do cadastro ou carteira de promotor. */
export interface VendedorDoPlano {
  chave: string;
  id: number | null;
  nome: string;
  semDono: boolean;
}

export interface MomentoDoPlano {
  /** «agora» = ainda há expediente hoje (dia útil antes das 17h); «proximo_dia_util» = o plano é para o próximo dia útil; «mes_fechado» = o balanço de um mês que já acabou (F11, 01/12/2026). */
  tipo: "agora" | "proximo_dia_util" | "mes_fechado";
  /** «agora» · «amanhã cedo» · «segunda cedo (30/11)». */
  rotulo: string;
  /** O título da seção: «O que fazer amanhã cedo». */
  titulo: string;
  /** O próximo dia útil do mês depois de hoje (AAAA-MM-DD); null = o mês não tem mais dia útil. */
  proximoDiaUtil: string | null;
  /** Por que esse rótulo (a hora e o dia usados). */
  texto: string;
}

/**
 * F9c: o SINAL de um cartão do retrato (a tela só pinta; não decide se -12% é ruim). A régua é a do plano de 24/11
 * (`sinalDoCartao`; corpus/referencia/modulo-fechamento.md, seção F9c).
 */
export type SinalDoCartao = "neutro" | "ok" | "aviso" | "risco";

export interface CartaoDoRetrato {
  id: "vendido" | "mes_anterior" | "ano_anterior" | "meta" | "projecao";
  titulo: string;
  /** O número do cartão (R$ ou %), para a tela formatar se quiser; null = sem base. */
  valor: number | null;
  /** O número já escrito («R$ 5,18 mi», «+0,9%»). */
  destaque: string;
  detalhe: string;
  /** F9c: a cor do cartão (régua em `sinalDoCartao`). */
  sinal: SinalDoCartao;
}

export type IdDaLista =
  | "converter"
  | "fieis"
  | "industria_que_faltou"
  | "recompra"
  | "industrias_abaixo"
  | "ampliar"
  | "prioridades";

export interface AcaoDoPlano {
  ordem: number;
  id:
    | "rede_de_sempre"
    | "confirmadas"
    | "portal"
    | "cotacoes_grandes"
    | "fieis"
    | "por_vendedor"
    | "sua_lista";
  /**
   * F9c: o trecho em NEGRITO da ação, como no plano de 24/11 («Ligar para o comprador da rede X e fechar o pedido mensal
   * de Y», «Fechar as cotações grandes em aberto:»…). A frase inteira é `fraseDaAcao(a)` = título + « » + texto.
   */
  titulo: string;
  /** O resto da frase, depois do título (o detalhe e os números). */
  texto: string;
  /** O dinheiro da ação (R$). */
  valor: number;
  /** Onde a ação mora no plano (lista + a chave da linha), para a tela levar até lá. */
  referencias: Array<{ lista: IdDaLista; chave: string }>;
}

/** A chance medida de um motivo (a mesma regra no mesmo ponto dos meses anteriores), com a base escrita. */
export interface TaxaDoPlano {
  id: MotivoDaFila | "cotacao_confirmada";
  /** O nome no plano («Fiel parado», «Converter»…). */
  rotulo: string;
  /** compraram ÷ base, só com base suficiente (≥ 30) — ou 1 na cotação confirmada; null = sem chance medida. */
  taxa: number | null;
  base: number;
  compraram: number;
  baseCurta: boolean;
  meses: MesDaAfericao[] | null;
  frase: string;
}

export interface LinhaDoQuantoVale {
  id:
    | "em_jogo"
    | "costuma_virar"
    | "projecao_espera"
    | "falta_meta"
    | "falta_ano_anterior";
  rotulo: string;
  valor: number | null;
  detalhe: string;
}

export interface QuantoVale {
  /** Em jogo da fila: por linha (rede ou cliente), o MAIOR dos motivos — nunca a soma. */
  emJogo: number;
  linhas: number;
  /** Linhas com dois motivos ou mais. */
  emMaisDeUmMotivo: number;
  /** A soma bruta de todos os motivos de todas as linhas (o que daria «somar as listas»). */
  somaBruta: number;
  /** Σ por linha do maior (valor do motivo × chance medida dele); a cotação confirmada pelo valor cheio. null = nenhuma taxa. */
  costumaVirar: number | null;
  /** Quanto do `costumaVirar` vem das cotações confirmadas (pelo valor cheio). */
  dasConfirmadas: number;
  /** Em jogo das linhas SEM chance medida (só cotação aberta / portal): fica fora do `costumaVirar`. */
  semChanceMedida: number;
  /** Projeção central − vendido; null sem projeção. */
  projecaoEspera: number | null;
  fechariaEm: number | null;
  /** O mesmo mês do ano anterior, fechado. */
  anoAnteriorFechou: number;
  faltaParaAnoAnterior: number;
  tabela: LinhaDoQuantoVale[];
  taxas: TaxaDoPlano[];
  /** «Leitura honesta» — só fatos medidos, sem promessa. */
  leitura: string;
}

export interface LinhaPorIndustria {
  id: number;
  nome: string;
  ativa: boolean;
  /** Vendido no mês até o "dados até". */
  vendido: number;
  /** Vendido no mês até o ponto da comparação (o último dia fechado). */
  vendidoNoPonto: number;
  /** O mês anterior e o mesmo mês do ano anterior até o mesmo ponto em dias úteis. */
  anterior: number;
  anoAnterior: number;
  /** vendidoNoPonto ÷ anterior − 1, em %. */
  variacaoPct: number | null;
  variacao: number;
  /** Clientes com venda no mês (até o "dados até") e no mês anterior até o ponto. */
  clientes: number;
  clientesAnterior: number;
  /** A projeção do BI da indústria (null = sem perfil). */
  projecao: number | null;
  /** SÓ gestor (para o REP as chaves não existem). */
  meta?: number;
  pctDaMeta?: number | null;
  faltaParaMeta?: number;
}

export interface LinhaVendedorDoPlano {
  chave: string;
  id: number | null;
  nome: string;
  semDono: boolean;
  /** Clientes ativos no cadastro com este dono. */
  clientesAtivos: number;
  vendido: number;
  vendidoNoPonto: number;
  anterior: number;
  variacaoPct: number | null;
  anoAnterior: number;
  /** Soma dos 6 meses fechados ÷ 6 (a carteira de hoje). */
  mediaMensal: number;
  emJogo: number;
  /** Linhas da fila dele (rede conta como UM cliente). */
  clientes: number;
  /** Valor das cotações vivas (abertas e confirmadas) das linhas dele. */
  cotacoesVivas: number;
  costumaVirar: number;
}

export interface LinhaConverter {
  /** «pedido|indústria» — estável. */
  chave: string;
  situacao: string;
  /** «CONFIRMADA» · «cotação» · «portal» (como o plano de 24/11). */
  rotuloSituacao: string;
  pedido: string;
  data: string;
  /** Dias corridos até o "dados até". */
  dias: number;
  cliente: ClienteDoPlano;
  grupo: GrupoDoPlano;
  industria: { id: number; nome: string };
  itens: number | null;
  valor: number;
  /** O que conta no em jogo: o valor, o saldo (comprada em parte) ou 0 (portal que parece duplicado). */
  emJogo: number;
  /** A última compra do cliente (qualquer indústria). */
  ultimaCompra: string | null;
  vendedor?: VendedorDoPlano;
  /** Marca a conferir: «comprou R$ X depois (parcial)» ou «a loja já comprou a indústria em DD/MM: pode ser o mesmo pedido». */
  aviso: string | null;
}

export interface LinhaFiel {
  chave: string;
  grupo: GrupoDoPlano;
  /** A loja que mais comprou nos 6 meses (o cliente avulso é ele mesmo). */
  cliente: ClienteDoPlano;
  /** As lojas da rede no escopo (vazio no cliente avulso). */
  lojas: ClienteDoPlano[];
  mesesComCompra: number;
  meses: number;
  /** Soma dos 6 meses ÷ 6 (a coluna do plano de 24/11). */
  mediaMensal: number;
  /** A mediana dos meses com compra (o em jogo da fila). */
  emJogo: number;
  ultimaCompra: string | null;
  diasParado: number | null;
  industriasHabituais: Array<{ id: number; nome: string }>;
  vendedor?: VendedorDoPlano;
}

export interface LinhaIndustriaQueFaltou {
  chave: string;
  grupo: GrupoDoPlano;
  industria: { id: number; nome: string };
  /** Lojas que compravam a indústria nos 6 meses. */
  lojasCompradoras: number;
  mesesComCompra: number;
  /** Soma dos 6 meses ÷ 6 da rede/cliente («média mensal somada»). */
  mediaMensal: number;
  /** A mediana dos meses com compra (o em jogo do par). */
  emJogo: number;
  ultimaCompra: string | null;
  /** A rede/o cliente comprou OUTRA indústria neste mês. */
  comprouOutraIndustriaNoMes: boolean;
  vendedor?: VendedorDoPlano;
}

export interface LojaQueFaltou {
  /** A chave da linha do par (o grupo × a indústria). */
  chave: string;
  cliente: ClienteDoPlano;
  /** O nome da rede (null = cliente avulso). */
  rede: string | null;
  industria: { id: number; nome: string };
  /** Os números DA LOJA nos 6 meses (a regra de entrada é a da rede: a loja pode ter menos de 4). */
  mesesComCompra: number;
  mediaMensal: number;
  ultimaCompra: string | null;
  comprouOutraIndustriaNoMes: boolean;
  vendedor?: VendedorDoPlano;
}

export interface LinhaRecompra {
  chave: string;
  tipo: "loja" | "rede";
  grupo: GrupoDoPlano;
  /** A loja (avulso) ou a loja da rede que comprou por último. */
  cliente: ClienteDoPlano;
  ritmoDias: number;
  ultimaCompra: string;
  /** «Devia comprar em». */
  vence: string;
  situacao: "vence" | "venceu" | "atrasada";
  /** «vence até 30/11» · «vencida» · «atrasada (1,5–3× o ritmo)». */
  rotuloSituacao: string;
  diasParado: number;
  compraMedia: number | null;
  /** O ticket típico (a mediana) — o em jogo. */
  emJogo: number;
  industriasPrincipais: Array<{ id: number; nome: string }>;
  vendedor?: VendedorDoPlano;
}

export interface LinhaIndustriaAbaixo {
  id: number;
  nome: string;
  meta: number;
  vendido: number;
  projecao: number | null;
  falta: number;
  /** Valor das cotações vivas (C/A) da indústria na lista «Converter». */
  cotacoesAbertas: number;
  /** Pares (rede/cliente) que compram a indústria na reta final e ainda não compraram. */
  clientes: number;
  emJogo: number;
  metaForaDaCurva: boolean;
}

export interface ParAbaixo {
  chave: string;
  industria: { id: number; nome: string };
  grupo: GrupoDoPlano;
  /** A loja que mais comprou a indústria na reta final. */
  cliente: ClienteDoPlano;
  vezes: number;
  meses: number;
  /** A média por vez (o em jogo do par). */
  emJogo: number;
  ultimaCompra: string | null;
  metaForaDaCurva: boolean;
  vendedor: VendedorDoPlano;
}

export interface ProdutoAOferecer {
  codigo: string;
  nome: string | null;
  clientes: number;
  base: number;
  percentual: number;
  selo: "POPULAR" | "EM ALTA" | "NICHO";
}

export interface AlvoDoAmpliar {
  prioridade: number;
  chave: string;
  grupo: GrupoDoPlano;
  cliente: ClienteDoPlano;
  industria: { id: number; nome: string };
  vendedor?: VendedorDoPlano;
  /** null = ainda não lidos (a 1ª montagem só escolhe os alvos). */
  produtos: ProdutoAOferecer[] | null;
  /** A frase quando não há produto («nada novo: já compra o que a carteira compra»). */
  vazio: string | null;
}

export interface LinhaDePrioridade {
  prioridade: number;
  chave: string;
  grupo: GrupoDoPlano;
  /** A loja do motivo que dá o em jogo (para quem ligar). */
  cliente: ClienteDoPlano;
  vendedor?: VendedorDoPlano;
  motivos: MotivoDaFila[];
  /** Os rótulos do plano de 24/11 («Converter», «Fiel parado»…), na ordem dele. */
  porQue: string[];
  /** Uma frase por item (cotação, indústria que faltou, recompra…) e a do «Ampliar». */
  oQueOferecer: string[];
  emJogo: number;
  motivoDoEmJogo: MotivoDaFila;
  /** O maior (valor do motivo × chance medida); a confirmada pelo valor cheio; null = nenhum motivo com chance medida. */
  costumaVirar: number | null;
  motivoDoCostumaVirar: MotivoDaFila | null;
  ultimaCompra: string | null;
  telefone: string | null;
}

export interface AcoesDoVendedor extends LinhaVendedorDoPlano {
  /** «NOME — R$ 1.464 mil em jogo em 47 clientes». */
  titulo: string;
  /** «Novembro até 27/11: R$ … (+16% sobre outubro no mesmo ponto) · cotações vivas: R$ … · costuma virar: R$ …». */
  subtitulo: string;
  acoes: LinhaDePrioridade[];
}

export interface ListaDoPlano<T> {
  id: IdDaLista;
  titulo: string;
  descricao: string;
  /** Os cabeçalhos de coluna do plano de 24/11, na ordem. */
  colunas: string[];
  linhas: T[];
}

export interface PlanoDoFechamento {
  versao: 1;
  cabecalho: { titulo: string; subtitulo: string };
  momento: MomentoDoPlano;
  retrato: { cartoes: CartaoDoRetrato[]; diz: string };
  acoes: AcaoDoPlano[];
  quantoVale: QuantoVale;
  porIndustria: { linhas: LinhaPorIndustria[]; nota: string };
  /** SÓ gestor. */
  porVendedor?: { linhas: LinhaVendedorDoPlano[]; nota: string };
  listas: {
    converter: ListaDoPlano<LinhaConverter> & {
      totais: {
        cotacoes: number;
        clientes: number;
        valor: number;
        confirmadas: number;
        valorConfirmadas: number;
        jaCompradas: number;
        valorJaCompradas: number;
      };
    };
    fieis: ListaDoPlano<LinhaFiel> & {
      totais: { linhas: number; mediaMensal: number; emJogo: number };
    };
    industriaQueFaltou: ListaDoPlano<LinhaIndustriaQueFaltou> & {
      colunasPorLoja: string[];
      porLoja: LojaQueFaltou[];
      totais: {
        pares: number;
        linhas: number;
        mediaMensal: number;
        emJogo: number;
      };
    };
    recompra: ListaDoPlano<LinhaRecompra> & {
      porSituacao: Record<
        "vence" | "venceu" | "atrasada",
        { quantidade: number; emJogo: number }
      >;
    };
    /** SÓ gestor. */
    industriasAbaixo?: ListaDoPlano<LinhaIndustriaAbaixo> & {
      colunasDosPares: string[];
      pares: ParAbaixo[];
    };
    ampliar: ListaDoPlano<AlvoDoAmpliar>;
  };
  prioridades: ListaDoPlano<LinhaDePrioridade>;
  /** SÓ gestor: as 10 primeiras ações de cada vendedor (do maior em jogo para o menor). */
  acoesPorVendedor?: { texto: string; vendedores: AcoesDoVendedor[] };
  limites: string[];
}

/* ── Formatação (o que o plano de 24/11 escrevia) ─────────────────────────────────────────────────────────────────── */

const intF = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 0 });
const decF = new Intl.NumberFormat("pt-BR", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
/** «R$ 476.140» — reais inteiros, como no plano. */
export const brlInteiro = (v: number) =>
  `${v < 0 ? "−" : ""}R$ ${intF.format(Math.abs(Math.round(v)))}`;
/** «R$ 3,08 mi» · «R$ 1.464 mil» · «R$ 540». */
export function brlCurto(v: number): string {
  const a = Math.abs(v);
  const s = v < 0 ? "−" : "";
  if (a >= 1e6) return `${s}R$ ${decF.format(a / 1e6)} mi`;
  if (a >= 1e3) return `${s}R$ ${intF.format(Math.round(a / 1e3))} mil`;
  return brlInteiro(v);
}
const pctInt = (v: number) => `${intF.format(Math.round(v))}%`;
const mesNome = (ym: number) => MESES[mesDo(ym) - 1]!;
const mesAno = (ym: number) => `${MESES[mesDo(ym) - 1]}/${anoDo(ym)}`;
const mesCurto = (ym: number) =>
  `${MESES[mesDo(ym) - 1]!.slice(0, 3)}/${String(anoDo(ym)).slice(2)}`;
const plural = (n: number, um: string, varios: string) =>
  `${intF.format(n)} ${n === 1 ? um : varios}`;
const listaComE = (xs: readonly string[]) =>
  xs.length <= 1
    ? (xs[0] ?? "")
    : `${xs.slice(0, -1).join(", ")} e ${xs[xs.length - 1]}`;
const comCodigo = (c: { id: number; nome: string }) => `${c.nome} (${c.id})`;

/* ── Montagem ─────────────────────────────────────────────────────────────────────────────────────────────────────── */

interface Base {
  x: EntradaDoPlano;
  ctx: CtxDoFechamento;
  gestor: boolean;
  /** D-17: a META (a da empresa) é um direito à parte da equipe: só com o PAPEL de gestor (`veMetaDaEntrada`). */
  veMeta: boolean;
  dadosAte: string;
  aberto: number;
  iniMes: string;
  fimMes: string;
  /** A última compra de cada cliente (qualquer indústria; o histórico inteiro da Carteira em Risco quando lido). */
  ultimaDoCliente: Map<number, string>;
  /** As linhas da fila por chave. */
  linhaDe: Map<string, LinhaDaFila>;
  taxas: Map<TaxaDoPlano["id"], TaxaDoPlano>;
}

const clienteDe = (b: Base, id: number): ClienteDoPlano => {
  const c = b.ctx.cli.get(id);
  return {
    id,
    nome: c?.nome || `Cliente ${id}`,
    telefone: c?.noEscopo ? (c.telefone ?? null) : null,
    /* F9c: o celular do WhatsApp (cli_fone3), com a MESMA guarda do telefone (a leitura já zera; o plano repete) */
    celular: c?.noEscopo ? (c.celular ?? null) : null,
  };
};
const grupoDaLinha = (l: LinhaDaFila): GrupoDoPlano => ({
  tipo: l.tipo,
  chave: l.chave,
  nome: l.nome,
  lojas: l.lojas.length,
});
const vendedorDe = (b: Base, clienteId: number): VendedorDoPlano => {
  const d = b.x.donoDe(clienteId);
  return { ...d, nome: d.semDono ? ROTULO_SEM_DONO : d.nome };
};
const vendedorDaLinha = (l: LinhaDaFila): VendedorDoPlano | undefined =>
  l.vendedorDaLinha
    ? {
        chave: l.vendedorDaLinha.chave,
        id: l.vendedorDaLinha.id,
        nome:
          l.vendedorDaLinha.chave === "sem-dono"
            ? ROTULO_SEM_DONO
            : l.vendedorDaLinha.nome,
        semDono: l.vendedorDaLinha.chave === "sem-dono",
      }
    : undefined;
/** `vendedor` só no gestor: o REP não recebe a chave (é a carteira dele inteira). */
const comVendedor = <T extends object>(
  b: Base,
  linha: T,
  v: () => VendedorDoPlano | undefined,
): T & { vendedor?: VendedorDoPlano } => {
  if (!b.gestor) return linha;
  const vend = v();
  return vend ? { ...linha, vendedor: vend } : linha;
};

/** A loja de um grupo que mais vendeu entre `de` e `ate` (opcionalmente numa indústria); reserva: a 1ª da linha. */
function lojaQueMaisComprou(
  b: Base,
  l: LinhaDaFila,
  de: string,
  ate: string,
  industriaId?: number,
): number {
  const ids = new Set(l.lojas.map((x) => x.id));
  const soma = new Map<number, number>();
  for (const v of b.ctx.vendas) {
    if (!ids.has(v.clienteId) || v.data < de || v.data > ate) continue;
    if (industriaId !== undefined && v.industriaId !== industriaId) continue;
    soma.set(v.clienteId, (soma.get(v.clienteId) ?? 0) + v.valor);
  }
  let melhor = l.lojas[0]?.id ?? 0;
  let valor = -Infinity;
  for (const x of l.lojas) {
    const s = soma.get(x.id) ?? 0;
    if (s > valor) {
      valor = s;
      melhor = x.id;
    }
  }
  return melhor;
}

const inicioDoCostume = (b: Base) =>
  isoDe(b.aberto - b.x.regra.mesesDoCostume, 1);
const fimDoCostume = (b: Base) =>
  isoDe(b.aberto - 1, ultimoDiaDoMes(anoDo(b.aberto - 1), mesDo(b.aberto - 1)));

/** A loja da linha para quem ligar: a do motivo que dá o em jogo. */
function lojaPrincipal(b: Base, l: LinhaDaFila): number {
  switch (l.motivoDoEmJogo) {
    case "cotacao":
      return l.cotacoes[0]?.loja.id ?? l.lojas[0]!.id;
    case "portal":
      return l.portal[0]?.loja.id ?? l.lojas[0]!.id;
    case "recompra_vencendo":
      return l.recompra[0]?.loja.id ?? l.lojas[0]!.id;
    case "de_sempre_que_faltou":
      return l.industrias[0]?.lojas[0]?.id ?? l.lojas[0]!.id;
    case "industria_abaixo_da_meta":
      return l.abaixoDaMeta?.[0]?.lojas[0]?.id ?? l.lojas[0]!.id;
    default:
      return lojaQueMaisComprou(b, l, inicioDoCostume(b), fimDoCostume(b));
  }
}

/* ── As taxas (a chance medida de cada motivo) ───────────────────────────────────────────────────────────────────── */

function periodoDe(meses: readonly MesDaAfericao[]): string {
  if (meses.length === 0) return "";
  const de = meses[0]!;
  const ate = meses[meses.length - 1]!;
  return `${p2(de.mes)}/${de.ano} a ${p2(ate.mes)}/${ate.ano}`;
}

function taxaDe(
  b: Base,
  id: MotivoDaFila,
  af: Aferido | null | undefined,
  oQue: string,
): TaxaDoPlano {
  const rotulo = MOTIVO_NO_PLANO[id];
  if (!af)
    return {
      id,
      rotulo,
      taxa: null,
      base: 0,
      compraram: 0,
      baseCurta: true,
      meses: null,
      frase: `${rotulo}: sem medição nesta resposta (os dados para reaplicar a regra nos meses anteriores não foram lidos).`,
    };
  const curta = af.base < b.x.regra.baseMinima;
  return {
    id,
    rotulo,
    taxa: curta || af.base === 0 ? null : af.compraram / af.base,
    base: af.base,
    compraram: af.compraram,
    baseCurta: curta,
    meses: af.meses,
    frase: curta
      ? `${rotulo}: base curta para dizer a chance — ${plural(af.base, "caso", "casos")} parecido${af.base === 1 ? "" : "s"} em ${b.x.regra.mesesDaAfericao} meses (${periodoDe(af.meses)}).`
      : `${rotulo}: nos ${b.x.regra.mesesDaAfericao} meses anteriores (${periodoDe(af.meses)}), no mesmo ponto do mês, ${af.compraram} de ${af.base} ${oQue} compraram até o fim do mês (${pctInt((af.compraram / af.base) * 100)}).`,
  };
}

function montarTaxas(b: Base): Map<TaxaDoPlano["id"], TaxaDoPlano> {
  const { x } = b;
  const out = new Map<TaxaDoPlano["id"], TaxaDoPlano>();
  /* Cotação aberta e pedido do portal: SEM chance medida. A cotação que vira pedido muda de situação sem deixar rastro (a
     base são só as que CONTINUAM cotação: viés de sobrevivente), e a base de 24/11 (21 cotações) era em 2/3 de cotações que
     só existiam no laboratório (F7, plano S: 40 marcadas E). As contagens vão na frase; a taxa, não. */
  const antigas = (x.ctx.e.cotacoesAntigas ?? []).filter((c) => {
    const cli = x.ctx.cli.get(c.clienteId);
    const ind = x.ctx.ind.get(c.industriaId);
    return (
      (x.ctx.e.gestor || cli?.noEscopo) && (x.ctx.e.gestor || ind?.noEscopo)
    );
  });
  const seguidas = antigas.filter((c) => c.seguida).length;
  const ano = anoDo(b.aberto) - 1;
  const ateAntigas = somaDias(b.dadosAte, -61);
  out.set("cotacao", {
    id: "cotacao",
    rotulo: MOTIVO_NO_PLANO.cotacao,
    taxa: null,
    base: antigas.length,
    compraram: seguidas,
    baseCurta: true,
    meses: null,
    frase:
      x.ctx.e.cotacoesAntigas === undefined || x.ctx.e.cotacoesAntigas === null
        ? "Converter (cotação aberta): sem chance medida — a cotação que vira pedido muda de situação sem deixar rastro."
        : `Converter (cotação aberta): sem chance medida. A cotação que vira pedido muda de situação sem deixar rastro; das ${plural(antigas.length, "cotação", "cotações")} de 01/01/${ano} a ${dataBrAno(ateAntigas)} que continuam cotação, ${seguidas} ${seguidas === 1 ? "teve" : "tiveram"} compra da mesma indústria em até 30 dias — base curta e só de quem não virou pedido.`,
  });
  out.set("cotacao_confirmada", {
    id: "cotacao_confirmada",
    rotulo: "Cotação confirmada",
    taxa: 1,
    base: 0,
    compraram: 0,
    baseCurta: true,
    meses: null,
    frase: `Cotação confirmada entra pelo valor cheio (a regra do plano de 24/11${x.ctx.e.confirmadaDesde ? `; a situação existe desde ${dataBrAno(x.ctx.e.confirmadaDesde)}` : ""}, então não há histórico de quantas viram pedido).`,
  });
  out.set("portal", {
    id: "portal",
    rotulo: MOTIVO_NO_PLANO.portal,
    taxa: null,
    base: 0,
    compraram: 0,
    baseCurta: true,
    meses: null,
    frase:
      "Pedido do portal: sem chance medida (é o pedido que o lojista já fez, aguardando você conferir; o que parece duplicado fica fora do em jogo).",
  });
  out.set(
    "de_sempre_que_faltou",
    taxaDe(
      b,
      "de_sempre_que_faltou",
      x.afericoes.deSempre,
      "pares rede/cliente × indústria de sempre que ainda não tinham comprado a indústria",
    ),
  );
  out.set(
    "fiel_sem_compra",
    taxaDe(
      b,
      "fiel_sem_compra",
      x.afericoes.fiel,
      "fiéis que ainda não tinham comprado nada no mês",
    ),
  );
  out.set(
    "recompra_vencendo",
    taxaDe(
      b,
      "recompra_vencendo",
      x.afericoes.recompra,
      "clientes (rede conta como um) cuja recompra vencia até o fim do mês",
    ),
  );
  if (b.veMeta && x.afericoes.meta)
    out.set(
      "industria_abaixo_da_meta",
      taxaDe(
        b,
        "industria_abaixo_da_meta",
        x.afericoes.meta,
        "pares que compram a indústria na reta final e ainda não a tinham comprado",
      ),
    );
  return out;
}

/** O «costuma virar» de uma linha: o maior (valor do motivo × chance); a confirmada pelo valor cheio. */
function costumaVirarDa(
  b: Base,
  l: LinhaDaFila,
): {
  valor: number | null;
  motivo: MotivoDaFila | null;
  dasConfirmadas: number;
} {
  let melhor: number | null = null;
  let motivo: MotivoDaFila | null = null;
  let dasConfirmadas = 0;
  for (const d of l.detalhes) {
    let v: number | null = null;
    if (d.motivo === "cotacao") {
      const conf = cotacoesQueContam(l.cotacoes).filter(
        (c) => c.situacao === "A" || c.situacao === "CC",
      );
      if (conf.length) v = somaArred(conf.map(valorQueConta));
    } else if (d.motivo !== "portal") {
      const t = b.taxas.get(d.motivo)?.taxa ?? null;
      if (t !== null) v = arred2(d.valor * t);
    }
    if (v !== null && (melhor === null || v > melhor)) {
      melhor = v;
      motivo = d.motivo;
    }
  }
  if (motivo === "cotacao") dasConfirmadas = melhor ?? 0;
  return { valor: melhor, motivo, dasConfirmadas };
}

/* ── «O que oferecer»: uma frase por item, como no plano de 24/11 ─────────────────────────────────────────────────── */

function textoDoDocumento(d: DocumentoDaFila, portal: boolean): string {
  const itens =
    d.itens !== undefined ? ` — ${plural(d.itens, "item", "itens")}` : "";
  const tipo = portal
    ? "Pedido do portal"
    : d.situacao === "A" || d.situacao === "CC"
      ? "Cotação CONFIRMADA"
      : "Cotação";
  const marca = d.compraParcial
    ? ` — comprou ${brlInteiro(d.compraParcial.comprado)} depois (parcial): vale o saldo de ${brlInteiro(d.compraParcial.saldo)}`
    : d.compraDepois
      ? ` — a loja já comprou a indústria em ${dataBr(d.compraDepois)}: pode ser o mesmo pedido`
      : "";
  return `${tipo} nº ${d.pedido} ${d.industria.nome} de ${dataBrAno(d.data)}${itens} (${brlInteiro(d.valor)})${marca}`;
}

const ROTULO_DA_SITUACAO_DA_RECOMPRA = (
  s: "vence" | "venceu" | "atrasada",
  fimMes: string,
) =>
  s === "vence"
    ? `vence até ${dataBr(fimMes)}`
    : s === "venceu"
      ? "vencida"
      : "atrasada (1,5–3× o ritmo)";

function oQueOferecerDa(
  b: Base,
  l: LinhaDaFila,
  ampliar: AlvoDoAmpliar | undefined,
): string[] {
  const mes = mesNome(b.aberto);
  const out: string[] = [];
  for (const m of ORDEM_DO_POR_QUE) {
    if (!l.motivos.includes(m)) continue;
    if (m === "portal")
      for (const d of l.portal) out.push(textoDoDocumento(d, true));
    else if (m === "cotacao")
      for (const d of l.cotacoes) out.push(textoDoDocumento(d, false));
    else if (m === "fiel_sem_compra" && l.fiel)
      out.push(
        `Comprou em ${l.fiel.mesesComCompra} dos últimos ${l.fiel.meses} meses e nada em ${mes}` +
          (l.fiel.industriasHabituais?.length
            ? `; habituais: ${l.fiel.industriasHabituais.map((i) => i.nome).join(", ")}`
            : ""),
      );
    else if (m === "de_sempre_que_faltou")
      for (const i of l.industrias)
        out.push(
          `${i.nome}: comprou em ${i.mesesComCompra} dos últimos ${b.x.regra.mesesDoCostume} meses (média ${brlInteiro(i.mediaMensal)}/mês; costuma vir ${brlInteiro(i.emJogo)}) e não comprou em ${mes}`,
        );
    else if (m === "recompra_vencendo")
      for (const r of l.recompra)
        out.push(
          `${r.tipo === "rede" ? "A rede compra" : "Compra"} a cada ${r.ritmoDias} dias; última ${dataBrAno(r.ultimaCompra)} (${ROTULO_DA_SITUACAO_DA_RECOMPRA(r.situacao, b.fimMes)})`,
        );
    else if (m === "industria_abaixo_da_meta")
      for (const i of l.abaixoDaMeta ?? [])
        out.push(
          `${i.nome}: comprou na reta final do mês (depois do ${b.ctx.n}º dia útil) em ${i.vezes} dos últimos ${i.meses} meses (média ${brlInteiro(i.emJogo)} por vez) e não comprou ${i.nome} em ${mes}`,
        );
  }
  if (ampliar?.produtos?.length)
    out.push(
      `Ampliar ${ampliar.industria.nome}: ${ampliar.produtos
        .slice(0, PRODUTOS_NA_FRASE)
        .map((p) => `${p.codigo} (${p.clientes} de ${p.base})`)
        .join(", ")}`,
    );
  return out;
}

/* ── D. As listas ─────────────────────────────────────────────────────────────────────────────────────────────────── */

function listaConverter(b: Base): PlanoDoFechamento["listas"]["converter"] {
  const { fila } = b.x;
  const linhas: LinhaConverter[] = [];
  for (const l of fila.linhas)
    for (const [portal, docs] of [
      [true, l.portal],
      [false, l.cotacoes],
    ] as const)
      for (const d of docs) {
        const confirmada = d.situacao === "A" || d.situacao === "CC";
        linhas.push(
          comVendedor(
            b,
            {
              chave: `${d.pedido}|${d.industria.id}`,
              situacao: d.situacao,
              rotuloSituacao: portal
                ? "portal"
                : confirmada
                  ? "CONFIRMADA"
                  : "cotação",
              pedido: d.pedido,
              data: d.data,
              dias: d.dias,
              cliente: clienteDe(b, d.loja.id),
              grupo: grupoDaLinha(l),
              industria: d.industria,
              itens: d.itens ?? null,
              valor: d.valor,
              emJogo: portal && d.compraDepois ? 0 : arred2(valorQueConta(d)),
              ultimaCompra: b.ultimaDoCliente.get(d.loja.id) ?? null,
              aviso: d.compraParcial
                ? `comprou ${brlInteiro(d.compraParcial.comprado)} da indústria depois (parcial, a última em ${dataBr(d.compraParcial.ultimaCompra)}): vale o saldo de ${brlInteiro(d.compraParcial.saldo)}`
                : portal && d.compraDepois
                  ? `a loja já comprou a indústria em ${dataBr(d.compraDepois)}: pode ser o mesmo pedido (fica fora do em jogo)`
                  : null,
            },
            () => vendedorDe(b, d.loja.id),
          ),
        );
      }
  const rank = (x: LinhaConverter) =>
    x.rotuloSituacao === "portal"
      ? x.emJogo > 0
        ? 0
        : 3
      : x.rotuloSituacao === "CONFIRMADA"
        ? 1
        : 2;
  linhas.sort(
    (x, y) =>
      rank(x) - rank(y) || y.valor - x.valor || x.chave.localeCompare(y.chave),
  );
  const conf = linhas.filter((x) => x.rotuloSituacao === "CONFIRMADA");
  const cot = linhas.filter((x) => x.rotuloSituacao !== "portal");
  return {
    id: "converter",
    titulo: `1. Converter — cotações dos últimos ${b.x.regra.diasDaCotacaoViva} dias que ainda não viraram venda`,
    descricao:
      `Situações C (cotação), A (cotação confirmada) e J (pedido do portal); clientes e indústrias ativos; sai a cotação quando o cliente já comprou daquela indústria, na data dela ou depois, o valor inteiro (${plural(fila.cotacoesJaCompradas.quantidade, "caso", "casos")}, ${brlInteiro(fila.cotacoesJaCompradas.valor)}); a comprada só em parte fica, valendo o saldo. ` +
      `${b.taxas.get("cotacao")!.frase} ${b.taxas.get("cotacao_confirmada")!.frase}`,
    colunas: b.gestor
      ? [
          "Situação",
          "Nº",
          "Data",
          "Cliente",
          "Indústria",
          "Itens",
          "Valor",
          "Última compra",
          "Vendedor",
          "Telefone",
        ]
      : [
          "Situação",
          "Nº",
          "Data",
          "Cliente",
          "Indústria",
          "Itens",
          "Valor",
          "Última compra",
          "Telefone",
        ],
    linhas,
    totais: {
      cotacoes: cot.length,
      clientes: new Set(cot.map((x) => x.cliente.id)).size,
      valor: somaArred(cot.map((x) => x.valor)),
      confirmadas: conf.length,
      valorConfirmadas: somaArred(conf.map((x) => x.valor)),
      jaCompradas: fila.cotacoesJaCompradas.quantidade,
      valorJaCompradas: fila.cotacoesJaCompradas.valor,
    },
  };
}

function listaFieis(b: Base): PlanoDoFechamento["listas"]["fieis"] {
  const t = b.taxas.get("fiel_sem_compra")!;
  const linhas: LinhaFiel[] = [];
  for (const l of b.x.fila.linhas) {
    if (!l.fiel) continue;
    const principal = lojaQueMaisComprou(
      b,
      l,
      inicioDoCostume(b),
      fimDoCostume(b),
    );
    linhas.push(
      comVendedor(
        b,
        {
          chave: l.chave,
          grupo: grupoDaLinha(l),
          cliente: clienteDe(b, principal),
          lojas:
            l.tipo === "rede" ? l.lojas.map((x) => clienteDe(b, x.id)) : [],
          mesesComCompra: l.fiel.mesesComCompra,
          meses: l.fiel.meses,
          mediaMensal: l.fiel.mediaMensal ?? 0,
          emJogo: l.fiel.emJogo,
          ultimaCompra: l.fiel.ultimaCompra,
          diasParado: l.fiel.ultimaCompra
            ? diasEntre(l.fiel.ultimaCompra, b.dadosAte)
            : null,
          industriasHabituais: l.fiel.industriasHabituais ?? [],
        },
        () => vendedorDaLinha(l),
      ),
    );
  }
  linhas.sort(
    (x, y) => y.mediaMensal - x.mediaMensal || x.chave.localeCompare(y.chave),
  );
  const media = somaArred(linhas.map((x) => x.mediaMensal));
  return {
    id: "fieis",
    titulo: `2. Cobrar os fiéis — compraram em ${b.x.regra.mesesMinimos} ou mais dos últimos ${b.x.regra.mesesDoCostume} meses e nada em ${mesNome(b.aberto)}`,
    descricao: `${plural(linhas.length, "cliente ou rede", "clientes ou redes")} (rede conta como um: a rede que comprou por outra loja não está parada), média somada de ${brlInteiro(media)} por mês. ${t.frase}`,
    colunas: b.gestor
      ? [
          "Cliente",
          "Meses c/ compra (de 6)",
          "Média mensal",
          "Última compra",
          "Dias parado",
          "Indústrias habituais",
          "Vendedor",
          "Telefone",
        ]
      : [
          "Cliente",
          "Meses c/ compra (de 6)",
          "Média mensal",
          "Última compra",
          "Dias parado",
          "Indústrias habituais",
          "Telefone",
        ],
    linhas,
    totais: {
      linhas: linhas.length,
      mediaMensal: media,
      emJogo: somaArred(linhas.map((x) => x.emJogo)),
    },
  };
}

function listaIndustriaQueFaltou(
  b: Base,
): PlanoDoFechamento["listas"]["industriaQueFaltou"] {
  const { ctx } = b;
  const ini = inicioDoCostume(b);
  const fim = fimDoCostume(b);
  /* por loja × indústria nos 6 meses (cliente e indústria ativos) e o que cada loja/grupo comprou no mês */
  const mesesDaLoja = new Map<string, Map<number, number>>();
  const ultimaDaLoja = new Map<string, string>();
  const noMesLoja = new Map<number, Set<number>>();
  const noMesGrupo = new Map<string, Set<number>>();
  for (const v of ctx.vendas) {
    if (!(ctx.cli.get(v.clienteId)?.ativo ?? false)) continue;
    if (v.data >= b.iniMes) {
      if (v.valor <= 0) continue;
      let s = noMesLoja.get(v.clienteId);
      if (!s) noMesLoja.set(v.clienteId, (s = new Set()));
      s.add(v.industriaId);
      const g = b.x.grupoDe(v.clienteId).chave;
      let sg = noMesGrupo.get(g);
      if (!sg) noMesGrupo.set(g, (sg = new Set()));
      sg.add(v.industriaId);
      continue;
    }
    if (v.data < ini || v.data > fim) continue;
    if (!(ctx.ind.get(v.industriaId)?.ativa ?? false)) continue;
    const k = `${v.clienteId}|${v.industriaId}`;
    let m = mesesDaLoja.get(k);
    if (!m) mesesDaLoja.set(k, (m = new Map()));
    const ym = ymDaData(v.data);
    m.set(ym, (m.get(ym) ?? 0) + v.valor);
    if (v.valor > 0 && (ultimaDaLoja.get(k) ?? "") < v.data)
      ultimaDaLoja.set(k, v.data);
  }
  const outra = (s: Set<number> | undefined, ind: number) =>
    !!s && [...s].some((x) => x !== ind);
  const linhas: LinhaIndustriaQueFaltou[] = [];
  const porLoja: LojaQueFaltou[] = [];
  for (const l of b.x.fila.linhas)
    for (const i of l.industrias) {
      const chave = `${l.chave}|${i.id}`;
      const lojasQueCompravam = i.lojas.filter((x) => x.comprava);
      linhas.push(
        comVendedor(
          b,
          {
            chave,
            grupo: grupoDaLinha(l),
            industria: { id: i.id, nome: i.nome },
            lojasCompradoras: i.lojasCompradoras,
            mesesComCompra: i.mesesComCompra,
            mediaMensal: i.mediaMensal,
            emJogo: i.emJogo,
            ultimaCompra: i.ultimaCompra,
            comprouOutraIndustriaNoMes: outra(noMesGrupo.get(l.chave), i.id),
          },
          () =>
            lojasQueCompravam[0]
              ? vendedorDe(b, lojasQueCompravam[0].id)
              : vendedorDaLinha(l),
        ),
      );
      for (const x of lojasQueCompravam) {
        const k = `${x.id}|${i.id}`;
        const m = mesesDaLoja.get(k);
        const soma = m ? [...m.values()].reduce((s, y) => s + y, 0) : 0;
        porLoja.push(
          comVendedor(
            b,
            {
              chave,
              cliente: clienteDe(b, x.id),
              rede: l.tipo === "rede" ? l.nome : null,
              industria: { id: i.id, nome: i.nome },
              mesesComCompra: m
                ? [...m.values()].filter((y) => y > 0).length
                : 0,
              mediaMensal: arred2(soma / b.x.regra.mesesDoCostume),
              ultimaCompra: ultimaDaLoja.get(k) ?? null,
              comprouOutraIndustriaNoMes: outra(noMesLoja.get(x.id), i.id),
            },
            () => vendedorDe(b, x.id),
          ),
        );
      }
    }
  linhas.sort(
    (x, y) => y.mediaMensal - x.mediaMensal || x.chave.localeCompare(y.chave),
  );
  porLoja.sort(
    (x, y) =>
      y.mediaMensal - x.mediaMensal ||
      x.chave.localeCompare(y.chave) ||
      x.cliente.id - y.cliente.id,
  );
  const t = b.taxas.get("de_sempre_que_faltou")!;
  const media = somaArred(linhas.map((x) => x.mediaMensal));
  return {
    id: "industria_que_faltou",
    titulo: `2b. A indústria de sempre que faltou — rede ou cliente × indústria comprado em ${b.x.regra.mesesMinimos}+ dos últimos ${b.x.regra.mesesDoCostume} meses e não em ${mesNome(b.aberto)}`,
    descricao: `${plural(linhas.length, "par", "pares")} em ${plural(new Set(linhas.map((x) => x.grupo.chave)).size, "cliente ou rede", "clientes ou redes")}, média somada ${brlInteiro(media)}/mês. A regra é da REDE (a loja que não comprou porque a rede comprou por outra loja não está faltando); a lista por loja mostra as lojas que compravam a indústria. Pega o cliente que comprou outras marcas no mês mas deixou de comprar a de sempre. ${t.frase}`,
    colunas: b.gestor
      ? [
          "Rede ou cliente",
          "Indústria",
          "Lojas",
          "Média mensal somada",
          "Última compra",
          "Vendedor",
        ]
      : [
          "Rede ou cliente",
          "Indústria",
          "Lojas",
          "Média mensal somada",
          "Última compra",
        ],
    linhas,
    colunasPorLoja: b.gestor
      ? [
          "Cód.",
          "Cliente",
          "Rede",
          "Indústria",
          "Meses c/ compra (de 6)",
          "Média mensal da indústria",
          "Última compra da indústria",
          "Comprou outra marca no mês",
          "Vendedor",
          "Telefone",
        ]
      : [
          "Cód.",
          "Cliente",
          "Rede",
          "Indústria",
          "Meses c/ compra (de 6)",
          "Média mensal da indústria",
          "Última compra da indústria",
          "Comprou outra marca no mês",
          "Telefone",
        ],
    porLoja,
    totais: {
      pares: linhas.length,
      linhas: new Set(linhas.map((x) => x.grupo.chave)).size,
      mediaMensal: media,
      emJogo: somaArred(linhas.map((x) => x.emJogo)),
    },
  };
}

function listaRecompra(b: Base): PlanoDoFechamento["listas"]["recompra"] {
  const linhas: LinhaRecompra[] = [];
  for (const l of b.x.fila.linhas)
    for (const r of l.recompra)
      linhas.push(
        comVendedor(
          b,
          {
            chave: `${l.chave}|${r.tipo}:${r.loja.id}`,
            tipo: r.tipo,
            grupo: grupoDaLinha(l),
            cliente: clienteDe(b, r.loja.id),
            ritmoDias: r.ritmoDias,
            ultimaCompra: r.ultimaCompra,
            vence: r.vence,
            situacao: r.situacao,
            rotuloSituacao: ROTULO_DA_SITUACAO_DA_RECOMPRA(
              r.situacao,
              b.fimMes,
            ),
            diasParado: r.diasParado,
            compraMedia: r.compraMedia ?? null,
            emJogo: r.ticket,
            industriasPrincipais: r.industriasPrincipais ?? [],
          },
          () =>
            r.tipo === "rede" ? vendedorDaLinha(l) : vendedorDe(b, r.loja.id),
        ),
      );
  linhas.sort(
    (x, y) =>
      (y.compraMedia ?? y.emJogo) - (x.compraMedia ?? x.emJogo) ||
      x.chave.localeCompare(y.chave),
  );
  const porSituacao = {
    vence: { quantidade: 0, emJogo: 0 },
    venceu: { quantidade: 0, emJogo: 0 },
    atrasada: { quantidade: 0, emJogo: 0 },
  };
  for (const r of linhas) {
    porSituacao[r.situacao].quantidade++;
    porSituacao[r.situacao].emJogo += r.emJogo;
  }
  for (const s of Object.values(porSituacao)) s.emJogo = arred2(s.emJogo);
  const t = b.taxas.get("recompra_vencendo")!;
  return {
    id: "recompra",
    titulo: `3. Recompra vencida — o ritmo de compra do cliente vence até ${dataBr(b.fimMes)}`,
    descricao:
      `Ritmo = mediana dos dias entre as compras (a regra da Carteira em Risco: uma compra por dia; rede conta como UM cliente, somando as lojas). Entram os ativos com 3+ compras, parados há até 180 dias e há menos de 3 vezes o ritmo (acima disso é «perdido»). Em jogo = o ticket típico (a mediana do valor por dia de compra nos 12 meses); a coluna mostra a compra média. ${t.frase} ` +
      `${ROTULO_DA_SITUACAO_DA_RECOMPRA("vence", b.fimMes)}: ${porSituacao.vence.quantidade} (${brlInteiro(porSituacao.vence.emJogo)}) · vencida: ${porSituacao.venceu.quantidade} (${brlInteiro(porSituacao.venceu.emJogo)}) · atrasada (1,5–3× o ritmo): ${porSituacao.atrasada.quantidade} (${brlInteiro(porSituacao.atrasada.emJogo)}).`,
    colunas: b.gestor
      ? [
          "Cliente",
          "Ritmo (dias)",
          "Última compra",
          "Devia comprar em",
          "Situação",
          "Compra média",
          "Indústria principal",
          "Vendedor",
          "Telefone",
        ]
      : [
          "Cliente",
          "Ritmo (dias)",
          "Última compra",
          "Devia comprar em",
          "Situação",
          "Compra média",
          "Indústria principal",
          "Telefone",
        ],
    linhas,
    porSituacao,
  };
}

function listaIndustriasAbaixo(
  b: Base,
  converter: PlanoDoFechamento["listas"]["converter"],
): NonNullable<PlanoDoFechamento["listas"]["industriasAbaixo"]> {
  const { fila } = b.x;
  const pares: ParAbaixo[] = [];
  for (const l of fila.linhas)
    for (const i of l.abaixoDaMeta ?? []) {
      const loja = i.lojas[0]?.id ?? l.lojas[0]!.id;
      pares.push({
        chave: `${l.chave}|${i.id}`,
        industria: { id: i.id, nome: i.nome },
        grupo: grupoDaLinha(l),
        cliente: clienteDe(b, loja),
        vezes: i.vezes,
        meses: i.meses,
        emJogo: i.emJogo,
        ultimaCompra: i.ultimaCompra,
        metaForaDaCurva: i.metaForaDaCurva,
        vendedor: vendedorDe(b, loja),
      });
    }
  pares.sort((x, y) => y.emJogo - x.emJogo || x.chave.localeCompare(y.chave));
  const linhas: LinhaIndustriaAbaixo[] = (
    fila.industriasAbaixoDaMeta ?? []
  ).map((i) => {
    const dela = pares.filter((p) => p.industria.id === i.id);
    return {
      id: i.id,
      nome: i.nome,
      meta: i.meta,
      vendido: i.vendido,
      projecao: i.projecao,
      falta: arred2(Math.max(0, i.meta - i.vendido)),
      cotacoesAbertas: somaArred(
        converter.linhas
          .filter(
            (c) => c.industria.id === i.id && c.rotuloSituacao !== "portal",
          )
          .map((c) => c.valor),
      ),
      clientes: dela.length,
      emJogo: somaArred(dela.map((p) => p.emJogo)),
      metaForaDaCurva: i.metaForaDaCurva,
    };
  });
  linhas.sort((x, y) => y.falta - x.falta || x.id - y.id);
  const t = b.taxas.get("industria_abaixo_da_meta");
  return {
    id: "industrias_abaixo",
    titulo:
      "4. Indústrias abaixo da meta — quem costuma comprar delas na reta final e ainda não comprou",
    descricao:
      `Indústria abaixo da meta = projeção do BI menor que a meta. Entra a rede ou o cliente que comprou dela depois deste mesmo ponto do mês (o ${b.ctx.n}º dia útil) em pelo menos ${b.x.regra.mesesMinimosDaRetaFinal} dos últimos ${b.x.regra.mesesDoCostume} meses e não a comprou neste mês. Em jogo = a média por vez. Meta acima de 2 vezes o costume da indústria leva o aviso «meta fora da curva». ${t?.frase ?? ""}`.trim(),
    colunas: [
      "Indústria",
      "Meta",
      "Vendido",
      "Projeção BI",
      "Falta p/ meta",
      "Cotações abertas",
      "Clientes de reta final",
      "Em jogo (média por vez)",
    ],
    linhas,
    colunasDosPares: [
      "Indústria",
      "Cliente",
      "Vezes na reta final (de 6 meses)",
      "Média por vez",
      "Última compra da indústria",
      "Vendedor",
      "Telefone",
    ],
    pares,
  };
}

/** A indústria do «Ampliar» de uma linha: a da cotação aberta (a maior), senão a principal do motivo. */
function industriaDoAmpliar(
  l: LinhaDaFila,
): { id: number; nome: string } | null {
  const c = l.cotacoes[0] ?? l.portal[0];
  if (c) return c.industria;
  if (l.industrias[0])
    return { id: l.industrias[0].id, nome: l.industrias[0].nome };
  if (l.abaixoDaMeta?.[0])
    return { id: l.abaixoDaMeta[0].id, nome: l.abaixoDaMeta[0].nome };
  const r = l.recompra[0]?.industriasPrincipais?.[0];
  if (r) return r;
  return l.fiel?.industriasHabituais?.[0] ?? null;
}

/* ── A ── Retrato ─────────────────────────────────────────────────────────────────────────────────────────────────── */

function cartoes(b: Base): CartaoDoRetrato[] {
  const r = b.x.retrato;
  const { ctx } = b;
  const iniMes = b.iniMes;
  const doMes = ctx.vendas.filter(
    (v) => v.data >= iniMes && v.data <= b.dadosAte,
  );
  const pedidos = doMes.reduce((s, v) => s + (v.pedidos ?? 0), 0);
  const temPedidos = doMes.some((v) => v.pedidos !== undefined);
  const clientes = new Set(doMes.map((v) => v.clienteId)).size;
  const ant = r.mesAnterior;
  const aa = r.anoAnterior;
  const clientesAnt = ant.ponto
    ? new Set(
        ctx.vendas
          .filter(
            (v) => v.data >= isoDe(b.aberto - 1, 1) && v.data <= ant.ponto!,
          )
          .map((v) => v.clienteId),
      ).size
    : 0;
  const fechouAno = fechouNoMes(b, b.aberto - 12);
  const pc = r.pontoDaComparacao;
  const out: CartaoDoRetrato[] = [
    {
      id: "vendido",
      titulo: `${cap(mesNome(b.aberto))} até ${dataBr(b.dadosAte)} (${plural(r.diasUteis.ate, "dia útil", "dias úteis")})`,
      valor: r.vendido,
      destaque: brlCurto(r.vendido),
      sinal: "neutro",
      detalhe:
        (temPedidos ? `${plural(pedidos, "pedido", "pedidos")} · ` : "") +
        plural(clientes, "cliente", "clientes") +
        (r.diaEmAndamento
          ? ` · o dia ${dataBr(b.dadosAte)} ainda está correndo`
          : ""),
    },
    {
      id: "mes_anterior",
      titulo: `${cap(mesNome(b.aberto - 1))} no mesmo ponto (${ant.ponto ? `até ${dataBr(ant.ponto)}, ${pc.diasUteis} d.u.` : "sem ponto"})`,
      valor: ant.variacaoPct,
      destaque: ant.variacaoPct === null ? "—" : pct(ant.variacaoPct),
      sinal: sinalDoCartao({
        id: "mes_anterior",
        variacaoPct: ant.variacaoPct,
      }),
      detalhe: `${brlCurto(ant.vendido)} em ${mesNome(b.aberto - 1).slice(0, 3)} · ${plural(clientesAnt, "cliente", "clientes")}`,
    },
    {
      id: "ano_anterior",
      titulo: `${cap(mesAno(b.aberto - 12))} no mesmo ponto (${aa.ponto ? `até ${dataBrAno(aa.ponto)}` : "sem ponto"})`,
      valor: aa.variacaoPct,
      destaque: aa.variacaoPct === null ? "—" : pct(aa.variacaoPct),
      sinal: sinalDoCartao({ id: "ano_anterior", variacaoPct: aa.variacaoPct }),
      detalhe: `${brlCurto(aa.vendido)} · o mês fechou em ${brlCurto(fechouAno)}`,
    },
  ];
  if (b.veMeta && r.meta)
    out.push({
      id: "meta",
      titulo: "Meta do mês (indústrias ativas)",
      valor: r.meta.meta,
      destaque: brlCurto(r.meta.meta),
      sinal: sinalDoCartao({
        id: "meta",
        meta: r.meta.meta,
        falta: r.meta.falta,
        projecao: r.projecao.central,
      }),
      detalhe:
        r.meta.falta > 0
          ? `${pctInt(r.meta.pct)} feito · faltam ${brlCurto(r.meta.falta)}`
          : `${pctInt(r.meta.pct)} feito · meta batida`,
    });
  const p = r.projecao;
  out.push({
    id: "projecao",
    titulo: "Onde o mês deve chegar (projeção do BI)",
    valor: p.central,
    destaque: p.central === null ? "—" : brlCurto(p.central),
    sinal: "neutro",
    detalhe:
      p.central === null
        ? p.base
        : `faixa ${brlCurto(p.min!)} a ${brlCurto(p.max!)} · ${p.nPerfil} meses de perfil`,
  });
  return out;
}

/**
 * F9c: a RÉGUA do sinal dos cartões — a do plano de 24/11 (as classes `risco`/`ok`/`alerta` do HTML), decidida AQUI e não
 * na tela (corpus/referencia/modulo-fechamento.md, seção F9c):
 *  - mês anterior / ano anterior no mesmo ponto: queda = `risco` (vermelho), alta = `ok` (teal); variação que se escreve
 *    «0,0%» (|v| < 0,05, o mesmo corte do `pct`) ou sem base = `neutro`;
 *  - meta (só gestor): ainda DISTANTE = `aviso` (âmbar) — falta vender E a projeção do BI não alcança a meta (sem projeção,
 *    basta faltar); meta batida ou projeção que alcança = `neutro`;
 *  - o vendido e a projeção = `neutro` (são o retrato, não um sinal).
 */
export function sinalDoCartao(
  c:
    | { id: "mes_anterior" | "ano_anterior"; variacaoPct: number | null }
    | { id: "meta"; meta: number; falta: number; projecao: number | null }
    | { id: "vendido" | "projecao" },
): SinalDoCartao {
  if (c.id === "mes_anterior" || c.id === "ano_anterior") {
    if (c.variacaoPct === null || Math.abs(c.variacaoPct) < 0.05)
      return "neutro";
    return c.variacaoPct < 0 ? "risco" : "ok";
  }
  if (c.id === "meta")
    return c.falta > 0 && (c.projecao === null || c.projecao < c.meta)
      ? "aviso"
      : "neutro";
  return "neutro";
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** O vendido no mês inteiro `ym` (fechado). */
function fechouNoMes(b: Base, ym: number): number {
  return arred2(
    b.ctx.vendas
      .filter((v) => ymDaData(v.data) === ym)
      .reduce((s, v) => s + v.valor, 0),
  );
}

/** Vendido de uma indústria (ou de um grupo × indústria) entre duas datas. */
function vendidoEntre(
  b: Base,
  de: string,
  ate: string,
  filtro: (v: { clienteId: number; industriaId: number }) => boolean,
): number {
  let s = 0;
  for (const v of b.ctx.vendas)
    if (v.data >= de && v.data <= ate && filtro(v)) s += v.valor;
  return s;
}

function porIndustria(b: Base): PlanoDoFechamento["porIndustria"] {
  const r = b.x.retrato;
  const { ctx } = b;
  const pontoAtual = r.pontoDaComparacao.data;
  const iniAnt = isoDe(b.aberto - 1, 1);
  const iniAa = isoDe(b.aberto - 12, 1);
  const metaDe = new Map<number, number>();
  if (b.veMeta)
    for (const m of ctx.e.metas ?? [])
      if (m.meta > 0)
        metaDe.set(m.industriaId, (metaDe.get(m.industriaId) ?? 0) + m.meta);
  const acc = new Map<
    number,
    {
      ponto: number;
      ant: number;
      aa: number;
      cli: Set<number>;
      cliAnt: Set<number>;
    }
  >();
  const de = (id: number) => {
    let a = acc.get(id);
    if (!a)
      acc.set(
        id,
        (a = { ponto: 0, ant: 0, aa: 0, cli: new Set(), cliAnt: new Set() }),
      );
    return a;
  };
  for (const v of ctx.vendas) {
    if (v.data >= b.iniMes && v.data <= b.dadosAte) {
      const a = de(v.industriaId);
      a.cli.add(v.clienteId);
      if (pontoAtual && v.data <= pontoAtual) a.ponto += v.valor;
    } else if (
      r.mesAnterior.ponto &&
      v.data >= iniAnt &&
      v.data <= r.mesAnterior.ponto
    ) {
      const a = de(v.industriaId);
      a.ant += v.valor;
      a.cliAnt.add(v.clienteId);
    } else if (
      r.anoAnterior.ponto &&
      v.data >= iniAa &&
      v.data <= r.anoAnterior.ponto
    )
      de(v.industriaId).aa += v.valor;
  }
  for (const id of metaDe.keys()) de(id);
  const linhas: LinhaPorIndustria[] = [];
  for (const [id, a] of acc) {
    const p = b.x.projecoes.get(id);
    const vendidoNoPonto = arred2(a.ponto);
    const anterior = arred2(a.ant);
    const vendido = p?.vendido ?? 0;
    /* como o plano de 24/11: a indústria entra com venda no mês ou no mês anterior (no ponto), ou com meta (gestor) */
    if (vendido === 0 && anterior === 0 && !metaDe.has(id)) continue;
    const linha: LinhaPorIndustria = {
      id,
      nome: ctx.ind.get(id)?.nome || `Indústria ${id}`,
      ativa: ctx.ind.get(id)?.ativa === true,
      vendido,
      vendidoNoPonto,
      anterior,
      anoAnterior: arred2(a.aa),
      variacaoPct: variacaoPct(vendidoNoPonto, anterior),
      variacao: arred2(vendidoNoPonto - anterior),
      clientes: a.cli.size,
      clientesAnterior: a.cliAnt.size,
      projecao: ctx.ind.get(id)?.ativa === true ? (p?.projecao ?? null) : null,
    };
    if (b.veMeta) {
      const meta = metaDe.get(id) ?? 0;
      linha.meta = arred2(meta);
      linha.pctDaMeta = meta > 0 ? (vendido / meta) * 100 : null;
      linha.faltaParaMeta = arred2(Math.max(0, meta - vendido));
    }
    linhas.push(linha);
  }
  linhas.sort((x, y) => y.vendido - x.vendido || x.id - y.id);
  const inativasComMeta = b.veMeta
    ? linhas.filter((l) => !l.ativa && (l.meta ?? 0) > 0)
    : [];
  const fr = r.projecao.fracaoMediana;
  const nota =
    (inativasComMeta.length
      ? `${listaComE(inativasComMeta.map((l) => l.nome))} ${inativasComMeta.length === 1 ? "tem meta mas está inativa" : "têm meta mas estão inativas"}: fica${inativasComMeta.length === 1 ? "" : "m"} fora da meta total, como no BI. `
      : "") +
    `A comparação é no último dia fechado (${pontoAtual ? dataBr(pontoAtual) : "nenhum ainda"}) × o mesmo ponto em dias úteis dos outros meses. ` +
    (fr
      ? `A projeção do BI divide o vendido até o dia ${p2(b.ctx.diaAte)} pela fração do mês que costuma estar vendida nesse dia (mediana de ${r.projecao.nPerfil} meses: ${pctInt(fr * 100)}); a de cada indústria usa o perfil dela, e em indústria pequena a faixa é larga.`
      : r.projecao.base);
  return { linhas, nota };
}

function porVendedorDoPlano(
  b: Base,
  costumaPorLinha: Map<string, number | null>,
): NonNullable<PlanoDoFechamento["porVendedor"]> {
  const { ctx } = b;
  const r = b.x.retrato;
  const pv = b.x.porVendedor!;
  const pontoAtual = r.pontoDaComparacao.data;
  const iniAnt = isoDe(b.aberto - 1, 1);
  const iniAa = isoDe(b.aberto - 12, 1);
  const ini6 = inicioDoCostume(b);
  const fim6 = fimDoCostume(b);
  const acc = new Map<
    string,
    { ponto: number; ant: number; aa: number; seis: number }
  >();
  const de = (k: string) => {
    let a = acc.get(k);
    if (!a) acc.set(k, (a = { ponto: 0, ant: 0, aa: 0, seis: 0 }));
    return a;
  };
  for (const v of ctx.vendas) {
    const k = b.x.donoDe(v.clienteId).chave;
    if (pontoAtual && v.data >= b.iniMes && v.data <= pontoAtual)
      de(k).ponto += v.valor;
    else if (
      r.mesAnterior.ponto &&
      v.data >= iniAnt &&
      v.data <= r.mesAnterior.ponto
    )
      de(k).ant += v.valor;
    if (r.anoAnterior.ponto && v.data >= iniAa && v.data <= r.anoAnterior.ponto)
      de(k).aa += v.valor;
    if (v.data >= ini6 && v.data <= fim6) de(k).seis += v.valor;
  }
  const ativos = new Map<string, number>();
  for (const c of ctx.e.clientes)
    if (c.ativo) {
      const k = b.x.donoDe(c.id).chave;
      ativos.set(k, (ativos.get(k) ?? 0) + 1);
    }
  const linhas: LinhaVendedorDoPlano[] = pv.linhas.map((x) => {
    const a = acc.get(x.chave) ?? { ponto: 0, ant: 0, aa: 0, seis: 0 };
    const suas = b.x.fila.linhas.filter(
      (l) => l.vendedorDaLinha?.chave === x.chave,
    );
    return {
      chave: x.chave,
      id: x.id,
      nome: x.semDono ? ROTULO_SEM_DONO : x.nome,
      semDono: x.semDono,
      clientesAtivos: ativos.get(x.chave) ?? 0,
      vendido: x.vendido,
      vendidoNoPonto: arred2(a.ponto),
      anterior: arred2(a.ant),
      variacaoPct: variacaoPct(arred2(a.ponto), arred2(a.ant)),
      anoAnterior: arred2(a.aa),
      mediaMensal: arred2(a.seis / b.x.regra.mesesDoCostume),
      emJogo: x.emJogo,
      clientes: x.linhas,
      cotacoesVivas: somaArred(
        suas.flatMap((l) => cotacoesQueContam(l.cotacoes).map(valorQueConta)),
      ),
      costumaVirar: somaArred(
        suas.map((l) => costumaPorLinha.get(l.chave) ?? 0),
      ),
    };
  });
  /* quem tem cliente ativo e nada no mês nem na fila também aparece (como o «sem dono» do plano de 24/11) */
  for (const [k, n] of ativos) {
    if (linhas.some((l) => l.chave === k)) continue;
    const a = acc.get(k) ?? { ponto: 0, ant: 0, aa: 0, seis: 0 };
    const c = ctx.e.clientes.find(
      (x) => x.ativo && b.x.donoDe(x.id).chave === k,
    )!;
    const d = vendedorDe(b, c.id);
    linhas.push({
      chave: k,
      id: d.id,
      nome: d.nome,
      semDono: d.semDono,
      clientesAtivos: n,
      vendido: 0,
      vendidoNoPonto: arred2(a.ponto),
      anterior: arred2(a.ant),
      variacaoPct: variacaoPct(arred2(a.ponto), arred2(a.ant)),
      anoAnterior: arred2(a.aa),
      mediaMensal: arred2(a.seis / b.x.regra.mesesDoCostume),
      emJogo: 0,
      clientes: 0,
      cotacoesVivas: 0,
      costumaVirar: 0,
    });
  }
  return {
    linhas,
    nota: `${pv.texto} «Clientes p/ procurar» = linhas da fila (rede conta como um cliente). A comparação com ${mesNome(b.aberto - 1)} é no mesmo ponto em dias úteis.`,
  };
}

/* ── O parágrafo «O que o retrato diz» (só fatos medidos) ─────────────────────────────────────────────────────────── */

function retratoDiz(b: Base, inds: LinhaPorIndustria[]): string {
  const r = b.x.retrato;
  const mes = cap(mesNome(b.aberto));
  const ant = r.mesAnterior.variacaoPct;
  const aa = r.anoAnterior.variacaoPct;
  const antTxt = mesNome(b.aberto - 1);
  const aaTxt = mesCurto(b.aberto - 12);
  const partes: string[] = [];
  /* 1. contra o ano passado e contra o mês anterior */
  if (ant !== null && aa !== null) {
    if (ant < 0 && aa >= 0)
      partes.push(
        `${mes} não está fraco contra o ano passado (${pct(aa)} sobre ${aaTxt} no mesmo ponto); está fraco contra o ritmo de ${anoDo(b.aberto)} (${pct(ant)} sobre ${antTxt} no mesmo dia útil)`,
      );
    else if (ant >= 0 && aa >= 0)
      partes.push(
        `${mes} está acima do ano passado (${pct(aa)} sobre ${aaTxt} no mesmo ponto) e de ${antTxt} (${pct(ant)} no mesmo dia útil)`,
      );
    else if (ant < 0 && aa < 0)
      partes.push(
        `${mes} está abaixo do ano passado (${pct(aa)} sobre ${aaTxt} no mesmo ponto) e de ${antTxt} (${pct(ant)} no mesmo dia útil)`,
      );
    else
      partes.push(
        `${mes} está acima de ${antTxt} (${pct(ant)} no mesmo dia útil), mas abaixo do ano passado (${pct(aa)} sobre ${aaTxt} no mesmo ponto)`,
      );
  } else if (ant !== null)
    partes.push(`${mes} está ${pct(ant)} contra ${antTxt} no mesmo dia útil`);
  else partes.push(`${mes} não tem mês anterior para comparar no mesmo ponto`);
  /* 2. a meta (só gestor) */
  const restantes = r.diasUteis.restantes;
  const feitoPorDu = r.diasUteis.ate > 0 ? r.vendido / r.diasUteis.ate : 0;
  let frase1 = partes[0]!;
  if (b.veMeta && r.meta) {
    if (r.meta.falta <= 0)
      frase1 += `, e a meta do mês já foi batida (${pctInt(r.meta.pct)}).`;
    else if (restantes > 0) {
      const porDia = r.meta.falta / restantes;
      frase1 += `${porDia > feitoPorDu ? ", e longe da meta" : ", e perto da meta"}: faltam ${brlCurto(r.meta.falta)} em ${plural(restantes, "dia útil", "dias úteis")}, ${brlCurto(porDia)} por dia, contra a média de ${brlCurto(feitoPorDu)} por dia útil feita em ${mesNome(b.aberto)}.`;
    } else
      frase1 += `; faltam ${brlCurto(r.meta.falta)} para a meta e não há mais dia útil no mês.`;
  } else frase1 += ".";
  const out = [frase1];
  /* 3. o endereço da queda: a indústria que mais caiu contra o mês anterior no mesmo ponto */
  const quedaDoMes = arred2(
    r.pontoDaComparacao.vendido - r.mesAnterior.vendido,
  );
  const piso = b.x.regra.valorMinimoDaManchete * r.mesAnterior.vendido;
  const caiu = inds
    .filter((i) => i.variacao < 0)
    .sort((x, y) => x.variacao - y.variacao);
  const topo = caiu[0];
  if (topo && -topo.variacao >= piso) {
    const pctTopo =
      topo.variacaoPct === null ? "" : `${pct(topo.variacaoPct)}; `;
    let s = `A queda tem endereço: ${topo.nome}. Vendeu ${brlInteiro(topo.vendidoNoPonto)} contra ${brlInteiro(topo.anterior)} em ${antTxt} no mesmo ponto (${pctTopo}${plural(topo.clientes, "cliente", "clientes")} contra ${topo.clientesAnterior}).`;
    if (quedaDoMes < 0 && -topo.variacao > -quedaDoMes)
      s += ` Só ${topo.nome} tira ${brlInteiro(-topo.variacao)}, mais que a queda inteira do mês (${brlInteiro(-quedaDoMes)}).`;
    else if (quedaDoMes >= 0) {
      const semEla = variacaoPct(
        r.pontoDaComparacao.vendido - topo.vendidoNoPonto,
        r.mesAnterior.vendido - topo.anterior,
      );
      if (semEla !== null)
        s += ` Sem ${topo.nome}, o mês estaria ${pct(semEla)} sobre ${antTxt}.`;
    }
    out.push(s);
    /* 3b. o grupo × indústria que explica a queda dela, se estiver na fila como «de sempre que faltou» */
    const par = b.x.fila.linhas
      .flatMap((l) =>
        l.industrias.filter((i) => i.id === topo.id).map((i) => ({ l, i })),
      )
      .sort((x, y) => y.i.emJogo - x.i.emJogo)[0];
    if (par) {
      const lojas = new Set(par.l.lojas.map((x) => x.id));
      const ids = (v: { clienteId: number; industriaId: number }) =>
        v.industriaId === topo.id && lojas.has(v.clienteId);
      const antG = vendidoEntre(
        b,
        isoDe(b.aberto - 1, 1),
        b.x.retrato.mesAnterior.ponto ?? "",
        ids,
      );
      const atuG = vendidoEntre(
        b,
        b.iniMes,
        r.pontoDaComparacao.data ?? "",
        ids,
      );
      const quedaG = antG - atuG;
      const meses: number[] = [];
      for (let k = b.x.regra.mesesDoCostume; k >= 1; k--) {
        const ym = b.aberto - k;
        const v = vendidoEntre(
          b,
          isoDe(ym, 1),
          isoDe(ym, ultimoDiaDoMes(anoDo(ym), mesDo(ym))),
          ids,
        );
        if (v > 0) meses.push(v);
      }
      const quem =
        par.l.tipo === "rede"
          ? `da rede ${par.l.nome}`
          : `do cliente ${comCodigo({ id: par.l.lojas[0]!.id, nome: par.l.nome })}`;
      const dono =
        b.gestor && par.l.vendedorDaLinha
          ? `, carteira de ${par.l.vendedorDaLinha.chave === "sem-dono" ? ROTULO_SEM_DONO : par.l.vendedorDaLinha.nome}`
          : "";
      const lojasTxt =
        par.l.tipo === "rede"
          ? `${plural(par.i.lojasCompradoras, "loja compradora", "lojas compradoras")} de ${par.l.lojas.length}${dono}`
          : dono.replace(/^, /, "");
      const faixa =
        meses.length > 0
          ? `de ${brlCurto(Math.min(...meses))} a ${brlCurto(Math.max(...meses))} por mês, mediana ${brlCurto(par.i.emJogo)}`
          : `mediana ${brlCurto(par.i.emJogo)}`;
      const ini6 = mesNome(b.aberto - b.x.regra.mesesDoCostume);
      const fim6 = mesNome(b.aberto - 1);
      const inicio =
        quedaG > 0 && quedaG >= 0.5 * -topo.variacao
          ? `E a queda de ${topo.nome} é, quase toda (${brlInteiro(quedaG)} de ${brlInteiro(-topo.variacao)}), ${quem}`
          : `Em ${topo.nome}, a maior falta é ${quem}`;
      let s2 = `${inicio}${lojasTxt ? ` (${lojasTxt})` : ""}: comprou ${topo.nome} em ${par.i.mesesComCompra} dos ${b.x.regra.mesesDoCostume} meses de ${ini6} a ${fim6} (${faixa}${par.i.ultimaCompra ? `; a última foi em ${dataBr(par.i.ultimaCompra)}` : ""}) e ainda não comprou ${topo.nome} em ${mesNome(b.aberto)}.`;
      /* o que o grupo comprou no mês (outras indústrias) */
      const outras = new Map<number, number>();
      for (const v of b.ctx.vendas)
        if (
          v.data >= b.iniMes &&
          lojas.has(v.clienteId) &&
          v.industriaId !== topo.id &&
          v.valor > 0
        )
          outras.set(v.industriaId, (outras.get(v.industriaId) ?? 0) + v.valor);
      const top = [...outras].sort((x, y) => y[1] - x[1]).slice(0, 2);
      if (top.length)
        s2 += ` ${par.l.tipo === "rede" ? "A rede" : "O cliente"} continua comprando ${listaComE(top.map(([id]) => b.ctx.ind.get(id)?.nome || `Indústria ${id}`))} neste mês.`;
      out.push(s2);
    }
    /* 4. as seguintes na queda */
    const seguintes = caiu.slice(1, 3).filter((i) => -i.variacao >= piso);
    if (seguintes.length)
      out.push(
        `${listaComE(seguintes.map((i) => `${i.nome}${i.variacaoPct === null ? "" : ` (${pct(i.variacaoPct)})`}`))} ${seguintes.length === 1 ? "vem" : "vêm"} em seguida na queda.`,
      );
  } else
    out.push(
      `Nenhuma indústria concentra queda contra ${antTxt} no mesmo ponto.`,
    );
  /* 5. quem segura o mês */
  const subiu = inds
    .filter((i) => i.variacao > 0)
    .sort((x, y) => y.variacao - x.variacao);
  const seguram: string[] = [];
  if (subiu[0])
    seguram.push(
      `${subiu[0].nome}${subiu[0].variacaoPct === null ? "" : ` (${pct(subiu[0].variacaoPct)})`}`,
    );
  if (b.veMeta) {
    const melhorMeta = inds
      .filter((i) => i.ativa && (i.pctDaMeta ?? 0) > 0 && i.id !== subiu[0]?.id)
      .sort((x, y) => (y.pctDaMeta ?? 0) - (x.pctDaMeta ?? 0))[0];
    if (melhorMeta)
      seguram.push(
        `${melhorMeta.nome} (${pctInt(melhorMeta.pctDaMeta!)} da meta já feitos)`,
      );
  } else if (subiu[1])
    seguram.push(
      `${subiu[1].nome}${subiu[1].variacaoPct === null ? "" : ` (${pct(subiu[1].variacaoPct)})`}`,
    );
  if (seguram.length)
    out.push(
      `${listaComE(seguram)} ${seguram.length === 1 ? "segura" : "seguram"} o mês.`,
    );
  return out.join(" ");
}

/* ── B. O momento e as ações ──────────────────────────────────────────────────────────────────────────────────────── */

function momento(b: Base): MomentoDoPlano {
  const hoje = b.ctx.e.hojeDoRelogio || b.dadosAte;
  const hora = b.ctx.e.horaDoRelogio ?? null;
  const ano = Number(hoje.slice(0, 4));
  const mes = Number(hoje.slice(5, 7));
  const dia = Number(hoje.slice(8, 10));
  const ultimo = ultimoDiaDoMes(ano, mes);
  let proximo: string | null = null;
  for (let d = dia + 1; d <= ultimo; d++)
    if (ehDiaUtil(ano, mes, d)) {
      proximo = `${ano}-${p2(mes)}-${p2(d)}`;
      break;
    }
  const hojeUtil = ehDiaUtil(ano, mes, dia);
  const aindaHoje =
    hojeUtil && (hora === null || hora < HORA_DO_FIM_DO_EXPEDIENTE);
  const porque = `${dataBrAno(hoje)}${hora === null ? "" : `, ${hora}h`}`;
  if (aindaHoje || !proximo)
    return {
      tipo: "agora",
      rotulo: "agora",
      titulo: "O que fazer agora",
      proximoDiaUtil: proximo,
      texto: !proximo
        ? `Hoje (${porque}) não há mais dia útil no mês depois deste: o plano é para agora.`
        : `Hoje (${porque}) ainda é expediente de dia útil: o plano é para agora.`,
    };
  const amanha = somaDias(hoje, 1) === proximo;
  const dow = new Date(`${proximo}T12:00:00Z`).getUTCDay();
  const rotulo = amanha
    ? "amanhã cedo"
    : `${DIAS_DA_SEMANA[dow]} cedo (${dataBr(proximo)})`;
  return {
    tipo: "proximo_dia_util",
    rotulo,
    titulo: `O que fazer ${rotulo}`,
    proximoDiaUtil: proximo,
    texto: `${hojeUtil ? `Hoje (${porque}) o expediente já acabou` : `Hoje (${porque}) não é dia útil`}: o plano é para o próximo dia útil, ${dataBrAno(proximo)}.`,
  };
}

/** F9c: a frase INTEIRA de uma ação (o título em negrito + o resto) — a do plano de 24/11, para quem lê texto corrido
 *  (a tool da IRIS, a planilha). */
export const fraseDaAcao = (a: Pick<AcaoDoPlano, "titulo" | "texto">): string =>
  `${a.titulo} ${a.texto}`.trim();

function montarAcoes(
  b: Base,
  converter: PlanoDoFechamento["listas"]["converter"],
  fieis: PlanoDoFechamento["listas"]["fieis"],
  faltou: PlanoDoFechamento["listas"]["industriaQueFaltou"],
  abaixo: PlanoDoFechamento["listas"]["industriasAbaixo"],
  porVendedor: AcoesDoVendedor[] | null,
): AcaoDoPlano[] {
  const r = b.x.retrato;
  const mes = mesNome(b.aberto);
  const antTxt = mesNome(b.aberto - 1);
  const acoes: Omit<AcaoDoPlano, "ordem">[] = [];
  /* 1. o maior par «de sempre que faltou» (o da manchete de falta, ou o da queda concentrada se ele estiver na fila) */
  const principal = b.x.manchete.principal;
  const pares = b.x.fila.linhas.flatMap((l) =>
    l.industrias.map((i) => ({ l, i })),
  );
  const par =
    (principal &&
      pares.find(
        (p) =>
          p.l.chave === principal.grupo.chave &&
          p.i.id === principal.industria.id,
      )) ||
    pares.sort(
      (x, y) => y.i.emJogo - x.i.emJogo || x.l.chave.localeCompare(y.l.chave),
    )[0];
  if (par) {
    const quem =
      par.l.tipo === "rede"
        ? `Ligar para o comprador da rede ${par.l.nome}`
        : `Ligar para ${comCodigo({ id: par.i.lojas[0]?.id ?? par.l.lojas[0]!.id, nome: par.l.nome })}`;
    const detalhe = [
      par.l.tipo === "rede"
        ? plural(par.i.lojasCompradoras, "loja", "lojas")
        : null,
      `mediana ${brlCurto(par.i.emJogo)} por mês`,
      par.i.ultimaCompra
        ? `o último foi em ${dataBr(par.i.ultimaCompra)}`
        : null,
      b.gestor && par.l.vendedorDaLinha
        ? `carteira de ${par.l.vendedorDaLinha.chave === "sem-dono" ? ROTULO_SEM_DONO : par.l.vendedorDaLinha.nome}`
        : null,
    ].filter(Boolean);
    const queda = arred2(r.mesAnterior.vendido - r.pontoDaComparacao.vendido);
    const quedaInd = arred2(
      vendidoEntre(
        b,
        isoDe(b.aberto - 1, 1),
        r.mesAnterior.ponto ?? "",
        (v) => v.industriaId === par.i.id,
      ) -
        vendidoEntre(
          b,
          b.iniMes,
          r.pontoDaComparacao.data ?? "",
          (v) => v.industriaId === par.i.id,
        ),
    );
    let fecho = "";
    if (queda > 0 && par.i.emJogo >= queda)
      fecho = ` Sozinho, ele recupera a queda de ${mes} contra ${antTxt}.`;
    else if (quedaInd > 0 && par.i.emJogo >= quedaInd)
      fecho = ` Sozinho, ele cobre a queda de ${par.i.nome} contra ${antTxt} no mesmo ponto (${brlInteiro(quedaInd)}).`;
    acoes.push({
      id: "rede_de_sempre",
      titulo: `${quem} e fechar o pedido mensal de ${par.i.nome}`,
      texto: `(${detalhe.join("; ")}).${fecho}`,
      valor: par.i.emJogo,
      referencias: [
        { lista: "industria_que_faltou", chave: `${par.l.chave}|${par.i.id}` },
        { lista: "prioridades", chave: par.l.chave },
      ],
    });
  }
  /* 2. as cotações já CONFIRMADAS */
  const conf = converter.linhas.filter(
    (c) => c.rotuloSituacao === "CONFIRMADA",
  );
  if (conf.length)
    acoes.push({
      id: "confirmadas",
      titulo: `Transformar em pedido ${conf.length === 1 ? "a cotação já CONFIRMADA" : `as ${conf.length} cotações já CONFIRMADAS`}`,
      texto: `(${brlInteiro(somaArred(conf.map((c) => c.emJogo)))}): ${conf.map((c) => `${c.cliente.nome} ${c.industria.nome}`).join(" · ")}.`,
      valor: somaArred(conf.map((c) => c.emJogo)),
      referencias: conf.map((c) => ({
        lista: "converter" as const,
        chave: c.chave,
      })),
    });
  /* 2b. os pedidos do portal aguardando (os que não parecem duplicados) */
  const portal = converter.linhas.filter(
    (c) => c.rotuloSituacao === "portal" && c.emJogo > 0,
  );
  if (portal.length)
    acoes.push({
      id: "portal",
      titulo: `Conferir e transmitir ${portal.length === 1 ? "o pedido do portal" : `os ${portal.length} pedidos do portal`} que ${portal.length === 1 ? "o lojista já fez" : "os lojistas já fizeram"}`,
      texto: `(${brlInteiro(somaArred(portal.map((c) => c.emJogo)))}): ${portal.map((c) => `${c.cliente.nome} ${c.industria.nome} (${plural(c.dias, "dia", "dias")} aguardando)`).join(" · ")}.`,
      valor: somaArred(portal.map((c) => c.emJogo)),
      referencias: portal.map((c) => ({
        lista: "converter" as const,
        chave: c.chave,
      })),
    });
  /* 3. as cotações grandes em aberto */
  const abertas = converter.linhas.filter(
    (c) => c.rotuloSituacao === "cotação",
  );
  if (abertas.length) {
    const grandes = abertas.slice(0, COTACOES_NA_ACAO);
    acoes.push({
      id: "cotacoes_grandes",
      titulo: "Fechar as cotações grandes em aberto:",
      texto: `${grandes.map((c) => `${c.cliente.nome} ${c.industria.nome} ${brlInteiro(c.emJogo)}${b.gestor && c.vendedor ? ` (${c.vendedor.nome})` : ""}`).join(" · ")}. Ao todo são ${plural(converter.totais.cotacoes, "cotação viva", "cotações vivas")}, ${brlInteiro(converter.totais.valor)}.`,
      valor: somaArred(grandes.map((c) => c.emJogo)),
      referencias: grandes.map((c) => ({
        lista: "converter" as const,
        chave: c.chave,
      })),
    });
  }
  /* 4. quem compra todo mês e ainda não comprou */
  if (fieis.linhas.length || faltou.linhas.length) {
    const partes: string[] = [];
    if (fieis.linhas.length)
      partes.push(
        `${plural(fieis.linhas.length, "cliente ou rede não comprou", "clientes ou redes não compraram")} nada em ${mes} (média somada ${brlInteiro(fieis.totais.mediaMensal)}/mês; primeiro ${fieis.linhas
          .slice(0, FIEIS_NA_ACAO)
          .map((f) => f.grupo.nome)
          .join(", ")})`,
      );
    if (faltou.linhas.length)
      partes.push(
        `${plural(faltou.linhas.length, "par cliente×indústria tem", "pares cliente×indústria têm")} a indústria de sempre faltando`,
      );
    let fecho = "";
    if (b.veMeta && abaixo?.linhas.length) {
      const maior = [...abaixo.linhas].sort((x, y) => y.falta - x.falta)[0]!;
      fecho = ` ${maior.nome} é onde cabe mais: faltam ${brlInteiro(maior.falta)} para a meta.`;
    } else if (faltou.linhas.length) {
      const porInd = new Map<string, number>();
      for (const p of faltou.linhas)
        porInd.set(
          p.industria.nome,
          (porInd.get(p.industria.nome) ?? 0) + p.emJogo,
        );
      const [nome, v] = [...porInd].sort((x, y) => y[1] - x[1])[0]!;
      fecho = ` ${nome} é onde cabe mais: ${brlInteiro(v)} em jogo na indústria de sempre.`;
    }
    acoes.push({
      id: "fieis",
      titulo: "Cobrar quem compra todo mês e ainda não comprou:",
      texto: `${partes.join(" e ")}.${fecho}`,
      valor: somaArred([...fieis.linhas.map((f) => f.emJogo)]),
      referencias: [
        ...fieis.linhas
          .slice(0, FIEIS_NA_ACAO)
          .map((f) => ({ lista: "fieis" as const, chave: f.chave })),
      ],
    });
  }
  /* 5. cada vendedor abre a sua lista (gestor) · a sua lista (REP) */
  if (porVendedor && porVendedor.length) {
    const top = porVendedor
      .filter((v) => !v.semDono && v.emJogo > 0)
      .slice(0, VENDEDORES_NA_ACAO);
    if (top.length)
      acoes.push({
        id: "por_vendedor",
        titulo: "Cada vendedor abre a sua lista",
        texto: `(seção «Por vendedor»): ${top.map((v) => `${v.nome} tem ${brlCurto(v.emJogo)} em ${plural(v.clientes, "cliente", "clientes")}`).join("; ")}. Na planilha, marcar «liguei» e «vendeu» para medir o resultado no fechamento.`,
        valor: somaArred(top.map((v) => v.emJogo)),
        referencias: top.map((v) => ({
          lista: "prioridades" as const,
          chave: v.chave,
        })),
      });
  } else if (!b.gestor && b.x.fila.linhas.length)
    acoes.push({
      id: "sua_lista",
      titulo: "Abrir a sua lista",
      texto: `(seção «Prioridades»): ${brlCurto(b.x.fila.totais.emJogo)} em jogo em ${plural(b.x.fila.totais.linhas, "cliente", "clientes")} (rede conta como um), na ordem do que costuma virar. Na planilha, marcar «liguei» e «vendeu» para medir o resultado no fechamento.`,
      valor: b.x.fila.totais.emJogo,
      referencias: [],
    });
  return acoes.map((a, i) => ({ ordem: i + 1, ...a }));
}

/* ── C. Quanto vale ───────────────────────────────────────────────────────────────────────────────────────────────── */

function quantoVale(
  b: Base,
  costuma: Map<string, { valor: number | null; dasConfirmadas: number }>,
): QuantoVale {
  const r = b.x.retrato;
  const f = b.x.fila;
  const emJogo = f.totais.emJogo;
  const somaBruta = somaArred(
    f.linhas.flatMap((l) => l.detalhes.map((d) => d.valor)),
  );
  const emMaisDeUm = f.linhas.filter((l) => l.motivos.length > 1).length;
  const valores = [...costuma.values()];
  const algum = valores.some((x) => x.valor !== null);
  const costumaVirar = algum
    ? somaArred(valores.map((x) => x.valor ?? 0))
    : null;
  const dasConfirmadas = somaArred(valores.map((x) => x.dasConfirmadas));
  const semChance = somaArred(
    f.linhas
      .filter((l) => costuma.get(l.chave)?.valor === null)
      .map((l) => l.emJogo),
  );
  const central = r.projecao.central;
  const projecaoEspera =
    central === null ? null : arred2(Math.max(0, central - r.vendido));
  const anoAnteriorFechou = fechouNoMes(b, b.aberto - 12);
  const faltaAno = arred2(Math.max(0, anoAnteriorFechou - r.vendido));
  const pctDoEmJogo = (v: number) =>
    emJogo > 0 ? pctInt((v / emJogo) * 100) : "—";
  const tabela: LinhaDoQuantoVale[] = [
    {
      id: "em_jogo",
      rotulo:
        "Dinheiro em jogo nas listas, por cliente, sem contar o mesmo cliente duas vezes",
      valor: emJogo,
      detalhe: `${plural(f.totais.linhas, "cliente ou rede", "clientes ou redes")} (${emMaisDeUm} ${emMaisDeUm === 1 ? "aparece" : "aparecem"} em mais de uma lista; somar as listas daria ${brlInteiro(somaBruta)})`,
    },
    {
      id: "costuma_virar",
      rotulo:
        "Quanto disso costuma virar venda numa reta final comum (a chance medida nos meses anteriores)",
      valor: costumaVirar,
      detalhe:
        costumaVirar === null
          ? "sem chance medida: base curta em todos os motivos"
          : `inclui ${brlInteiro(dasConfirmadas)} das cotações confirmadas pelo valor cheio; ${brlInteiro(semChance)} em jogo sem chance medida (cotação aberta, pedido do portal) ficam fora`,
    },
    {
      id: "projecao_espera",
      rotulo: "O que a projeção do BI já espera do resto do mês",
      valor: projecaoEspera,
      detalhe:
        central === null
          ? r.projecao.base
          : `o mês fecharia em ${brlInteiro(central)}`,
    },
  ];
  if (b.veMeta && r.meta)
    tabela.push({
      id: "falta_meta",
      rotulo: `Falta para a meta (${brlInteiro(r.meta.meta)})`,
      valor: r.meta.falta,
      detalhe:
        r.meta.falta <= 0
          ? "a meta já foi batida"
          : r.meta.falta > emJogo
            ? `é mais que todo o dinheiro mapeado (${brlInteiro(emJogo)})`
            : `${pctDoEmJogo(r.meta.falta)} do dinheiro em jogo`,
    });
  tabela.push({
    id: "falta_ano_anterior",
    rotulo: `Falta para repetir ${mesCurto(b.aberto - 12)} (${brlInteiro(anoAnteriorFechou)})`,
    valor: faltaAno,
    detalhe:
      faltaAno <= 0
        ? `${mesCurto(b.aberto - 12)} já foi superado`
        : `${pctDoEmJogo(faltaAno)} do dinheiro em jogo${costumaVirar !== null && emJogo > 0 ? `, contra ${pctDoEmJogo(costumaVirar)} que costuma virar` : ""}`,
  });
  /* a leitura honesta */
  const leitura: string[] = [];
  if (b.veMeta && r.meta && r.meta.falta > 0) {
    if (r.meta.falta > emJogo)
      leitura.push(
        `a meta de ${brlCurto(r.meta.meta)} não fecha nem convertendo tudo o que está mapeado.`,
      );
    else if (costumaVirar !== null && r.meta.falta > costumaVirar)
      leitura.push(
        `a meta de ${brlCurto(r.meta.meta)} só fecha convertendo mais do que costuma virar numa reta final comum.`,
      );
    else if (costumaVirar !== null)
      leitura.push(
        `o que costuma virar cobre a falta para a meta de ${brlCurto(r.meta.meta)}.`,
      );
  }
  if (central !== null && central < anoAnteriorFechou)
    leitura.push(
      `O que um esforço concentrado pode mudar é sair do fechamento comum (${brlCurto(central)}) para perto de ${brlCurto(anoAnteriorFechou)}, igual a ${mesCurto(b.aberto - 12)}: são ${brlInteiro(anoAnteriorFechou - central)} acima do que a projeção já espera.`,
    );
  const bases = [...b.taxas.values()].filter(
    (t) => t.taxa !== null && t.id !== "cotacao_confirmada",
  );
  if (bases.length)
    leitura.push(
      `As chances vêm de ${listaComE(bases.map((t) => `${t.base} casos (${t.rotulo.toLowerCase()})`))}: são estimativa, não promessa — e não se somam à projeção, que já conta com quem compra sozinho.`,
    );
  const dus = retaFinalDosMeses(b);
  if (dus && r.diasUteis.restantes < dus.min)
    leitura.push(
      `Nos meses medidos, depois deste ponto restavam de ${dus.min} a ${dus.max} dias úteis; este mês ${r.diasUteis.restantes === 1 ? "resta 1" : `restam ${r.diasUteis.restantes}`}: as chances são o teto de uma reta final comum.`,
    );
  const texto = leitura.join(" ");
  return {
    emJogo,
    linhas: f.totais.linhas,
    emMaisDeUmMotivo: emMaisDeUm,
    somaBruta,
    costumaVirar,
    dasConfirmadas,
    semChanceMedida: semChance,
    projecaoEspera,
    fechariaEm: central,
    anoAnteriorFechou,
    faltaParaAnoAnterior: faltaAno,
    tabela,
    taxas: [...b.taxas.values()],
    leitura: texto
      ? `Leitura honesta: ${texto.charAt(0).toLowerCase()}${texto.slice(1)}`
      : "",
  };
}

/** Os dias úteis que restavam depois do mesmo ponto nos meses da aferição (mín e máx). */
function retaFinalDosMeses(b: Base): { min: number; max: number } | null {
  const xs: number[] = [];
  for (let k = 1; k <= b.x.regra.mesesDaAfericao; k++) {
    const ym = b.aberto - k;
    const ponto = pontoDoMes(ym, b.ctx.n);
    if (ponto)
      xs.push(
        diasUteisDepoisDe(anoDo(ym), mesDo(ym), Number(ponto.slice(8, 10))),
      );
  }
  return xs.length ? { min: Math.min(...xs), max: Math.max(...xs) } : null;
}

/* ── F. O que não deu para medir ──────────────────────────────────────────────────────────────────────────────────── */

function limites(b: Base, inds: LinhaPorIndustria[]): string[] {
  const r = b.x.retrato;
  const out: string[] = [];
  const cot = b.taxas.get("cotacao")!;
  out.push(
    `A taxa real de conversão de cotação: a cotação que vira pedido muda de situação (ou é excluída e refeita com outro número) e não deixa rastro; ${cot.base > 0 ? `das ${cot.base} cotações antigas que continuam cotação, ${cot.compraram} tiveram compra da mesma indústria em até 30 dias` : "não há cotação antiga parada para medir"}. Por isso a cotação aberta não tem chance no «quanto costuma virar».`,
  );
  if (b.ctx.e.confirmadaDesde)
    out.push(
      `Cotações confirmadas (A) só existem desde ${dataBrAno(b.ctx.e.confirmadaDesde)}: não há histórico de quanto delas vira pedido; entram pelo valor cheio.`,
    );
  const topo = inds
    .filter((i) => i.variacao < 0)
    .sort((x, y) => x.variacao - y.variacao)[0];
  if (topo)
    out.push(
      `Por que ${topo.nome} caiu: o dado mostra quem parou de comprar e quando, não o motivo (preço, falta de produto, prazo da indústria). É pergunta para a indústria.`,
    );
  if (b.veMeta)
    out.push(
      "Meta por vendedor: o recorte por vendedor mostra o dinheiro em jogo, não a meta dele.",
    );
  out.push(
    "Contato feito: o sistema não registra ligação nem visita; «vendeu» é medido pelo sistema, «liguei» só na planilha.",
  );
  out.push(
    "As chances usam o cadastro de hoje (rede, ativo, carteira) para olhar os meses passados.",
  );
  out.push(
    r.diaEmAndamento
      ? `O dia ${dataBr(r.dadosAte)} ainda está correndo (dados até a hora da consulta), e pedido digitado depois com data anterior ainda pode entrar.`
      : `Os dados vão até ${dataBrAno(r.dadosAte)}; pedido digitado depois com data anterior ainda pode entrar.`,
  );
  return out;
}

/* ── A montagem do plano ─────────────────────────────────────────────────────────────────────────────────────────── */

export function montarPlano(x: EntradaDoPlano): PlanoDoFechamento {
  const { ctx, retrato: r, fila } = x;
  const dadosAte = ctx.e.dadosAte!;
  const aberto = ctx.aberto;
  const ultimaDoCliente = new Map<number, string>();
  const anota = (id: number, d: string) => {
    if ((ultimaDoCliente.get(id) ?? "") < d) ultimaDoCliente.set(id, d);
  };
  for (const d of ctx.e.diasDeCompra?.dias ?? [])
    if (d.data <= dadosAte) anota(d.clienteId, d.data);
  for (const v of ctx.vendas) if (v.valor > 0) anota(v.clienteId, v.data);
  const b: Base = {
    x,
    ctx,
    gestor: ctx.e.gestor,
    veMeta: veMetaDaEntrada(ctx.e),
    dadosAte,
    aberto,
    iniMes: isoDe(aberto, 1),
    fimMes: isoDe(aberto, ultimoDiaDoMes(anoDo(aberto), mesDo(aberto))),
    ultimaDoCliente,
    linhaDe: new Map(fila.linhas.map((l) => [l.chave, l])),
    taxas: new Map(),
  };
  b.taxas = montarTaxas(b);

  /* o «costuma virar» de cada linha e as PRIORIDADES (a ordem do plano de 24/11: o que costuma virar; sem chance medida,
     depois, pelo em jogo) */
  const costuma = new Map<string, ReturnType<typeof costumaVirarDa>>();
  for (const l of fila.linhas) costuma.set(l.chave, costumaVirarDa(b, l));
  const ordem = [...fila.linhas].sort((p, q) => {
    const cp = costuma.get(p.chave)!.valor;
    const cq = costuma.get(q.chave)!.valor;
    if (cp !== null && cq === null) return -1;
    if (cp === null && cq !== null) return 1;
    return (
      (cq ?? 0) - (cp ?? 0) ||
      q.emJogo - p.emJogo ||
      p.chave.localeCompare(q.chave)
    );
  });

  /* o «Ampliar»: os primeiros clientes das prioridades, cada um com a indústria dele */
  const mix = ctx.e.mix ?? null;
  const alvos: AlvoDoAmpliar[] = [];
  for (const l of ordem) {
    if (alvos.length >= ALVOS_DO_AMPLIAR) break;
    const ind = industriaDoAmpliar(l);
    if (!ind) continue;
    const loja = lojaPrincipal(b, l);
    const produtos = mix
      ? mix
          .filter((m) => m.clienteId === loja && m.industriaId === ind.id)
          .sort(
            (p, q) =>
              q.clientes - p.clientes || p.codigo.localeCompare(q.codigo),
          )
          .slice(0, PRODUTOS_DO_AMPLIAR)
          .map((m): ProdutoAOferecer => ({
            codigo: m.codigo,
            nome: m.nome,
            clientes: m.clientes,
            base: m.base,
            percentual: m.percentual,
            selo: m.selo,
          }))
      : null;
    alvos.push(
      comVendedor(
        b,
        {
          prioridade: ordem.indexOf(l) + 1,
          chave: l.chave,
          grupo: grupoDaLinha(l),
          cliente: clienteDe(b, loja),
          industria: ind,
          produtos,
          vazio:
            produtos && produtos.length === 0
              ? "nada novo: já compra o que a carteira compra"
              : null,
        },
        () => vendedorDe(b, loja),
      ),
    );
  }
  const alvoDe = new Map(alvos.map((a) => [a.chave, a]));

  const prioridades: LinhaDePrioridade[] = ordem.map((l, i) => {
    const loja = lojaPrincipal(b, l);
    const c = costuma.get(l.chave)!;
    const ultima = l.lojas.reduce<string | null>((m, y) => {
      const u = ultimaDoCliente.get(y.id) ?? null;
      return u && (!m || u > m) ? u : m;
    }, null);
    const cliente = clienteDe(b, loja);
    return comVendedor(
      b,
      {
        prioridade: i + 1,
        chave: l.chave,
        grupo: grupoDaLinha(l),
        cliente,
        motivos: l.motivos,
        porQue: ORDEM_DO_POR_QUE.filter((m) => l.motivos.includes(m)).map(
          (m) => MOTIVO_NO_PLANO[m],
        ),
        oQueOferecer: oQueOferecerDa(b, l, alvoDe.get(l.chave)),
        emJogo: l.emJogo,
        motivoDoEmJogo: l.motivoDoEmJogo,
        costumaVirar: c.valor,
        motivoDoCostumaVirar: c.motivo,
        ultimaCompra: ultima,
        telefone: cliente.telefone,
      },
      () => vendedorDaLinha(l),
    );
  });

  const converter = listaConverter(b);
  const fieis = listaFieis(b);
  const faltou = listaIndustriaQueFaltou(b);
  const recompra = listaRecompra(b);
  const abaixo = b.veMeta ? listaIndustriasAbaixo(b, converter) : undefined;
  const inds = porIndustria(b);
  const costumaPorLinha = new Map([...costuma].map(([k, v]) => [k, v.valor]));
  const pv =
    b.gestor && x.porVendedor ? porVendedorDoPlano(b, costumaPorLinha) : null;

  /* E. as 10 primeiras ações de cada vendedor (gestor) */
  let acoesPorVendedor: AcoesDoVendedor[] | null = null;
  if (pv) {
    acoesPorVendedor = pv.linhas
      .filter((v) => v.clientes > 0)
      .sort((p, q) => q.emJogo - p.emJogo || p.chave.localeCompare(q.chave))
      .map((v) => ({
        ...v,
        titulo: `${v.nome} — ${brlCurto(v.emJogo)} em jogo em ${plural(v.clientes, "cliente", "clientes")}`,
        subtitulo:
          `${cap(mesNome(aberto))} até ${dataBr(dadosAte)}: ${brlInteiro(v.vendido)} (${v.variacaoPct === null ? "—" : pct(v.variacaoPct)} sobre ${mesNome(aberto - 1)} no mesmo ponto)` +
          ` · cotações vivas: ${brlInteiro(v.cotacoesVivas)} · costuma virar: ${brlInteiro(v.costumaVirar)}`,
        acoes: prioridades
          .filter((p) => p.vendedor?.chave === v.chave)
          .slice(0, ACOES_POR_VENDEDOR),
      }));
  }

  const mom = momento(b);
  const restantesTxt = (() => {
    const ds: string[] = [];
    const ano = anoDo(aberto);
    const mes = mesDo(aberto);
    for (let d = ctx.diaAte + 1; d <= ultimoDiaDoMes(ano, mes); d++)
      if (ehDiaUtil(ano, mes, d)) ds.push(`${p2(d)}/${p2(mes)}`);
    return ds.length === 0
      ? "Não há mais dia útil no mês."
      : `${ds.length === 1 ? "Fica 1 dia útil" : `Ficam ${ds.length} dias úteis`}: ${listaComE(ds)}.`;
  })();

  const plano: PlanoDoFechamento = {
    versao: 1,
    cabecalho: {
      titulo: `Plano de fechamento de ${mesAno(aberto)}`,
      subtitulo: `Dados de venda até ${dataBrAno(dadosAte)}${r.diaEmAndamento ? " (o dia ainda está correndo)" : ""}. Venda é pedido P ou F com itens, a mesma base do BI. ${restantesTxt}`,
    },
    momento: mom,
    retrato: { cartoes: cartoes(b), diz: retratoDiz(b, inds.linhas) },
    acoes: montarAcoes(b, converter, fieis, faltou, abaixo, acoesPorVendedor),
    quantoVale: quantoVale(b, costuma),
    porIndustria: inds,
    ...(pv ? { porVendedor: pv } : {}),
    listas: {
      converter,
      fieis,
      industriaQueFaltou: faltou,
      recompra,
      ...(abaixo ? { industriasAbaixo: abaixo } : {}),
      ampliar: {
        id: "ampliar",
        titulo: `5. Ampliar — o que oferecer a mais aos ${alvos.length} clientes mais prováveis`,
        descricao:
          "A regra do «Expandir mix» da tela de pedido: produtos da indústria que o cliente nunca comprou, que outros clientes ativos da mesma carteira compram (2 ou mais), com linha ativa e preço em alguma tabela da indústria; selo POPULAR (25% ou mais) e EM ALTA (7% ou mais). Indústria = a da cotação aberta ou a principal do cliente; os clientes são os primeiros das prioridades. No editor de pedido o preço sai da tabela do pedido.",
        colunas: b.gestor
          ? [
              "Cliente",
              "Indústria",
              "Vendedor",
              "Produtos (código · quantos clientes da carteira compram)",
            ]
          : [
              "Cliente",
              "Indústria",
              "Produtos (código · quantos clientes da carteira compram)",
            ],
        linhas: alvos,
      },
    },
    prioridades: {
      id: "prioridades",
      titulo: "Prioridades — uma linha por cliente ou rede",
      descricao:
        "Ordem = o que costuma virar (o dinheiro em jogo vezes a chance medida); a cotação confirmada vem pelo valor cheio; as linhas sem chance medida (só cotação aberta ou pedido do portal) vêm depois, pelo em jogo.",
      colunas: b.gestor
        ? [
            "Prioridade",
            "Cód.",
            "Cliente",
            "Vendedor",
            "Por quê",
            "O que oferecer",
            "Em jogo",
            "Costuma virar",
            "Última compra",
            "Telefone",
          ]
        : [
            "Prioridade",
            "Cód.",
            "Cliente",
            "Por quê",
            "O que oferecer",
            "Em jogo",
            "Costuma virar",
            "Última compra",
            "Telefone",
          ],
      linhas: prioridades,
    },
    ...(acoesPorVendedor
      ? {
          acoesPorVendedor: {
            texto:
              "Ordem = o que costuma virar (o dinheiro em jogo vezes a chance medida); cotação confirmada vem pelo valor cheio. A lista completa de cada vendedor está numa aba da planilha.",
            vendedores: acoesPorVendedor,
          },
        }
      : {}),
    limites: limites(b, inds.linhas),
  };
  return plano;
}

/** Os alvos do «Ampliar» (cliente × indústria × a carteira dele) — o que a 2ª leitura (`lerMixDoAmpliar`) precisa. */
export function alvosDoAmpliar(
  p: FechamentoPronto,
  vendedorDoCliente: (clienteId: number) => number | null,
): Array<{
  clienteId: number;
  industriaId: number;
  vendedorId: number | null;
}> {
  if (!p.plano) return [];
  return p.plano.listas.ampliar.linhas.map((a) => ({
    clienteId: a.cliente.id,
    industriaId: a.industria.id,
    vendedorId: vendedorDoCliente(a.cliente.id),
  }));
}

/* ── G. A planilha (uma aba por lista, as colunas do plano de 24/11) ─────────────────────────────────────────────── */

export type CelulaDaPlanilha = string | number | null;
export interface AbaDaPlanilha {
  nome: string;
  colunas: string[];
  linhas: CelulaDaPlanilha[][];
}
export interface PlanilhaDoFechamento {
  /** O nome do arquivo sugerido («Plano-fechamento-novembro-2026.xlsx»). */
  arquivo: string;
  abas: AbaDaPlanilha[];
}

/** As colunas de trabalho que a planilha de 24/11 deixava em branco para o vendedor preencher. */
const DE_TRABALHO = ["Liguei (S/N)", "Vendeu (R$)", "Observação"];
const vazio3 = (): CelulaDaPlanilha[] => [null, null, null];
const dataCel = (iso: string | null) => (iso ? dataBrAno(iso) : "");
const nomeDeAba = (s: string, usados: Set<string>) => {
  let n = s
    .replace(/[\\/?*[\]:]/g, " ")
    .slice(0, 31)
    .trim();
  let k = 2;
  while (usados.has(n)) n = `${n.slice(0, 28)} ${k++}`;
  usados.add(n);
  return n;
};
const sn = (b: boolean) => (b ? "S" : "N");

/**
 * A planilha do plano, PRONTA (G): uma aba por lista, as colunas do plano de 24/11 (com «Liguei / Vendeu / Observação» em
 * branco). O REP recebe só as abas dele (sem a de indústrias abaixo da meta, sem o retrato e as abas por vendedor).
 */
export function planilhaDoFechamento(
  p: FechamentoPronto,
): PlanilhaDoFechamento | null {
  const pl = p.plano;
  if (!pl || !p.retrato) return null;
  const gestor = p.escopo === "gestor";
  const veMeta = veMetaDoPronto(p);
  const usados = new Set<string>();
  const abas: AbaDaPlanilha[] = [];
  const aba = (nome: string, colunas: string[], linhas: CelulaDaPlanilha[][]) =>
    abas.push({ nome: nomeDeAba(nome, usados), colunas, linhas });
  const vend = (v?: { nome: string }) => (gestor ? [v?.nome ?? ""] : []);
  const cVend = gestor ? ["Vendedor"] : [];

  /* Resumo */
  const resumo: CelulaDaPlanilha[][] = [
    [pl.cabecalho.titulo, pl.cabecalho.subtitulo, null],
  ];
  for (const c of pl.retrato.cartoes)
    resumo.push([c.titulo, c.valor, c.detalhe]);
  for (const q of pl.quantoVale.tabela)
    resumo.push([q.rotulo, q.valor, q.detalhe]);
  resumo.push(["O que o retrato diz", null, pl.retrato.diz]);
  for (const a of pl.acoes)
    resumo.push([`${pl.momento.titulo} — ${a.ordem}`, a.valor, fraseDaAcao(a)]);
  aba("Resumo", ["Item", "Valor", "Detalhe"], resumo);

  /* Retrato por indústria e por vendedor */
  aba(
    "Retrato-Industrias",
    [
      "Indústria",
      "Ativa",
      `Vendido no mês`,
      "Mês anterior no mesmo ponto",
      "Ano anterior no mesmo ponto",
      ...(veMeta ? ["Meta", "% da meta"] : []),
      "Projeção BI",
      ...(veMeta ? ["Falta p/ meta"] : []),
      "Clientes no mês",
      "Clientes no mês anterior",
    ],
    pl.porIndustria.linhas.map((i) => [
      `${i.nome} (${i.id})`,
      sn(i.ativa),
      i.vendido,
      i.anterior,
      i.anoAnterior,
      ...(veMeta
        ? [
            i.meta ?? 0,
            i.pctDaMeta === null || i.pctDaMeta === undefined
              ? null
              : arred2(i.pctDaMeta),
          ]
        : []),
      i.projecao,
      ...(veMeta ? [i.faltaParaMeta ?? 0] : []),
      i.clientes,
      i.clientesAnterior,
    ]),
  );
  if (gestor && pl.porVendedor)
    aba(
      "Retrato-Vendedores",
      [
        "Vendedor",
        "Clientes ativos",
        "Vendido no mês",
        "Mês anterior no mesmo ponto",
        "Ano anterior no mesmo ponto",
        "Média mensal (6 meses)",
        "Em jogo",
        "Clientes p/ procurar",
      ],
      pl.porVendedor.linhas.map((v) => [
        v.nome,
        v.clientesAtivos,
        v.vendido,
        v.anterior,
        v.anoAnterior,
        v.mediaMensal,
        v.emJogo,
        v.clientes,
      ]),
    );

  /* Consolidado (as prioridades) */
  const linhaDePrioridade = (x: LinhaDePrioridade): CelulaDaPlanilha[] => [
    x.prioridade,
    x.cliente.id,
    x.grupo.tipo === "rede"
      ? `${x.grupo.nome} — ${x.cliente.nome}`
      : x.cliente.nome,
    ...vend(x.vendedor),
    x.porQue.join(" + "),
    x.oQueOferecer.join(" | "),
    x.emJogo,
    x.costumaVirar,
    dataCel(x.ultimaCompra),
    x.telefone ?? "",
    ...vazio3(),
  ];
  const colPrioridade = [
    "Prioridade",
    "Cód.",
    "Cliente",
    ...cVend,
    "Por quê",
    "O que oferecer",
    "Em jogo",
    "Costuma virar",
    "Última compra",
    "Telefone",
    ...DE_TRABALHO,
  ];
  aba(
    "Consolidado",
    colPrioridade,
    pl.prioridades.linhas.map(linhaDePrioridade),
  );

  /* As listas */
  aba(
    "1-Converter",
    [
      "Situação",
      "Nº",
      "Data",
      "Cód.",
      "Cliente",
      "Indústria",
      "Itens",
      "Valor",
      "Em jogo",
      "Última compra",
      ...cVend,
      "Telefone",
      "Aviso",
      ...DE_TRABALHO,
    ],
    pl.listas.converter.linhas.map((c) => [
      c.rotuloSituacao,
      c.pedido,
      dataCel(c.data),
      c.cliente.id,
      c.cliente.nome,
      c.industria.nome,
      c.itens,
      c.valor,
      c.emJogo,
      dataCel(c.ultimaCompra),
      ...vend(c.vendedor),
      c.cliente.telefone ?? "",
      c.aviso ?? "",
      ...vazio3(),
    ]),
  );
  aba(
    "2-Fieis-parados",
    [
      "Cód.",
      "Cliente",
      "Rede",
      "Meses c/ compra (de 6)",
      "Média mensal",
      "Em jogo (mediana)",
      "Última compra",
      "Dias parado",
      "Indústrias habituais",
      ...cVend,
      "Telefone",
      ...DE_TRABALHO,
    ],
    pl.listas.fieis.linhas.map((f) => [
      f.cliente.id,
      f.cliente.nome,
      f.grupo.tipo === "rede" ? f.grupo.nome : "",
      f.mesesComCompra,
      f.mediaMensal,
      f.emJogo,
      dataCel(f.ultimaCompra),
      f.diasParado,
      f.industriasHabituais.map((i) => i.nome).join(", "),
      ...vend(f.vendedor),
      f.cliente.telefone ?? "",
      ...vazio3(),
    ]),
  );
  aba(
    "2b-Industria-faltou",
    [
      "Cód.",
      "Cliente",
      "Rede",
      "Indústria",
      "Meses c/ compra (de 6)",
      "Média mensal da indústria",
      "Última compra da indústria",
      "Comprou outra marca no mês",
      ...cVend,
      "Telefone",
      ...DE_TRABALHO,
    ],
    pl.listas.industriaQueFaltou.porLoja.map((x) => [
      x.cliente.id,
      x.cliente.nome,
      x.rede ?? "",
      x.industria.nome,
      x.mesesComCompra,
      x.mediaMensal,
      dataCel(x.ultimaCompra),
      sn(x.comprouOutraIndustriaNoMes),
      ...vend(x.vendedor),
      x.cliente.telefone ?? "",
      ...vazio3(),
    ]),
  );
  aba(
    "2b-Por-rede",
    [
      "Rede ou cliente",
      "Indústria",
      "Lojas",
      "Meses c/ compra (de 6)",
      "Média mensal somada",
      "Em jogo (mediana)",
      "Última compra",
      "Comprou outra marca no mês",
      ...cVend,
    ],
    pl.listas.industriaQueFaltou.linhas.map((x) => [
      x.grupo.nome,
      x.industria.nome,
      x.lojasCompradoras,
      x.mesesComCompra,
      x.mediaMensal,
      x.emJogo,
      dataCel(x.ultimaCompra),
      sn(x.comprouOutraIndustriaNoMes),
      ...vend(x.vendedor),
    ]),
  );
  aba(
    "3-Recompra",
    [
      "Cód.",
      "Cliente",
      "Rede",
      "Ritmo (dias)",
      "Última compra",
      "Devia comprar em",
      "Situação",
      "Compra média 12m",
      "Em jogo (mediana)",
      "Indústria principal",
      ...cVend,
      "Telefone",
      ...DE_TRABALHO,
    ],
    pl.listas.recompra.linhas.map((x) => [
      x.cliente.id,
      x.cliente.nome,
      x.tipo === "rede" ? x.grupo.nome : "",
      x.ritmoDias,
      dataCel(x.ultimaCompra),
      dataCel(x.vence),
      x.rotuloSituacao,
      x.compraMedia,
      x.emJogo,
      x.industriasPrincipais.map((i) => i.nome).join(", "),
      ...vend(x.vendedor),
      x.cliente.telefone ?? "",
      ...vazio3(),
    ]),
  );
  if (veMeta && pl.listas.industriasAbaixo)
    aba(
      "4-Industria-meta",
      [
        "Indústria",
        "Cód.",
        "Cliente",
        "Vezes na reta final (de 6 meses)",
        "Média por vez",
        "Última compra da indústria",
        "Vendedor",
        "Telefone",
        ...DE_TRABALHO,
      ],
      pl.listas.industriasAbaixo.pares.map((x) => [
        x.industria.nome,
        x.cliente.id,
        x.grupo.tipo === "rede"
          ? `${x.grupo.nome} — ${x.cliente.nome}`
          : x.cliente.nome,
        x.vezes,
        x.emJogo,
        dataCel(x.ultimaCompra),
        x.vendedor.nome,
        x.cliente.telefone ?? "",
        ...vazio3(),
      ]),
    );
  aba(
    "5-Ampliar",
    [
      "Cód.",
      "Cliente",
      "Indústria",
      ...cVend,
      "Produto (código)",
      "Descrição",
      "Clientes da carteira que compram",
      "Selo",
      ...DE_TRABALHO,
    ],
    pl.listas.ampliar.linhas.flatMap((a) =>
      (a.produtos ?? []).length === 0
        ? [
            [
              a.cliente.id,
              a.cliente.nome,
              a.industria.nome,
              ...vend(a.vendedor),
              "",
              a.vazio ?? "",
              "",
              "",
              ...vazio3(),
            ],
          ]
        : (a.produtos ?? []).map((x) => [
            a.cliente.id,
            a.cliente.nome,
            a.industria.nome,
            ...vend(a.vendedor),
            x.codigo,
            x.nome ?? "",
            `${x.clientes} de ${x.base} (${x.percentual}%)`,
            x.selo,
            ...vazio3(),
          ]),
    ),
  );
  /* uma aba por vendedor, com a lista COMPLETA dele (gestor) */
  if (gestor && pl.acoesPorVendedor)
    for (const v of pl.acoesPorVendedor.vendedores)
      aba(
        `V-${v.nome}`,
        colPrioridade,
        pl.prioridades.linhas
          .filter((x) => x.vendedor?.chave === v.chave)
          .map(linhaDePrioridade),
      );
  const r = p.retrato;
  return {
    arquivo: `Plano-fechamento-${MESES[r.mes - 1]}-${r.ano}.xlsx`,
    abas,
  };
}

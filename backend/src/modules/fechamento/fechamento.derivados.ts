/**
 * FECHAMENTO DO MÊS — as contas (F1, 25/11/2026; D-PF-01..06). PURO: sem banco, sem relógio — tudo entra por parâmetro.
 *
 * O que encantou no plano de 24/11 não foram as listas: foi UMA frase ("a queda do mês é uma rede × uma indústria") e a
 * fila de quem procurar ao lado. Este arquivo é a máquina que acha essa frase todo mês, com os números que a sustentam
 * (war game `war-games/plano-fechamento/WAR-GAME.md`; gabarito `outputs/F0-medicoes.md`).
 *
 * NADA DE CONTA NOVA ONDE A CASA JÁ TEM UMA — aqui só se COMPÕE:
 *   · projeção do mês  → `projetarMes` + `fracoesDoPerfil` do BI (o perfil dos 12 meses fechados; nunca média diária);
 *   · meta (só gestor) → `calcularMetas` do BI (ativas com meta; D-PF-03: o REP não recebe meta nenhuma);
 *   · rede             → `agruparRedesEmRisco` (só o `cli_redeloja` digitado une; o CNPJ não une mais — Hamilton, 25/11/2026) — rodada sobre
 *                        TODOS os ativos do tenant e só DEPOIS recortada pelo escopo (F0 §4: o corte de palavra genérica
 *                        mede a frequência sobre as lojas recebidas; com só a carteira do REP as redes sairiam outras);
 *   · dias úteis       → a régua única `shared/diasUteis.ts` (D-PF-02: feriado nacional descontado);
 *   · venda            → P/F com itens (a leitura em `fechamento.consultas.ts`; aqui só se soma).
 *
 * As quatro peças da resposta:
 *   1. RETRATO — o mês até o "dados até" × a projeção do BI; meta SÓ para quem vê a carteira inteira. A COMPARAÇÃO com o
 *      mês anterior e com o mesmo mês do ano anterior é feita no ÚLTIMO DIA FECHADO (decisão pós-F1, 25/11/2026: o dia
 *      em andamento distorce — às 10h ele tem uma fração da venda e puxa o mês para baixo) e no mesmo ponto em dias úteis
 *      (o N-ésimo dia útil do outro mês, N = dias úteis do mês até o dia fechado). A resposta diz o ponto usado;
 *   2. FILA "de sempre que faltou" — pela REDE antes da loja: rede×indústria (ou cliente avulso×indústria) que comprou
 *      em ≥ 4 dos 6 meses fechados e não comprou neste mês; em jogo = mediana dos meses com compra; uma linha por
 *      rede/cliente (pares do mesmo grupo SOMAM: são compras diferentes);
 *   3. VALOR (D-PF-06) — "em jogo" + "nos meses anteriores, no mesmo ponto, X de Y destes compraram" com a base escrita.
 *      Nunca "esperado" ao centavo, nunca somado à projeção (a projeção já contém quem compra sozinho);
 *   4. MANCHETE — detector determinístico: o par grupo×indústria que mais explica a variação contra o mês anterior no
 *      mesmo ponto, dito como contrafactual ("sem ele o mês estaria +2%"). Decomposição não é causa: só o fato.
 *      Quando o mês NÃO cai (F2c, 25/11/2026), a manchete destaca a maior FALTA da fila ("a rede X ainda não comprou a
 *      indústria Y: costuma vir R$ N por mês"), só se ela for relevante (`VALOR_MINIMO_DA_FALTA`); nunca junto da queda.
 *
 * F6 (28/11/2026, Hamilton: «o mais completo possível no app»):
 *   · motivo «indústria abaixo da meta» (Lista 4 do plano) — SÓ GESTOR, com aferição própria (`MotivoNaFila.afericao`);
 *   · retrato POR VENDEDOR (`porVendedor`, só gestor): vendido, em jogo e linhas por dono de carteira; «sem dono» junta
 *     sem vendedor e promotor; cada linha da fila conta para UM vendedor (`vendedorDaLinha`), então tudo soma;
 *   · cotação comprada EM PARTE medida e listada (`cotacoesCompradasEmParte`); a regra é o interruptor único
 *     `COTACAO_COMPRADA_EM_PARTE` (decisão do Hamilton).
 *
 * Linguagem: VENDAS, nunca comissão; "fechamento do mês", "em jogo", "de sempre que faltou". Sem "churn" na resposta.
 */
import { calcularMetas } from "../bi/motor/rotinas/calculos";
import {
  acumuladosPorMes,
  DIA_MINIMO_DA_PROJECAO,
  fracoesDoPerfil,
  mediana,
  projetarMes,
} from "../bi/motor/rotinas/projecao";
import type { LinhaDiaria } from "../bi/motor/rotinas/projecao.serie";
import { brl, pct } from "../bi/motor/engine/format";
import {
  contarDiasUteis,
  diasUteisDepoisDe,
  REGUA_DE_DIAS_UTEIS,
  ultimoDiaDoMes,
} from "../../shared/diasUteis";
import {
  anoDo,
  arred2,
  cotacoesQueContam,
  dataBr,
  dataBrAno,
  diaDaData,
  diasEntre,
  isoDe,
  mesDo,
  p2,
  pontoDoMes,
  rotuloMes,
  somaArred,
  somaDias,
  somaEntre,
  valorQueConta,
  variacaoPct,
  veMetaDaEntrada,
  ymDaData,
} from "./fechamento.util";
import { montarPlano, type PlanoDoFechamento } from "./fechamento.plano";
import { mesesFechadosDoAno } from "../../shared/mesesFechados";
import { agruparRedesEmRisco } from "../churn/redesEmRisco";
import { ritmoDosDiasDeCompra, type DiaDeCompra } from "../churn/churn.service";
import { LIMIAR_FRIO_DIAS } from "../../shared/statusCliente";
import {
  ROTULO_SITUACAO,
  SITUACAO_DO_PORTAL,
  SITUACOES_DE_COTACAO,
} from "../../shared/situacaoPedido";

/* ── Constantes (calibradas em UM tenant, o piloto de 24/11; ficam aqui para a revisão em outro tenant) ─────────────── */

/** Meses fechados que formam o costume do par. */
export const MESES_DO_COSTUME = 6;
/** Em quantos desses meses o par tem de ter comprado para ser "de sempre" (4 de 6, o corte do plano de 24/11). */
export const MESES_MINIMOS_DO_COSTUME = 4;
/** Meses fechados anteriores em que a mesma regra é reaplicada para dizer quanto costuma vir (D-PF-06). */
export const MESES_DA_AFERICAO = 8;
/** Abaixo desta base (pares avaliados somados nos meses da aferição) a proporção NÃO é dita: base curta (war game F9). */
export const BASE_MINIMA_DA_AFERICAO = 30;
/** Manchete "concentrada": o par principal explica ao menos esta fração da variação líquida (queda) do mês… */
export const PARCELA_MINIMA_DA_MANCHETE = 0.5;
/** …e a variação dele é ao menos esta fração do vendido no mês anterior no mesmo ponto (piso de valor; R2). */
export const VALOR_MINIMO_DA_MANCHETE = 0.02;
/**
 * Manchete de FALTA (F2c, Hamilton 25/11/2026): quando o mês NÃO está caindo, o maior par da fila vira manchete só se o
 * «em jogo» dele (mediana mensal) for ao menos esta fração do vendido no mês anterior no mesmo ponto — o mesmo piso de
 * valor da manchete de queda. Abaixo disso o par é pequeno para manchete e ela continua «sem queda» (sem destaque).
 */
export const VALOR_MINIMO_DA_FALTA = 0.02;
/** Quantos pares seguintes a manchete leva (para a IRIS narrar e a tela detalhar). */
const PARES_SEGUINTES = 4;
/** F3: cotação VIVA = de até 60 dias antes do "dados até" (inclusive; a janela do plano de 24/11). */
export const DIAS_DA_COTACAO_VIVA = 60;
/** F3: o ticket típico da recompra olha os dias de compra dos últimos 365 dias até o "dados até". */
export const DIAS_DO_TICKET = 365;
/**
 * F6 (Lista 4 do plano de 24/11): «indústria abaixo da meta» — em quantos dos `MESES_DO_COSTUME` meses fechados a rede ou
 * o cliente tem de ter comprado a indústria DEPOIS do mesmo ponto do mês (o N-ésimo dia útil, N = dias úteis até o
 * "dados até") para contar como quem compra na reta final. 2 de 6, o corte do plano.
 */
export const MESES_MINIMOS_DA_RETA_FINAL = 2;
/** F6 (war game F12): meta do mês acima deste múltiplo do costume mensal da indústria ganha o selo «meta fora da curva». */
export const META_FORA_DA_CURVA = 2;

/**
 * F6 (28/11/2026) — a cotação que a loja comprou EM PARTE depois (comprou a mesma indústria na data dela ou depois, mas
 * MENOS do que o valor cotado; o caso de uma cotação de ~R$ 170 mil com R$ 31 mil comprados depois):
 *   · "fora"            — a regra de 24/11, como sempre foi: qualquer compra posterior tira a cotação da fila (ela é
 *                         contada em `cotacoesJaCompradas` e listada em `cotacoesCompradasEmParte`);
 *   · "na_fila_marcada" — a cotação comprada em parte FICA na linha, marcada «comprou R$ X depois (parcial)», e o em jogo
 *                         dela é o SALDO (cotado − comprado). A comprada por inteiro (comprado ≥ cotado) sai do mesmo jeito.
 * DECISÃO DO HAMILTON (28/11/2026, D-PF-07): «na_fila_marcada» (as duas opções, com os números do banco, estão em
 * `war-games/plano-fechamento/outputs/F6.md`). ESTE é o único interruptor.
 */
export type RegraDaCotacaoCompradaEmParte = "fora" | "na_fila_marcada";
export const COTACAO_COMPRADA_EM_PARTE: RegraDaCotacaoCompradaEmParte =
  "na_fila_marcada";

/* ── Os motivos da fila (F3, 25/11/2026) ─────────────────────────────────────────────────────────────────────────── */

export type MotivoDaFila =
  | "portal"
  | "cotacao"
  | "de_sempre_que_faltou"
  | "recompra_vencendo"
  | "fiel_sem_compra"
  | "industria_abaixo_da_meta";

/**
 * A ordem dos motivos na linha e nos chips: do que mais depende do REP (o pedido já feito pelo lojista) ao costume. F6: a
 * «indústria abaixo da meta» vem por último — a meta só PRIORIZA (war game F12), então no empate os outros vencem.
 */
export const MOTIVOS_DA_FILA: readonly MotivoDaFila[] = [
  "portal",
  "cotacao",
  "de_sempre_que_faltou",
  "recompra_vencendo",
  "fiel_sem_compra",
  "industria_abaixo_da_meta",
];
/**
 * F6: motivos que só quem vê a carteira inteira recebe. A «indústria abaixo da meta» escolhe a indústria PELA META da
 * empresa: mostrar ao REP o motivo (mesmo sem o número) diria a ele quais indústrias estão abaixo da meta — a meta por
 * tabela (D-PF-03; risco R6 do war game). Para o REP o motivo não é montado e nem aparece nos chips.
 */
export const MOTIVOS_SO_DO_GESTOR: ReadonlySet<MotivoDaFila> = new Set([
  "industria_abaixo_da_meta",
]);

/** Rótulos e a explicação de cada motivo — prontos para a tela (chip, dica) e para a IRIS narrar. */
export const MOTIVO: Record<
  MotivoDaFila,
  { rotulo: string; rotuloCurto: string; descricao: string }
> = {
  portal: {
    rotulo: "Pedido do portal",
    rotuloCurto: "Portal",
    descricao:
      "Pedido feito pelo lojista no portal, aguardando você conferir e transmitir. Se a loja já comprou a mesma indústria depois dele, aparece marcado como possível duplicata e fica fora do em jogo.",
  },
  cotacao: {
    rotulo: "Cotação",
    rotuloCurto: "Cotação",
    descricao: `Cotação aberta ou confirmada dos últimos ${DIAS_DA_COTACAO_VIVA} dias, sem compra da mesma indústria pela loja depois dela. A cotação que vira pedido muda de situação sem deixar rastro, então o sistema não sabe quantas costumam virar pedido: a fila mostra o valor, não a chance.`,
  },
  de_sempre_que_faltou: {
    rotulo: "De sempre que faltou",
    rotuloCurto: "De sempre",
    descricao: `Rede ou cliente que comprou a indústria em ${MESES_MINIMOS_DO_COSTUME} ou mais dos últimos ${MESES_DO_COSTUME} meses e ainda não a comprou neste mês. Em jogo: a mediana dos meses com compra.`,
  },
  recompra_vencendo: {
    rotulo: "Recompra vencendo",
    rotuloCurto: "Recompra",
    descricao:
      "Pelo ritmo de compra da Carteira em Risco (uma compra por dia), a próxima compra vence até o fim do mês. Rede conta como UM cliente: o ritmo e o ticket são os da rede, somando as compras de todas as lojas dela (duas lojas no mesmo dia = uma compra). Em jogo: o ticket típico (a mediana do valor por dia de compra nos últimos 12 meses).",
  },
  fiel_sem_compra: {
    rotulo: "Fiel sem compra no mês",
    rotuloCurto: "Fiel",
    descricao: `Rede ou cliente que comprou em ${MESES_MINIMOS_DO_COSTUME} ou mais dos últimos ${MESES_DO_COSTUME} meses e ainda não comprou nada neste mês. Em jogo: a mediana dos meses com compra.`,
  },
  industria_abaixo_da_meta: {
    rotulo: "Indústria abaixo da meta",
    rotuloCurto: "Meta",
    descricao: `Indústria ativa cuja projeção do mês está abaixo da meta, e a rede ou o cliente costuma comprá-la na reta final: comprou dela depois deste mesmo ponto do mês (em dias úteis) em ${MESES_MINIMOS_DA_RETA_FINAL} ou mais dos últimos ${MESES_DO_COSTUME} meses e ainda não a comprou neste mês. Em jogo: a média do que veio por vez nessa reta final. Meta acima de ${META_FORA_DA_CURVA} vezes o costume da indústria leva o aviso «meta fora da curva». Só aparece para quem vê a carteira inteira.`,
  },
};

/* ── Entrada ──────────────────────────────────────────────────────────────────────────────────────────────────────── */

export interface ClienteDoFechamento {
  id: number;
  /** Nome reduzido (o que circula em pedidos e na IRIS). */
  nome: string;
  /** `cli_tipopes = 'A'` (cadastro de HOJE). */
  ativo: boolean;
  vendedorId: number | null;
  vendedor: string | null;
  /**
   * F6: o dono da carteira não cumpre metas (`ven_cumpremetas = 'N'` = serviço interno, 04/12/2026; o nome do campo
   * vem de quando se achava que era promotor — o x99 do piloto). No recorte por
   * vendedor do gestor o cliente cai em «sem dono», como no plano de 24/11. Ausente = cumpre.
   */
  vendedorPromotor?: boolean;
  raizCnpj: string | null;
  redeLoja: string | null;
  /** Está na carteira de quem pede (a cláusula de carteira da casa, avaliada no banco). */
  noEscopo: boolean;
  /**
   * F9a: o telefone do cadastro (`cli_fone1`, o do botão Ligar da casa — `bi/motor/rotinas/contato.ts`; o plano de 24/11
   * mostrava o mesmo campo, sem tratamento). SÓ de cliente no escopo de quem pede (a leitura zera os outros). Ausente/null
   * = sem telefone.
   */
  telefone?: string | null;
  /**
   * F9c: o celular do WhatsApp (`cli_fone3` — decisão de 27/10/2026: WhatsApp usa o fone3, SEM cair no fone1), cru. A
   * MESMA guarda do telefone: só de cliente no escopo de quem pede (a leitura zera os outros). Ausente/null = sem celular.
   */
  celular?: string | null;
}
export interface IndustriaDoFechamento {
  id: number;
  nome: string;
  ativa: boolean;
  /** Está no escopo de indústria de quem pede (`buildIndustryScope`, avaliado no banco). */
  noEscopo: boolean;
}
/** Venda (P/F com itens) de um cliente numa indústria num dia — a soma dos itens. */
export interface VendaDoDia {
  clienteId: number;
  industriaId: number;
  /** AAAA-MM-DD */
  data: string;
  valor: number;
  /** F9a: quantos pedidos fazem esta linha (só na parte ao vivo da leitura — o mês aberto sempre está nela). */
  pedidos?: number;
}
/** F3: cotação (C/A) ou pedido do portal (J) em aberto, com itens (valor = soma dos itens). Tenant inteiro; o recorte é aqui. */
export interface DocumentoEmAberto {
  pedido: string;
  clienteId: number;
  industriaId: number;
  /** `C`/`A`/`CC` (cotação) ou `J` (portal). */
  situacao: string;
  /** AAAA-MM-DD */
  data: string;
  valor: number;
  /** F9a: linhas de item do documento (a coluna «Itens» do plano de 24/11). */
  itens?: number;
}
/**
 * F9a: uma cotação ANTIGA que continua cotação (C/A, de 1º de janeiro do ano anterior até 61 dias antes do "dados até") e
 * se a loja comprou a mesma indústria em até 30 dias depois dela — a base da «taxa de cotação» do plano de 24/11. Tenant
 * inteiro; o recorte de escopo é feito aqui.
 */
export interface CotacaoAntiga {
  clienteId: number;
  industriaId: number;
  /** AAAA-MM-DD */
  data: string;
  /** Houve venda (P/F com itens) da mesma loja × indústria da data dela até 30 dias depois. */
  seguida: boolean;
}
/**
 * F9a: um produto a oferecer na lista «Ampliar» (a regra do Expandir Mix, lida em `lerMixDoAmpliar`): o que outros
 * clientes ativos da MESMA carteira compram da indústria e o alvo nunca comprou, com linha ativa e preço > 0 em alguma
 * tabela da indústria. `clientes` de `base` (clientes da carteira que compram da indústria); `selo` pela régua do Mix.
 */
export interface ProdutoDoAmpliar {
  clienteId: number;
  industriaId: number;
  codigo: string;
  nome: string | null;
  clientes: number;
  base: number;
  percentual: number;
  selo: "POPULAR" | "EM ALTA" | "NICHO";
}
/** F3: o ritmo de compra de um cliente ATIVO da carteira, como a Carteira em Risco o calcula (`lerRitmosDoChurn`). */
export interface RitmoDaCarteira {
  clienteId: number;
  /** O estado da Carteira em Risco (SAUDAVEL, ATRASADO, PERDIDO…). */
  estado: string;
  ritmoDias: number | null;
  diasParado: number | null;
  atrasoRelativo: number | null;
  ultimaCompra: string | null;
}
/** Meta de uma indústria no mês do "dados até" (R$). */
export interface MetaDaIndustria {
  industriaId: number;
  meta: number;
}

export interface EntradaDoFechamento {
  /** F11: o mês pedido já acabou (`?mes=`): o dia de `dadosAte` não está mais correndo. */
  mesFechado?: boolean;
  /** Último dia com venda que não está no futuro (o "hoje" da base); null = base sem venda. */
  dadosAte: string | null;
  /** A data do relógio (AAAA-MM-DD): se é igual ao "dados até", o dia ainda está correndo. */
  hojeDoRelogio: string;
  /** Quem pede enxerga a carteira inteira (gestor/master ou "todos atendem todos"). */
  gestor: boolean;
  /** Operador sem vínculo de vendedor: tela vazia coerente. */
  semCarteira: boolean;
  clientes: ClienteDoFechamento[];
  industrias: IndustriaDoFechamento[];
  /** Vendas de TODOS os clientes (o recorte de escopo é feito aqui, pelas flags `noEscopo`), do início da janela ao "dados até". */
  vendas: VendaDoDia[];
  /** Metas do mês aberto (só o PAPEL de gestor, D-17; null = não lidas — o REP e o operador «livre» nunca as recebem). */
  metas: MetaDaIndustria[] | null;
  /** F3: cotações vivas e pedidos do portal (só no modo completo; ausente/null = não lidos). */
  documentos?: DocumentoEmAberto[] | null;
  /** F3: o ritmo de cada cliente ativo da carteira (só no modo completo; ausente/null = a recompra não entra). */
  ritmos?: RitmoDaCarteira[] | null;
  /**
   * F5: os dias de compra da Carteira em Risco (a `ped` do churn: uma linha por cliente ativo da carteira × dia, todo o
   * histórico, no recorte de indústria de quem pede) e o «hoje» dela — de onde sai o ritmo da REDE. Ausente/null = a
   * recompra das redes não entra.
   */
  diasDeCompra?: { hoje: string | null; dias: DiaDeCompra[] } | null;
  /** F9a: a hora do relógio de São Paulo (0–23) quando a leitura foi feita; null/ausente = desconhecida (teste com «hoje»). */
  horaDoRelogio?: number | null;
  /** F9a: as cotações antigas que continuam cotação (a base da taxa de cotação do plano de 24/11). Ausente = não lidas. */
  cotacoesAntigas?: CotacaoAntiga[] | null;
  /** F9a: a data da primeira cotação confirmada (`A`) do tenant — desde quando a situação existe. */
  confirmadaDesde?: string | null;
  /** F9a: os produtos da lista «Ampliar» dos alvos do plano (2ª leitura, depois da 1ª montagem). Ausente = não lidos. */
  mix?: ProdutoDoAmpliar[] | null;
}

/* ── Saída ────────────────────────────────────────────────────────────────────────────────────────────────────────── */

export interface Comparacao {
  /** Data do ponto comparável (o N-ésimo dia útil daquele mês; null = antes do dia 1). */
  ponto: string | null;
  ano: number;
  mes: number;
  vendido: number;
  /** vendido no mês ATÉ O ÚLTIMO DIA FECHADO (`Retrato.pontoDaComparacao`) ÷ este − 1, em % (null sem base). */
  variacaoPct: number | null;
}

/** O ponto do mês aberto em que a comparação é feita: o último dia FECHADO (o dia em andamento fica fora). */
export interface PontoDaComparacao {
  /** O último dia fechado do mês (AAAA-MM-DD); null = nenhum dia fechado no mês ainda (o dia 1 está correndo). */
  data: string | null;
  /** Dias úteis do mês até esse dia (o N do "mesmo ponto"). */
  diasUteis: number;
  /** Vendido no mês até esse dia (a base da comparação; o `vendido` do retrato vai até o "dados até"). */
  vendido: number;
  /** O "dados até" que ficou FORA da comparação porque o dia ainda está correndo (null = nada ficou fora). */
  deixouDeFora: string | null;
  /** Frase pronta para a tela e a IRIS: que ponto foi usado e por quê. */
  texto: string;
}

export interface MetaDoRetrato {
  meta: number;
  /** Vendido no mês nas indústrias ATIVAS com meta (a definição da casa). */
  realizado: number;
  pct: number;
  falta: number;
  /** Falta ÷ dias úteis restantes (régua nova); null com meta batida ou sem dia útil. */
  porDiaUtil: number | null;
  industrias: number;
}

export interface ProjecaoDoRetrato {
  tipo: "projetada" | "aritmetica";
  /** "antes_do_dia_15" | "perfil_curto" quando não projeta. */
  motivo: string | null;
  central: number | null;
  min: number | null;
  max: number | null;
  /** Meses fechados que formam o perfil. */
  nPerfil: number;
  base: string;
  /** F9a: a fração mediana do mês vendida até este dia nos meses do perfil (0–1); null quando não projeta. */
  fracaoMediana?: number | null;
}

export interface Retrato {
  ano: number;
  mes: number;
  /** Último dia com venda (o mês vai até aqui). */
  dadosAte: string;
  /** O "dados até" é hoje: o dia ainda corre, e a comparação puxa o mês para baixo até fechar. */
  diaEmAndamento: boolean;
  vendido: number;
  regua: string;
  diasUteis: { ate: number; noMes: number; restantes: number };
  mesAnterior: Comparacao;
  anoAnterior: Comparacao;
  /** Onde a comparação foi feita no mês aberto (o último dia fechado) — campo aditivo de 25/11/2026. */
  pontoDaComparacao: PontoDaComparacao;
  projecao: ProjecaoDoRetrato;
  /** SÓ para quem vê a carteira inteira (D-PF-03). Para o REP a chave NÃO EXISTE. null = sem meta cadastrada. */
  meta?: MetaDoRetrato | null;
}

export interface GrupoRef {
  tipo: "rede" | "cliente";
  /** `rede:<menor código de loja da rede>` ou `cliente:<código>` — estável entre chamadas. */
  chave: string;
  nome: string;
  /** Lojas do grupo DENTRO do escopo de quem pede (o REP nunca vê loja de outra carteira). */
  lojas: Array<{
    id: number;
    nome: string;
    /**
     * Só nas linhas da FILA (F2c, aditivo): a loja comprava alguma das indústrias que faltaram nos meses do costume. As
     * lojas da linha vêm com estas PRIMEIRO (da que mais comprou para a que menos), depois as demais por código.
     */
    comprava?: boolean;
  }>;
}

export interface IndustriaQueFaltou {
  id: number;
  nome: string;
  /** Mediana mensal dos meses com compra — o "em jogo" do par. */
  emJogo: number;
  /** Soma dos 6 meses ÷ 6 (referência; a fila usa a mediana). */
  mediaMensal: number;
  mesesComCompra: number;
  /** Lojas do grupo que compraram esta indústria nos 6 meses. */
  lojasCompradoras: number;
  ultimaCompra: string | null;
  /**
   * Todas as lojas da linha na ordem do menu de pedido desta indústria (F2c, aditivo): PRIMEIRO as que compravam esta
   * indústria (da que mais comprou nos meses do costume para a que menos), depois as demais por código.
   */
  lojas: Array<{ id: number; nome: string; comprava: boolean }>;
}

/** F3: uma cotação viva ou um pedido do portal na linha. */
export interface DocumentoDaFila {
  pedido: string;
  loja: { id: number; nome: string };
  industria: { id: number; nome: string };
  situacao: string;
  /** O rótulo da casa (`ROTULO_SITUACAO`): «Cotação aberta», «Cotação confirmada»… */
  rotuloSituacao: string;
  data: string;
  /** Dias corridos da data do documento até o "dados até". */
  dias: number;
  valor: number;
  /** F9a: linhas de item do documento. */
  itens?: number;
  /**
   * Só no PORTAL: a loja comprou a mesma indústria (P/F) nesta data ou depois — provável duplicata. Aparece (marca e
   * mostra), mas o valor fica FORA do em jogo. Na cotação é sempre null: a comprada depois sai da fila (ou, com a regra
   * F6 «na_fila_marcada», fica marcada em `compraParcial`).
   */
  compraDepois: string | null;
  /**
   * F6 (só cotação, só com `COTACAO_COMPRADA_EM_PARTE = "na_fila_marcada"`): a loja comprou a indústria depois, mas
   * MENOS do que o cotado. A cotação fica, marcada, e o em jogo dela é o saldo. Ausente = não foi comprada em parte.
   */
  compraParcial?: { ultimaCompra: string; comprado: number; saldo: number };
}

/** F6: uma cotação que a loja comprou EM PARTE depois (comprou a indústria, menos do que o cotado). */
export interface CotacaoCompradaEmParte {
  pedido: string;
  loja: { id: number; nome: string };
  industria: { id: number; nome: string };
  data: string;
  /** O cotado. */
  valor: number;
  /** O que a loja comprou da mesma indústria da data da cotação até o "dados até". */
  comprado: number;
  /** cotado − comprado. */
  saldo: number;
  ultimaCompra: string;
}

/** F6: uma indústria abaixo da meta que a rede/o cliente costuma comprar na RETA FINAL do mês (só gestor). */
export interface IndustriaAbaixoDaMeta {
  id: number;
  nome: string;
  /** A média do que veio depois do mesmo ponto, por vez (soma ÷ vezes) — o «em jogo» do par. */
  emJogo: number;
  /** Meses do costume em que o grupo comprou a indústria depois do mesmo ponto. */
  vezes: number;
  /** Meses do costume (6). */
  meses: number;
  /** Última compra do grupo nesta indústria (qualquer dia). */
  ultimaCompra: string | null;
  /** A meta da indústria está fora da curva (mais de `META_FORA_DA_CURVA` × o costume mensal dela). */
  metaForaDaCurva: boolean;
  /** As lojas da linha na ordem do menu de pedido desta indústria (primeiro as que a compravam na reta final). */
  lojas: Array<{ id: number; nome: string; comprava: boolean }>;
}

/** F6: a régua do motivo — a indústria ativa com meta no mês cuja projeção está abaixo dela (só gestor). */
export interface IndustriaComMetaAbaixo {
  id: number;
  nome: string;
  meta: number;
  /** Vendido no mês até o "dados até" (a carteira inteira). */
  vendido: number;
  /** A projeção do BI para a indústria (`projetarMes` sobre o perfil dela); null = sem perfil (vale o vendido). */
  projecao: number | null;
  /** Soma dos 6 meses fechados ÷ 6 — o costume mensal da indústria. */
  costumeMensal: number;
  metaForaDaCurva: boolean;
}
/**
 * F3: a recompra vencendo até o fim do mês (ritmo da Carteira em Risco). F5 (25/11/2026): numa linha de REDE o item é a
 * REDE inteira (um item só — `tipo: "rede"`): ritmo, última compra e ticket da rede, somando as compras de todas as lojas
 * dela, uma compra por dia; `loja` é a que comprou por último e `lojas` lista as lojas da rede no escopo de quem pede.
 */
export interface RecompraDaFila {
  /** F5: «loja» (cliente avulso, o ritmo da Carteira em Risco) ou «rede» (o ritmo da rede). */
  tipo: "loja" | "rede";
  /** A loja (cliente avulso) ou, na rede, a loja que comprou por último. */
  loja: { id: number; nome: string };
  /** F5: só na rede — as lojas dela no escopo, com a última compra de cada uma (null = nunca comprou). */
  lojas?: Array<{ id: number; nome: string; ultimaCompra: string | null }>;
  /** F5: só na rede — dias de compra da rede (uma compra por dia, somando as lojas). */
  compras?: number;
  ritmoDias: number;
  ultimaCompra: string;
  /** A última compra + o ritmo. */
  vence: string;
  /** vence = ainda não venceu (até o fim do mês) · venceu = passou, dentro do ritmo · atrasada = a Carteira em Risco a dá por ATRASADA. */
  situacao: "vence" | "venceu" | "atrasada";
  diasParado: number;
  /** Ticket típico: a mediana do valor por dia de compra nos últimos 12 meses (indústrias ativas do escopo). */
  ticket: number;
  /**
   * F9a: a MÉDIA do valor por dia de compra nos mesmos 12 meses (a coluna «Compra média» do plano de 24/11). O em jogo
   * continua o ticket (a mediana, F3 §6.6); a média vai para a coluna.
   */
  compraMedia?: number;
  /** F9a: as indústrias (ativas) que mais somaram nos 12 meses, da maior para a menor (até 2 — «Indústria principal»). */
  industriasPrincipais?: Array<{ id: number; nome: string }>;
}
/** F3: a rede/o cliente fiel (≥ 4 dos 6 meses) que ainda não comprou nada no mês. */
export interface FielDaFila {
  mesesComCompra: number;
  meses: number;
  /** A mediana dos meses com compra. */
  emJogo: number;
  ultimaCompra: string | null;
  /** F9a: a soma dos 6 meses ÷ 6 (a coluna «Média mensal» do plano de 24/11; o em jogo continua a mediana). */
  mediaMensal?: number;
  /** F9a: as indústrias (ativas) compradas nos 6 meses, da que mais somou para a que menos («Indústrias habituais»). */
  industriasHabituais?: Array<{ id: number; nome: string }>;
}
/** F3: um motivo da linha, com o valor dele e a frase pronta. */
export interface DetalheDoMotivo {
  motivo: MotivoDaFila;
  rotulo: string;
  valor: number;
  texto: string;
}
/** F3: um motivo no resumo da fila — os chips do filtro e o rodapé de quando ele está filtrado. */
export interface MotivoNaFila {
  id: MotivoDaFila;
  rotulo: string;
  rotuloCurto: string;
  descricao: string;
  /** Linhas que têm o motivo. */
  linhas: number;
  /** Itens do motivo: pares (de sempre), cotações, pedidos do portal, clientes ou redes (recompra; F5) ou linhas (fiel). */
  itens: number;
  /** A soma do valor DO MOTIVO nas linhas (sem olhar os outros motivos delas). */
  valor: number;
  /** A soma do «em jogo» das linhas que têm o motivo (o maior dos motivos de cada uma) — o rodapé filtrado. */
  emJogoDasLinhas: number;
  /**
   * F6: «quanto vale» do motivo, quando ele tem aferição própria (hoje: a «indústria abaixo da meta»): a mesma regra
   * reaplicada no mesmo ponto dos meses anteriores, com a base escrita. Ausente = o motivo não tem aferição.
   */
  afericao?: AfericaoDoMotivo;
}

/** F6: a aferição de um motivo — base e quantos compraram; a proporção só com base suficiente. */
export interface AfericaoDoMotivo {
  meses: MesDaAfericao[];
  base: number;
  compraram: number;
  /** compraram ÷ base; null com base menor que `BASE_MINIMA_DA_AFERICAO`. */
  proporcao: number | null;
  /** A frase pronta (a tela e a IRIS só a mostram). */
  frase: string;
}

export interface LinhaDaFila extends GrupoRef {
  /** Os motivos da linha, na ordem de `MOTIVOS_DA_FILA` (F3: antes só «de_sempre_que_faltou»). */
  motivos: MotivoDaFila[];
  /** F3: o MAIOR dos motivos da linha — nunca a soma (antes da F3: a soma das indústrias que faltaram). */
  emJogo: number;
  /** F3: o motivo que deu o «em jogo». */
  motivoDoEmJogo: MotivoDaFila;
  /** F3: a frase do em jogo («pelo motivo X — o maior, não a soma (…)»). */
  textoDoEmJogo: string;
  /** F3: um detalhe por motivo, na ordem de `motivos`. */
  detalhes: DetalheDoMotivo[];
  /** As indústrias «de sempre que faltou» (vazia quando a linha só tem outros motivos). */
  industrias: IndustriaQueFaltou[];
  /** F3: cotações vivas da linha (da maior para a menor). */
  cotacoes: DocumentoDaFila[];
  /** F3: pedidos do portal da linha (do mais antigo para o mais novo). */
  portal: DocumentoDaFila[];
  /** F3: a recompra vencendo (do maior ticket para o menor). F5: na linha de rede, UM item — a rede. */
  recompra: RecompraDaFila[];
  /** F3: o grupo é fiel e não comprou no mês (null = não). */
  fiel: FielDaFila | null;
  /**
   * F6 (SÓ GESTOR — a chave não existe para o REP): as indústrias abaixo da meta que o grupo costuma comprar na reta
   * final do mês e ainda não comprou (da maior para a menor).
   */
  abaixoDaMeta?: IndustriaAbaixoDaMeta[];
  /**
   * Rótulo pronto das lojas (F2c, aditivo): rede → «25 lojas · 10 compravam a 6» (lojas da linha × lojas que compravam
   * cada indústria que faltou, pelo código); cliente avulso → «cliente».
   */
  textoDasLojas: string;
  /** Só para o gestor: quem é o dono da carteira de cada loja da linha. */
  vendedores?: Array<{ id: number | null; nome: string | null }>;
  /**
   * F6 (só gestor): o vendedor a quem a linha pertence no recorte por vendedor — o dono da carteira da MAIORIA das lojas
   * da linha (empate: um vendedor de verdade antes do «sem dono», depois o menor código). Cada linha conta para UM
   * vendedor, então os totais por vendedor somam o total da fila.
   */
  vendedorDaLinha?: { chave: string; id: number | null; nome: string };
}

/** F6: uma linha do retrato por vendedor (só gestor). */
export interface LinhaPorVendedor {
  /** `vendedor:<código>` ou `sem-dono`. */
  chave: string;
  id: number | null;
  nome: string;
  semDono: boolean;
  /** Vendido no mês até o "dados até" pela carteira de HOJE (`cli_vendedor`). */
  vendido: number;
  /** A soma do em jogo das linhas da fila que pertencem a ele (`vendedorDaLinha`). */
  emJogo: number;
  linhas: number;
  /** Por motivo, as linhas dele e o em jogo delas (os chips e o rodapé quando o filtro é ele). */
  motivos: Array<{ id: MotivoDaFila; linhas: number; emJogoDasLinhas: number }>;
}
/** F6: o retrato por vendedor (só gestor). A soma das linhas é o total do retrato (vendido) e o da fila (em jogo). */
export interface RetratoPorVendedor {
  linhas: LinhaPorVendedor[];
  totais: { vendido: number; emJogo: number; linhas: number };
  /** Quantas linhas da fila têm lojas de mais de um vendedor (cada uma conta para quem tem mais lojas dela). */
  linhasDivididas: number;
  texto: string;
}

export interface Fila {
  /** false antes do dia 15 (no dia 5 todo mundo "faltou"): a fila não é montada. */
  montada: boolean;
  motivoOculta: string | null;
  regra: {
    meses: number;
    mesesMinimos: number;
    /** Primeiro e último mês fechado do costume (AAAA-MM). */
    de: string;
    ate: string;
  };
  linhas: LinhaDaFila[];
  /** F3: os motivos na ordem da tela, com linhas, itens e valores (os chips do filtro). */
  motivos: MotivoNaFila[];
  /** F3: a frase do total da fila (o maior dos motivos por linha, nunca a soma). */
  texto: string;
  /** F3: cotações que saíram da fila porque a loja comprou a mesma indústria na data delas ou depois. */
  cotacoesJaCompradas: { quantidade: number; valor: number };
  /**
   * F6: as cotações que a loja comprou EM PARTE depois (comprou a indústria, menos do que o cotado) e o que a regra em
   * vigor (`COTACAO_COMPRADA_EM_PARTE`) fez com elas: "fora" = saíram (estão também em `cotacoesJaCompradas`);
   * "na_fila_marcada" = ficaram na linha, marcadas, valendo o saldo.
   */
  cotacoesCompradasEmParte: {
    regra: RegraDaCotacaoCompradaEmParte;
    quantidade: number;
    valorCotado: number;
    comprado: number;
    saldo: number;
    /** Do maior saldo para o menor. */
    cotacoes: CotacaoCompradaEmParte[];
  };
  /** F6 (só gestor): as indústrias ativas com meta no mês cuja projeção está abaixo dela — a régua do motivo. */
  industriasAbaixoDaMeta?: IndustriaComMetaAbaixo[];
  /** `emJogo` = soma do em jogo das linhas (F3: o maior motivo de cada uma); `pares` = indústrias «de sempre» que faltaram. */
  totais: { linhas: number; pares: number; emJogo: number };
}

export interface MesDaAfericao {
  ano: number;
  mes: number;
  ponto: string | null;
  avaliados: number;
  compraram: number;
}
export interface Valor {
  /** O em jogo do motivo «de sempre que faltou» — o que a aferição calibra (F3: não é mais o total da fila). */
  emJogo: number;
  afericao: {
    meses: MesDaAfericao[];
    base: number;
    compraram: number;
    /** compraram ÷ base; null com base menor que `BASE_MINIMA_DA_AFERICAO` (não se diz taxa sobre base curta). */
    proporcao: number | null;
  } | null;
  frase: string;
}

export interface ParDaVariacao {
  grupo: GrupoRef;
  industria: { id: number; nome: string };
  clienteAtivo: boolean;
  industriaAtiva: boolean;
  /** Vendido no mês até o último dia fechado e no mês anterior até o ponto comparável. */
  atual: number;
  anterior: number;
  variacao: number;
}
export interface Manchete {
  tipo: "concentrada" | "espalhada" | "sem_queda" | "sem_base";
  base: {
    atual: number;
    anterior: number;
    variacao: number;
    variacaoPct: number | null;
    pontoAnterior: string | null;
    /** Último dia fechado do mês aberto: até onde o `atual` foi somado (campo aditivo de 25/11/2026). */
    pontoAtual: string | null;
  };
  principal:
    | (ParDaVariacao & {
        /** variação do par ÷ variação líquida do mês (pode passar de 1: outros pares compensaram). */
        parcelaDaVariacao: number;
        semEle: { atual: number; anterior: number; variacaoPct: number | null };
      })
    | null;
  seguintes: ParDaVariacao[];
  /**
   * Manchete de FALTA (F2c, aditivo): só quando o mês NÃO cai (`tipo = "sem_queda"`) e o maior par da fila vale ao menos
   * `VALOR_MINIMO_DA_FALTA` do mês anterior no mesmo ponto. Nunca junto da manchete de queda. null = não se aplica.
   */
  falta: FaltaDaManchete | null;
  frase: string;
}

/** O maior par grupo×indústria da fila, dito como manchete quando o mês não está caindo (F2c, 25/11/2026). */
export interface FaltaDaManchete {
  grupo: GrupoRef;
  industria: { id: number; nome: string };
  /** O «em jogo» do par (mediana mensal dos meses com compra) — o mesmo número da fila. */
  emJogo: number;
  mesesComCompra: number;
  /** Meses do costume (6). */
  meses: number;
  lojasCompradoras: number;
  /** Lojas da linha da fila (no escopo de quem pede). */
  lojas: number;
  /** emJogo ÷ vendido no mês anterior até o mesmo ponto (o piso é `VALOR_MINIMO_DA_FALTA`). */
  parcelaDoMesAnterior: number;
  /** A frase do par sozinha (a `frase` da manchete começa por ela). */
  frase: string;
}

export interface FechamentoPronto {
  escopo: "gestor" | "rep" | "sem_carteira";
  /** "simples" antes do dia 15 (sem fila, valor e manchete); "completo" a partir dele. */
  modo: "simples" | "completo";
  retrato: Retrato | null;
  manchete: Manchete | null;
  fila: Fila | null;
  valor: Valor | null;
  /** F6: o retrato por vendedor — SÓ para quem vê a carteira inteira (para o REP a chave não existe). */
  porVendedor?: RetratoPorVendedor;
  /**
   * F9a (28/11/2026, Hamilton: «faça igual» ao plano de 24/11): o PLANO DE FECHAMENTO inteiro, pronto — retrato com os
   * cartões e o parágrafo, as ações do momento, o «quanto vale», os retratos por indústria e por vendedor, as listas com as
   * colunas de trabalho, as prioridades por vendedor e os limites (`fechamento.plano.ts`). null no modo simples.
   */
  plano?: PlanoDoFechamento | null;
  notas: string[];
}

/** F6: opções da montagem — só para medir a outra regra da cotação comprada em parte (a produção usa a constante). */
export interface OpcoesDoFechamento {
  cotacaoCompradaEmParte?: RegraDaCotacaoCompradaEmParte;
}

/* ── Calendário (Ym = ano×12 + mês−1, o do BI): os ajudantes moram em `fechamento.util.ts` (F9a) ──────────────────── */

/** Primeiro mês da janela de leitura (a aferição precisa de `MESES_DA_AFERICAO` meses, cada um com o seu costume). */
export function inicioDaJanela(dadosAte: string): string {
  const aberto = ymDaData(dadosAte);
  const ini = Math.min(
    aberto - 12, // perfil da projeção e o mesmo mês do ano anterior
    aberto - MESES_DA_AFERICAO - MESES_DO_COSTUME,
  );
  return isoDe(ini, 1);
}

/* ── Rede (antes do escopo) ───────────────────────────────────────────────────────────────────────────────────────── */

export interface RedeDoCliente {
  chave: string;
  nome: string;
}

/**
 * 🔴 A chave de rede é calculada sobre TODOS os clientes ATIVOS do tenant — nunca sobre a carteira de quem pede. O corte
 * de "palavra genérica" de `agruparRedesEmRisco` mede a frequência sobre as lojas recebidas: com a carteira de um REP
 * (amostra pequena) palavras que identificam na base inteira viram "onipresentes" e redes se desfazem (F0 §4).
 * O escopo entra DEPOIS, ao escolher que lojas de cada rede o pedinte enxerga.
 */
export function redesDoTenant(
  clientes: readonly ClienteDoFechamento[],
): Map<number, RedeDoCliente> {
  const ativos = clientes.filter((c) => c.ativo);
  const redes = agruparRedesEmRisco(
    ativos.map((c) => ({
      clienteId: c.id,
      nome: c.nome,
      valorEmRisco: 0,
      diasParado: null,
      raizCnpj: c.raizCnpj,
      redeLoja: c.redeLoja,
    })),
  );
  const out = new Map<number, RedeDoCliente>();
  for (const r of redes) {
    const chave = `rede:${Math.min(...r.lojas.map((l) => l.clienteId))}`;
    for (const l of r.lojas) out.set(l.clienteId, { chave, nome: r.nome });
  }
  return out;
}

/* ── Montagem ─────────────────────────────────────────────────────────────────────────────────────────────────────── */

/** O contexto da montagem (exportado só como TIPO para o plano, F9a: o plano lê o mesmo recorte, nunca outro). */
export interface CtxDoFechamento {
  e: EntradaDoFechamento;
  cli: Map<number, ClienteDoFechamento>;
  ind: Map<number, IndustriaDoFechamento>;
  rede: Map<number, RedeDoCliente>;
  /** Vendas dentro do escopo de quem pede. */
  vendas: VendaDoDia[];
  aberto: number;
  diaAte: number;
  /** Dias úteis do mês aberto até o "dados até" (o N da aferição: a fila olha a venda até agora, inclusive hoje). */
  n: number;
  /** Último dia FECHADO do mês aberto (o "dados até" sem o dia em andamento); null = nenhum ainda. */
  pontoAtual: string | null;
  /** Dias úteis do mês aberto até o último dia fechado (o N do "mesmo ponto" da COMPARAÇÃO). */
  nComparacao: number;
  /** F6: o que fazer com a cotação comprada em parte (`COTACAO_COMPRADA_EM_PARTE`, salvo na medição). */
  regraDaCotacao: RegraDaCotacaoCompradaEmParte;
}
type Ctx = CtxDoFechamento;

/** O grupo de um cliente: a rede (se for de uma) ou ele mesmo. Cliente fora do cadastro vira cliente avulso pelo código. */
function grupoDe(
  ctx: Ctx,
  clienteId: number,
): { chave: string; nome: string; tipo: "rede" | "cliente" } {
  const r = ctx.rede.get(clienteId);
  if (r) return { chave: r.chave, nome: r.nome, tipo: "rede" };
  const c = ctx.cli.get(clienteId);
  return {
    chave: `cliente:${clienteId}`,
    nome: c?.nome || `Cliente ${clienteId}`,
    tipo: "cliente",
  };
}

function refDoGrupo(
  ctx: Ctx,
  chave: string,
  lojaIds: Iterable<number>,
): GrupoRef {
  const ids = [...new Set(lojaIds)].sort((a, b) => a - b);
  const g = grupoDe(ctx, ids[0]!);
  return {
    tipo: g.tipo,
    chave,
    nome: g.nome,
    lojas: ids.map((id) => ({
      id,
      nome: ctx.cli.get(id)?.nome || `Cliente ${id}`,
    })),
  };
}

const nomeInd = (ctx: Ctx, id: number) =>
  ctx.ind.get(id)?.nome || `Indústria ${id}`;

/* 1 ── RETRATO ─────────────────────────────────────────────────────────────────────────────────────────────────── */

function comparar(ctx: Ctx, ym: number, vendido: number): Comparacao {
  const ponto = pontoDoMes(ym, ctx.nComparacao);
  const v = ponto ? arred2(somaEntre(ctx.vendas, isoDe(ym, 1), ponto)) : 0;
  return {
    ponto,
    ano: anoDo(ym),
    mes: mesDo(ym),
    vendido: v,
    variacaoPct: variacaoPct(vendido, v),
  };
}

/** A frase do ponto usado na comparação (a tela e a IRIS leem pronta). */
function textoDoPonto(r: Retrato): string {
  const p = r.pontoDaComparacao;
  const fora = p.deixouDeFora
    ? ` O dia ${dataBr(p.deixouDeFora)} ainda está correndo e fica fora da comparação (ele já entra no vendido do mês).`
    : "";
  if (!p.data) return `Ainda não há dia fechado no mês para comparar.${fora}`;
  if (p.diasUteis <= 0)
    return `Comparação até ${dataBr(p.data)}, o último dia fechado: ainda sem dia útil corrido no mês, não há mesmo ponto nos outros meses.${fora}`;
  const outros = [r.mesAnterior, r.anoAnterior]
    .filter((c) => c.ponto)
    .map((c) => `${dataBrAno(c.ponto!)} em ${p2(c.mes)}/${c.ano}`);
  return (
    `Comparação até ${dataBr(p.data)}, o último dia fechado (${p.diasUteis}º dia útil do mês)` +
    (outros.length
      ? `; mesmo ponto em dias úteis: ${outros.join(" e ")}.`
      : ".") +
    fora
  );
}

function montarRetrato(ctx: Ctx): Retrato {
  const { e, aberto, diaAte } = ctx;
  const ano = anoDo(aberto);
  const mes = mesDo(aberto);
  const iniMes = isoDe(aberto, 1);
  const vendido = arred2(somaEntre(ctx.vendas, iniMes, e.dadosAte!));
  /* A base da comparação: o mês até o último dia FECHADO (o dia em andamento distorce — decisão pós-F1). */
  const vendidoNoPonto = ctx.pontoAtual
    ? arred2(somaEntre(ctx.vendas, iniMes, ctx.pontoAtual))
    : 0;
  const restantes = diasUteisDepoisDe(ano, mes, diaAte);

  /* PROJEÇÃO — a do BI, sobre a MESMA base do "vendido" (tudo que o escopo vende): perfil dos 12 meses fechados. */
  const linhas: LinhaDiaria[] = [];
  for (const v of ctx.vendas) {
    const ym = ymDaData(v.data);
    if (ym < aberto - 12 || ym > aberto) continue;
    linhas.push({ ym, dia: diaDaData(v.data), valor: v.valor });
  }
  const fracoes = fracoesDoPerfil(acumuladosPorMes(linhas), aberto, diaAte);
  const p = projetarMes({
    ano,
    mes,
    dia: diaAte,
    realizado: vendido,
    fracoes,
    meta: null,
  });
  const projecao: ProjecaoDoRetrato =
    p.tipo === "projetada"
      ? {
          tipo: "projetada",
          motivo: null,
          central: p.central,
          min: p.min,
          max: p.max,
          nPerfil: p.nPerfil,
          base: "Método do BI: o vendido até o dia ÷ a fração do mês que costumava estar vendida nesse dia nos 12 meses fechados anteriores (a faixa vai do menor ao maior desses meses). Projeção do total vendido, não promessa.",
          fracaoMediana: p.fracao.mediana,
        }
      : {
          tipo: "aritmetica",
          motivo: p.motivo,
          central: null,
          min: null,
          max: null,
          nPerfil: p.nPerfil,
          base:
            p.motivo === "antes_do_dia_15"
              ? "Antes do dia 15 não se projeta: as vendas se concentram no fim do mês e a média diária engana."
              : "Menos de 6 meses de perfil: sem base para projetar.",
          fracaoMediana: null,
        };

  const r: Retrato = {
    ano,
    mes,
    dadosAte: e.dadosAte!,
    /* F11: num mês FECHADO o último dia já passou (o «hoje» do cálculo é o último dia do mês, não o relógio) */
    diaEmAndamento: !e.mesFechado && e.dadosAte === e.hojeDoRelogio,
    vendido,
    regua: REGUA_DE_DIAS_UTEIS,
    diasUteis: {
      ate: ctx.n,
      noMes: contarDiasUteis(ano, mes, 1, ultimoDiaDoMes(ano, mes)),
      restantes,
    },
    mesAnterior: comparar(ctx, aberto - 1, vendidoNoPonto),
    anoAnterior: comparar(ctx, aberto - 12, vendidoNoPonto),
    pontoDaComparacao: {
      data: ctx.pontoAtual,
      diasUteis: ctx.nComparacao,
      vendido: vendidoNoPonto,
      deixouDeFora: ctx.pontoAtual === e.dadosAte ? null : e.dadosAte!,
      texto: "",
    },
    projecao,
  };
  r.pontoDaComparacao.texto = textoDoPonto(r);

  /* META — só quem vê a carteira inteira (D-PF-03). A conta é a do BI: ativas com meta; realizado delas no mês. */
  if (veMetaDaEntrada(e)) {
    const metas = (e.metas ?? []).filter((m) => m.meta > 0);
    if (metas.length === 0) r.meta = null;
    else {
      const realizadoDoMes = new Map<number, number>();
      for (const v of ctx.vendas)
        if (v.data >= iniMes && v.data <= e.dadosAte!)
          realizadoDoMes.set(
            v.industriaId,
            (realizadoDoMes.get(v.industriaId) ?? 0) + v.valor,
          );
      const nome = (id: number) => nomeInd(ctx, id);
      const ativa = (id: number) => ctx.ind.get(id)?.ativa === true;
      const res = calcularMetas(
        {
          temMetas: true,
          metas: metas.map((m) => ({
            industriaId: m.industriaId,
            industria: nome(m.industriaId),
            ativa: ativa(m.industriaId),
            mes,
            meta: m.meta,
          })),
          realizado: [...realizadoDoMes].map(([id, valor]) => ({
            industriaId: id,
            industria: nome(id),
            ativa: ativa(id),
            mes,
            valor,
          })),
        },
        ano,
        mesesFechadosDoAno(ano, e.dadosAte),
      );
      const pm = res.porMes[mes - 1]!;
      if (pm.meta <= 0) r.meta = null;
      else {
        const falta = arred2(Math.max(0, pm.meta - pm.realizado));
        r.meta = {
          meta: pm.meta,
          realizado: pm.realizado,
          pct: (pm.realizado / pm.meta) * 100,
          falta,
          porDiaUtil:
            falta > 0 && restantes > 0 ? arred2(falta / restantes) : null,
          industrias: new Set(
            metas.filter((m) => ativa(m.industriaId)).map((m) => m.industriaId),
          ).size,
        };
      }
    }
  }
  return r;
}

/* 2 ── FILA "de sempre que faltou" ─────────────────────────────────────────────────────────────────────────────── */

interface Par {
  chave: string;
  industriaId: number;
  porMes: Map<number, number>;
  lojas: Set<number>;
  /** Quanto cada loja comprou do par nos meses do costume (a ordem do menu: quem mais comprava vem primeiro). */
  valorPorLoja: Map<number, number>;
  ultima: string | null;
}

/**
 * Pares grupo×indústria do COSTUME de um mês-alvo: meses `alvo-6 .. alvo-1`, só cliente ATIVO e indústria ATIVA (lista de
 * agir agora), já no escopo. Devolve também quem comprou no próprio mês-alvo até `ate` (inclusive).
 */
function paresDoCostume(
  ctx: Ctx,
  alvo: number,
  ate: string | null,
): {
  pares: Map<string, Par>;
  compraramAte: Set<string>;
  compraramNoMes: Set<string>;
} {
  const pares = new Map<string, Par>();
  const compraramAte = new Set<string>();
  const compraramNoMes = new Set<string>();
  const iniAlvo = isoDe(alvo, 1);
  const fimAlvo = isoDe(alvo, ultimoDiaDoMes(anoDo(alvo), mesDo(alvo)));
  for (const v of ctx.vendas) {
    if (!(ctx.cli.get(v.clienteId)?.ativo ?? false)) continue;
    if (!(ctx.ind.get(v.industriaId)?.ativa ?? false)) continue;
    const ym = ymDaData(v.data);
    if (ym < alvo - MESES_DO_COSTUME || ym > alvo) continue;
    const g = grupoDe(ctx, v.clienteId).chave;
    const k = `${g}|${v.industriaId}`;
    if (ym === alvo) {
      if (v.valor > 0 && v.data >= iniAlvo && v.data <= fimAlvo) {
        compraramNoMes.add(k);
        if (ate && v.data <= ate) compraramAte.add(k);
      }
      continue;
    }
    let p = pares.get(k);
    if (!p) {
      p = {
        chave: g,
        industriaId: v.industriaId,
        porMes: new Map(),
        lojas: new Set(),
        valorPorLoja: new Map(),
        ultima: null,
      };
      pares.set(k, p);
    }
    p.porMes.set(ym, (p.porMes.get(ym) ?? 0) + v.valor);
    if (v.valor > 0) {
      p.lojas.add(v.clienteId);
      p.valorPorLoja.set(
        v.clienteId,
        (p.valorPorLoja.get(v.clienteId) ?? 0) + v.valor,
      );
      if (!p.ultima || v.data > p.ultima) p.ultima = v.data;
    }
  }
  return { pares, compraramAte, compraramNoMes };
}

const mesesComCompra = (p: Par) => [...p.porMes.values()].filter((x) => x > 0);

function ehDeSempre(p: Par): boolean {
  return mesesComCompra(p).length >= MESES_MINIMOS_DO_COSTUME;
}

/** O que um grupo (rede ou cliente avulso) fiel juntou nos 6 meses do costume de um mês-alvo. */
interface FielDoMes {
  /** Os valores dos meses com compra (> 0). */
  meses: number[];
  /** A soma dos 6 meses (indústrias ativas). */
  soma: number;
  ultima: string | null;
  /** Quanto o grupo somou por indústria (ativa) nos 6 meses. */
  porIndustria: Map<number, number>;
}

/**
 * O FIEL de um mês-alvo (F3, pela rede antes da loja): o grupo comprou (indústrias ativas, só cliente ativo, no escopo) em
 * ≥ 4 dos 6 meses `alvo-6 .. alvo-1`. Devolve também quem comprou ALGUMA coisa (qualquer indústria) no próprio mês-alvo até
 * `ate` (inclusive) e depois dele até o fim do mês. F9a: a mesma função monta o motivo do mês aberto e a aferição dele
 * nos meses anteriores (a regra reaplicada no mesmo ponto).
 */
function fieisDoMes(
  ctx: Ctx,
  alvo: number,
  ate: string,
): {
  grupos: Map<string, FielDoMes>;
  compraramAte: Set<string>;
  compraramDepois: Set<string>;
} {
  const iniAlvo = isoDe(alvo, 1);
  const fimAlvo = isoDe(alvo, ultimoDiaDoMes(anoDo(alvo), mesDo(alvo)));
  const porMes = new Map<string, Map<number, number>>();
  const ultima = new Map<string, string>();
  const porIndustria = new Map<string, Map<number, number>>();
  const compraramAte = new Set<string>();
  const compraramDepois = new Set<string>();
  for (const v of ctx.vendas) {
    if (!(ctx.cli.get(v.clienteId)?.ativo ?? false)) continue;
    const g = grupoDe(ctx, v.clienteId).chave;
    if (v.data >= iniAlvo) {
      if (v.valor > 0 && v.data <= fimAlvo)
        (v.data <= ate ? compraramAte : compraramDepois).add(g);
      continue;
    }
    const ym = ymDaData(v.data);
    if (
      ym < alvo - MESES_DO_COSTUME ||
      !(ctx.ind.get(v.industriaId)?.ativa ?? false)
    )
      continue;
    let m = porMes.get(g);
    if (!m) porMes.set(g, (m = new Map()));
    m.set(ym, (m.get(ym) ?? 0) + v.valor);
    let mi = porIndustria.get(g);
    if (!mi) porIndustria.set(g, (mi = new Map()));
    mi.set(v.industriaId, (mi.get(v.industriaId) ?? 0) + v.valor);
    if (v.valor > 0 && (ultima.get(g) ?? "") < v.data) ultima.set(g, v.data);
  }
  const grupos = new Map<string, FielDoMes>();
  for (const [g, m] of porMes) {
    const meses = [...m.values()].filter((x) => x > 0);
    if (meses.length < MESES_MINIMOS_DO_COSTUME) continue;
    grupos.set(g, {
      meses,
      soma: [...m.values()].reduce((s, x) => s + x, 0),
      ultima: ultima.get(g) ?? null,
      porIndustria: porIndustria.get(g) ?? new Map(),
    });
  }
  return { grupos, compraramAte, compraramDepois };
}

/* ── F6: a RETA FINAL do mês (Lista 4 do plano de 24/11, «indústria abaixo da meta») ─────────────────────────────── */

interface ParDaRetaFinal {
  chave: string;
  industriaId: number;
  /** O que o grupo comprou da indústria DEPOIS do mesmo ponto, em cada mês do costume (só os meses com compra). */
  depoisDoPonto: Map<number, number>;
  /** Quanto cada loja comprou da indústria nessas retas finais (a ordem do menu de pedido). */
  valorPorLoja: Map<number, number>;
  /** A última compra do grupo na indústria (qualquer dia, até `ate`). */
  ultima: string | null;
}

/**
 * Pares grupo×indústria pela RETA FINAL de um mês-alvo: nos meses `alvo-6 .. alvo-1`, o que o grupo comprou da indústria
 * DEPOIS do mesmo ponto de cada mês — o `n`-ésimo dia útil dele, a régua da casa (a mesma do «mesmo ponto» do retrato e da
 * aferição do «de sempre»; o plano de 24/11 usou o dia 24 do calendário). Só cliente e indústria ATIVOS, já no escopo. No
 * próprio mês-alvo devolve quem comprou até `ate` (inclusive) e quem comprou DEPOIS dele até o fim do mês.
 */
function paresDaRetaFinal(
  ctx: Ctx,
  alvo: number,
  n: number,
  ate: string,
): {
  pares: Map<string, ParDaRetaFinal>;
  compraramAte: Set<string>;
  compraramDepois: Set<string>;
} {
  const pares = new Map<string, ParDaRetaFinal>();
  const compraramAte = new Set<string>();
  const compraramDepois = new Set<string>();
  const pontos = new Map<number, string | null>();
  const pontoDe = (ym: number) => {
    if (!pontos.has(ym)) pontos.set(ym, pontoDoMes(ym, n));
    return pontos.get(ym)!;
  };
  const fimAlvo = isoDe(alvo, ultimoDiaDoMes(anoDo(alvo), mesDo(alvo)));
  for (const v of ctx.vendas) {
    if (v.valor <= 0) continue;
    if (!(ctx.cli.get(v.clienteId)?.ativo ?? false)) continue;
    if (!(ctx.ind.get(v.industriaId)?.ativa ?? false)) continue;
    const ym = ymDaData(v.data);
    if (ym < alvo - MESES_DO_COSTUME || ym > alvo) continue;
    const k = `${grupoDe(ctx, v.clienteId).chave}|${v.industriaId}`;
    if (ym === alvo) {
      if (v.data <= ate) compraramAte.add(k);
      else if (v.data <= fimAlvo) compraramDepois.add(k);
      continue;
    }
    let p = pares.get(k);
    if (!p) {
      p = {
        chave: k.slice(0, k.lastIndexOf("|")),
        industriaId: v.industriaId,
        depoisDoPonto: new Map(),
        valorPorLoja: new Map(),
        ultima: null,
      };
      pares.set(k, p);
    }
    if (!p.ultima || v.data > p.ultima) p.ultima = v.data;
    const ponto = pontoDe(ym);
    if (ponto && v.data > ponto) {
      p.depoisDoPonto.set(ym, (p.depoisDoPonto.get(ym) ?? 0) + v.valor);
      p.valorPorLoja.set(
        v.clienteId,
        (p.valorPorLoja.get(v.clienteId) ?? 0) + v.valor,
      );
    }
  }
  return { pares, compraramAte, compraramDepois };
}

/**
 * O par compra na reta final: comprou depois do mesmo ponto em ≥ `MESES_MINIMOS_DA_RETA_FINAL` dos 6 meses e não está
 * frio — a última compra dele na indústria tem no máximo `LIMIAR_FRIO_DIAS` (180) até `ate` (o corte do plano de 24/11).
 */
function compraNaRetaFinal(p: ParDaRetaFinal, ate: string): boolean {
  if (p.depoisDoPonto.size < MESES_MINIMOS_DA_RETA_FINAL || !p.ultima)
    return false;
  return diasEntre(p.ultima, ate) <= LIMIAR_FRIO_DIAS;
}

/**
 * F6 — a régua do motivo: as indústrias ATIVAS (no escopo) com meta no mês cuja PROJEÇÃO está abaixo dela. A projeção é a
 * do BI (`projetarMes` sobre o perfil da indústria nos 12 meses fechados — a mesma conta da aba Metas e do mapa Metas por
 * Indústria); sem perfil (menos de 6 meses), vale o vendido, como no plano de 24/11. SÓ o gestor (o REP não lê meta).
 */
/** F9a: a projeção do BI de UMA indústria no mês aberto, com o vendido e o costume dela (a régua do motivo de meta). */
export interface ProjecaoDaIndustria {
  /** Vendido no mês até o "dados até" (no escopo). */
  vendido: number;
  /** `projetarMes` sobre o perfil da indústria nos 12 meses fechados; null = sem perfil (menos de 6 meses) ou antes do 15. */
  projecao: number | null;
  /** A fração mediana do perfil dela (0–1); null sem projeção. */
  fracaoMediana: number | null;
  /** Soma dos 6 meses fechados ÷ 6. */
  costumeMensal: number;
  nPerfil: number;
}

/**
 * A projeção do BI POR INDÚSTRIA (`projetarMes` sobre o perfil de cada uma nos 12 meses fechados — a conta da aba Metas
 * e do mapa Metas por Indústria), para as indústrias de `ids`. F9a: a régua do motivo de meta (F6) e o retrato por indústria
 * do plano saem DESTA função — uma conta só.
 */
export function projecoesDasIndustrias(
  ctx: Ctx,
  ids: Iterable<number>,
): Map<number, ProjecaoDaIndustria> {
  const { aberto, diaAte } = ctx;
  const quer = new Set(ids);
  const linhas = new Map<number, LinhaDiaria[]>();
  const vendido = new Map<number, number>();
  const costume = new Map<number, number>();
  for (const v of ctx.vendas) {
    if (!quer.has(v.industriaId)) continue;
    const ym = ymDaData(v.data);
    if (ym < aberto - 12 || ym > aberto) continue;
    let ls = linhas.get(v.industriaId);
    if (!ls) linhas.set(v.industriaId, (ls = []));
    ls.push({ ym, dia: diaDaData(v.data), valor: v.valor });
    if (ym === aberto)
      vendido.set(v.industriaId, (vendido.get(v.industriaId) ?? 0) + v.valor);
    else if (ym >= aberto - MESES_DO_COSTUME)
      costume.set(v.industriaId, (costume.get(v.industriaId) ?? 0) + v.valor);
  }
  const out = new Map<number, ProjecaoDaIndustria>();
  for (const id of quer) {
    const realizado = arred2(vendido.get(id) ?? 0);
    const p = projetarMes({
      ano: anoDo(aberto),
      mes: mesDo(aberto),
      dia: diaAte,
      realizado,
      fracoes: fracoesDoPerfil(
        acumuladosPorMes(linhas.get(id) ?? []),
        aberto,
        diaAte,
      ),
      meta: null,
    });
    out.set(id, {
      vendido: realizado,
      projecao: p.tipo === "projetada" ? p.central : null,
      fracaoMediana: p.tipo === "projetada" ? p.fracao.mediana : null,
      costumeMensal: arred2((costume.get(id) ?? 0) / MESES_DO_COSTUME),
      nPerfil: p.nPerfil,
    });
  }
  return out;
}

function industriasComMetaAbaixo(ctx: Ctx): IndustriaComMetaAbaixo[] {
  if (!veMetaDaEntrada(ctx.e)) return [];
  const metaDe = new Map<number, number>();
  for (const m of ctx.e.metas ?? [])
    if (m.meta > 0)
      metaDe.set(m.industriaId, (metaDe.get(m.industriaId) ?? 0) + m.meta);
  const projecoes = projecoesDasIndustrias(ctx, metaDe.keys());
  const out: IndustriaComMetaAbaixo[] = [];
  for (const [id, meta] of metaDe) {
    const ind = ctx.ind.get(id);
    if (!ind?.ativa || !ind.noEscopo) continue;
    const { vendido: realizado, projecao, costumeMensal } = projecoes.get(id)!;
    if ((projecao ?? realizado) >= meta) continue;
    out.push({
      id,
      nome: nomeInd(ctx, id),
      meta: arred2(meta),
      vendido: realizado,
      projecao,
      costumeMensal,
      metaForaDaCurva: meta > META_FORA_DA_CURVA * costumeMensal,
    });
  }
  return out.sort((a, b) => a.id - b.id);
}

/**
 * F6 — a aferição da «indústria abaixo da meta»: nos `MESES_DA_AFERICAO` meses anteriores, no mesmo ponto em dias úteis,
 * quantos pares que compravam a indústria na reta final (e ainda não a tinham comprado no mês) a compraram até o fim do
 * mês. A meta NÃO entra aqui (como no teste do plano de 24/11): não há projeção guardada dos meses passados, e o que se
 * mede é o costume de comprar na reta final.
 */
function afericaoDaRetaFinal(ctx: Ctx): Omit<AfericaoDoMotivo, "frase"> {
  const meses: MesDaAfericao[] = [];
  for (let k = 1; k <= MESES_DA_AFERICAO; k++) {
    const alvo = ctx.aberto - k;
    const ponto = pontoDoMes(alvo, ctx.n);
    let avaliados = 0;
    let compraram = 0;
    if (ponto) {
      const { pares, compraramAte, compraramDepois } = paresDaRetaFinal(
        ctx,
        alvo,
        ctx.n,
        ponto,
      );
      for (const [chave, p] of pares) {
        if (compraramAte.has(chave) || !compraNaRetaFinal(p, ponto)) continue;
        avaliados++;
        if (compraramDepois.has(chave)) compraram++;
      }
    }
    meses.push({
      ano: anoDo(alvo),
      mes: mesDo(alvo),
      ponto,
      avaliados,
      compraram,
    });
  }
  meses.reverse();
  const base = meses.reduce((s, m) => s + m.avaliados, 0);
  const compraram = meses.reduce((s, m) => s + m.compraram, 0);
  return {
    meses,
    base,
    compraram,
    proporcao: base >= BASE_MINIMA_DA_AFERICAO ? compraram / base : null,
  };
}

/**
 * F9a — a aferição do «fiel sem compra no mês» (a Lista 2 do plano de 24/11 media a mesma coisa à mão): nos
 * `MESES_DA_AFERICAO` meses anteriores, no mesmo ponto em dias úteis, quantos grupos fiéis que ainda não tinham comprado nada
 * no mês compraram até o fim dele. A regra é a do motivo (`fieisDoMes`), reaplicada.
 */
function afericaoDosFieis(ctx: Ctx): Omit<AfericaoDoMotivo, "frase"> {
  const meses: MesDaAfericao[] = [];
  for (let k = 1; k <= MESES_DA_AFERICAO; k++) {
    const alvo = ctx.aberto - k;
    const ponto = pontoDoMes(alvo, ctx.n);
    let avaliados = 0;
    let compraram = 0;
    if (ponto) {
      const f = fieisDoMes(ctx, alvo, ponto);
      for (const g of f.grupos.keys()) {
        if (f.compraramAte.has(g)) continue;
        avaliados++;
        if (f.compraramDepois.has(g)) compraram++;
      }
    }
    meses.push({
      ano: anoDo(alvo),
      mes: mesDo(alvo),
      ponto,
      avaliados,
      compraram,
    });
  }
  return fecharAfericao(meses);
}

/**
 * F9a — a aferição da «recompra vencendo» (a Lista 3 do plano de 24/11): nos `MESES_DA_AFERICAO` meses anteriores, no
 * mesmo ponto em dias úteis, quantos clientes avulsos e redes (rede = UM, F5) cuja recompra vencia até o fim daquele mês
 * compraram depois do ponto, até o fim do mês. O ritmo é o da Carteira em Risco (`ritmoDosDiasDeCompra` sobre os dias da
 * `ped` até o ponto, com o «hoje» = o ponto) e a regra de entrada é a do motivo (`venceNoMesDe`). Diferença consciente: o
 * mês aberto exige compra de indústria ATIVA nos 12 meses (o ticket); a aferição não — o «parado ≤ 180 dias» já garante
 * compra recente, e a janela de leitura não cobre 12 meses antes do mês mais antigo. Sem os dias lidos, não há aferição.
 */
function afericaoDaRecompra(ctx: Ctx): Omit<AfericaoDoMotivo, "frase"> | null {
  if (!ctx.e.diasDeCompra) return null;
  /* as unidades: cada cliente avulso visível e cada rede (as lojas dela visíveis), com os dias em ordem */
  const unidades = new Map<string, string[]>();
  const valorDoDia = new Map<string, Map<string, number>>();
  for (const d of ctx.e.diasDeCompra.dias) {
    if (!visivel(ctx, d.clienteId)) continue;
    const u = ctx.rede.get(d.clienteId)?.chave ?? `cliente:${d.clienteId}`;
    let m = valorDoDia.get(u);
    if (!m) valorDoDia.set(u, (m = new Map()));
    m.set(d.data, (m.get(d.data) ?? 0) + d.valor);
  }
  for (const [u, m] of valorDoDia) unidades.set(u, [...m.keys()].sort());
  const meses: MesDaAfericao[] = [];
  for (let k = 1; k <= MESES_DA_AFERICAO; k++) {
    const alvo = ctx.aberto - k;
    const ponto = pontoDoMes(alvo, ctx.n);
    const fim = isoDe(alvo, ultimoDiaDoMes(anoDo(alvo), mesDo(alvo)));
    let avaliados = 0;
    let compraram = 0;
    if (ponto)
      for (const [u, datas] of unidades) {
        const ate = datas.filter((d) => d <= ponto);
        if (ate.length === 0) continue;
        const m = valorDoDia.get(u)!;
        const r = ritmoDosDiasDeCompra(
          ate.map((d) => ({ data: d, valor: m.get(d) ?? 0 })),
          ponto,
        );
        if (!venceNoMesDe(r, fim)) continue;
        avaliados++;
        if (datas.some((d) => d > ponto && d <= fim)) compraram++;
      }
    meses.push({
      ano: anoDo(alvo),
      mes: mesDo(alvo),
      ponto,
      avaliados,
      compraram,
    });
  }
  return fecharAfericao(meses);
}

/** Os meses de uma aferição (do mais antigo ao mais novo) → base, compraram e a proporção (só com base suficiente). */
function fecharAfericao(
  meses: MesDaAfericao[],
): Omit<AfericaoDoMotivo, "frase"> {
  const ordem = [...meses].sort(
    (a, b) => a.ano * 12 + a.mes - (b.ano * 12 + b.mes),
  );
  const base = ordem.reduce((s, m) => s + m.avaliados, 0);
  const compraram = ordem.reduce((s, m) => s + m.compraram, 0);
  return {
    meses: ordem,
    base,
    compraram,
    proporcao: base >= BASE_MINIMA_DA_AFERICAO ? compraram / base : null,
  };
}

/** Uma loja visível na fila: cliente ATIVO no escopo de quem pede (e, se houver, indústria ATIVA no escopo). */
function visivel(ctx: Ctx, clienteId: number, industriaId?: number): boolean {
  const c = ctx.cli.get(clienteId);
  if (!c?.ativo || !c.noEscopo) return false;
  if (industriaId === undefined) return true;
  const i = ctx.ind.get(industriaId);
  return !!i?.ativa && i.noEscopo;
}

/** Os estados da Carteira em Risco que AFIRMAM um ritmo e não dão o cliente por perdido. */
const ESTADOS_COM_RITMO = new Set([
  "SAUDAVEL",
  "ATRASADO",
  "ENCOLHENDO",
  "SANGRANDO",
]);

/**
 * A regra da «recompra vencendo» (F3): estado com ritmo e não perdido, não frio (≤ 180 dias parado) e a próxima compra (a
 * última + o ritmo) até `fimDoMes` → a data dela; null = não entra. F9a: a mesma função mede o mês aberto e os meses da
 * aferição (cada um com o seu fim de mês).
 */
function venceNoMesDe(
  r: {
    estado: string;
    ritmoDias: number | null;
    diasParado: number | null;
    ultimaCompra: string | null;
  },
  fimDoMes: string,
): string | null {
  if (!ESTADOS_COM_RITMO.has(r.estado)) return null;
  if (!r.ritmoDias || r.ritmoDias <= 0 || !r.ultimaCompra) return null;
  if (r.diasParado === null || r.diasParado > LIMIAR_FRIO_DIAS) return null;
  const vence = somaDias(r.ultimaCompra, r.ritmoDias);
  return vence > fimDoMes ? null : vence;
}

/** O que cada grupo (rede ou cliente avulso) junta de cada motivo antes de virar linha. */
interface AcumuladoDoGrupo {
  deSempre: Array<{ linha: Omit<IndustriaQueFaltou, "lojas">; par: Par }>;
  cotacoes: DocumentoDaFila[];
  portal: DocumentoDaFila[];
  recompra: RecompraDaFila[];
  fiel: FielDaFila | null;
  /** F6 (só gestor): indústrias abaixo da meta que o grupo compra na reta final. */
  abaixoDaMeta: Array<{
    linha: Omit<IndustriaAbaixoDaMeta, "lojas">;
    par: ParDaRetaFinal;
  }>;
  /** Lojas que aparecem em algum motivo (reserva, se o grupo não tiver loja ativa no escopo). */
  lojas: Set<number>;
}

/** «pedido 123 · indústria 3 · NOME (cotação aberta, 12/11/2026, R$ X)» — a loja entra só na linha de rede. */
function textoDoDocumento(
  d: DocumentoDaFila,
  rede: boolean,
  portal: boolean,
): string {
  const loja = rede ? ` — loja ${d.loja.id} · ${d.loja.nome}` : "";
  const ind = `indústria ${d.industria.id} · ${d.industria.nome}`;
  if (portal)
    return (
      `pedido ${d.pedido} · ${ind}, de ${dataBrAno(d.data)} (${d.dias} ${d.dias === 1 ? "dia" : "dias"} aguardando você), ${brl(d.valor)}${loja}` +
      (d.compraDepois
        ? ` — a loja já comprou a indústria ${d.industria.id} em ${dataBrAno(d.compraDepois)}: pode ser o mesmo pedido, fica fora do em jogo`
        : "")
    );
  return (
    `${d.pedido} · ${ind} (${d.rotuloSituacao.toLowerCase()}, ${dataBrAno(d.data)}, ${brl(d.valor)})${loja}` +
    (d.compraParcial
      ? ` — comprou ${brl(d.compraParcial.comprado)} da indústria ${d.industria.id} depois (parcial, a última em ${dataBrAno(d.compraParcial.ultimaCompra)}): vale o saldo de ${brl(d.compraParcial.saldo)}`
      : "")
  );
}

function montarFila(ctx: Ctx): Fila {
  const { aberto } = ctx;
  const dadosAte = ctx.e.dadosAte!;
  const regra = {
    meses: MESES_DO_COSTUME,
    mesesMinimos: MESES_MINIMOS_DO_COSTUME,
    de: `${anoDo(aberto - MESES_DO_COSTUME)}-${p2(mesDo(aberto - MESES_DO_COSTUME))}`,
    ate: `${anoDo(aberto - 1)}-${p2(mesDo(aberto - 1))}`,
  };
  const acumulado = new Map<string, AcumuladoDoGrupo>();
  const doGrupo = (chave: string): AcumuladoDoGrupo => {
    let a = acumulado.get(chave);
    if (!a)
      acumulado.set(
        chave,
        (a = {
          deSempre: [],
          cotacoes: [],
          portal: [],
          recompra: [],
          fiel: null,
          abaixoDaMeta: [],
          lojas: new Set(),
        }),
      );
    return a;
  };
  const lojaRef = (id: number) => ({
    id,
    nome: ctx.cli.get(id)?.nome || `Cliente ${id}`,
  });

  /* ① DE SEMPRE QUE FALTOU (F1) — rede×indústria de ≥ 4 dos 6 meses sem compra no mês até o "dados até". */
  const { pares, compraramAte } = paresDoCostume(ctx, aberto, dadosAte);
  for (const [k, p] of pares) {
    if (!ehDeSempre(p) || compraramAte.has(k)) continue;
    const meses = mesesComCompra(p);
    const soma = [...p.porMes.values()].reduce((s, x) => s + x, 0);
    const a = doGrupo(p.chave);
    a.deSempre.push({
      linha: {
        id: p.industriaId,
        nome: nomeInd(ctx, p.industriaId),
        emJogo: arred2(mediana(meses)),
        mediaMensal: arred2(soma / MESES_DO_COSTUME),
        mesesComCompra: meses.length,
        lojasCompradoras: p.lojas.size,
        ultimaCompra: p.ultima,
      },
      par: p,
    });
    for (const id of p.lojas) a.lojas.add(id);
  }

  /* A última compra (P/F) de cada loja×indústria até o "dados até": diz se a cotação/o pedido do portal já foi comprado. */
  const ultimaCompraDoPar = new Map<string, string>();
  for (const v of ctx.vendas) {
    if (v.valor <= 0) continue;
    const k = `${v.clienteId}|${v.industriaId}`;
    const u = ultimaCompraDoPar.get(k);
    if (!u || v.data > u) ultimaCompraDoPar.set(k, v.data);
  }

  /* ② COTAÇÃO VIVA e ③ PEDIDO DO PORTAL — só loja e indústria ATIVAS no escopo. A cotação comprada depois (a mesma loja
     comprou a mesma indústria na data dela ou depois) já virou compra: sai da fila e é contada à parte. O pedido do
     portal comprado depois FICA, marcado (provável duplicata: o REP precisa ver e resolver — "marca e mostra, nunca
     descarta"), mas fora do em jogo. */
  const inicioDaCotacao = somaDias(dadosAte, -DIAS_DA_COTACAO_VIVA);
  let cotacoesCompradas = 0;
  let valorDasCompradas = 0;
  /* F6: quanto a loja comprou da indústria DA DATA da cotação em diante (até o "dados até") — a cotação comprada EM PARTE
     (menos do que o cotado) é medida e listada; a regra única (`COTACAO_COMPRADA_EM_PARTE`) diz se ela sai ou fica. */
  const vendasDoPar = new Map<string, VendaDoDia[]>();
  for (const v of ctx.vendas) {
    if (v.valor <= 0) continue;
    const k = `${v.clienteId}|${v.industriaId}`;
    let xs = vendasDoPar.get(k);
    if (!xs) vendasDoPar.set(k, (xs = []));
    xs.push(v);
  }
  const emParte: CotacaoCompradaEmParte[] = [];
  for (const d of ctx.e.documentos ?? []) {
    if (d.data > dadosAte || !visivel(ctx, d.clienteId, d.industriaId))
      continue;
    const portal = d.situacao === SITUACAO_DO_PORTAL;
    const cotacao = (SITUACOES_DE_COTACAO as readonly string[]).includes(
      d.situacao,
    );
    if (!portal && (!cotacao || d.data < inicioDaCotacao)) continue;
    const u = ultimaCompraDoPar.get(`${d.clienteId}|${d.industriaId}`);
    const compraDepois = u && u >= d.data ? u : null;
    let compraParcial: DocumentoDaFila["compraParcial"];
    if (!portal && compraDepois) {
      const comprado = somaArred(
        (vendasDoPar.get(`${d.clienteId}|${d.industriaId}`) ?? [])
          .filter((v) => v.data >= d.data)
          .map((v) => v.valor),
      );
      const valor = arred2(d.valor);
      if (comprado < valor) {
        const parte: CotacaoCompradaEmParte = {
          pedido: d.pedido,
          loja: lojaRef(d.clienteId),
          industria: { id: d.industriaId, nome: nomeInd(ctx, d.industriaId) },
          data: d.data,
          valor,
          comprado,
          saldo: arred2(valor - comprado),
          ultimaCompra: compraDepois,
        };
        emParte.push(parte);
        if (ctx.regraDaCotacao === "na_fila_marcada")
          compraParcial = {
            ultimaCompra: compraDepois,
            comprado,
            saldo: parte.saldo,
          };
      }
      if (!compraParcial) {
        cotacoesCompradas++;
        valorDasCompradas += d.valor;
        continue;
      }
    }
    const doc: DocumentoDaFila = {
      pedido: d.pedido,
      loja: lojaRef(d.clienteId),
      industria: { id: d.industriaId, nome: nomeInd(ctx, d.industriaId) },
      situacao: d.situacao,
      rotuloSituacao: ROTULO_SITUACAO[d.situacao] ?? d.situacao,
      data: d.data,
      dias: diasEntre(d.data, dadosAte),
      valor: arred2(d.valor),
      ...(d.itens !== undefined ? { itens: d.itens } : {}),
      compraDepois: portal ? compraDepois : null,
      ...(compraParcial ? { compraParcial } : {}),
    };
    const a = doGrupo(grupoDe(ctx, d.clienteId).chave);
    (portal ? a.portal : a.cotacoes).push(doc);
    a.lojas.add(d.clienteId);
  }

  /* ④ RECOMPRA VENCENDO — o ritmo da Carteira em Risco (`lerRitmosDoChurn`: uma compra por dia, «hoje» com teto), sem
     conta nova: entra quem tem ritmo afirmado e não está PERDIDO, não está frio (> 180 dias parado, `LIMIAR_FRIO_DIAS`)
     e cuja próxima compra (a última + o ritmo) vence até o fim do mês. Em jogo = o TICKET TÍPICO: a mediana do valor por
     dia de compra nos últimos 12 meses, nas indústrias ativas do escopo (sem compra delas no ano, a loja não entra). */
  const fimDoMes = isoDe(aberto, ultimoDiaDoMes(anoDo(aberto), mesDo(aberto)));
  const inicioDoTicket = somaDias(dadosAte, -DIAS_DO_TICKET);
  const porDiaDaLoja = new Map<number, Map<string, number>>();
  /* F9a: o mesmo recorte (12 meses, indústrias ativas) por loja × indústria — a «Indústria principal» da recompra */
  const porIndustriaDaLoja = new Map<number, Map<number, number>>();
  for (const v of ctx.vendas) {
    if (
      v.data <= inicioDoTicket ||
      !(ctx.ind.get(v.industriaId)?.ativa ?? false)
    )
      continue;
    let m = porDiaDaLoja.get(v.clienteId);
    if (!m) porDiaDaLoja.set(v.clienteId, (m = new Map()));
    m.set(v.data, (m.get(v.data) ?? 0) + v.valor);
    let mi = porIndustriaDaLoja.get(v.clienteId);
    if (!mi) porIndustriaDaLoja.set(v.clienteId, (mi = new Map()));
    mi.set(v.industriaId, (mi.get(v.industriaId) ?? 0) + v.valor);
  }
  /** F9a: as (até 2) indústrias que mais somaram nas lojas `ids` nos 12 meses — «Indústria principal». */
  const principais = (ids: readonly number[]) => {
    const soma = new Map<number, number>();
    for (const id of ids)
      for (const [i, x] of porIndustriaDaLoja.get(id) ?? [])
        soma.set(i, (soma.get(i) ?? 0) + x);
    return [...soma]
      .filter(([, x]) => x > 0)
      .sort((a, b) => b[1] - a[1] || a[0] - b[0])
      .slice(0, 2)
      .map(([id]) => ({ id, nome: nomeInd(ctx, id) }));
  };
  const media = (xs: readonly number[]) =>
    arred2(xs.reduce((s, x) => s + x, 0) / xs.length);
  /** O ritmo entra na fila? (estado com ritmo e não perdido, não frio, próxima compra até o fim do mês) → a data dela. */
  const venceNoMes = (r: Parameters<typeof venceNoMesDe>[0]) =>
    venceNoMesDe(r, fimDoMes);
  const situacaoDa = (vence: string, estado: string) =>
    vence >= dadosAte ? "vence" : estado === "ATRASADO" ? "atrasada" : "venceu";

  /* ④a — CLIENTE AVULSO: o ritmo dele na Carteira em Risco, como na F3. A loja de REDE não entra por aqui (④b). */
  for (const r of ctx.e.ritmos ?? []) {
    if (!visivel(ctx, r.clienteId) || ctx.rede.has(r.clienteId)) continue;
    const vence = venceNoMes(r);
    if (!vence) continue;
    const dias = [...(porDiaDaLoja.get(r.clienteId)?.values() ?? [])].filter(
      (x) => x > 0,
    );
    if (dias.length === 0) continue;
    const a = doGrupo(grupoDe(ctx, r.clienteId).chave);
    a.recompra.push({
      tipo: "loja",
      loja: lojaRef(r.clienteId),
      ritmoDias: r.ritmoDias!,
      ultimaCompra: r.ultimaCompra!,
      vence,
      situacao: situacaoDa(vence, r.estado),
      diasParado: r.diasParado!,
      ticket: arred2(mediana(dias)),
      compraMedia: media(dias),
      industriasPrincipais: principais([r.clienteId]),
    });
    a.lojas.add(r.clienteId);
  }

  /* ④b — REDE = UM CLIENTE (F5, Hamilton 25/11/2026: «sigo suas recomendações»). Com a recompra por loja, a rede do caso
     de 24/11 aparecia com 24 lojas «atrasadas» — cada loja compra a cada 5–7 dias e a rede, que compra por qualquer uma
     delas, não estava atrasada nenhuma vez. Aqui o ritmo, a última compra, o «parado» e o estado são os da REDE: os dias
     de compra de TODAS as lojas dela no escopo de quem pede, somados (duas lojas no mesmo dia = uma compra), pela MESMA
     conta da Carteira em Risco (`ritmoDosDiasDeCompra`; o «hoje» é o da `ped`, como a CTE `ref`). O ticket é a mediana do
     valor por DIA de compra da rede (todas as lojas somadas) nos 12 meses, indústrias ativas. Um item por rede. A rede
     vem de `redesDoTenant` (todos os ativos do tenant; o escopo recorta as lojas depois). Sem os dias lidos, a rede não
     entra (nunca cai de volta para a conta por loja). */
  if (ctx.e.ritmos && ctx.e.diasDeCompra) {
    const hojeDaPed = ctx.e.diasDeCompra.hoje;
    const diasDaLoja = new Map<number, DiaDeCompra[]>();
    for (const d of ctx.e.diasDeCompra.dias) {
      let xs = diasDaLoja.get(d.clienteId);
      if (!xs) diasDaLoja.set(d.clienteId, (xs = []));
      xs.push(d);
    }
    const lojasDaRede = new Map<string, number[]>();
    for (const c of ctx.e.clientes) {
      const rede = ctx.rede.get(c.id);
      if (!rede || !visivel(ctx, c.id)) continue;
      let xs = lojasDaRede.get(rede.chave);
      if (!xs) lojasDaRede.set(rede.chave, (xs = []));
      xs.push(c.id);
    }
    for (const [chave, ids] of lojasDaRede) {
      ids.sort((x, y) => x - y);
      const dias = ids.flatMap((id) => diasDaLoja.get(id) ?? []);
      if (dias.length === 0 || !hojeDaPed) continue;
      const r = ritmoDosDiasDeCompra(dias, hojeDaPed);
      const vence = venceNoMes(r);
      if (!vence) continue;
      const porDiaDaRede = new Map<string, number>();
      for (const id of ids)
        for (const [d, x] of porDiaDaLoja.get(id) ?? [])
          porDiaDaRede.set(d, (porDiaDaRede.get(d) ?? 0) + x);
      const tickets = [...porDiaDaRede.values()].filter((x) => x > 0);
      if (tickets.length === 0) continue;
      const ultimaDe = (id: number) =>
        (diasDaLoja.get(id) ?? []).reduce<string | null>(
          (m, d) => (!m || d.data > m ? d.data : m),
          null,
        );
      const lojas = ids.map((id) => ({
        ...lojaRef(id),
        ultimaCompra: ultimaDe(id),
      }));
      const ultimaLoja =
        lojas.find((l) => l.ultimaCompra === r.ultimaCompra) ?? lojas[0]!;
      const a = doGrupo(chave);
      a.recompra.push({
        tipo: "rede",
        loja: { id: ultimaLoja.id, nome: ultimaLoja.nome },
        lojas,
        compras: r.compras,
        ritmoDias: r.ritmoDias!,
        ultimaCompra: r.ultimaCompra!,
        vence,
        situacao: situacaoDa(vence, r.estado),
        diasParado: r.diasParado!,
        ticket: arred2(mediana(tickets)),
        compraMedia: media(tickets),
        industriasPrincipais: principais(ids),
      });
      for (const id of ids) a.lojas.add(id);
    }
  }

  /* ⑤ FIEL SEM COMPRA NO MÊS — pela REDE antes da loja (como o «de sempre»): o grupo comprou (indústrias ativas) em ≥ 4 dos
     6 meses fechados e NADA neste mês até o "dados até" (qualquer indústria). Em jogo = a mediana dos meses com compra. */
  const fieis = fieisDoMes(ctx, aberto, dadosAte);
  for (const [g, f] of fieis.grupos) {
    if (fieis.compraramAte.has(g)) continue;
    doGrupo(g).fiel = {
      mesesComCompra: f.meses.length,
      meses: MESES_DO_COSTUME,
      emJogo: arred2(mediana(f.meses)),
      ultimaCompra: f.ultima,
      mediaMensal: arred2(f.soma / MESES_DO_COSTUME),
      industriasHabituais: [...f.porIndustria]
        .filter(([, x]) => x > 0)
        .sort((x, y) => y[1] - x[1] || x[0] - y[0])
        .map(([id]) => ({ id, nome: nomeInd(ctx, id) })),
    };
  }

  /* ⑥ INDÚSTRIA ABAIXO DA META (F6, Lista 4 do plano de 24/11) — SÓ GESTOR: indústria ativa com projeção do mês abaixo
     da meta (`industriasComMetaAbaixo`, a projeção do BI); a rede/o cliente (rede antes da loja) que a comprou DEPOIS do
     mesmo ponto em ≥ 2 dos 6 meses fechados, não está frio nela (≤ 180 dias) e não a comprou neste mês até o "dados
     até". Em jogo do par = a média por vez (soma das retas finais ÷ vezes); pares do mesmo grupo SOMAM (indústrias
     diferentes = compras diferentes); a linha continua valendo o MAIOR dos motivos. */
  const comMetaAbaixo = industriasComMetaAbaixo(ctx);
  if (comMetaAbaixo.length > 0) {
    const abaixo = new Map(comMetaAbaixo.map((i) => [i.id, i]));
    const { pares: daReta, compraramAte: jaComprou } = paresDaRetaFinal(
      ctx,
      aberto,
      ctx.n,
      dadosAte,
    );
    for (const [k, p] of daReta) {
      const regua = abaixo.get(p.industriaId);
      if (!regua || jaComprou.has(k) || !compraNaRetaFinal(p, dadosAte))
        continue;
      const soma = [...p.depoisDoPonto.values()].reduce((s, x) => s + x, 0);
      const a = doGrupo(p.chave);
      a.abaixoDaMeta.push({
        linha: {
          id: p.industriaId,
          nome: regua.nome,
          emJogo: arred2(soma / p.depoisDoPonto.size),
          vezes: p.depoisDoPonto.size,
          meses: MESES_DO_COSTUME,
          ultimaCompra: p.ultima,
          metaForaDaCurva: regua.metaForaDaCurva,
        },
        par: p,
      });
      for (const id of p.valorPorLoja.keys()) a.lojas.add(id);
    }
  }

  /* Lojas do grupo NO ESCOPO: todas as lojas ativas do escopo que pertencem ao grupo (não só as que compraram). */
  const lojasNoEscopo = new Map<string, Set<number>>();
  for (const c of ctx.e.clientes) {
    if (!c.ativo || !c.noEscopo) continue;
    const g = grupoDe(ctx, c.id).chave;
    let s = lojasNoEscopo.get(g);
    if (!s) lojasNoEscopo.set(g, (s = new Set()));
    s.add(c.id);
  }

  const linhas: LinhaDaFila[] = [...acumulado].map(([chave, a]) => {
    a.deSempre.sort(
      (x, y) => y.linha.emJogo - x.linha.emJogo || x.linha.id - y.linha.id,
    );
    const lojas = lojasNoEscopo.get(chave) ?? a.lojas;
    const ref = refDoGrupo(ctx, chave, lojas);
    const rede = ref.tipo === "rede";
    const nomeDa = new Map(ref.lojas.map((l) => [l.id, l.nome]));
    /* F2c: as lojas que COMPRAVAM vêm primeiro (da que mais comprou), depois as demais por código — no menu de pedido de
       cada indústria (pelas compras daquela indústria) e na linha (pelas compras de todas as que faltaram). */
    const emOrdem = (valor: ReadonlyMap<number, number>) =>
      ref.lojas
        .map((l) => ({
          id: l.id,
          nome: l.nome,
          comprava: (valor.get(l.id) ?? 0) > 0,
          v: valor.get(l.id) ?? 0,
        }))
        .sort((x, y) => y.v - x.v || x.id - y.id)
        .map(({ id, nome, comprava }) => ({ id, nome, comprava }));
    const inds: IndustriaQueFaltou[] = a.deSempre.map(({ linha, par }) => ({
      ...linha,
      lojas: emOrdem(par.valorPorLoja),
    }));
    a.abaixoDaMeta.sort(
      (x, y) => y.linha.emJogo - x.linha.emJogo || x.linha.id - y.linha.id,
    );
    const metas: IndustriaAbaixoDaMeta[] = a.abaixoDaMeta.map(
      ({ linha, par }) => ({ ...linha, lojas: emOrdem(par.valorPorLoja) }),
    );
    const valorNaLinha = new Map<number, number>();
    for (const { par } of a.deSempre)
      for (const [id, x] of par.valorPorLoja)
        if (nomeDa.has(id))
          valorNaLinha.set(id, (valorNaLinha.get(id) ?? 0) + x);

    a.cotacoes.sort(
      (x, y) => y.valor - x.valor || x.pedido.localeCompare(y.pedido),
    );
    a.portal.sort(
      (x, y) =>
        x.data.localeCompare(y.data) || x.pedido.localeCompare(y.pedido),
    );
    a.recompra.sort((x, y) => y.ticket - x.ticket || x.loja.id - y.loja.id);

    /* O valor de cada motivo da linha. Cotação: a MESMA cotação copiada em duas lojas da rede (mesma indústria, mesma data,
       mesmo valor — achado do plano de 24/11) conta uma vez; na mesma loja e indústria vale a MAIOR (revisão ou
       complemento não soma); lojas diferentes e indústrias diferentes somam (são compras diferentes). Portal: soma, sem os
       prováveis duplicados. Recompra: o ticket do item (F5: na rede, um item só — a rede; avulso, a loja). F6: a cotação
       comprada em parte (só com a regra «na_fila_marcada») vale o SALDO. */
    const queContam = cotacoesQueContam(a.cotacoes);
    const valores: Partial<Record<MotivoDaFila, number>> = {};
    if (a.portal.length)
      valores.portal = somaArred(
        a.portal.filter((d) => !d.compraDepois).map((d) => d.valor),
      );
    if (a.cotacoes.length)
      valores.cotacao = somaArred(queContam.map(valorQueConta));
    if (inds.length)
      valores.de_sempre_que_faltou = somaArred(inds.map((i) => i.emJogo));
    if (a.recompra.length)
      valores.recompra_vencendo = somaArred(a.recompra.map((r) => r.ticket));
    if (a.fiel) valores.fiel_sem_compra = a.fiel.emJogo;
    if (metas.length)
      valores.industria_abaixo_da_meta = somaArred(metas.map((i) => i.emJogo));
    const motivos = MOTIVOS_DA_FILA.filter((m) => valores[m] !== undefined);

    /* 🔴 EM JOGO DA LINHA = O MAIOR DOS MOTIVOS, NUNCA A SOMA (F3; o METODO de 24/11 já consolidava assim: a soma bruta das
       listas contava metade do dinheiro duas vezes). A cotação, a recompra e a indústria que faltou costumam ser a MESMA
       compra; somar faria o cliente valer duas vezes no total da fila. Quando os motivos são compras diferentes, isto
       SUBCONTA — preferimos a promessa menor a dinheiro que não existe. Empate: vale o motivo que vem antes na ordem. */
    let motivoDoEmJogo = motivos[0]!;
    for (const m of motivos)
      if (valores[m]! > valores[motivoDoEmJogo]!) motivoDoEmJogo = m;
    const emJogo = valores[motivoDoEmJogo]!;

    const detalhes: DetalheDoMotivo[] = motivos.map((m) => {
      const valor = valores[m]!;
      let texto = "";
      if (m === "portal")
        texto =
          `${a.portal.length === 1 ? "Pedido do portal" : `${a.portal.length} pedidos do portal`}: ` +
          a.portal.map((d) => textoDoDocumento(d, rede, true)).join("; ") +
          ".";
      else if (m === "cotacao")
        texto =
          `${a.cotacoes.length === 1 ? "Cotação viva" : `${a.cotacoes.length} cotações vivas`}: ` +
          a.cotacoes.map((d) => textoDoDocumento(d, rede, false)).join("; ") +
          "." +
          (queContam.length < a.cotacoes.length
            ? " Na mesma loja e indústria vale a maior, e a cópia idêntica em outra loja conta uma vez (revisão ou cópia não soma)."
            : "");
      else if (m === "de_sempre_que_faltou")
        texto =
          `${inds.length === 1 ? "Indústria de sempre" : `${inds.length} indústrias de sempre`} sem compra no mês: ` +
          inds
            .map((i) => `${i.id} · ${i.nome} (${brl(i.emJogo)})`)
            .join(" · ") +
          ".";
      else if (m === "recompra_vencendo")
        texto =
          a.recompra
            .map((r) => {
              const quando =
                r.situacao === "vence"
                  ? `vence ${dataBr(r.vence)}`
                  : r.situacao === "venceu"
                    ? `venceu em ${dataBr(r.vence)}`
                    : `atrasada, parada há ${r.diasParado} dias`;
              if (r.tipo === "rede") {
                const n = r.lojas?.length ?? 1;
                return `A rede (${n} ${n === 1 ? "loja" : "lojas"}, uma compra por dia somando todas) compra a cada ${r.ritmoDias} dias, a última em ${dataBrAno(r.ultimaCompra)} pela loja ${r.loja.id} · ${r.loja.nome} — ${quando}; ticket típico da rede ${brl(r.ticket)}`;
              }
              return `${rede ? `${r.loja.id} · ${r.loja.nome}: c` : "C"}ompra a cada ${r.ritmoDias} dias, a última em ${dataBrAno(r.ultimaCompra)} — ${quando}; ticket típico ${brl(r.ticket)}`;
            })
            .join("; ") + ".";
      else if (m === "industria_abaixo_da_meta")
        texto =
          `${metas.length === 1 ? "Indústria abaixo da meta" : `${metas.length} indústrias abaixo da meta`} que costuma vir na reta final do mês e ainda não veio: ` +
          metas
            .map(
              (i) =>
                `${i.id} · ${i.nome} (comprou depois do ${ctx.n}º dia útil em ${i.vezes} dos últimos ${i.meses} meses; média de ${brl(i.emJogo)} por vez` +
                (i.metaForaDaCurva
                  ? `; meta fora da curva, mais de ${META_FORA_DA_CURVA} vezes o costume da indústria`
                  : "") +
                ")",
            )
            .join(" · ") +
          ".";
      else if (a.fiel)
        texto =
          `Comprou em ${a.fiel.mesesComCompra} dos últimos ${a.fiel.meses} meses e nada neste mês; costuma vir ${brl(a.fiel.emJogo)} por mês (mediana dos meses com compra)` +
          (a.fiel.ultimaCompra
            ? `; última compra ${dataBrAno(a.fiel.ultimaCompra)}`
            : "") +
          ".";
      return { motivo: m, rotulo: MOTIVO[m].rotulo, valor, texto };
    });
    const outros = detalhes.filter((d) => d.motivo !== motivoDoEmJogo);
    const n = ref.lojas.length;
    const linha: LinhaDaFila = {
      ...ref,
      lojas: emOrdem(valorNaLinha),
      motivos,
      emJogo,
      motivoDoEmJogo,
      textoDoEmJogo:
        `Em jogo: ${brl(emJogo)}, pelo motivo «${MOTIVO[motivoDoEmJogo].rotulo}»` +
        (outros.length
          ? ` — o maior dos motivos, não a soma (${outros.map((d) => `${d.rotulo}: ${brl(d.valor)}`).join(" · ")}).`
          : "."),
      detalhes,
      industrias: inds,
      cotacoes: a.cotacoes,
      portal: a.portal,
      recompra: a.recompra,
      fiel: a.fiel,
      textoDasLojas: rede
        ? `${n} ${n === 1 ? "loja" : "lojas"}` +
          inds
            .map(
              (i) =>
                ` · ${i.lojasCompradoras} ${i.lojasCompradoras === 1 ? "comprava" : "compravam"} a ${i.id}`,
            )
            .join("")
        : "cliente",
    };
    if (ctx.e.gestor) {
      const vs = new Map<string, { id: number | null; nome: string | null }>();
      /* F6: quantas lojas da linha cada dono de carteira tem (promotor e sem vendedor = «sem dono») */
      const lojasDoDono = new Map<
        string,
        { dono: DonoDaCarteira; n: number }
      >();
      for (const id of lojas) {
        const c = ctx.cli.get(id);
        vs.set(String(c?.vendedorId ?? "-"), {
          id: c?.vendedorId ?? null,
          nome: c?.vendedor ?? null,
        });
        const dono = donoDaCarteira(ctx, id);
        const x = lojasDoDono.get(dono.chave);
        if (x) x.n++;
        else lojasDoDono.set(dono.chave, { dono, n: 1 });
      }
      linha.vendedores = [...vs.values()].sort(
        (x, y) => (x.id ?? 1e9) - (y.id ?? 1e9),
      );
      const dono =
        [...lojasDoDono.values()].sort(
          (x, y) =>
            y.n - x.n ||
            Number(x.dono.semDono) - Number(y.dono.semDono) ||
            (x.dono.id ?? 0) - (y.dono.id ?? 0),
        )[0]?.dono ?? SEM_DONO;
      linha.vendedorDaLinha = {
        chave: dono.chave,
        id: dono.id,
        nome: dono.nome,
      };
      if (veMetaDaEntrada(ctx.e)) linha.abaixoDaMeta = metas;
    }
    return linha;
  });
  linhas.sort((x, y) => y.emJogo - x.emJogo || x.chave.localeCompare(y.chave));

  const emJogo = somaArred(linhas.map((l) => l.emJogo));
  const motivosDaFila = resumoDosMotivos(linhas, veMetaDaEntrada(ctx.e));
  /* F6: a aferição própria da «indústria abaixo da meta» (só existe no gestor, como o motivo) */
  const doMotivoMeta = motivosDaFila.find(
    (m) => m.id === "industria_abaixo_da_meta",
  );
  if (doMotivoMeta) {
    const af = afericaoDaRetaFinal(ctx);
    const de = af.meses[0]!;
    const ate = af.meses[af.meses.length - 1]!;
    const periodo = `${p2(de.mes)}/${de.ano} a ${p2(ate.mes)}/${ate.ano}`;
    const cabeca =
      doMotivoMeta.linhas === 0
        ? comMetaAbaixo.length === 0
          ? "Indústria abaixo da meta: nenhuma indústria com meta está projetada abaixo dela."
          : `Indústria abaixo da meta: ${comMetaAbaixo.length} ${comMetaAbaixo.length === 1 ? "indústria está projetada" : "indústrias estão projetadas"} abaixo da meta, mas ninguém que costuma comprá-las na reta final ficou de fora.`
        : `Indústria abaixo da meta: ${brl(doMotivoMeta.valor)} em jogo (a média por vez da reta final; ${doMotivoMeta.itens} ${doMotivoMeta.itens === 1 ? "par" : "pares"} em ${doMotivoMeta.linhas} ${doMotivoMeta.linhas === 1 ? "linha" : "linhas"}).`;
    doMotivoMeta.afericao = {
      ...af,
      frase:
        `${cabeca} ` +
        (af.proporcao === null
          ? `Base curta para dizer quanto costuma vir: ${af.base} ${af.base === 1 ? "caso" : "casos"} parecidos em ${MESES_DA_AFERICAO} meses (${periodo}).`
          : `Nos ${MESES_DA_AFERICAO} meses anteriores (${periodo}), no mesmo ponto do mês, ${af.compraram} de ${af.base} casos assim (quem compra a indústria na reta final e ainda não a tinha comprado; a mesma regra, sem olhar a meta) compraram até o fim do mês — ${cercaDe(af.proporcao)}.`) +
        " Não é previsão: a projeção já conta com quem compra sozinho.",
    };
  }
  emParte.sort((x, y) => y.saldo - x.saldo || x.pedido.localeCompare(y.pedido));
  return {
    montada: true,
    motivoOculta: null,
    regra,
    linhas,
    motivos: motivosDaFila,
    texto:
      linhas.length === 0
        ? "Nada a procurar neste momento."
        : `Em jogo: ${brl(emJogo)} em ${linhas.length} ${linhas.length === 1 ? "linha" : "linhas"}. Por cliente ou rede vale o MAIOR dos motivos, nunca a soma: a cotação, a recompra e a indústria que faltou costumam ser a mesma compra.`,
    cotacoesJaCompradas: {
      quantidade: cotacoesCompradas,
      valor: arred2(valorDasCompradas),
    },
    cotacoesCompradasEmParte: {
      regra: ctx.regraDaCotacao,
      quantidade: emParte.length,
      valorCotado: somaArred(emParte.map((x) => x.valor)),
      comprado: somaArred(emParte.map((x) => x.comprado)),
      saldo: somaArred(emParte.map((x) => x.saldo)),
      cotacoes: emParte,
    },
    ...(veMetaDaEntrada(ctx.e)
      ? { industriasAbaixoDaMeta: comMetaAbaixo }
      : {}),
    totais: {
      linhas: linhas.length,
      pares: linhas.reduce((s, l) => s + l.industrias.length, 0),
      emJogo,
    },
  };
}

/* ── F6: o dono da carteira e o retrato POR VENDEDOR (só gestor) ─────────────────────────────────────────────────────── */

interface DonoDaCarteira {
  chave: string;
  id: number | null;
  nome: string;
  semDono: boolean;
}
const SEM_DONO: DonoDaCarteira = {
  chave: "sem-dono",
  id: null,
  nome: "Sem dono",
  semDono: true,
};

/**
 * O dono da carteira de um cliente no recorte por vendedor: o `cli_vendedor` de HOJE (a carteira, nunca quem digitou o
 * pedido). Sem vendedor, fora do cadastro ou da carteira de quem não cumpre metas (serviço interno, 04/12/2026 — o x99
 * do piloto) = «sem dono», como no plano de 24/11: é a carteira que o gestor tem de distribuir.
 */
function donoDaCarteira(ctx: Ctx, clienteId: number): DonoDaCarteira {
  const c = ctx.cli.get(clienteId);
  if (!c || c.vendedorId === null || c.vendedorPromotor) return SEM_DONO;
  return {
    chave: `vendedor:${c.vendedorId}`,
    id: c.vendedorId,
    nome: c.vendedor || `Vendedor ${c.vendedorId}`,
    semDono: false,
  };
}

/**
 * Arredonda cada parcela ao centavo SEM perder o total (o maior resto): cada uma cai para o centavo de baixo e os centavos
 * que faltam para `total` (já arredondado, a mesma soma) vão, um a um, às parcelas que mais perderam. A soma das parcelas
 * é exatamente `total`. (Piso ≤ exato em cada parcela, então o que falta é ≥ 0 e menor que o número de parcelas.)
 */
export function repartirCentavos(
  exatos: readonly number[],
  total: number,
): number[] {
  const escala = exatos.map((x) => Number((x * 100).toFixed(3)));
  const cent = escala.map((x) => Math.floor(x));
  const falta = Math.round(total * 100) - cent.reduce((s, x) => s + x, 0);
  const ordem = escala
    .map((x, i) => ({ i, resto: x - cent[i]! }))
    .sort((a, b) => b.resto - a.resto || a.i - b.i);
  for (let k = 0; k < falta && k < ordem.length; k++) cent[ordem[k]!.i]! += 1;
  return cent.map((c) => c / 100);
}

/**
 * F6 — o retrato POR VENDEDOR (só gestor): o vendido no mês pela carteira de hoje e, da fila, as linhas e o em jogo de cada
 * vendedor (`vendedorDaLinha`: cada linha conta para UM). A soma do vendido é o vendido do retrato e a do em jogo, o total
 * da fila — ao centavo. Vendedores de verdade do maior vendido para o menor; «sem dono» por último.
 */
function montarPorVendedor(
  ctx: Ctx,
  retrato: Retrato,
  fila: Fila | null,
): RetratoPorVendedor {
  const iniMes = isoDe(ctx.aberto, 1);
  const linhas = new Map<
    string,
    { dono: DonoDaCarteira; vendido: number; filas: LinhaDaFila[] }
  >();
  const de = (dono: DonoDaCarteira) => {
    let x = linhas.get(dono.chave);
    if (!x) linhas.set(dono.chave, (x = { dono, vendido: 0, filas: [] }));
    return x;
  };
  for (const v of ctx.vendas)
    if (v.data >= iniMes && v.data <= ctx.e.dadosAte!)
      de(donoDaCarteira(ctx, v.clienteId)).vendido += v.valor;
  let divididas = 0;
  for (const l of fila?.montada ? fila.linhas : []) {
    const d = l.vendedorDaLinha;
    if (!d) continue;
    const dono =
      d.chave === SEM_DONO.chave ? SEM_DONO : { ...d, semDono: false };
    de(dono).filas.push(l);
    if (new Set(l.lojas.map((x) => donoDaCarteira(ctx, x.id).chave)).size > 1)
      divididas++;
  }
  const lista = [...linhas.values()].sort(
    (a, b) =>
      Number(a.dono.semDono) - Number(b.dono.semDono) ||
      b.vendido - a.vendido ||
      (a.dono.id ?? 0) - (b.dono.id ?? 0),
  );
  const vendidos = repartirCentavos(
    lista.map((x) => x.vendido),
    retrato.vendido,
  );
  const out: LinhaPorVendedor[] = lista.map((x, i) => ({
    chave: x.dono.chave,
    id: x.dono.id,
    nome: x.dono.nome,
    semDono: x.dono.semDono,
    vendido: vendidos[i]!,
    emJogo: somaArred(x.filas.map((l) => l.emJogo)),
    linhas: x.filas.length,
    /* D-17: o motivo de meta nem consta na lista de quem não vê a meta (a coluna zerada diria que ele existe) */
    motivos: MOTIVOS_DA_FILA.filter(
      (id) => veMetaDaEntrada(ctx.e) || !MOTIVOS_SO_DO_GESTOR.has(id),
    ).map((id) => {
      const com = x.filas.filter((l) => l.motivos.includes(id));
      return {
        id,
        linhas: com.length,
        emJogoDasLinhas: somaArred(com.map((l) => l.emJogo)),
      };
    }),
  }));
  const emJogo = fila?.montada ? fila.totais.emJogo : 0;
  return {
    linhas: out,
    totais: {
      vendido: retrato.vendido,
      emJogo,
      linhas: fila?.montada ? fila.totais.linhas : 0,
    },
    linhasDivididas: divididas,
    texto:
      `Vendido no mês até ${dataBr(ctx.e.dadosAte!)} pela carteira de hoje (o vendedor do cadastro do cliente, não quem digitou o pedido); a soma dos vendedores é o vendido do mês. «Sem dono» junta os clientes sem vendedor e os da carteira de quem não cumpre metas.` +
      (divididas > 0
        ? ` ${divididas} ${divididas === 1 ? "linha da fila tem" : "linhas da fila têm"} lojas de mais de um vendedor: cada uma conta para quem tem mais lojas dela, para o em jogo somar o total da fila.`
        : ""),
  };
}

/**
 * Os motivos da fila na ordem da tela, com quantas linhas, itens e quanto (os chips do filtro e o rodapé filtrado). F6: os
 * motivos só do gestor (`MOTIVOS_SO_DO_GESTOR`) nem entram na lista do REP.
 */
function resumoDosMotivos(
  linhas: readonly LinhaDaFila[],
  veMeta: boolean,
): MotivoNaFila[] {
  return MOTIVOS_DA_FILA.filter(
    (id) => veMeta || !MOTIVOS_SO_DO_GESTOR.has(id),
  ).map((id) => {
    const com = linhas.filter((l) => l.motivos.includes(id));
    const itens = com.reduce((s, l) => {
      if (id === "portal") return s + l.portal.length;
      if (id === "cotacao") return s + l.cotacoes.length;
      if (id === "de_sempre_que_faltou") return s + l.industrias.length;
      if (id === "recompra_vencendo") return s + l.recompra.length;
      if (id === "industria_abaixo_da_meta")
        return s + (l.abaixoDaMeta?.length ?? 0);
      return s + 1;
    }, 0);
    return {
      id,
      ...MOTIVO[id],
      linhas: com.length,
      itens,
      valor: somaArred(
        com.map((l) => l.detalhes.find((d) => d.motivo === id)!.valor),
      ),
      emJogoDasLinhas: somaArred(com.map((l) => l.emJogo)),
    };
  });
}

/* 3 ── VALOR (D-PF-06) ─────────────────────────────────────────────────────────────────────────────────────────── */

/** "cerca de metade", "cerca de 3 em cada 10"… — a proporção dita como gente fala, sem casa decimal de mentira. */
function cercaDe(p: number): string {
  const d = Math.round(p * 10);
  if (d === 5) return "cerca de metade";
  if (d === 0) return "quase nenhum";
  if (d === 10) return "quase todos";
  return `cerca de ${d} em cada 10`;
}

function montarValor(ctx: Ctx, fila: Fila): Valor {
  const meses: MesDaAfericao[] = [];
  for (let k = 1; k <= MESES_DA_AFERICAO; k++) {
    const alvo = ctx.aberto - k;
    const ponto = pontoDoMes(alvo, ctx.n);
    const { pares, compraramAte, compraramNoMes } = paresDoCostume(
      ctx,
      alvo,
      ponto,
    );
    let avaliados = 0;
    let compraram = 0;
    for (const [chave, p] of pares) {
      if (!ehDeSempre(p) || compraramAte.has(chave)) continue;
      avaliados++;
      if (compraramNoMes.has(chave)) compraram++;
    }
    meses.push({
      ano: anoDo(alvo),
      mes: mesDo(alvo),
      ponto,
      avaliados,
      compraram,
    });
  }
  meses.reverse();
  const base = meses.reduce((s, m) => s + m.avaliados, 0);
  const compraram = meses.reduce((s, m) => s + m.compraram, 0);
  const proporcao = base >= BASE_MINIMA_DA_AFERICAO ? compraram / base : null;
  const de = meses[0]!;
  const ate = meses[meses.length - 1]!;
  const periodo = `${p2(de.mes)}/${de.ano} a ${p2(ate.mes)}/${ate.ano}`;
  /* F3: a aferição mede SÓ o motivo «de sempre que faltou» (a regra reaplicada nos meses anteriores), então o valor dela é
     o desse motivo — não o total da fila, que agora junta outros motivos pelo maior de cada linha. */
  const deSempre = fila.motivos.find((m) => m.id === "de_sempre_que_faltou");
  const emJogo = deSempre?.valor ?? 0;
  const linhasDeSempre = deSempre?.linhas ?? 0;
  const frase =
    fila.totais.pares === 0
      ? "Nenhuma indústria de sempre faltou neste mês até agora."
      : `De sempre que faltou: ${brl(emJogo)} em jogo (a mediana mensal de cada indústria que faltou; ${fila.totais.pares} ${fila.totais.pares === 1 ? "par" : "pares"} em ${linhasDeSempre} ${linhasDeSempre === 1 ? "linha" : "linhas"}). ` +
        (proporcao === null
          ? `Base curta para dizer quanto costuma vir: ${base} ${base === 1 ? "caso" : "casos"} parecidos em ${MESES_DA_AFERICAO} meses (${periodo}).`
          : `Nos ${MESES_DA_AFERICAO} meses anteriores (${periodo}), no mesmo ponto do mês, ${compraram} de ${base} casos assim compraram até o fim do mês — ${cercaDe(proporcao)}.`) +
        " Não é previsão: a projeção já conta com quem compra sozinho.";
  return { emJogo, afericao: { meses, base, compraram, proporcao }, frase };
}

/* 4 ── MANCHETE ────────────────────────────────────────────────────────────────────────────────────────────────── */

/**
 * A manchete de FALTA (F2c): o maior par da fila (pelo «em jogo») quando ele vale ao menos `VALOR_MINIMO_DA_FALTA` do
 * mês anterior no mesmo ponto. Só é chamada quando o mês NÃO cai — com queda, a manchete é a da queda e esta não existe.
 */
function faltaConcentrada(
  fila: Fila,
  anterior: number,
): FaltaDaManchete | null {
  let topo: { linha: LinhaDaFila; ind: IndustriaQueFaltou } | null = null;
  for (const linha of fila.linhas)
    for (const ind of linha.industrias)
      if (!topo || ind.emJogo > topo.ind.emJogo) topo = { linha, ind };
  if (!topo || anterior <= 0) return null;
  const parcela = topo.ind.emJogo / anterior;
  if (parcela < VALOR_MINIMO_DA_FALTA) return null;
  const { linha, ind } = topo;
  const n = linha.lojas.length;
  const quem = `${linha.tipo === "rede" ? "A rede " : "O cliente "}${linha.nome}`;
  const lojasTxt =
    linha.tipo === "rede"
      ? `; ${ind.lojasCompradoras} ${ind.lojasCompradoras === 1 ? "loja comprava" : "lojas compravam"}, de ${n} ${n === 1 ? "loja" : "lojas"} na rede`
      : "";
  return {
    grupo: {
      tipo: linha.tipo,
      chave: linha.chave,
      nome: linha.nome,
      lojas: linha.lojas,
    },
    industria: { id: ind.id, nome: ind.nome },
    emJogo: ind.emJogo,
    mesesComCompra: ind.mesesComCompra,
    meses: fila.regra.meses,
    lojasCompradoras: ind.lojasCompradoras,
    lojas: n,
    parcelaDoMesAnterior: parcela,
    frase:
      `${quem} ainda não comprou a indústria ${ind.id} · ${ind.nome} este mês: costuma vir ${brl(ind.emJogo)} por mês ` +
      `(mediana dos ${ind.mesesComCompra} meses com compra nos últimos ${fila.regra.meses}${lojasTxt}).`,
  };
}

function montarManchete(ctx: Ctx, retrato: Retrato, fila: Fila): Manchete {
  const ant = retrato.mesAnterior;
  const iniMes = isoDe(ctx.aberto, 1);
  const iniAnt = isoDe(ctx.aberto - 1, 1);
  /* O atual vai até o último dia FECHADO (a mesma base da comparação do retrato), não até o "dados até". */
  const atual = retrato.pontoDaComparacao.vendido;
  const pontoAtual = retrato.pontoDaComparacao.data;
  const base = {
    atual,
    anterior: ant.vendido,
    variacao: arred2(atual - ant.vendido),
    variacaoPct: ant.variacaoPct,
    pontoAnterior: ant.ponto,
    pontoAtual,
  };
  if (ant.vendido <= 0 || !ant.ponto || !pontoAtual)
    return {
      tipo: "sem_base",
      base,
      principal: null,
      seguintes: [],
      falta: null,
      frase:
        "Sem venda no mês anterior até o mesmo ponto: não há com o que comparar.",
    };

  /* Decomposição bruta por grupo×indústria (TODA venda do escopo, ativa ou não: a soma fecha com o retrato). */
  const pares = new Map<
    string,
    {
      chave: string;
      ind: number;
      lojas: Set<number>;
      atual: number;
      anterior: number;
    }
  >();
  for (const v of ctx.vendas) {
    const noAtual = v.data >= iniMes && v.data <= pontoAtual;
    const noAnt = v.data >= iniAnt && v.data <= ant.ponto;
    if (!noAtual && !noAnt) continue;
    const g = grupoDe(ctx, v.clienteId).chave;
    const k = `${g}|${v.industriaId}`;
    let p = pares.get(k);
    if (!p)
      pares.set(
        k,
        (p = {
          chave: g,
          ind: v.industriaId,
          lojas: new Set(),
          atual: 0,
          anterior: 0,
        }),
      );
    p.lojas.add(v.clienteId);
    if (noAtual) p.atual += v.valor;
    else p.anterior += v.valor;
  }
  const lista: ParDaVariacao[] = [...pares.values()]
    .map((p) => ({
      grupo: refDoGrupo(ctx, p.chave, p.lojas),
      industria: { id: p.ind, nome: nomeInd(ctx, p.ind) },
      clienteAtivo: [...p.lojas].some((id) => ctx.cli.get(id)?.ativo === true),
      industriaAtiva: ctx.ind.get(p.ind)?.ativa === true,
      atual: arred2(p.atual),
      anterior: arred2(p.anterior),
      variacao: arred2(p.atual - p.anterior),
    }))
    .sort(
      (a, b) =>
        a.variacao - b.variacao || a.grupo.chave.localeCompare(b.grupo.chave),
    );

  const pontoTxt = `${rotuloMes(ctx.aberto - 1)} até ${dataBr(ant.ponto)}`;
  const mesTxt = `O mês até ${dataBr(pontoAtual)} está`;
  const varTxt = base.variacaoPct === null ? "" : pct(base.variacaoPct);
  if (base.variacao >= 0) {
    /* Sem queda: a manchete passa a ser a maior FALTA da fila, se ela for relevante (F2c); senão, só o «sem queda». */
    const falta = faltaConcentrada(fila, base.anterior);
    const semQueda = `${mesTxt} ${varTxt} contra ${pontoTxt} (mesmo ponto em dias úteis): sem queda a explicar.`;
    return {
      tipo: "sem_queda",
      base,
      principal: null,
      seguintes: lista.filter((p) => p.variacao < 0).slice(0, PARES_SEGUINTES),
      falta,
      frase: falta ? `${falta.frase} ${semQueda}` : semQueda,
    };
  }

  const topo = lista[0]!;
  const parcela = topo.variacao / base.variacao;
  const semAtual = arred2(base.atual - topo.atual);
  const semAnterior = arred2(base.anterior - topo.anterior);
  const semEle = {
    atual: semAtual,
    anterior: semAnterior,
    variacaoPct: variacaoPct(semAtual, semAnterior),
  };
  const concentrada =
    parcela >= PARCELA_MINIMA_DA_MANCHETE &&
    Math.abs(topo.variacao) >= VALOR_MINIMO_DA_MANCHETE * base.anterior;
  const quem = `${topo.grupo.tipo === "rede" ? "a rede " : "o cliente "}${topo.grupo.nome} na indústria ${topo.industria.id} · ${topo.industria.nome}`;
  const frase = concentrada
    ? `${mesTxt} ${varTxt} contra ${pontoTxt} (mesmo ponto em dias úteis). A maior variação é ${quem}: ${brl(topo.anterior)} em ${pontoTxt}, ${brl(topo.atual)} até ${dataBr(pontoAtual)}.` +
      (semEle.variacaoPct === null
        ? ""
        : ` Sem esse par, o mês estaria ${pct(semEle.variacaoPct)}.`)
    : `${mesTxt} ${varTxt} contra ${pontoTxt} (mesmo ponto em dias úteis). A queda está espalhada: a maior variação (${quem}, ${brl(topo.variacao)}) responde por ${pct(parcela * 100, false)} dela.`;
  return {
    tipo: concentrada ? "concentrada" : "espalhada",
    base,
    principal: { ...topo, parcelaDaVariacao: parcela, semEle },
    seguintes: lista
      .slice(1, 1 + PARES_SEGUINTES)
      .filter((p) => p.variacao < 0),
    /* Com queda, a manchete é a da queda: a de falta NUNCA aparece junto (F2c). */
    falta: null,
    frase,
  };
}

/* ── A resposta ───────────────────────────────────────────────────────────────────────────────────────────────────── */

export function derivadosDoFechamento(
  e: EntradaDoFechamento,
  opcoes: OpcoesDoFechamento = {},
): FechamentoPronto {
  const escopo = e.gestor ? "gestor" : e.semCarteira ? "sem_carteira" : "rep";
  const notas: string[] = [];
  if (!e.dadosAte)
    return {
      escopo,
      modo: "simples",
      retrato: null,
      manchete: null,
      fila: null,
      valor: null,
      notas: ["Sem venda na base."],
    };

  const cli = new Map(e.clientes.map((c) => [c.id, c]));
  const ind = new Map(e.industrias.map((i) => [i.id, i]));
  /* Venda no escopo: o gestor vê tudo (inclusive cliente fora do cadastro); o REP, só o que as flags do banco dizem. */
  const noEscopo = (v: VendaDoDia) =>
    e.gestor ||
    ((cli.get(v.clienteId)?.noEscopo ?? false) &&
      (ind.get(v.industriaId)?.noEscopo ?? false));
  const vendas = e.vendas.filter((v) => v.data <= e.dadosAte! && noEscopo(v));
  const aberto = ymDaData(e.dadosAte);
  const diaAte = diaDaData(e.dadosAte);
  /* O último dia FECHADO: se o "dados até" é o dia do relógio, ele ainda corre e sai da comparação (decisão pós-F1). */
  /* F11: num mês FECHADO o último dia já passou inteiro: a comparação vai até ele (19º dia útil), não até o anterior */
  const diaFechado =
    !e.mesFechado && e.dadosAte === e.hojeDoRelogio ? diaAte - 1 : diaAte;
  const ctx: Ctx = {
    e,
    cli,
    ind,
    rede: redesDoTenant(e.clientes),
    vendas,
    aberto,
    diaAte,
    n: contarDiasUteis(anoDo(aberto), mesDo(aberto), 1, diaAte),
    pontoAtual: diaFechado >= 1 ? isoDe(aberto, diaFechado) : null,
    nComparacao: contarDiasUteis(anoDo(aberto), mesDo(aberto), 1, diaFechado),
    regraDaCotacao: opcoes.cotacaoCompradaEmParte ?? COTACAO_COMPRADA_EM_PARTE,
  };

  const retrato = montarRetrato(ctx);
  if (retrato.diaEmAndamento)
    notas.push(
      `O dia ${dataBr(e.dadosAte)} ainda está correndo: o vendido do mês já o inclui, mas a comparação vai até o último dia fechado (${retrato.pontoDaComparacao.data ? dataBr(retrato.pontoDaComparacao.data) : "nenhum ainda"}).`,
    );
  notas.push(
    "O mês é contado pela data do pedido (como no V1), não pela data de faturamento.",
  );

  if (diaAte < DIA_MINIMO_DA_PROJECAO) {
    notas.push(
      `Antes do dia ${DIA_MINIMO_DA_PROJECAO} o fechamento é simples: no começo do mês quase todo mundo "faltou", e a fila e a manchete enganariam.`,
    );
    const filaVazia: Fila = {
      montada: false,
      motivoOculta: "antes_do_dia_15",
      regra: {
        meses: MESES_DO_COSTUME,
        mesesMinimos: MESES_MINIMOS_DO_COSTUME,
        de: `${anoDo(aberto - MESES_DO_COSTUME)}-${p2(mesDo(aberto - MESES_DO_COSTUME))}`,
        ate: `${anoDo(aberto - 1)}-${p2(mesDo(aberto - 1))}`,
      },
      linhas: [],
      motivos: resumoDosMotivos([], veMetaDaEntrada(e)),
      texto: "",
      cotacoesJaCompradas: { quantidade: 0, valor: 0 },
      cotacoesCompradasEmParte: {
        regra: ctx.regraDaCotacao,
        quantidade: 0,
        valorCotado: 0,
        comprado: 0,
        saldo: 0,
        cotacoes: [],
      },
      totais: { linhas: 0, pares: 0, emJogo: 0 },
    };
    return {
      escopo,
      modo: "simples",
      retrato,
      manchete: null,
      fila: filaVazia,
      valor: null,
      ...(e.gestor
        ? { porVendedor: montarPorVendedor(ctx, retrato, null) }
        : {}),
      plano: null,
      notas,
    };
  }

  const fila = montarFila(ctx);
  const valor = montarValor(ctx, fila);
  const manchete = montarManchete(ctx, retrato, fila);
  const emParte = fila.cotacoesCompradasEmParte;
  notas.push(
    "A fila mostra só cliente e indústria ATIVOS; o retrato e a manchete contam toda a venda (o que foi vendido não deixa de ter sido).",
    "Rede = o mesmo nome de rede de lojas digitado no cadastro do cliente; o costume da rede é o de todas as suas lojas que você atende.",
    "A aferição usa o cadastro de hoje (rede, ativo, carteira) para olhar os meses passados.",
    "Em jogo de cada linha = o MAIOR dos motivos dela, nunca a soma: a cotação, a recompra e a indústria que faltou costumam ser a mesma compra. Quando são compras diferentes, o número fica menor do que poderia — preferimos isso a contar o mesmo dinheiro duas vezes.",
    `Cotação: a que vira pedido muda de situação sem deixar rastro, então a fila não sabe quantas costumam virar pedido e não diz chance; mostra o valor e a idade. ${
      fila.cotacoesJaCompradas.quantidade === 0
        ? "Nenhuma cotação viva saiu por compra posterior."
        : `${fila.cotacoesJaCompradas.quantidade} ${fila.cotacoesJaCompradas.quantidade === 1 ? "cotação saiu" : "cotações saíram"} da fila (${brl(fila.cotacoesJaCompradas.valor)}) porque a loja comprou a mesma indústria na data delas ou depois.`
    }`,
    e.ritmos
      ? "Recompra vencendo: o ritmo é o da Carteira em Risco (uma compra por dia; o «hoje» nunca no futuro); entra quem não está perdido nem parado há mais de 180 dias." +
          (e.diasDeCompra
            ? " Rede conta como UM cliente: o ritmo, a última compra e o ticket são os da rede, somando as compras de todas as lojas dela que você atende."
            : " Os dias de compra das redes não foram lidos nesta resposta, então a recompra das redes não aparece.")
      : "Recompra vencendo: o ritmo da carteira não foi lido nesta resposta, então o motivo não aparece.",
  );
  if (emParte.quantidade > 0)
    notas.push(
      `Cotação comprada EM PARTE: ${emParte.quantidade} ${emParte.quantidade === 1 ? "cotação teve" : "cotações tiveram"} compra da mesma indústria depois, mas menor que o cotado (${brl(emParte.valorCotado)} cotados, ${brl(emParte.comprado)} comprados, saldo de ${brl(emParte.saldo)}). ` +
        (emParte.regra === "fora"
          ? "Pela regra em vigor elas saíram da fila como as compradas por inteiro; confira o saldo com o cliente."
          : "Elas ficam na fila, marcadas «comprou depois (parcial)», valendo o saldo."),
    );
  if (veMetaDaEntrada(e)) {
    const abaixo = fila.industriasAbaixoDaMeta ?? [];
    notas.push(
      abaixo.length === 0
        ? "Indústria abaixo da meta: nenhuma indústria ativa com meta está projetada abaixo dela neste mês (só quem vê a carteira inteira recebe este motivo)."
        : `Indústria abaixo da meta (só quem vê a carteira inteira): ${abaixo.map((i) => `${i.id} · ${i.nome}${i.metaForaDaCurva ? " (meta fora da curva)" : ""}`).join(", ")}. A projeção é a do BI para cada indústria; «meta fora da curva» = meta acima de ${META_FORA_DA_CURVA} vezes o costume mensal dela, então a falta pode ser da meta, não da venda.`,
    );
  }
  const porVendedor = e.gestor
    ? montarPorVendedor(ctx, retrato, fila)
    : undefined;
  /* F9a: o PLANO inteiro (o «faça igual» ao plano de 24/11), composto do que já foi montado acima + as aferições dos
     motivos que ainda não tinham (fiel e recompra), todas a mesma regra reaplicada no mesmo ponto dos meses anteriores. */
  const doMeta = fila.motivos.find((m) => m.id === "industria_abaixo_da_meta");
  const idsDoRetrato = new Set<number>();
  for (const v of ctx.vendas) idsDoRetrato.add(v.industriaId);
  for (const m of veMetaDaEntrada(e) ? (e.metas ?? []) : [])
    if (m.meta > 0) idsDoRetrato.add(m.industriaId);
  const plano = montarPlano({
    ctx,
    retrato,
    manchete,
    fila,
    valor,
    ...(porVendedor ? { porVendedor } : {}),
    afericoes: {
      deSempre: valor.afericao,
      fiel: afericaoDosFieis(ctx),
      recompra: afericaoDaRecompra(ctx),
      ...(doMeta?.afericao ? { meta: doMeta.afericao } : {}),
    },
    projecoes: projecoesDasIndustrias(ctx, idsDoRetrato),
    grupoDe: (id) => grupoDe(ctx, id),
    donoDe: (id) => donoDaCarteira(ctx, id),
    regra: {
      mesesDoCostume: MESES_DO_COSTUME,
      mesesMinimos: MESES_MINIMOS_DO_COSTUME,
      mesesDaAfericao: MESES_DA_AFERICAO,
      baseMinima: BASE_MINIMA_DA_AFERICAO,
      diasDaCotacaoViva: DIAS_DA_COTACAO_VIVA,
      mesesMinimosDaRetaFinal: MESES_MINIMOS_DA_RETA_FINAL,
      valorMinimoDaManchete: VALOR_MINIMO_DA_MANCHETE,
    },
  });
  return {
    escopo,
    modo: "completo",
    retrato,
    manchete,
    fila,
    valor,
    ...(porVendedor ? { porVendedor } : {}),
    plano,
    notas,
  };
}

/* ── O SINAL do Feed (F5, 25/11/2026) ─────────────────────────────────────────────────────────────────────────────────
   A home tem UMA linha para o sinal mais crítico (o IRIS Feed). A partir do dia 15 do mês (D-PF-01: o mesmo dia em que a
   casa começa a projetar), o Fechamento do mês disputa essa linha — mas só quando há FATO FORTE para dizer: a queda
   concentrada num par (o detector achou) ou a maior falta relevante da fila (≥ 2% do mês anterior no mesmo ponto). Queda
   espalhada, «sem queda» sem falta relevante, sem base ou modo simples = nada (R9 do war game: linha todo dia vira ruído).
   A frase é montada AQUI, dos números que o detector já deu — a tela só a mostra (nunca inventa texto). */

export interface SinalDoFechamento {
  tipo: "queda_concentrada" | "falta";
  /** A frase da linha, pronta: começa por «Fechamento do mês:». */
  texto: string;
  /** A manchete inteira do servidor (a dica da linha). */
  detalhe: string;
  /** Mês do fechamento (AAAA-MM) e o «dados até». */
  mes: string;
  dadosAte: string;
}

/**
 * O sinal do Fechamento para a linha da home — PURO. `hoje` = o dia do relógio (AAAA-MM-DD): o sinal só existe do dia 15
 * em diante e no MESMO mês do fechamento (no dia 1, antes da primeira venda, o fechamento ainda é o do mês passado).
 */
export function sinalDoFechamento(
  p: FechamentoPronto,
  hoje: string,
): SinalDoFechamento | null {
  const r = p.retrato;
  const m = p.manchete;
  if (p.modo !== "completo" || !r || !m) return null;
  const mes = `${r.ano}-${p2(r.mes)}`;
  if (
    hoje.slice(0, 7) !== mes ||
    Number(hoje.slice(8, 10)) < DIA_MINIMO_DA_PROJECAO
  )
    return null;
  const base = { detalhe: m.frase, mes, dadosAte: r.dadosAte };
  if (m.tipo === "concentrada" && m.principal) {
    const x = m.principal;
    const quem = `${x.grupo.tipo === "rede" ? "a rede " : "o cliente "}${x.grupo.nome} na indústria ${x.industria.id} · ${x.industria.nome}`;
    return {
      tipo: "queda_concentrada",
      texto:
        `Fechamento do mês: ${brl(x.variacao)} — ${quem}; o mês está ${m.base.variacaoPct === null ? "em queda" : pct(m.base.variacaoPct)} contra o mesmo ponto do mês anterior` +
        (x.semEle.variacaoPct === null
          ? "."
          : ` e, sem esse par, estaria ${pct(x.semEle.variacaoPct)}.`),
      ...base,
    };
  }
  if (m.tipo === "sem_queda" && m.falta) {
    const f = m.falta;
    return {
      tipo: "falta",
      texto: `Fechamento do mês: ${brl(f.emJogo)} por mês — ${f.grupo.tipo === "rede" ? "a rede" : "o cliente"} ${f.grupo.nome} ainda não comprou a indústria ${f.industria.id} · ${f.industria.nome}.`,
      ...base,
    };
  }
  return null;
}

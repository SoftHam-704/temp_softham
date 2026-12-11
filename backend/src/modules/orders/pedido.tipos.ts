/**
 * Tipos e erro do SERVIÇO DE PEDIDO (F5 do war game `war-games/pedido-insert-edit/`, SPEC-PEDIDO-v5).
 * Sem lógica: só contratos. O cálculo de dinheiro vive em `shared/pedidoCalculo.ts`; o SQL em `pedido.repositorio.ts`.
 */
import type {
  Aviso,
  ChaveDesconto,
  TextoDecimal,
} from "../../shared/pedidoCalculo";

/** Erro do serviço: `codigo` do catálogo RN-91 (mais os da errata da F5), `http` e a mensagem em PT-BR (lei VENDAS). */
export class ErroPedido extends Error {
  constructor(
    readonly codigo: string,
    mensagem: string,
    readonly http: number,
    readonly extra: {
      campos?: { campo: string; mensagem: string }[];
      itens?: {
        indice?: number;
        ite_lancto?: number;
        produto?: string;
        codigo: string;
        mensagem: string;
      }[];
      atual?: { versao: number; por?: string; em?: string };
      /** `RASCUNHO_JA_GRAVADO`: o pedido que o rascunho já gerou (a tela oferece abri-lo). */
      pedido?: { ped_pedido: string; ped_industria: number; versao: number };
    } = {},
  ) {
    super(mensagem);
    this.name = "ErroPedido";
  }
}

/** Onde o pedido NASCEU (`ped_canal_criacao`) — o V2 grava `ped_origem = 'WEB'` SEMPRE (RN-03). */
export type CanalCriacao =
  "v2_janela" | "v2_duplicacao" | "v2_importacao" | "v2_iris";

/** Valor aceito do corpo para dinheiro/percentual/quantidade: texto decimal ou número finito. */
export type Valor = string | number | null | undefined;

/** Entrada de preço de UM item (RN-05). Tudo parcial; o que o cliente não manda o servidor deriva. */
export interface ItemEntrada {
  /** Código do produto DA INDÚSTRIA do pedido (`pro_codprod`). Só no item novo. */
  produto?: string;
  /** Só no item existente (`itens.alterar`). */
  ite_lancto?: number;
  quantidade?: Valor;
  complemento?: string | null;
  bruto_informado?: Valor;
  descontos_informados?: Partial<Record<ChaveDesconto, Valor>> | null;
  liquido_informado?: Valor;
  promocao?: "usar" | "recusar";
  forcar_descontos?: boolean;
  /** Aplica a este item o ADD da tabela (empresa em «ADD só por ação do representante»). */
  add_da_tabela?: boolean;
  /** Grava quantidade fora do múltiplo de embalagem (D-17); registrado no item. */
  forcar_multiplo?: boolean;
  /** "Atualizar IPI/ST" (toque d) — NÃO implementado na F5: 422 `NAO_IMPLEMENTADO_F2A`. */
  recalcular_impostos?: boolean;
  /** IPI/ST MANUAL (raspa R3b): o percentual digitado substitui o da tabela/o gravado; vazio = mantém; SUFRAMA = 0. */
  impostos_informados?: { ipi?: Valor; st?: Valor } | null;
  [outro: string]: unknown;
}

/** Cabeçalho que o cliente PODE mandar (RN-01). Qualquer outra chave é ignorada e registrada (RN-02, S-08). */
export interface CabecalhoEntrada {
  ped_cliente?: number | string;
  ped_industria?: number | string;
  ped_tabela?: string;
  ped_data?: string;
  ped_situacao?: string;
  ped_pri?: Valor;
  ped_seg?: Valor;
  ped_ter?: Valor;
  ped_qua?: Valor;
  ped_qui?: Valor;
  ped_sex?: Valor;
  ped_set?: Valor;
  ped_oit?: Valor;
  ped_nov?: Valor;
  ped_condpag?: string | null;
  ped_comprador?: string | null;
  ped_emailcomp?: string | null;
  ped_obs?: string | null;
  ped_oc?: string | null;
  ped_pedindustria?: string | null;
  ped_transp?: number | string | null;
  ped_cliind?: string | null;
  ped_tipofrete?: string | null;
  [outro: string]: unknown;
}

export interface PedidoEntrada extends CabecalhoEntrada {
  itens?: ItemEntrada[];
}

export interface PedidoPatch extends CabecalhoEntrada {
  /** ÚNICO jeito de apagar texto já gravado (regra de campo 6, "em branco preserva"). */
  limpar?: string[];
  itens?: {
    incluir?: ItemEntrada[];
    alterar?: ItemEntrada[];
    remover?: number[];
  };
}

/** RN-55: chave de envio (UUID) + hash do corpo normalizado; o replay devolve a resposta persistida (F7). */
export interface Idempotencia {
  chave: string;
  hash: string;
}

export interface OpcoesCriacao {
  idempotencia?: Idempotencia;
  canal?: CanalCriacao;
  /** Rascunho (D-22) que esta gravação consome, na MESMA transação. */
  rascunhoId?: string;
}

export interface OpcoesEdicao {
  idempotencia?: Idempotencia;
  rascunhoId?: string;
}

export interface ItemGravado {
  ite_lancto: number;
  ite_seq: number | null;
  ite_produto: string;
  ite_nomeprod: string | null;
  ite_quant: string;
  ite_puni: string | null;
  ite_puniliq: string | null;
  ite_totbruto: string | null;
  ite_totliquido: string;
  ite_valcomipi: string | null;
  ite_valcomst: string | null;
  ite_ipi: string | null;
  ite_st: string | null;
  ite_promocao: string | null;
  ite_embuch: string | null;
  ite_camada_preco: string;
  ite_motivo_preco: string | null;
  /** F8c (aditivo): D1..D11 efetivos gravados (texto decimal) e o texto da cascata (`ite_descontos`). */
  ite_des: string[];
  ite_descontos: string | null;
}

/**
 * Cabeçalho completo de um pedido LIDO (`GET /orders/:p/:i`, F7.1): o que a tela precisa para preencher a edição.
 * Texto e decimais exatamente como estão no banco (`null` = coluna vazia); `descontos` = D1..D9 (`ped_pri`..`ped_nov`).
 */
export interface CabecalhoLido {
  ped_condpag: string | null;
  ped_tipofrete: string | null;
  ped_oc: string | null;
  ped_comprador: string | null;
  ped_emailcomp: string | null;
  ped_obs: string | null;
  ped_pedindustria: string | null;
  ped_transp: number | null;
  ped_cliind: string | null;
  descontos: Record<string, string | null>;
  /** VR-2: vendedor gravado, o da carteira do cliente (padrão) e se o usuário pode atribuir outro. */
  vendedor: VendedorDoPedido;
}

/** VR-2: o vendedor do pedido (código e nome) e o padrão da carteira; `padrao` nulo = o cliente/usuário não define um. */
export interface VendedorDoPedido {
  codigo: number | null;
  nome: string | null;
  padrao: number | null;
  padrao_nome: string | null;
  pode_escolher: boolean;
}

export interface PedidoGravado {
  ped_pedido: string;
  ped_industria: number;
  ped_numero: number;
  ped_cliente: number;
  ped_vendedor: number;
  ped_situacao: string;
  ped_data: string;
  ped_tabela: string;
  versao: number;
  totais: {
    bruto: string;
    liquido: string;
    com_ipi: string;
    /** F8c (aditivo, exibição): IPI do pedido e % de desconto sobre o bruto. */
    ipi: string;
    desconto_pct: string;
  };
  itens: ItemGravado[];
  avisos: (Aviso & { ite_lancto?: number; produto?: string })[];
  pedido_minimo: {
    minimo: string;
    total_liquido: string;
    falta: string;
    /** texto pronto do servidor (a tela não monta frase) */
    texto: string;
  } | null;
  /** Chaves do corpo que o servidor ignorou (RN-02): número, vendedor, totais, origem, etc. */
  ignorados: string[];
  /** Resposta de um rascunho já gravado antes (replay): nenhuma escrita nova. */
  replay?: boolean;
  /** Estado de transmissão (RN-51, RN-101), derivado do último evento `transmitido`/`reaberto` (F6). */
  transmissao?: TransmissaoDoPedido;
  /** Só na LEITURA de um pedido (`lerPedido`); gravar/editar não devolvem (a tela já tem o que enviou). */
  cabecalho?: CabecalhoLido;
  /** F10b (aditivo): resumo do faturamento depois de lançar ou excluir uma nota (texto do servidor; nada é calculado na tela). */
  faturamento?: ResumoFaturamento;
  /** F10b: o `fat_lancto` da nota que ESTA chamada lançou (só em lançar nota; vai ao `Location`). */
  nota_lancto?: number;
  /** Portal do Lojista (revisão do REP, aditivo): só na LEITURA de um pedido nascido no portal (`v2_portal`). */
  portal?: RevisaoDoPortal;
  /** D-31 (aditivo): o pedido é MESTRE (incorpora origens) ou ORIGEM (`U`) de uma consolidação. Texto pronto do servidor. */
  consolidacao?: InfoDaConsolidacao;
}

/** Uma linha que o lojista digitou e que NÃO virou item (texto pronto do servidor; a tela só exibe). */
export interface LinhaForaDoPedido {
  /** posição entre as linhas não vazias (1, 2, …), a mesma do `texto` */
  linha: number;
  digitado: string;
  situacao: string;
  situacao_txt: string;
}

/**
 * O que o REP precisa ver para revisar um J do portal: o texto do lojista (vai só ao evento, nunca a `ped_obs`), as linhas que
 * ficaram fora e as conferências (os mesmos avisos que o aceite devolve). `conferencias` só vem enquanto o pedido está em J.
 */
export interface RevisaoDoPortal {
  texto: string[];
  fora_do_pedido: LinhaForaDoPedido[];
  conferencias: Aviso[];
}

/** F10b: uma nota da indústria já lançada (dinheiro em TEXTO decimal; `valor` `null` = valor inválido do histórico). */
export interface NotaLancada {
  fat_lancto: number;
  nf: string | null;
  data: string | null;
  valor: string | null;
  obs: string | null;
  origem: string;
  lancada_por: string | null;
  lancada_em: string | null;
}

/** F10b: a leitura do faturamento do pedido. Todo número vem do banco (`fn_pedido_faturamento`); o cliente só exibe. */
export interface ResumoFaturamento {
  total_liquido: string;
  faturado: string;
  saldo: string;
  excesso: string;
  percentual: string;
  atingiu_limiar: boolean;
  notas: NotaLancada[];
  /** Notas com valor inválido (NaN, infinito, vazio ou fora da faixa) no histórico: ficam FORA da soma e são mostradas. */
  notas_anomalas: number;
  notas_sem_industria: number;
  /**
   * Raspa R3b (D-CV-05, forma da 118 do V1): o encerramento ATIVO do saldo a faturar, ou `null`. Textos prontos (o rótulo do
   * motivo, o saldo que foi encerrado em texto decimal); a tela só mostra.
   */
  saldo_encerrado: {
    motivo: string | null;
    motivo_rotulo: string;
    observacao: string | null;
    saldo: string | null;
    por: string | null;
    em: string;
  } | null;
  /** Raspa R3b: o ambiente tem o registro de saldo encerrado (sem ele, a tela não oferece encerrar/reabrir) e os motivos. */
  encerrar_saldo: {
    disponivel: boolean;
    motivos: { chave: string; rotulo: string }[];
  };
}

/** Entrada de `lancarNota` (RN-F1): número, data, valor (TEXTO decimal) e observação. */
export interface EntradaNota {
  nf: unknown;
  data: unknown;
  valor: unknown;
  obs?: unknown;
  itens?: unknown;
  /** Raspa R3b (V1 `3894b9f`): «Este é o último faturamento deste pedido» — vira Faturado e encerra o saldo que sobrou. */
  ultimo_faturamento?: unknown;
}

export interface OpcoesNota {
  idempotencia?: Idempotencia;
  /** `fat_origem` da nota = `evt_origem` do evento; `sistema` não existe para nota. */
  origem?: Exclude<OrigemDoEvento, "sistema">;
}

/** RN-101: `sem_registro` (todo pedido existente hoje) → `transmitido` → (Reabrir) `reaberto_precisa_retransmitir`. */
export type EstadoTransmissao =
  "sem_registro" | "transmitido" | "reaberto_precisa_retransmitir";

export interface TransmissaoDoPedido {
  estado: EstadoTransmissao;
  /** Último envio registrado (também quando o pedido foi reaberto depois dele). */
  ultima?: { em: string; canal: string | null; por: string };
  /** Quando foi reaberto (só no estado `reaberto_precisa_retransmitir`). */
  reaberto_em?: string;
}

/** Canais de transmissão (D-42 (a), RN-102): lista fechada; `outro` exige observação. */
export type CanalTransmissao =
  | "email_sistema"
  | "arquivo_portal"
  | "portal_industria"
  | "whatsapp"
  | "telefone"
  | "outro"
  | "email_externo";

export interface EntradaTransmissao {
  canal: CanalTransmissao;
  destinatarios?: string[];
  observacao?: string | null;
  /** F10e-3: código de conferência (8 hex) do documento que o REP mandou por fora; diferente do atual = 409. */
  conferencia?: string | null;
}

/** Quem origina a mudança de estado (evento `evt_origem`). */
export type OrigemDoEvento = "janela" | "importacao" | "iris" | "sistema";

/** Opções comuns das operações do ciclo de vida (F6). */
export interface OpcoesCiclo {
  /** Motivo livre (D-03 não restringe; opcional), até 500 caracteres. */
  motivo?: string | null;
  origem?: OrigemDoEvento;
}

/** O que `duplicar` aceita do corpo (RN-64): só o cliente, para duplicar a outro cliente. */
export interface OpcoesDuplicar {
  idempotencia?: Idempotencia;
  ped_cliente?: number | string;
  origem?: OrigemDoEvento;
}

export interface RascunhoEntrada {
  id?: string;
  /** Id escolhido pelo CLIENTE para um rascunho NOVO (criação idempotente: repetir devolve o mesmo rascunho). */
  idNovo?: string;
  tipo: "novo" | "edicao";
  ped_pedido?: string;
  ped_industria?: number;
  conteudo: Record<string, unknown>;
  /** Versão do rascunho que o cliente tem (obrigatória ao atualizar). */
  versao?: number;
  /**
   * F11 (aditivo): QUEM preparou o rascunho NOVO (`rsc_origem`, CHECK do DDL da ponte). Só o serviço da IRIS manda `iris`;
   * só o funil de importação (R4 B1) manda `importacao`; a rota HTTP genérica nunca repassa este campo (o padrão do banco, `janela`, continua valendo para a tela).
   */
  origem?: "janela" | "iris" | "duplicacao" | "importacao";
}

export interface Rascunho {
  id: string;
  tipo: "novo" | "edicao";
  origem: string;
  ped_pedido: string | null;
  ped_industria: number | null;
  versao_base: number | null;
  conteudo: Record<string, unknown>;
  versao: number;
  estado: "aberto" | "gravado" | "descartado";
  atualizado_em: string;
}

/** Item da lista de rascunhos abertos do dono (`GET /orders/rascunhos`): leve, sem o conteúdo inteiro. */
export interface RascunhoResumo {
  id: string;
  tipo: "novo" | "edicao";
  ped_pedido: string | null;
  ped_industria: number | null;
  /** Código e nome do cliente/indústria como a TELA os guardou no conteúdo (`null` = o rascunho ainda não tinha). */
  cliente: string | null;
  cliente_nome: string | null;
  industria: string | null;
  industria_nome: string | null;
  versao: number;
  atualizado_em: string;
  /** Onda 1 B2 (aditivo): quem preparou (`janela`, `duplicacao`, `importacao`, `iris`), nº de itens e quando nasceu. */
  origem: string;
  itens: number;
  criado_em: string;
}

export type { TextoDecimal };

/* ============================== consolidação (D-31) ============================== */

/** Papel do pedido numa consolidação, para a leitura e a tela (texto pronto; a tela não decide nada). */
export interface InfoDaConsolidacao {
  papel: "mestre" | "origem";
  /** o pedido que carrega o valor */
  mestre: string;
  /** só no mestre: as origens `U` que ele incorpora */
  origens: string[];
  /** frase pronta («Incorpora os pedidos A e B…» / «Consolidado no pedido X.») */
  texto: string;
  /** só o mestre pode desfazer, enquanto não foi enviado à indústria nem tem nota */
  pode_desfazer: boolean;
  /** por que não pode (tooltip), `null` quando pode */
  motivo: string | null;
}

/** Um pedido da prévia da consolidação. */
export interface PedidoDaPrevia {
  pedido: string;
  versao: number;
  /** DD/MM/AAAA */
  data: string;
  total: string;
  total_txt: string;
  itens: number;
  papel: "mestre" | "origem";
}

/** `GET /orders/fila-consolidacao/previa`: o que acontece se consolidar (só leitura; o «Consolidar» confere tudo de novo). */
export interface PreviaDaConsolidacao {
  cliente: number;
  cliente_nome: string;
  industria: number;
  industria_nome: string;
  pedidos: PedidoDaPrevia[];
  mestre: string | null;
  origens: string[];
  total: string;
  total_txt: string;
  minimo_txt: string;
  falta_txt: string;
  pode_consolidar: boolean;
  /** por que não pode (ou `null`) */
  motivo: string | null;
  /** o resumo do que acontece, em português */
  texto: string;
  /** a escrita está disponível neste ambiente (interruptor + DDL instalada) */
  disponivel: boolean;
}

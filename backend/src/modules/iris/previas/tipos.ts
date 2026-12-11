/**
 * Confirmação por botão das escritas da IRIS (D1–D8, Hamilton 05/12/2026). Contrato com a casca:
 * `docs/contratos/cartao_previa_v1.md` (exemplos em `cartao_previa_v1.fixtures.json`).
 */
import type { PoolClient, QueryResult, QueryResultRow } from "pg";
import type { TipoDeAto } from "../tools/leiDaEscrita";
import type { ChaveTela, FlagPermissao } from "../../../shared/permissoesTelas";

/** O cliente declara no corpo do chat (`capacidades`) que sabe desenhar o cartão (D6). */
export const CAPACIDADE_CARTAO = "cartao_previa_v1";

export const VALIDADE_PREVIA_MS = 2 * 3600 * 1000;
export const ITENS_NA_AMOSTRA = 20;

export type FerramentaComCartao = "remover_itens";
export const FERRAMENTAS_COM_CARTAO: readonly FerramentaComCartao[] = [
  "remover_itens",
];

export type EstadoDaPrevia =
  "pendente" | "confirmavel" | "descartada" | "superada" | "consumida";

export type Consultavel = {
  query<T extends QueryResultRow = QueryResultRow>(
    sql: string,
    params?: unknown[],
  ): Promise<QueryResult<T>>;
};
export type Cx = Consultavel;
/** O mesmo formato de `db(req)`. */
export type Banco = Consultavel & {
  transaction<T>(fn: (cx: PoolClient) => Promise<T>): Promise<T>;
};

export interface Coluna {
  chave: string;
  rotulo: string;
}

/** O que o REP lê no cartão. Guardado inteiro (todas as linhas); o evento leva só a amostra. */
export interface Exibicao {
  titulo: string;
  resumo: string;
  irreversivel: boolean;
  avisos: string[];
  /** Preenchido = o cartão informa, mas ninguém confirma (o banco recusaria). */
  impedimento: string | null;
  colunas: Coluna[];
  linhas: Array<Record<string, string | number | null>>;
}

export interface Preparada {
  ato: TipoDeAto;
  /** Argumentos da ferramenta, para «refazer a prévia» sem o modelo. */
  entrada: Record<string, unknown>;
  /** O que executar e o que reconferir. */
  conteudo: Record<string, unknown>;
  exibicao: Exibicao;
}

export interface Diferenca {
  id: number;
  item: string;
  o_que: string;
}

export interface ExecutorDePrevia {
  ferramenta: FerramentaComCartao;
  /** Tela cujo grupo de permissão vale, além do nível do ato. */
  tela(ato: TipoDeAto): { chave: ChaveTela; flag: FlagPermissao };
  /** Trava as linhas-alvo e diz o que mudou desde a prévia. Lista vazia = pode aplicar. */
  conferir(cx: Cx, conteudo: Record<string, unknown>): Promise<Diferenca[]>;
  aplicar(
    cx: Cx,
    conteudo: Record<string, unknown>,
  ): Promise<{ afetados: number; mensagem: string }>;
  /** Monta de novo a partir da entrada guardada. `null` = não sobrou nada a fazer. */
  preparar(cx: Cx, entrada: Record<string, unknown>): Promise<Preparada | null>;
}

export interface CartaoV1 {
  v: 1;
  previaId: string;
  conversaId: string | null;
  turnoId: string;
  ferramenta: FerramentaComCartao;
  ato: TipoDeAto;
  titulo: string;
  resumo: string;
  irreversivel: boolean;
  avisos: string[];
  impedimento: string | null;
  colunas: Coluna[];
  itens: { amostra: Exibicao["linhas"]; total: number };
  nivelExigido: "operador" | "gerencia" | "master";
  podeConfirmar: boolean;
  motivoSemPermissao: string | null;
  expiraEm: string;
  hash: string;
  estado: EstadoDaPrevia;
}

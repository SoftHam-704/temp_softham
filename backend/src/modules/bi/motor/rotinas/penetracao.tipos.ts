/**
 * Contrato da PENETRAÇÃO cliente × curva ABC e da lista "Não compra" (F2, só dado). Arquivo próprio: `tipos.ts` não muda.
 * A UI (F3) consome estes tipos; nada de layout aqui.
 */
import type { Dia } from "../descobertas/tempo";
import type { Escopo } from "./escopo";
import type { Janelas } from "./periodo";
import type { AplicacaoDoCartao } from "./tipos";

/** Só A e B entram na penetração (sem classe D; C não conta). */
export type ClasseDePenetracao = "A" | "B";

/** Uma linha da matriz do banco: cliente × classe, já agregada no servidor. */
export interface LinhaBrutaDePenetracao {
  clienteId: number;
  cliente: string;
  classe: ClasseDePenetracao;
  /** SKUs da classe nas indústrias que o cliente comprou no recorte. */
  universo: number;
  /** Desses, quantos o cliente comprou no mesmo recorte. */
  comprados: number;
  /** Faturamento do cliente no recorte (Σ valor nas indústrias ativas); o mesmo nas linhas A e B do cliente. */
  faturamento: number;
}

/** Penetração de um cliente numa classe (0..100). */
export interface PenetracaoDoCliente extends LinhaBrutaDePenetracao {
  pct: number;
}

/** Penetração da carteira numa classe. */
export interface ResumoDePenetracao {
  classe: ClasseDePenetracao;
  /** Clientes com universo > 0 na classe. */
  clientes: number;
  universo: number;
  comprados: number;
  /** Σ comprados ÷ Σ universos (0..100); null sem universo. */
  pctCarteira: number | null;
  /** Média simples das penetrações dos clientes (0..100); null sem cliente. */
  mediaDosClientes: number | null;
  /** Mediana das penetrações dos clientes (0..100); null sem cliente. */
  mediana: number | null;
}

export interface Penetracao {
  /** Todos os clientes (cliente_ativo) com universo > 0, por cliente e classe. */
  linhas: PenetracaoDoCliente[];
  resumo: ResumoDePenetracao[];
  /** Clientes distintos na matriz. */
  clientes: number;
  /** O recorte da curva e da compra, por extenso ("Nov/2025 a Out/2026"). */
  rotuloPeriodo: string;
  avisos: string[];
  aplicacao: AplicacaoDoCartao;
}

/** Um item A/B de uma indústria que o cliente compra e não leva. */
export interface LinhaDeNaoCompra {
  industriaId: number;
  industria: string;
  codigo: string;
  produto: string;
  classe: ClasseDePenetracao;
  /** Valor do item na curva da indústria (soma do recorte, todos os clientes). */
  valor: number;
  /** Posição na curva da indústria (1 = maior) e % acumulado até o item, inclusive. */
  posicao: number;
  acumuladoPct: number;
}

export interface NaoCompra {
  clienteId: number;
  linhas: LinhaDeNaoCompra[];
  /** Havia mais itens que o limite: a lista foi cortada nos de maior valor. */
  cortou: boolean;
  limite: number;
  rotuloPeriodo: string;
  avisos: string[];
  aplicacao: AplicacaoDoCartao;
}

/** O que as server functions devolvem (mesmo molde das rotinas). */
export type RespostaPenetracao =
  | { dadosReais: false }
  | { dadosReais: true; ok: false; erro: string }
  | { dadosReais: true; ok: true; penetracao: Penetracao };
export type RespostaNaoCompra =
  | { dadosReais: false }
  | { dadosReais: true; ok: false; erro: string }
  | { dadosReais: true; ok: true; naoCompra: NaoCompra };

/** Item vendido (uma linha por cliente × SKU já filtrada pelo recorte): entrada do cálculo de referência em JS. */
export interface VendaDeItem {
  clienteId: number;
  cliente: string;
  clienteAtivo: boolean;
  industriaId: number;
  codigo: string;
  valor: number;
  /** A linha passa nos filtros que recortam só as linhas (cliente/rede/UF/vendedor). */
  sel: boolean;
}

export interface FonteDePenetracao {
  contexto(): Promise<{ ultimoDia: Dia | null; hoje: Dia | null }>;
  penetracao(j: Janelas, esc: Escopo): Promise<LinhaBrutaDePenetracao[]>;
  /** Pede `limite + 1` linhas ao banco; quem monta decide se cortou. */
  naoCompra(j: Janelas, esc: Escopo, clienteId: number): Promise<LinhaDeNaoCompra[]>;
}

/**
 * Os formatos que o servidor devolve em `/bi/painel/*` (os mesmos que as server functions do repone-bi devolviam).
 * Só tipos: o servidor é quem manda (`backend/src/modules/bi/painel/`).
 */
import type { Descoberta } from "../engine/types";
import type { ChartResult, Futuros } from "../chart/run";
import type { RotulosDoFiltro, ItemDeOpcao } from "../filtros/consultas";
import type { ResumoDaAba, Rotina } from "../rotinas/tipos";

export type SemDadosReais = { dadosReais: false };
export type Falha = { dadosReais: true; ok: false; erro: string };

export type RespostaResumo =
  SemDadosReais | Falha | { dadosReais: true; ok: true; abas: ResumoDaAba[] };
export type RespostaRotina = SemDadosReais | Falha | { dadosReais: true; ok: true; rotina: Rotina };

export type RespostaOpcoesDoFiltro =
  SemDadosReais | Falha | { dadosReais: true; ok: true; itens: ItemDeOpcao[]; truncado: boolean };
export type RespostaRotulos =
  SemDadosReais | Falha | { dadosReais: true; ok: true; rotulos: RotulosDoFiltro };

export interface ContextoDoDadoReal {
  min: number;
  max: number;
  ultimoDia?: string;
  futuros?: Futuros;
  fonteDosDados?: "resumo" | "view";
  atualizadoEm?: string;
  idadeMin?: number;
}
export type RespostaContexto =
  SemDadosReais | Falha | ({ dadosReais: true; ok: true } & ContextoDoDadoReal);

export interface OpcoesReais {
  industrias: string[];
  ufs: string[];
  clientes: Array<{ cod: number; nome: string }>;
}
export type RespostaOpcoes = SemDadosReais | Falha | ({ dadosReais: true; ok: true } & OpcoesReais);

export type RespostaGrafico =
  | SemDadosReais
  | Falha
  | { dadosReais: true; ok: false; erro: string; erros: string[] }
  | { dadosReais: true; ok: true; resultado: ChartResult };

export interface SaidaDasDescobertas {
  descobertas: Descoberta[];
  explorar: Descoberta[];
}

/** O que `/bi/painel/capacidades` devolve: o que a empresa pode ver agora, em frases de produto. */
export interface Capacidades {
  ligado: true;
  disponivel: boolean;
  recursos: {
    vendas: boolean;
    resumos: boolean;
    metas: boolean;
    contato: boolean;
    configuracao: boolean;
  };
  avisos: string[];
}

import { api } from "@/lib/api";
import type { OrdemImpressao } from "./modelosImpressao";

/* ============================================================
   IMPRESSÃO DO PEDIDO no navegador (raspa R2, item 4): o servidor monta a «folha» dos modelos 13/1 do V1 e os dados do Excel
   (`GET /orders/:pedido/:industria/impressao`, `backend/src/modules/orders/documento/impressaoV1.ts`), TUDO texto pronto;
   a tela só desenha. Tipos = espelho do servidor.
   ============================================================ */

export interface CampoFolha {
  rotulo: string;
  valor: string;
  peso?: number;
  vermelho?: boolean;
  rotuloVermelho?: boolean;
  forte?: boolean;
  sublinhado?: boolean;
  azul?: boolean;
}

export interface ColunaFolha {
  id: string;
  titulo: string;
  alinhar: "left" | "right" | "center";
  largura: number | null;
  codigo?: boolean;
}

export interface GrupoFolha {
  categoria: string | null;
  descontos: string;
  grupo: string | null;
  linhas: {
    celulas: string[];
    sublinha: { compl: string; orig: string; aplicacao: string } | null;
  }[];
  subtotal: string[];
}

export interface FolhaDoPedido {
  modelo: number;
  orientacao: "paisagem" | "retrato";
  titulo: string;
  numero: string;
  gerado_em: string;
  cabecalho: {
    nome: string;
    linhas: string[];
    logo_rep: string | null;
    logo_industria: string | null;
  };
  barra: CampoFolha[][];
  cliente: { titulo: string; linhas: CampoFolha[][] };
  cobranca: { titulo: string; linhas: CampoFolha[][] } | null;
  transportadora: { titulo: string; linhas: CampoFolha[][] };
  observacoes: { titulo: string; pedido_industria: string | null; texto: string };
  colunas: ColunaFolha[];
  grupos: GrupoFolha[];
  totais: CampoFolha[];
  totais_qtd: CampoFolha[];
  vendedor: string | null;
}

export type LinhaExcelDoPedido =
  | { tipo: "categoria"; texto: string; fechado: boolean }
  | { tipo: "grupo"; texto: string }
  | {
      tipo: "item";
      codigo: string;
      descricao: string;
      complemento: string;
      cod_original: string;
      qtd: string;
      bruto: string;
      liquido: string;
      total_liquido: string;
      ipi_pct: string;
      unit_com_ipi: string;
      total_com_ipi: string;
      st_pct: string;
      unit_com_imp: string;
    };

export interface ExcelDoPedido {
  arquivo: string;
  cabecalho: {
    pedido: string;
    oc: string;
    data: string;
    cliente: string;
    endereco: string;
    cidade_uf: string;
    cep: string;
    cnpj: string;
    inscricao: string;
    telefone: string;
    descontos: string;
    condicoes: string;
    transportadora: string;
    frete: string;
  };
  linhas: LinhaExcelDoPedido[];
  totais: { qtd: string; total_liquido: string; total_final: string };
  observacao: string;
}

export interface ImpressaoDoPedido {
  folha: FolhaDoPedido;
  excel: ExcelDoPedido;
  avisos: { codigo: string; mensagem: string }[];
}

export interface OpcoesDeImpressao {
  modelo: number;
  ordem: OrdemImpressao;
  separar: boolean;
}

/** Os parâmetros da rota (puro). */
export function paramsDaImpressao(o: OpcoesDeImpressao): Record<string, string> {
  return { modelo: String(o.modelo), ordem: o.ordem, separar: o.separar ? "S" : "N" };
}

export async function lerImpressao(
  pedido: string,
  industria: number,
  o: OpcoesDeImpressao,
): Promise<ImpressaoDoPedido> {
  const r = await api.get(`/orders/${encodeURIComponent(pedido)}/${industria}/impressao`, {
    params: paramsDaImpressao(o),
  });
  return r.data?.data as ImpressaoDoPedido;
}

/** Texto de erro do servidor (`mensagem`), ou o genérico. */
export function mensagemDaImpressao(e: unknown): string {
  const m = (e as { response?: { data?: { mensagem?: unknown } } })?.response?.data?.mensagem;
  return typeof m === "string" && m ? m : "Não foi possível montar a impressão agora.";
}

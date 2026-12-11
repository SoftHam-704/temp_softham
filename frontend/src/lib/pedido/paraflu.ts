import { api } from "@/lib/api";
import { listarIndustrias } from "./api";

/**
 * PARAFLU — a carga de faturamento do portal (porte FIEL do V1, 01/12/2026; LAG). O arquivo .xlsx/.xls vai no CORPO
 * (`application/octet-stream`); o servidor lê, agrupa por nota e (na importação) grava. A tela só mostra o que o servidor devolve.
 */

export type NotaDaPrevia = {
  documento: string;
  cnpj: string;
  pedidoCompra: string;
  periodo: string;
  dataPrevista: string | null;
  periodoValido: boolean;
  totalFat: number;
  qtdItens: number;
};
export interface PreviaDoParaflu {
  data: NotaDaPrevia[];
  totalRows: number;
  totalNFes: number;
  semPeriodo: number;
  /** soma do faturado de todas as notas, calculada pelo servidor (a tela não faz conta) */
  totalFaturado: number;
}
export interface ResultadoDoParaflu {
  success: boolean;
  message: string;
  inserted?: number;
  updated?: number;
  totalNFes?: number;
  errors?: { nfe: string; error: string }[];
}

export const MAX_BYTES_PARAFLU = 15 * 1024 * 1024;
export const EXTENSOES_PARAFLU = [".xlsx", ".xls"];

/** O arquivo serve (extensão e tamanho, as travas do V1)? Texto pronto quando não. */
export function validarArquivoParaflu(nome: string, bytes: number): string | null {
  const ext = nome.slice(nome.lastIndexOf(".")).toLowerCase();
  if (!EXTENSOES_PARAFLU.includes(ext))
    return "Arquivo inválido: envie a planilha .xlsx/.xls exportada do portal PARAFLU.";
  if (bytes > MAX_BYTES_PARAFLU)
    return "Arquivo muito grande (máx. 15 MB). Exporte um intervalo menor no portal PARAFLU e importe em partes.";
  return null;
}

const mensagemDe = (e: unknown, padrao: string): string =>
  (e as { response?: { data?: { message?: unknown } } })?.response?.data?.message &&
  typeof (e as { response: { data: { message: unknown } } }).response.data.message === "string"
    ? (e as { response: { data: { message: string } } }).response.data.message
    : padrao;

const cabecalho = { headers: { "Content-Type": "application/octet-stream" } };

export async function previaDoParaflu(arquivo: File): Promise<PreviaDoParaflu> {
  try {
    const { data } = await api.post<PreviaDoParaflu & { success: boolean }>(
      "/orders/paraflu/previa",
      arquivo,
      cabecalho,
    );
    return data;
  } catch (e) {
    throw new Error(mensagemDe(e, "Não foi possível ler a planilha agora. Nada foi gravado."));
  }
}

export async function importarParaflu(arquivo: File): Promise<ResultadoDoParaflu> {
  try {
    const { data } = await api.post<ResultadoDoParaflu>(
      "/orders/paraflu/importar",
      arquivo,
      cabecalho,
    );
    return data;
  } catch (e) {
    throw new Error(mensagemDe(e, "Não foi possível importar agora."));
  }
}

/** A indústria PARAFLU existe neste cadastro? Liga ou não o botão (o V1 mostrava a marca só com a indústria no portfólio). */
export async function temIndustriaParaflu(): Promise<boolean> {
  try {
    const inds = await listarIndustrias();
    return inds.some((i) => /PARAFLU/i.test(`${i.for_nomered ?? ""} ${i.for_nome ?? ""}`));
  } catch {
    return false;
  }
}

/** Texto da lista de erros como o V1 exportava («Erros (N)» e uma linha por nota). */
export function linhasDeErros(erros: { nfe: string; error: string }[]): string[] {
  return [`Erros (${erros.length})`, ...erros.map((e) => `${e.nfe}: ${e.error}`)];
}

/** Baixa a lista de erros como planilha (aba «Planilha1», 1ª linha «Erros (N)»), igual à do V1. */
export async function baixarErrosDoParaflu(erros: { nfe: string; error: string }[]): Promise<void> {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Planilha1");
  for (const l of linhasDeErros(erros)) ws.addRow([l]);
  ws.getColumn(1).width = 100;
  const buf = await wb.xlsx.writeBuffer();
  const url = URL.createObjectURL(
    new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = "Erros_Importacao_Paraflu.xlsx";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/* ============================================================
   Importação de tabela de preços por ARQUIVO — lado do navegador (Onda 2, 2.7).
   O servidor interpreta CSV/TXT; a planilha .xlsx é convertida AQUI para o mesmo CSV (exceljs, import dinâmico),
   então existe UM só interpretador. Este arquivo não calcula preço nem decide o que grava: só lê o arquivo,
   monta o CSV e agrupa a prévia que o servidor devolveu para os filtros da tela.
   ============================================================ */

export const EXTENSOES_ACEITAS = [".csv", ".txt", ".tsv", ".xlsx"];
export const LIMITE_BYTES_ARQUIVO = 8 * 1024 * 1024;

export type Situacao =
  "alterado" | "igual" | "novo_na_tabela" | "produto_novo" | "nao_encontrado" | "repetido" | "erro";

export type CampoNum =
  "precobruto" | "precopromo" | "precoespecial" | "ipi" | "st" | "descontoadd" | "prepeso";
export type Precos = Record<CampoNum, number | null>;

export type LinhaPrevia = {
  linha: number;
  codigo: string;
  descricao: string | null;
  situacao: Situacao;
  motivo: string | null;
  proId: number | null;
  atual: Precos | null;
  arquivo: Partial<Record<CampoNum, number | null>>;
  depois: Precos | null;
  mudancas: string[];
  preservados: string[];
};

export type Totais = {
  linhasNoArquivo: number;
  alterados: number;
  novos: number;
  produtosNovos: number;
  novosNaTabela: number;
  iguais: number;
  ignorados: number;
  naoEncontrados: number;
  repetidos: number;
  erros: number;
  gravaveis: number;
};

export type Previa = {
  previaId: string;
  industria: number;
  tabela: string;
  tabelaExiste: boolean;
  colunas: { cabecalho: string; campo: string; rotulo: string }[];
  avisos: string[];
  erros: string[];
  totais: Totais;
  linhas: LinhaPrevia[];
  /** só com a opção «a tabela traz só os itens ativos» */
  soAtivos?: {
    ativosHoje: number;
    aInativar: number;
    aReativar: number;
    suspensosNoArquivo: number;
  };
};

export type FiltroPrevia = "todos" | "alterados" | "novos" | "erros" | "ignorados" | "iguais";

export const ROTULO_SITUACAO: Record<Situacao, string> = {
  alterado: "Alterado",
  igual: "Igual",
  novo_na_tabela: "Novo na tabela",
  produto_novo: "Produto novo",
  nao_encontrado: "Não encontrado",
  repetido: "Repetido",
  erro: "Erro",
};

const DO_FILTRO: Record<Exclude<FiltroPrevia, "todos">, Situacao[]> = {
  alterados: ["alterado"],
  novos: ["produto_novo", "novo_na_tabela"],
  erros: ["erro"],
  ignorados: ["nao_encontrado", "repetido"],
  iguais: ["igual"],
};

export function filtrarPrevia(linhas: LinhaPrevia[], filtro: FiltroPrevia): LinhaPrevia[] {
  if (filtro === "todos") return linhas;
  const ok = new Set(DO_FILTRO[filtro]);
  return linhas.filter((l) => ok.has(l.situacao));
}

export function contagemDoFiltro(t: Totais, filtro: FiltroPrevia): number {
  switch (filtro) {
    case "todos":
      return t.linhasNoArquivo;
    case "alterados":
      return t.alterados;
    case "novos":
      return t.novos;
    case "erros":
      return t.erros;
    case "ignorados":
      return t.ignorados;
    case "iguais":
      return t.iguais;
  }
}

export function extensaoDe(nome: string): string {
  const i = nome.lastIndexOf(".");
  return i < 0 ? "" : nome.slice(i).toLowerCase();
}

/** UTF-8 primeiro; se o arquivo não for UTF-8 válido (CSV do Excel antigo), lê como Windows-1252. */
export function decodificarTexto(bytes: ArrayBuffer): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

function celulaCsv(v: string): string {
  return /[;"\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

/** Linhas (já em texto) → CSV com `;`. Número chega com ponto decimal (o servidor entende). */
export function linhasParaCsv(linhas: string[][]): string {
  return linhas.map((l) => l.map(celulaCsv).join(";")).join("\n");
}

type CelulaExcel = unknown;
export function textoDaCelula(v: CelulaExcel): string {
  if (v === null || v === undefined) return "";
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === "number") return String(v);
  if (typeof v === "object") {
    const o = v as { result?: unknown; text?: unknown; richText?: { text: string }[] };
    if (o.richText) return o.richText.map((p) => p.text).join("");
    if (o.result !== undefined) return textoDaCelula(o.result);
    if (o.text !== undefined) return String(o.text);
    return "";
  }
  return String(v).trim();
}

async function xlsxParaCsv(bytes: ArrayBuffer): Promise<string> {
  const { Workbook } = await import("exceljs");
  const wb = new Workbook();
  await wb.xlsx.load(bytes);
  const ws = wb.worksheets[0];
  if (!ws) return "";
  const linhas: string[][] = [];
  ws.eachRow({ includeEmpty: false }, (row) => {
    const vals = (row.values as CelulaExcel[]).slice(1); // exceljs devolve 1-based
    linhas.push(vals.map(textoDaCelula));
  });
  return linhasParaCsv(linhas);
}

export type ArquivoLido = { nome: string; texto: string };

/** Lê o arquivo escolhido e devolve o texto CSV que o servidor interpreta. Lança Error com mensagem em português. */
export async function lerArquivoDePrecos(file: File): Promise<ArquivoLido> {
  const ext = extensaoDe(file.name);
  if (!EXTENSOES_ACEITAS.includes(ext)) {
    throw new Error(
      `Tipo de arquivo não aceito (${ext || "sem extensão"}). Use .xlsx, .csv, .txt ou .tsv.`,
    );
  }
  if (file.size > LIMITE_BYTES_ARQUIVO) {
    throw new Error("O arquivo passa de 8 MB. Divida em partes menores.");
  }
  const bytes = await file.arrayBuffer();
  const texto = ext === ".xlsx" ? await xlsxParaCsv(bytes) : decodificarTexto(bytes);
  if (!texto.trim()) throw new Error("O arquivo está vazio.");
  return { nome: file.name, texto };
}

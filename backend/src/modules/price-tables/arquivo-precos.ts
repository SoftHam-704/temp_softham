/**
 * Interpretador do ARQUIVO de tabela de preços (Onda 2, item 2.7). Função PURA: texto entra, linhas
 * interpretadas saem — sem banco, sem relógio. Quem compara com o banco é `importar-arquivo.ts`.
 *
 * Formatos aceitos: CSV/TXT/TSV (separador `;`, `,`, tab ou `|`, descoberto na linha de cabeçalho). A planilha
 * `.xlsx` é lida pelo NAVEGADOR (exceljs, já no front) e chega aqui como o mesmo CSV — o servidor tem UM só
 * interpretador e não ganha dependência nova.
 *
 * Leis (CLAUDE.md, regra 6 "EM BRANCO PRESERVA"): célula vazia = "não informado" (`undefined`), nunca zero;
 * só o CÓDIGO é obrigatório. Valor que não é número NÃO vira zero calado: a linha vira erro com motivo.
 */

export const LIMITE_LINHAS_ARQUIVO = 20_000;
export const LIMITE_CARACTERES_ARQUIVO = 8_000_000;

export type CampoArquivo =
  | "codigo"
  | "descricao"
  | "codigooriginal"
  | "ncm"
  | "codbarras"
  | "precobruto"
  | "precopromo"
  | "precoespecial"
  | "ipi"
  | "st"
  | "descontoadd"
  | "prepeso";

export type CampoNumerico =
  | "precobruto"
  | "precopromo"
  | "precoespecial"
  | "ipi"
  | "st"
  | "descontoadd"
  | "prepeso";

export const CAMPOS_NUMERICOS: CampoNumerico[] = [
  "precobruto",
  "precopromo",
  "precoespecial",
  "ipi",
  "st",
  "descontoadd",
  "prepeso",
];

export const ROTULO_CAMPO: Record<CampoArquivo, string> = {
  codigo: "Código",
  descricao: "Descrição",
  codigooriginal: "Código original",
  ncm: "NCM",
  codbarras: "Código de barras",
  precobruto: "Preço bruto",
  precopromo: "Preço promoção",
  precoespecial: "Preço especial",
  ipi: "IPI %",
  st: "ST %",
  descontoadd: "Desconto ADD %",
  prepeso: "Preço por peso",
};

/** Cabeçalho normalizado (MAIÚSCULAS, sem acento, só letras/dígitos) → campo. */
const APELIDOS: Record<CampoArquivo, string[]> = {
  codigo: [
    "CODIGO",
    "COD",
    "CODPROD",
    "CODPRODUTO",
    "CODIGODOPRODUTO",
    "CODIGOPRODUTO",
    "REFERENCIA",
    "REF",
    "SKU",
  ],
  descricao: [
    "DESCRICAO",
    "NOME",
    "NOMEPRODUTO",
    "NOMEDOPRODUTO",
    "DESCRICAODOPRODUTO",
    "DESCRICAOPRODUTO",
  ],
  codigooriginal: [
    "CODIGOORIGINAL",
    "CODORIGINAL",
    "CODFABRICANTE",
    "CODIGOFABRICANTE",
    "CODIGOORIG",
  ],
  ncm: ["NCM"],
  codbarras: [
    "CODBARRAS",
    "CODIGODEBARRAS",
    "CODIGOBARRAS",
    "EAN",
    "EAN13",
    "GTIN",
  ],
  precobruto: [
    "PRECOBRUTO",
    "BRUTO",
    "PRECO",
    "PRECOTABELA",
    "PRECOLISTA",
    "VALOR",
    "PRECOUNITARIO",
  ],
  precopromo: [
    "PRECOPROMO",
    "PROMO",
    "PROMOCAO",
    "PRECOPROMOCAO",
    "PRECOPROMOCIONAL",
    "PRECOLIQUIDO",
    "LIQUIDO",
  ],
  precoespecial: ["PRECOESPECIAL", "ESPECIAL"],
  ipi: ["IPI", "PERCIPI", "ALIQIPI"],
  st: ["ST", "ICMSST", "PERCST", "ALIQST", "SUBSTITUICAOTRIBUTARIA"],
  descontoadd: ["DESCONTOADD", "DESCADD", "ADD", "DESCONTOADICIONAL"],
  prepeso: ["PREPESO", "PRECOPESO", "PRECOKG", "PRECOPORKG"],
};

const POR_APELIDO = new Map<string, CampoArquivo>();
for (const [campo, lista] of Object.entries(APELIDOS)) {
  for (const a of lista) POR_APELIDO.set(a, campo as CampoArquivo);
}

export function normalizarCabecalho(s: string): string {
  return s
    .toUpperCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^A-Z0-9]/g, "");
}

export interface LinhaArquivo {
  /** Linha no arquivo (1 = cabeçalho; a primeira de dados é a 2) — é o número que o REP vê na planilha. */
  linha: number;
  codigo: string;
  /** Campos de texto informados (vazio fica de fora). */
  texto: Partial<
    Record<"descricao" | "codigooriginal" | "ncm" | "codbarras", string>
  >;
  /** Campos numéricos informados e válidos (vazio fica de fora; 0 é mantido e tratado como "não informado" na gravação). */
  numeros: Partial<Record<CampoNumerico, number>>;
  /** Células preenchidas que não são número válido: a linha não será gravada. */
  invalidos: { campo: CampoArquivo; valor: string }[];
}

export interface ArquivoInterpretado {
  separador: string;
  /** Campos reconhecidos nas colunas, na ordem do arquivo. */
  colunas: { cabecalho: string; campo: CampoArquivo }[];
  /** Colunas do arquivo que o sistema não usa (ignoradas, avisadas). */
  ignoradas: string[];
  linhas: LinhaArquivo[];
  /** Mensagens em português: o que não deu para aproveitar, sem derrubar o arquivo. */
  avisos: string[];
  /** Impedimentos do arquivo inteiro (sem coluna de código, vazio, grande demais). Com algum, `linhas` vem vazio. */
  erros: string[];
}

/** Escolhe o separador pela linha de cabeçalho (cabeçalho não tem decimal, então a vírgula não engana). */
export function detectarSeparador(primeiraLinha: string): string {
  const candidatos = [";", "\t", "|", ","];
  let melhor = ";";
  let max = 0;
  for (const c of candidatos) {
    let n = 0;
    let aspas = false;
    for (const ch of primeiraLinha) {
      if (ch === '"') aspas = !aspas;
      else if (!aspas && ch === c) n++;
    }
    if (n > max) {
      max = n;
      melhor = c;
    }
  }
  return melhor;
}

/** CSV com aspas ("" = aspa literal; quebra de linha dentro de aspas fica na célula). */
export function lerCsv(texto: string, sep: string): string[][] {
  const out: string[][] = [];
  let linha: string[] = [];
  let cel = "";
  let aspas = false;
  for (let i = 0; i < texto.length; i++) {
    const ch = texto[i]!;
    if (aspas) {
      if (ch === '"') {
        if (texto[i + 1] === '"') {
          cel += '"';
          i++;
        } else aspas = false;
      } else cel += ch;
      continue;
    }
    if (ch === '"') aspas = true;
    else if (ch === sep) {
      linha.push(cel);
      cel = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && texto[i + 1] === "\n") i++;
      linha.push(cel);
      out.push(linha);
      linha = [];
      cel = "";
    } else cel += ch;
  }
  if (cel !== "" || linha.length > 0) {
    linha.push(cel);
    out.push(linha);
  }
  return out;
}

/**
 * Número de planilha brasileira. `null` = não é número. Regras (as do V1, `normalizeNumber` do front):
 * `R$` e espaços saem; com vírgula, a VÍRGULA é o decimal e os pontos são milhar ("1.234,56"); sem vírgula,
 * ponto único é decimal ("45.90") e pontos repetidos são milhar ("1.234.567"). `%` final sai (IPI/ST).
 * Negativo não é preço nem alíquota: `null`.
 */
export function lerNumero(bruto: string): number | null {
  let s = bruto
    .trim()
    .replace(/^r\$\s*/i, "")
    .replace(/\s/g, "")
    .replace(/%$/, "");
  if (!s) return null;
  if (s.includes(",")) s = s.replace(/\./g, "").replace(",", ".");
  else if ((s.match(/\./g) ?? []).length > 1) s = s.replace(/\./g, "");
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

export function interpretarArquivo(textoBruto: string): ArquivoInterpretado {
  const vazio = (
    erros: string[],
    extra: Partial<ArquivoInterpretado> = {},
  ): ArquivoInterpretado => ({
    separador: ";",
    colunas: [],
    ignoradas: [],
    linhas: [],
    avisos: [],
    erros,
    ...extra,
  });
  if (typeof textoBruto !== "string" || textoBruto.trim() === "") {
    return vazio(["O arquivo está vazio."]);
  }
  if (textoBruto.length > LIMITE_CARACTERES_ARQUIVO) {
    return vazio([
      "O arquivo é grande demais (limite de 8 MB de texto). Divida em partes.",
    ]);
  }
  const texto = textoBruto.replace(/^﻿/, "");
  const primeira = texto.split(/\r?\n/, 1)[0] ?? "";
  const separador = detectarSeparador(primeira);
  const grade = lerCsv(texto, separador);
  const cab = grade[0] ?? [];

  const colunas: ArquivoInterpretado["colunas"] = [];
  const ignoradas: string[] = [];
  const avisos: string[] = [];
  const idxCampo = new Map<CampoArquivo, number>();
  cab.forEach((c, i) => {
    const nome = c.trim();
    if (!nome) return;
    const campo = POR_APELIDO.get(normalizarCabecalho(nome));
    if (!campo) {
      ignoradas.push(nome);
      return;
    }
    if (idxCampo.has(campo)) {
      avisos.push(
        `A coluna «${nome}» repete «${ROTULO_CAMPO[campo]}»; valeu a primeira.`,
      );
      return;
    }
    idxCampo.set(campo, i);
    colunas.push({ cabecalho: nome, campo });
  });
  if (!idxCampo.has("codigo")) {
    return vazio(
      [
        "Não encontrei a coluna de código do produto. Na primeira linha do arquivo, nomeie a coluna como «Código».",
      ],
      { separador, colunas, ignoradas },
    );
  }
  if (ignoradas.length > 0) {
    avisos.push(
      `Colunas que o sistema não usa e foram ignoradas: ${ignoradas.join(", ")}.`,
    );
  }

  const dados = grade.slice(1).filter((l) => l.some((c) => c.trim() !== ""));
  if (dados.length === 0) {
    return vazio(
      ["O arquivo tem só o cabeçalho, sem nenhuma linha de produto."],
      {
        separador,
        colunas,
        ignoradas,
      },
    );
  }
  if (dados.length > LIMITE_LINHAS_ARQUIVO) {
    return vazio(
      [
        `O arquivo tem ${dados.length} linhas; o limite é ${LIMITE_LINHAS_ARQUIVO}. Divida em partes.`,
      ],
      { separador, colunas, ignoradas },
    );
  }

  const linhas: LinhaArquivo[] = [];
  grade.slice(1).forEach((cels, k) => {
    if (!cels.some((c) => c.trim() !== "")) return;
    const pega = (c: CampoArquivo) => {
      const i = idxCampo.get(c);
      return i === undefined ? "" : (cels[i] ?? "").trim();
    };
    const l: LinhaArquivo = {
      linha: k + 2,
      codigo: pega("codigo"),
      texto: {},
      numeros: {},
      invalidos: [],
    };
    for (const c of [
      "descricao",
      "codigooriginal",
      "ncm",
      "codbarras",
    ] as const) {
      const v = pega(c);
      if (v) l.texto[c] = v;
    }
    for (const c of CAMPOS_NUMERICOS) {
      const v = pega(c);
      if (!v) continue;
      const n = lerNumero(v);
      if (n === null) l.invalidos.push({ campo: c, valor: v });
      else l.numeros[c] = n;
    }
    linhas.push(l);
  });

  return { separador, colunas, ignoradas, linhas, avisos, erros: [] };
}

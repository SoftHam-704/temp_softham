/* ============================================================
   «IMPORTAR PARA O PEDIDO» — LEITORES do navegador (Onda R4 B2; plano `war-games/inventario-v2-100/R4-PLANO.md` §2.3).
   Colar colunas (o XMS do V1), TXT/CSV, planilha .xlsx e XML de NF-e viram LINHAS cruas `{ codigo, quantidade, descricao?,
   preco? }`, na ordem do arquivo. Quem LÊ a quantidade e casa o código é o SERVIDOR (`POST /orders/importar/casar`): aqui
   nada vira número. Texto vai como texto (o servidor decide vírgula/ponto e devolve o erro da linha); número de planilha vai
   como o número que a planilha guarda (o exceljs já entrega número). Linha em branco some; cabeçalho só some quando é
   RECONHECIDO (código + quantidade); qualquer outra linha vai ao servidor, que diz o que há de errado nela.
   Estranhezas do V1 que NÃO entram (`V1f/modules/pedidos/pages/ImportModals.tsx`): quantidade vazia virava 1 (`|| 1`);
   vírgula era separador de coluna no TXT («1,5» virava 1 e preço 5); caixa (CX) do XML era multiplicada pela embalagem
   no navegador (aqui a quantidade vai como está, com aviso); IPI/ST do XML sobrepunham o motor (aqui não vão).
   ============================================================ */

/** Teto do servidor (`LIMITE_LINHAS_DO_IMPORTAR`): o maior pedido medido tem 975 linhas (ensaio) e 718 (R.O). */
export const LIMITE_LINHAS_DO_IMPORTAR = 1000;
export const LIMITE_BYTES_DO_IMPORTAR = 8 * 1024 * 1024;
export const EXTENSOES_DO_IMPORTAR = [".txt", ".csv", ".tsv", ".xlsx", ".xml"];

/** Uma célula como o arquivo a guarda: texto, número nativo da planilha ou vazia. */
export type Celula = string | number | null;

export interface LinhaDoArquivo {
  /** linha no arquivo / na colagem (1 = primeira), para o REP achar a linha de origem */
  origem: number;
  codigo: string;
  /** texto como veio (o servidor lê) ou o número que a planilha guarda; `null` = vazia */
  quantidade: Celula;
  descricao?: string;
  preco?: Celula;
}

export interface DadosDaNfe {
  numero: string;
  emitente: { documento: string; nome: string };
  destinatario: { documento: string; nome: string };
}

export interface LeituraDoArquivo {
  formato: "colado" | "texto" | "planilha" | "xml";
  linhas: LinhaDoArquivo[];
  /** como as colunas foram lidas, em palavras do REP («A código · B quantidade») */
  colunas: string;
  avisos: string[];
  nfe?: DadosDaNfe;
}

/** Erro de LEITURA do arquivo (antes do servidor): mensagem em português para a tela. */
export class ErroDeLeitura extends Error {}

/* ================================ colunas ================================ */

type Campo = "codigo" | "descricao" | "quantidade" | "preco";
type Mapa = Partial<Record<Campo, number>>;

const ROTULO: Record<Campo, string> = {
  codigo: "código",
  descricao: "descrição",
  quantidade: "quantidade",
  preco: "preço",
};

/** Nomes de cabeçalho reconhecidos (sem acento, só letras). «produto» é descrição: o código tem nome próprio. */
const NOMES: Record<Campo, string[]> = {
  codigo: [
    "cod",
    "codigo",
    "codprod",
    "codproduto",
    "codigoproduto",
    "codigodoproduto",
    "referencia",
    "ref",
    "sku",
    "cprod",
  ],
  descricao: ["descricao", "desc", "produto", "nome", "xprod", "complemento", "descricaodoproduto"],
  quantidade: ["qtd", "qtde", "qde", "quant", "quantidade", "qcom", "qt"],
  preco: [
    "preco",
    "valor",
    "vlr",
    "unitario",
    "precounitario",
    "precounit",
    "valorunitario",
    "vlrunit",
    "vlrunitario",
    "vuncom",
  ],
};

const chaveDoNome = (c: Celula): string =>
  typeof c === "string"
    ? c
        .normalize("NFD")
        .replace(/[̀-ͯ]/g, "")
        .toLowerCase()
        .replace(/[^a-z]/g, "")
    : "";

/** A linha é um cabeçalho reconhecido? Só quando acha código E quantidade (senão vai ao servidor como linha). */
export function cabecalhoReconhecido(celulas: Celula[]): Mapa | null {
  const mapa: Mapa = {};
  celulas.forEach((c, i) => {
    const k = chaveDoNome(c);
    if (!k) return;
    for (const campo of Object.keys(NOMES) as Campo[]) {
      if (mapa[campo] === undefined && NOMES[campo].includes(k)) {
        mapa[campo] = i;
        return;
      }
    }
  });
  return mapa.codigo !== undefined && mapa.quantidade !== undefined ? mapa : null;
}

const vazia = (c: Celula | undefined): boolean =>
  c === null || c === undefined || (typeof c === "string" && c.trim() === "");

/** Parece número (dígitos, ponto, vírgula)? Só decide a ORDEM das colunas sem cabeçalho; nunca converte. */
const pareceNumero = (c: Celula | undefined): boolean =>
  typeof c === "number" || (typeof c === "string" && /^\s*[\d.,]+\s*$/.test(c));

/**
 * Sem cabeçalho reconhecido, a ordem é posicional: código | quantidade | preço (o TXT do V1), ou código | descrição |
 * quantidade | preço (o XMS do V1 e a planilha comum) quando a 2ª coluna é TEXTO na maioria das linhas.
 */
function mapaPosicional(linhas: Celula[][]): Mapa {
  const segunda = linhas.map((l) => l[1]).filter((c) => !vazia(c));
  const texto = segunda.filter((c) => !pareceNumero(c)).length;
  const comDescricao = segunda.length > 0 && texto * 2 > segunda.length;
  return comDescricao
    ? { codigo: 0, descricao: 1, quantidade: 2, preco: 3 }
    : { codigo: 0, quantidade: 1, preco: 2 };
}

const LETRAS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
export function textoDoMapa(m: Mapa): string {
  return (Object.keys(ROTULO) as Campo[])
    .filter((c) => m[c] !== undefined)
    .sort((a, b) => m[a]! - m[b]!)
    .map((c) => `${LETRAS[m[c]!] ?? `col. ${m[c]! + 1}`} ${ROTULO[c]}`)
    .join(" · ");
}

const textoDe = (c: Celula | undefined): string =>
  c === null || c === undefined ? "" : typeof c === "number" ? String(c) : c.trim();

const celulaDe = (c: Celula | undefined): Celula => {
  if (c === null || c === undefined) return null;
  if (typeof c === "number") return c;
  const t = c.trim();
  return t === "" ? null : t;
};

/** Matriz (linha do arquivo + células) → linhas do funil. Linha toda em branco some; o resto vai ao servidor. */
export function linhasDaMatriz(matriz: { origem: number; celulas: Celula[] }[]): {
  linhas: LinhaDoArquivo[];
  colunas: string;
  cabecalho: boolean;
} {
  const cheias = matriz.filter((l) => l.celulas.some((c) => !vazia(c)));
  if (cheias.length === 0) return { linhas: [], colunas: "", cabecalho: false };
  const cab = cabecalhoReconhecido(cheias[0]!.celulas);
  const dados = cab ? cheias.slice(1) : cheias;
  const mapa = cab ?? mapaPosicional(dados.map((l) => l.celulas));
  const linhas = dados.map(({ origem, celulas }): LinhaDoArquivo => {
    const pega = (c: Campo) => (mapa[c] === undefined ? undefined : celulas[mapa[c]!]);
    const l: LinhaDoArquivo = {
      origem,
      codigo: textoDe(pega("codigo")),
      quantidade: celulaDe(pega("quantidade")),
    };
    const d = textoDe(pega("descricao"));
    if (d) l.descricao = d;
    const p = celulaDe(pega("preco"));
    if (p !== null) l.preco = p;
    return l;
  });
  return { linhas, colunas: textoDoMapa(mapa), cabecalho: cab !== null };
}

/* ================================ texto (colar / TXT / CSV) ================================ */

/** Separa uma linha de CSV respeitando aspas (`"a;b"` é uma célula; `""` dentro de aspas = uma aspa). */
function separar(linha: string, sep: string): string[] {
  const out: string[] = [];
  let atual = "";
  let aspas = false;
  for (let i = 0; i < linha.length; i++) {
    const ch = linha[i]!;
    if (aspas) {
      if (ch === '"' && linha[i + 1] === '"') {
        atual += '"';
        i++;
      } else if (ch === '"') aspas = false;
      else atual += ch;
    } else if (ch === '"' && atual.trim() === "") {
      aspas = true;
      atual = "";
    } else if (ch === sep) {
      out.push(atual);
      atual = "";
    } else atual += ch;
  }
  out.push(atual);
  return out;
}

const semAspas = (l: string) => l.replace(/"([^"]|"")*"/g, "");

/**
 * Separador do arquivo: TAB (cópia do Excel) → `;` (CSV do Brasil) → `,` só quando nenhuma linha tem espaço fora de aspas
 * (CSV «ABC,10»; a vírgula é o decimal do pt-BR, então «ABC 1,5» NUNCA é cortado na vírgula — o V1 cortava) → espaços.
 */
export function separadorDoTexto(linhas: string[]): "\t" | ";" | "," | " " {
  const cheias = linhas.filter((l) => l.trim() !== "");
  if (cheias.some((l) => l.includes("\t"))) return "\t";
  if (cheias.some((l) => semAspas(l).includes(";"))) return ";";
  if (cheias.some((l) => l.includes(",")) && cheias.every((l) => !/\s/.test(semAspas(l).trim())))
    return ",";
  return " ";
}

/** Formato PP2 do V1 (largura fixa, `TxtModal`): código 4–31, quantidade 33–42. O preço (casas implícitas) não é lido. */
function linhasDoPp2(linhas: string[]): LinhaDoArquivo[] {
  const out: LinhaDoArquivo[] = [];
  linhas.forEach((l, i) => {
    if (!l.startsWith("PP2")) return;
    const codigo = l.substring(3, 31).trim();
    const q = l.substring(32, 42).trim();
    if (!codigo && !q) return;
    out.push({ origem: i + 1, codigo, quantidade: q === "" ? null : q });
  });
  return out;
}

/** Texto de TXT/CSV/TSV (ou um bloco colado de planilha) → linhas. */
export function lerTexto(texto: string): LeituraDoArquivo {
  const brutas = texto.replace(/^\uFEFF/, "").split(/\r?\n/);
  if (brutas.some((l) => l.startsWith("PP2"))) {
    return {
      formato: "texto",
      linhas: linhasDoPp2(brutas),
      colunas: "formato PP2 (largura fixa): código e quantidade",
      avisos: ["Formato PP2: o preço do arquivo não é lido (quem dá o preço é a política)."],
    };
  }
  const sep = separadorDoTexto(brutas);
  const matriz = brutas.map((l, i) => ({
    origem: i + 1,
    celulas:
      sep === " "
        ? l.trim() === ""
          ? []
          : l.trim().split(/\s+/)
        : separar(l, sep).map((c) => c.trim()),
  }));
  const r = linhasDaMatriz(matriz);
  return {
    formato: "texto",
    linhas: r.linhas,
    colunas: r.colunas,
    avisos: r.cabecalho ? ["A 1ª linha é cabeçalho: foi usada para achar as colunas."] : [],
  };
}

/**
 * «Colar colunas» (o XMS do V1): uma caixa por coluna, alinhadas pela linha. Linha com as 4 caixas vazias some; o resto vai
 * ao servidor (código sem quantidade = erro da linha, nunca «1»). Se o REP colar o BLOCO da planilha (com TAB) na caixa de
 * código e deixar as outras vazias, o bloco é lido como texto.
 */
export function lerColado(c: {
  codigos: string;
  descricoes?: string;
  quantidades: string;
  precos?: string;
}): LeituraDoArquivo {
  const outras = [c.descricoes ?? "", c.quantidades, c.precos ?? ""];
  if (c.codigos.includes("\t") && outras.every((o) => o.trim() === "")) {
    return { ...lerTexto(c.codigos), formato: "colado" };
  }
  const col = (t: string) => t.replace(/\r/g, "").split("\n");
  const cods = col(c.codigos);
  const descs = col(c.descricoes ?? "");
  const qtds = col(c.quantidades);
  const precos = col(c.precos ?? "");
  const n = Math.max(cods.length, descs.length, qtds.length, precos.length);
  const linhas: LinhaDoArquivo[] = [];
  for (let i = 0; i < n; i++) {
    const codigo = (cods[i] ?? "").trim();
    const d = (descs[i] ?? "").trim();
    const q = (qtds[i] ?? "").trim();
    const p = (precos[i] ?? "").trim();
    if (!codigo && !d && !q && !p) continue;
    const l: LinhaDoArquivo = { origem: i + 1, codigo, quantidade: q === "" ? null : q };
    if (d) l.descricao = d;
    if (p) l.preco = p;
    linhas.push(l);
  }
  const contar = (a: string[]) => a.filter((x) => x.trim() !== "").length;
  const avisos =
    contar(cods) !== contar(qtds)
      ? [
          `A coluna de código tem ${contar(cods)} linha(s) preenchida(s) e a de quantidade ${contar(qtds)}: confira o alinhamento.`,
        ]
      : [];
  return {
    formato: "colado",
    linhas,
    colunas: "código · descrição · quantidade · preço (caixas)",
    avisos,
  };
}

/* ================================ planilha (.xlsx) ================================ */

/** Célula do exceljs → texto ou o NÚMERO que a planilha guarda (fórmula vale pelo resultado). Nunca converte texto. */
export function celulaDaPlanilha(v: unknown): Celula {
  if (v === null || v === undefined) return null;
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v === "string") return v.trim() === "" ? null : v.trim();
  if (typeof v === "boolean") return String(v);
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === "object") {
    const o = v as { result?: unknown; text?: unknown; richText?: { text: string }[] };
    if (o.richText) return celulaDaPlanilha(o.richText.map((p) => p.text).join(""));
    if (o.result !== undefined) return celulaDaPlanilha(o.result);
    if (o.text !== undefined) return celulaDaPlanilha(String(o.text));
  }
  return null;
}

/** Linhas da 1ª aba (`row.values` do exceljs é base 1) → leitura. */
export function lerPlanilha(linhas: { numero: number; valores: unknown[] }[]): LeituraDoArquivo {
  const r = linhasDaMatriz(
    linhas.map((l) => ({ origem: l.numero, celulas: l.valores.slice(1).map(celulaDaPlanilha) })),
  );
  return {
    formato: "planilha",
    linhas: r.linhas,
    colunas: r.colunas,
    avisos: r.cabecalho ? ["A 1ª linha é cabeçalho: foi usada para achar as colunas."] : [],
  };
}

async function linhasDoXlsx(bytes: ArrayBuffer): Promise<{ numero: number; valores: unknown[] }[]> {
  const { Workbook } = await import("exceljs");
  const wb = new Workbook();
  await wb.xlsx.load(bytes);
  const ws = wb.worksheets[0];
  if (!ws) return [];
  const out: { numero: number; valores: unknown[] }[] = [];
  ws.eachRow({ includeEmpty: false }, (row) => {
    out.push({ numero: row.number, valores: row.values as unknown[] });
  });
  return out;
}

/* ================================ XML de NF-e ================================ */

const ENTIDADES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const decodificar = (t: string): string =>
  t
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_, e: string) =>
      e[0] === "#"
        ? String.fromCodePoint(
            e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10),
          )
        : (ENTIDADES[e.toLowerCase()] ?? _),
    )
    .trim();

/** Conteúdo da 1ª tag `<nome>` (com ou sem prefixo de namespace) dentro de `xml`. */
function tag(xml: string, nome: string): string {
  const m = new RegExp(`<(?:\\w+:)?${nome}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:\\w+:)?${nome}>`).exec(
    xml,
  );
  return m ? decodificar(m[1]!) : "";
}
function blocos(xml: string, nome: string): string[] {
  const re = new RegExp(`<(?:\\w+:)?${nome}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:\\w+:)?${nome}>`, "g");
  return [...xml.matchAll(re)].map((m) => m[1]!);
}

/**
 * Decimal do XML (o esquema da NF-e escreve «10.0000», ponto decimal) → texto pt-BR («10», «2,5»), SÓ reescrevendo o
 * texto: zeros à direita da fração saem e o ponto vira vírgula. Nada é convertido para número aqui; o servidor lê
 * (e recusa casas demais com o motivo). Fora do formato do esquema, vai como veio (o servidor diz o erro).
 */
export function decimalDoXml(t: string): string {
  const m = /^(\d+)\.(\d+)$/.exec(t.trim());
  if (!m) return t.trim();
  const frac = m[2]!.replace(/0+$/, "");
  return frac === "" ? m[1]! : `${m[1]},${frac}`;
}

const ehGtin = (e: string) => e !== "" && !/^SEM\s*GTIN$/i.test(e) && !/^0+$/.test(e);

/** XML de NF-e (`det/prod`: cProd, xProd, qCom, uCom, vUnCom). Código = cProd; sem cProd, o código de barras. */
export function lerXmlNfe(texto: string): LeituraDoArquivo {
  const xml = texto.replace(/^\uFEFF/, "");
  if (!/<(?:\w+:)?(infNFe|NFe|nfeProc)\b/.test(xml))
    throw new ErroDeLeitura("Este XML não é de NF-e (não tem a tag infNFe).");
  const dets = blocos(xml, "det");
  if (dets.length === 0) throw new ErroDeLeitura("Nenhum item (<det>) encontrado no XML.");
  const emit = blocos(xml, "emit")[0] ?? "";
  const dest = blocos(xml, "dest")[0] ?? "";
  let emCaixa = 0;
  const linhas = dets.map((det, i): LinhaDoArquivo => {
    const prod = blocos(det, "prod")[0] ?? "";
    const cProd = tag(prod, "cProd");
    const ean = tag(prod, "cEAN");
    const uCom = tag(prod, "uCom").toUpperCase();
    const q = tag(prod, "qCom");
    const v = tag(prod, "vUnCom");
    if (uCom.startsWith("CX")) emCaixa++;
    const nome = tag(prod, "xProd");
    const l: LinhaDoArquivo = {
      origem: i + 1,
      codigo: cProd || (ehGtin(ean) ? ean : ""),
      quantidade: q === "" ? null : decimalDoXml(q),
    };
    const d = [nome, uCom ? `(${uCom})` : ""].filter(Boolean).join(" ");
    if (d) l.descricao = d;
    if (v !== "") l.preco = decimalDoXml(v);
    return l;
  });
  const avisos: string[] = [];
  if (emCaixa > 0)
    avisos.push(
      `${emCaixa} item(ns) vendido(s) em caixa (CX) na nota: a quantidade entra como está no XML (não é convertida em unidades).`,
    );
  return {
    formato: "xml",
    linhas,
    colunas: "itens da NF-e: código do produto (cProd) e quantidade (qCom)",
    avisos,
    nfe: {
      numero: tag(xml, "nNF"),
      emitente: { documento: tag(emit, "CNPJ") || tag(emit, "CPF"), nome: tag(emit, "xNome") },
      destinatario: { documento: tag(dest, "CNPJ") || tag(dest, "CPF"), nome: tag(dest, "xNome") },
    },
  };
}

/* ================================ arquivo ================================ */

export function extensaoDoArquivo(nome: string): string {
  const i = nome.lastIndexOf(".");
  return i < 0 ? "" : nome.slice(i).toLowerCase();
}

/** UTF-8 primeiro; se o arquivo não for UTF-8 válido (TXT/CSV do Excel antigo), lê como Windows-1252. */
export function textoDosBytes(bytes: ArrayBuffer): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

/** Lê o arquivo escolhido pelo REP. Lança `ErroDeLeitura` com a mensagem para a tela. */
export async function lerArquivoDoImportar(file: File): Promise<LeituraDoArquivo> {
  const ext = extensaoDoArquivo(file.name);
  if (ext === ".xls")
    throw new ErroDeLeitura(
      "Planilha do Excel antigo (.xls): abra no Excel e salve como .xlsx, ou exporte como CSV.",
    );
  if (!EXTENSOES_DO_IMPORTAR.includes(ext))
    throw new ErroDeLeitura(
      `Tipo de arquivo não aceito (${ext || "sem extensão"}). Use .xlsx, .csv, .txt ou o .xml da NF-e.`,
    );
  if (file.size > LIMITE_BYTES_DO_IMPORTAR)
    throw new ErroDeLeitura("O arquivo passa de 8 MB. Divida em partes menores.");
  const bytes = await file.arrayBuffer();
  let r: LeituraDoArquivo;
  if (ext === ".xlsx") {
    try {
      r = lerPlanilha(await linhasDoXlsx(bytes));
    } catch {
      throw new ErroDeLeitura("Não foi possível abrir a planilha (arquivo .xlsx corrompido?).");
    }
  } else if (ext === ".xml") r = lerXmlNfe(textoDosBytes(bytes));
  else r = lerTexto(textoDosBytes(bytes));
  if (r.linhas.length === 0) throw new ErroDeLeitura("O arquivo não tem nenhuma linha de produto.");
  return r;
}

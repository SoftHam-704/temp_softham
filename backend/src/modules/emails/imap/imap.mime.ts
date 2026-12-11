/**
 * PARSER MIME da Central de E-mails (puro, sem rede). Escrito à mão porque o projeto não admite `mailparser`.
 *
 * ── O que garante ────────────────────────────────────────────────────────────────────────────────────────────────────
 *  • RFC 2047 nos cabeçalhos (`=?charset?B|Q?...?=`), RFC 2231 nos parâmetros (`filename*=utf-8''...`, `*0*`/`*1*`);
 *  • multipart recursivo (mixed/alternative/related), com teto de profundidade e de partes (mensagem hostil não trava);
 *  • Content-Transfer-Encoding base64 / quoted-printable / 7bit / 8bit / binary;
 *  • `texto` é SEMPRE texto puro: a parte text/plain preferida; sem ela, o text/html convertido (script/style/comentário
 *    fora, tags fora, entidades decodificadas). HTML de terceiro nunca chega cru à tela.
 *  • nome de anexo nunca carrega `/ \ \r \n` (nada de caminho); `tamanho` é o de bytes JÁ decodificados.
 *
 * Numeração dos anexos: 0-based, na ordem em que aparecem na mensagem; `analisarMensagem` e `extrairAnexo` usam a MESMA.
 * Charset desconhecido = latin1 (decisão da spec); sem charset declarado tenta UTF-8 estrito e cai em latin1.
 */

/* =================================== charset =================================== */

/** Bytes → texto, pelo charset declarado. `null`/vazio = não declarado (UTF-8 estrito, senão latin1). */
export function decodificarBytes(buf: Buffer, charset: string | null): string {
  const c = (charset ?? "").trim().toLowerCase().replace(/^"|"$/g, "");
  if (c === "") {
    try {
      return new TextDecoder("utf-8", { fatal: true }).decode(buf);
    } catch {
      return buf.toString("latin1");
    }
  }
  if (c === "utf-8" || c === "utf8")
    return new TextDecoder("utf-8").decode(buf);
  if (c === "windows-1252" || c === "cp1252") {
    try {
      return new TextDecoder("windows-1252").decode(buf);
    } catch {
      return buf.toString("latin1");
    }
  }
  // iso-8859-1, latin1, us-ascii e QUALQUER charset desconhecido
  return buf.toString("latin1");
}

/* ============================= RFC 2047 (cabeçalhos) ============================= */

const PALAVRA = /=\?([^?\s]+)\?([bBqQ])\?([^?\s]*)\?=/g;

const hex = (c: number | undefined): number => {
  if (c === undefined) return -1;
  if (c >= 0x30 && c <= 0x39) return c - 0x30;
  if (c >= 0x41 && c <= 0x46) return c - 0x41 + 10;
  if (c >= 0x61 && c <= 0x66) return c - 0x61 + 10;
  return -1;
};

/** Q-encoding de palavra codificada (`_` = espaço). */
function qPalavra(txt: string): Buffer {
  const b = Buffer.from(txt, "latin1");
  const saida: number[] = [];
  for (let i = 0; i < b.length; i++) {
    const c = b[i]!;
    if (c === 0x5f) saida.push(0x20);
    else if (c === 0x3d && hex(b[i + 1]) >= 0 && hex(b[i + 2]) >= 0) {
      saida.push(hex(b[i + 1]) * 16 + hex(b[i + 2]));
      i += 2;
    } else saida.push(c);
  }
  return Buffer.from(saida);
}

/**
 * Decodifica as palavras codificadas de um cabeçalho. Palavras ADJACENTES (só espaço entre elas) se juntam, e as de mesmo
 * charset têm os BYTES concatenados antes de decodificar (um caractere UTF-8 pode vir partido entre duas palavras).
 */
export function decodificarPalavras(s: string): string {
  if (!s.includes("=?")) return s;
  let saida = "";
  let fimAnterior = 0;
  let grupo: { cs: string; bytes: Buffer[] } | null = null;
  const fechar = (): void => {
    if (grupo) saida += decodificarBytes(Buffer.concat(grupo.bytes), grupo.cs);
    grupo = null;
  };
  for (const m of s.matchAll(PALAVRA)) {
    const ini = m.index ?? 0;
    const cs = m[1]!.split("*")[0]!.toLowerCase();
    const bytes =
      m[2]!.toLowerCase() === "b"
        ? Buffer.from(m[3]!, "base64")
        : qPalavra(m[3]!);
    const entre = s.slice(fimAnterior, ini);
    if (grupo !== null && entre.trim() === "" && grupo.cs === cs) {
      grupo.bytes.push(bytes);
    } else {
      fechar();
      saida += entre;
      grupo = { cs, bytes: [bytes] };
    }
    fimAnterior = ini + m[0].length;
  }
  fechar();
  return saida + s.slice(fimAnterior);
}

/* ================================== cabeçalhos ================================== */

/** Desdobra linhas continuadas; chave em minúsculas; mantém o 1º valor de cada chave; para na linha em branco. */
export function lerCabecalhos(bruto: string): Map<string, string> {
  const pares: [string, string][] = [];
  for (const l of bruto.split(/\r?\n/)) {
    if (l === "") break;
    if (/^[ \t]/.test(l)) {
      const ult = pares[pares.length - 1];
      if (ult) ult[1] += " " + l.trim();
      continue;
    }
    const i = l.indexOf(":");
    if (i <= 0) continue;
    pares.push([l.slice(0, i).trim().toLowerCase(), l.slice(i + 1).trim()]);
  }
  const m = new Map<string, string>();
  for (const [k, v] of pares) if (!m.has(k)) m.set(k, v);
  return m;
}

/** Parte um valor de cabeçalho em `;` fora de aspas. */
function partirParametros(v: string): string[] {
  const partes: string[] = [];
  let atual = "";
  let aspas = false;
  for (let i = 0; i < v.length; i++) {
    const c = v[i]!;
    if (c === "\\" && aspas && i + 1 < v.length) {
      atual += c + v[++i];
      continue;
    }
    if (c === '"') aspas = !aspas;
    if (c === ";" && !aspas) {
      partes.push(atual);
      atual = "";
    } else atual += c;
  }
  partes.push(atual);
  return partes;
}

const desaspar = (v: string): string =>
  v.length >= 2 && v.startsWith('"') && v.endsWith('"')
    ? v.slice(1, -1).replace(/\\(.)/g, "$1")
    : v;

/** `%XX` → bytes (o resto vira o próprio byte ASCII). */
function bytesPercentuais(s: string): Buffer {
  const b = Buffer.from(s, "latin1");
  const saida: number[] = [];
  for (let i = 0; i < b.length; i++) {
    if (b[i] === 0x25 && hex(b[i + 1]) >= 0 && hex(b[i + 2]) >= 0) {
      saida.push(hex(b[i + 1]) * 16 + hex(b[i + 2]));
      i += 2;
    } else saida.push(b[i]!);
  }
  return Buffer.from(saida);
}

const escaparRegex = (s: string): string =>
  s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Valor de um parâmetro (`charset`, `boundary`, `filename`, `name`...), com RFC 2231 (extendido e continuado). */
export function parametro(valorCabecalho: string, nome: string): string | null {
  const alvo = nome.toLowerCase();
  const reCont = new RegExp(`^${escaparRegex(alvo)}\\*(\\d+)(\\*)?$`);
  let simples: string | null = null;
  const segs = new Map<number, { v: string; cod: boolean }>();
  for (const p of partirParametros(valorCabecalho).slice(1)) {
    const eq = p.indexOf("=");
    if (eq < 0) continue;
    const chave = p.slice(0, eq).trim().toLowerCase();
    const val = desaspar(p.slice(eq + 1).trim());
    if (chave === alvo) simples = val;
    else if (chave === alvo + "*") segs.set(0, { v: val, cod: true });
    else {
      const m = reCont.exec(chave);
      if (m) segs.set(Number(m[1]), { v: val, cod: m[2] === "*" });
    }
  }
  if (segs.size > 0) {
    const ordem = [...segs.entries()].sort((a, b) => a[0] - b[0]);
    let charset: string | null = null;
    const bytes: Buffer[] = [];
    ordem.forEach(([, seg], k) => {
      let v = seg.v;
      if (k === 0 && seg.cod) {
        const m = /^([^']*)'[^']*'([\s\S]*)$/.exec(v);
        if (m) {
          charset = m[1] || null;
          v = m[2]!;
        }
      }
      bytes.push(seg.cod ? bytesPercentuais(v) : Buffer.from(v, "latin1"));
    });
    return decodificarBytes(Buffer.concat(bytes), charset);
  }
  return simples !== null ? decodificarPalavras(simples) : null;
}

/* ================================= corpo / partes ================================= */

/** Separa cabeçalho (texto) e corpo (bytes) na 1ª linha em branco. */
function separar(b: Buffer): { cab: string; corpo: Buffer } {
  if (b[0] === 0x0d && b[1] === 0x0a) return { cab: "", corpo: b.subarray(2) };
  if (b[0] === 0x0a) return { cab: "", corpo: b.subarray(1) };
  const a = b.indexOf("\r\n\r\n");
  const c = b.indexOf("\n\n");
  if (a >= 0 && (c < 0 || a < c))
    return {
      cab: decodificarBytes(b.subarray(0, a), null),
      corpo: b.subarray(a + 4),
    };
  if (c >= 0)
    return {
      cab: decodificarBytes(b.subarray(0, c), null),
      corpo: b.subarray(c + 2),
    };
  return { cab: decodificarBytes(b, null), corpo: Buffer.alloc(0) };
}

/** quoted-printable de CORPO (quebra suave `=\r\n`; `=XX`). */
function qpCorpo(b: Buffer): Buffer {
  const saida = Buffer.alloc(b.length);
  let n = 0;
  for (let i = 0; i < b.length; i++) {
    const c = b[i]!;
    if (c !== 0x3d) {
      saida[n++] = c;
      continue;
    }
    if (hex(b[i + 1]) >= 0 && hex(b[i + 2]) >= 0) {
      saida[n++] = hex(b[i + 1]) * 16 + hex(b[i + 2]);
      i += 2;
    } else if (b[i + 1] === 0x0d && b[i + 2] === 0x0a) i += 2;
    else if (b[i + 1] === 0x0a) i += 1;
    else saida[n++] = c;
  }
  return saida.subarray(0, n);
}

function decodificarTransferencia(corpo: Buffer, cte: string): Buffer {
  if (cte === "base64") return Buffer.from(corpo.toString("latin1"), "base64");
  if (cte === "quoted-printable") return qpCorpo(corpo);
  return corpo; // 7bit, 8bit, binary
}

/** Corta um multipart pelo delimitador `--boundary` (no início de linha). */
function partirMultipart(c: Buffer, limite: string): Buffer[] {
  const delim = Buffer.from("--" + limite, "latin1");
  const partes: Buffer[] = [];
  let ini = -1;
  let busca = 0;
  for (;;) {
    const i = c.indexOf(delim, busca);
    if (i < 0) break;
    const apos = i + delim.length;
    const fecha = c[apos] === 0x2d && c[apos + 1] === 0x2d;
    const fimDeLinha =
      fecha ||
      apos >= c.length ||
      c[apos] === 0x0d ||
      c[apos] === 0x0a ||
      c[apos] === 0x20 ||
      c[apos] === 0x09;
    if (!(i === 0 || c[i - 1] === 0x0a) || !fimDeLinha) {
      busca = i + 1;
      continue;
    }
    if (ini >= 0) {
      let fim = i - 1; // o \n que precede o delimitador
      if (fim > ini && c[fim - 1] === 0x0d) fim--;
      partes.push(c.subarray(ini, Math.max(ini, fim)));
    }
    if (fecha) {
      ini = -1;
      break;
    }
    const nl = c.indexOf(0x0a, apos);
    ini = nl < 0 ? c.length : nl + 1;
    busca = ini;
  }
  if (ini >= 0) partes.push(c.subarray(ini)); // multipart sem delimitador final
  return partes;
}

interface Folha {
  tipo: string;
  nome: string | null;
  anexoExplicito: boolean;
  charset: string | null;
  cte: string;
  corpo: Buffer;
}

const MAX_PROFUNDIDADE = 8;
const MAX_FOLHAS = 500;

function percorrer(
  cab: Map<string, string>,
  corpo: Buffer,
  nivel: number,
  folhas: Folha[],
): void {
  if (folhas.length >= MAX_FOLHAS) return;
  const ct = cab.get("content-type") ?? "text/plain";
  const tipo = ct.split(";")[0]!.trim().toLowerCase();
  if (tipo.startsWith("multipart/") && nivel < MAX_PROFUNDIDADE) {
    const limite = parametro(ct, "boundary");
    if (limite) {
      for (const p of partirMultipart(corpo, limite)) {
        const s = separar(p);
        percorrer(lerCabecalhos(s.cab), s.corpo, nivel + 1, folhas);
      }
      return;
    }
  }
  const disp = cab.get("content-disposition") ?? "";
  folhas.push({
    tipo,
    nome: parametro(disp, "filename") ?? parametro(ct, "name"),
    anexoExplicito: /^\s*attachment/i.test(disp),
    charset: parametro(ct, "charset"),
    cte: (cab.get("content-transfer-encoding") ?? "7bit").trim().toLowerCase(),
    corpo,
  });
}

/* ================================ HTML → texto ================================ */

const ENTIDADES: Record<string, string> = {
  nbsp: " ",
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  copy: "©",
  reg: "®",
  deg: "°",
  ordf: "ª",
  ordm: "º",
  hellip: "…",
  ndash: "–",
  mdash: "—",
  lsquo: "‘",
  rsquo: "’",
  ldquo: "“",
  rdquo: "”",
  bull: "•",
  euro: "€",
  middot: "·",
  laquo: "«",
  raquo: "»",
  ccedil: "ç",
  Ccedil: "Ç",
  ntilde: "ñ",
  Ntilde: "Ñ",
};
const SUFIXOS = ["acute", "grave", "circ", "tilde", "uml"];
for (const [base, acentos] of [
  ["a", "áàâãä"],
  ["e", "éèê-ë"],
  ["i", "íìî-ï"],
  ["o", "óòôõö"],
  ["u", "úùû-ü"],
] as [string, string][]) {
  [...acentos].forEach((ch, k) => {
    if (ch === "-") return;
    ENTIDADES[base + SUFIXOS[k]!] = ch;
    ENTIDADES[base.toUpperCase() + SUFIXOS[k]!] = ch.toUpperCase();
  });
}

const codigoParaTexto = (n: number): string =>
  Number.isInteger(n) && n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff)
    ? String.fromCodePoint(n)
    : "";

/** HTML de terceiro → TEXTO. Nada de HTML cru sai daqui. */
export function htmlParaTexto(html: string): string {
  let t = html
    .replace(/<!--[\s\S]*?(?:-->|$)/g, "")
    .replace(/<(script|style)\b[\s\S]*?(?:<\/\1\s*>|$)/gi, "")
    .replace(/<head\b[\s\S]*?<\/head\s*>/gi, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|tr|li|h[1-6]|table|blockquote)\s*>/gi, "\n")
    .replace(/<(p|div|tr|li)\b[^>]*>/gi, "\n")
    .replace(/<\/t[dh]\s*>/gi, " ")
    .replace(/<\/?[a-zA-Z][^>]*>/g, "")
    .replace(/<[!?][^>]*>/g, "");
  t = t.replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]*);/gi, (todo, e: string) => {
    if (e[0] === "#")
      return codigoParaTexto(
        e[1] === "x" || e[1] === "X"
          ? Number.parseInt(e.slice(2), 16)
          : Number.parseInt(e.slice(1), 10),
      );
    return ENTIDADES[e] ?? todo;
  });
  return t
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t\f\v ]+/g, " ")
    .split("\n")
    .map((l) => l.trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/* ================================ análise geral ================================ */

export interface AnexoInfo {
  indice: number;
  nome: string;
  tipo: string;
  tamanho: number;
}

interface Analise {
  cabecalhos: Map<string, string>;
  texto: string;
  anexos: { info: AnexoInfo; conteudo: Buffer }[];
}

const nomeSeguro = (n: string | null, indice: number): string => {
  // eslint-disable-next-line no-control-regex
  const limpo = (n ?? "").replace(/[/\\\u0000-\u001f]/g, "_").trim();
  return limpo === "" ? `anexo-${indice + 1}` : limpo;
};

function analisar(fonte: Buffer): Analise {
  const s = separar(fonte);
  const cabecalhos = lerCabecalhos(s.cab);
  const folhas: Folha[] = [];
  percorrer(cabecalhos, s.corpo, 0, folhas);

  const candidatas = folhas.filter(
    (f) =>
      (f.tipo === "text/plain" || f.tipo === "text/html") && !f.anexoExplicito,
  );
  const escolhida =
    candidatas.find((f) => f.tipo === "text/plain" && f.nome === null) ??
    candidatas.find((f) => f.tipo === "text/html" && f.nome === null) ??
    candidatas.find((f) => f.tipo === "text/plain") ??
    candidatas.find((f) => f.tipo === "text/html");

  let texto = "";
  if (escolhida) {
    const t = decodificarBytes(
      decodificarTransferencia(escolhida.corpo, escolhida.cte),
      escolhida.charset,
    );
    texto =
      escolhida.tipo === "text/html"
        ? htmlParaTexto(t)
        : t.replace(/\r\n?/g, "\n").trimEnd();
  }

  const anexos = folhas
    .filter((f) => f !== escolhida && (f.anexoExplicito || f.nome !== null))
    .map((f, indice) => {
      const conteudo = decodificarTransferencia(f.corpo, f.cte);
      return {
        info: {
          indice,
          nome: nomeSeguro(f.nome, indice),
          tipo: f.tipo || "application/octet-stream",
          tamanho: conteudo.length,
        },
        conteudo,
      };
    });
  return { cabecalhos, texto, anexos };
}

export function analisarMensagem(fonte: Buffer): {
  cabecalhos: Map<string, string>;
  texto: string;
  anexos: AnexoInfo[];
} {
  const a = analisar(fonte);
  return {
    cabecalhos: a.cabecalhos,
    texto: a.texto,
    anexos: a.anexos.map((x) => x.info),
  };
}

/** O anexo de número `indice` (a mesma numeração de `analisarMensagem`), ou `null`. */
export function extrairAnexo(
  fonte: Buffer,
  indice: number,
): { nome: string; tipo: string; conteudo: Buffer } | null {
  const x = analisar(fonte).anexos[indice];
  return x
    ? { nome: x.info.nome, tipo: x.info.tipo, conteudo: x.conteudo }
    : null;
}

/* ================================ resumo (listagem) ================================ */

/** `"Nome" <a@b>` / `a@b` / `=?..?= <a@b>` / `a@b (Nome)` → endereço e nome (nome vazio quando não há). */
function separarEndereco(bruto: string): { endereco: string; nome: string } {
  const v = bruto.trim();
  const m = /^([\s\S]*?)<([^<>]*)>/.exec(v);
  if (m) {
    const nome = decodificarPalavras(desaspar(m[1]!.trim())).trim();
    return { endereco: m[2]!.trim(), nome };
  }
  const e = /[^\s,;<>()"]+@[^\s,;<>()"]+/.exec(v);
  const c = /\(([^)]*)\)/.exec(v);
  return {
    endereco: e ? e[0] : v,
    nome: c ? decodificarPalavras(c[1]!).trim() : "",
  };
}

export function resumoDoCabecalho(cab: Map<string, string>): {
  de: string;
  deNome: string;
  assunto: string;
  data: string | null;
  temAnexo: boolean;
} {
  const { endereco, nome } = separarEndereco(cab.get("from") ?? "");
  const d = new Date((cab.get("date") ?? "").replace(/\([^)]*\)/g, "").trim());
  return {
    de: endereco,
    deNome: nome,
    assunto: decodificarPalavras(cab.get("subject") ?? "").trim(),
    data: Number.isNaN(d.getTime()) ? null : d.toISOString(),
    temAnexo: /^\s*multipart\/mixed/i.test(cab.get("content-type") ?? ""),
  };
}

/** Cabeçalho bruto (bytes do servidor) → mapa. */
export const cabecalhosDeBytes = (b: Buffer): Map<string, string> =>
  lerCabecalhos(decodificarBytes(b, null));

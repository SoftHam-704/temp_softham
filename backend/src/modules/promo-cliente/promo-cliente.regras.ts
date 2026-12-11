/**
 * PROMOÇÃO DO CLIENTE — regras PURAS (sem banco). Raspa R3b; V1 `modules/promo-cliente/promo-cliente.controller.ts` e
 * migration 091 (regra fechada pelo Hamilton em 21/07/2026: UMA ativa por cliente × indústria; importar = substituir).
 *
 * O REP cola a planilha (código + valor por linha); o SERVIDOR lê, valida e casa o código com o produto. Ajustes sobre o V1:
 *  - o V1 descartava em silêncio a linha ilegível; aqui ela volta numerada em `linhas_ignoradas` (nunca some sem aviso);
 *  - o valor é lido como TEXTO decimal (sem `number`): «12,5», «1.234,56», «R$ 10,00», «15%» e «12.5» viram texto canônico;
 *  - modo L (preço líquido) exige valor > 0 (o V1 aceitava 0: um líquido 0 o motor trata como «sem preço» e ignora).
 */

export type ModoPromo = "D" | "L";

export const ROTULO_DO_MODO: Record<ModoPromo, string> = {
  D: "Desconto % sobre o preço",
  L: "Preço líquido fixo",
};

/** Teto de linhas por importação (uma planilha de catálogo inteira cabe; mais que isso é engano de colagem). */
export const MAX_LINHAS = 5000;
const MAX_DESCRICAO = 150;
const RE_DATA = /^\d{4}-\d{2}-\d{2}$/;

/** Texto como o REP digita («1.234,56», «R$ 10», «15%», «12.5») → texto decimal canônico («1234.56»); `null` = ilegível. */
export function decimalBR(t: string): string | null {
  let s = t.replace(/R\$|%/gi, "").replace(/\s+/g, "");
  if (s === "") return null;
  if (s.includes(",")) s = s.replace(/\./g, "").replace(",", ".");
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  const [int, frac = ""] = s.split(".");
  const inteiro = int!.replace(/^0+(?=\d)/, "");
  const f = frac.replace(/0+$/, "");
  return f ? `${inteiro}.${f}` : inteiro;
}

/** Casas decimais de um texto canônico. */
const casas = (t: string): number => (t.split(".")[1] ?? "").length;

/** Compara texto decimal canônico com um inteiro de referência (sem `number`): -1, 0, 1. */
function compararComInteiro(t: string, ref: bigint): number {
  const [int, frac = ""] = t.split(".");
  const a = BigInt(int!);
  if (a !== ref) return a < ref ? -1 : 1;
  return /[1-9]/.test(frac) ? 1 : 0;
}

export interface LinhaLida {
  codigo: string;
  /** texto decimal canônico */
  valor: string;
  /** número da linha no texto colado (1 = primeira) */
  linha: number;
}

export interface LeituraDosItens {
  itens: LinhaLida[];
  ignoradas: { linha: number; texto: string; motivo: string }[];
}

/**
 * Lê o texto colado: uma linha por produto, colunas separadas por TAB (Excel) ou «;». Código = 1ª coluna; valor = a ÚLTIMA
 * coluna preenchida (a planilha pode trazer a descrição no meio). Linha vazia é pulada; linha ilegível volta em `ignoradas`.
 */
export function lerItensDaPromo(
  texto: string,
  modo: ModoPromo,
): LeituraDosItens {
  const itens: LinhaLida[] = [];
  const ignoradas: LeituraDosItens["ignoradas"] = [];
  const linhas = texto.replace(/\r/g, "").split("\n");
  linhas.forEach((bruta, i) => {
    const linha = i + 1;
    if (bruta.trim() === "") return;
    const cols = bruta.split(/\t|;/).map((c) => c.trim());
    const preenchidas = cols.filter((c) => c !== "");
    const codigo = cols[0] ?? "";
    const curta = bruta.trim().slice(0, 60);
    if (codigo === "" || preenchidas.length < 2) {
      ignoradas.push({
        linha,
        texto: curta,
        motivo: "falta o código ou o valor",
      });
      return;
    }
    const valor = decimalBR(preenchidas[preenchidas.length - 1]!);
    if (valor === null) {
      ignoradas.push({ linha, texto: curta, motivo: "valor ilegível" });
      return;
    }
    if (modo === "D") {
      if (casas(valor) > 2 || compararComInteiro(valor, 100n) > 0) {
        ignoradas.push({
          linha,
          texto: curta,
          motivo: "desconto fora de 0 a 100% (até 2 casas)",
        });
        return;
      }
    } else if (casas(valor) > 4 || compararComInteiro(valor, 0n) <= 0) {
      ignoradas.push({
        linha,
        texto: curta,
        motivo: "preço líquido precisa ser maior que zero (até 4 casas)",
      });
      return;
    }
    itens.push({ codigo: codigo.slice(0, 40), valor, linha });
  });
  return { itens, ignoradas };
}

export interface CabecalhoDaPromo {
  cliente: number;
  industria: number;
  modo: ModoPromo;
  dataInicio: string;
  dataFim: string;
  descricao: string | null;
  itensTexto: string;
}

export class ErroDaPromo extends Error {
  constructor(
    readonly http: number,
    mensagem: string,
    readonly extra: Record<string, unknown> = {},
  ) {
    super(mensagem);
    this.name = "ErroDaPromo";
  }
}

const dataReal = (d: string): boolean => {
  if (!RE_DATA.test(d)) return false;
  const x = new Date(`${d}T00:00:00Z`);
  return !Number.isNaN(x.getTime()) && x.toISOString().slice(0, 10) === d;
};

const inteiroPositivo = (v: unknown): number | null => {
  const t =
    typeof v === "number" ? String(v) : typeof v === "string" ? v.trim() : "";
  return /^\d{1,9}$/.test(t) && t !== "0" ? Number.parseInt(t, 10) : null;
};

/** A FORMA da importação (400 com a frase pronta, antes de tocar o banco). */
export function validarImportacao(b: unknown): CabecalhoDaPromo {
  const c = (b ?? {}) as Record<string, unknown>;
  const cliente = inteiroPositivo(c.cli_codigo);
  const industria = inteiroPositivo(c.for_codigo);
  if (cliente === null || industria === null) {
    throw new ErroDaPromo(400, "Cliente e indústria são obrigatórios.");
  }
  if (c.modo !== "D" && c.modo !== "L") {
    throw new ErroDaPromo(
      400,
      "Escolha o tipo da promoção: desconto % ou preço líquido.",
    );
  }
  const ini = typeof c.data_inicio === "string" ? c.data_inicio.trim() : "";
  const fim = typeof c.data_fim === "string" ? c.data_fim.trim() : "";
  if (!dataReal(ini) || !dataReal(fim)) {
    throw new ErroDaPromo(400, "Informe o início e o fim da vigência.");
  }
  if (fim < ini) {
    throw new ErroDaPromo(
      400,
      "O fim da vigência não pode ser antes do início.",
    );
  }
  const desc = typeof c.descricao === "string" ? c.descricao.trim() : "";
  if (desc.length > MAX_DESCRICAO) {
    throw new ErroDaPromo(
      400,
      `A descrição aceita até ${MAX_DESCRICAO} caracteres.`,
    );
  }
  const texto = typeof c.itens_texto === "string" ? c.itens_texto : "";
  if (texto.trim() === "") {
    throw new ErroDaPromo(
      400,
      "Cole os itens da promoção: um por linha, código e valor.",
    );
  }
  if (texto.split("\n").length > MAX_LINHAS) {
    throw new ErroDaPromo(400, `A importação aceita até ${MAX_LINHAS} linhas.`);
  }
  return {
    cliente,
    industria,
    modo: c.modo,
    dataInicio: ini,
    dataFim: fim,
    descricao: desc === "" ? null : desc,
    itensTexto: texto,
  };
}

/** Situação da vigência em relação a HOJE no Brasil (texto pronto; a tela só mostra). */
export function situacaoDaVigencia(
  ini: string,
  fim: string,
  hoje: string,
): string {
  if (hoje < ini) return "Futura";
  if (hoje > fim) return "Vencida";
  return "Vigente";
}

/** «2026-12-01» → «01/12/2026». */
export const dataBR = (d: string): string =>
  `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;

/** Valor canônico → como o REP lê: «12,5» → «12,50%» (D) ou «R$ 12,50» (L). Só exibição, sem `number`. */
export function valorExibido(valor: string, modo: ModoPromo): string {
  const [int, frac = ""] = valor.split(".");
  const dec = frac.padEnd(2, "0");
  const milhar = int!.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return modo === "D" ? `${milhar},${dec}%` : `R$ ${milhar},${dec}`;
}

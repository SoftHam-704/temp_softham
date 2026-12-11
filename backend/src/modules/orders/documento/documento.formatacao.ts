/**
 * FORMATAÇÃO BR do documento do pedido (F10e-1, RN-ENV-P2/P3): tudo texto -> texto. Dinheiro, percentual e quantidade chegam
 * do banco como DECIMAL EM TEXTO (`coluna::numeric::text`) e saem como texto BR SEM passar por `Number`/ponto flutuante.
 * Soma (subtotal de grupo, peças, peso) é decimal exato em BigInt na menor escala comum.
 *
 * Regra de casas: mínimo 2 (dinheiro/percentual); se o gravado tem mais casas significativas, mostra até 4 e ARREDONDA
 * (meio afastado de zero, em BigInt) na 4ª casa. O legado grava unitários `double` com até 11 casas: o papel mostra o
 * gravado ARREDONDADO a 4 casas, nunca cortado. Quantidade: 3 casas, também arredondada.
 */

interface Dec {
  neg: boolean;
  /** inteiro e fração (só dígitos, sem sinal) */
  int: string;
  frac: string;
}

function analisar(t: string | null | undefined): Dec | null {
  if (t === null || t === undefined) return null;
  const m = /^(-?)(\d+)(?:\.(\d+))?$/.exec(String(t).trim());
  if (!m) return null;
  return {
    neg: m[1] === "-",
    int: m[2]!.replace(/^0+(?=\d)/, ""),
    frac: m[3] ?? "",
  };
}

const milhar = (int: string): string =>
  int.replace(/\B(?=(\d{3})+(?!\d))/g, ".");

/**
 * Arredonda um decimal em texto a `casas` casas, meio afastado de zero (em módulo), sem ponto flutuante. Devolve o texto
 * com exatamente `casas` casas (`"1.50"`); `null` se não for decimal.
 */
export function arredondarN(
  t: string | null | undefined,
  casas: number,
): string | null {
  const d = analisar(t);
  if (!d) return null;
  const frac = d.frac.padEnd(casas + 1, "0");
  let c = BigInt(d.int + frac.slice(0, casas));
  if (frac.charCodeAt(casas) >= 53) c += 1n;
  const s = c.toString().padStart(casas + 1, "0");
  const zero = c === 0n;
  const int = casas === 0 ? s : s.slice(0, -casas);
  return `${d.neg && !zero ? "-" : ""}${int}${casas === 0 ? "" : "." + s.slice(-casas)}`;
}

/** Decimal BR com `min` a `max` casas (zeros à direita além de `min` caem; acima de `max` ARREDONDA). `null` se não for decimal. */
export function decimalBR(
  t: string | null | undefined,
  min = 2,
  max = 4,
): string | null {
  let d = analisar(t);
  if (!d) return null;
  if (d.frac.length > max) d = analisar(arredondarN(t, max))!;
  let frac = d.frac.replace(/0+$/, "");
  frac = frac.padEnd(min, "0");
  const zero = /^0*$/.test(d.int) && /^0*$/.test(frac);
  return `${d.neg && !zero ? "-" : ""}${milhar(d.int)}${frac ? `,${frac}` : ""}`;
}

/** Dinheiro sem símbolo (a coluna já diz R$). */
export const dinheiroBR = (t: string | null | undefined): string =>
  decimalBR(t, 2, 4) ?? "—";

/**
 * Arredonda a 2 casas (centavo). Os totais do cabeçalho do clone saem de `double` (`83856.9700000001`): o centavo é o
 * que vale, o ruído da 10ª casa não vai ao papel.
 */
export const arredondar2 = (t: string | null | undefined): string | null =>
  arredondarN(t, 2);

/** Dinheiro com `R$ ` (blocos de totais), em centavos. */
export const reaisBR = (t: string | null | undefined): string => {
  const v = decimalBR(arredondar2(t), 2, 2);
  return v === null ? "—" : `R$ ${v}`;
};

/** Percentual: `12,50%`. `null`/vazio = "—". */
export const percentualBR = (t: string | null | undefined): string => {
  const v = decimalBR(t, 2, 4);
  return v === null ? "—" : `${v}%`;
};

/** Quantidade: sem casas inúteis (`4`, `2,5`, `1.000`). */
export const quantidadeBR = (t: string | null | undefined): string =>
  decimalBR(t, 0, 3) ?? "—";

/** Texto de descontos do motor (`10.00% + 5.00%`) com vírgula decimal. */
export const descontosBR = (t: string | null | undefined): string =>
  String(t ?? "")
    .trim()
    .replace(/(\d+)\.(\d+)/g, "$1,$2");

/** Descontos D1..D11 gravados (`d` em decimal-texto) como `10,00% + 5,00%`; vazio quando não há desconto. */
export function descontosDosD(d: (string | null | undefined)[]): string {
  return d
    .map((x) => {
      const a = analisar(x);
      if (!a || /^0*$/.test(a.int + a.frac) || a.neg) return null;
      return percentualBR(x);
    })
    .filter((x): x is string => x !== null)
    .join(" + ");
}

/* ============================ soma decimal exata ============================ */

/** Soma decimais em texto sem erro de ponto flutuante; devolve texto canônico (`1234.50`). Entrada inválida conta 0. */
export function somarDecimais(valores: (string | null | undefined)[]): string {
  const ds = valores.map(analisar);
  const escala = Math.max(0, ...ds.map((d) => d?.frac.length ?? 0));
  let soma = 0n;
  for (const d of ds) {
    if (!d) continue;
    const n = BigInt(d.int + d.frac.padEnd(escala, "0"));
    soma += d.neg ? -n : n;
  }
  const neg = soma < 0n;
  const abs = (neg ? -soma : soma).toString().padStart(escala + 1, "0");
  const int = escala === 0 ? abs : abs.slice(0, -escala);
  const frac = escala === 0 ? "" : abs.slice(-escala);
  return `${neg ? "-" : ""}${int}${frac ? `.${frac}` : ""}`;
}

/** Produto exato de dois decimais em texto (peso × quantidade). `null` se algum não for decimal. */
export function multiplicarDecimais(
  a: string | null | undefined,
  b: string | null | undefined,
): string | null {
  const x = analisar(a);
  const y = analisar(b);
  if (!x || !y) return null;
  const escala = x.frac.length + y.frac.length;
  const p = BigInt(x.int + x.frac) * BigInt(y.int + y.frac);
  const neg = x.neg !== y.neg && p !== 0n;
  const abs = p.toString().padStart(escala + 1, "0");
  const int = escala === 0 ? abs : abs.slice(0, -escala);
  const frac = escala === 0 ? "" : abs.slice(-escala);
  return `${neg ? "-" : ""}${int}${frac ? `.${frac}` : ""}`;
}

/** Os dois decimais são o mesmo valor? (texto que não é decimal = falso) */
export function mesmoValor(
  a: string | null | undefined,
  b: string | null | undefined,
): boolean {
  if (!analisar(a) || !analisar(b)) return false;
  return /^-?0+(\.0+)?$/.test(somarDecimais([a, negarTexto(b)]));
}

/** Nega um decimal em texto (`"1.50"` -> `"-1.50"`); texto que não é decimal vira `"0"`. */
export function negarTexto(t: string | null | undefined): string {
  const d = analisar(t);
  if (!d) return "0";
  return `${d.neg ? "" : "-"}${d.int}${d.frac ? `.${d.frac}` : ""}`;
}

/* ================================ cadastro BR =============================== */

const soDigitos = (t: string | null | undefined): string =>
  String(t ?? "").replace(/\D/g, "");

export function cnpjOuCpfBR(t: string | null | undefined): string {
  const d = soDigitos(t);
  if (d.length === 14)
    return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}`;
  if (d.length === 11)
    return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}`;
  return String(t ?? "").trim();
}

export function cepBR(t: string | null | undefined): string {
  const d = soDigitos(t);
  return d.length === 8
    ? `${d.slice(0, 5)}-${d.slice(5)}`
    : String(t ?? "").trim();
}

/** `AAAA-MM-DD` -> `DD/MM/AAAA`; outra coisa volta como veio. */
export function dataBR(t: string | null | undefined): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(t ?? ""));
  return m ? `${m[3]}/${m[2]}/${m[1]}` : String(t ?? "").trim();
}

/** Data e hora de Brasília (`DD/MM/AAAA HH:MM`) de um instante. */
export function dataHoraBR(d: Date): string {
  const p = new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Sao_Paulo",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(d);
  const g = (t: string): string => p.find((x) => x.type === t)?.value ?? "";
  return `${g("day")}/${g("month")}/${g("year")} ${g("hour")}:${g("minute")}`;
}

/** Texto limpo para impressão: sem quebras de linha soltas nem espaços repetidos. */
export const limpo = (t: string | null | undefined): string =>
  String(t ?? "")
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "")
    .replace(/[ \t]+/g, " ")
    .trim();

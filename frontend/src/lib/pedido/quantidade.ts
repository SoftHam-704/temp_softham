/* ============================================================
   QUANTIDADE do item — SÓ TEXTO (lei «front não calcula», teste de arquitetura `pedidoTela.test.ts`: nada de Number/BigInt/
   Math aqui). A quantidade vem e vai como texto decimal; as três coisas que a tela faz com ela são APRESENTAÇÃO ou soma de
   texto, nunca conta de dinheiro:

   · `somarQuantidades` — o diálogo «Produto já lançado» (V1 `ItemsSection.tsx:812-836`, `handleSumDuplicate`: `ite_quant + newQuant`).
     A soma é de dígitos, com vai-um, sobre as duas partes do decimal; nenhum número de JS entra (sem erro de ponto flutuante).
     É só da quantidade digitada: o que vale para o dinheiro é recalculado pelo servidor quando o REP grava.
   · `maskQuantidadePref` — a digitação obedece `par_usadecimais`/`par_qtddecimais` (V1 `PedidoModal.tsx:1949-1950`).
   · `qtdExibicao` — a exibição obedece as mesmas duas preferências (V1 `ItemsSection.tsx:289-292`, `fmtQuant`).
   ============================================================ */

const TEXTO = /^(\d+)(?:[.,](\d+))?$/;

/** Teto da quantidade que o servidor aceita (D-45): até 3 casas. */
export const CASAS_MAXIMAS_DA_QUANTIDADE = 3;

const digito = (c: string): number => c.charCodeAt(0) - 48;

/**
 * Soma dois decimais em texto («2» + «3» → «5»; «1,5» + «0,75» → «2,25»). Aceita vírgula ou ponto; devolve com VÍRGULA e sem
 * zeros à direita (o formato do campo de quantidade). Entrada ilegível = `null` (quem chama nunca soma «às cegas»).
 */
export function somarQuantidades(a: string, b: string): string | null {
  const x = TEXTO.exec(a.trim());
  const y = TEXTO.exec(b.trim());
  if (!x || !y) return null;
  const casas = Math.max((x[2] ?? "").length, (y[2] ?? "").length);
  const ax = (x[1]! + (x[2] ?? "").padEnd(casas, "0")).split("");
  const bx = (y[1]! + (y[2] ?? "").padEnd(casas, "0")).split("");
  const n = Math.max(ax.length, bx.length);
  const soma: string[] = [];
  let vaiUm = 0;
  for (let i = 1; i <= n; i++) {
    const da = i <= ax.length ? digito(ax[ax.length - i]!) : 0;
    const db = i <= bx.length ? digito(bx[bx.length - i]!) : 0;
    const t = da + db + vaiUm;
    soma.unshift(String.fromCharCode(48 + (t % 10)));
    vaiUm = t > 9 ? 1 : 0;
  }
  if (vaiUm) soma.unshift("1");
  const todos = soma.join("");
  const inteiro =
    (casas === 0 ? todos : todos.slice(0, todos.length - casas)).replace(/^0+(?=\d)/, "") || "0";
  const frac = casas === 0 ? "" : todos.slice(todos.length - casas).replace(/0+$/, "");
  return frac ? `${inteiro},${frac}` : inteiro;
}

/** As preferências do usuário que mexem na quantidade (subconjunto de `PreferenciasPedido`). */
export interface PrefQuantidade {
  usaDecimais: boolean;
  qtdDecimais: number;
}

/** Casas que a digitação aceita: 0 sem decimais; senão `par_qtddecimais`, no teto de 3 do servidor. */
export function casasDigitaveis(p: PrefQuantidade): number {
  return p.usaDecimais ? Math.min(CASAS_MAXIMAS_DA_QUANTIDADE, p.qtdDecimais) : 0;
}

/**
 * Digitação da quantidade: só dígitos e UMA vírgula (como `maskQuantidade`), cortada nas casas da preferência. Com `par_usadecimais
 * = N` (ou 0 casas) a vírgula nem entra: a quantidade é inteira.
 */
export function maskQuantidadePref(v: string, p: PrefQuantidade): string {
  const casas = casasDigitaveis(p);
  const [int = "", ...resto] = v.replace(/[^\d,]/g, "").split(",");
  const inteiro = int.replace(/^0+(?=\d)/, "").slice(0, 9);
  if (resto.length === 0 || casas === 0) return inteiro;
  return `${inteiro || "0"},${resto.join("").slice(0, casas)}`;
}

/**
 * Exibição da quantidade já gravada/digitada («12» → «12,00» com 2 casas; «1,5» → «1,50»). NUNCA corta dígito: se o valor tem
 * mais casas do que a preferência, mostra todas (esconder dígito de quantidade seria mentir ao REP). Sem decimais: «12,000» → «12»,
 * mas «1,5» continua «1,5» (a preferência não apaga o que existe).
 */
export function qtdExibicao(t: string | null | undefined, p: PrefQuantidade): string {
  const m = TEXTO.exec((t ?? "").trim());
  if (!m) return (t ?? "").trim();
  const int = m[1]!.replace(/^0+(?=\d)/, "") || "0";
  const frac = m[2] ?? "";
  const semZeros = frac.replace(/0+$/, "");
  if (!p.usaDecimais) return semZeros ? `${int},${semZeros}` : int;
  const casas = Math.min(CASAS_MAXIMAS_DA_QUANTIDADE, p.qtdDecimais);
  const mostrada = semZeros.length > casas ? semZeros : semZeros.padEnd(casas, "0");
  return mostrada ? `${int},${mostrada}` : int;
}

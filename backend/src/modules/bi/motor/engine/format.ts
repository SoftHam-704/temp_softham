import { ymM, ymY, type Ym } from "../data/load";

const MESES = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];
const brlF = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const brlK = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 });
const intF = new Intl.NumberFormat("pt-BR");
const pctF = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

export const brl = (v: number) => brlF.format(v).replace(/\u00a0/g, " ");
export const brlShort = (v: number) =>
  Math.abs(v) >= 1e6
    ? `R$ ${brlK.format(v / 1e6)} mi`
    : Math.abs(v) >= 1e3
      ? `R$ ${brlK.format(v / 1e3)} mil`
      : brl(v);
export const int = (v: number) => intF.format(v);
/** Valor que arredonda a 0,0 não leva sinal (nada de "−0,0%"). */
export const pct = (v: number, sign = true) => {
  const zero = Math.abs(v) < 0.05;
  return `${!zero && sign && v > 0 ? "+" : !zero && v < 0 ? "−" : ""}${pctF.format(zero ? 0 : Math.abs(v))}%`;
};
export const signedBrl = (v: number) => `${v > 0 ? "+" : v < 0 ? "−" : ""}${brl(Math.abs(v))}`;
export const monthLabel = (v: Ym) => `${MESES[ymM(v) - 1]}/${ymY(v)}`;
export const monthShort = (v: Ym) => `${MESES[ymM(v) - 1]}/${String(ymY(v)).slice(2)}`;
export const monthName = (m: number) => MESES[m - 1];
export const periodLabel = (a: Ym, b: Ym) =>
  ymY(a) === ymY(b)
    ? `${MESES[ymM(a) - 1]}–${MESES[ymM(b) - 1]}/${ymY(b)}`
    : `${monthLabel(a)}–${monthLabel(b)}`;
export const norm = (t: string) =>
  t
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

/** Nome curto para o miolo da rosca: o nome inteiro se couber; senão as duas primeiras palavras; senão a primeira. */
export function nomeCurto(nome: string, max = 14): string {
  if (nome.length <= max) return nome;
  const [a, b] = nome.split(/\s+/);
  if (a && b && `${a} ${b}`.length <= max) return `${a} ${b}`;
  return a && a.length <= max ? a : nome.slice(0, max - 1) + "…";
}

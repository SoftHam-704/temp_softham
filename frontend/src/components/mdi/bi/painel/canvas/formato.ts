/** Formatação numérica pt-BR. Nada além de formatação — nenhum cálculo de negócio. */

import type { Fmt } from "../engine/types";

const nf = (casas: number) =>
  new Intl.NumberFormat("pt-BR", { minimumFractionDigits: casas, maximumFractionDigits: casas });

export const brl = (v: number) => `R$ ${nf(0).format(Math.round(v))}`;

export const brlCurto = (v: number) => {
  const abs = Math.abs(v);
  if (abs >= 1_000_000) return `R$ ${nf(1).format(v / 1_000_000)} mi`;
  if (abs >= 1_000) return `R$ ${nf(0).format(v / 1_000)} mil`;
  return brl(v);
};

export const num = (v: number) => nf(0).format(Math.round(v));

export const pct = (v: number, casas = 1) => `${nf(casas).format(v)}%`;

/** Índice: base 100, uma casa. */
export const idx = (v: number) => nf(1).format(v);

/** Sinal tipográfico de variação: menos U+2212, não hífen. */
export const variacao = (v: number, casas = 1) =>
  `${v > 0 ? "+" : v < 0 ? "−" : ""}${nf(casas).format(Math.abs(v))}%`;

export const eixo = (v: number) => {
  const abs = Math.abs(v);
  if (abs >= 1_000_000) return `${nf(1).format(v / 1_000_000)} mi`;
  if (abs >= 1_000) return `${nf(0).format(v / 1_000)} mil`;
  return num(v);
};

/** Converte para o formato declarado no widget. */
export const formatar = (v: number, fmt: Fmt = "num", curto = false) => {
  if (fmt === "brl") return curto ? brlCurto(v) : brl(v);
  if (fmt === "pct") return pct(v);
  if (fmt === "idx") return idx(v);
  return num(v);
};

/** Rótulo do eixo Y, curto por natureza. */
export const eixoDe = (v: number, fmt: Fmt = "num") => {
  if (fmt === "brl") return eixo(v);
  if (fmt === "pct") return `${num(v)}%`;
  if (fmt === "idx") return idx(v);
  return num(v);
};

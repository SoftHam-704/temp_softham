/**
 * Calendário do motor de descobertas — PURO. A comparação justa nasce aqui: o mês corrente até o dia D é comparado
 * com o MESMO intervalo (dia 1..D) do período de comparação, nunca com o mês cheio.
 */
import type { Ym } from "../data/load";
import { ymM, ymY } from "../data/load";
import { MESES_MAXIMOS_DO_PERIODO } from "./pisos";

export interface Dia {
  y: number;
  m: number;
  d: number;
}

export const diasNoMes = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();
export const diasDoYm = (v: Ym) => diasNoMes(ymY(v), ymM(v));
const p2 = (n: number) => String(n).padStart(2, "0");
export const ymDe = (dia: Dia): Ym => dia.y * 12 + dia.m - 1;
export const textoDia = (dia: Dia) => `${p2(dia.d)}/${p2(dia.m)}`;

/** "2026-10-20" → Dia (ou null se não for uma data). */
export function lerDia(s: string | null | undefined): Dia | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s ?? "");
  if (!m) return null;
  return { y: Number(m[1]), m: Number(m[2]), d: Number(m[3]) };
}

export type BaseId = "anterior" | "ano_anterior";

export interface Janela {
  de: Ym;
  ate: Ym;
}
export interface BaseDeComparacao extends Janela {
  id: BaseId;
}

export interface Calendario {
  atual: Janela;
  /** Nº de meses do período pedido. */
  n: number;
  /** O último mês do período é o mês corrente do dado e ainda não terminou. */
  parcial: boolean;
  /** Último dia com dado (≤ hoje) — o dia D do corte. null se o período não é parcial. */
  corte: number | null;
  ultimoDia: Dia | null;
  /** O "hoje" do banco, quando conhecido (decide o rótulo "hoje" × "último dia com venda"). */
  hoje?: Dia | null;
  bases: BaseDeComparacao[];
}

/**
 * Janelas de comparação de um período [de..ate]:
 *  - `anterior`: o mesmo nº de meses imediatamente antes (mês contra mês anterior);
 *  - `ano_anterior`: o mesmo período um ano antes (só quando o período tem menos de 12 meses; com 12 meses o
 *    "anterior" já é o ano anterior).
 * Se o último mês do período é o mês do último dia com dado e esse dia não é o último do mês, o período é parcial:
 * o mês `ate` e o seu correspondente em cada base entram só até o dia D.
 */
export function calendarioDe(
  de: Ym,
  ate: Ym,
  ultimoDia: Dia | null,
  hoje?: Dia | null,
): Calendario | null {
  const n = ate - de + 1;
  if (n < 1 || n > MESES_MAXIMOS_DO_PERIODO) return null;
  const parcial =
    ultimoDia != null &&
    ymDe(ultimoDia) === ate &&
    ultimoDia.d < diasNoMes(ultimoDia.y, ultimoDia.m);
  const bases: BaseDeComparacao[] = [{ id: "anterior", de: de - n, ate: ate - n }];
  if (n < 12) bases.push({ id: "ano_anterior", de: de - 12, ate: ate - 12 });
  return {
    atual: { de, ate },
    n,
    parcial,
    corte: parcial ? ultimoDia!.d : null,
    ultimoDia,
    ...(hoje !== undefined ? { hoje } : {}),
    bases,
  };
}

/** Dias cobertos por uma janela: meses cheios, e o mês de corte (`ateDaJanela`) só até o dia D. */
export function diasDaJanela(j: Janela, cal: Calendario): number {
  let t = 0;
  for (let v = j.de; v <= j.ate; v++) {
    const cheio = diasDoYm(v);
    t += v === j.ate && cal.corte != null ? Math.min(cal.corte, cheio) : cheio;
  }
  return t;
}

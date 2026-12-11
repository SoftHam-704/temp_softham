/**
 * Aritmética das lentes sobre a série mensal — PURA. Os números vêm todos de `LinhaMes` (que vem do banco);
 * aqui só se soma, compara e se mede o "usual".
 */
import type { Ym } from "../data/load";
import { MESES_DO_USUAL, PARES_MINIMOS_DO_USUAL, PEDIDOS_MINIMOS_NA_BASE } from "./pisos";
import { diasDaJanela, type Calendario, type Janela } from "./tempo";
import type { LinhaMes } from "./tipos";

export const centavos = (v: number) => Math.round(v * 100) / 100;

export interface Totais {
  fat: number;
  ped: number;
  /** Faturamento ÷ pedidos (null sem pedido). */
  ticket: number | null;
  /** Dias cobertos (o mês de corte conta só até o dia D). */
  dias: number;
}

/** Totais de uma janela; o último mês dela usa a coluna cortada (dia 1..D) quando o período é parcial. */
export function totaisDaJanela(j: Janela, serie: LinhaMes[], cal: Calendario): Totais {
  const porMes = new Map(serie.map((l) => [l.ym, l]));
  let fat = 0;
  let ped = 0;
  for (let v = j.de; v <= j.ate; v++) {
    const l = porMes.get(v);
    if (!l) continue;
    const corta = cal.corte != null && v === j.ate;
    fat += corta ? l.fatC : l.fat;
    ped += corta ? l.pedC : l.ped;
  }
  const f = centavos(fat);
  return { fat: f, ped, ticket: ped > 0 ? f / ped : null, dias: diasDaJanela(j, cal) };
}

const mediana = (v: number[]) => {
  const s = [...v].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
};

export interface Usual {
  /** Mediana da |variação| mês a mês nos 12 meses ATÉ o anterior ao último (a variação em exame não entra na régua), mesmo recorte e, se parcial, mesmos dias. */
  tipica: number | null;
  pares: number;
}

/** O "usual" do recorte: quanto o faturamento costuma variar de um mês para o seguinte. */
export function variacaoTipica(serie: LinhaMes[], ate: Ym, cal: Calendario): Usual {
  const porMes = new Map(serie.map((l) => [l.ym, l]));
  const cortada = cal.corte != null;
  const valor = (l: LinhaMes) => (cortada ? l.fatC : l.fat);
  const pedidos = (l: LinhaMes) => (cortada ? l.pedC : l.ped);
  const abs: number[] = [];
  for (let v = ate - MESES_DO_USUAL + 1; v <= ate - 1; v++) {
    const a = porMes.get(v - 1);
    const b = porMes.get(v);
    if (!a || !b || pedidos(a) < PEDIDOS_MINIMOS_NA_BASE || valor(a) <= 0) continue;
    abs.push(Math.abs((valor(b) - valor(a)) / valor(a)));
  }
  return { tipica: abs.length >= PARES_MINIMOS_DO_USUAL ? mediana(abs) : null, pares: abs.length };
}

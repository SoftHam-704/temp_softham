import type { Dataset } from "../data/load";
import * as C from "./calc";
import { defaultCtx } from "./router";

export interface Check {
  pergunta: string;
  esperado: string;
  obtido: string;
  ok: boolean;
}

const num = (s: string) => Number(s.replace(/[^\d,.\-+]/g, "").replace(",", "."));
const close = (a: number, b: number, tol: number) =>
  Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= tol;

/** Compares app calculations with the respostas_esperadas sheet. */
export function conferir(d: Dataset): Check[] {
  const base = defaultCtx(d);
  return d.esperadas.map((e) => {
    const p = e.pergunta;
    const cliM = p.match(/cliente (\d+)/);
    const per = p.match(/(\d{2})\/(\d{4})\s*[–-]\s*(\d{2})\/(\d{4})/);
    const cli = cliM ? +cliM[1] : base.cli;
    const a = per ? +per[2] * 12 + +per[1] - 1 : base.a,
      b = per ? +per[4] * 12 + +per[3] - 1 : base.b;
    const o = C.salesOf(d, cli);
    let obtido: string = "não sei calcular",
      ok = false;
    const exp = num(e.valor);
    if (/C\/A/.test(p)) {
      const v = C.nonSales(d, cli, base.a, base.b);
      obtido = String(v);
      ok = v === exp;
    } else if (/^Pedidos/.test(p)) {
      const v = C.summarize(o, a, b).pedidos;
      obtido = String(v);
      ok = v === exp;
    } else if (/^Faturamento/.test(p)) {
      const v = C.summarize(o, a, b).fat;
      obtido = v.toFixed(2);
      ok = close(v, exp, 0.005);
    } else if (/^Ticket/.test(p)) {
      const v = C.summarize(o, a, b).ticket ?? NaN;
      obtido = v.toFixed(2);
      ok = close(v, exp, 0.005);
    } else if (/YoY do faturamento/.test(p)) {
      const v =
        C.variation(
          C.summarize(o, base.a, base.b).fat,
          C.summarize(o, base.a - 12, base.b - 12).fat,
        ) ?? NaN;
      obtido = v.toFixed(1);
      ok = close(+v.toFixed(1), exp, 0.001);
    } else if (/Variação do ticket/.test(p)) {
      const n = base.b - base.a + 1;
      const v =
        C.variation(
          C.summarize(o, base.a, base.b).ticket ?? 0,
          C.summarize(o, base.a - n, base.a - 1).ticket ?? 0,
        ) ?? NaN;
      obtido = v.toFixed(1);
      ok = close(+v.toFixed(1), exp, 0.001);
    } else if (/maior (queda|alta)/.test(p)) {
      const ind = C.industryYoY(o, base.a, base.b);
      const x = /queda/.test(p) ? ind[0] : ind[ind.length - 1];
      obtido = `${x.industria} (${x.delta > 0 ? "+" : ""}${x.delta.toFixed(2)})`;
      ok = e.valor.startsWith(x.industria) && close(x.delta, exp, 0.005);
    }
    return { pergunta: p, esperado: e.valor, obtido, ok };
  });
}

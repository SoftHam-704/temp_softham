/** Pure business calculations. Venda = P/F only. */
import type { Dataset, Order, Ym } from "../data/load";
import { ym, ymM, ymY } from "../data/load";

export interface Summary {
  pedidos: number;
  fat: number;
  ticket: number | null;
}
export const range = (a: Ym, b: Ym) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
const inP = (o: { ym: Ym }, a: Ym, b: Ym) => o.ym >= a && o.ym <= b;
export const variation = (cur: number, prev: number) => (prev ? ((cur - prev) / prev) * 100 : null);
export const round2 = (v: number) => Math.round(v * 100) / 100;

export function salesOf(d: Dataset, cli?: number) {
  return d.orders.filter((o) => o.sale && (cli == null || o.cli === cli));
}
export function summarize(orders: Order[], a: Ym, b: Ym): Summary {
  let pedidos = 0,
    fat = 0;
  for (const o of orders)
    if (o.sale && inP(o, a, b)) {
      pedidos++;
      fat += o.liq;
    }
  fat = round2(fat);
  return { pedidos, fat, ticket: pedidos ? fat / pedidos : null };
}
export function nonSales(d: Dataset, cli: number, a: Ym, b: Ym) {
  return d.orders.filter((o) => !o.sale && o.cli === cli && inP(o, a, b)).length;
}
export function monthly(orders: Order[], a: Ym, b: Ym) {
  return range(a, b).map((m) => ({ ym: m, ...summarize(orders, m, m) }));
}
/** Reference month = last month with any sale. */
export function lastMonth(d: Dataset): Ym {
  return d.orders.reduce((mx, o) => (o.sale && o.ym > mx ? o.ym : mx), 0);
}
export function today(d: Dataset): number {
  const last = lastMonth(d);
  return Date.UTC(ymY(last), ymM(last), 0); // last day of reference month
}

export function byIndustry(orders: Order[], a: Ym, b: Ym) {
  const m = new Map<string, number>();
  for (const o of orders)
    if (o.sale && inP(o, a, b)) m.set(o.industria, (m.get(o.industria) ?? 0) + o.liq);
  return m;
}
export function industryYoY(orders: Order[], a: Ym, b: Ym) {
  const cur = byIndustry(orders, a, b),
    prev = byIndustry(orders, a - 12, b - 12);
  const names = new Set([...cur.keys(), ...prev.keys()]);
  return [...names]
    .map((industria) => {
      const c = round2(cur.get(industria) ?? 0),
        p = round2(prev.get(industria) ?? 0);
      return { industria, cur: c, prev: p, delta: round2(c - p) };
    })
    .sort((x, y) => x.delta - y.delta);
}

export function topProducts(d: Dataset, cli: number, a: Ym, b: Ym, n = 10) {
  const saleIds = new Set(d.orders.filter((o) => o.sale && o.cli === cli).map((o) => o.id));
  const acc = new Map<
    string,
    { cod: string; produto: string; industria: string; cur: number; prev: number; qtd: number }
  >();
  for (const it of d.items) {
    if (!saleIds.has(it.ped)) continue;
    const isCur = inP(it, a, b),
      isPrev = inP(it, a - 12, b - 12);
    if (!isCur && !isPrev) continue;
    const e = acc.get(it.cod) ?? {
      cod: it.cod,
      produto: it.produto,
      industria: it.industria,
      cur: 0,
      prev: 0,
      qtd: 0,
    };
    if (isCur) {
      e.cur += it.liq;
      e.qtd += it.qtd;
    } else e.prev += it.liq;
    acc.set(it.cod, e);
  }
  const all = [...acc.values()].map((e) => ({ ...e, var: variation(e.cur, e.prev) }));
  return {
    top: all
      .filter((e) => e.cur > 0)
      .sort((x, y) => y.cur - x.cur)
      .slice(0, n),
    all,
  };
}

export function portfolio(d: Dataset, a: Ym, b: Ym) {
  return d.clients.map((c) => {
    const o = salesOf(d, c.cod);
    const cur = summarize(o, a, b).fat,
      prev = summarize(o, a - 12, b - 12).fat;
    return { ...c, cur, prev, var: variation(cur, prev) };
  });
}

export function abc(d: Dataset, a: Ym, b: Ym) {
  const rows = portfolio(d, a, b)
    .filter((r) => r.cur > 0)
    .sort((x, y) => y.cur - x.cur);
  const total = rows.reduce((s, r) => s + r.cur, 0);
  let acc = 0;
  return rows.map((r) => {
    const before = acc;
    acc += r.cur;
    const cum = (acc / total) * 100;
    const cls = (before / total) * 100 < 80 ? "A" : (before / total) * 100 < 95 ? "B" : "C";
    return { ...r, share: (r.cur / total) * 100, cum, cls };
  });
}

export function metaReal(d: Dataset, year: number) {
  const months = d.metas.filter((m) => m.ano === year).map((m) => m.mes);
  const last = lastMonth(d);
  const maxM = ymY(last) === year ? ymM(last) : Math.max(...months);
  const real = byIndustry(d.orders, ym(year, 1), ym(year, maxM));
  const names = [...new Set(d.metas.filter((m) => m.ano === year).map((m) => m.industria))];
  return {
    maxM,
    rows: names
      .map((industria) => {
        const meta = d.metas
          .filter((m) => m.ano === year && m.industria === industria && m.mes <= maxM)
          .reduce((s, m) => s + m.valor, 0);
        const r = real.get(industria) ?? 0;
        return { industria, meta, real: round2(r), ating: meta ? (r / meta) * 100 : null };
      })
      .sort((x, y) => (y.ating ?? 0) - (x.ating ?? 0)),
  };
}

export function seasonality(d: Dataset) {
  const per = Array.from({ length: 12 }, () => ({ sum: 0, months: new Set<number>() }));
  for (const o of d.orders)
    if (o.sale) {
      const e = per[ymM(o.ym) - 1];
      e.sum += o.liq;
      e.months.add(o.ym);
    }
  return per.map((e, i) => ({ mes: i + 1, media: e.months.size ? e.sum / e.months.size : 0 }));
}

/** R5: active client beyond 1.5× its usual purchase interval. */
export function lateClients(d: Dataset) {
  const now = today(d),
    DAY = 86400000;
  return d.clients
    .filter((c) => c.ativo)
    .flatMap((c) => {
      const days = [...new Set(salesOf(d, c.cod).map((o) => o.date.t))].sort((a, b) => a - b);
      if (days.length < 3) return [];
      const gaps = days.slice(1).map((t, i) => (t - days[i]) / DAY);
      const interval = gaps.reduce((s, g) => s + g, 0) / gaps.length;
      const since = Math.round((now - days[days.length - 1]) / DAY);
      const lastYm = ym(
        new Date(days[days.length - 1]).getUTCFullYear(),
        new Date(days[days.length - 1]).getUTCMonth() + 1,
      );
      const prev12 = summarize(salesOf(d, c.cod), lastYm - 11, lastYm).fat / 12;
      return since > 1.5 * interval
        ? [
            {
              ...c,
              interval,
              since,
              ratio: since / interval,
              mensal: prev12,
              last: days[days.length - 1],
            },
          ]
        : [];
    })
    .sort((a, b) => b.since - a.since);
}

export function trendSlopePct(values: number[]) {
  const n = values.length,
    xs = values.map((_, i) => i);
  const mx = (n - 1) / 2,
    my = values.reduce((s, v) => s + v, 0) / n;
  let num = 0,
    den = 0;
  xs.forEach((x, i) => {
    num += (x - mx) * (values[i] - my);
    den += (x - mx) ** 2;
  });
  return my ? (num / den / my) * 100 : 0;
}

export function avgDiscount(d: Dataset, cli: number, a: Ym, b: Ym) {
  const ids = new Set(
    d.orders.filter((o) => o.sale && o.cli === cli && inP(o, a, b)).map((o) => o.id),
  );
  let br = 0,
    lq = 0;
  for (const it of d.items)
    if (ids.has(it.ped)) {
      br += it.bruto;
      lq += it.liq;
    }
  return br ? (1 - lq / br) * 100 : null;
}

export function sectorIndex(d: Dataset) {
  return d.benchmark
    .filter((b) => /indice de vendas|índice de vendas/i.test(b.indicador) && b.valor != null)
    .map((b) => {
      const [y, m] = b.periodo.split("-").map(Number);
      return { ym: ym(y, m), valor: b.valor as number };
    });
}

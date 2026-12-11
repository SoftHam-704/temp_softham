/**
 * Cálculos PUROS das rotinas sobre agregados que o banco já devolveu: curva ABC e meta × realizado. Nenhuma regra de
 * venda é recalculada: o realizado vem da `vw_vendas` (P e F, soma dos itens) e a meta da `vw_metas`.
 */
import type { DadosDeMetas, LinhaDeCategoria } from "./tipos";

/**
 * Corte da curva ABC: A = até 80% do faturamento acumulado, B = até 95%, C = o resto (mesmo corte do Pareto do gráfico
 * livre). DECISÃO FIRMADA (Hamilton, 22/10/2026): segue o Teorema de Pareto — A = itens que somam até 80% do valor
 * acumulado, B = de 80% a 95%, C = os 5% finais. O item que cruza o limite fica na classe de cima (decide o acumulado
 * ANTES dele). O 70/90 que o V1 usa em um ranking de clientes (`bi.controller.ts:1731-1734`) NÃO vale.
 */
export const CORTE_ABC = { a: 80, b: 95 } as const;
export const AVISO_DO_CORTE_ABC =
  "Curva ABC (Pareto): A até 80% do faturamento acumulado, B até 95%, C o resto.";

export type ClasseAbc = "A" | "B" | "C";
export interface ResumoDaClasse {
  cls: ClasseAbc;
  itens: number;
  valor: number;
  /** % dos itens e % do faturamento total (0..100). */
  pctItens: number;
  pctValor: number;
}
export interface Abc {
  total: number;
  n: number;
  classes: ResumoDaClasse[];
}

const arred2 = (v: number) => Math.round(v * 100) / 100;

/**
 * A classe de um item pelo acumulado ANTES dele (em %, 0..100): A se ainda < 80%, B se < 95%, senão C. É A convenção
 * única da curva: o item que CRUZA o limite fica na classe de cima, porque quem decide é o que já havia acumulado antes.
 */
export const classeDoAcumulado = (
  antesPct: number,
  corte: { a: number; b: number } = CORTE_ABC,
): ClasseAbc => (antesPct < corte.a ? "A" : antesPct < corte.b ? "B" : "C");

/**
 * Classifica da maior para a menor: um item é A se o acumulado ANTES dele ainda é menor que 80% do total (a mesma regra do
 * Pareto desenhado), B se menor que 95%, senão C. Desempate por rótulo, como o motor do gráfico livre.
 */
export function classificarAbc(
  linhas: readonly LinhaDeCategoria[],
  corte: { a: number; b: number } = CORTE_ABC,
): Abc {
  const ordenadas = [...linhas].sort(
    (x, y) => y.v - x.v || x.l.localeCompare(y.l, "pt-BR") || x.k.localeCompare(y.k),
  );
  const total = arred2(ordenadas.reduce((s, x) => s + x.v, 0));
  const soma: Record<ClasseAbc, { itens: number; valor: number }> = {
    A: { itens: 0, valor: 0 },
    B: { itens: 0, valor: 0 },
    C: { itens: 0, valor: 0 },
  };
  let acumulado = 0;
  for (const x of ordenadas) {
    const antes = total ? (acumulado / total) * 100 : 0;
    const cls = classeDoAcumulado(antes, corte);
    soma[cls].itens++;
    soma[cls].valor += x.v;
    acumulado += x.v;
  }
  const n = ordenadas.length;
  const classes = (["A", "B", "C"] as const).map((cls): ResumoDaClasse => ({
    cls,
    itens: soma[cls].itens,
    valor: arred2(soma[cls].valor),
    pctItens: n ? (soma[cls].itens / n) * 100 : 0,
    pctValor: total ? (soma[cls].valor / total) * 100 : 0,
  }));
  return { total, n, classes };
}

/* ── Meta × realizado ─────────────────────────────────────────────────────────────────────────────────────────────── */

export interface MetaPorMes {
  mes: number;
  meta: number;
  realizado: number;
}
export interface MetaPorIndustria {
  id: number;
  industria: string;
  metaAno: number;
  /** Só os meses fechados. */
  metaFechados: number;
  realizadoFechados: number;
  /** % atingido nos meses fechados (null sem meta fechada). */
  pct: number | null;
  /** Quanto falta para a meta dos meses fechados (0 se já atingiu). */
  falta: number;
}
export interface VendidoSemMeta {
  id: number;
  industria: string;
  ativa: boolean;
  valor: number;
}
export interface ResultadoDeMetas {
  ano: number;
  mesesFechados: number;
  porMes: MetaPorMes[];
  porIndustria: MetaPorIndustria[];
  semMeta: VendidoSemMeta[];
  totais: {
    metaAno: number;
    metaFechados: number;
    realizadoFechados: number;
    pct: number | null;
    realizadoAno: number;
  };
  /** Meta do ano de indústrias INATIVAS (fora do atingimento) e quantas são. */
  metaDeInativas: { valor: number; industrias: number };
}

/**
 * Meta × realizado do ano. Realizado = P e F das indústrias ATIVAS que têm meta no ano (soma dos itens, todo mês);
 * o vendido de indústria ativa SEM meta e o de indústria inativa ficam à parte (`semMeta`). O atingimento conta só
 * os meses FECHADOS.
 */
export function calcularMetas(
  d: DadosDeMetas,
  ano: number,
  mesesFechados: number,
): ResultadoDeMetas {
  const ativasComMeta = new Map<number, string>();
  const inativasComMeta = new Map<number, number>();
  for (const m of d.metas) {
    if (m.ativa) ativasComMeta.set(m.industriaId, m.industria);
    else inativasComMeta.set(m.industriaId, (inativasComMeta.get(m.industriaId) ?? 0) + m.meta);
  }
  const metaDe = new Map<number, number[]>();
  for (const m of d.metas) {
    if (!ativasComMeta.has(m.industriaId)) continue;
    const v = metaDe.get(m.industriaId) ?? Array<number>(13).fill(0);
    v[m.mes] = (v[m.mes] ?? 0) + m.meta;
    metaDe.set(m.industriaId, v);
  }
  const realDe = new Map<number, number[]>();
  const semMetaMap = new Map<number, VendidoSemMeta>();
  for (const r of d.realizado) {
    if (ativasComMeta.has(r.industriaId)) {
      const v = realDe.get(r.industriaId) ?? Array<number>(13).fill(0);
      v[r.mes] = (v[r.mes] ?? 0) + r.valor;
      realDe.set(r.industriaId, v);
    } else {
      const s = semMetaMap.get(r.industriaId) ?? {
        id: r.industriaId,
        industria: r.industria,
        ativa: r.ativa,
        valor: 0,
      };
      s.valor += r.valor;
      semMetaMap.set(r.industriaId, s);
    }
  }
  const soma = (m: Map<number, number[]>, mes: number) =>
    [...m.values()].reduce((s, v) => s + (v[mes] ?? 0), 0);
  const porMes: MetaPorMes[] = Array.from({ length: 12 }, (_, i) => ({
    mes: i + 1,
    meta: arred2(soma(metaDe, i + 1)),
    realizado: arred2(soma(realDe, i + 1)),
  }));
  const ate = (v: number[] | undefined, n: number) => {
    let t = 0;
    for (let m = 1; m <= n; m++) t += v?.[m] ?? 0;
    return t;
  };
  const porIndustria = [...ativasComMeta]
    .map(([id, industria]): MetaPorIndustria => {
      const metaFechados = arred2(ate(metaDe.get(id), mesesFechados));
      const realizadoFechados = arred2(ate(realDe.get(id), mesesFechados));
      return {
        id,
        industria,
        metaAno: arred2(ate(metaDe.get(id), 12)),
        metaFechados,
        realizadoFechados,
        pct: metaFechados > 0 ? (realizadoFechados / metaFechados) * 100 : null,
        falta: arred2(Math.max(0, metaFechados - realizadoFechados)),
      };
    })
    .sort((a, b) => b.metaAno - a.metaAno || a.industria.localeCompare(b.industria, "pt-BR"));
  const metaFechados = arred2(porIndustria.reduce((s, x) => s + x.metaFechados, 0));
  const realizadoFechados = arred2(porIndustria.reduce((s, x) => s + x.realizadoFechados, 0));
  const semMeta = [...semMetaMap.values()]
    .map((x) => ({ ...x, valor: arred2(x.valor) }))
    .filter((x) => x.valor !== 0)
    .sort((a, b) => b.valor - a.valor || a.industria.localeCompare(b.industria, "pt-BR"));
  return {
    ano,
    mesesFechados,
    porMes,
    porIndustria,
    semMeta,
    totais: {
      metaAno: arred2(porIndustria.reduce((s, x) => s + x.metaAno, 0)),
      metaFechados,
      realizadoFechados,
      pct: metaFechados > 0 ? (realizadoFechados / metaFechados) * 100 : null,
      realizadoAno: arred2(porMes.reduce((s, x) => s + x.realizado, 0)),
    },
    metaDeInativas: {
      valor: arred2([...inativasComMeta.values()].reduce((s, v) => s + v, 0)),
      industrias: inativasComMeta.size,
    },
  };
}

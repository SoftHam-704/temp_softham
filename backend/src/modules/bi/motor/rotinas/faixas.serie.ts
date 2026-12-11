/**
 * Séries que calibram a FAIXA dos KPIs — PURAS (SQL só como texto, sem pool). Cada série é o indicador como ele teria
 * aparecido em cada um dos últimos 12 FECHAMENTOS mensais (só meses fechados), do mais antigo ao mais recente.
 *  - atingimento da meta: YTD no fim de cada mês, pela MESMA regra de `calcularMetas` (indústrias ativas com meta);
 *  - variação do faturamento: 12 meses × os 12 anteriores, no fim de cada mês (precisa de 35 meses de faturamento);
 *  - % de inativos da carteira: inativos ÷ base inteira no fim de cada mês (precisa de `MESES_DA_BASE_DA_CARTEIRA` meses de histórico antes de cada ponto).
 * Ponto sem base (meta zero, 12 meses anteriores fora da cobertura da view) NÃO entra: série curta vira "histórico curto".
 */
import { ymM, ymY, type Ym } from "../data/load";
import { consultaDe } from "../chart/fonte-vendas";
import { Params, YM, onde, type Consulta } from "../chart/sql";
import { MESES_DA_BASE_DA_CARTEIRA } from "../descobertas/pisos";
import { FECHAMENTOS_PARA_CALIBRAR } from "./faixas";
import { calcularMetas } from "./calculos";
import type { Escopo } from "./escopo";
import { variacaoPct, type Janelas } from "./periodo";
import type { DadosDeMetas } from "./tipos";

export type IndicadorComSerie = "atingimento_meta" | "variacao" | "pct_inativos";

/** Os últimos `n` meses FECHADOS (cronológico): o mês do "dados até" só conta quando já terminou. */
export function fechamentosDe(
  j: Pick<Janelas, "ate" | "parcial">,
  n = FECHAMENTOS_PARA_CALIBRAR,
): Ym[] {
  const ultimo = j.parcial ? j.ate - 1 : j.ate;
  return Array.from({ length: n }, (_, i) => ultimo - (n - 1) + i);
}

/** Anos de meta que a série precisa ler (do ano do 1º ao do último fechamento). */
export function anosDosFechamentos(fech: readonly Ym[]): number[] {
  if (!fech.length) return [];
  const a = ymY(fech[0]!);
  const b = ymY(fech[fech.length - 1]!);
  return Array.from({ length: b - a + 1 }, (_, i) => a + i);
}

/** Atingimento YTD no fim de cada fechamento; `porAno` = metas e realizado do ano (ausente = sem meta nesse ano). */
export function serieDeAtingimento(
  porAno: ReadonlyMap<number, DadosDeMetas>,
  fech: readonly Ym[],
): number[] {
  const out: number[] = [];
  for (const f of fech) {
    const ano = ymY(f);
    const d = porAno.get(ano);
    if (!d?.temMetas) continue;
    const pct = calcularMetas(d, ano, ymM(f)).totais.pct;
    if (pct != null && Number.isFinite(pct)) out.push(pct);
  }
  return out;
}

/**
 * Variação 12m × 12m anterior no fim de cada fechamento. `mensal` = faturamento por mês (mês ausente = 0). Os 12 meses
 * anteriores só valem se a view já tinha dado desde o 1º deles (`inicioDaView`): sem isso a base é parcial e a variação
 * sairia inflada (a view não traz o histórico anterior à carga).
 */
export function serieDeVariacao(
  mensal: ReadonlyMap<Ym, number>,
  fech: readonly Ym[],
  inicioDaView: Ym | null,
): number[] {
  if (inicioDaView == null) return [];
  const soma = (de: Ym, ate: Ym) => {
    let t = 0;
    for (let v = de; v <= ate; v++) t += mensal.get(v) ?? 0;
    return t;
  };
  const out: number[] = [];
  for (const f of fech) {
    if (f - 23 < inicioDaView) continue;
    const v = variacaoPct(soma(f - 11, f), soma(f - 23, f - 12));
    if (v != null) out.push(v);
  }
  return out;
}

/**
 * % de inativos no fim de cada fechamento. `linhas` = base e inativos de cada fim de mês (aaaa-mm-dd), como a consulta os
 * devolve. Só vale o ponto cuja janela da base (`MESES_DA_BASE_DA_CARTEIRA` meses) começa depois do início da view (`inicioDaView`): antes disso a base seria
 * parcial e o % sairia enviesado. Ponto sem base fica de fora: série curta vira "histórico curto".
 */
export function serieDeInativos(
  linhas: ReadonlyArray<{ fim: string; base: number; inativos: number }>,
  fech: readonly Ym[],
  inicioDaView: Ym | null,
): number[] {
  if (inicioDaView == null) return [];
  const porMes = new Map<Ym, { base: number; inativos: number }>();
  for (const l of linhas) {
    const m = /^(\d{4})-(\d{2})/.exec(l.fim);
    if (m) porMes.set(Number(m[1]) * 12 + Number(m[2]) - 1, l);
  }
  const out: number[] = [];
  for (const f of fech) {
    if (f - (MESES_DA_BASE_DA_CARTEIRA - 1) < inicioDaView) continue;
    const l = porMes.get(f);
    if (l && l.base > 0) out.push((l.inativos / l.base) * 100);
  }
  return out;
}

/* ── SQL (só SELECT, data literal validada, filtros pelo MESMO `onde()` do resto) ─────────────────────────────────── */

const DATA_VALIDA = /^\d{4}-\d{2}-\d{2}$/;
const dl = (v: string) => {
  if (!DATA_VALIDA.test(v)) throw new Error("data inválida");
  return `date '${v}'`;
};
const isoDoYm = (v: Ym) => `${ymY(v)}-${String(ymM(v)).padStart(2, "0")}-01`;

/** Faturamento por mês de `de` até o fim de `ate` (Ym inclusivos), sob as dimensões do filtro global (sem período). */
export function consultaFaturamentoMensal(
  schema: string,
  de: Ym,
  ate: Ym,
  esc?: Pick<Escopo, "dimensoes">,
): Consulta {
  return consultaDe(schema, (r) => {
    const p = new Params();
    const w = esc ? onde(esc.dimensoes, { metas: false, exigirMes: false }, p) : [];
    return {
      sql:
        `select ${YM}::int as k, coalesce(sum(valor), 0)::float8 as v from ${r.tabela} ` +
        `where mes is not null and data >= ${dl(isoDoYm(de))} and data < ${dl(isoDoYm(ate + 1))}` +
        `${w.length ? ` and ${w.join(" and ")}` : ""} group by 1 order by 1`,
      params: p.valores,
    };
  });
}

/** Primeiro mês com venda na view inteira (sem filtro): onde começa o histórico que existe. */
export function consultaInicioDaView(schema: string): Consulta {
  return consultaDe(schema, (r) => ({
    sql: `select to_char(min(mes), 'YYYY-MM-DD') as ini from ${r.tabela} where mes is not null`,
    params: [],
  }));
}

/**
 * Série diária que alimenta a PROJEÇÃO da meta — PURA (SQL só como texto, sem pool). Uma consulta agregada: faturamento
 * por (mês, dia) dos 12 meses FECHADOS anteriores ao mês aberto e do próprio mês aberto até o "dados até", só das
 * indústrias da meta (as ativas que têm meta no ano, a mesma população de `calcularMetas`). A regra de venda mora na
 * view (P e F); aqui só se soma.
 */
import { ymM, ymY, type Ym } from "../data/load";
import { consultaDe } from "../chart/fonte-vendas";
import { Params, YM, type Consulta } from "../chart/sql";
import { MESES_DE_PERFIL } from "./projecao";
import type { Janelas } from "./periodo";

/** Faturamento de um dia (NÃO acumulado) de um mês. */
export interface LinhaDiaria {
  ym: Ym;
  dia: number;
  valor: number;
}

const DATA_VALIDA = /^\d{4}-\d{2}-\d{2}$/;
const dl = (v: string) => {
  if (!DATA_VALIDA.test(v)) throw new Error("data inválida");
  return `date '${v}'`;
};
const isoDoYm = (v: Ym) => `${ymY(v)}-${String(ymM(v)).padStart(2, "0")}-01`;

/**
 * Do dia 1 do mês (aberto − 12) até o "dados até" (inclusive). Só faz sentido com o mês aberto (`j.parcial`): sem ele não
 * há o que projetar e a consulta nem deve rodar (quem chama confere).
 */
export function consultaSerieDiariaDaProjecao(
  schema: string,
  j: Pick<Janelas, "ate" | "ultimoDia">,
  industriaIds: number[],
): Consulta {
  if (!Array.isArray(industriaIds) || industriaIds.some((x) => !Number.isInteger(x)))
    throw new Error("indústria inválida");
  const u = j.ultimoDia;
  const fim = `${u.y}-${String(u.m).padStart(2, "0")}-${String(u.d).padStart(2, "0")}`;
  return consultaDe(schema, (r) => {
    const p = new Params();
    return {
      sql:
        `select ${YM}::int as k, extract(day from data)::int as d, coalesce(sum(valor), 0)::float8 as v ` +
        `from ${r.tabela} where mes is not null and data >= ${dl(isoDoYm(j.ate - MESES_DE_PERFIL))} ` +
        `and data <= ${dl(fim)} and industria_id = any(${p.add(industriaIds, "int[]")}) group by 1, 2 order by 1, 2`,
      params: p.valores,
    };
  });
}

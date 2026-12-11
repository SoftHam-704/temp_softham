/**
 * SQL dos cartões novos da aba Indústrias (F8b mapa de calor, F8c concentração) — PURO, só SELECT, mesma disciplina de
 * `consultas.ts`: fragmentos fixos, valores de filtro como `$n` (via `onde()` do gráfico livre), datas só por `dl`, schema só
 * por `consultaDe` (resumo por pedido: nada aqui usa o item). Só indústrias ATIVAS (`industria_ativa` da view), porque os dois cartões falam do que o representante trabalha
 * hoje; a janela é a de MESES do motor (o pedido com data futura conta no mês em que cai).
 */
import { consultaDe } from "../chart/fonte-vendas";
import { TXT, Params, type Consulta, YM } from "../chart/sql";
import { AGREGADO, dimensoes, dl, eE, faixasSql } from "./consultas";
import type { Escopo } from "./escopo";
import type { Janelas } from "./periodo";
import type { Metrica } from "./tipos";

/** Quantas indústrias o mapa mostra (as maiores): acima disso a grade deixa de caber na altura do piso de tela. */
export const INDUSTRIAS_NO_HEATMAP = 12;

const janelaDeMeses = (j: Janelas, esc?: Escopo) =>
  esc?.comPeriodo
    ? faixasSql(esc.M)
    : `(data >= ${dl(j.meses.de)} and data < ${dl(j.meses.ateExclusivo)})`;

/** Id nulo vira 0 (nunca perde linha na junção); o rótulo é o nome da indústria. */
const IND = "coalesce(industria_id, 0)";

/** Venda por indústria ativa × mês, só das `INDUSTRIAS_NO_HEATMAP` maiores do recorte (posição e total de indústrias junto). */
export function consultaHeatmapDeIndustrias(
  schema: string,
  j: Janelas,
  esc?: Escopo,
  metrica: Metrica = "valores",
): Consulta {
  return consultaDe(schema, (r) => {
    const p = new Params();
    const dim = eE(dimensoes(p, esc));
    return {
      sql:
        `with g as (select ${IND} as k, min(${TXT("industria")}) as l, ${YM}::int as ym, ${AGREGADO(metrica)} as v ` +
        `from ${r.tabela} where mes is not null and industria_ativa and ${janelaDeMeses(j, esc)}${dim} group by 1, 3), ` +
        `t as (select k, row_number() over (order by sum(v) desc, k)::int as pos, count(*) over ()::int as n from g group by k) ` +
        `select g.k, g.l, g.ym, round(g.v::numeric, 2)::float8 as v, t.pos, t.n from g join t on t.k = g.k ` +
        `where t.pos <= ${INDUSTRIAS_NO_HEATMAP} order by t.pos, g.ym`,
      params: p.valores,
    };
  });
}

/** Por indústria ativa: total, clientes distintos e a soma dos 1, 3 e 5 maiores clientes, no recorte (maiores primeiro). */
export function consultaConcentracaoPorIndustria(
  schema: string,
  j: Janelas,
  esc?: Escopo,
  metrica: Metrica = "valores",
): Consulta {
  return consultaDe(schema, (rel) => {
    const p = new Params();
    const dim = eE(dimensoes(p, esc));
    return {
      sql:
        `with c as (select ${IND} as k, min(${TXT("industria")}) as l, cliente_id, ${AGREGADO(metrica)} as v ` +
        `from ${rel.tabela} where industria_ativa and ${janelaDeMeses(j, esc)}${dim} group by 1, cliente_id), ` +
        `r as (select k, l, v, row_number() over (partition by k order by v desc, cliente_id) as pos from c) ` +
        `select k, min(l) as l, round(sum(v)::numeric, 2)::float8 as total, count(*)::int as clientes, ` +
        `round(coalesce(sum(v) filter (where pos <= 1), 0)::numeric, 2)::float8 as top1, ` +
        `round(coalesce(sum(v) filter (where pos <= 3), 0)::numeric, 2)::float8 as top3, ` +
        `round(coalesce(sum(v) filter (where pos <= 5), 0)::numeric, 2)::float8 as top5 ` +
        `from r group by k having sum(v) > 0 order by sum(v) desc, k`,
      params: p.valores,
    };
  });
}

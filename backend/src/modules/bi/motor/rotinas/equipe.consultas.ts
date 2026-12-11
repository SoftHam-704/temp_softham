/**
 * SQL da aba Equipe — PURO, só SELECT, mesma disciplina de `consultas.ts`: data só por `dl` (literal calculado a partir do
 * "dados até", nunca do usuário), valores de filtro como `$n` (via `onde()` do gráfico livre), schema só por `consultaDe`.
 *  - CARTEIRA: um cliente por linha (`cliente_ativo` e `industria_ativa`: é a fila de "agir agora"), com a última compra na
 *    janela FIXA de `MESES_DA_BASE_DA_CARTEIRA` meses até o "dados até" (o período do filtro global não vale). A classificação (inativo = mais de `DIAS_PARA_INATIVO` dias)
 *    é de `equipe.ts`. Lê o resumo por pedido (a carteira é atributo do cliente desde o PERF3B); com filtro de Linha cai
 *    sozinho na view (`consultaDe`). O filtro de VENDEDOR vale como dono da carteira (`vendedor_carteira_id`).
 *  - RANKING: vendas por AUTORIA (`vendedor_autoria_id`), só quem cumpre metas, realizado × mesmos dias da base.
 *  - SÉRIE: o % de inativos como teria aparecido no fim de cada um dos últimos fechamentos (calibra a faixa do KPI).
 */
import { consultaDe } from "../chart/fonte-vendas";
import { Params, TXT, onde, type Consulta } from "../chart/sql";
import { lerDia, type Dia } from "../descobertas/tempo";
import { DIAS_PARA_INATIVO } from "../descobertas/pisos";
import { AGREGADO, dimensoes, dl, eE, faixasSql } from "./consultas";
import { inicioDaBase } from "./equipe";
import type { Escopo } from "./escopo";
import { isoDe, type Janelas } from "./periodo";
import type { Metrica } from "./tipos";

const SCHEMA_VALIDO = /^[a-z][a-z0-9_]{1,40}$/;

/** O modo de vendedor do BI do tenant (`vw_config_bi`): "1x1" (um dono por cliente) ou "1xN". */
export function consultaModoDoVendedor(schema: string): Consulta {
  if (typeof schema !== "string" || !SCHEMA_VALIDO.test(schema)) throw new Error("schema inválido");
  return {
    sql: `select modo_vendedor::text as modo from "${schema}".vw_config_bi limit 1`,
    params: [],
  };
}

/** Dimensões do filtro global para a carteira: o vendedor do filtro é o DONO da carteira, não o autor do pedido. */
export function dimensoesDaCarteira(p: Params, esc?: Escopo): string[] {
  const { vendedorId, ...resto } = esc?.dimensoes ?? {};
  const w = onde(resto, { metas: false, exigirMes: false }, p);
  if (vendedorId?.length) {
    if (vendedorId.some((x) => !Number.isInteger(x))) throw new Error("vendedor inválido");
    w.push(`vendedor_carteira_id = any(${p.add(vendedorId, "int[]")})`);
  }
  return w;
}

/**
 * Um cliente por linha: quem comprou nos `MESES_DA_BASE_DA_CARTEIRA` meses até o "dados até" (cliente e indústria ativos), com a carteira e a última
 * compra. `cumpre` = o dono da carteira não está marcado como "não cumpre metas" (o coringa legado, ex.: x99, é falso).
 */
export function consultaCarteira(schema: string, j: Janelas, esc?: Escopo): Consulta {
  const de = isoDe(inicioDaBase(j.ultimoDia));
  const ate = isoDe(j.ultimoDia);
  return consultaDe(schema, (r) => {
    const p = new Params();
    const dim = eE(dimensoesDaCarteira(p, esc));
    return {
      sql:
        `select cliente_id::int as id, min(vendedor_carteira_id)::int as vid, ` +
        `min(${TXT("vendedor_carteira")}) as vnome, bool_and(vendedor_carteira_cumpre_metas is not false) as cumpre, ` +
        `to_char(max(data), 'YYYY-MM-DD') as ult from ${r.tabela} ` +
        `where cliente_ativo and industria_ativa and cliente_id is not null ` +
        `and data >= ${dl(de)} and data <= ${dl(ate)}${dim} group by cliente_id order by cliente_id`,
      params: p.valores,
    };
  });
}

/**
 * Vendas por vendedor (AUTORIA): realizado × mesmos dias da base, só de quem cumpre metas (o coringa/promotor fica fora e é
 * contado à parte). Devolve UMA linha por vendedor, com os totais do recorte (sem os que não cumprem) e o que ficou de fora
 * repetidos; sem vendedor nenhum a consulta ainda devolve uma linha só com o que ficou de fora.
 */
export function consultaRankingDeVendedores(
  schema: string,
  j: Janelas,
  limite: number,
  esc?: Escopo,
  metrica: Metrica = "valores",
): Consulta {
  if (!Number.isInteger(limite) || limite < 1 || limite > 200) throw new Error("limite inválido");
  const aDe = dl(j.atual.de);
  const aAte = dl(j.atual.ate);
  const pDe = dl(j.anterior.de);
  const pAte = dl(j.anterior.ate);
  const A = esc?.comPeriodo ? faixasSql(esc.A) : `(data >= ${aDe} and data <= ${aAte})`;
  const P = esc?.comPeriodo ? faixasSql(esc.P) : `(data >= ${pDe} and data <= ${pAte})`;
  const janela = esc?.comPeriodo ? `(${A} or ${P})` : `data >= ${pDe} and data <= ${aAte}`;
  return consultaDe(schema, (r) => {
    const p = new Params();
    const dimW = eE(dimensoes(p, esc));
    return {
      sql:
        `with g as (select coalesce(vendedor_autoria_id, 0) as k, min(${TXT("vendedor_autoria")}) as l, ` +
        `bool_and(vendedor_autoria_cumpre_metas is not false) as cumpre, ` +
        `${AGREGADO(metrica, A)} as va, ${AGREGADO(metrica, P)} as vp from ${r.tabela} where ${janela}${dimW} group by 1), ` +
        `f as (select (count(*) filter (where va <> 0 or vp <> 0))::int as fn, ` +
        `round(coalesce(sum(va), 0)::numeric, 2)::float8 as fv from g where not cumpre), ` +
        `r as (select k, l, va, vp, round((sum(va) over ())::numeric, 2)::float8 as ta, ` +
        `round((sum(vp) over ())::numeric, 2)::float8 as tp, count(*) over ()::int as n from g ` +
        `where cumpre and (va <> 0 or vp <> 0)) ` +
        `select r.k::int as k, r.l, r.va, r.vp, r.ta, r.tp, r.n, f.fn, f.fv from f left join r on true ` +
        `order by r.va desc nulls last, r.k limit ${limite}`,
      params: p.valores,
    };
  });
}

/**
 * Série do % de inativos: para cada fim de mês (aaaa-mm-dd), a base e os inativos COMO ERAM naquele dia (mesma regra:
 * `MESES_DA_BASE_DA_CARTEIRA` meses até o dia, inativo com mais de `DIAS_PARA_INATIVO` dias sem comprar). A janela de cada ponto vem de `inicioDaBase` (a mesma da carteira).
 * Cliente e indústria ATIVOS são os de hoje (o cadastro não guarda histórico do status).
 */
export function consultaSerieDeInativos(
  schema: string,
  fimDosMeses: readonly string[],
  esc?: Escopo,
): Consulta {
  const dias = fimDosMeses.map((f) => {
    const d = lerDia(f);
    if (!d) throw new Error("data inválida");
    return { fim: f, ini: isoDe(inicioDaBase(d as Dia)) };
  });
  if (!dias.length) throw new Error("sem fechamentos");
  const primeiro = dias.reduce((a, b) => (a.ini < b.ini ? a : b)).ini;
  const ultimo = dias.reduce((a, b) => (a.fim > b.fim ? a : b)).fim;
  return consultaDe(schema, (r) => {
    const p = new Params();
    const dim = eE(dimensoesDaCarteira(p, esc));
    const e = dias.map((d) => `(${dl(d.fim)}, ${dl(d.ini)})`).join(", ");
    return {
      sql:
        `with d as (select cliente_id, data from ${r.tabela} where cliente_ativo and industria_ativa ` +
        `and cliente_id is not null and data >= ${dl(primeiro)} and data <= ${dl(ultimo)}${dim} group by 1, 2), ` +
        `e(fim, ini) as (values ${e}), ` +
        `x as (select e.fim, d.cliente_id, max(d.data) as ult from e join d on d.data <= e.fim and d.data >= e.ini group by 1, 2) ` +
        `select to_char(fim, 'YYYY-MM-DD') as fim, count(*)::int as base, ` +
        `(count(*) filter (where fim - ult > ${DIAS_PARA_INATIVO}))::int as inativos from x group by fim order by fim`,
      params: p.valores,
    };
  });
}

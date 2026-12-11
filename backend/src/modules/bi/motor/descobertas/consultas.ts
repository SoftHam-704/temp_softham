/**
 * SQL do motor de descobertas — PURO, só SELECT. Mesma disciplina do compilador do gráfico livre (`chart/sql.ts`):
 * fragmentos fixos da lista branca, valores sempre como parâmetro ($n), schema só pelo `relacaoDe`. Os filtros do pedido
 * (indústria, UF, cliente, vendedor, e a regra "cumpre metas") entram pelo MESMO `onde` do gráfico; o período é
 * montado aqui, porque cada leitura compara janelas.
 *
 * Três consultas, uma por lente, que rodam em paralelo. A view é pesada (~1,5 s por varredura de 24 meses), então cada
 * uma lê SÓ a sua janela e só as colunas de que precisa: lê a fonte uma vez (CTE `f`), resume por pedido (CTE `p`: um
 * pedido tem uma data, um cliente, uma indústria e uma UF) e agrega a partir de `p`. A fonte é a mais barata que serve
 * (`consultaDe`): as lentes que não usam o item leem o resumo por pedido (o de grupo, quando a decomposição é por grupo).
 */
import { ymM, ymY, type Ym } from "../data/load";
import { aplicaRegraDeMetas } from "../chart/run";
import { consultaDe, type Relacao } from "../chart/fonte-vendas";
import { DIM_SQL, Params, TXT, YM, consultaFuturos, onde, type Consulta } from "../chart/sql";
import type { ChartSpec, Filtros } from "../chart/spec";
import {
  AINDA_COMPRA_DIAS,
  COMPRAS_MINIMAS_DA_MARCA,
  DIAS_DE_COMPRA_NA_BASE,
  DIAS_DO_MES_DO_RITMO,
  JANELA_RECENTE_DIAS,
  MARCAS_LARGADAS_MINIMAS,
  DIAS_ANTES_DO_SILENCIO,
  MESES_ATIVOS_NA_BASE,
  MESES_DA_SERIE_AGIR_AGORA,
  QUEDA_MINIMA_DO_RITMO,
  RAZAO_MINIMA_DO_RELOGIO,
  RECOMPRAS_MINIMAS,
  SILENCIO_EM_CICLOS,
  SILENCIO_MINIMO_DIAS,
} from "./pisos";
import type { DimDecomp, ParametrosAgirAgora, ParametrosDeDecomposicao } from "./tipos";
import { ymDe, type Dia, type Janela } from "./tempo";

const DIA = "extract(day from data)::int";

function filtrosDoPedido(spec: ChartSpec): Filtros {
  const { de: _de, ate: _ate, ...resto } = spec.filtros;
  void _de;
  void _ate;
  return resto;
}
const opcoesDe = (spec: ChartSpec) => ({ metas: aplicaRegraDeMetas(spec), exigirMes: true });

const DIMS_PERMITIDAS: readonly DimDecomp[] = ["industria", "cliente", "grupo", "uf"];
/** Dimensões do PEDIDO (valem em `p`); `grupo` é do item e sai direto de `fg`. */
const DO_PEDIDO: readonly DimDecomp[] = ["industria", "cliente", "uf"];

/** `f` (itens da janela) e `p` (um pedido por linha), com as colunas de dimensão pedidas. */
function leitura(
  rel: Relacao,
  spec: ChartSpec,
  p: Params,
  de: Ym,
  ate: Ym,
  dims: readonly DimDecomp[],
) {
  const w = onde(filtrosDoPedido(spec), opcoesDe(spec), p);
  w.push(`${YM} >= ${p.add(de, "int")}`, `${YM} <= ${p.add(ate, "int")}`);
  const colunas = dims.map(
    (d) => `, ${DIM_SQL[d].chave} as k_${d}, ${DIM_SQL[d].rotulo} as l_${d}`,
  );
  const agrup = dims.map((d) => `, min(k_${d}) as k_${d}, min(l_${d}) as l_${d}`);
  return {
    where: w.join(" and "),
    ctes:
      `f as materialized (select ${YM} as ym, ${DIA} as dia, valor, pedido_chave, cliente_id${colunas.join("")} ` +
      `from ${rel.tabela} where ${w.join(" and ")}), ` +
      `p as materialized (select pedido_chave, min(ym) as ym, min(dia) as dia, min(cliente_id) as cliente_id, ` +
      `sum(valor) as v${agrup.join("")} from f group by pedido_chave)`,
  };
}

/** Série mensal (cheia e cortada no dia D; sem corte, D = 31 = o mês inteiro): a=fat, b=fat cortado, n1/n2=pedidos, n3/n4=clientes. */
export function consultaSerie(
  schema: string,
  spec: ChartSpec,
  de: Ym,
  ate: Ym,
  corte: number | null,
): Consulta {
  return consultaDe(schema, (rel) => {
    const p = new Params();
    const l = leitura(rel, spec, p, de, ate, []);
    const d = p.add(corte ?? 31, "int");
    return {
      sql:
        `with ${l.ctes} select ym::int as k, sum(v)::float8 as a, ` +
        `coalesce(sum(v) filter (where dia <= ${d}), 0)::float8 as b, count(*)::int as n1, ` +
        `(count(*) filter (where dia <= ${d}))::int as n2, count(distinct cliente_id)::int as n3, ` +
        `(count(distinct cliente_id) filter (where dia <= ${d}))::int as n4 from p group by ym order by ym`,
      params: p.valores,
    };
  });
}

/** Janela [de..ate] com o último mês cortado no dia D (quando houver corte). */
function janelaSql(p: Params, j: Janela, corte: number | null) {
  const de = p.add(j.de, "int");
  const ate = p.add(j.ate, "int");
  const dc = corte != null ? p.add(corte, "int") : null;
  return (ymE: string, diaE: string) =>
    `(${ymE} >= ${de} and ${ymE} <= ${ate}${dc ? ` and not (${ymE} = ${ate} and ${diaE} > ${dc})` : ""})`;
}

/** Por dimensão: faturamento de cada categoria no período atual (c) e na base (b); só as 5 maiores quedas e as 5 maiores altas; n = nº de categorias. */
export function consultaDecomposicao(
  schema: string,
  spec: ChartSpec,
  q: ParametrosDeDecomposicao,
): Consulta {
  const usadas = q.dims.filter((d) => DIMS_PERMITIDAS.includes(d));
  if (!usadas.length) throw new Error("dimensões inválidas");
  return consultaDe(schema, (rel) => {
    const p = new Params();
    const lo = Math.min(q.atual.de, q.base.de);
    const hi = Math.max(q.atual.ate, q.base.ate);
    const l = leitura(
      rel,
      spec,
      p,
      lo,
      hi,
      usadas.filter((d) => DO_PEDIDO.includes(d)),
    );
    const cur = janelaSql(p, q.atual, q.corte);
    const bas = janelaSql(p, q.base, q.corte);
    const emAmbas = `(${cur("ym", "dia")} or ${bas("ym", "dia")})`;
    const ehAtual = `ym >= ${p.add(q.atual.de, "int")}`;
    // Grupo de produto é do ITEM e exige o cadastro de produtos (junção cara na view): lê só as janelas da decomposição.
    const fg = usadas.includes("grupo")
      ? `, fg as materialized (select ${YM} as ym, ${DIA} as dia, ${DIM_SQL.grupo.chave} as k_grupo, ${DIM_SQL.grupo.rotulo} as l_grupo, valor ` +
        `from ${rel.tabela} where ${l.where} and (${cur(YM, DIA)} or ${bas(YM, DIA)}))`
      : "";
    const agrega = usadas
      .map((d) => {
        const fonte = d === "grupo" ? "fg" : "p";
        const valor = d === "grupo" ? "valor" : "v";
        return (
          `select '${d}'::text as dim, k_${d}::text as k, min(l_${d}) as l, ` +
          `coalesce(sum(${valor}) filter (where ${ehAtual}), 0)::float8 as c, ` +
          `coalesce(sum(${valor}) filter (where not (${ehAtual})), 0)::float8 as b ` +
          `from ${fonte} where ${emAmbas} group by k_${d}`
        );
      })
      .join(" union all ");
    return {
      sql:
        `with ${l.ctes}${fg} select dim, k, l, c, b, n::int as n from (` +
        `select dim, k, l, c, b, count(*) over (partition by dim) as n, ` +
        `row_number() over (partition by dim order by c - b, k) as rn_dn, ` +
        `row_number() over (partition by dim order by c - b desc, k) as rn_up from (${agrega}) a) r ` +
        `where rn_dn <= 5 or rn_up <= 5 order by dim, c - b`,
      params: p.valores,
    };
  });
}

/** Os 5 maiores clientes do período (v) e quantos clientes compraram (n) e o total (t). */
export function consultaTopClientes(schema: string, spec: ChartSpec, de: Ym, ate: Ym): Consulta {
  return consultaDe(schema, (rel) => {
    const p = new Params();
    const l = leitura(rel, spec, p, de, ate, ["cliente"]);
    return {
      sql:
        `with ${l.ctes} select k, l, v, t, n::int as n from (` +
        `select k, l, v, sum(v) over () as t, count(*) over () as n, row_number() over (order by v desc, k) as rn from (` +
        `select k_cliente as k, min(l_cliente) as l, sum(v)::float8 as v from p group by k_cliente) g) r where rn <= 5 order by rn`,
      params: p.valores,
    };
  });
}

export function consultaNomesDeClientes(schema: string, cods: number[]): Consulta {
  if (!Array.isArray(cods) || cods.some((c) => !Number.isInteger(c)))
    throw new Error("cliente inválido");
  return consultaDe(schema, (rel) => {
    const p = new Params();
    const marcador = p.add(cods, "int[]");
    return {
      sql: `select cliente_id as cod, min(${TXT("cliente")}) as nome from ${rel.tabela} where cliente_id = any(${marcador}) group by 1`,
      params: p.valores,
    };
  });
}

/** Último dia com venda que não está no futuro (o relógio do banco decide): o "dados até". `hoje` = o relógio do banco. */
export function consultaUltimoDia(schema: string): Consulta {
  return consultaDe(schema, (rel) => ({
    sql: `select to_char(max(data), 'YYYY-MM-DD') as ud, to_char(current_date, 'YYYY-MM-DD') as hoje from ${rel.tabela} where mes is not null and data <= current_date`,
    params: [],
  }));
}

/** Vendas com data posterior a hoje no recorte do pedido (MESMOS filtros e período): pedidos, valor, 1º e último dia. */
export function consultaFuturosDoPedido(schema: string, spec: ChartSpec): Consulta {
  return consultaFuturos(schema, spec.filtros, opcoesDe(spec));
}

/* ── Lentes de "agir agora" ──────────────────────────────────────────────────────────────────────────────────────────
 * Uma consulta por lente, sobre a MESMA leitura: itens ATIVOS (cliente_ativo e industria_ativa) dos últimos 18 meses até
 * o "dados até" (`data <= ref` também tira os pedidos com data futura). As constantes dos cortes vêm de `pisos.ts`
 * (números do código, nunca do usuário) e entram como literal; o "hoje" e o início da série vão como parâmetro.
 */

/** Primeiro dia da série (aaaa-mm-01): 18 meses de calendário terminando no mês do "dados até". */
export function inicioDaSerie(ref: Dia): string {
  const v = ymDe(ref) - (MESES_DA_SERIE_AGIR_AGORA - 1);
  return `${ymY(v)}-${String(ymM(v)).padStart(2, "0")}-01`;
}
export const diaTxt = (d: Dia) =>
  `${d.y}-${String(d.m).padStart(2, "0")}-${String(d.d).padStart(2, "0")}`;

/** Quando o pedido fixa cliente a unidade é o cliente; senão é a rede (cliente sem rede = ele mesmo). */
const UNIDADE_REDE = "coalesce(nullif(btrim(rede), ''), 'CLI:' || cliente_id::text)";
const ROTULO_REDE = `coalesce(nullif(btrim(rede), ''), ${TXT("cliente")})`;

interface LeituraAgirAgora {
  p: Params;
  /** Marcador `$n::date` do "hoje". */
  ref: string;
  /**
   * CTEs `b0`/`f0`: a ÚNICA leitura da view, já agregada por (cliente, indústria, dia) e então por unidade — u, ul,
   * cliente_id, ind, data, v. Agregar na própria leitura evita materializar ~250 mil itens: o resto sai desta lista pequena.
   */
  f0: string;
  /** Marcador do foco de indústria (text[]), quando o pedido tem indústria. */
  foco: string | null;
}

function leituraAgirAgora(
  rel: Relacao,
  spec: ChartSpec,
  q: ParametrosAgirAgora,
  opcoes: { ignorarIndustria: boolean },
): LeituraAgirAgora {
  const p = new Params();
  const filtros = filtrosDoPedido(spec);
  const { industria, ...semIndustria } = filtros;
  const w = onde(opcoes.ignorarIndustria ? semIndustria : filtros, opcoesDe(spec), p);
  const ref = `${p.add(diaTxt(q.ref), "text")}::date`;
  const ini = `${p.add(inicioDaSerie(q.ref), "text")}::date`;
  // REGRA DE OURO: só cliente ATIVO e indústria ATIVA entram nas lentes de agir agora.
  w.push("cliente_ativo", "industria_ativa", `data >= ${ini}`, `data <= ${ref}`);
  // Só a L5 lê as outras marcas; nas demais o filtro de indústria já restringe a leitura.
  const foco = opcoes.ignorarIndustria && industria?.length ? p.add(industria, "text[]") : null;
  const u = q.porCliente ? "cliente_id::text" : UNIDADE_REDE;
  const ul = q.porCliente ? TXT("cliente") : ROTULO_REDE;
  return {
    p,
    ref,
    foco,
    f0:
      // Agrupar por inteiros/data (rápido) e só depois derivar unidade e nome: agrupar pelas expressões de texto custava ~1 s.
      `b0 as materialized (select cliente_id, industria_id, data, min(rede) as rede, min(cliente) as cliente, ` +
      `min(industria) as industria, sum(valor) as v from ${rel.tabela} where ${w.join(" and ")} group by 1, 2, 3), ` +
      `f0 as materialized (select ${u} as u, ${ul} as ul, cliente_id, ${TXT("industria")} as ind, data, v from b0)`,
  };
}

/** Clientes (ids) de cada unidade: um passe só sobre `f0`; a consulta final busca na lista pequena, nunca relê a leitura. */
const IDS =
  "ids_u as materialized (select u, array_agg(cliente_id order by cliente_id) as ids from (select distinct u, cliente_id from f0) uc group by u)";
const idsDe = (alias: string) => `(select ids_u.ids from ids_u where ids_u.u = ${alias}.u)`;
/** Vendas dos últimos 12 meses do recorte (com o foco de indústria, só dela) — o denominador do "dinheiro". */
const total12 = (ref: string, foco: string | null) =>
  `t as materialized (select coalesce(sum(v), 0)::float8 as t12 from f0 where data > ${ref} - 365${foco ? ` and ind = any(${foco})` : ""})`;
/** Eventos de compra: um por (unidade, indústria, dia). */
const EVENTOS =
  "f as materialized (select u, min(ul) as ul, ind, data, sum(v) as v from f0 group by u, ind, data)";

/**
 * L4: por unidade, ritmo mensal na base (da 1ª compra da série até 90 dias atrás, em meses de 30 dias) e nos últimos 90
 * dias. Fica quem ainda compra (≤ 45 dias), tem base de 6 meses ativos e 5 dias de compra e caiu ≥ 25%. Com indústria
 * no pedido, o filtro já restringe as compras àquela indústria.
 */
export function consultaEncolhendo(
  schema: string,
  spec: ChartSpec,
  q: ParametrosAgirAgora,
): Consulta {
  return consultaDe(schema, (rel) => {
    const l = leituraAgirAgora(rel, spec, q, { ignorarIndustria: false });
    const R = l.ref;
    const C = `${R} - ${JANELA_RECENTE_DIAS}`;
    const mes = DIAS_DO_MES_DO_RITMO;
    return {
      sql:
        `with ${l.f0}, ${IDS}, ` +
        `d as materialized (select u, min(ul) as ul, data, sum(v) as v from f0 group by u, data), ` +
        `a as (select u, min(ul) as ul, max(data) as ultima, min(data) as prim, ` +
        `coalesce(sum(v) filter (where data <= ${C}), 0) as vb, coalesce(sum(v) filter (where data > ${C}), 0) as vr, ` +
        `(count(*) filter (where data <= ${C}))::int as dias_b, ` +
        `(count(distinct date_trunc('month', data)) filter (where data <= ${C}))::int as meses_b from d group by u), ` +
        `m as (select u, ul, ultima, (${R} - ultima)::int as dsem, dias_b, meses_b, ` +
        `(vb / greatest(1, ${C} - prim + 1) * ${mes})::float8 as base_m, (vr / ${JANELA_RECENTE_DIAS} * ${mes})::float8 as rec_m from a), ` +
        `${total12(R, null)} ` +
        `select m.u as k, m.ul as l, ${idsDe("m")} as ids, m.base_m, m.rec_m, m.ultima::text as ultima, m.dsem, m.meses_b, m.dias_b, t.t12 ` +
        `from m cross join t where m.base_m > 0 and m.dias_b >= ${DIAS_DE_COMPRA_NA_BASE} and m.meses_b >= ${MESES_ATIVOS_NA_BASE} ` +
        `and m.dsem <= ${AINDA_COMPRA_DIAS} and m.rec_m <= m.base_m * ${1 - QUEDA_MINIMA_DO_RITMO} ` +
        `order by m.base_m - m.rec_m desc, m.u limit 100`,
      params: l.p.valores,
    };
  });
}

/**
 * L5: por (unidade × indústria): última compra, dias de compra e R$ nos 12 meses até ela, ciclo (mediana dos
 * intervalos desses 12 meses). Marca "largada" = regular (≥ 3 compras) e parada há ≥ max(90 dias, 3 ciclos); a unidade
 * tem de continuar comprando (≤ 45 dias, em qualquer marca ativa). Com indústria no pedido o filtro NÃO restringe a
 * leitura (é preciso ver as outras marcas): ele escolhe as unidades que largaram aquela indústria.
 */
export function consultaLargouMarcas(
  schema: string,
  spec: ChartSpec,
  q: ParametrosAgirAgora,
): Consulta {
  return consultaDe(schema, (rel) => {
    const l = leituraAgirAgora(rel, spec, q, { ignorarIndustria: true });
    const R = l.ref;
    const J = DIAS_ANTES_DO_SILENCIO;
    const minimas = l.foco || spec.filtros.cliente?.length ? 1 : MARCAS_LARGADAS_MINIMAS;
    const ehFoco = l.foco ? `ind = any(${l.foco})` : "true";
    return {
      sql:
        `with ${l.f0}, ${IDS}, ${EVENTOS}, ` +
        `par0 as (select u, ind, max(data) as ult from f group by u, ind), ` +
        `ev as (select f.u, f.ul, f.ind, f.data, f.v, p.ult, lag(f.data) over (partition by f.u, f.ind order by f.data) as prev ` +
        `from f join par0 p on p.u = f.u and p.ind = f.ind), ` +
        `par as (select u, min(ul) as ul, ind, max(ult) as ult, (count(*) filter (where data > ult - ${J}))::int as c12, ` +
        `coalesce(sum(v) filter (where data > ult - ${J}), 0)::float8 as v12, ` +
        `(percentile_cont(0.5) within group (order by data - prev) filter (where data > ult - ${J} and prev > ult - ${J}))::float8 as ciclo ` +
        `from ev group by u, ind), ` +
        `un as (select u, max(ult) as ult_u from par group by u), ` +
        `sil as (select par.*, (${R} - par.ult)::int as dsem, (${R} - un.ult_u)::int as dsem_u, ` +
        `(par.c12 >= ${COMPRAS_MINIMAS_DA_MARCA} and par.ciclo is not null and ` +
        `(${R} - par.ult) >= greatest(${SILENCIO_MINIMO_DIAS}, ${SILENCIO_EM_CICLOS} * par.ciclo)) as silenciosa ` +
        `from par join un using (u)), ` +
        `${total12(R, l.foco)} ` +
        `select u as k, min(ul) as l, ${idsDe("sil")} as ids, (count(*) filter (where c12 >= ${COMPRAS_MINIMAS_DA_MARCA}))::int as regulares, ` +
        `json_agg(json_build_object('industria', ind, 'ultima', ult::text, 'diasSem', dsem, 'v12', v12, 'compras12', c12, 'ciclo', ciclo) ` +
        `order by v12 desc, ind) filter (where silenciosa) as marcas, min(dsem_u)::int as dsem_u, t.t12 ` +
        `from sil cross join t group by u, t.t12 ` +
        `having (count(*) filter (where silenciosa and ${ehFoco})) >= ${minimas} and (count(*) filter (where silenciosa)) >= ${minimas} ` +
        `and min(dsem_u) <= ${AINDA_COMPRA_DIAS} ` +
        `order by sum(v12) filter (where silenciosa and ${ehFoco}) desc, u limit 100`,
      params: l.p.valores,
    };
  });
}

/**
 * L6: por (unidade × indústria): intervalos entre dias de compra (mediana = ciclo, desvio padrão), nº de recompras e
 * R$ dos últimos 12 meses. Fica o par regular (≥ 5 recompras, desvio ≤ ciclo) com a compra vencida (1,5× a 4× o ciclo).
 * Ordem: razão (dias sem ÷ ciclo) × R$ 12m.
 */
export function consultaRelogio(schema: string, spec: ChartSpec, q: ParametrosAgirAgora): Consulta {
  return consultaDe(schema, (rel) => {
    const l = leituraAgirAgora(rel, spec, q, { ignorarIndustria: false });
    const R = l.ref;
    return {
      sql:
        `with ${l.f0}, ${IDS}, ${EVENTOS}, ` +
        `ev as (select u, ul, ind, data, v, data - lag(data) over (partition by u, ind order by data) as gap from f), ` +
        `par as (select u, min(ul) as ul, ind, max(data) as ult, (count(gap))::int as n, ` +
        `(percentile_cont(0.5) within group (order by gap))::float8 as ciclo, (stddev_samp(gap))::float8 as dp, ` +
        `coalesce(sum(v) filter (where data > ${R} - 365), 0)::float8 as v12 from ev group by u, ind), ` +
        `q as (select par.*, (${R} - ult)::int as dsem from par where n >= ${RECOMPRAS_MINIMAS} and dp <= ciclo ` +
        `and (${R} - ult) >= ${RAZAO_MINIMA_DO_RELOGIO} * ciclo and (${R} - ult) < greatest(${SILENCIO_MINIMO_DIAS}, ${SILENCIO_EM_CICLOS} * ciclo)), ` +
        `${total12(R, null)} ` +
        `select q.u as k, q.ul as l, ${idsDe("q")} as ids, q.ind as industria, q.ciclo, q.dp, q.n, q.ult::text as ultima, q.dsem, q.v12, ` +
        `(count(*) over ())::int as nt, t.t12 from q cross join t order by (q.dsem / q.ciclo) * q.v12 desc, q.u, q.ind limit 50`,
      params: l.p.valores,
    };
  });
}

/**
 * SQL das rotinas — PURO, só SELECT. Mesma disciplina do gráfico livre: fragmentos fixos da lista branca (`DIM_SQL`),
 * valores sempre como parâmetro ($n), schema só por `viewDe`/`relacaoDe`. A fonte é a view canônica `vw_vendas` (uma linha
 * por item de pedido de venda P/F) ou, quando a consulta não usa nada do item, as tabelas de resumo por pedido
 * (`chart/fonte-vendas.ts`; `consultaDe` escolhe) e, para a meta, `vw_metas` (indústria, mês, meta). Nada de regra de venda é
 * recalculada aqui. Contagem de SKU distinto (que exige o item) fica em consultas à parte, sobre a view.
 *
 * Duas janelas, sempre explícitas: MESES (data ≥ dia 1 do 1º mês e < dia 1 do mês seguinte ao último: conta o pedido
 * com data futura, como o gráfico livre) e REALIZADO (até o "dados até", contra os mesmos dias um ano antes).
 */
import { consultaDe } from "../chart/fonte-vendas";
import {
  DIM_SQL,
  Params,
  TXT,
  YM,
  onde,
  rotuloProdutoSql,
  viewDe,
  type Consulta,
} from "../chart/sql";
import type { Escopo } from "./escopo";
import type { Faixa, Janelas } from "./periodo";
import type { Metrica } from "./tipos";

const SKU = DIM_SQL.produto.chave;
const SCHEMA_VALIDO_META = /^[a-z][a-z0-9_]{1,40}$/;

/**
 * Data literal. Vem SEMPRE de `isoDe` (calculada aqui a partir do relógio do banco), nunca do usuário, e só passa se for
 * aaaa-mm-dd. Fica no texto, não em `$n`, porque com `$n::text::date` o banco escolheu um plano 2× mais lento (medido).
 */
const DATA_VALIDA = /^\d{4}-\d{2}-\d{2}$/;
export const dl = (v: string) => {
  if (!DATA_VALIDA.test(v)) throw new Error("data inválida");
  return `date '${v}'`;
};

/** Faixas do recorte em SQL (data literal, mesma disciplina de `dl`); sem faixa nenhuma, não casa nada. */
export const faixasSql = (fs: Faixa[]) =>
  fs.length
    ? `(${fs.map((f) => `(data >= ${dl(f.de)} and data < ${dl(f.ateExclusivo)})`).join(" or ")})`
    : "false";

/** Dimensões do filtro global (por id) pelo MESMO `onde()` do gráfico livre; sem escopo, nenhum predicado. */
export const dimensoes = (p: Params, esc?: Escopo): string[] =>
  esc ? onde(esc.dimensoes, { metas: false, exigirMes: false }, p) : [];
export const eE = (w: string[]) => (w.length ? ` and ${w.join(" and ")}` : "");

/** Os predicados das janelas, já com parâmetros registrados. Com período no filtro, M/A/P vêm do recorte; S/SP não (R3). */
function predicados(_p: Params, j: Janelas, esc?: Escopo) {
  const mDe = dl(j.meses.de);
  const mAte = dl(j.meses.ateExclusivo);
  const aDe = dl(j.atual.de);
  const aAte = dl(j.atual.ate);
  const pDe = dl(j.anterior.de);
  const pAte = dl(j.anterior.ate);
  const S = `(data >= ${dl(j.s28.atual.de)} and data <= ${dl(j.s28.atual.ate)})`;
  const SP = `(data >= ${dl(j.s28.anterior.de)} and data <= ${dl(j.s28.anterior.ate)})`;
  if (esc?.comPeriodo) {
    const M = faixasSql(esc.M);
    const A = faixasSql(esc.A);
    const P = faixasSql(esc.P);
    return { mDe, mAte, M, A, P, S, SP, tudo: `(${M} or ${P} or ${S} or ${SP})` };
  }
  return {
    mDe,
    mAte,
    M: `(data >= ${mDe} and data < ${mAte})`,
    A: `(data >= ${aDe} and data <= ${aAte})`,
    P: `(data >= ${pDe} and data <= ${pAte})`,
    S,
    SP,
    /** Do início do anterior até o fim do mês final: cobre as janelas M, A, P, S e SP. */
    tudo: `(data >= ${pDe} and data < ${mAte})`,
  };
}

/** A janela de MESES (12 meses) ou, com período no filtro, as faixas dele. */
const janelaDeMeses = (j: Janelas, esc?: Escopo) =>
  esc?.comPeriodo
    ? faixasSql(esc.M)
    : `data >= ${dl(j.meses.de)} and data < ${dl(j.meses.ateExclusivo)}`;

const SOMA = (filtro: string) =>
  `round(coalesce(sum(valor) filter (where ${filtro}), 0), 2)::float8`;
/** Peças pedidas de uma janela do resumo (3 casas: há quantidade fracionária no histórico). */
const QTD = (filtro: string) =>
  `round(coalesce(sum(quantidade) filter (where ${filtro}), 0)::numeric, 3)::float8`;
/** Soma SEM arredondar (numérico exato → float8): o total é arredondado uma vez só, no fim, para fechar com o do motor. */
export const SOMA_EXATA = (filtro: string) =>
  `coalesce(sum(valor) filter (where ${filtro}), 0)::float8`;

/**
 * O agregado da MÉTRICA do REP (float8), com ou sem filtro: valores = `sum(valor)` (o texto de sempre, byte a byte); peças =
 * `sum(quantidade)` (peças PEDIDAS; ambas as fontes de resumo têm a coluna); pedidos = pedidos distintos pela chave (indústria +
 * número), nunca só pelo número. Pedido NÃO se soma entre produtos/grupos (um pedido tem vários itens); entre indústrias,
 * clientes, vendedores e meses soma, porque a chave já carrega a indústria e o pedido é de um cliente, um vendedor, uma data.
 */
export const AGREGADO = (m: Metrica, filtro?: string): string => {
  const f = filtro ? ` filter (where ${filtro})` : "";
  if (m === "pedidos") return `(count(distinct pedido_chave collate "C")${f})::float8`;
  return `coalesce(sum(${m === "pecas" ? "quantidade" : "valor"})${f}, 0)::float8`;
};

/**
 * Uma varredura só (CTE materializada): somas da janela de meses, do realizado atual × anterior e dos 28 dias, e as
 * contagens distintas (clientes, pedidos, indústrias ativas) por subconsulta de `distinct` (muito mais barata que 12
 * `count(distinct) filter` na mesma passada). Lê o resumo por pedido; os SKUs distintos (`sku_m`) vêm de `consultaResumoSku`.
 */
export function consultaResumo(
  schema: string,
  j: Janelas,
  esc?: Escopo,
  metrica: Metrica = "valores",
): Consulta {
  return consultaDe(schema, (r) => {
    const p = new Params();
    const w = predicados(p, j, esc);
    const dim = eE(dimensoes(p, esc));
    const d = (col: string, filtro: string) =>
      `(select count(*) from (select distinct ${col} from f where ${filtro}) x)::int`;
    // Só a métrica pedida traz colunas a mais (valores = o SQL de sempre): peças somam `quantidade` nas 5 janelas; pedidos
    // contam também os 28 dias (as janelas M, A e P já trazem os pedidos distintos).
    const extra =
      metrica === "pecas"
        ? `, ${(["M", "A", "P", "S", "SP"] as const)
            .map((k, i) => `${QTD(w[k])} as ${["qtd_m", "qtd_a", "qtd_p", "qtd_28", "qtd_28p"][i]}`)
            .join(", ")}`
        : metrica === "pedidos"
          ? `, ${d("pedido_chave", w.S)} as ped_28, ${d("pedido_chave", w.SP)} as ped_28p`
          : "";
    return {
      sql:
        `with f as materialized (select data, cliente_id, pedido_chave, industria_id, industria_ativa, valor${metrica === "pecas" ? ", quantidade" : ""} ` +
        `from ${r.tabela} where ${w.tudo}${dim}) ` +
        `select ${SOMA(w.M)} as fat_m, ${SOMA(w.A)} as fat_a, ${SOMA(w.P)} as fat_p, ` +
        `${SOMA(w.S)} as fat_28, ${SOMA(w.SP)} as fat_28p, ` +
        `${d("cliente_id", w.M)} as cli_m, ${d("pedido_chave", w.M)} as ped_m, ` +
        `${d("industria_id", `${w.M} and industria_ativa`)} as ind_m, ` +
        `${d("cliente_id", w.A)} as cli_a, ${d("pedido_chave", w.A)} as ped_a, ` +
        `${d("cliente_id", w.P)} as cli_p, ${d("pedido_chave", w.P)} as ped_p${extra} from f`,
      params: p.valores,
    };
  });
}

/** SKUs distintos da janela de meses (`sku_m`), mesma janela e filtros do resumo. Exige o item: lê SEMPRE a view. */
export function consultaResumoSku(schema: string, j: Janelas, esc?: Escopo): Consulta {
  const p = new Params();
  const w = predicados(p, j, esc);
  const dim = eE(dimensoes(p, esc));
  return {
    sql:
      `select count(*)::int as sku_m from (select distinct ${SKU} from ${viewDe(schema)} ` +
      `where ${w.M}${dim}) x`,
    params: p.valores,
  };
}

/** As métricas dos botões das abas: só a janela de meses (12 meses), uma varredura (SKUs em `consultaMetricasSku`). */
export function consultaMetricas(schema: string, j: Janelas, esc?: Escopo): Consulta {
  return consultaDe(schema, (r) => {
    const p = new Params();
    const dim = eE(dimensoes(p, esc));
    const d = (col: string, extra = "") =>
      `(select count(*) from (select distinct ${col} from f${extra ? ` where ${extra}` : ""}) x)::int`;
    return {
      sql:
        `with f as materialized (select cliente_id, industria_id, industria_ativa, valor ` +
        `from ${r.tabela} where ${janelaDeMeses(j, esc)}${dim}) ` +
        `select round(coalesce(sum(valor), 0), 2)::float8 as fat_m, ${d("cliente_id")} as cli_m, ` +
        `${d("industria_id", "industria_ativa")} as ind_m from f`,
      params: p.valores,
    };
  });
}

/** SKUs distintos da janela de meses dos botões das abas (mesma janela e filtros de `consultaMetricas`). Sempre a view. */
export function consultaMetricasSku(schema: string, j: Janelas, esc?: Escopo): Consulta {
  const p = new Params();
  const dim = eE(dimensoes(p, esc));
  return {
    sql:
      `select count(*)::int as sku_m from (select distinct ${SKU} from ${viewDe(schema)} ` +
      `where ${janelaDeMeses(j, esc)}${dim}) x`,
    params: p.valores,
  };
}

/** Todas as categorias da janela de meses (chave natural da lista branca), da maior para a menor: base do Pareto/ABC. */
export function consultaCategorias(
  schema: string,
  j: Janelas,
  dim: "cliente" | "produto" | "industria",
  esc?: Escopo,
  metrica: Metrica = "valores",
): Consulta {
  const d = DIM_SQL[dim];
  if (!d?.rotulo) throw new Error("dimensão inválida");
  return consultaDe(schema, (r) => {
    const p = new Params();
    const dimW = eE(dimensoes(p, esc));
    return {
      sql:
        `select ${d.chave} as k, min(${d.rotulo}) as l, ${AGREGADO(metrica)} as v ` +
        `from ${r.tabela} where ${janelaDeMeses(j, esc)}${dimW} group by 1 order by v desc, ${d.chave} collate "C"`,
      params: p.valores,
    };
  });
}

/** Teto de SKUs do grid da curva (a consulta pede 1 a mais para saber se estourou): mais que isso exige estreitar o filtro. */
export const TETO_DE_SKUS_DA_CURVA = 30_000;

/**
 * Todos os SKUs (indústria, código) da janela de meses, com as DUAS medidas (valor e quantidade): base do grid da Curva ABC
 * de produtos. Mesma janela, mesmos filtros e mesma chave do Pareto de produtos (`consultaCategorias`), então o total e o nº
 * de SKUs são os mesmos; a ordem aqui só serve de entrada (a classificação é refeita por `classificarSkus`). A chave do SKU
 * usa o texto cru do código; o `cod` exibido é aparado. `produto_codigo` não está nos resumos: `consultaDe` manda para a view.
 */
export function consultaCurvaSku(schema: string, j: Janelas, esc?: Escopo): Consulta {
  const d = DIM_SQL.produto;
  return consultaDe(schema, (r) => {
    const p = new Params();
    const dimW = eE(dimensoes(p, esc));
    return {
      sql:
        `select ${d.chave} as k, min(coalesce(btrim(produto_codigo), '')) as cod, min(btrim(produto)) as p, ` +
        `min(${TXT("industria")}) as ind, coalesce(sum(valor), 0)::float8 as v, coalesce(sum(quantidade), 0)::float8 as q ` +
        `from ${r.tabela} where ${janelaDeMeses(j, esc)}${dimW} group by 1 order by v desc, ${d.chave} collate "C" ` +
        `limit ${TETO_DE_SKUS_DA_CURVA + 1}`,
      params: p.valores,
    };
  });
}

/** Por indústria ou produto: realizado atual × anterior e os totais do recorte inteiro. */
export function consultaTabela(
  schema: string,
  j: Janelas,
  dim: "industria" | "produto",
  limite: number | null,
  esc?: Escopo,
  metrica: Metrica = "valores",
): Consulta {
  const base = DIM_SQL[dim];
  if (!base?.rotulo) throw new Error("dimensão inválida");
  // A tabela de produtos já tem a coluna Indústria: o rótulo leva só `<código> · <nome>`.
  const d = dim === "produto" ? { ...base, rotulo: rotuloProdutoSql(false) } : base;
  if (limite != null && (!Number.isInteger(limite) || limite < 1 || limite > 1000))
    throw new Error("limite inválido");
  const aDe = dl(j.atual.de);
  const aAte = dl(j.atual.ate);
  const pDe = dl(j.anterior.de);
  const pAte = dl(j.anterior.ate);
  const A = esc?.comPeriodo ? faixasSql(esc.A) : `(data >= ${aDe} and data <= ${aAte})`;
  const P = esc?.comPeriodo ? faixasSql(esc.P) : `(data >= ${pDe} and data <= ${pAte})`;
  const janela = esc?.comPeriodo ? `(${A} or ${P})` : `data >= ${pDe} and data <= ${aAte}`;
  // Indústria: o id do cadastro só vale quando o nome aponta para UM cadastro (a ponte clica por id). Sem consulta nova.
  const extra =
    dim === "produto"
      ? `, min(${TXT("industria")}) as ind, min(produto_codigo) as cod`
      : dim === "industria"
        ? ", case when count(industria_id) = count(*) and min(industria_id) = max(industria_id) then min(industria_id) end as iid"
        : "";
  const extraSel = dim === "produto" ? ", ind, cod" : dim === "industria" ? ", iid" : "";
  // Pedido não se soma entre produtos (um pedido tem vários SKUs): o total de pedidos por produto é o de pedidos DISTINTOS do
  // recorte, não a soma das linhas (que passaria dele). Aqui ele sai nulo e quem lê o completa com `consultaTotalDePedidos`
  // (uma leitura barata no resumo por pedido). Nas demais combinações o total é a soma das linhas.
  const totalDistinto = metrica === "pedidos" && dim === "produto";
  return consultaDe(schema, (r) => {
    const p = new Params();
    const dimW = eE(dimensoes(p, esc));
    // A casa decimal dos totais: valor em centavos, peças em milésimos (há quantidade fracionária), pedidos inteiros.
    const casas = metrica === "pecas" ? 3 : 2;
    const totais = totalDistinto
      ? "null::float8 as ta, null::float8 as tp"
      : `round((sum(va) over ())::numeric, ${casas})::float8 as ta, round((sum(vp) over ())::numeric, ${casas})::float8 as tp`;
    return {
      sql:
        `with g as (select ${d.chave} as k, min(${d.rotulo}) as l, bool_or(industria_ativa) as ativa${extra}, ` +
        `${AGREGADO(metrica, A)} as va, ${AGREGADO(metrica, P)} as vp ` +
        `from ${r.tabela} where ${janela}${dimW} group by 1) ` +
        `select k, l, ativa${extraSel}, va, vp, ${totais}, ` +
        `count(*) over ()::int as n from g where va <> 0 or vp <> 0 order by va desc, k collate "C"` +
        (limite != null ? ` limit ${limite}` : ""),
      params: p.valores,
    };
  });
}

/**
 * Pedidos DISTINTOS do recorte inteiro, no realizado e na base (as mesmas janelas e filtros de `consultaTabela`): o total da
 * tabela de produtos em pedidos, que não é a soma das linhas (um pedido tem vários produtos). Lê o resumo por pedido.
 */
export function consultaTotalDePedidos(schema: string, j: Janelas, esc?: Escopo): Consulta {
  const A = esc?.comPeriodo
    ? faixasSql(esc.A)
    : `(data >= ${dl(j.atual.de)} and data <= ${dl(j.atual.ate)})`;
  const P = esc?.comPeriodo
    ? faixasSql(esc.P)
    : `(data >= ${dl(j.anterior.de)} and data <= ${dl(j.anterior.ate)})`;
  const janela = esc?.comPeriodo
    ? `(${A} or ${P})`
    : `data >= ${dl(j.anterior.de)} and data <= ${dl(j.atual.ate)}`;
  return consultaDe(schema, (r) => {
    const p = new Params();
    const dimW = eE(dimensoes(p, esc));
    return {
      sql:
        `select ${AGREGADO("pedidos", A)} as ta, ${AGREGADO("pedidos", P)} as tp ` +
        `from ${r.tabela} where ${janela}${dimW}`,
      params: p.valores,
    };
  });
}

/** Faturamento por mês (inteiro e cortado no dia D) do 1º mês do ano anterior ao último mês do período. */
export function consultaSerieMensal(
  schema: string,
  j: Janelas,
  esc?: Escopo,
  metrica: Metrica = "valores",
): Consulta {
  // Com período no filtro: do início da base ao fim do recorte (o cartão só lê os meses de que precisa).
  const de = dl(esc?.comPeriodo && esc.P.length ? esc.P[0]!.de : j.anterior.de);
  const ate = dl(
    esc?.comPeriodo && esc.M.length ? esc.M[esc.M.length - 1]!.ateExclusivo : j.meses.ateExclusivo,
  );
  return consultaDe(schema, (r) => {
    const p = new Params();
    const dimW = eE(dimensoes(p, esc));
    const corte = p.add(j.corte ?? 31, "int");
    return {
      sql:
        `select ${YM}::int as k, ${AGREGADO(metrica)} as v, ` +
        `${AGREGADO(metrica, `extract(day from data) <= ${corte}`)} as c ` +
        `from ${r.tabela} where mes is not null and data >= ${de} and data < ${ate}${dimW} group by 1 order by 1`,
      params: p.valores,
    };
  });
}

/** A view de metas existe para o tenant e quantas linhas tem (sem a view, `existe` é falso e nada mais é consultado). */
export function consultaTemMetas(schema: string): Consulta {
  viewDe(schema); // confere o identificador
  return {
    sql: `select to_regclass(quote_ident($1::text) || '.vw_metas') is not null as existe`,
    params: [schema],
  };
}
export const viewDeMetas = (schema: string) => {
  if (!SCHEMA_VALIDO_META.test(schema)) throw new Error("schema inválido");
  return `"${schema}".vw_metas`;
};
/** Metas (R4): do filtro global só valem a indústria e os meses selecionados; o ano vem do chamador. */
function metasFiltro(p: Params, esc: Escopo | undefined, colInd: string, colMes: string): string {
  if (!esc) return "";
  const w: string[] = [];
  if (esc.dimensoes.industriaId?.length)
    w.push(`${colInd} = any(${p.add(esc.dimensoes.industriaId, "int[]")})`);
  if (esc.filtro.meses?.length) w.push(`${colMes} = any(${p.add(esc.filtro.meses, "int[]")})`);
  return eE(w);
}
/** Nomes das indústrias (como o filtro por nome do motor as vê) a partir dos ids do filtro global. */
export function consultaNomesDeIndustrias(schema: string, ids: number[]): Consulta {
  if (!Array.isArray(ids) || ids.some((x) => !Number.isInteger(x)))
    throw new Error("indústria inválida");
  return consultaDe(schema, (r) => {
    const p = new Params();
    return {
      sql: `select distinct ${TXT("industria")} as nome from ${r.tabela} where industria_id = any(${p.add(ids, "int[]")})`,
      params: p.valores,
    };
  });
}
/** Metas do ano (indústria, mês, meta). */
export function consultaMetas(schema: string, ano: number, esc?: Escopo): Consulta {
  if (!Number.isInteger(ano)) throw new Error("ano inválido");
  const p = new Params();
  return {
    sql:
      `select industria_id::int as id, ${TXT("industria")} as industria, industria_ativa as ativa, ` +
      `extract(month from mes)::int as m, coalesce(meta, 0)::float8 as meta from ${viewDeMetas(schema)} ` +
      `where mes >= make_date(${p.add(ano, "int")}, 1, 1) and mes < make_date(${p.add(ano + 1, "int")}, 1, 1)` +
      metasFiltro(p, esc, "industria_id", "extract(month from mes)::int"),
    params: p.valores,
  };
}
/** Realizado do ano por indústria e mês, SEMPRE da vw_vendas (a regra de venda mora na view). Conta o mês inteiro. */
export function consultaRealizadoDoAno(schema: string, ano: number, esc?: Escopo): Consulta {
  if (!Number.isInteger(ano)) throw new Error("ano inválido");
  return consultaDe(schema, (r) => {
    const p = new Params();
    return {
      sql:
        `select industria_id::int as id, min(${TXT("industria")}) as industria, bool_or(industria_ativa) as ativa, ` +
        `extract(month from data)::int as m, coalesce(sum(valor), 0)::float8 as v ` +
        `from ${r.tabela} where mes is not null and data >= make_date(${p.add(ano, "int")}, 1, 1) ` +
        `and data < make_date(${p.add(ano + 1, "int")}, 1, 1)` +
        `${metasFiltro(p, esc, "industria_id", "extract(month from data)::int")} group by 1, 4`,
      params: p.valores,
    };
  });
}

/* ── Penetração cliente × curva ABC e "Não compra" ────────────────────────────────────────────────────────────────── */

/** Teto da lista "Não compra" (a consulta pede 1 a mais para saber se cortou) e da matriz (rede de segurança). */
export const LIMITE_NAO_COMPRA = 2000;
const TETO_DA_MATRIZ = 5000;

/** O recorte da curva E da compra: a janela de meses (12 meses) ou, com período no filtro, as faixas dele. */
const janelaDaCurva = (j: Janelas, esc?: Escopo) =>
  esc?.comPeriodo
    ? faixasSql(esc.M)
    : `(data >= ${dl(j.meses.de)} and data < ${dl(j.meses.ateExclusivo)})`;

/**
 * Filtro global na penetração: só indústria (e o período) restringem a CURVA; cliente/rede/UF/vendedor recortam as LINHAS
 * (quem aparece e o que conta como compra), nunca a curva — a curva é da indústria inteira.
 */
function filtrosDaPenetracao(p: Params, esc?: Escopo) {
  const { industriaId, ...resto } = esc?.dimensoes ?? {};
  const o = { metas: false, exigirMes: false };
  const curva = industriaId ? onde({ industriaId }, o, p) : [];
  const linhas = onde(resto, o, p);
  return { curva: eE(curva), sel: linhas.length ? linhas.join(" and ") : "true" };
}

/**
 * Curva ABC POR INDÚSTRIA ativa sobre o SKU (indústria, código): A = acumulado ANTES do item < 80% do total da indústria,
 * B < 95%, C o resto (a mesma regra de `classificarAbc`; desempate por código em ordem de bytes). Só A e B passam adiante.
 * `cv` recebe (industria_id, cod, v[, p, i]).
 */
const CURVA_AB = (cv: string, extras: string) =>
  `cl as (select industria_id, cod, v${extras}, ` +
  `coalesce(sum(v) over w0, 0) as ant, sum(v) over (partition by industria_id) as tot, ` +
  `row_number() over w as pos from ${cv} ` +
  `window w as (partition by industria_id order by v desc, cod collate "C"), ` +
  `w0 as (w rows between unbounded preceding and 1 preceding)), ` +
  `ab as (select industria_id, cod, v${extras}, pos, ant, tot, cls from (select *, ` +
  `case when tot <= 0 or ant * 100 < tot * 80 then 'A' when ant * 100 < tot * 95 then 'B' else 'C' end as cls from cl) x ` +
  `where cls in ('A', 'B'))`;

/**
 * Matriz de penetração de TODOS os clientes ativos, agregada no servidor (≤ 2 linhas por cliente: classe A e B).
 * Universo do cliente na classe = SKUs A (ou B) das indústrias ativas que ele comprou no recorte; comprados = os que ele
 * comprou no mesmo recorte. Sem produto cartesiano: tudo vira contagem antes de sair. `fat` = faturamento do cliente no
 * recorte (Σ valor das linhas selecionadas das indústrias ativas), repetido nas 2 linhas A/B.
 */
export function consultaPenetracao(schema: string, j: Janelas, esc?: Escopo): Consulta {
  const p = new Params();
  const { curva, sel } = filtrosDaPenetracao(p, esc);
  return {
    sql:
      `with f as materialized (select cliente_id, cliente_ativo, industria_id, coalesce(produto_codigo, '') as cod, valor, ` +
      `${TXT("cliente")} as cli, (${sel}) as sel from ${viewDe(schema)} ` +
      `where industria_ativa and industria_id is not null and ${janelaDaCurva(j, esc)}${curva}), ` +
      `cv as (select industria_id, cod, sum(valor) as v from f group by 1, 2), ` +
      `${CURVA_AB("cv", "")}, ` +
      `cs as (select cliente_id, industria_id, cod, min(cli) as cli from f ` +
      `where sel and cliente_ativo and cliente_id is not null group by 1, 2, 3 having sum(valor) > 0), ` +
      `ci as (select cliente_id, industria_id, min(cli) as cli from cs group by 1, 2), ` +
      `univ as (select ci.cliente_id, min(ci.cli) as cli, ab.cls, count(*)::int as u from ci ` +
      `join ab on ab.industria_id = ci.industria_id group by 1, 3), ` +
      `comp as (select cs.cliente_id, ab.cls, count(*)::int as c from cs ` +
      `join ab on ab.industria_id = cs.industria_id and ab.cod = cs.cod group by 1, 2), ` +
      `fat as (select cliente_id, sum(valor) as fat from f ` +
      `where sel and cliente_ativo and cliente_id is not null group by 1) ` +
      `select u.cliente_id::int as id, u.cli, u.cls, u.u, coalesce(c.c, 0)::int as c, ` +
      `coalesce(ft.fat, 0)::float8 as fat from univ u ` +
      `left join comp c on c.cliente_id = u.cliente_id and c.cls = u.cls ` +
      `left join fat ft on ft.cliente_id = u.cliente_id ` +
      `order by u.cliente_id, u.cls limit ${TETO_DA_MATRIZ}`,
    params: p.valores,
  };
}

/**
 * "Não compra": itens A/B das indústrias que o cliente comprou no recorte e que ele NÃO levou, do maior valor na curva da
 * indústria para o menor. Pede `LIMITE_NAO_COMPRA + 1` linhas (a +1 só avisa que cortou).
 */
export function consultaNaoCompra(
  schema: string,
  j: Janelas,
  clienteId: number,
  esc?: Escopo,
): Consulta {
  if (!Number.isInteger(clienteId) || clienteId < 0 || clienteId > 2 ** 31 - 1)
    throw new Error("cliente inválido");
  const p = new Params();
  const { curva, sel } = filtrosDaPenetracao(p, esc);
  const cli = p.add(clienteId, "int");
  const janela = janelaDaCurva(j, esc);
  const v = viewDe(schema);
  return {
    sql:
      `with ci as materialized (select distinct industria_id from ${v} where cliente_id = ${cli} and cliente_ativo ` +
      `and industria_ativa and industria_id is not null and ${janela}${curva} and (${sel})), ` +
      `f as materialized (select cliente_id, industria_id, coalesce(produto_codigo, '') as cod, valor, ` +
      `btrim(produto) as prod, ${TXT("industria")} as ind, (${sel}) as sel from ${v} ` +
      `where industria_ativa and ${janela}${curva} and industria_id in (select industria_id from ci)), ` +
      `cv as (select industria_id, cod, sum(valor) as v, min(prod) as p, min(ind) as i from f group by 1, 2), ` +
      `${CURVA_AB("cv", ", p, i")}, ` +
      `got as (select industria_id, cod from f where cliente_id = ${cli} and sel group by 1, 2 having sum(valor) > 0) ` +
      `select ab.industria_id::int as industria_id, ab.i, ab.cod, ab.p, ab.cls, ab.v::float8 as v, ab.pos::int as pos, ` +
      `case when ab.tot > 0 then ((ab.ant + ab.v) / ab.tot * 100)::float8 else 0 end as acum from ab ` +
      `where not exists (select 1 from got g where g.industria_id = ab.industria_id and g.cod = ab.cod) ` +
      `order by ab.v desc, ab.industria_id, ab.cod collate "C" limit ${LIMITE_NAO_COMPRA + 1}`,
    params: p.valores,
  };
}

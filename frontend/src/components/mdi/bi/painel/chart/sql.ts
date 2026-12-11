/**
 * Da `ChartSpec` para SQL — PURO, sem I/O. A consulta só nasce de FRAGMENTOS FIXOS desta lista branca (um por dimensão,
 * um por medida); nada que o usuário ou o Jev escrevem vira texto de SQL. Os VALORES dos filtros vão sempre como
 * parâmetro ($1…), e o único texto variável é o nome do schema do tenant, que tem de passar por `SCHEMA_VALIDO`.
 *
 * Fonte: a view canônica `<schema>.vw_vendas` (uma linha por item de pedido de venda P/F) ou, quando a consulta não usa nada
 * do item, as tabelas de resumo por pedido (`fonte-vendas.ts`: mesma resposta, ~22× mais rápido). O banco devolve AGREGADOS
 * (grupos já somados, ranking de cada categoria, total); o motor (`run.ts`) ordena, corta em "Outros", compara e avisa.
 * A semântica é a do motor em memória: onde divergir, a memória é a referência.
 */
import type { Ym } from "../data/load";
import { expressaoDaLinha } from "../filtros/linhas";
import { DIMENSOES, type DimId, type MeasureId } from "./catalog";
import {
  colunasUsadas,
  comFallback,
  consultaDe,
  escolherFonte,
  relacaoDe,
  type FonteDeResumo,
  type Relacao,
} from "./fonte-vendas";
import { aplicaRegraDeMetas, politicaDeCorte, type Corte } from "./run";
import { TOP_PADRAO, type ChartSpec, type Filtros } from "./spec";

export const SCHEMA_VALIDO = /^[a-z][a-z0-9_]{1,40}$/;
/** Teto de linhas de um resultado: acima disso o pedido é largo demais e o usuário precisa refinar o filtro. */
export const TETO_DE_LINHAS = 5000;
/** Tamanho máximo do desempate de ranking (empate na fronteira do "top N"). */
const TETO_DE_EMPATE = 1000;

export interface Consulta {
  sql: string;
  params: unknown[];
  /**
   * Presente quando `sql` lê um resumo (`mv_vendas_pedido[_grupo]`): o MESMO SQL sobre a view, para o tenant que não tem
   * as tabelas, para a falha da tabela ou para `BI_USAR_RESUMOS=0`. Quem executa (`consultar`) escolhe.
   */
  fallback?: { fonte: FonteDeResumo; sql: string };
}

/* ── A lista branca de fragmentos ─────────────────────────────────────────────────────────────────────────────────── */

const Y = "extract(year from mes)::int";
const M = "extract(month from mes)::int";
/** Mesmo `Ym = ano*12 + (mês-1)` do motor. */
export const YM = `(${Y} * 12 + ${M} - 1)`;
/** Ym de uma data agregada (min/max): a conta roda 1 vez no resultado, não por linha. */
const YM_DE = (data: string) =>
  `(extract(year from ${data})::int * 12 + extract(month from ${data})::int - 1)`;
/** Texto exibido: sem espaço nas pontas, e vazio/nulo vira "—" (como o motor faz com a planilha). */
export const TXT = (coluna: string) => `coalesce(nullif(btrim(${coluna}), ''), '—')`;
/** O produto é a chave natural (indústria, código): nunca o código normalizado. */
const SKU = "(coalesce(industria_id::text, '') || '|' || coalesce(produto_codigo, ''))";

/**
 * Rótulo do produto no banco — MESMA regra de `rotuloDeProduto` (rotulo.ts): `<código> · <nome>` (+ ` · <indústria>` fora
 * do contexto de uma indústria só). Só colunas da lista branca; a CHAVE de agrupamento não muda (é o `SKU`).
 */
const COD_TXT = "nullif(btrim(produto_codigo), '')";
export const rotuloProdutoSql = (comIndustria: boolean) =>
  `(coalesce(${COD_TXT}, '(sem código)')` +
  ` || case when nullif(btrim(produto), '') is null or btrim(produto) = btrim(coalesce(produto_codigo, '')) then '' else ' · ' || btrim(produto) end` +
  (comIndustria ? ` || ' · ' || ${TXT("industria")}` : "") +
  ")";

interface DimSql {
  /** Expressão da chave (inteira para tempo, texto para categoria). */
  chave: string;
  /** Expressão do texto exibido (só categoria; o tempo é rotulado no motor). */
  rotulo?: string;
  /**
   * Coluna do ID da dimensão quando a CHAVE é o nome (indústria, vendedor): serve só ao clique-para-filtrar. Só entra no
   * SELECT quando `comIds` é pedido (a consulta de antes não muda). Dimensão cuja chave já é o ID (cliente, UF) não precisa.
   */
  id?: string;
}
export const DIM_SQL: Record<DimId, DimSql> = {
  mes: { chave: YM },
  trimestre: { chave: `(${Y} * 4 + (${M} - 1) / 3)` },
  ano: { chave: Y },
  industria: { chave: TXT("industria"), rotulo: TXT("industria"), id: "industria_id" },
  produto: {
    chave: SKU,
    // Padrão = com indústria (fora de contexto); `compilar` troca pelo sem indústria quando há UMA indústria filtrada.
    rotulo: rotuloProdutoSql(true),
  },
  grupo: { chave: TXT("grupo"), rotulo: TXT("grupo") },
  cliente: { chave: "coalesce(cliente_id::text, '—')", rotulo: TXT("cliente") },
  uf: { chave: TXT("uf"), rotulo: TXT("uf") },
  cidade: { chave: TXT("cidade"), rotulo: TXT("cidade") },
  vendedor: {
    chave: TXT("vendedor_autoria"),
    rotulo: TXT("vendedor_autoria"),
    id: "vendedor_autoria_id",
  },
  // "Área de atuação" do cliente (51% nulo, vira "—").
  segmento: { chave: TXT("area_atuacao_cliente"), rotulo: TXT("area_atuacao_cliente") },
};

/** Pedidos distintos: `collate "C"` faz o distinct ordenar bytes, não texto localizado (mesmo resultado, bem menos CPU). */
const PEDIDO = 'pedido_chave collate "C"';
const SOMA_VALOR = "round(coalesce(sum(valor), 0), 2)::float8";
const MEDIDA_SQL: Record<MeasureId, string> = {
  faturamento: SOMA_VALOR,
  quantidade: "coalesce(sum(quantidade), 0)::float8",
  pedidos: `count(distinct ${PEDIDO})::int`,
  clientes: "count(distinct cliente_id)::int",
  produtos: `count(distinct ${SKU})::int`,
  // Como o motor: soma arredondada a 2 casas, dividida pelos pedidos distintos; sem pedido, sem ticket.
  ticket: `case when count(distinct ${PEDIDO}) > 0 then ${SOMA_VALOR} / count(distinct ${PEDIDO})::float8 end`,
};

const tem = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);

/** Confere o schema e a view que ele nomeia. É a ÚNICA interpolação de texto externo, e só passa se for um identificador seguro. */
export function viewDe(schema: string): string {
  if (typeof schema !== "string" || !SCHEMA_VALIDO.test(schema)) throw new Error("schema inválido");
  return `"${schema}".vw_vendas`;
}

function dimSql(dm: DimId): DimSql {
  if (!tem(DIM_SQL, dm)) throw new Error("dimensão inválida");
  return DIM_SQL[dm];
}
function medidaSql(m: MeasureId): string {
  if (!tem(MEDIDA_SQL, m)) throw new Error("medida inválida");
  return MEDIDA_SQL[m];
}
const alias = (m: MeasureId) => `m_${m}`;

/* ── Filtros ─────────────────────────────────────────────────────────────────────────────────────────────────────── */

export class Params {
  readonly valores: unknown[] = [];
  /** Registra um valor e devolve o marcador ($n) — sempre com o tipo escrito, para o banco não adivinhar. */
  add(valor: unknown, tipo: "int" | "text" | "text[]" | "int[]" | "date"): string {
    this.valores.push(valor);
    return `$${this.valores.length}::${tipo}`;
  }
}

const inteiro = (v: unknown, nome: string): number => {
  if (typeof v !== "number" || !Number.isInteger(v)) throw new Error(`${nome} inválido`);
  return v;
};
const textos = (v: unknown, nome: string): string[] => {
  if (!Array.isArray(v) || v.some((x) => typeof x !== "string"))
    throw new Error(`${nome} inválido`);
  return v as string[];
};
/** Linha de produto: o predicado é montado SÓ de nomes de coluna fixos da lista branca; chave fora dela recusa. */
const predicadoDeLinha = (v: unknown): string => {
  const chaves = textos(v, "linha");
  if (!chaves.length) return "false";
  const colunas = chaves.map((k) => {
    const e = expressaoDaLinha(k);
    if (!e) throw new Error("linha inválida");
    return e;
  });
  return `(${[...new Set(colunas)].join(" or ")})`;
};
const inteiros = (v: unknown, nome: string): number[] => {
  if (!Array.isArray(v) || v.some((x) => typeof x !== "number" || !Number.isInteger(x)))
    throw new Error(`${nome} inválido`);
  return v as number[];
};

/** Primeiro dia do mês de um Ym (`ano*12 + mês-1`) em ISO, preso a 0001..9999 (fora disso não há venda mesmo). */
export function inicioDoMes(ym: number): string {
  const ano = Math.floor(ym / 12);
  if (ano < 1) return "0001-01-01";
  if (ano > 9999) return "9999-12-31";
  return `${String(ano).padStart(4, "0")}-${String((ym % 12) + 1).padStart(2, "0")}-01`;
}

interface OpcoesDeOnde {
  /** Aplica "cumpre metas" (exclui promotor/coringa). */
  metas: boolean;
  /** Linhas sem mês válido ficam de fora (quando o tempo é dimensão). */
  exigirMes: boolean;
}
export function onde(f: Filtros, o: OpcoesDeOnde, p: Params): string[] {
  const w: string[] = [];
  if (o.exigirMes) w.push("mes is not null");
  // Período SARGÁVEL: intervalo semiaberto direto na coluna `data` (mesmo conjunto de linhas que o Ym de `mes`).
  if (f.de != null)
    w.push(`data >= ${p.add(inicioDoMes(inteiro(f.de, "início do período")), "date")}`);
  if (f.ate != null)
    w.push(`data < ${p.add(inicioDoMes(inteiro(f.ate, "fim do período") + 1), "date")}`);
  if (f.industria?.length)
    w.push(`${TXT("industria")} = any(${p.add(textos(f.industria, "indústria"), "text[]")})`);
  if (f.uf?.length) w.push(`uf = any(${p.add(textos(f.uf, "UF"), "text[]")})`);
  if (f.cliente?.length)
    w.push(`cliente_id = any(${p.add(inteiros(f.cliente, "cliente"), "int[]")})`);
  if (f.vendedor?.length)
    w.push(`${TXT("vendedor_autoria")} = any(${p.add(textos(f.vendedor, "vendedor"), "text[]")})`);
  // Filtros globais por ID/coluna crua. Campo ausente = sem predicado; presente (mesmo vazio) = casa só o que está na lista.
  if (f.industriaId)
    w.push(`industria_id = any(${p.add(inteiros(f.industriaId, "indústria"), "int[]")})`);
  if (f.vendedorId)
    w.push(`vendedor_autoria_id = any(${p.add(inteiros(f.vendedorId, "vendedor"), "int[]")})`);
  if (f.rede) w.push(`rede = any(${p.add(textos(f.rede, "rede"), "text[]")})`);
  if (f.linha) w.push(predicadoDeLinha(f.linha));
  // Meses salteados: residual DEPOIS do intervalo de datas (que continua sargável).
  if (f.meses)
    w.push(`extract(month from data)::int = any(${p.add(inteiros(f.meses, "meses"), "int[]")})`);
  if (o.metas) w.push("vendedor_autoria_cumpre_metas is not false");
  return w;
}
const clausula = (w: string[]) => (w.length ? ` where ${w.join(" and ")}` : "");

/* ── Compilação ──────────────────────────────────────────────────────────────────────────────────────────────────── */

export interface OpcoesDeCompilacao {
  schema: string;
  /** Substitui o período (de/até) da spec — usado para deslocar o recorte. */
  periodo?: { de?: Ym; ate?: Ym };
  /**
   * Acrescenta aos grupos, por dimensão que tem `id`, o ID (`i<n>`) e quantos IDs distintos o rótulo agrega (`c<n>`; o
   * nulo conta como um valor): item que agrega 2+ IDs não pode ser filtrado por clique. Ausente = SQL de sempre.
   */
  comIds?: boolean;
}
export interface Compilado {
  /** Mesmas medidas SEM group by (o total vem do banco, nunca da soma das linhas) + nº de itens e 1º/último mês. */
  total: Consulta;
  /** Grupos pelas dimensões, SEM corte (todas as categorias). O motor usa `agrupar`, que aplica o corte. */
  grupos: Consulta;
  /** Ranking de cada dimensão (null para o tempo): as maiores pela 1ª medida e quantas existem. */
  rankings: Array<Consulta | null>;
  /** Grupos já reduzidos pelos cortes do motor ("Outros" = chave nula). */
  agrupar: (cortes: Corte[]) => Consulta;
  /** Quanto a regra "cumpre metas" deixou de fora (só quando há vendedor na spec). */
  foraDeMetas?: Consulta;
  /** Mesmo período deslocado −12 meses: 1ª medida por mês e total. */
  anterior?: { porMes: Consulta; total: Consulta };
  /** Nome dos clientes do filtro (para a linha "Fonte"). */
  clientes?: Consulta;
  /** Pedidos do recorte com data posterior a hoje (só quando a spec tem recorte de tempo). */
  futuros?: Consulta;
}

/**
 * Vendas com data > hoje (relógio do banco) dentro do MESMO recorte e filtros do pedido: pedidos distintos, valor e
 * primeiro/último dia. É uma consulta agregada barata; nada é excluído do total.
 */
export function consultaFuturos(schema: string, f: Filtros, o: OpcoesDeOnde): Consulta {
  return consultaDe(schema, (r) => futurosSobre(r, f, o));
}
function futurosSobre(r: Relacao, f: Filtros, o: OpcoesDeOnde): Consulta {
  const p = new Params();
  const w = onde(f, o, p);
  w.push("data > current_date");
  return {
    sql:
      `select count(distinct ${PEDIDO})::int as n, ${SOMA_VALOR} as v, ` +
      `to_char(min(data), 'DD/MM/YYYY') as de, to_char(max(data), 'DD/MM/YYYY') as ate ` +
      `from ${r.tabela}${clausula(w)}`,
    params: p.valores,
  };
}

/**
 * Compila o gráfico. TODAS as consultas dele leem da MESMA fonte (a mais barata que serve a todas: um único produto/SKU
 * no gráfico manda tudo para a view), para o total e os grupos nunca virem de fotos diferentes. Cada consulta sobre um
 * resumo leva o `fallback` (o SQL sobre a view).
 */
export function compilar(spec: ChartSpec, opcoes: OpcoesDeCompilacao): Compilado {
  const v = compilarSobre(spec, opcoes, relacaoDe(opcoes.schema, "view"));
  const textos = [
    v.total,
    v.grupos,
    ...v.rankings,
    v.foraDeMetas,
    v.anterior?.porMes,
    v.anterior?.total,
    v.futuros,
    v.clientes,
  ].flatMap((q) => (q ? [q.sql] : []));
  const fonte = escolherFonte(textos.flatMap((t) => colunasUsadas(t)));
  if (fonte === "view") return v;
  const r = compilarSobre(spec, opcoes, relacaoDe(opcoes.schema, fonte));
  const un = (a: Consulta, b: Consulta): Consulta => comFallback(a, b, fonte);
  const saida: Compilado = {
    total: un(r.total, v.total),
    grupos: un(r.grupos, v.grupos),
    rankings: r.rankings.map((q, i) => (q ? un(q, v.rankings[i]!) : null)),
    agrupar: (cortes) => un(r.agrupar(cortes), v.agrupar(cortes)),
  };
  if (r.foraDeMetas) saida.foraDeMetas = un(r.foraDeMetas, v.foraDeMetas!);
  if (r.anterior)
    saida.anterior = {
      porMes: un(r.anterior.porMes, v.anterior!.porMes),
      total: un(r.anterior.total, v.anterior!.total),
    };
  if (r.clientes) saida.clientes = un(r.clientes, v.clientes!);
  if (r.futuros) saida.futuros = un(r.futuros, v.futuros!);
  return saida;
}

function compilarSobre(spec: ChartSpec, opcoes: OpcoesDeCompilacao, rel: Relacao): Compilado {
  const view = rel.tabela;
  const dims = spec.dims;
  const medidas = spec.measures;
  if (!Array.isArray(dims) || !Array.isArray(medidas) || !medidas.length)
    throw new Error("especificação inválida");
  const industriaUnica =
    spec.filtros.industria?.length === 1 || spec.filtros.industriaId?.length === 1;
  const defs = dims.map((dm) => {
    const d = dimSql(dm);
    return dm === "produto" && industriaUnica ? { ...d, rotulo: rotuloProdutoSql(false) } : d;
  });
  const m0 = medidas[0]!;
  const metas = aplicaRegraDeMetas(spec);
  const exigirMes = dims.some((dm) => DIMENSOES[dm]?.tempo);
  const filtros: Filtros = { ...spec.filtros, ...(opcoes.periodo ?? {}) };
  const selMedidas = (ms: MeasureId[]) =>
    ms.map((m) => `${medidaSql(m)} as ${alias(m)}`).join(", ");

  // total
  const pt = new Params();
  const wt = clausula(onde(filtros, { metas, exigirMes }, pt));
  const total: Consulta = {
    sql: `select ${selMedidas(medidas)}, ${rel.itens}::int as n, ${YM_DE("min(data)")}::int as mn, ${YM_DE("max(data)")}::int as mx from ${view}${wt}`,
    params: pt.valores,
  };

  // grupos / grupos cortados
  const montarGrupos = (cortes: Corte[] | null): Consulta => {
    const p = new Params();
    const w = onde(filtros, { metas, exigirMes }, p);
    const chaves = defs.map((d, i) => {
      const corte = cortes?.[i];
      if (DIMENSOES[dims[i]!].tempo || !corte?.mantidas) return d.chave;
      const marcador = p.add([...corte.mantidas].map(String), "text[]");
      if (corte.outros) return `case when ${d.chave} = any(${marcador}) then ${d.chave} end`;
      w.push(`${d.chave} = any(${marcador})`);
      return d.chave;
    });
    const rotulos = defs.map((d, i) => (d.rotulo ? `min(${d.rotulo}) as l${i}` : null));
    const ids = opcoes.comIds
      ? defs.flatMap((d, i) =>
          d.id
            ? [`min(${d.id}) as i${i}`, `count(distinct coalesce(${d.id}, -1))::int as c${i}`]
            : [],
        )
      : [];
    const sel = [
      ...chaves.map((c, i) => `${c} as k${i}`),
      ...rotulos.filter((x): x is string => x != null),
      selMedidas(medidas),
      ...ids,
    ].join(", ");
    const grupo = dims.length ? ` group by ${dims.map((_, i) => i + 1).join(", ")}` : "";
    // ORDER BY determinístico (1ª medida desc, depois as chaves): se o teto cortar, corta as MENORES, sempre as mesmas.
    const ordem = ` order by ${alias(m0)} desc nulls last${dims.map((_, i) => `, ${i + 1}`).join("")}`;
    return {
      sql: `select ${sel} from ${view}${clausula(w)}${grupo}${ordem} limit ${TETO_DE_LINHAS + 1}`,
      params: p.valores,
    };
  };

  // ranking de cada categoria (marginal, pela 1ª medida, sobre o recorte inteiro)
  const topEfetivo = spec.top ?? TOP_PADRAO[spec.kind];
  const pol = politicaDeCorte(topEfetivo != null ? { ...spec, top: topEfetivo } : spec);
  const rankings = dims.map((dm, i): Consulta | null => {
    if (DIMENSOES[dm].tempo) return null;
    const d = defs[i]!;
    const p = new Params();
    const w = clausula(onde(filtros, { metas, exigirMes }, p));
    const limite = p.add(inteiro(pol[i]!.n, "limite"), "int");
    return {
      sql:
        `with g as (select ${d.chave} as k, min(${d.rotulo}) as l, ${medidaSql(m0)} as v from ${view}${w} group by 1), ` +
        `r as (select k, l, v, rank() over (order by v desc nulls last) as rk, ` +
        `row_number() over (order by v desc nulls last, k collate "C") as rn, count(*) over () as n from g) ` +
        `select k, l, v, n::int as n from r where rk <= ${limite} and rn <= ${TETO_DE_EMPATE} order by v desc nulls last, k collate "C"`,
      params: p.valores,
    };
  });

  const saida: Compilado = {
    total,
    grupos: montarGrupos(null),
    rankings,
    agrupar: (cortes) => montarGrupos(cortes),
  };

  if (metas) {
    const p = new Params();
    const w = onde(filtros, { metas: false, exigirMes }, p);
    w.push("vendedor_autoria_cumpre_metas is false");
    saida.foraDeMetas = {
      sql: `select ${SOMA_VALOR} as v, ${rel.itens}::int as n from ${view}${clausula(w)}`,
      params: p.valores,
    };
  }

  if (spec.comparar === "ano_anterior" && filtros.de != null && filtros.ate != null) {
    const ant: Filtros = { ...filtros, de: filtros.de - 12, ate: filtros.ate - 12 };
    const pm = new Params();
    const wm = clausula(onde(ant, { metas, exigirMes: true }, pm));
    const pa = new Params();
    const wa = clausula(onde(ant, { metas, exigirMes: true }, pa));
    saida.anterior = {
      porMes: {
        sql: `select ${YM}::int as k, ${medidaSql(m0)} as v from ${view}${wm} group by 1`,
        params: pm.valores,
      },
      total: { sql: `select ${medidaSql(m0)} as v from ${view}${wa}`, params: pa.valores },
    };
  }

  // Vendas com data posterior a hoje DENTRO do recorte (só informa: o total continua contando-as).
  const recorteDeTempo = filtros.de != null || filtros.ate != null || exigirMes;
  if (recorteDeTempo) saida.futuros = futurosSobre(rel, filtros, { metas, exigirMes });

  if (spec.filtros.cliente?.length) {
    const p = new Params();
    const marcador = p.add(inteiros(spec.filtros.cliente, "cliente"), "int[]");
    saida.clientes = {
      sql: `select cliente_id as cod, min(${TXT("cliente")}) as nome from ${view} where cliente_id = any(${marcador}) group by 1`,
      params: p.valores,
    };
  }
  return saida;
}

/* ── Consultas fixas de apoio (sem parâmetros do usuário) ────────────────────────────────────────────────────────── */

/**
 * Primeiro/último mês com venda REALIZADA e a data da última venda: só data <= hoje (o relógio do banco). Pedido com
 * data futura conta no mês em que cai, mas não define "dados até" nem o mês corrente. Linhas sem mês válido não contam.
 */
export function consultaContexto(schema: string): Consulta {
  return consultaDe(schema, (r) => ({
    sql: `select ${YM_DE("min(data)")}::int as mn, ${YM_DE("max(data)")}::int as mx, to_char(max(data), 'DD/MM/YYYY') as ud from ${r.tabela} where mes is not null and data <= current_date`,
    params: [],
  }));
}
/** Todas as vendas com data posterior a hoje (sem recorte): pedidos, valor e primeiro/último dia. */
export function consultaContextoFuturos(schema: string): Consulta {
  return consultaFuturos(schema, {}, { metas: false, exigirMes: true });
}
export function consultaIndustrias(schema: string): Consulta {
  return consultaDe(schema, (r) => ({
    sql: `select distinct ${TXT("industria")} as nome from ${r.tabela} order by 1`,
    params: [],
  }));
}
export function consultaUfs(schema: string): Consulta {
  return consultaDe(schema, (r) => ({
    sql: `select distinct ${TXT("uf")} as nome from ${r.tabela} order by 1`,
    params: [],
  }));
}
/** Só os clientes que têm venda (a view tem uma linha por item de venda). */
export function consultaClientes(schema: string): Consulta {
  return consultaDe(schema, (r) => ({
    sql: `select cliente_id as cod, min(${TXT("cliente")}) as nome from ${r.tabela} where cliente_id is not null group by 1 order by 2`,
    params: [],
  }));
}

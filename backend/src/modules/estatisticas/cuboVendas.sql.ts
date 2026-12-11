/**
 * Construtor de SQL do cubo de Vendas — porte tipado do protótipo do `dba` (02/10/2026), provado contra o lab.
 *
 * Entra uma `EspecCubo` JÁ VALIDADA (`lerEspec`); sai SQL + parâmetros. Só ids da lista branca viram texto de SQL;
 * todo VALOR vai por `$N`. Duas fases:
 *   · FASE 1 (`f1`): agrega por chaves × pedido (× cliente) — é o que torna `COUNT(DISTINCT)` correto nos
 *     subtotais sem varrer o item inteiro. No caminho PEDIDO (sem produto/grupo) os itens são pré-somados por
 *     pedido (float8 somado dentro do pedido e convertido a numeric ANTES dos subtotais: 0 centavo de
 *     divergência medido em 7.133 pedidos, 2–4× mais rápido).
 *   · FASE 2 (`agg`): `GROUP BY ROLLUP(linhas), ROLLUP(colunas)` — já devolve subtotais e total geral CORRETOS,
 *     inclusive os não aditivos (clientes distintos de uma indústria ≠ soma dos clientes dos seus meses).
 * Os RÓTULOS (nomes) são resolvidos DEPOIS, sobre o resultado pequeno, só onde o bit da máscara GROUPING é 0.
 *
 * Nunca re-somar valores arredondados: o servidor entrega os subtotais, e o `pivotize` os usa como vêm.
 */
import {
  LISTA_BRANCA,
  type ChaveComposta,
  type DimensaoBranca,
} from "./cuboVendas.listaBranca";
import type { EspecCubo, MedidaCliente } from "./cuboVendas.espec";
import { ErroDeEspec } from "./cuboVendas.espec";

const DIMS = new Map(LISTA_BRANCA.dimensoes.map((d) => [d.id, d]));
const FILTROS = new Map(LISTA_BRANCA.filtros.map((f) => [f.id, f]));
const ORDEM_JOINS = ["clientes", "cidades", "cad_prod"] as const;

export interface DimEmUso {
  dim: DimensaoBranca;
  chaves: ChaveComposta[];
  /** Alias da ÚLTIMA chave: é o bit da dimensão na máscara (as chaves de uma composta rolam juntas). */
  ultimoAlias: string;
}

export interface ConsultaCubo {
  sql: string;
  params: unknown[];
  /** Contagem prévia do tamanho (só no caminho ITEM, onde o resultado pode explodir). */
  guarda: { sql: string; params: unknown[] } | null;
  dims: DimEmUso[];
  /** Aliases das chaves, na ORDEM do `GROUPING(...)` da consulta. */
  aliasesSql: string[];
  nivelItem: boolean;
  /** Medidas BASE selecionadas (ids do SQL). */
  medidasSql: string[];
  /**
   * A espec pediu o `ticket` (razão de agregados). O SQL traz só a base (valor e pedidos); quem divide é `mapearLinhas`, no
   * nível de CADA linha do cubo (E3b, 21/11/2026: a razão sai do servidor, a tela não calcula).
   */
  pedeTicket: boolean;
}

class Params {
  readonly valores: unknown[] = [];
  p(v: unknown): string {
    this.valores.push(v);
    return "$" + this.valores.length;
  }
}

const chavesDe = (d: DimensaoBranca): ChaveComposta[] =>
  d.chaves ?? [{ alias: d.id, sqlExpr: d.sqlExpr! }];

/** Quais medidas BASE o SQL precisa (ticket é razão: usa valor e pedidos). */
function medidasBase(medidas: MedidaCliente[]): string[] {
  const s = new Set<string>();
  for (const m of medidas) {
    if (m === "ticket") {
      s.add("valor");
      s.add("pedidos");
    } else if (m === "ultimaCompra") s.add("ultima_compra");
    else s.add(m);
  }
  return [...s];
}

function juntaJoins(espec: EspecCubo, dims: DimEmUso[]): Set<string> {
  const joins = new Set<string>();
  const add = (j: string) => {
    for (const dep of LISTA_BRANCA.dependenciasJoin[j] ?? []) add(dep);
    joins.add(j);
  };
  for (const d of dims) for (const j of d.dim.joins) add(j);
  for (const id of Object.keys(espec.filtros)) {
    for (const j of FILTROS.get(id)?.joins ?? []) add(j);
  }
  return joins;
}

/** Filtros opcionais de dimensão que a espec carrega (os 4 básicos têm tratamento próprio). */
const FILTROS_BASICOS = new Set([
  "situacoes",
  "data_ini",
  "data_fim",
  "mesmo_periodo",
]);

function filtrosDeItem(espec: EspecCubo, P: Params): string[] {
  const out: string[] = [];
  for (const [id, valor] of Object.entries(espec.filtros)) {
    if (FILTROS_BASICOS.has(id) || valor === undefined) continue;
    const f = FILTROS.get(id);
    if (!f) throw new ErroDeEspec(`Filtro fora da lista branca: ${id}`);
    out.push(f.sql.replace("$n", P.p(valor)));
  }
  return out;
}

function ctesDePedido(espec: EspecCubo, P: Params): string {
  const f = espec.filtros;
  const w = [`p.ped_situacao = ANY(${P.p(f.situacoes)}::varchar[])`];
  if (f.data_ini) w.push(`p.ped_data >= ${P.p(f.data_ini)}::date`);
  if (f.data_fim) w.push(`p.ped_data <= ${P.p(f.data_fim)}::date`);
  // Mesmo trecho do ano em cada ano do período (YTD alinhado): o ano corrente PARCIAL só é comparável
  // com o MESMO trecho dos anteriores — ano cheio × ano parcial foi o defeito do "Mapa 3 Anos" do V1.
  // A espec já garantiu data_ini/data_fim e MM-DD(ini) <= MM-DD(fim).
  if (f.mesmo_periodo && f.data_ini && f.data_fim)
    w.push(
      `to_char(p.ped_data,'MM-DD') BETWEEN to_char(${P.p(f.data_ini)}::date,'MM-DD') AND to_char(${P.p(f.data_fim)}::date,'MM-DD')`,
    );
  return `ped0 AS (
  SELECT p.ped_pedido, p.ped_industria, p.ped_cliente, p.ped_vendedor, p.ped_situacao,
         CASE WHEN p.ped_data >= DATE '1990-01-01' THEN p.ped_data END AS data
    FROM pedidos p WHERE ${w.join(" AND ")}
),
ped AS MATERIALIZED (
  SELECT ped0.*, date_trunc('year', data::timestamp)::date AS ano, date_trunc('quarter', data::timestamp)::date AS trimestre,
         date_trunc('month', data::timestamp)::date AS mes
    FROM ped0
)`;
}

export function construirConsulta(espec: EspecCubo): ConsultaCubo {
  const dims: DimEmUso[] = [...espec.linhas, ...espec.colunas].map((id) => {
    const dim = DIMS.get(id);
    if (!dim) throw new ErroDeEspec(`Dimensão fora da lista branca: ${id}`);
    const chaves = chavesDe(dim);
    return { dim, chaves, ultimoAlias: chaves[chaves.length - 1].alias };
  });
  const linhasEmUso = dims.slice(0, espec.linhas.length);
  const colunasEmUso = dims.slice(espec.linhas.length);

  const joins = juntaJoins(espec, dims);
  const nivelItem =
    dims.some((d) => d.dim.id === "produto" || d.dim.id === "grupo_produto") ||
    joins.has("cad_prod");
  const base = medidasBase(espec.medidas);
  const needPed = base.includes("pedidos");
  const needCli = base.includes("clientes");

  const keyCols = dims.flatMap((d) => d.chaves);
  const joinsSql = ORDEM_JOINS.filter((j) => joins.has(j))
    .map((j) => LISTA_BRANCA.joins[j])
    .join("\n    ");
  const SRC = nivelItem
    ? `itens_ped i\n    JOIN ped p ON i.ite_pedido = p.ped_pedido AND i.ite_industria = p.ped_industria`
    : `(SELECT x.ite_pedido, x.ite_industria, SUM(x.ite_totliquido)::numeric AS v, SUM(x.ite_quant)::numeric AS q
         FROM itens_ped x GROUP BY 1, 2) i\n    JOIN ped p ON i.ite_pedido = p.ped_pedido AND i.ite_industria = p.ped_industria`;

  /* ── a consulta principal ──────────────────────────────────────────── */
  const P = new Params();
  const cte = ctesDePedido(espec, P);
  const where = filtrosDeItem(espec, P).join(" AND ") || "TRUE";

  const sel1 = keyCols.map((k) => `${k.sqlExpr} AS ${k.alias}`);
  if (needPed)
    sel1.push(
      'p.ped_pedido COLLATE "C" AS _ped',
      "p.ped_industria AS _ped_ind",
    );
  if (needCli) sel1.push("p.ped_cliente AS _cli");
  const agg1: string[] = [];
  if (base.includes("valor")) {
    agg1.push(
      nivelItem
        ? "SUM(i.ite_totliquido)::numeric AS valor"
        : "SUM(i.v) AS valor",
    );
  }
  if (base.includes("qtd"))
    agg1.push(
      nivelItem ? "SUM(i.ite_quant)::numeric AS qtd" : "SUM(i.q) AS qtd",
    );
  if (base.includes("ultima_compra")) agg1.push("MAX(p.data) AS ultima_compra");

  const grupoPor: string[] = keyCols.map((_, n) => String(n + 1));
  let pos = keyCols.length;
  if (needPed) {
    grupoPor.push(String(pos + 1), String(pos + 2));
    pos += 2;
  }
  if (needCli) grupoPor.push(String(pos + 1));

  const f1 = `f1 AS (
  SELECT ${[...sel1, ...agg1].join(",\n         ")}
    FROM ${SRC}
    ${joinsSql}
   WHERE ${where}${grupoPor.length ? `\n   GROUP BY ${grupoPor.join(", ")}` : ""}
)`;

  const aliasesL = linhasEmUso.flatMap((d) => d.chaves.map((k) => k.alias));
  const aliasesC = colunasEmUso.flatMap((d) => d.chaves.map((k) => k.alias));
  const aliasesSql = [...aliasesL, ...aliasesC];
  /* Dimensão composta (produto, pedido) rola JUNTA: `(a, b)` dentro do ROLLUP. */
  const rollup = (ds: DimEmUso[]) =>
    ds.length === 0
      ? null
      : `ROLLUP (${ds.map((d) => (d.chaves.length > 1 ? `(${d.chaves.map((k) => k.alias).join(", ")})` : d.chaves[0].alias)).join(", ")})`;
  const gs =
    [rollup(linhasEmUso), rollup(colunasEmUso)].filter(Boolean).join(", ") ||
    "()";

  const agg2: string[] = [];
  if (base.includes("valor")) agg2.push("SUM(f1.valor) AS valor");
  if (base.includes("qtd")) agg2.push("SUM(f1.qtd) AS qtd");
  if (needPed) agg2.push("COUNT(DISTINCT (f1._ped, f1._ped_ind)) AS pedidos");
  if (needCli) agg2.push("COUNT(DISTINCT f1._cli) AS clientes");
  if (base.includes("ultima_compra"))
    agg2.push("MAX(f1.ultima_compra) AS ultima_compra");

  const mask = aliasesSql.length ? `GROUPING(${aliasesSql.join(", ")})` : "0";
  const agg = `agg AS (
  SELECT ${[...aliasesSql, `${mask} AS mask`, ...agg2].join(", ")}
    FROM f1 GROUP BY ${gs}
)`;

  const colsDim = dims.map((d) => {
    const chaves = d.chaves.map((k) =>
      d.dim.tipo === "date"
        ? `a.${k.alias}::text AS ${k.alias}`
        : `a.${k.alias}`,
    );
    const bit = aliasesSql.length - 1 - aliasesSql.indexOf(d.ultimoAlias);
    return [
      ...chaves,
      `CASE WHEN (a.mask >> ${bit}) & 1 = 0 THEN ${d.dim.rotuloSql} END AS ${d.dim.id}_rotulo`,
    ].join(", ");
  });
  const saidaMedida: Record<string, string> = {
    valor: "round(a.valor, 4) AS valor",
    qtd: "a.qtd AS qtd",
    pedidos: "a.pedidos AS pedidos",
    clientes: "a.clientes AS clientes",
    ultima_compra: "a.ultima_compra::text AS ultima_compra",
  };
  const selFinal = ["a.mask", ...colsDim, ...base.map((m) => saidaMedida[m])];
  const rotuloJoins = dims
    .filter((d) => d.dim.rotuloJoin)
    .map((d) => d.dim.rotuloJoin!)
    .join("\n  ");
  const sql = `WITH ${cte},\n${f1},\n${agg}\nSELECT ${selFinal.join(",\n       ")}\n  FROM agg a${rotuloJoins ? "\n  " + rotuloJoins : ""}`;

  /* ── a GUARDA de tamanho (só no caminho item) ──────────────────────── */
  let guarda: ConsultaCubo["guarda"] = null;
  if (nivelItem) {
    const G = new Params();
    const cteG = ctesDePedido(espec, G);
    const whereG = filtrosDeItem(espec, G).join(" AND ") || "TRUE";
    const contar = (ds: DimEmUso[]) => {
      const as = ds.flatMap((d) => d.chaves.map((k) => k.alias));
      if (as.length === 0) return "1";
      /* `ROW(...)` SEMPRE: `count(DISTINCT col)` ignora NULL, mas "(sem grupo)", "(data inválida)" e
         "(sem rede)" são membros de verdade — com 1 dimensão a guarda contava 113 onde o resultado tinha 114
         (achado do `dba` ao provar contra o lab). Um ROW nunca é NULL, então conta o membro vazio. */
      return `count(DISTINCT ROW(${as.join(", ")}))::int`;
    };
    guarda = {
      params: G.valores,
      sql: `WITH ${cteG},
f0 AS (
  SELECT ${keyCols.length ? keyCols.map((k) => `${k.sqlExpr} AS ${k.alias}`).join(", ") : "1 AS _u"}
    FROM ${SRC}
    ${joinsSql}
   WHERE ${whereG}${keyCols.length ? `\n   GROUP BY ${keyCols.map((_, n) => n + 1).join(", ")}` : ""}
)
SELECT count(*)::int AS folhas, ${contar(linhasEmUso)} AS linhas, ${contar(colunasEmUso)} AS colunas FROM f0`,
    };
  }

  return {
    sql,
    params: P.valores,
    guarda,
    dims,
    aliasesSql,
    nivelItem,
    medidasSql: base,
    pedeTicket: espec.medidas.includes("ticket"),
  };
}

/* ═══════════════════════ resposta → contrato do motor (`LinhaCubo`) ═══════════════════════ */

export interface LinhaCuboServidor {
  d: Record<string, string | number | null>;
  r: Record<string, string | null>;
  g: number;
  m: Record<string, number | string | null>;
}

const num = (v: unknown): number | null =>
  v === null || v === undefined ? null : Number(v);

/**
 * Converte as linhas do Postgres no formato do `pivotize`.
 *   · a máscara do SQL tem UM bit por CHAVE; a do motor tem UM bit por DIMENSÃO (a composta usa o bit da sua
 *     última chave, que rola junto com as outras) — aqui se faz a conversão;
 *   · chave composta (produto = indústria+código) vira UMA string `indústria|código`;
 *   · `bigint` do Postgres chega como string: contagens e ids inteiros viram número.
 */
export function mapearLinhas(
  rows: Array<Record<string, unknown>>,
  c: ConsultaCubo,
): LinhaCuboServidor[] {
  const nSql = c.aliasesSql.length;
  const nDim = c.dims.length;
  return rows.map((row) => {
    const maskSql = Number(row.mask);
    let g = 0;
    c.dims.forEach((d, i) => {
      const bit = nSql - 1 - c.aliasesSql.indexOf(d.ultimoAlias);
      if (((maskSql >>> bit) & 1) === 1) g |= 1 << (nDim - 1 - i);
    });
    const dv: LinhaCuboServidor["d"] = {};
    const rv: LinhaCuboServidor["r"] = {};
    for (const d of c.dims) {
      const valores = d.chaves.map((k) => row[k.alias]);
      let chave: string | number | null;
      if (d.chaves.length > 1) {
        chave = valores.every((v) => v === null || v === undefined)
          ? null
          : valores.map((v) => String(v ?? "")).join("|");
      } else {
        const v = valores[0] ?? null;
        chave =
          v !== null && d.dim.tipo === "int" ? Number(v) : (v as string | null);
      }
      dv[d.dim.id] = chave;
      const rot = row[`${d.dim.id}_rotulo`];
      rv[d.dim.id] = rot === undefined ? null : (rot as string | null);
    }
    const m: Record<string, number | string | null> = {};
    for (const id of c.medidasSql) {
      if (id === "ultima_compra")
        m.ultimaCompra = (row.ultima_compra as string | null) ?? null;
      else m[id] = num(row[id]);
    }
    /* Ticket = valor ÷ pedidos DO NÍVEL da linha (razão de agregados, nunca média dos tickets das filhas): o mesmo número que a
       tela dividia antes, agora dividido aqui. Sem pedidos (zero ou ausente) não há ticket: `null`. */
    if (c.pedeTicket) {
      const v = m.valor;
      const p = m.pedidos;
      m.ticket =
        v === null ||
        v === undefined ||
        p === null ||
        p === undefined ||
        Number(p) === 0
          ? null
          : Number(v) / Number(p);
    }
    return { d: dv, r: rv, g, m };
  });
}

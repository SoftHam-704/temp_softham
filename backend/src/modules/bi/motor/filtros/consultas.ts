/**
 * Opções e rótulos dos slicers do filtro global — SQL PURO, sem I/O. Todo predicado vem de `onde()` (chart/sql.ts, o
 * único lugar que vira SQL); aqui só se escolhem as colunas fixas de cada dimensão. Valores sempre como parâmetro.
 * Cascata: a lista de cada slicer respeita os OUTROS filtros (o da própria dimensão é descartado).
 */
import { consultaDe } from "../chart/fonte-vendas";
import { Params, TXT, onde, viewDe, type Consulta } from "../chart/sql";
import { LIMITES } from "../chart/entrada";
import type { ChartSpec, Filtros } from "../chart/spec";
import type { RecorteGlobal } from "../rotinas/periodo";
import { aplicarFiltroGlobal } from "./aplicar";
import { lerFiltroGlobal } from "./entrada";
import { LINHAS, expressaoDaLinha } from "./linhas";
import type { FiltroGlobal } from "./tipos";

export const DIMS_DE_OPCOES = ["industria", "cliente", "vendedor", "uf", "rede", "linha"] as const;
export type DimDeOpcoes = (typeof DIMS_DE_OPCOES)[number];

/** Itens devolvidos por lista; a consulta pede 1 a mais para saber se truncou. */
export const MAX_ITENS = 50;
export const MIN_BUSCA = 2;
export const SEM_ACESSO = "sem acesso";

export interface ItemDeOpcao {
  /** Id (indústria/cliente/vendedor) ou texto (UF/rede/chave de linha) — o que vai no filtro. */
  k: number | string;
  l: string;
  /** Faturamento no recorte dos outros filtros. */
  v: number;
  /** Só presente (true) quando a indústria/cliente está inativo mas tem venda no recorte. */
  inativa?: true;
}
export interface PedidoDeOpcoes {
  dim: DimDeOpcoes;
  busca?: string;
  filtro: FiltroGlobal;
}

interface DefDaDim {
  chave: string;
  rotulo: string;
  /** Predicado fixo extra (linhas sem a chave não são opção). */
  existe?: string;
  /** Expressão booleana de "ativo" (agregada com bool_or). */
  ativo?: string;
  metas: boolean;
  ordem: "valor" | "nome" | "chave";
}
const DEFS: Record<DimDeOpcoes, DefDaDim> = {
  industria: {
    chave: "industria_id",
    rotulo: TXT("industria"),
    existe: "industria_id is not null",
    ativo: "industria_ativa",
    metas: false,
    ordem: "valor",
  },
  cliente: {
    chave: "cliente_id",
    rotulo: TXT("cliente"),
    existe: "cliente_id is not null",
    ativo: "cliente_ativo",
    metas: false,
    ordem: "valor",
  },
  // Como o V1: só quem cumpre metas (promotor/coringa não é opção).
  vendedor: {
    chave: "vendedor_autoria_id",
    rotulo: TXT("vendedor_autoria"),
    existe: "vendedor_autoria_id is not null",
    metas: true,
    ordem: "nome",
  },
  uf: { chave: TXT("uf"), rotulo: TXT("uf"), metas: false, ordem: "chave" },
  // `rede` crua, a mesma coluna do predicado de `onde()`.
  rede: {
    chave: "rede",
    rotulo: "rede",
    existe: "nullif(btrim(rede), '') is not null",
    metas: false,
    ordem: "valor",
  },
  // Linha: lista fixa de 8 chaves (consulta própria em `consultaDeLinhas`); a chave aqui só serve de formalidade.
  linha: { chave: "linha", rotulo: "linha", metas: false, ordem: "chave" },
};

const tem = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);

/** Recorte neutro: serve quando o filtro não traz anos/meses (`aplicarFiltroGlobal` nem olha o recorte). */
export const RECORTE_NEUTRO: RecorteGlobal = {
  principal: [],
  base: [],
  anoPrincipal: null,
  anoBase: null,
  envoltoria: null,
  vazio: false,
  padrao: true,
};
export const querPeriodo = (f: FiltroGlobal) => !!f.anos?.length || !!f.meses?.length;

/** `%`, `_` e `\` do texto digitado viram literais no `ilike` (escape `\`). */
export const escaparLike = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

/** Entrada do navegador → pedido validado (a dimensão fora da lista recusa; filtro passa por `lerFiltroGlobal`). */
export function lerPedidoDeOpcoes(entrada: unknown): PedidoDeOpcoes {
  if (typeof entrada !== "object" || entrada === null || Array.isArray(entrada))
    throw new Error("Pedido inválido.");
  const e = entrada as Record<string, unknown>;
  for (const k of Object.keys(e))
    if (k !== "dim" && k !== "busca" && k !== "filtro") throw new Error("Pedido inválido.");
  const dim = e["dim"];
  if (typeof dim !== "string" || !(DIMS_DE_OPCOES as readonly string[]).includes(dim))
    throw new Error("Dimensão inválida.");
  const out: PedidoDeOpcoes = { dim: dim as DimDeOpcoes, filtro: lerFiltroGlobal(e["filtro"]) };
  if (e["busca"] != null) {
    if (typeof e["busca"] !== "string" || e["busca"].length > LIMITES.tamanhoDoTexto)
      throw new Error("Busca inválida.");
    const b = e["busca"].trim();
    // Busca curta demais não filtra (evita varrer a lista por 1 letra).
    if (b.length >= MIN_BUSCA) out.busca = b;
  }
  return out;
}

const ESQUELETO: ChartSpec = { kind: "table", dims: [], measures: ["faturamento"], filtros: {} };

/** Filtro global sem a própria dimensão → `Filtros` do motor, pelo mesmo caminho das rotinas (`aplicarFiltroGlobal`). */
export function filtrosDosOutros(
  dim: DimDeOpcoes,
  g: FiltroGlobal,
  recorte: RecorteGlobal | null,
): Filtros {
  const outros: FiltroGlobal = { ...g };
  delete outros[dim];
  return aplicarFiltroGlobal(ESQUELETO, outros, recorte ?? RECORTE_NEUTRO).spec.filtros;
}

/**
 * Opções da linha de produto: SEMPRE as 8 chaves da lista branca (também as sem venda), com o faturamento de cada uma no
 * recorte dos OUTROS filtros — uma única varredura. Um item pode estar em mais de uma linha: a soma das linhas pode passar
 * do total. Rótulos e colunas são literais do código (nada vem do usuário); sem busca.
 */
function consultaDeLinhas(
  schema: string,
  p: PedidoDeOpcoes,
  recorte: RecorteGlobal | null,
): Consulta {
  const par = new Params();
  const w = onde(
    filtrosDosOutros("linha", p.filtro, recorte),
    { metas: false, exigirMes: false },
    par,
  );
  // Linha é atributo do item: lê SEMPRE a view (por isso `viewDe` direto, sem `consultaDe`).
  const somas = LINHAS.map(
    (l, i) =>
      `round(coalesce(sum(valor) filter (where ${expressaoDaLinha(l.chave)}), 0), 2)::float8 as s${i}`,
  ).join(", ");
  const valores = LINHAS.map((l, i) => `('${l.chave}', '${l.rotulo}', t.s${i}, ${i})`).join(", ");
  return {
    sql:
      `select x.k, x.l, x.v from (select ${somas} from ${viewDe(schema)}${w.length ? ` where ${w.join(" and ")}` : ""}) t ` +
      `cross join lateral (values ${valores}) as x(k, l, v, o) order by x.o`,
    params: par.valores,
  };
}

/** As opções de um slicer: valores com venda no recorte dos OUTROS filtros. Pede MAX_ITENS+1 linhas. */
export function consultaDeOpcoes(
  schema: string,
  p: PedidoDeOpcoes,
  recorte: RecorteGlobal | null,
): Consulta {
  if (!tem(DEFS, p.dim)) throw new Error("Dimensão inválida.");
  if (p.dim === "linha") return consultaDeLinhas(schema, p, recorte);
  const d = DEFS[p.dim];
  const par = new Params();
  const w = onde(
    filtrosDosOutros(p.dim, p.filtro, recorte),
    { metas: d.metas, exigirMes: false },
    par,
  );
  if (d.existe) w.push(d.existe);
  if (p.busca)
    w.push(`${d.rotulo} ilike ${par.add(`%${escaparLike(p.busca)}%`, "text")} escape '\\'`);
  const ordem =
    d.ordem === "valor"
      ? "order by 3 desc nulls last, 1"
      : d.ordem === "nome"
        ? "order by 2, 1"
        : "order by 1";
  const ativa = d.ativo ? `, bool_or(${d.ativo}) as ativa` : "";
  return consultaDe(schema, (r) => ({
    sql:
      `select ${d.chave} as k, min(${d.rotulo}) as l, round(coalesce(sum(valor), 0), 2)::float8 as v${ativa} ` +
      `from ${r.tabela}${w.length ? ` where ${w.join(" and ")}` : ""} group by 1 ${ordem} limit ${MAX_ITENS + 1}`,
    params: par.valores,
  }));
}

/** Linhas da consulta → itens (corta no limite e marca `truncado`). */
export function itensDeOpcoes(
  dim: DimDeOpcoes,
  rows: Array<Record<string, unknown>>,
): { itens: ItemDeOpcao[]; truncado: boolean } {
  const numerica = dim === "industria" || dim === "cliente" || dim === "vendedor";
  const itens = rows.slice(0, MAX_ITENS).map((r): ItemDeOpcao => {
    const it: ItemDeOpcao = {
      k: numerica ? Number(r["k"]) : String(r["k"]),
      l: String(r["l"]),
      v: Number(r["v"] ?? 0),
    };
    if (r["ativa"] === false) it.inativa = true;
    return it;
  });
  return { itens, truncado: rows.length > MAX_ITENS };
}

/** "Dados até" em ISO (só venda realizada), para montar o recorte de anos/meses. */
export function consultaUltimoDia(schema: string): Consulta {
  return consultaDe(schema, (r) => ({
    sql: `select to_char(max(data), 'YYYY-MM-DD') as ud from ${r.tabela} where mes is not null and data <= current_date`,
    params: [],
  }));
}

type IdsParaRotulo = Pick<FiltroGlobal, "industria" | "cliente" | "vendedor">;

/** Nomes de TODOS os ids pedidos em UMA consulta (uma linha por dimensão/id que existe). Sem ids → null. */
export function consultaDeRotulos(schema: string, g: IdsParaRotulo): Consulta | null {
  if (!g.industria?.length && !g.cliente?.length && !g.vendedor?.length) return null;
  return consultaDe(schema, (r) => {
    const par = new Params();
    const partes: string[] = [];
    const parte = (dim: string, ids: number[] | undefined, chave: string, rotulo: string) => {
      if (!ids?.length) return;
      partes.push(
        `select '${dim}'::text as d, ${chave}::int as k, min(${rotulo}) as l from ${r.tabela} where ${chave} = any(${par.add(ids, "int[]")}) group by 2`,
      );
    };
    parte("industria", g.industria, "industria_id", TXT("industria"));
    parte("cliente", g.cliente, "cliente_id", TXT("cliente"));
    parte("vendedor", g.vendedor, "vendedor_autoria_id", TXT("vendedor_autoria"));
    return { sql: partes.join(" union all "), params: par.valores };
  });
}

export type RotulosDoFiltro = Record<"industria" | "cliente" | "vendedor", Record<string, string>>;

/** Rótulos por id; id que o banco não devolveu fica "sem acesso" (nada de nome vazado nem de adivinhação). */
export function rotulosDeLinhas(
  g: IdsParaRotulo,
  rows: Array<Record<string, unknown>>,
): RotulosDoFiltro {
  const achados = new Map(rows.map((r) => [`${String(r["d"])}:${Number(r["k"])}`, String(r["l"])]));
  const out: RotulosDoFiltro = { industria: {}, cliente: {}, vendedor: {} };
  for (const dim of ["industria", "cliente", "vendedor"] as const)
    for (const id of g[dim] ?? []) out[dim][String(id)] = achados.get(`${dim}:${id}`) ?? SEM_ACESSO;
  return out;
}

/**
 * Catálogo do gráfico livre: a LISTA BRANCA de dimensões e medidas que o usuário (ou o Jev) pode combinar.
 * Nada fora daqui vira consulta — não há SQL livre, só `ChartSpec` validada contra este catálogo.
 *
 * Fato canônico: UMA linha por ITEM de pedido de VENDA (só P e F; cotação e cancelado nunca). Valor = soma do
 * líquido dos ITENS. Em produção este fato é uma VIEW no banco do RepOne; aqui ele é montado da planilha de exemplo.
 */
import type { Client, Dataset, Order, Ym } from "../data/load";
import { ymM, ymY } from "../data/load";
import type { DimFiltravel, Fmt } from "../engine/types";
import { monthShort } from "../engine/format";
import { rotuloDeProduto } from "./rotulo";

export type DimId =
  | "mes"
  | "trimestre"
  | "ano"
  | "industria"
  | "produto"
  | "grupo"
  | "cliente"
  | "uf"
  | "cidade"
  | "vendedor"
  | "segmento";
export type MeasureId =
  "faturamento" | "quantidade" | "pedidos" | "clientes" | "produtos" | "ticket";
export type ChartKind =
  | "line"
  | "bar"
  | "hbar"
  | "stacked"
  | "donut"
  | "pareto"
  | "heatmap"
  | "scatter"
  | "table"
  | "kpi";

/** Uma linha por item de pedido de venda, já com os atributos do pedido e do cliente. */
export interface Fact {
  ped: number;
  ym: Ym;
  cli: number;
  cliente: string;
  uf: string;
  cidade: string;
  vendedor: string;
  segmento: string;
  industria: string;
  produto: string;
  grupo: string;
  cod: string;
  qtd: number;
  liq: number;
  /** Vendedor da autoria cumpre metas? `false` = promotor/coringa (some dos gráficos de vendedor). Ausente = cumpre. */
  cumpre?: boolean;
  /** Atributos só dos filtros globais por ID (ausentes no dataset de planilha: então não casam com o filtro). */
  indId?: number;
  vendId?: number;
  rede?: string;
  /** Chaves de linha de produto (ausente no dataset de planilha: então não casa com o filtro `linha`). */
  linhas?: readonly string[];
}

const cache = new WeakMap<Dataset, Fact[]>();
/** Itens de pedidos de venda (P/F). Item sem pedido de venda correspondente fica de fora (nunca vira venda por engano). */
export function buildFacts(d: Dataset): Fact[] {
  const hit = cache.get(d);
  if (hit) return hit;
  // O pedido tem identidade (indústria, número): o mesmo número em indústrias diferentes são pedidos diferentes.
  const orders = new Map<string, Order>();
  for (const o of d.orders) if (o.sale) orders.set(`${o.industria}|${o.id}`, o);
  const clients = new Map<number, Client>();
  for (const c of d.clients) clients.set(c.cod, c);
  const out: Fact[] = [];
  for (const it of d.items) {
    const o = orders.get(`${it.industria}|${it.ped}`);
    if (!o) continue;
    const c = clients.get(o.cli);
    out.push({
      ped: it.ped,
      ym: o.ym,
      cli: o.cli,
      cliente: o.cliente,
      uf: c?.uf || "—",
      cidade: c?.cidade || "—",
      vendedor: o.vendedor || "—",
      segmento: c?.segmento || "—",
      industria: it.industria || o.industria || "—",
      indId: o.indId,
      produto: it.produto || it.cod || "—",
      grupo: it.grupo || "—",
      cod: it.cod,
      qtd: it.qtd,
      liq: it.liq,
    });
  }
  cache.set(d, out);
  return out;
}

/** O que o rótulo precisa saber do recorte: com UMA indústria filtrada, ela já está no contexto. */
export interface ContextoDeRotulo {
  industriaUnica: boolean;
}

export type Grupo = "Quando" | "O quê" | "Quem" | "Onde";
export interface DimDef {
  id: DimId;
  rotulo: string;
  grupo: Grupo;
  /** Dimensão de tempo: ordena por data (não por valor) e é a única que serve de eixo de linha. */
  tempo: boolean;
  /** Identidade da categoria (nunca o texto exibido quando os dois diferem: cliente é o código, produto é indústria+código). */
  chave: (f: Fact) => string | number;
  /** Texto exibido de uma categoria, tirado de um fato dela. Ausente = o texto da própria chave. */
  etiqueta?: (f: Fact, ctx?: ContextoDeRotulo) => string;
  rotuloDe: (k: string | number) => string;
  /** ID de um fato quando a chave é o NOME (indústria, vendedor); só serve ao clique-para-filtrar. */
  idDe?: (f: Fact) => number | undefined;
}

/** Dimensões em que o clique do gráfico filtra, e o campo do filtro global que cada uma liga. */
export const FILTRO_DA_DIM = {
  industria: "industria",
  cliente: "cliente",
  vendedor: "vendedor",
  uf: "uf",
} as const satisfies Partial<Record<DimId, DimFiltravel>>;
export const filtraPorClique = (d: DimId): d is keyof typeof FILTRO_DA_DIM =>
  Object.prototype.hasOwnProperty.call(FILTRO_DA_DIM, d);
/** Tipos de gráfico de UMA dimensão em que o clique do item filtra. */
const TIPOS_CLICAVEIS: ReadonlySet<ChartKind> = new Set(["hbar", "donut", "pareto", "bar"]);
/** A dimensão que o clique deste gráfico filtra (ranking/rosca/curva/barras de 1 dimensão clicável), ou null. */
export const dimDoClique = (spec: {
  kind: ChartKind;
  dims: DimId[];
}): keyof typeof FILTRO_DA_DIM | null =>
  TIPOS_CLICAVEIS.has(spec.kind) && spec.dims.length === 1 && filtraPorClique(spec.dims[0]!)
    ? spec.dims[0]!
    : null;

const trimestre = (ym: Ym) => ymY(ym) * 4 + Math.floor((ymM(ym) - 1) / 3);
const txt = (k: string | number) => String(k);

export const DIMENSOES: Record<DimId, DimDef> = {
  mes: {
    id: "mes",
    rotulo: "Mês",
    grupo: "Quando",
    tempo: true,
    chave: (f) => f.ym,
    rotuloDe: (k) => monthShort(Number(k)),
  },
  trimestre: {
    id: "trimestre",
    rotulo: "Trimestre",
    grupo: "Quando",
    tempo: true,
    chave: (f) => trimestre(f.ym),
    rotuloDe: (k) => `T${(Number(k) % 4) + 1}/${String(Math.floor(Number(k) / 4)).slice(2)}`,
  },
  ano: {
    id: "ano",
    rotulo: "Ano",
    grupo: "Quando",
    tempo: true,
    chave: (f) => ymY(f.ym),
    rotuloDe: txt,
  },
  industria: {
    id: "industria",
    rotulo: "Indústria",
    grupo: "O quê",
    tempo: false,
    chave: (f) => f.industria,
    rotuloDe: txt,
    idDe: (f) => f.indId,
  },
  produto: {
    id: "produto",
    rotulo: "Produto",
    grupo: "O quê",
    tempo: false,
    // O produto é a chave natural (indústria, código); o nome é só o rótulo.
    chave: (f) => `${f.industria}|${f.cod}`,
    etiqueta: (f, ctx) =>
      // `produto` do fato já cai no código quando o nome é vazio ("—" só se os dois forem vazios).
      rotuloDeProduto(f.cod, f.produto === "—" ? "" : f.produto, f.industria, ctx?.industriaUnica),
    rotuloDe: txt,
  },
  grupo: {
    id: "grupo",
    rotulo: "Grupo de produto",
    grupo: "O quê",
    tempo: false,
    chave: (f) => f.grupo,
    rotuloDe: txt,
  },
  cliente: {
    id: "cliente",
    rotulo: "Cliente",
    grupo: "Quem",
    tempo: false,
    chave: (f) => f.cli,
    etiqueta: (f) => f.cliente,
    rotuloDe: txt,
  },
  vendedor: {
    id: "vendedor",
    rotulo: "Vendedor",
    grupo: "Quem",
    tempo: false,
    chave: (f) => f.vendedor,
    rotuloDe: txt,
    idDe: (f) => f.vendId,
  },
  segmento: {
    id: "segmento",
    rotulo: "Área de atuação",
    grupo: "Quem",
    tempo: false,
    chave: (f) => f.segmento,
    rotuloDe: txt,
  },
  uf: {
    id: "uf",
    rotulo: "UF",
    grupo: "Onde",
    tempo: false,
    chave: (f) => f.uf,
    rotuloDe: txt,
  },
  cidade: {
    id: "cidade",
    rotulo: "Cidade",
    grupo: "Onde",
    tempo: false,
    chave: (f) => f.cidade,
    rotuloDe: txt,
  },
};

export interface MedidaDef {
  id: MeasureId;
  rotulo: string;
  fmt: Fmt;
  /** Aditiva: o total é a soma das partes (serve para empilhar, rosca, Pareto e "Outros"). Distinta/razão NUNCA se soma. */
  aditiva: boolean;
  calc: (fatos: Fact[]) => number | null;
}
const round2 = (v: number) => Math.round(v * 100) / 100;
/** Identidade do pedido: (indústria, número). */
export const pedidoChave = (f: Fact) => `${f.industria}|${f.ped}`;
const distintos = <T>(fatos: Fact[], f: (x: Fact) => T) => new Set(fatos.map(f)).size;

export const MEDIDAS: Record<MeasureId, MedidaDef> = {
  faturamento: {
    id: "faturamento",
    rotulo: "Faturamento",
    fmt: "brl",
    aditiva: true,
    calc: (fs) => round2(fs.reduce((s, f) => s + f.liq, 0)),
  },
  quantidade: {
    id: "quantidade",
    rotulo: "Quantidade",
    fmt: "num",
    aditiva: true,
    calc: (fs) => fs.reduce((s, f) => s + f.qtd, 0),
  },
  pedidos: {
    id: "pedidos",
    rotulo: "Pedidos",
    fmt: "num",
    aditiva: false,
    calc: (fs) => distintos(fs, pedidoChave),
  },
  clientes: {
    id: "clientes",
    rotulo: "Clientes",
    fmt: "num",
    aditiva: false,
    calc: (fs) => distintos(fs, (f) => f.cli),
  },
  produtos: {
    id: "produtos",
    rotulo: "Produtos (SKUs)",
    fmt: "num",
    aditiva: false,
    calc: (fs) => distintos(fs, (f) => `${f.industria}|${f.cod}`),
  },
  ticket: {
    id: "ticket",
    rotulo: "Ticket médio",
    fmt: "brl",
    aditiva: false,
    calc: (fs) => {
      const p = distintos(fs, pedidoChave);
      return p ? round2(fs.reduce((s, f) => s + f.liq, 0)) / p : null;
    },
  },
};

export const ROTULO_TIPO: Record<ChartKind, string> = {
  line: "Linha",
  bar: "Barras",
  hbar: "Ranking",
  stacked: "Barras empilhadas",
  donut: "Rosca",
  pareto: "Pareto (ABC)",
  heatmap: "Mapa de calor",
  scatter: "Dispersão",
  table: "Tabela",
  kpi: "Indicadores",
};

export interface Intervalo {
  min: Ym;
  max: Ym;
}

/** Primeiro e último mês com venda (laço, não `Math.min(...itens)`: com centenas de milhares de itens o spread estoura a pilha). */
export function intervaloDeMeses(d: Dataset): { min: Ym; max: Ym } | null {
  const fs = buildFacts(d);
  if (!fs.length) return null;
  let min = Infinity;
  let max = -Infinity;
  for (const f of fs) {
    if (f.ym < min) min = f.ym;
    if (f.ym > max) max = f.ym;
  }
  return { min, max };
}

/** Data da última venda do dado (dd/mm/aaaa): para avisar que o mês corrente pode estar incompleto. */
export function ultimoDiaDoDado(d: Dataset): string | undefined {
  let t = -Infinity;
  let achada: { y: number; m: number; d: number } | undefined;
  for (const o of d.orders)
    if (o.sale && o.date.t > t) {
      t = o.date.t;
      achada = o.date;
    }
  if (!achada) return undefined;
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(achada.d)}/${p(achada.m)}/${achada.y}`;
}

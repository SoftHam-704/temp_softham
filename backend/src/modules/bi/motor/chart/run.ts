/**
 * Executa uma `ChartSpec` (já validada) sobre o fato canônico de vendas e devolve uma TABELA plana — a mesma que
 * fica por trás de qualquer gráfico. Regras que não se negociam aqui:
 *  - só pedido de venda (P/F), por construção do fato;
 *  - medida não aditiva (pedidos, clientes, SKUs, ticket) nunca é somada entre linhas: o total vem dos fatos;
 *  - cortar categorias nunca engana: soma em "Outros" só quando a medida soma; senão avisa que omitiu;
 *  - tudo o que foi cortado, omitido ou comparado vira AVISO escrito.
 *
 * Há DUAS fontes para o mesmo pós-processamento: os fatos em memória (`executar`, a planilha de exemplo) e o banco do
 * RepOne (`executarSql`, em `executar-sql.server.ts`). As duas só entregam AGREGADOS (ranking de cada categoria,
 * grupos já somados, total, ano anterior); ordenar, cortar em "Outros", avisar e comparar é feito aqui, uma vez.
 */
import type { Dataset, Ym } from "../data/load";
import type { Fmt } from "../engine/types";
import { brl, int, monthName, pct, periodLabel } from "../engine/format";
import type { RotulosDoFiltro } from "../filtros/consultas";
import { rotuloDaLinha } from "../filtros/linhas";
import type { AplicacaoDaPergunta } from "../filtros/pergunta";
import {
  buildFacts,
  DIMENSOES,
  filtraPorClique,
  MEDIDAS,
  type ContextoDeRotulo,
  type DimId,
  type Fact,
  type MeasureId,
} from "./catalog";
import {
  consultaDe,
  SERIES_MAXIMO,
  TOP_PADRAO,
  validar,
  type ChartSpec,
  type Filtros,
} from "./spec";

export interface Coluna {
  id: string;
  rotulo: string;
  fmt: Fmt;
  papel: "dim" | "medida";
  medida?: MeasureId;
  /** Coluna do mesmo período do ano anterior. */
  anterior?: boolean;
}
export type Linha = Record<string, string | number | null>;
export interface ChartResult {
  spec: ChartSpec;
  colunas: Coluna[];
  /** Tabela plana: uma linha por combinação das dimensões. As dimensões vêm como RÓTULO. */
  linhas: Linha[];
  /** Chaves brutas de cada linha (mesma ordem de `linhas`): serve para alinhar com o ano anterior. */
  chaves: Array<Array<string | number>>;
  /**
   * ID de filtro de cada dimensão de cada linha (mesma ordem de `linhas`), só para o clique-para-filtrar: `undefined` =
   * dimensão sem filtro; `null` = item que NÃO pode filtrar (agrega 2+ cadastros, sem cadastro, "Outros").
   */
  ids?: Array<Array<number | string | null | undefined>>;
  /** Total do recorte por medida, calculado dos fatos (nunca somando as linhas). */
  total: Record<string, number | null>;
  avisos: string[];
  fonte: string;
  consulta: string;
  periodo: string;
  vazio: boolean;
  /** O que a pergunta fez com o filtro global (preenchido no servidor; ausente = sem filtro global). */
  aplicacao?: AplicacaoDaPergunta;
}

export const OUTROS = "Outros";

export type IdDeFiltro = number | string | null | undefined;
/** ID de filtro das dimensões cuja chave JÁ é o ID (cliente: o código; UF: a sigla). Sem cadastro ("—") ou "Outros" = null. */
export function idDaChave(dm: DimId, chave: string | number): number | string | null {
  if (chave === OUTROS) return null;
  if (dm === "cliente") {
    const n = Number(chave);
    return String(chave) !== "—" && Number.isInteger(n) && n >= 0 ? n : null;
  }
  if (dm === "uf") return /^[A-Z]{2}$/.test(String(chave)) ? String(chave) : null;
  return null;
}

export function filtrar(fatos: Fact[], f: Filtros): Fact[] {
  const ind = f.industria?.length ? new Set(f.industria) : null;
  const uf = f.uf?.length ? new Set(f.uf) : null;
  const cli = f.cliente?.length ? new Set(f.cliente) : null;
  const ven = f.vendedor?.length ? new Set(f.vendedor) : null;
  // Campos novos: presente (mesmo vazio) filtra; fato sem o atributo não casa (como NULL = any(...) no banco).
  const indId = f.industriaId ? new Set(f.industriaId) : null;
  const venId = f.vendedorId ? new Set(f.vendedorId) : null;
  const rede = f.rede ? new Set(f.rede) : null;
  const linha = f.linha ? new Set(f.linha) : null;
  const meses = f.meses ? new Set(f.meses) : null;
  return fatos.filter(
    (x) =>
      (!indId || (x.indId != null && indId.has(x.indId))) &&
      (!venId || (x.vendId != null && venId.has(x.vendId))) &&
      (!rede || (x.rede != null && rede.has(x.rede))) &&
      (!linha || (x.linhas != null && x.linhas.some((l) => linha.has(l)))) &&
      (!meses || meses.has((x.ym % 12) + 1)) &&
      (f.de == null || x.ym >= f.de) &&
      (f.ate == null || x.ym <= f.ate) &&
      (!ind || ind.has(x.industria)) &&
      (!uf || uf.has(x.uf)) &&
      (!cli || cli.has(x.cli)) &&
      (!ven || ven.has(x.vendedor)),
  );
}

export type Chave = string | number;
const medidaDe = (m: MeasureId, fs: Fact[]) => MEDIDAS[m].calc(fs);

/* ── Agregados: o que as duas fontes entregam ─────────────────────────────────────────────────────────────────────── */

/** Uma linha já somada: as chaves e rótulos de cada dimensão e o valor de cada medida pedida. */
export interface Agregado {
  chaves: Chave[];
  rotulos: string[];
  v: Record<string, number | null>;
  /** IDs de filtro por dimensão (ver `ChartResult.ids`). */
  ids?: IdDeFiltro[];
}
export interface Categoria {
  chave: Chave;
  rotulo: string;
  valor: number | null;
}
/** As maiores categorias de UMA dimensão (pela 1ª medida, sobre o recorte inteiro) e quantas existem ao todo. */
export interface Ranking {
  cats: Categoria[];
  total: number;
}
/** O quanto cada dimensão pode mostrar: tempo nunca é cortado; categoria mostra `n` (e soma o resto em "Outros", se puder). */
export interface Politica {
  tempo: boolean;
  n: number;
  comOutros: boolean;
}
export interface Corte {
  /** Ordem de exibição das chaves (as mantidas, em ordem de valor; "Outros" fica de fora e vai por último). */
  ordem: Chave[];
  /** Chaves mantidas; `null` = sem corte (todas aparecem). */
  mantidas: Set<Chave> | null;
  /** O que não foi mantido vira "Outros" (true) ou é omitido (false). */
  outros: boolean;
  /** Chave original → chave reduzida (ou null se omitida). */
  mapa: (k: Chave) => Chave | null;
}

/** 1ª dimensão não temporal é a "categoria" (capada pelo `top`); a 2ª, se houver, é a "série" (capada em SERIES_MAXIMO). */
export function politicaDeCorte(spec: ChartSpec): Politica[] {
  const { dims, kind } = spec;
  const top = spec.top ?? 12;
  const usaCategoriaPrimeira = dims[0] != null && !DIMENSOES[dims[0]].tempo;
  return dims.map((dm, i): Politica => {
    if (DIMENSOES[dm].tempo) return { tempo: true, n: 0, comOutros: false };
    if (i === 0 && usaCategoriaPrimeira) {
      const n = kind === "donut" ? Math.min(top, 8) : top;
      const comOutros =
        kind === "donut" || kind === "bar" || kind === "stacked" || kind === "heatmap";
      return { tempo: false, n, comOutros };
    }
    return {
      tempo: false,
      n: kind === "heatmap" ? Math.min(top, 12) : SERIES_MAXIMO,
      comOutros: true,
    };
  });
}

/** Desempate determinístico nas duas fontes: a chave natural em ordem de bytes (= `collate "C"` no banco), nunca o rótulo. */
export const cmpChave = (a: string | number, b: string | number) => {
  const x = String(a);
  const y = String(b);
  return x < y ? -1 : x > y ? 1 : 0;
};

/** Maior valor primeiro; empate (e valor ausente) pela chave natural. Devolve as `n` primeiras. */
export function ordenarCategorias(cats: Categoria[], n: number): Categoria[] {
  return [...cats]
    .sort((a, b) => (b.valor ?? -Infinity) - (a.valor ?? -Infinity) || cmpChave(a.chave, b.chave))
    .slice(0, n);
}

/** Mantém as `n` maiores categorias; o resto vira "Outros" (só se a medida soma) ou é omitido. Avisa o que fez. */
export function cortar(
  dim: DimId,
  ranking: Ranking,
  medida: MeasureId,
  pol: Politica,
  avisos: string[],
): Corte {
  const n = pol.n;
  const todas = ranking.cats.map((c) => c.chave);
  if (ranking.total <= n) return { ordem: todas, mantidas: null, outros: false, mapa: (k) => k };
  const rot = DIMENSOES[dim].rotulo.toLowerCase();
  if (pol.comOutros && MEDIDAS[medida].aditiva) {
    const manter = todas.slice(0, n - 1);
    const set = new Set<Chave>(manter);
    avisos.push(
      `Mostrando os ${n - 1} maiores ${rot}s; os outros ${ranking.total - (n - 1)} foram somados em "${OUTROS}".`,
    );
    return {
      ordem: manter,
      mantidas: set,
      outros: true,
      mapa: (k) => (set.has(k) ? k : OUTROS),
    };
  }
  const manter = todas.slice(0, n);
  const set = new Set<Chave>(manter);
  avisos.push(
    `Mostrando os ${n} maiores de ${ranking.total} (${rot}); os demais ficam de fora do gráfico, mas contam no total.`,
  );
  return {
    ordem: manter,
    mantidas: set,
    outros: false,
    mapa: (k) => (set.has(k) ? k : null),
  };
}

/** Corte de cada dimensão a partir dos rankings (tempo não tem ranking: nunca é cortado). */
export function cortesDe(
  spec: ChartSpec,
  rankings: Array<Ranking | null>,
  avisos: string[],
): Corte[] {
  const pol = politicaDeCorte(spec);
  return spec.dims.map((dm, i) => {
    if (pol[i]!.tempo) return { ordem: [], mantidas: null, outros: false, mapa: (k) => k };
    return cortar(dm, rankings[i]!, spec.measures[0]!, pol[i]!, avisos);
  });
}

export function colunasDe(spec: ChartSpec): Coluna[] {
  return [
    ...spec.dims.map<Coluna>((dm, i) => ({
      id: `d${i}`,
      rotulo: DIMENSOES[dm].rotulo,
      fmt: "num",
      papel: "dim",
    })),
    ...spec.measures.map<Coluna>((m) => ({
      id: m,
      rotulo: MEDIDAS[m].rotulo,
      fmt: MEDIDAS[m].fmt,
      papel: "medida",
      medida: m,
    })),
  ];
}

export function textoFiltrosCom(
  f: Filtros,
  nomeCliente: (cod: number) => string,
  rotulos?: RotulosDoFiltro,
): string {
  const p: string[] = [];
  if (f.industria?.length) p.push(`indústria: ${f.industria.join(", ")}`);
  if (f.uf?.length) p.push(`UF: ${f.uf.join(", ")}`);
  if (f.cliente?.length) p.push(`cliente: ${f.cliente.map(nomeCliente).join(", ")}`);
  if (f.vendedor?.length) p.push(`vendedor: ${f.vendedor.join(", ")}`);
  // Filtros globais por id: só com os rótulos do servidor (nunca ids crus no texto).
  if (rotulos) {
    const nomes = (dim: keyof RotulosDoFiltro, ids: number[]) =>
      ids.map((id) => rotulos[dim][String(id)] ?? "não identificado").join(", ");
    if (f.industriaId?.length) p.push(`indústria (filtro): ${nomes("industria", f.industriaId)}`);
    if (f.vendedorId?.length) p.push(`vendedor (filtro): ${nomes("vendedor", f.vendedorId)}`);
    if (f.rede?.length) p.push(`rede: ${f.rede.join(", ")}`);
    if (f.linha?.length) p.push(`linha: ${f.linha.map(rotuloDaLinha).join(", ")}`);
    if (f.meses?.length) p.push(`meses: ${f.meses.map((m) => monthName(m)).join(", ")}`);
  }
  return p.join(" • ");
}
export function textoFiltros(f: Filtros, d: Dataset): string {
  return textoFiltrosCom(f, (c) => d.clients.find((x) => x.cod === c)?.nome ?? String(c));
}

export function fonteDe(origem: string, periodo: string, filtrosTxt: string): string {
  return `Fonte: ${origem} • Pedidos de venda (P/F) • ${periodo}${filtrosTxt ? ` • ${filtrosTxt}` : ""}`;
}

/** A regra "cumpre metas" (Hamilton): gráfico de vendedor não mostra promotor/coringa. Vale só quando há vendedor na spec. */
export const aplicaRegraDeMetas = (spec: ChartSpec) =>
  spec.dims.includes("vendedor") || !!spec.filtros.vendedor?.length;
/** `emValor` = false (cartão em peças ou pedidos): a frase não cita R$, que não é a unidade do que está na tela. */
export const avisoDeMetas = (valor: number, emValor = true) =>
  emValor
    ? `Promotores/coringas fora do ranking: ${brl(valor)}.`
    : "Promotores/coringas fora do ranking.";

/** Vendas com data posterior a hoje: contam no mês em que a data cai (regra oficial), mas o usuário é avisado. */
export interface Futuros {
  pedidos: number;
  valor: number;
  /** Primeiro e último dia futuro (dd/mm/aaaa). */
  de: string;
  ate: string;
}
/** Da linha agregada do banco ao `Futuros`; null se não há venda futura no recorte. */
export function lerFuturos(r: Record<string, unknown> | undefined): Futuros | null {
  const n = Number(r?.["n"] ?? 0);
  if (!r || !(n > 0) || r["de"] == null || r["ate"] == null) return null;
  return {
    pedidos: n,
    valor: Number(r["v"] ?? 0),
    de: String(r["de"]),
    ate: String(r["ate"]),
  };
}
/** "Inclui R$ 97.899,76 em 1 pedido com data posterior a hoje (31/10/2026)." */
export const textoDeFuturos = (f: Futuros, emValor = true) =>
  `${emValor ? `${brl(f.valor)} em ` : ""}${f.pedidos === 1 ? "1 pedido" : `${int(f.pedidos)} pedidos`} com data posterior a hoje (${f.de === f.ate ? f.de : `${f.de} a ${f.ate}`})`;
export const avisoDeFuturos = (f: Futuros, emValor = true) =>
  `Inclui ${textoDeFuturos(f, emValor)}.`;

export function periodoDe(spec: ChartSpec, minYm: Ym | null, maxYm: Ym | null): string {
  return spec.filtros.de != null && spec.filtros.ate != null
    ? periodLabel(spec.filtros.de, spec.filtros.ate)
    : minYm != null && maxYm != null
      ? periodLabel(minYm, maxYm)
      : "sem vendas no recorte";
}

export interface Montagem {
  spec: ChartSpec;
  cortes: Corte[];
  /** Grupos já somados e já reduzidos pelos cortes ("Outros" = chave `OUTROS`). */
  grupos: Agregado[];
  total: Record<string, number | null>;
  /** Avisos já acumulados (regra de metas e cortes), na ordem em que aconteceram. */
  avisos: string[];
  periodo: string;
  fonte: string;
  /** Mesmo período do ano anterior: 1ª medida por mês (chave = mês do ANO ANTERIOR) e total. */
  anterior?: { porMes: Map<number, number | null>; total: number | null };
}

export function resultadoVazio(
  m: Pick<Montagem, "spec" | "total" | "avisos" | "periodo" | "fonte">,
) {
  return {
    spec: m.spec,
    colunas: colunasDe(m.spec),
    linhas: [],
    chaves: [],
    total: m.total,
    avisos: [...m.avisos, "Nenhuma venda neste recorte (confira o período e os filtros)."],
    fonte: m.fonte,
    consulta: consultaDe(m.spec),
    periodo: m.periodo,
    vazio: true,
  } satisfies ChartResult;
}

/** O pós-processamento comum às duas fontes: ordena, rotula, compara com o ano anterior e fecha os avisos. */
export function montarResultado(m: Montagem): ChartResult {
  const { spec, cortes, total } = m;
  const { dims, measures } = spec;
  const avisos = [...m.avisos];
  const m0 = measures[0]!;
  const colunas = colunasDe(spec);

  const posicoes = cortes.map((c) => new Map<Chave, number>(c.ordem.map((k, i) => [k, i])));
  const posicao = (i: number, k: Chave) =>
    DIMENSOES[dims[i]!].tempo
      ? Number(k)
      : k === OUTROS
        ? Number.MAX_SAFE_INTEGER
        : (posicoes[i]!.get(k) ?? Number.MAX_SAFE_INTEGER - 1);
  const ordenados = [...m.grupos].sort((a, b) => {
    for (let i = 0; i < dims.length; i++) {
      const diff = posicao(i, a.chaves[i]!) - posicao(i, b.chaves[i]!);
      if (diff) return diff;
    }
    return 0;
  });

  const linhas: Linha[] = [];
  const chaves: Array<Array<string | number>> = [];
  const idsDasLinhas: IdDeFiltro[][] = [];
  for (const g of ordenados) {
    const linha: Linha = {};
    dims.forEach((dm, i) => {
      const k = g.chaves[i]!;
      linha[`d${i}`] =
        k === OUTROS ? OUTROS : DIMENSOES[dm].tempo ? DIMENSOES[dm].rotuloDe(k) : g.rotulos[i]!;
    });
    for (const x of measures) linha[x] = g.v[x] ?? null;
    linhas.push(linha);
    chaves.push(g.chaves);
    idsDasLinhas.push(g.ids ?? dims.map(() => undefined));
  }

  // Comparação com o mesmo período do ano anterior (mês a mês).
  if (spec.comparar === "ano_anterior" && m.anterior) {
    const { de, ate } = spec.filtros as { de: Ym; ate: Ym };
    const { porMes, total: pTotal } = m.anterior;
    const fmt0 = MEDIDAS[m0].fmt;
    colunas.push({
      id: `${m0}__ant`,
      rotulo: `${MEDIDAS[m0].rotulo} · ano anterior`,
      fmt: fmt0,
      papel: "medida",
      medida: m0,
      anterior: true,
    });
    // O DESVIO (queda ou crescimento): em valor e em percentual, linha a linha e no total do período.
    colunas.push({
      id: `${m0}__delta`,
      rotulo: "Variação",
      fmt: fmt0,
      papel: "medida",
      medida: m0,
      anterior: true,
    });
    colunas.push({
      id: `${m0}__dpct`,
      rotulo: "Variação %",
      fmt: "pct",
      papel: "medida",
      medida: m0,
      anterior: true,
    });
    const variacao = (a: number | null, p: number | null) => ({
      delta: a != null && p != null ? Math.round((a - p) * 100) / 100 : null,
      pct: a != null && p != null && p !== 0 ? ((a - p) / p) * 100 : null,
    });
    linhas.forEach((l, i) => {
      const p = porMes.get(Number(chaves[i]![0]) - 12) ?? null;
      const v = variacao(typeof l[m0] === "number" ? (l[m0] as number) : null, p);
      l[`${m0}__ant`] = p;
      l[`${m0}__delta`] = v.delta;
      l[`${m0}__dpct`] = v.pct;
    });
    const vTotal = variacao(total[m0] ?? null, pTotal);
    total[`${m0}__ant`] = pTotal;
    total[`${m0}__delta`] = vTotal.delta;
    total[`${m0}__dpct`] = vTotal.pct;
    avisos.push(
      `Comparado com o mesmo período do ano anterior (${periodLabel(de - 12, ate - 12)}).`,
    );
    if (pTotal == null || pTotal === 0) {
      avisos.push("Não há vendas no mesmo período do ano anterior para comparar.");
    } else if (vTotal.delta != null) {
      const fmtV = (v: number) => (fmt0 === "brl" ? brl(Math.abs(v)) : int(Math.abs(v)));
      const sinal = vTotal.delta > 0 ? "+" : vTotal.delta < 0 ? "−" : "";
      avisos.push(
        `Variação do período: ${sinal}${fmtV(vTotal.delta)}${vTotal.pct != null ? ` (${pct(vTotal.pct)})` : ""} — ${vTotal.delta > 0 ? "crescimento" : vTotal.delta < 0 ? "queda" : "estável"} sobre o ano anterior.`,
      );
    }
  }

  if (measures.some((x) => !MEDIDAS[x].aditiva) && dims.length > 0)
    avisos.push(
      `${measures
        .filter((x) => !MEDIDAS[x].aditiva)
        .map((x) => MEDIDAS[x].rotulo)
        .join(", ")}: valores distintos — o total do recorte não é a soma das linhas.`,
    );
  return {
    spec,
    colunas,
    linhas,
    chaves,
    ...(idsDasLinhas.some((l) => l.some((x) => x !== undefined)) ? { ids: idsDasLinhas } : {}),
    total,
    avisos,
    fonte: m.fonte,
    consulta: consultaDe(spec),
    periodo: m.periodo,
    vazio: false,
  };
}

/* ── Fonte em memória (fatos da planilha) ─────────────────────────────────────────────────────────────────────────── */

/** Com filtro de uma indústria só, o rótulo do produto omite a indústria (já está no contexto). */
export const contextoDeRotulo = (spec: ChartSpec): ContextoDeRotulo => ({
  industriaUnica: spec.filtros.industria?.length === 1 || spec.filtros.industriaId?.length === 1,
});

function rankingEmFatos(
  dm: DimId,
  fatos: Fact[],
  m0: MeasureId,
  n: number,
  ctx: ContextoDeRotulo,
): Ranking {
  const def = DIMENSOES[dm];
  const grupos = new Map<Chave, Fact[]>();
  for (const f of fatos) {
    const k = def.chave(f);
    const g = grupos.get(k);
    if (g) g.push(f);
    else grupos.set(k, [f]);
  }
  const cats: Categoria[] = [...grupos].map(([chave, fs]) => ({
    chave,
    rotulo: def.etiqueta ? def.etiqueta(fs[0]!, ctx) : def.rotuloDe(chave),
    valor: medidaDe(m0, fs),
  }));
  return { cats: ordenarCategorias(cats, n), total: cats.length };
}

function agregarFatos(fatos: Fact[], spec: ChartSpec, cortes: Corte[]): Agregado[] {
  const ctx = contextoDeRotulo(spec);
  const { dims, measures } = spec;
  const grupos = new Map<string, { chaves: Chave[]; fatos: Fact[] }>();
  for (const f of fatos) {
    const ks: Chave[] = [];
    let omitido = false;
    for (let i = 0; i < dims.length; i++) {
      const r = cortes[i]!.mapa(DIMENSOES[dims[i]!].chave(f));
      if (r === null) {
        omitido = true;
        break;
      }
      ks.push(r);
    }
    if (omitido) continue;
    const id = JSON.stringify(ks);
    const g = grupos.get(id);
    if (g) g.fatos.push(f);
    else grupos.set(id, { chaves: ks, fatos: [f] });
  }
  return [...grupos.values()].map((g) => ({
    ids: g.chaves.map((k, i): IdDeFiltro => {
      const dm = dims[i]!;
      if (!filtraPorClique(dm)) return undefined;
      if (k === OUTROS) return null;
      const idDe = DIMENSOES[dm].idDe;
      if (!idDe) return idDaChave(dm, k);
      // A chave é o nome: só filtra se TODOS os fatos do item têm o mesmo ID (senão o filtro por ID perderia linhas).
      const distintosIds = new Set(g.fatos.map(idDe));
      const [unico] = [...distintosIds];
      return distintosIds.size === 1 && unico != null ? unico : null;
    }),
    chaves: g.chaves,
    rotulos: g.chaves.map((k, i) => {
      const def = DIMENSOES[dims[i]!];
      return k === OUTROS
        ? OUTROS
        : def.etiqueta
          ? def.etiqueta(g.fatos[0]!, ctx)
          : def.rotuloDe(k);
    }),
    v: Object.fromEntries(measures.map((m) => [m, medidaDe(m, g.fatos)])),
  }));
}

export interface OpcoesEmFatos {
  /** Nome da origem, para a linha "Fonte: …". */
  origem: string;
  nomeCliente?: (cod: number) => string;
}

/** Executa sobre fatos já montados (a planilha, ou linhas lidas do banco no teste de paridade). */
export function executarEmFatos(
  todos: Fact[],
  entrada: ChartSpec,
  opc: OpcoesEmFatos,
): ChartResult {
  const v = validar(entrada);
  if (!v.ok) throw new Error(v.erros.join(" "));
  const spec: ChartSpec = {
    ...v.spec,
    top: v.spec.top ?? TOP_PADRAO[v.spec.kind],
  };
  const { dims, measures } = spec;
  const m0 = measures[0]!;
  const metas = aplicaRegraDeMetas(spec);
  const semMetas = (fs: Fact[]) => (metas ? fs.filter((f) => f.cumpre !== false) : fs);

  const recorte = filtrar(todos, spec.filtros);
  const fatos = semMetas(recorte);
  const avisos: string[] = [];
  if (metas) {
    const fora = recorte.filter((f) => f.cumpre === false);
    if (fora.length)
      avisos.push(
        avisoDeMetas(medidaDe("faturamento", fora) ?? 0, measures.includes("faturamento")),
      );
  }

  const total: Record<string, number | null> = {};
  for (const m of measures) total[m] = medidaDe(m, fatos);

  let minYm: number | null = null;
  let maxYm: number | null = null;
  for (const f of fatos) {
    if (minYm == null || f.ym < minYm) minYm = f.ym;
    if (maxYm == null || f.ym > maxYm) maxYm = f.ym;
  }
  const periodo = periodoDe(spec, minYm, maxYm);
  const nomeCliente = opc.nomeCliente ?? ((c: number) => String(c));
  const fonte = fonteDe(opc.origem, periodo, textoFiltrosCom(spec.filtros, nomeCliente));

  if (!fatos.length) return resultadoVazio({ spec, total, avisos, periodo, fonte });

  const pol = politicaDeCorte(spec);
  const rankings = dims.map((dm, i) =>
    pol[i]!.tempo ? null : rankingEmFatos(dm, fatos, m0, pol[i]!.n, contextoDeRotulo(spec)),
  );
  const cortes = cortesDe(spec, rankings, avisos);
  const grupos = agregarFatos(fatos, spec, cortes);

  let anterior: Montagem["anterior"];
  if (spec.comparar === "ano_anterior") {
    const { de, ate } = spec.filtros as { de: Ym; ate: Ym };
    const anteriores = semMetas(filtrar(todos, { ...spec.filtros, de: de - 12, ate: ate - 12 }));
    const porMesFatos = new Map<number, Fact[]>();
    for (const f of anteriores) {
      const g = porMesFatos.get(f.ym);
      if (g) g.push(f);
      else porMesFatos.set(f.ym, [f]);
    }
    anterior = {
      porMes: new Map([...porMesFatos].map(([k, fs]) => [k, medidaDe(m0, fs)])),
      total: medidaDe(m0, anteriores),
    };
  }
  return montarResultado({
    spec,
    cortes,
    grupos,
    total,
    avisos,
    periodo,
    fonte,
    ...(anterior ? { anterior } : {}),
  });
}

export function executar(d: Dataset, entrada: ChartSpec): ChartResult {
  return executarEmFatos(buildFacts(d), entrada, {
    origem: d.fileName,
    nomeCliente: (c) => d.clients.find((x) => x.cod === c)?.nome ?? String(c),
  });
}

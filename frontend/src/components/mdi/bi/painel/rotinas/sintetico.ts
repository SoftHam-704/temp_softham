/**
 * Dados sintéticos para os testes das rotinas (nenhum dado de venda real é versionado). Os gráficos passam pelo motor
 * EM MEMÓRIA (`executarEmFatos`) sobre fatos fabricados, então os cartões nascem de widgets de verdade.
 */
import { ym } from "../data/load";
import type { Fact } from "../chart/catalog";
import type { Filtros } from "../chart/spec";
import { executarEmFatos, type Futuros } from "../chart/run";
import type { ChartSpec } from "../chart/spec";
import type { Descoberta } from "../engine/types";
import { DIAS_PARA_INATIVO } from "../descobertas/pisos";
import { diasNoMes, type Dia } from "../descobertas/tempo";
import type { Escopo } from "./escopo";
import { ORIGEM } from "./montar";
import type { LinhaDiaria } from "./projecao.serie";
import { mesesDasFaixas } from "./industrias";
import type {
  ClienteDaCarteira,
  ClientesSemComprar,
  ContextoDasRotinas,
  DadosDeMetas,
  FonteDeRotinas,
  LinhaDeCategoria,
  LeituraDaCarteira,
  LinhaDeConcentracao,
  LinhaDeTabela,
  LinhaDoHeatmap,
  LinhaDoResumo,
  ResumoDoMes,
  Metricas,
  Metrica,
  PontoMensal,
  RankingDeVendedores,
  TabelaComVariacao,
} from "./tipos";

export const UD: Dia = { y: 2026, m: 10, d: 20 };
export const HOJE: Dia = { y: 2026, m: 10, d: 22 };

const CLIENTES = [
  { cli: 1, nome: "ALFA PEÇAS", uf: "SP" },
  { cli: 2, nome: "BETA AUTO", uf: "MG" },
  { cli: 3, nome: "GAMA DIESEL", uf: "SP" },
  { cli: 4, nome: "DELTA MOTORS", uf: "RJ" },
  { cli: 5, nome: "ÔMEGA LTDA", uf: "MG" },
  { cli: 6, nome: "SIGMA", uf: "PR" },
];
const INDUSTRIAS = ["ZETA", "ETA"];

/** Fatos de nov/2024 a out/2026: cada cliente compra um SKU de cada indústria todo mês. */
export function fatosSinteticos(): Fact[] {
  const out: Fact[] = [];
  let ped = 1;
  for (let v = ym(2024, 11); v <= ym(2026, 10); v++)
    for (const c of CLIENTES)
      INDUSTRIAS.forEach((ind, k) => {
        out.push({
          ped: ped++,
          ym: v,
          cli: c.cli,
          cliente: c.nome,
          uf: c.uf,
          cidade: "—",
          vendedor: "V1",
          segmento: "—",
          industria: ind,
          indId: ind === "ZETA" ? 3 : 9,
          produto: `PRODUTO ${c.cli}${k}`,
          grupo: k ? "GRUPO B" : "GRUPO A",
          cod: `C${c.cli}${k}`,
          qtd: 2,
          liq: 1000 * c.cli + 500 * k,
        });
      });
  return out;
}

/**
 * Série diária da projeção: Out/2025 a Out/2026 (até o dia 20). Cada dia vale o seu número (1, 2, 3…), escalado para o mês
 * INTEIRO somar 1.200 (o mesmo realizado mensal da meta sintética): vendas concentradas no fim do mês.
 */
export function serieDiariaSintetica(): LinhaDiaria[] {
  const out: LinhaDiaria[] = [];
  for (let v = ym(2025, 10); v <= ym(2026, 10); v++) {
    const n = diasNoMes(Math.floor(v / 12), (v % 12) + 1);
    const ate = v === ym(2026, 10) ? UD.d : n;
    for (let d = 1; d <= ate; d++)
      out.push({ ym: v, dia: d, valor: (1200 * d) / ((n * (n + 1)) / 2) });
  }
  return out;
}

/**
 * Clientes da carteira (aba Equipe) em 20/10/2026: CAMILA (8) 30 ativos e 10 inativos; RICARDO (4) 10 e 15; R.O CONSULT (6) 4
 * ativos (base pequena); a carteira x99 (21, não cumpre metas) 3 inativos; 2 clientes sem carteira (1 ativo, 1 inativo).
 * Ativo = última compra há 5 dias; inativo = há `DIAS_PARA_INATIVO` + 10 dias (derivado da constante).
 */
export function clientesDaCarteiraSinteticos(): ClienteDaCarteira[] {
  const INATIVO = DIAS_PARA_INATIVO + 10;
  const iso = (diasAtras: number) => {
    const t = new Date(Date.UTC(UD.y, UD.m - 1, UD.d - diasAtras));
    return t.toISOString().slice(0, 10);
  };
  const out: ClienteDaCarteira[] = [];
  let id = 1000;
  const add = (n: number, diasAtras: number, vid: number | null, nome: string, cumpre = true) => {
    for (let i = 0; i < n; i++)
      out.push({ id: id++, carteiraId: vid, carteira: nome, cumpre, ult: iso(diasAtras) });
  };
  add(30, 5, 8, "CAMILA ALMEIDA");
  add(10, INATIVO, 8, "CAMILA ALMEIDA");
  add(10, 5, 4, "RICARDO SCHAFIRSTEIN");
  add(15, INATIVO, 4, "RICARDO SCHAFIRSTEIN");
  add(4, 5, 6, "R.O CONSULT");
  add(3, INATIVO, 21, "x99", false);
  add(1, 5, null, "—");
  add(1, INATIVO, null, "—");
  return out;
}

/** Vendas por vendedor sintéticas (autoria): três vendedores, um deles em queda, e um coringa fora de metas. */
export function rankingDeVendedoresSintetico(): RankingDeVendedores {
  const linhas: LinhaDeTabela[] = [
    { k: "7", l: "CAMILA ALMEIDA", ativa: true, atual: 5000, anterior: 4000 },
    { k: "4", l: "RICARDO SCHAFIRSTEIN", ativa: true, atual: 3000, anterior: 3500 },
    { k: "9", l: "BRUNA TSURU", ativa: true, atual: 2000, anterior: 0 },
  ];
  return {
    linhas,
    totalAtual: 10_000,
    totalAnterior: 7_500,
    n: 3,
    foraDeMetas: { vendedores: 1, valor: 150 },
  };
}

export function descobertaFalsa(lente: Descoberta["lente"], peso: number): Descoberta {
  return {
    id: `${lente}|x|1-2`,
    lente,
    peso,
    tom: "alerta",
    titulo: `Achado de ${lente} com 3 clientes`,
    widgets: [{ kind: "table", title: `Tabela ${lente}`, cols: [{ label: "A" }], rows: [["1"]] }],
    leitura: [`Leitura de ${lente}: 3 clientes.`],
    evidencia: "Fonte: banco do RepOne • sintético",
  };
}

/**
 * A leitura sintética NA métrica: peças = a décima parte do valor, pedidos = a centésima (mínimo 1 quando há valor). Números
 * diferentes por métrica provam, nos testes, que cada cartão lê a coluna certa (e que o formato muda junto).
 */
export function naMetrica(v: number, m: Metrica | undefined): number {
  if (m === "pecas") return Math.round(v / 10);
  if (m === "pedidos") return v === 0 ? 0 : Math.max(1, Math.round(v / 100));
  return v;
}

/** A tabela NA métrica: o total que era a soma das linhas continua sendo (o arredondamento por linha não o descola). */
export function tabelaNaMetrica(t: TabelaComVariacao, m: Metrica): TabelaComVariacao {
  const linhas = t.linhas.map((x) => ({
    ...x,
    atual: naMetrica(x.atual, m),
    anterior: naMetrica(x.anterior, m),
  }));
  const somou = (campo: "atual" | "anterior", total: number) =>
    Math.abs(t.linhas.reduce((s, x) => s + x[campo], 0) - total) < 0.01;
  return {
    ...t,
    linhas,
    totalAtual: somou("atual", t.totalAtual)
      ? linhas.reduce((s, x) => s + x.atual, 0)
      : naMetrica(t.totalAtual, m),
    totalAnterior: somou("anterior", t.totalAnterior)
      ? linhas.reduce((s, x) => s + x.anterior, 0)
      : naMetrica(t.totalAnterior, m),
  };
}

export interface Opcoes {
  ultimoDia?: Dia | null;
  futuros?: Futuros | null;
  temMetas?: boolean;
  /** Spec cuja execução deve falhar (id do primeiro filtro de dimensão). */
  falharDim?: string;
  resumoDoMes?: ResumoDoMes;
  descobertas?: Descoberta[];
  /** Linhas diárias da projeção; ausente = a fonte não tem a série diária (sem perfil do mês). */
  serieDiaria?: LinhaDiaria[];
  /** Linhas do mapa de calor e da concentração; ausente = derivadas dos fatos sintéticos (as duas indústrias, todos os meses). */
  heatmap?: LinhaDoHeatmap[];
  concentracao?: LinhaDeConcentracao[];
  /** A tabela de indústrias (atual × base) que a fonte devolve; ausente = a tabela genérica de sempre. */
  tabelaDeIndustrias?: TabelaComVariacao;
  /** Narrativas (F10): clientes sem comprar há 90+ dias; ausente = a fonte não tem essa leitura (a narrativa 5 não existe). */
  semComprar?: ClientesSemComprar;
  /** Narrativas (F10): o que o resumo devolve quando há UMA indústria no filtro (ticket e participação); ausente = igual ao geral. */
  resumoDaIndustria?: Partial<LinhaDoResumo>;
  /** Narrativas (F10): clientes do recorte (concentração) e série mensal (pico); ausentes = os sintéticos de sempre. */
  clientesDoRecorte?: LinhaDeCategoria[];
  serieMensal?: PontoMensal[];
  /** Narrativas (F10): leituras que devem falhar (nomes: "resumo", "clientes", "serie", "semComprar", "carteira", "ranking"). */
  falharLeituras?: string[];
  /** Equipe: o que a leitura da carteira devolve; ausente = os clientes sintéticos; `null` = a fonte não tem a leitura. */
  carteira?: LeituraDaCarteira | null;
  /** Equipe: o ranking de vendedores; ausente = o sintético; `null` = a fonte não tem a leitura. */
  ranking?: RankingDeVendedores | null;
}

export function fonteFalsa(o: Opcoes = {}): FonteDeRotinas & {
  chamadas: string[];
  specs: ChartSpec[];
  /** O que cada leitura recebeu do escopo (filtro global) e o que `futuros` recebeu. */
  escopos: Array<{ leitura: string; esc: Escopo | undefined }>;
  futurosArgs: Array<{ de: number; ate: number; filtros: Filtros | undefined }>;
  descobertasSpecs: ChartSpec[];
  /** Os ids de indústria com que a série diária da projeção foi pedida. */
  idsDaSerieDiaria: number[][];
} {
  const chamadas: string[] = [];
  const escopos: Array<{ leitura: string; esc: Escopo | undefined }> = [];
  const futurosArgs: Array<{ de: number; ate: number; filtros: Filtros | undefined }> = [];
  const descobertasSpecs: ChartSpec[] = [];
  const idsDaSerieDiaria: number[][] = [];
  const specs: ChartSpec[] = [];
  const fatos = fatosSinteticos();
  const registra = (n: string) => chamadas.push(n);
  const falha = (n: string) => {
    if (o.falharLeituras?.includes(n)) throw new Error("falha sintética");
  };
  const ctx: ContextoDasRotinas = {
    ultimoDia: o.ultimoDia === undefined ? UD : o.ultimoDia,
    hoje: HOJE,
  };
  const resumo: LinhaDoResumo = {
    fatM: 72_291_062.09,
    cliM: 279,
    pedM: 4358,
    skuM: 6606,
    indAtivasM: 11,
    fatA: 72_193_162.33,
    cliA: 279,
    pedA: 4357,
    fatP: 37_423_625.01,
    cliP: 194,
    pedP: 1994,
    fat28: 6_701_817.86,
    fat28P: 4_254_606.24,
  };
  const metricas: Metricas = { fatM: resumo.fatM, cliM: 279, skuM: 6606, indAtivasM: 11 };
  const cats = (n: number): LinhaDeCategoria[] =>
    Array.from({ length: n }, (_, i) => ({ k: `${i}`, l: `ITEM ${i}`, v: 1000 / (i + 1) }));
  const tabela = (n: number): TabelaComVariacao => {
    const linhas = Array.from({ length: n }, (_, i) => ({
      k: `${i}`,
      l: i % 2 ? "ETA" : "ZETA",
      industria: "ZETA",
      codigo: `C${i}`,
      ativa: i !== 3,
      atual: 1000 - i * 10,
      anterior: i === 2 ? 0 : 800,
    }));
    // Totais = soma das linhas (como a consulta devolve quando nada foi cortado): a ponte das indústrias fecha.
    return {
      linhas,
      totalAtual: linhas.reduce((s, x) => s + x.atual, 0),
      totalAnterior: linhas.reduce((s, x) => s + x.anterior, 0),
      n,
    };
  };
  const meta: DadosDeMetas = o.temMetas
    ? {
        temMetas: true,
        metas: Array.from({ length: 12 }, (_, i) => ({
          industriaId: 3,
          industria: "ZETA",
          ativa: true,
          mes: i + 1,
          meta: 1000,
        })),
        realizado: Array.from({ length: 10 }, (_, i) => ({
          industriaId: 3,
          industria: "ZETA",
          ativa: true,
          mes: i + 1,
          valor: 1200,
        })).concat([{ industriaId: 9, industria: "ETA", ativa: true, mes: 1, valor: 50 }]),
      }
    : { temMetas: false, metas: [], realizado: [] };
  return {
    chamadas,
    specs,
    escopos,
    futurosArgs,
    descobertasSpecs,
    idsDaSerieDiaria,
    ...(o.serieDiaria
      ? {
          async serieDiariaDaProjecao(_j: unknown, ids: number[]) {
            registra("serieDiaria");
            idsDaSerieDiaria.push(ids);
            return o.serieDiaria!;
          },
        }
      : {}),
    async contexto() {
      registra("contexto");
      return ctx;
    },
    async futuros(de, ate, filtros) {
      registra("futuros");
      futurosArgs.push({ de, ate, filtros });
      return o.futuros ?? null;
    },
    async grafico(spec) {
      registra("grafico");
      specs.push(spec);
      if (o.falharDim && spec.dims.includes(o.falharDim as ChartSpec["dims"][number]))
        throw new Error("falha sintética");
      return executarEmFatos(fatos, spec, { origem: ORIGEM });
    },
    async resumoDoMes(_j, esc, metrica) {
      registra("resumoDoMes");
      escopos.push({ leitura: "resumoDoMes", esc });
      falha("resumoDoMes");
      const r = o.resumoDoMes ?? {
        fatAtual: 4_850_120.45,
        fatAnterior: 3_920_300.12,
        cliAtual: 182,
        cliAnterior: 165,
        pedAtual: 412,
        pedAnterior: 380,
      };
      return metrica === "pecas"
        ? {
            ...r,
            qtdAtual: naMetrica(r.fatAtual, "pecas"),
            qtdAnterior: naMetrica(r.fatAnterior, "pecas"),
          }
        : r;
    },
    async resumo(_j, esc, metrica) {
      registra("resumo");
      escopos.push({ leitura: "resumo", esc });
      falha("resumo");
      const r =
        o.resumoDaIndustria && esc?.dimensoes.industriaId?.length
          ? { ...resumo, ...o.resumoDaIndustria }
          : resumo;
      return metrica === "pecas"
        ? {
            ...r,
            qtdM: naMetrica(r.fatM, "pecas"),
            qtdA: naMetrica(r.fatA, "pecas"),
            qtdP: naMetrica(r.fatP, "pecas"),
            qtd28: naMetrica(r.fat28, "pecas"),
            qtd28P: naMetrica(r.fat28P, "pecas"),
          }
        : metrica === "pedidos"
          ? { ...r, ped28: naMetrica(r.fat28, "pedidos"), ped28P: naMetrica(r.fat28P, "pedidos") }
          : r;
    },
    async metricas(_j, esc) {
      registra("metricas");
      escopos.push({ leitura: "metricas", esc });
      return metricas;
    },
    async categorias(_j, dim, esc, metrica) {
      registra(`categorias:${dim}`);
      escopos.push({ leitura: `categorias:${dim}`, esc });
      if (dim === "cliente") falha("clientes");
      const ls =
        dim === "cliente" && o.clientesDoRecorte
          ? o.clientesDoRecorte
          : cats(dim === "industria" ? 7 : 40);
      return ls.map((x) => ({ ...x, v: naMetrica(x.v, metrica) }));
    },
    async tabela(_j, dim, limite, esc, metrica) {
      registra(`tabela:${dim}`);
      escopos.push({ leitura: `tabela:${dim}`, esc });
      const t =
        dim === "industria" && o.tabelaDeIndustrias ? o.tabelaDeIndustrias : tabela(limite ?? 6);
      if (!metrica || metrica === "valores") return t;
      return tabelaNaMetrica(t, metrica);
    },
    async serieMensal(_j, esc, metrica): Promise<PontoMensal[]> {
      registra("serie");
      escopos.push({ leitura: "serie", esc });
      falha("serie");
      const ate = ym(2026, 10);
      const serie: PontoMensal[] =
        o.serieMensal ??
        Array.from({ length: 24 }, (_, i) => ate - 23 + i).map((v) => ({
          ym: v,
          inteiro: 1000,
          cortado: v === ate || v === ate - 12 ? 600 : 1000,
        }));
      return serie.map((p) => ({
        ym: p.ym,
        inteiro: naMetrica(p.inteiro, metrica),
        cortado: naMetrica(p.cortado, metrica),
      }));
    },
    ...(o.semComprar
      ? {
          async clientesSemComprar(_j: unknown, esc: Escopo | undefined) {
            registra("semComprar");
            escopos.push({ leitura: "semComprar", esc });
            falha("semComprar");
            return o.semComprar!;
          },
        }
      : {}),
    async listaClientesSemComprar(_j: unknown, _limite?: number, esc?: Escopo) {
      registra("listaSemComprar");
      escopos.push({ leitura: "listaSemComprar", esc });
      falha("listaSemComprar");
      return {
        itens: [
          {
            cliente_id: 1,
            cliente: "ALFA PEÇAS",
            dias_sem_comprar: 112,
            ultima_compra: "2026-06-30",
            valor_12m: 142500.0,
          },
          {
            cliente_id: 2,
            cliente: "BETA AUTO",
            dias_sem_comprar: 98,
            ultima_compra: "2026-07-14",
            valor_12m: 89300.5,
          },
          {
            cliente_id: 4,
            cliente: "DELTA MOTORS",
            dias_sem_comprar: 91,
            ultima_compra: "2026-07-21",
            valor_12m: 54120.0,
          },
        ],
        totalClientes: 3,
        valorTotal12m: 285920.5,
      };
    },
    async metas(_j, esc) {
      registra("metas");
      escopos.push({ leitura: "metas", esc });
      return meta;
    },
    async heatmapDeIndustrias(_j, esc, metrica) {
      registra("heatmap");
      escopos.push({ leitura: "heatmap", esc });
      if (o.heatmap) return o.heatmap.map((l) => ({ ...l, valor: naMetrica(l.valor, metrica) }));
      const meses = new Set(esc ? mesesDasFaixas(esc.M) : []);
      const soma = new Map<string, number>();
      for (const f of fatos) {
        if (esc && !meses.has(f.ym)) continue;
        const k = `${f.indId}|${f.industria}|${f.ym}`;
        soma.set(k, (soma.get(k) ?? 0) + f.liq);
      }
      const total = new Map<number, number>();
      for (const [k, v] of soma)
        total.set(Number(k.split("|")[0]), (total.get(Number(k.split("|")[0])) ?? 0) + v);
      const ordem = [...total.entries()]
        .sort((a, b) => b[1] - a[1] || a[0] - b[0])
        .map(([id]) => id);
      return [...soma].map(([k, valor]): LinhaDoHeatmap => {
        const [id, industria, ym] = k.split("|") as [string, string, string];
        return {
          industriaId: Number(id),
          industria,
          ym: Number(ym),
          valor: naMetrica(valor, metrica),
          pos: ordem.indexOf(Number(id)) + 1,
          n: ordem.length,
        };
      });
    },
    ...(o.carteira === null
      ? {}
      : {
          async carteiraDeClientes(
            _j: unknown,
            esc: Escopo | undefined,
          ): Promise<LeituraDaCarteira> {
            registra("carteira");
            escopos.push({ leitura: "carteira", esc });
            falha("carteira");
            return o.carteira ?? { situacao: "ok", clientes: clientesDaCarteiraSinteticos() };
          },
        }),
    ...(o.ranking === null
      ? {}
      : {
          async rankingDeVendedores(
            _j: unknown,
            _limite: number,
            esc: Escopo | undefined,
            metrica?: Metrica,
          ): Promise<RankingDeVendedores> {
            registra("ranking");
            escopos.push({ leitura: "ranking", esc });
            falha("ranking");
            const r = o.ranking ?? rankingDeVendedoresSintetico();
            if (!metrica || metrica === "valores") return r;
            return {
              ...tabelaNaMetrica(r, metrica),
              foraDeMetas: {
                ...r.foraDeMetas,
                valor: naMetrica(r.foraDeMetas.valor, metrica),
              },
            };
          },
        }),
    async concentracaoPorIndustria(_j, esc, metrica) {
      registra("concentracao");
      escopos.push({ leitura: "concentracao", esc });
      if (o.concentracao)
        return o.concentracao.map((x) => ({
          ...x,
          total: naMetrica(x.total, metrica),
          top1: naMetrica(x.top1, metrica),
          top3: naMetrica(x.top3, metrica),
          top5: naMetrica(x.top5, metrica),
        }));
      const meses = new Set(esc ? mesesDasFaixas(esc.M) : []);
      const porInd = new Map<number, { nome: string; cli: Map<number, number> }>();
      for (const f of fatos) {
        if (esc && !meses.has(f.ym)) continue;
        const id = f.indId ?? 0;
        const x = porInd.get(id) ?? { nome: f.industria, cli: new Map() };
        x.cli.set(f.cli, (x.cli.get(f.cli) ?? 0) + naMetrica(f.liq, metrica));
        porInd.set(id, x);
      }
      return [...porInd.entries()]
        .map(([id, x]): LinhaDeConcentracao => {
          const vs = [...x.cli.values()].sort((a, b) => b - a);
          const topo = (k: number) => vs.slice(0, k).reduce((s2, v) => s2 + v, 0);
          return {
            industriaId: id,
            industria: x.nome,
            total: topo(vs.length),
            clientes: vs.length,
            top1: topo(1),
            top3: topo(3),
            top5: topo(5),
          };
        })
        .sort((a, b) => b.total - a.total || a.industriaId - b.industriaId);
    },
    async descobertas(spec, lentes) {
      registra("descobertas");
      descobertasSpecs.push(spec);
      const todas = o.descobertas ?? [
        descobertaFalsa("relogio_de_recompra", 0.5),
        descobertaFalsa("comparacao_justa", 0.4),
        descobertaFalsa("encolhendo_em_silencio", 0.3),
        descobertaFalsa("quem_explica", 0.2),
      ];
      return lentes ? todas.filter((d) => (lentes as string[]).includes(d.lente)) : todas;
    },
  };
}

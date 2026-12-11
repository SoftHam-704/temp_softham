/**
 * Dados sintéticos para os testes do motor de descobertas (nenhum dado de venda real é versionado).
 */
import { ym, type Ym } from "../data/load";
import type { Futuros } from "../chart/run";
import type { ChartSpec } from "../chart/spec";
import { calendarioDe, type Calendario, type Dia } from "./tempo";
import type {
  ContextoDeLente,
  FonteDeDescobertas,
  Foco,
  LinhaDecomp,
  LinhaEncolhendo,
  LinhaLargou,
  LinhaMes,
  LinhaRelogio,
  TopClientes,
} from "./tipos";
import { focoDe } from "./motor";

export const OUT26: Ym = ym(2026, 10);
export const SET26: Ym = ym(2026, 9);
export const OUT25: Ym = ym(2025, 10);

/** Um mês da série; o que não for dito sai igual ao mês cheio (sem corte). */
export function mes(v: Ym, p: Partial<LinhaMes> = {}): LinhaMes {
  const fat = p.fat ?? 100_000;
  const ped = p.ped ?? 20;
  const cli = p.cli ?? 15;
  return { ym: v, fat, ped, cli, fatC: p.fatC ?? fat, pedC: p.pedC ?? ped, cliC: p.cliC ?? cli };
}

/** Série plana de `n` meses terminando em `ate`, com ajustes por mês. */
export function serieDe(ate: Ym, n: number, ajustes: Record<number, Partial<LinhaMes>> = {}) {
  return Array.from({ length: n }, (_, i) => ate - n + 1 + i).map((v) => mes(v, ajustes[v]));
}

export const specMes = (v: Ym, extra: Partial<ChartSpec["filtros"]> = {}): ChartSpec => ({
  kind: "hbar",
  dims: ["industria"],
  measures: ["faturamento"],
  filtros: { de: v, ate: v, ...extra },
});

export function calDe(spec: ChartSpec, ultimo: Dia | null, hoje?: Dia | null): Calendario {
  return calendarioDe(spec.filtros.de!, spec.filtros.ate!, ultimo, hoje)!;
}

export interface DadosFalsos {
  ultimoDia?: Dia | null;
  serie?: LinhaMes[];
  decomposicao?: LinhaDecomp[];
  top?: TopClientes;
  encolhendo?: LinhaEncolhendo[];
  largou?: LinhaLargou[];
  relogio?: LinhaRelogio[];
  nomes?: Map<number, string>;
  hoje?: Dia | null;
  futuros?: Futuros | null;
  /** Atrasos (ms) por leitura, para testar o orçamento de tempo. */
  atraso?: {
    serie?: number;
    decomposicao?: number;
    top?: number;
    encolhendo?: number;
    largou?: number;
    relogio?: number;
  };
  falhar?: Array<"serie" | "decomposicao" | "top" | "encolhendo" | "largou" | "relogio">;
}

const dormir = (ms = 0) => new Promise<void>((ok) => setTimeout(ok, ms));

export function fonteFalsa(d: DadosFalsos = {}): FonteDeDescobertas & { chamadas: string[] } {
  const chamadas: string[] = [];
  const nova = (nome: NonNullable<DadosFalsos["falhar"]>[number], ms?: number) => async () => {
    chamadas.push(nome);
    await dormir(ms);
    if (d.falhar?.includes(nome)) throw new Error("falha simulada");
  };
  return {
    chamadas,
    ultimoDia: async () => (d.ultimoDia === undefined ? { y: 2026, m: 10, d: 28 } : d.ultimoDia),
    serie: async () => {
      await nova("serie", d.atraso?.serie)();
      return d.serie ?? [];
    },
    decomposicao: async () => {
      await nova("decomposicao", d.atraso?.decomposicao)();
      return d.decomposicao ?? [];
    },
    topClientes: async () => {
      await nova("top", d.atraso?.top)();
      return d.top ?? { linhas: [], n: 0, total: 0 };
    },
    nomesDeClientes: async () => d.nomes ?? new Map(),
    encolhendo: async () => {
      await nova("encolhendo", d.atraso?.encolhendo)();
      return d.encolhendo ?? [];
    },
    largou: async () => {
      await nova("largou", d.atraso?.largou)();
      return d.largou ?? [];
    },
    relogio: async () => {
      await nova("relogio", d.atraso?.relogio)();
      return d.relogio ?? [];
    },
    ...(d.hoje !== undefined ? { hoje: async () => d.hoje ?? null } : {}),
    futuros: async () => d.futuros ?? null,
  };
}

/** Contexto de lente montado à mão (as lentes não conhecem o motor). */
export function ctxDe(spec: ChartSpec, ultimo: Dia | null, d: DadosFalsos = {}): ContextoDeLente {
  const fonte = fonteFalsa({ ...d, ultimoDia: ultimo });
  const foco: Foco = focoDe(spec, d.nomes);
  return {
    spec,
    cal: calDe(spec, ultimo, d.hoje),
    fonte,
    foco,
    serie: async () => fonte.serie(spec, 0, 0, null),
    decomposicao: async () => fonte.decomposicao(spec, undefined as never),
    topClientes: async () => fonte.topClientes(spec, 0, 0),
    futuros: async () => fonte.futuros(spec),
    encolhendo: async () => fonte.encolhendo(spec, undefined as never),
    largou: async () => fonte.largou(spec, undefined as never),
    relogio: async () => fonte.relogio(spec, undefined as never),
  };
}

export const linhaDecomp = (
  dim: LinhaDecomp["dim"],
  nome: string,
  cur: number,
  base: number,
  ncat: number,
): LinhaDecomp => ({ dim, k: nome, l: nome, cur, base, ncat });

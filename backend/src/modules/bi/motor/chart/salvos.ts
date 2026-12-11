/**
 * "Meus gráficos": o que o usuário montou e quer rever. Guarda a ESPECIFICAÇÃO (dado), nunca a imagem nem os números:
 * ao abrir, o gráfico é executado de novo sobre o dado de hoje.
 *
 * Período RELATIVO: se o gráfico terminava no último mês com venda ("os últimos 12 meses"), ele continua terminando no
 * último mês quando o dado avançar — senão o gráfico "salvo em outubro" mostraria outubro para sempre.
 *
 * Por enquanto vive só neste navegador (conveniência pessoal, como as "Minhas perguntas" do Mapa de Vendas). Quando o
 * BI tiver o token do RepOne, o lugar certo é o servidor, por usuário — a forma de guardar abaixo já é a mesma.
 */
import type { Ym } from "../data/load";
import { validar, type ChartSpec } from "./spec";

export const CHAVE_SALVOS = "repone-bi.meus-graficos.v1";
export const MAX_SALVOS = 24;

export type PeriodoSalvo = { tipo: "ultimos"; n: number } | { tipo: "fixo" };

export interface GraficoSalvo {
  id: string;
  nome: string;
  /** Sem `de`/`ate` quando o período é relativo. */
  spec: ChartSpec;
  periodo: PeriodoSalvo;
  fixado: boolean;
  criadoEm: number;
  /** Nota livre do gráfico (ex.: "guardado com os filtros globais …"): só texto, nunca muda a consulta. */
  descricao?: string;
}

type Armazem = Pick<Storage, "getItem" | "setItem">;

/** Monta o registro a partir do que está na tela. `ultimoMes` = último mês com venda no dado. */
export function criarSalvo(
  nome: string,
  spec: ChartSpec,
  ultimoMes: Ym,
  agora = Date.now(),
  id = `g${agora.toString(36)}${Math.random().toString(36).slice(2, 6)}`,
): GraficoSalvo {
  const { de, ate } = spec.filtros;
  const relativo = de != null && ate != null && ate === ultimoMes;
  const filtros = { ...spec.filtros };
  if (relativo) {
    delete filtros.de;
    delete filtros.ate;
  }
  return {
    id,
    nome: nome.trim() || "Sem nome",
    spec: { ...spec, filtros },
    periodo: relativo ? { tipo: "ultimos", n: ate - de + 1 } : { tipo: "fixo" },
    fixado: false,
    criadoEm: agora,
  };
}

/** A especificação pronta para executar HOJE (resolve o período relativo contra o último mês do dado). */
export function resolver(s: GraficoSalvo, ultimoMes: Ym): ChartSpec {
  if (s.periodo.tipo === "fixo") return s.spec;
  return {
    ...s.spec,
    filtros: { ...s.spec.filtros, de: ultimoMes - s.periodo.n + 1, ate: ultimoMes },
  };
}

/** Fixados primeiro; dentro de cada grupo, o mais recente primeiro. */
export const ordenar = (lista: GraficoSalvo[]) =>
  [...lista].sort((a, b) => Number(b.fixado) - Number(a.fixado) || b.criadoEm - a.criadoEm);

export const alternarFixado = (lista: GraficoSalvo[], id: string) =>
  lista.map((g) => (g.id === id ? { ...g, fixado: !g.fixado } : g));
export const renomear = (lista: GraficoSalvo[], id: string, nome: string) =>
  lista.map((g) => (g.id === id ? { ...g, nome: nome.trim() || g.nome } : g));
export const remover = (lista: GraficoSalvo[], id: string) => lista.filter((g) => g.id !== id);

/** Inclui ou substitui (mesmo `id`); respeita o limite, descartando o mais antigo NÃO fixado. */
export function salvar(
  lista: GraficoSalvo[],
  novo: GraficoSalvo,
): { lista: GraficoSalvo[]; descartado?: GraficoSalvo } {
  const sem = lista.filter((g) => g.id !== novo.id);
  const existente = lista.find((g) => g.id === novo.id);
  const proximo = [
    ...sem,
    existente ? { ...novo, fixado: existente.fixado, criadoEm: existente.criadoEm } : novo,
  ];
  if (proximo.length <= MAX_SALVOS) return { lista: proximo };
  const candidato = ordenar(proximo)
    .reverse()
    .find((g) => !g.fixado && g.id !== novo.id);
  if (!candidato) return { lista };
  return { lista: proximo.filter((g) => g.id !== candidato.id), descartado: candidato };
}

const ehObjeto = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;

/** Lê do armazenamento sem confiar nele: JSON quebrado, versão antiga ou especificação que não valida mais são IGNORADOS. */
export function lerSalvos(armazem: Armazem | null | undefined): GraficoSalvo[] {
  try {
    const bruto = armazem?.getItem(CHAVE_SALVOS);
    if (!bruto) return [];
    const dados: unknown = JSON.parse(bruto);
    if (!Array.isArray(dados)) return [];
    const out: GraficoSalvo[] = [];
    const vistos = new Set<string>();
    for (const x of dados) {
      // Um registro estragado (à mão, ou de uma versão que guardava outra forma) é pulado SOZINHO: não leva a lista junto.
      try {
        if (!ehObjeto(x) || typeof x["id"] !== "string" || vistos.has(x["id"])) continue;
        if (typeof x["nome"] !== "string" || !ehObjeto(x["spec"]) || !ehObjeto(x["periodo"]))
          continue;
        const p = x["periodo"];
        const periodo: PeriodoSalvo | null =
          p["tipo"] === "fixo"
            ? { tipo: "fixo" }
            : p["tipo"] === "ultimos" && Number.isInteger(p["n"]) && (p["n"] as number) >= 1
              ? { tipo: "ultimos", n: p["n"] as number }
              : null;
        if (!periodo) continue;
        const spec = x["spec"] as unknown as ChartSpec;
        // Uma especificação só entra se ainda valida contra o catálogo de hoje (com período fictício se for relativo).
        const teste: ChartSpec =
          periodo.tipo === "ultimos"
            ? { ...spec, filtros: { ...spec.filtros, de: 0, ate: periodo.n - 1 } }
            : spec;
        if (!validar(teste).ok) continue;
        vistos.add(x["id"]);
        out.push({
          id: x["id"],
          nome: x["nome"],
          spec,
          periodo,
          fixado: x["fixado"] === true,
          criadoEm: typeof x["criadoEm"] === "number" ? x["criadoEm"] : 0,
          ...(typeof x["descricao"] === "string" && x["descricao"]
            ? { descricao: x["descricao"].slice(0, 400) }
            : {}),
        });
      } catch {
        continue;
      }
    }
    return out.slice(0, MAX_SALVOS);
  } catch {
    return [];
  }
}

export function gravarSalvos(armazem: Armazem | null | undefined, lista: GraficoSalvo[]): boolean {
  try {
    if (!armazem) return false;
    armazem.setItem(CHAVE_SALVOS, JSON.stringify(lista));
    return true;
  } catch {
    return false;
  }
}

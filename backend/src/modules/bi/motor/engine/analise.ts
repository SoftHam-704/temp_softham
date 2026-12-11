/**
 * "Leitura dos números": o texto que acompanha a resposta, feito SÓ de aritmética sobre o que a consulta devolveu.
 * Regra de ouro do projeto (Art. 17): nenhum número, causa ou frase sem origem. Aqui não há causa, adjetivo de
 * interpretação nem previsão — cada frase combina valores que já estão no resultado (total, média, maior e menor
 * ponto, diferença contra a base de comparação, parcela das maiores categorias). Sem base, a frase não existe.
 */
import type { Fmt, Resposta } from "./types";
import { brl, int, pct } from "./format";

type Passo = "mês" | "trimestre" | "ano";
const MEDIA: Record<Passo, string> = { mês: "mensal", trimestre: "trimestral", ano: "anual" };

export interface EntradaAnalise {
  /** Série no tempo de UMA medida. `aditiva`: só então total e média fazem sentido. */
  serie?: {
    medida: string;
    fmt: Fmt;
    aditiva: boolean;
    passo: Passo;
    pontos: { rotulo: string; valor: number }[];
    /** Total do recorte como veio da consulta; sem ele, soma dos pontos. */
    total?: number;
  };
  /** Valor do período contra a base (o período anterior). `rotuloBase`: "6 meses anteriores, Ago/2025 – Jan/2026". */
  comparacao?: { medida: string; fmt: Fmt; valor: number; base: number; rotuloBase: string };
  /** Categorias de uma medida que soma. `total` = total do recorte inteiro (se omitido, a soma das categorias). */
  concentracao?: {
    fmt: Fmt;
    itens: string;
    categorias: { nome: string; valor: number }[];
    total?: number;
    n?: number;
  };
}

const valor = (fmt: Fmt, v: number) => (fmt === "brl" ? brl(v) : int(v));
const comSinal = (fmt: Fmt, v: number) =>
  `${v > 0 ? "+" : v < 0 ? "−" : ""}${valor(fmt, Math.abs(v))}`;
const arred = (v: number) => Math.round(v * 100) / 100;
const finito = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

export function analiseNumerica(e: EntradaAnalise): string[] {
  const frases: string[] = [];

  const s = e.serie;
  if (s && (s.fmt === "brl" || s.fmt === "num")) {
    const pontos = s.pontos.filter((p) => finito(p.valor));
    if (s.aditiva && pontos.length) {
      const total = s.total ?? arred(pontos.reduce((t, p) => t + p.valor, 0));
      frases.push(
        `${s.medida}: ${valor(s.fmt, total)} no período, média ${MEDIA[s.passo]} de ${valor(s.fmt, arred(total / pontos.length))}.`,
      );
    }
    if (pontos.length >= 2) {
      const maior = pontos.reduce((m, p) => (p.valor > m.valor ? p : m), pontos[0]!);
      const menor = pontos.reduce((m, p) => (p.valor < m.valor ? p : m), pontos[0]!);
      if (maior.valor !== menor.valor)
        frases.push(
          `Maior valor em ${maior.rotulo} (${valor(s.fmt, maior.valor)}); menor em ${menor.rotulo} (${valor(s.fmt, menor.valor)}).`,
        );
    }
  }

  const c = e.comparacao;
  if (
    c &&
    (c.fmt === "brl" || c.fmt === "num") &&
    finito(c.valor) &&
    finito(c.base) &&
    c.base !== 0
  ) {
    const dif = arred(c.valor - c.base);
    frases.push(
      `${c.medida} de ${valor(c.fmt, c.valor)} contra ${valor(c.fmt, c.base)} (${c.rotuloBase}): ${comSinal(c.fmt, dif)} (${pct(((c.valor - c.base) / c.base) * 100)}).`,
    );
  }

  const k = e.concentracao;
  if (k && (k.fmt === "brl" || k.fmt === "num")) {
    const n = k.n ?? 3;
    const cats = k.categorias.filter((x) => finito(x.valor));
    const total = k.total ?? cats.reduce((t, x) => t + x.valor, 0);
    if (cats.length > n && total > 0 && cats.every((x) => x.valor >= 0)) {
      const soma = [...cats]
        .sort((a, b) => b.valor - a.valor)
        .slice(0, n)
        .reduce((t, x) => t + x.valor, 0);
      frases.push(
        `As ${n} maiores ${k.itens} somam ${pct((soma / total) * 100, false)} do total (${valor(k.fmt, arred(soma))} de ${valor(k.fmt, arred(total))}).`,
      );
    }
  }
  return frases;
}

/** Monta a entrada a partir dos widgets que a resposta já carrega (o texto cita só o que está desenhado). */
export function entradaDe(r: Resposta): EntradaAnalise {
  const e: EntradaAnalise = {};

  const linha = r.widgets.find((w) => w.kind === "line" && w.passo);
  if (linha && linha.kind === "line" && linha.passo) {
    const s0 = linha.series[0];
    if (s0)
      e.serie = {
        medida: s0.name,
        fmt: linha.fmt,
        aditiva: !!linha.aditiva,
        passo: linha.passo,
        ...(linha.totalRecorte != null ? { total: linha.totalRecorte } : {}),
        pontos: linha.data.flatMap((d) => {
          const v = d[s0.key];
          return finito(v) ? [{ rotulo: String(d["label"]), valor: v }] : [];
        }),
      };
  }

  const kpi = r.widgets.find(
    (w) => w.kind === "kpi" && w.valorNum != null && w.anterior != null && w.fmt && w.refRotulo,
  );
  if (kpi && kpi.kind === "kpi" && kpi.valorNum != null && kpi.anterior != null && kpi.fmt)
    e.comparacao = {
      medida: kpi.medida ?? kpi.title,
      fmt: kpi.fmt,
      valor: kpi.valorNum,
      base: kpi.anterior,
      rotuloBase: kpi.refRotulo ?? "",
    };

  for (const w of r.widgets) {
    if (w.kind === "donut" && w.itens) {
      e.concentracao = {
        fmt: w.fmt ?? "brl",
        itens: w.itens,
        categorias: w.data.map((x) => ({ nome: x.name, valor: x.value })),
      };
      break;
    }
    if (w.kind === "pareto" && w.itens) {
      e.concentracao = {
        fmt: w.fmt ?? "brl",
        itens: w.itens,
        categorias: w.data.map((x) => ({ nome: x.name, valor: x.value })),
        ...(w.total != null ? { total: w.total } : {}),
      };
      break;
    }
    if (w.kind === "bar" && w.horizontal && w.itens && w.total != null && w.series.length === 1) {
      const key = w.series[0]!.key;
      e.concentracao = {
        fmt: w.fmt,
        itens: w.itens,
        categorias: w.data.map((x) => ({ nome: String(x["label"]), valor: Number(x[key]) })),
        total: w.total,
      };
      break;
    }
  }
  return e;
}

export const analiseDe = (r: Resposta): string[] => analiseNumerica(entradaDe(r));

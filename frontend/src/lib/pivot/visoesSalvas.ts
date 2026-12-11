/**
 * Perguntas salvas ("visões") do Mapa de Vendas — o REP guarda uma pergunta com o nome que quiser e volta a ela com
 * um toque. Puro e testável; a janela só liga isto ao `localStorage` de cada usuário.
 *
 * O PERÍODO é guardado do jeito que o REP o escolheu: "Este mês" continua sendo "este mês" na semana que vem (uma
 * visão com datas fixas envelheceria no dia seguinte). Só vira data fixa quando ele digitou as datas à mão.
 *
 * Nada de dado vai para a visão: só a ESPEC da pergunta (campos, medidas, filtros, interruptores). O resultado é sempre
 * recalculado — a pergunta salva nunca mostra número velho.
 */
import { DIM_POR_ID, LIMITES, ORDEM_MEDIDAS } from "./catalogoVendas";
import { PERIODOS_SIMPLES, intervaloDoPeriodo, type IdPeriodoSimples } from "./modoSimples";

export const MAX_VISOES = 30;
export const MAX_NOME = 40;

export interface EstadoVisao {
  linhas: string[];
  colunas: string[];
  medidas: string[];
  ordenar: { medida: string; direcao: "asc" | "desc" } | null;
  dataIni: string;
  dataFim: string;
  situacoes: string[];
  industrias: string[];
  ufs: string[];
  abc: boolean;
  comparar: boolean;
  mesmoPeriodo: boolean;
  calor: boolean;
  destacarVazios: boolean;
}

export type PeriodoVisao =
  | { tipo: "palavra"; id: IdPeriodoSimples }
  | { tipo: "tres-anos" }
  | { tipo: "datas"; ini: string; fim: string };

export interface Visao {
  id: string;
  nome: string;
  criada: string;
  periodo: PeriodoVisao;
  resto: Omit<EstadoVisao, "dataIni" | "dataFim">;
}

const ISO = /^\d{4}-\d{2}-\d{2}$/;

/** Do 1º de janeiro de 2 anos atrás até hoje (o ano corrente PARCIAL, para comparar no mesmo trecho). */
export function intervaloTresAnos(hoje: string): { ini: string; fim: string } {
  return { ini: `${Number(hoje.slice(0, 4)) - 2}-01-01`, fim: hoje };
}

/** Como o período foi escolhido: palavra, "3 anos" (as perguntas que comparam anos) ou datas à mão. */
export function periodoDaVisao(ini: string, fim: string, hoje: string): PeriodoVisao {
  for (const p of PERIODOS_SIMPLES) {
    const r = intervaloDoPeriodo(p.id, hoje);
    if (r.ini === ini && r.fim === fim) return { tipo: "palavra", id: p.id };
  }
  const t = intervaloTresAnos(hoje);
  if (t.ini === ini && t.fim === fim) return { tipo: "tres-anos" };
  return { tipo: "datas", ini, fim };
}

export function intervaloDoPeriodoVisao(
  p: PeriodoVisao,
  hoje: string,
): { ini: string; fim: string } {
  if (p.tipo === "palavra") return intervaloDoPeriodo(p.id, hoje);
  if (p.tipo === "tres-anos") return intervaloTresAnos(hoje);
  return { ini: p.ini, fim: p.fim };
}

export function estadoDaVisao(v: Visao, hoje: string): EstadoVisao {
  const { ini, fim } = intervaloDoPeriodoVisao(v.periodo, hoje);
  // visões salvas antigas podem trazer `cargas` (obsoleto desde 22/10/2026): descartado aqui
  const { cargas: _obsoleto, ...resto } = v.resto as Visao["resto"] & { cargas?: unknown };
  void _obsoleto;
  return { ...resto, dataIni: ini, dataFim: fim };
}

export type ResultadoCriar =
  { ok: true; visoes: Visao[]; visao: Visao; substituiu: boolean } | { ok: false; motivo: string };

const normaliza = (s: string) => s.trim().replace(/\s+/g, " ");
const chaveNome = (s: string) =>
  normaliza(s).normalize("NFD").replace(/[̀-ͯ]/g, "").toLocaleLowerCase("pt-BR");

/**
 * Salva uma pergunta. Mesmo nome (sem ligar para maiúscula/acento) SUBSTITUI a anterior — é o que se espera ao
 * "atualizar" uma pergunta — e a tela avisa que substituiu. Nome vazio ou comprido demais é recusado com motivo.
 */
export function criarVisao(
  nome: string,
  estado: EstadoVisao,
  hoje: string,
  existentes: Visao[],
  novoId: () => string,
): ResultadoCriar {
  const n = normaliza(nome);
  if (n.length === 0) return { ok: false, motivo: "Dê um nome para a pergunta." };
  if (n.length > MAX_NOME) return { ok: false, motivo: `Use até ${MAX_NOME} letras no nome.` };
  const { dataIni, dataFim, ...resto } = estado;
  const visao: Visao = {
    id: novoId(),
    nome: n,
    criada: hoje,
    periodo: periodoDaVisao(dataIni, dataFim, hoje),
    resto: { ...resto },
  };
  const igual = existentes.find((v) => chaveNome(v.nome) === chaveNome(n));
  if (!igual && existentes.length >= MAX_VISOES)
    return {
      ok: false,
      motivo: `Você já tem ${MAX_VISOES} perguntas salvas. Exclua alguma para salvar outra.`,
    };
  const visoes = igual
    ? existentes.map((v) => (v.id === igual.id ? { ...visao, id: igual.id } : v))
    : [...existentes, visao];
  return {
    ok: true,
    visoes,
    visao: igual ? { ...visao, id: igual.id } : visao,
    substituiu: !!igual,
  };
}

export const excluirVisao = (visoes: Visao[], id: string): Visao[] =>
  visoes.filter((v) => v.id !== id);

/* ── leitura do que veio do navegador: pode estar velho, corrompido ou editado à mão ──────────────────────── */

const todasStr = (x: unknown): x is string[] =>
  Array.isArray(x) && x.every((s) => typeof s === "string");

function restoValido(r: unknown): r is Visao["resto"] {
  if (!r || typeof r !== "object") return false;
  const o = r as Record<string, unknown>;
  if (!todasStr(o.linhas) || !todasStr(o.colunas) || !todasStr(o.medidas)) return false;
  if (!todasStr(o.situacoes) || !todasStr(o.industrias) || !todasStr(o.ufs)) return false;
  // `cargas` (visões salvas antes de 22/10/2026) é campo obsoleto: aceito e ignorado.
  for (const k of ["abc", "comparar", "mesmoPeriodo", "calor", "destacarVazios"])
    if (typeof o[k] !== "boolean") return false;
  const dims = [...o.linhas, ...o.colunas];
  if (
    o.linhas.length > LIMITES.linhas ||
    o.colunas.length > LIMITES.colunas ||
    dims.length > LIMITES.total
  )
    return false;
  if (new Set(dims).size !== dims.length) return false;
  // dimensões e medidas que o catálogo de hoje não conhece (renomeadas/removidas) invalidam a visão inteira
  if (!dims.every((d) => d in DIM_POR_ID)) return false;
  if (o.medidas.length === 0 || !o.medidas.every((m) => ORDEM_MEDIDAS.includes(m))) return false;
  if (o.situacoes.length === 0 || !o.situacoes.every((s) => s === "P" || s === "F")) return false;
  const ord = o.ordenar;
  if (ord !== null) {
    if (!ord || typeof ord !== "object") return false;
    const x = ord as { medida?: unknown; direcao?: unknown };
    if (typeof x.medida !== "string" || (x.direcao !== "asc" && x.direcao !== "desc")) return false;
  }
  return true;
}

function periodoValido(p: unknown): p is PeriodoVisao {
  if (!p || typeof p !== "object") return false;
  const o = p as Record<string, unknown>;
  if (o.tipo === "tres-anos") return true;
  if (o.tipo === "palavra") return PERIODOS_SIMPLES.some((x) => x.id === o.id);
  if (o.tipo === "datas")
    return (
      typeof o.ini === "string" &&
      typeof o.fim === "string" &&
      ISO.test(o.ini) &&
      ISO.test(o.fim) &&
      o.ini <= o.fim
    );
  return false;
}

/** Lê o JSON guardado. Visão inválida é DESCARTADA (as outras ficam); JSON inválido vira lista vazia. */
export function lerVisoes(bruto: string | null): Visao[] {
  if (!bruto) return [];
  try {
    const o = JSON.parse(bruto) as { v?: unknown; visoes?: unknown };
    if (o.v !== 1 || !Array.isArray(o.visoes)) return [];
    const vistos = new Set<string>();
    const out: Visao[] = [];
    for (const x of o.visoes) {
      const v = x as Partial<Visao>;
      if (
        typeof v?.id !== "string" ||
        typeof v.nome !== "string" ||
        normaliza(v.nome).length === 0 ||
        v.nome.length > MAX_NOME ||
        typeof v.criada !== "string" ||
        !ISO.test(v.criada) ||
        !periodoValido(v.periodo) ||
        !restoValido(v.resto) ||
        vistos.has(v.id)
      )
        continue;
      vistos.add(v.id);
      out.push(v as Visao);
      if (out.length >= MAX_VISOES) break;
    }
    return out;
  } catch {
    return [];
  }
}

export const guardarVisoes = (visoes: Visao[]): string => JSON.stringify({ v: 1, visoes });

/** Nome sugerido ao salvar: o da pergunta pronta em uso, ou um genérico. */
export const nomeSugerido = (rotuloDaPergunta: string | null, existentes: Visao[]): string => {
  const base = (rotuloDaPergunta ?? "Minha pergunta").slice(0, MAX_NOME);
  if (!existentes.some((v) => chaveNome(v.nome) === chaveNome(base))) return base;
  for (let i = 2; i < 100; i++) {
    const c = `${base.slice(0, MAX_NOME - 4)} (${i})`;
    if (!existentes.some((v) => chaveNome(v.nome) === chaveNome(c))) return c;
  }
  return base;
};

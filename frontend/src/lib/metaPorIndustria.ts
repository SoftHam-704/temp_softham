/**
 * Metas por Indústria (E4 dos Mapas, 21/11/2026) — o CONTRATO da resposta de `POST /estatisticas/vendas/meta-por-industria`.
 * Tudo vem pronto do servidor (meta, vendido nas 3 métricas, % atingido, falta, por dia útil, projeção, sinal e frase,
 * em `backend/.../metaPorIndustria.derivados.ts`, que reaproveita as contas da aba Metas do BI). A tela só exibe: aqui
 * moram só os TIPOS e os textos de rótulo (sem número).
 */

export type SinalDaMeta =
  "bateu" | "no-ritmo" | "pode-bater" | "abaixo" | "nao-bateu" | "cedo" | "sem-meta";

export interface VendidoPorMetrica {
  valores: number;
  pecas: number;
  pedidos: number;
}

export interface ProjecaoDaLinha {
  tipo: "mes" | "ano";
  central: number;
  min: number | null;
  max: number | null;
  pctDaMeta: number | null;
}

export type LinhaMeta = {
  id: number | null;
  nome: string;
  meta: number | null;
  vendido: VendidoPorMetrica;
  pct: number | null;
  falta: number | null;
  porDiaUtil: number | null;
  diasUteis: number | null;
  projecao: ProjecaoDaLinha | null;
  metaAno: number | null;
  sinal: SinalDaMeta;
  leitura: string;
  /** Chave única da linha na grade (indústria sem id não existe, mas a grade pede string). */
  chave: string;
};

export type TotalMeta = Omit<LinhaMeta, "id" | "nome" | "chave"> & { industrias: number };

export interface MetaPorIndustria {
  ano: number;
  modo: "mes" | "ano";
  mes: number | null;
  rotuloDoPeriodo: string;
  dadosAte: string | null;
  mesAberto: number | null;
  mesesFechados: number;
  parcial: boolean;
  frase: string;
  comoLerProjecao: string;
  total: TotalMeta | null;
  linhas: Omit<LinhaMeta, "chave">[];
  semMeta: Omit<LinhaMeta, "chave">[];
  inativasComMeta: { industrias: number; valor: number };
  notas: string[];
}

/** O nome do sinal e a explicação que aparece na dica (texto fixo, sem número). */
export const SINAL: Record<SinalDaMeta, { nome: string; dica: string }> = {
  bateu: { nome: "Bateu", dica: "O vendido já alcançou a meta do período." },
  "no-ritmo": {
    nome: "No ritmo",
    dica: "No ritmo já medido, o mês fecha na meta ou acima dela.",
  },
  "pode-bater": {
    nome: "Pode bater",
    dica: "No ritmo central fica abaixo da meta, mas o melhor dos 12 meses anteriores chegaria nela.",
  },
  abaixo: {
    nome: "Abaixo do ritmo",
    dica: "Mesmo no melhor dos 12 meses anteriores, o mês não chegaria na meta.",
  },
  "nao-bateu": { nome: "Não bateu", dica: "O período terminou abaixo da meta." },
  cedo: {
    nome: "Cedo para projetar",
    dica: "Antes do dia 15 as vendas ainda não mostram o ritmo do mês: só se vê quanto falta.",
  },
  "sem-meta": {
    nome: "Sem meta",
    dica: "Esta indústria não tem meta cadastrada neste ano: o vendido aparece, mas não há contra o que medir.",
  },
};

export const MESES = [
  "Janeiro",
  "Fevereiro",
  "Março",
  "Abril",
  "Maio",
  "Junho",
  "Julho",
  "Agosto",
  "Setembro",
  "Outubro",
  "Novembro",
  "Dezembro",
];

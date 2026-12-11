import { api } from "@/lib/api";
import type { Option } from "@/lib/forms/BaseForm";

/* ============================================================
   Campanhas — o que a ficha (CampanhaForm) e o painel de meta (CampanhaMetaPainel) compartilham: tipos, rótulos e o
   corpo da requisição. NENHUMA conta de dinheiro: a base, a meta e o realizado vêm do servidor (`/campanhas/simular`,
   `/campanhas/:id/progresso`); aqui só se formata o que chegou.
   ============================================================ */

export type CampanhaRow = {
  id: string;
  descricao: string;
  tipo: string;
  status: string;
  tipoPeriodo: string;
  clienteId: string;
  clienteNome: string;
  industriaId: string;
  industriaNome: string;
  escopo: string;
  rede: string;
  baseApuracao: string;
  promotorId: string;
  baseIni: string;
  baseFim: string;
  campIni: string;
  campFim: string;
  crescimento: string;
  metaQtd: string;
  /** só exibição (o servidor calcula) */
  metaValor: string;
  verba: string;
  tema: string;
  setor: string;
  regiao: string;
  equipe: string;
  observacao: string;
  justificativa: string;
  premiacoes: string;
};

/** Os 4 tipos do V1, com o que a meta mede. */
export const TIPOS_CAMPANHA: (Option & { unidade: string; desc: string })[] = [
  {
    value: "CRESCIMENTO",
    label: "Crescimento",
    unidade: "R$",
    desc: "Meta em reais: quanto o cliente deve comprar da indústria no período (calculada do histórico).",
  },
  {
    value: "MIX",
    label: "Mix de produtos",
    unidade: "famílias",
    desc: "Quantas famílias (grupos de produto) diferentes o cliente deve comprar.",
  },
  {
    value: "POSITIVACAO",
    label: "Positivação",
    unidade: "meses",
    desc: "Em quantos meses distintos o cliente deve comprar dentro do período.",
  },
  {
    value: "VOLUME",
    label: "Volume",
    unidade: "unidades",
    desc: "Quantidade física comprada no período, independente do valor.",
  },
];

export const STATUS_CAMPANHA: Option[] = [
  { value: "SIMULACAO", label: "Simulação" },
  { value: "ATIVA", label: "Ativa" },
  { value: "CONCLUIDA", label: "Concluída" },
  { value: "CANCELADA", label: "Cancelada" },
];

export const JANELAS_HISTORICO: Option[] = [
  { value: "BIMESTRAL", label: "Bimestral (60 dias)" },
  { value: "TRIMESTRAL", label: "Trimestral (90 dias)" },
  { value: "SEMESTRAL", label: "Semestral (180 dias)" },
  { value: "ANUAL", label: "Anual (365 dias)" },
];

export const ESCOPOS: Option[] = [
  { value: "FILIAL", label: "Só esta loja" },
  { value: "GRUPO", label: "A rede inteira (todas as filiais)" },
];

export const BASES_APURACAO: Option[] = [
  { value: "SELL_IN", label: "O que ele comprou (sell-in)" },
  { value: "SELL_OUT", label: "O que ele vendeu na ponta (sell-out)" },
];

export const rotuloDe = (lista: Option[], v: string): string =>
  lista.find((o) => o.value === v)?.label ?? v;

export const ehDeQuantidade = (tipo: string): boolean => tipo !== "" && tipo !== "CRESCIMENTO";

/** O corpo que o servidor entende (cmp_*). Dinheiro e % vão como o REP digitou: o servidor lê e valida. */
export function corpoDaCampanha(d: CampanhaRow): Record<string, unknown> {
  return {
    cmp_descricao: d.descricao,
    cmp_tipo: d.tipo,
    cmp_status: d.status,
    cmp_tipo_periodo: d.tipoPeriodo,
    cmp_cliente_id: d.clienteId,
    cmp_industria_id: d.industriaId,
    cmp_escopo: d.escopo,
    cmp_base_apuracao: d.baseApuracao,
    cmp_promotor_id: d.promotorId,
    cmp_periodo_base_ini: d.baseIni,
    cmp_periodo_base_fim: d.baseFim,
    cmp_campanha_ini: d.campIni,
    cmp_campanha_fim: d.campFim,
    cmp_perc_crescimento: d.crescimento,
    cmp_meta_qtd_total: ehDeQuantidade(d.tipo) ? d.metaQtd : "",
    cmp_verba_solicitada: d.verba,
    cmp_tema: d.tema,
    cmp_setor: d.setor,
    cmp_regiao: d.regiao,
    cmp_equipe_vendas: d.equipe,
    cmp_observacao: d.observacao,
    cmp_justificativa: d.justificativa,
    cmp_premiacoes: d.premiacoes,
  };
}

export type Simulacao = {
  base: { dias: number; valor: number; qtd: number; mediaDiariaValor: number };
  campanha: {
    dias: number;
    crescimentoPct: number;
    metaValor: number;
    metaQtd: number;
    metaDiariaValor: number;
    verbaSugerida: number;
  };
  alertas: string[];
  periodoBase: { ini: string; fim: string };
  escopo: string;
  rede: string | null;
};

export type Progresso = {
  tipo: string;
  baseApuracao: string;
  rotulo: string;
  realizado: number;
  meta: number;
  progressoPct: number;
  prazoPct: number;
  atrasada: boolean;
  semReporte: boolean;
  sellIn: number;
  sellOut: number;
  giroPct: number | null;
  filiais: number;
};

export async function simularCampanha(d: CampanhaRow): Promise<Simulacao> {
  const { data } = await api.post("/campanhas/simular", corpoDaCampanha(d));
  return data.data as Simulacao;
}

export async function progressoDaCampanha(id: string): Promise<Progresso> {
  const { data } = await api.get(`/campanhas/${id}/progresso`);
  return data.data as Progresso;
}

/** Valor que o SERVIDOR calculou → "R$ 1.234,56" (formatação, não conta). */
export const brl = (v: number): string =>
  v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
export const inteiroBR = (v: number): string =>
  v.toLocaleString("pt-BR", { maximumFractionDigits: 0 });
/** número que o servidor devolveu → texto da máscara de dinheiro ("1822.72" → "1.822,72") */
export const paraMascaraBR = (v: number): string =>
  v.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Mensagem do servidor (400/409/403) ou a genérica. */
export function mensagemDoServidor(e: unknown): string {
  const r = (e as { response?: { data?: { message?: string } } })?.response;
  return r?.data?.message ?? "Não foi possível falar com o servidor agora.";
}

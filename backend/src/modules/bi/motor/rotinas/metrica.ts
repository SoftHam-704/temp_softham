/**
 * A MÉTRICA DO REP aplicada a um gráfico (função PURA): troca a medida `faturamento` da spec pela da métrica pedida e,
 * quando o TIPO de gráfico recusa a medida (regras de `chart/spec.ts`, não reescritas aqui), cai para o tipo que a aceita.
 *  - rosca com pedidos (não forma um todo) → ranking;
 *  - empilhado com pedidos (não se soma entre camadas) → barras agrupadas;
 *  - pareto com pedidos (não se acumula) → NÃO há tipo que sirva: o cartão fica em Valores e declara o motivo.
 */
import type { ChartKind } from "../chart/catalog";
import { validar, type ChartSpec } from "../chart/spec";
import { brl, brlShort, int } from "../engine/format";
import type { Fmt } from "../engine/types";
import { MEDIDA_DA_METRICA, type Metrica } from "./tipos";

export interface SpecDaMetrica {
  spec: ChartSpec;
  /** A métrica que o número do cartão É (pode diferir da pedida quando o tipo não aceita a medida). */
  metrica: Metrica;
  /** Só quando `metrica` difere da pedida. */
  motivo?: string;
}

/** Para onde cada tipo cai quando recusa a medida (na ordem de tentativa). */
const ALTERNATIVAS: Partial<Record<ChartKind, ChartKind[]>> = {
  donut: ["hbar"],
  stacked: ["bar"],
};

const MOTIVO_DO_TIPO: Partial<Record<ChartKind, string>> = {
  pareto: "a curva ABC não existe em pedidos: pedido não se soma entre os itens",
};
const MOTIVO_GERAL = "este tipo de gráfico não existe nesta métrica";

export function specDaMetrica(base: ChartSpec, pedida: Metrica): SpecDaMetrica {
  if (pedida === "valores") return { spec: base, metrica: "valores" };
  const medida = MEDIDA_DA_METRICA[pedida];
  const troca = (s: ChartSpec): ChartSpec => ({
    ...s,
    measures: s.measures.map((m) => (m === "faturamento" ? medida : m)),
  });
  for (const kind of [base.kind, ...(ALTERNATIVAS[base.kind] ?? [])]) {
    const cand = troca({ ...base, kind });
    if (validar(cand).ok) return { spec: cand, metrica: pedida };
  }
  return {
    spec: base,
    metrica: "valores",
    motivo: MOTIVO_DO_TIPO[base.kind] ?? MOTIVO_GERAL,
  };
}

/* ── As palavras e o formato do número em cada métrica (a tela nunca escreve; o servidor diz) ───────────────────────────── */

/** O formato do número do motor: R$ em valores; peças e pedidos são inteiros, sem moeda. */
export const FMT_DA_METRICA: Record<Metrica, Fmt> = {
  valores: "brl",
  pecas: "num",
  pedidos: "num",
};
/** O nome da métrica no início de frase e de coluna ("Faturamento", "Peças", "Pedidos"). */
export const NOME_DA_METRICA: Record<Metrica, string> = {
  valores: "Faturamento",
  pecas: "Peças",
  pedidos: "Pedidos",
};
/** "do faturamento", "das peças", "dos pedidos" (a participação, a base, a classe). */
export const DO_DA_METRICA: Record<Metrica, string> = {
  valores: "do faturamento",
  pecas: "das peças",
  pedidos: "dos pedidos",
};
/** O número inteiro da métrica: R$ completo em valores; inteiro em peças e pedidos. */
export const numeroNaMetrica = (m: Metrica, v: number): string =>
  m === "valores" ? brl(v) : int(v);
/** O número curto (KPI, ponte): "R$ 75,2 mi" em valores; inteiro agrupado em peças e pedidos. */
export const curtoNaMetrica = (m: Metrica, v: number): string =>
  m === "valores" ? brlShort(v) : int(v);
/** O número curto com sinal ("+R$ 12,1 mi", "−1.200"): U+2212 como no resto do BI. */
export const curtoComSinalNaMetrica = (m: Metrica, v: number): string =>
  `${v > 0 ? "+" : v < 0 ? "−" : ""}${curtoNaMetrica(m, Math.abs(v))}`;

/** Motivos dos cartões de consulta própria que ainda não seguem a métrica. */
export const MOTIVO_SO_EM_VALOR = "este cartão ainda é só em valor";
export const MOTIVO_META_SO_EM_VALOR = "a meta existe só em valor";
export const MOTIVO_TICKET_SO_EM_VALOR = "ticket médio é sempre em R$";
export const MOTIVO_CONTA_CLIENTES = "este cartão conta clientes: não muda com a chave";
export const MOTIVO_CONTA_SKUS = "este cartão conta SKUs distintos: não muda com a chave";
export const MOTIVO_CURVA_SO_EM_VALOR = "as classes A/B/C da curva ainda são só em valor";
export const MOTIVO_CONCLUSAO_SO_EM_VALOR = "conclusão só existe em valores por enquanto";
export const MOTIVO_NARRATIVA_EM_VALOR =
  "as frases do que você talvez não esteja vendo são sempre em valores";
export const MOTIVO_MANCHETE_EM_VALOR =
  "a síntese do dia mistura vendas e meta do mês, e a meta existe só em valor";
export const MOTIVO_QUEM_PAROU_EM_VALOR = "a lista mostra o histórico de cada cliente em R$";

/**
 * O texto do selo: diz o que o número DO CARTÃO é. Decidido aqui, no servidor, a partir do motivo (a tela não adivinha):
 * "Conta clientes" / "Conta SKUs" para contagens; "Em valores" quando o cartão é R$ e não segue a chave.
 */
export function seloDoMotivo(motivo: string): string {
  if (motivo === MOTIVO_CONTA_CLIENTES) return "Conta clientes";
  if (motivo === MOTIVO_CONTA_SKUS) return "Conta SKUs";
  return "Em valores";
}

/** O motivo do cartão de consulta própria (por id) quando a métrica pedida não é valores. */
export function motivoDoCartaoFixo(id: string): string {
  // contagens: o número do cartão é de CLIENTES ou de SKUs, não de dinheiro (ids dos cartões de consulta própria)
  if (
    /(kpi_cobertura|clientes_12m|positivacao|por_uf|pct_inativos|equipe\.carteira)$/.test(id) &&
    id !== "visao_geral.uf"
  )
    return MOTIVO_CONTA_CLIENTES;
  if (id.endsWith("skus_por_mes")) return MOTIVO_CONTA_SKUS;
  if (id.startsWith("metas") || id.includes("meta_do_ano") || id.includes("corrida_meta"))
    return MOTIVO_META_SO_EM_VALOR;
  if (id.includes("ticket")) return MOTIVO_TICKET_SO_EM_VALOR;
  if (id === "hoje.manchete") return MOTIVO_MANCHETE_EM_VALOR;
  if (id === "hoje.quem_parou_de_comprar") return MOTIVO_QUEM_PAROU_EM_VALOR;
  return MOTIVO_SO_EM_VALOR;
}

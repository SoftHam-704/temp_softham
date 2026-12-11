import { num, money } from "../CrmWindow";
import { moneyCompact } from "./radarVendasShared";
import type { Metrica } from "./painel/rotinas/tipos";
import type { DesempenhoHome, EvolucaoVendasHome } from "./homeVitaisShared";

/**
 * AS MÉTRICAS NAS JANELAS (J2, 19/11/2026; D-BI-11/13): o seletor Métricas (Valores · Peças · Pedidos) é o MESMO do painel
 * (`painel/canvas/metrica.ts`). Aqui só se ESCOLHE a coluna que o servidor já mandou e se dá o formato do número; nenhuma
 * conta nova (D-BI-13). Funções puras: a Evolução e os testes leem as mesmas regras.
 */

/** Inteiro pt-BR, sem moeda: "1.397.227". */
export const fmtContagem = (v: unknown): string =>
  Math.round(num(v)).toLocaleString("pt-BR", { maximumFractionDigits: 0 });

/** Contagem humanizada para eixos e dicas: "119 mil" / "1,4 Mi" (mesma família do `moneyCompact`, sem R$). */
export function contagemCompacta(v: number): string {
  const n = num(v);
  const abs = Math.abs(n);
  if (abs >= 1_000_000)
    return `${(n / 1_000_000).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} Mi`;
  if (abs >= 1_000) return `${Math.floor(n / 1_000).toLocaleString("pt-BR")} mil`;
  return fmtContagem(n);
}

/** Como cada métrica se escreve: R$ só em Valores; peças e pedidos são inteiros com a unidade onde ela cabe. */
export interface FormatoDaMetrica {
  /** Eixo e dica: curto ("R$ 820 mil", "119 mil"). */
  compacto: (v: number) => string;
  /** Compacto com a unidade, para frases e dicas ("R$ 820 mil", "119 mil peças", "417 pedidos"). */
  comUnidade: (v: number) => string;
  /** O número inteiro, como se lê no cartão. */
  completo: (v: number) => string;
  /** O rótulo do zero no eixo. */
  zero: string;
  /** A unidade do selo do gráfico ("R$", "peças", "pedidos"). */
  unidade: string;
}

export const FORMATO_DA_METRICA: Record<Metrica, FormatoDaMetrica> = {
  valores: {
    compacto: moneyCompact,
    comUnidade: moneyCompact,
    completo: (v) => money(v),
    zero: "R$ 0",
    unidade: "R$",
  },
  pecas: {
    compacto: contagemCompacta,
    comUnidade: (v) => `${contagemCompacta(v)} peças`,
    completo: fmtContagem,
    zero: "0",
    unidade: "peças",
  },
  pedidos: {
    compacto: contagemCompacta,
    comUnidade: (v) => `${contagemCompacta(v)} ${Math.round(num(v)) === 1 ? "pedido" : "pedidos"}`,
    completo: fmtContagem,
    zero: "0",
    unidade: "pedidos",
  },
};

/* ── escolher a coluna ─────────────────────────────────────────────────────────────────────────────────────── */

/** Um mês do `evolucao-vendas`: o ano atual e o anterior, na coluna da métrica. */
export function colunasDoMes(
  m: EvolucaoVendasHome["meses"][number],
  metrica: Metrica,
): { atual: number; anterior: number } {
  if (metrica === "pecas") return { atual: num(m.pecas), anterior: num(m.pecas_ano_anterior) };
  if (metrica === "pedidos")
    return { atual: num(m.pedidos), anterior: num(m.pedidos_ano_anterior) };
  return { atual: num(m.valor), anterior: num(m.valor_ano_anterior) };
}

/** O KPI "Vendas" do período na métrica escolhida; o delta é o do servidor (`delta_pct` da mesma coluna). */
export function vendasDoPeriodo(
  d: DesempenhoHome,
  metrica: Metrica,
): { valor: number; delta: number } {
  if (metrica === "pecas")
    return { valor: num(d.pecas_mes?.qtd), delta: num(d.pecas_mes?.delta_pct) };
  if (metrica === "pedidos")
    return { valor: num(d.pedidos_mes.qtd), delta: num(d.pedidos_mes.delta_pct) };
  return { valor: num(d.vendas_mes.valor), delta: num(d.vendas_mes.delta_pct) };
}

/**
 * O 2º cartão fixo mostra sempre a métrica que COMPLEMENTA a escolhida (Hamilton, 20/11): Valores e Peças → Pedidos;
 * Pedidos → Vendas em R$ (com selo "Em valores"). Nunca dois cartões da mesma métrica. Só escolhe a coluna do servidor.
 */
export function segundoCartao(
  d: DesempenhoHome,
  metrica: Metrica,
): { metrica: Metrica; valor: number; delta: number } {
  const m: Metrica = metrica === "pedidos" ? "valores" : "pedidos";
  return { metrica: m, ...vendasDoPeriodo(d, m) };
}

/* ── os selos ──────────────────────────────────────────────────────────────────────────────────────────────── */

/**
 * O que o selo diz de um cartão que NÃO segue o seletor Métricas (mesmo desenho do selo do painel: `MotivoDaMetrica`).
 * `metrica` = o que o NÚMERO do cartão é. Em Valores nenhum cartão tem selo.
 */
export interface SeloDaJanela {
  metrica: Metrica;
  texto: string;
  motivo: string;
}

export const SELO_EM_VALORES = (motivo: string): SeloDaJanela => ({
  metrica: "valores",
  texto: "Em valores",
  motivo,
});
const MOTIVO_COMPLEMENTO =
  "o cartão complementa a métrica escolhida: com Pedidos em primeiro, mostra as vendas em R$";
export const SELO_CONTA_CLIENTES: SeloDaJanela = {
  metrica: "valores",
  texto: "Conta clientes",
  motivo: "este cartão conta clientes, não peças nem pedidos",
};
export const SELO_META: SeloDaJanela = {
  metrica: "valores",
  texto: "Meta só em valores",
  motivo: "a meta existe só em valor (R$)",
};

/** Só fora de Valores o cartão que não segue ganha o selo. */
export const seloSeNaoValores = (metrica: Metrica, selo: SeloDaJanela): SeloDaJanela | undefined =>
  metrica === "valores" ? undefined : selo;

/** O mesmo para a Evolução: ticket e meta só existem em R$; a linha da meta some nos dois gráficos. */
export function selosDaEvolucao(metrica: Metrica): Readonly<Record<string, SeloDaJanela>> {
  if (metrica === "valores") return {};
  return {
    ...(metrica === "pedidos" ? { pedidos: SELO_EM_VALORES(MOTIVO_COMPLEMENTO) } : {}),
    ticket: SELO_EM_VALORES("o ticket médio é valor por pedido, só existe em R$"),
    meta: SELO_EM_VALORES(SELO_META.motivo),
    "evolucao-mensal": SELO_META,
    corrida: SELO_META,
  };
}

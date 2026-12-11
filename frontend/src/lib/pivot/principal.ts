/**
 * A MEDIDA PRINCIPAL do Mapa de Vendas (E3b, 21/11/2026; D-M-01). O seletor Métricas do sistema (Valores · Peças · Pedidos,
 * o MESMO do BI) escolhe qual medida manda no mapa: Valores → `valor`, Peças → `qtd`, Pedidos → `pedidos`. A Curva ABC, o
 * Δ, as frases e a ordenação "por medida" acompanham a principal (o servidor monta as contas para ela).
 *
 * Como o seletor e as caixas de medida do painel de campos CONVIVEM (as medidas marcáveis continuam existindo):
 *   · a principal está SEMPRE marcada e não pode ser desmarcada (a análise nunca fica sem medida);
 *   · ao trocar a métrica, a principal ANTIGA sai e a nova entra no mesmo lugar da coluna — as outras marcações do REP ficam;
 *   · se a nova já estava marcada (o REP a queria como coluna), nada some: as duas ficam e só muda quem manda;
 *   · uma pergunta que chega com a principal fora da lista (cartão, pergunta pronta, pergunta salva) a recebe no lugar do
 *     `valor` (a medida padrão das perguntas) e, sem `valor`, na frente.
 * Puro e testável; a janela só liga isto ao estado.
 */
import type { Metrica } from "@/lib/metricasDosMapas";

export type MedidaPrincipal = "valor" | "qtd" | "pedidos";

export const MEDIDA_DA_METRICA: Record<Metrica, MedidaPrincipal> = {
  valores: "valor",
  pecas: "qtd",
  pedidos: "pedidos",
};

/** Garante a principal na lista (uma pergunta que veio de fora). Lista que já a tem não muda. */
export function garantirPrincipal(medidas: string[], principal: MedidaPrincipal): string[] {
  if (medidas.includes(principal)) return medidas;
  const i = medidas.indexOf("valor");
  if (i >= 0) return medidas.map((m, k) => (k === i ? principal : m));
  return [principal, ...medidas];
}

/** Troca a principal: a antiga sai, a nova entra no lugar dela; se a nova já estava marcada, ficam as duas. */
export function trocarPrincipal(
  medidas: string[],
  de: MedidaPrincipal,
  para: MedidaPrincipal,
): string[] {
  if (de === para) return medidas;
  if (!medidas.includes(para)) {
    const i = medidas.indexOf(de);
    return i >= 0 ? medidas.map((m, k) => (k === i ? para : m)) : [para, ...medidas];
  }
  return medidas;
}

export type Ordem = { medida: string; direcao: "asc" | "desc" } | null;

/** A ordenação "por medida" acompanha a principal quando era a principal antiga. */
export function ordemDaPrincipal(o: Ordem, de: MedidaPrincipal, para: MedidaPrincipal): Ordem {
  return o && o.medida === de && de !== para ? { ...o, medida: para } : o;
}

/** Uma pergunta pronta ordena por `valor`: na principal, vira a principal (as outras ordens ficam como são). */
export function ordemDeUmaPergunta(o: Ordem, principal: MedidaPrincipal): Ordem {
  return o && o.medida === "valor" ? { ...o, medida: principal } : o;
}

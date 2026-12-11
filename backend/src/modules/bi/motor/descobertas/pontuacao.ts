/**
 * PONTUAÇÃO das descobertas — surpresa × dinheiro × ligação com o pedido. Simples de propósito, para o Hamilton poder
 * calibrar com os representantes. Tudo aqui é número puro (0..1):
 *
 *   dinheiro  = |impacto em R$| ÷ faturamento do recorte (período atual do pedido), saturado em 25%:
 *               impacto de 25% do recorte (ou mais) já vale 1.
 *   surpresa  = quão fora do usual:
 *                 variação  → (|Δ%| ÷ variação mensal típica − 1) ÷ 2, limitado a 0..1
 *                             (Δ igual ao usual vale 0; 3× o usual vale 1); variação além de ±10% (tom
 *                             alerta/celebra) vale no mínimo 0,25;
 *                 concentração de um contribuinte → (participação − 30%) ÷ 60%, limitado a 0..1
 *                 dependência de clientes → o maior entre (top-3 − 40%) ÷ 40% e (85% − positivação) ÷ 45%,
 *                             onde positivação = clientes do mês ÷ clientes do melhor mês.
 *   ligação   = 1 se a lente usa a mesma entidade do foco do pedido (indústria/cliente filtrados);
 *               0,7 se é o recorte geral.
 *
 *   peso = ligação × √(surpresa × dinheiro)     (média geométrica: o produto, na mesma escala dos ingredientes)
 *
 * Quem já foi mostrado nesta conversa perde metade do peso (`REBAIXE_DA_REPETIDA`); alerta NOVO nunca é rebaixado.
 */
import { VARIACAO_TIPICA_PADRAO } from "./pisos";

export const SATURACAO_DO_DINHEIRO = 0.25;
/** Variação além do limiar de tom (±10%) vale pelo menos esta surpresa, mesmo que o recorte costume oscilar tanto. */
export const SURPRESA_DA_VARIACAO_DE_TOM = 0.25;
export const LIGACAO_COM_FOCO = 1;
export const LIGACAO_GERAL = 0.7;
export const REBAIXE_DA_REPETIDA = 0.5;

export const limitar01 = (v: number) => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0);

/** |impacto| ÷ recorte, saturado. Recorte zero com impacto = 1 (tudo o que havia). */
export function dinheiroDe(impactoAbs: number, recorte: number): number {
  if (impactoAbs <= 0) return 0;
  if (recorte <= 0) return 1;
  return limitar01(impactoAbs / recorte / SATURACAO_DO_DINHEIRO);
}

/** Surpresa de uma variação percentual (fração, não %) diante da variação mensal típica do recorte. */
export function surpresaDaVariacao(variacaoAbs: number, tipica: number | null): number {
  const usual = tipica != null && tipica > 0 ? tipica : VARIACAO_TIPICA_PADRAO;
  return limitar01((variacaoAbs / usual - 1) / 2);
}

export function surpresaDaConcentracao(participacao: number): number {
  return limitar01((participacao - 0.3) / 0.6);
}

/** `positivacao` = clientes do mês ÷ clientes do melhor mês (null se não houver). */
export function surpresaDaDependencia(top3: number, positivacao: number | null): number {
  const dTop = limitar01((top3 - 0.4) / 0.4);
  const dPos = positivacao == null ? 0 : limitar01((0.85 - positivacao) / 0.45);
  return Math.max(dTop, dPos);
}

export const ligacaoDe = (comFoco: boolean) => (comFoco ? LIGACAO_COM_FOCO : LIGACAO_GERAL);

const arredondar = (v: number) => Math.round(v * 1000) / 1000;

export function pesoDe(p: { surpresa: number; dinheiro: number; comFoco: boolean }): number {
  return arredondar(
    ligacaoDe(p.comFoco) * Math.sqrt(limitar01(p.surpresa) * limitar01(p.dinheiro)),
  );
}

/* ── Lentes de "agir agora" ───────────────────────────────────────────────────────────────────────────────────────────
 * Mesma fórmula (`peso = ligação × √(surpresa × dinheiro)`), com três ajustes DOCUMENTADOS aqui:
 *
 *   dinheiro  = impacto em R$ ÷ vendas dos últimos 12 meses do recorte, saturado em 5% (não 25%): o achado é UMA unidade
 *               (ou um punhado) dentro da carteira inteira; 5% do recorte parado num punhado de clientes já é enorme, e
 *               com 25% nenhuma lente de agir agora chegaria ao piso do cartão (medido em 22/10/2026: o piso de R$ 413 mil
 *               por ano da L4 é 0,6% das vendas de 12 meses). O impacto de cada lente:
 *                 L4  piso de R$/ano em risco (queda mensal × 12, de todas as unidades que passam nos cortes);
 *                 L5  R$ dos 12 meses até a última compra das marcas largadas (todas as unidades que passam);
 *                 L6  R$ dos últimos 12 meses dos pares vencidos mostrados (a exposição, não uma perda).
 *   surpresa  = a URGÊNCIA entra aqui:
 *                 L4  0,7 × queda ((queda − 10%) ÷ 50%, limitada) + 0,3 × recência (1 − dias sem comprar ÷ 45): quem
 *                     comprou ontem e míngua é o caso mais "silencioso";
 *                 L5  0,5 × fração das marcas regulares que parou + 0,5 × fração das paradas na mesma janela de 14 dias
 *                     ("4 de 5 marcas na mesma semana" vale 0,9; uma única marca parada de 4 regulares, 0,13);
 *                 L6  a razão do relógio: (dias sem ÷ ciclo − 1) ÷ 3, limitada (1,5× vale 0,17; 4× vale 1).
 *   ligação   = igual às demais (1 com foco em indústria/cliente, 0,7 no recorte geral).
 * A unidade principal (a de maior valor) dá a surpresa do cartão.
 */
export const SATURACAO_DO_DINHEIRO_AGIR_AGORA = 0.05;

export function dinheiroDeAgirAgora(impacto: number, vendas12: number): number {
  if (impacto <= 0) return 0;
  if (vendas12 <= 0) return 1;
  return limitar01(impacto / vendas12 / SATURACAO_DO_DINHEIRO_AGIR_AGORA);
}

/** `queda` em fração (0,4 = 40%); `diasSem` = dias desde a última compra; `ainda` = o corte de "ainda compra" (45). */
export function surpresaDoEncolhimento(queda: number, diasSem: number, ainda: number): number {
  const sq = limitar01((queda - 0.1) / 0.5);
  const sr = limitar01(1 - diasSem / ainda);
  return limitar01(0.7 * sq + 0.3 * sr);
}

export function surpresaDeMarcasLargadas(
  largadas: number,
  regulares: number,
  juntas: number,
): number {
  const fracao = regulares > 0 ? largadas / regulares : 0;
  // Uma parada sozinha não é "reunião": só 2 ou mais na mesma janela contam.
  const mesmaJanela = juntas >= 2 ? Math.min(1, juntas / largadas) : 0;
  return limitar01(0.5 * fracao + 0.5 * mesmaJanela);
}

export function surpresaDoRelogio(razao: number): number {
  return limitar01((razao - 1) / 3);
}

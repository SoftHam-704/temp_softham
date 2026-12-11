/**
 * AS 3 MÉTRICAS NAS JANELAS DE MAPA (E3a, 21/11/2026; D-M-01): o seletor Métricas (Valores · Peças · Pedidos) é o MESMO do
 * BI (`bi/painel/canvas/metrica.ts`): uma escolha vale no sistema todo. Aqui só se ESCOLHE qual coluna o servidor já
 * mandou e se dá o formato do número; nenhuma conta nova (a tela nunca calcula). Peças e pedidos são inteiros, com
 * separador de milhar; Valores segue o formato que cada janela já tinha (por isso o formato de R$ NÃO mora aqui).
 */
import {
  SELO_CONTA_CLIENTES,
  SELO_EM_VALORES,
  contagemCompacta,
  fmtContagem,
  type SeloDaJanela,
} from "@/components/mdi/bi/metricaDasJanelas";
import type { Metrica } from "@/components/mdi/bi/painel/rotinas/tipos";

export type { Metrica, SeloDaJanela };
export { SELO_CONTA_CLIENTES, SELO_EM_VALORES };

/** O inteiro de peças ou pedidos, como se lê na tela: "1.397.227". */
export const inteiro = fmtContagem;
/** O mesmo, humanizado para gráfico e dica: "119 mil", "1,4 Mi". */
export const compacto = contagemCompacta;

/** Com sinal explícito (variações): "+1.200", "−40", "0". */
export const comSinalInteiro = (n: number): string =>
  Math.round(n) === 0 ? "0" : `${n > 0 ? "+" : "−"}${fmtContagem(Math.abs(n))}`;

/** A unidade por extenso, para frases e dicas. */
export const unidadeDe = (m: Metrica, n = 2): string =>
  m === "valores" ? "R$" : m === "pecas" ? "peças" : Math.round(n) === 1 ? "pedido" : "pedidos";

/** O rótulo curto de coluna para cada métrica ("Valor", "Peças", "Pedidos"). */
export const ROTULO_COLUNA: Record<Metrica, string> = {
  valores: "Valor",
  pecas: "Peças",
  pedidos: "Pedidos",
};

/** O cartão conta itens do catálogo (SKUs), não peças nem pedidos. */
export const SELO_CONTA_ITENS: SeloDaJanela = {
  metrica: "valores",
  texto: "Conta itens",
  motivo: "este cartão conta itens do catálogo, não peças nem pedidos",
};

/** O selo de um número que fica em peças quando o seletor está em Pedidos (peça soma; pedido não soma entre itens). */
export const SELO_EM_PECAS = (motivo: string): SeloDaJanela => ({
  metrica: "pecas",
  texto: "Em peças",
  motivo,
});

/** Só fora de Valores o número que não segue a métrica ganha o selo. */
export const seloSeNaoValores = (metrica: Metrica, selo: SeloDaJanela): SeloDaJanela | undefined =>
  metrica === "valores" ? undefined : selo;

/**
 * Peças NA LINHA DE UM ITEM (Hamilton, 21/11/2026): inteiro sempre, MENOS quando o item tem fração — aí a fração aparece
 * ("2,5"), até 3 casas. 0,1% das linhas de pedido da R.O têm quantidade quebrada (360 de 358.755). Totais e subtotais
 * continuam em `inteiro` (o servidor soma o valor exato; a tela só arredonda para exibir).
 */
export const pecasDoItem = (n: number): string => {
  const exato = Math.round(n * 1000) / 1000;
  return Number.isInteger(exato)
    ? fmtContagem(exato)
    : exato.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 3 });
};

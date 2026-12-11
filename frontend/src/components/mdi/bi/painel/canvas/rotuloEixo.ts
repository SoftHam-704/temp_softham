/**
 * Rótulos de categoria no eixo X: a parte PURA (sem tela). O rótulo nunca passa da fatia que o gráfico reserva para a
 * categoria: ou cabe (com reticências), ou o eixo troca o nome pela posição (1, 2, 3…) e o nome inteiro fica no tooltip.
 */

/** Largura média de um caractere da fonte de texto, em fração do corpo (Inter, maiúsculas e minúsculas misturadas). */
const FRACAO_DO_CORPO = 0.62;
/** Folga entre dois rótulos vizinhos, em px. */
const FOLGA = 8;
/** Abaixo disto o nome já não identifica nada ("SI…"): o eixo mostra a posição. */
const MINIMO_DE_LETRAS = 4;

/** Quantos caracteres cabem numa fatia de `largura` px com a fonte de `corpo` px (nunca menos que 1). */
export function caracteresPorFatia(largura: number, corpo = 13): number {
  if (!Number.isFinite(largura) || largura <= 0) return 1;
  return Math.max(1, Math.floor((largura - FOLGA) / (corpo * FRACAO_DO_CORPO)));
}

/** O texto, ou o começo dele com reticências quando passa de `max` (o resultado nunca passa de `max` caracteres). */
export function truncarRotulo(texto: string, max: number): string {
  const t = texto.trim();
  if (max < 1) return "";
  if (t.length <= max) return t;
  if (max === 1) return "…";
  return `${t.slice(0, max - 1).trimEnd()}…`;
}

export type PlanoDoEixo = { modo: "nome"; max: number } | { modo: "posicao" };

/**
 * Como rotular `n` categorias numa área de `larguraUtil` px: pelo nome (truncado ao que cabe) quando dá para ler pelo
 * menos `MINIMO_DE_LETRAS` letras; senão pela posição. Largura desconhecida (0) = nome com o limite de `padrao`.
 */
export function planoDoEixoX(n: number, larguraUtil: number, corpo = 13, padrao = 14): PlanoDoEixo {
  if (n <= 0) return { modo: "nome", max: padrao };
  if (!(larguraUtil > 0)) return { modo: "nome", max: padrao };
  const max = Math.min(caracteresPorFatia(larguraUtil / n, corpo), 24);
  return max >= MINIMO_DE_LETRAS ? { modo: "nome", max } : { modo: "posicao" };
}

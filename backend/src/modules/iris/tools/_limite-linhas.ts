/**
 * Teto de LINHAS ENVIADAS AO MODELO — D-08 do war game ("linhas pro modelo
 * ≤100"), decisão já aprovada por Hamilton e implementada em 2026-07-31
 * depois da telemetria mostrar o custo real: mesmo com o CACHE quente
 * (corpus `cache_read=229.516`, `cache_write=0`), uma única consulta de
 * `minha_carteira` mandava **33.493 tokens de input FRESCO** — não é o
 * corpus (esse já está cacheado), são as 281 linhas de cliente despejadas
 * cruas no prompt. Isso é ~59% do custo de uma consulta quente (R$ 0,34).
 *
 * O PRINCÍPIO (não decore o número): o SQL continua trazendo o que já trazia
 * hoje (LIMIT/amostra do banco) — só o que vai PRO MODELO é cortado aqui. O
 * TOTAL informado à IRIS NUNCA muda: cortar a LISTA não é mentir o NÚMERO. É
 * a régua da casa "contar ≠ enxergar", invertida — aqui é "listar ≠ contar".
 *
 * Toda tool que corta DECLARA o corte no payload (`mostrando`/`truncado`),
 * pra IRIS avisar o REP em vez de fingir que entregou tudo (ver Bloco C do
 * `systemPrompt.ts`).
 */

const DEFAULT_MAX_LINHAS = 100;

/**
 * Lê `IRIS_MAX_LINHAS_MODELO` do ambiente. Env ausente, vazia, não-numérica,
 * fracionária, zero ou negativa → cai no default (100) — nunca deixamos o
 * teto virar 0 (cortar TUDO seria pior que não cortar nada).
 */
function resolveMaxLinhas(): number {
  const raw = process.env.IRIS_MAX_LINHAS_MODELO;
  if (raw === undefined || raw === null || raw.trim() === "") {
    return DEFAULT_MAX_LINHAS;
  }
  const n = Number(raw);
  if (!Number.isFinite(n) || !Number.isInteger(n) || n < 1) {
    return DEFAULT_MAX_LINHAS;
  }
  return n;
}

/** Teto de linhas que vão pro modelo — env `IRIS_MAX_LINHAS_MODELO`, default
 * 100, mínimo 1. Resolvido na carga do módulo (config de processo, mesmo
 * espírito de `PRECOS` em `shared/iris-custo.ts` — não muda por-request). */
export const MAX_LINHAS_MODELO: number = resolveMaxLinhas();

export interface RecorteLinhas<T> {
  /** As linhas que efetivamente vão pro modelo (≤ MAX_LINHAS_MODELO). */
  linhas: T[];
  /** Quantas linhas foram mandadas ao modelo (== linhas.length). */
  mostrando: number;
  /** O total REAL — sagrado, nunca mentido, nunca menor que `mostrando`. */
  total: number;
  /** true quando existe mais dado do que o que foi mostrado. */
  truncado: boolean;
}

/**
 * Corta `linhas` no teto `MAX_LINHAS_MODELO` pra ir pro modelo, preservando
 * o TOTAL verdadeiro.
 *
 * `totalReal`: passe o número real quando o chamador souber (ex.:
 * `COUNT(*) OVER ()` de uma query com janela, que conta ANTES do LIMIT do
 * SQL). Sem isso, o total vira `linhas.length` — o que veio do banco ANTES
 * do corte daqui, honestamente: pode já estar limitado por um LIMIT no SQL
 * da tool, mas é o dado real que temos (nunca inventamos um total maior).
 */
export function recortarPraModelo<T>(
  linhas: T[],
  totalReal?: number,
): RecorteLinhas<T> {
  const cortadas = linhas.slice(0, MAX_LINHAS_MODELO);
  const totalConhecido =
    typeof totalReal === "number" && Number.isFinite(totalReal)
      ? totalReal
      : linhas.length;
  // total nunca é menor que o que foi mostrado (defensivo — não deveria
  // acontecer na prática, mas se o totalReal vier errado, prevalece o piso).
  const total = Math.max(totalConhecido, cortadas.length);
  return {
    linhas: cortadas,
    mostrando: cortadas.length,
    total,
    truncado: total > cortadas.length,
  };
}

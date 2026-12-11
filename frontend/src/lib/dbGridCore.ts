/* ============================================================
   DbGrid — núcleo PURO (sem React, sem DOM): ordenação, ciclo do
   clique no cabeçalho, larguras persistidas e navegação por teclado.
   Fica separado para ser testado (o vitest do front roda em `node`)
   e para o componente `components/mdi/DbGrid.tsx` só desenhar.
   ============================================================ */

export type SortState = { key: string; dir: 1 | -1 } | null;

/** Ordem estável de dois valores de ordenação. Número ordena numérico (Infinity = "depois de todos",
 *  Infinity × Infinity = empate); o resto, localeCompare pt-BR com dígitos numéricos. */
export function compararValores(a: string | number, b: string | number): number {
  if (typeof a === "number" && typeof b === "number") {
    if (a === b) return 0; // protege Infinity - Infinity = NaN
    if (Number.isNaN(a)) return 1;
    if (Number.isNaN(b)) return -1;
    return a < b ? -1 : 1;
  }
  return String(a).localeCompare(String(b), "pt-BR", { numeric: true });
}

/** Ordena sem mutar. `val` extrai o valor; `dir` 1 = crescente, -1 = decrescente. Array.sort é estável. */
export function ordenar<T>(rows: T[], val: (r: T) => string | number, dir: 1 | -1): T[] {
  return [...rows].sort((a, b) => compararValores(val(a), val(b)) * dir);
}

/** Ciclo do clique no cabeçalho: primeira direção → oposta → sem ordenação (volta à ordem original).
 *  `firstDir` 1 (padrão) = asc → desc → off; -1 = desc → asc → off. */
export function proximoSort(s: SortState, key: string, firstDir: 1 | -1 = 1): SortState {
  if (!s || s.key !== key) return { key, dir: firstDir };
  if (s.dir === firstDir) return { key, dir: firstDir === 1 ? -1 : 1 };
  return null;
}

/** Larguras: a base (padrão das colunas) sobreposta pelo que estava salvo. JSON inválido ou
 *  valores que não são números ≥ 40 são ignorados — nunca derruba a grade. */
export function lerLarguras(
  base: Record<string, number>,
  bruto: string | null | undefined,
): Record<string, number> {
  if (!bruto) return { ...base };
  try {
    const salvo = JSON.parse(bruto) as unknown;
    if (!salvo || typeof salvo !== "object" || Array.isArray(salvo)) return { ...base };
    const ok: Record<string, number> = {};
    for (const [k, v] of Object.entries(salvo as Record<string, unknown>)) {
      if (typeof v === "number" && Number.isFinite(v) && v >= 40) ok[k] = v;
    }
    return { ...base, ...ok };
  } catch {
    return { ...base };
  }
}

/** Convenção da chave de persistência das grades NOVAS: `dbgrid:<modulo>:v<N>`.
 *  Subir o N descarta as larguras antigas (use quando as colunas mudarem de sentido). */
export function chaveGrade(modulo: string, versao = 1): string {
  return `dbgrid:${modulo}:v${versao}`;
}

export type TeclaNav = "ArrowDown" | "ArrowUp" | "Home" | "End" | "PageDown" | "PageUp";

/** Próximo índice do cursor. `atual` -1 = ainda sem cursor (a primeira seta cai na primeira linha).
 *  Sempre dentro de [0, total-1]; total 0 → -1. */
export function indiceNavegacao(
  atual: number,
  total: number,
  tecla: TeclaNav,
  pagina: number,
): number {
  if (total <= 0) return -1;
  const ult = total - 1;
  const clamp = (n: number) => Math.max(0, Math.min(ult, n));
  if (atual < 0) return tecla === "End" || tecla === "ArrowUp" ? ult : 0;
  switch (tecla) {
    case "ArrowDown":
      return clamp(atual + 1);
    case "ArrowUp":
      return clamp(atual - 1);
    case "Home":
      return 0;
    case "End":
      return ult;
    case "PageDown":
      return clamp(atual + Math.max(1, pagina));
    case "PageUp":
      return clamp(atual - Math.max(1, pagina));
  }
}

/** scrollTop necessário para a linha `idx` ficar inteira na vista (cabeçalho sticky ocupa `headH`).
 *  Devolve o próprio `scrollTop` se já está visível. */
export function scrollParaLinha(
  idx: number,
  rowH: number,
  headH: number,
  scrollTop: number,
  viewH: number,
): number {
  const topo = headH + idx * rowH;
  if (topo < scrollTop + headH) return Math.max(0, topo - headH);
  if (topo + rowH > scrollTop + viewH) return topo + rowH - viewH;
  return scrollTop;
}

/**
 * Meses FECHADOS de um ano no "dados até" — a definição de meta da casa (a do BI/aba Metas; F5 P-3, 02/11/2026).
 * Ano passado = 12; ano corrente = os meses inteiros até o dia do "dados até" (se ele é o último dia do mês, o mês
 * conta como fechado: 31/10 fecha outubro); ano futuro = 0. Espelha `mesesFechados` do motor do BI
 * (`bi/motor/rotinas/periodo.ts`). Vive em `shared/` porque a home e a IRIS têm de contar igual.
 */
export function mesesFechadosDoAno(
  ano: number,
  dadosAte: string | null,
): number {
  if (!dadosAte) return 0;
  const [y, m, d] = dadosAte.split("-").map(Number) as [number, number, number];
  if (ano < y) return 12;
  if (ano > y) return 0;
  return m - 1 + (d >= new Date(y, m, 0).getDate() ? 1 : 0);
}

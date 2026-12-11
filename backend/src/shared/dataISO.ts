/**
 * Converte o que o driver `pg` devolve numa coluna de data para `YYYY-MM-DD`.
 *
 * ── Por que isto existe (medido em 2026-08-28) ────────────────────────────
 * O `pg` NÃO devolve texto em colunas `date`/`timestamp` — devolve um `Date`
 * do JavaScript. E o padrão que parecia inofensivo,
 *
 *     String(row.data).slice(0, 10)
 *
 * produz **"Fri Aug 28"**: dia da semana, mês, dia — e **nenhum ano**.
 *
 * Não é feiura de formatação, é perda de informação. A IRIS recebe
 * `estreou_em: "Mon Aug 10"` e não tem como saber se foi 2025 ou 2026 — mas
 * responde assim mesmo, porque ela sempre responde. Um item "inédito" de ano
 * errado é decisão de portfólio tomada em cima de nada.
 *
 * Encontrado quando a prova das tools portadas mostrou `data_cadastro:
 * 'Wed Jan 14'` numa tool que eu já tinha dado por provada. O defeito atravessa
 * qualquer consulta que devolva data — por isso a regra mora aqui, uma vez.
 *
 * ⚠️ Usa os componentes LOCAIS (`getFullYear`/`getMonth`/`getDate`), não
 * `toISOString()`: o `pg` monta o `Date` na timezone local, e o ISO em UTC
 * volta um dia inteiro quando o fuso é negativo — um pedido de 01/08 vira
 * 31/07, exatamente na borda de mês onde alguém está fechando faturamento.
 */
export function dataISO(valor: unknown): string | null {
  if (valor === null || valor === undefined || valor === "") return null;

  if (valor instanceof Date) {
    if (Number.isNaN(valor.getTime())) return null;
    const ano = valor.getFullYear();
    const mes = String(valor.getMonth() + 1).padStart(2, "0");
    const dia = String(valor.getDate()).padStart(2, "0");
    return `${ano}-${mes}-${dia}`;
  }

  /* Texto já no formato certo (algumas views devolvem `::text`) passa direto. */
  const s = String(valor);
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);

  /* Último recurso: deixa o JS interpretar. Se não der, devolve null em vez de
     inventar — a IRIS lida bem com "não sei"; com data errada, não. */
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : dataISO(d);
}

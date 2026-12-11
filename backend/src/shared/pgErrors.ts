/**
 * Classificação de erros crus do Postgres — pra virar resposta HTTP honesta
 * em vez de 500 genérico. Extraído do `crm.controller.ts` (`isConstraintViolation`,
 * repetido 3x só ali) pra `shared/` na 1ª ocorrência FORA daquele arquivo
 * (módulo `sellers`, correção nº3 do Rito: DELETE de vendedor com vínculo
 * CRM/visitas — FK `ON DELETE RESTRICT` — não pode estourar erro cru).
 */

/** Erro de FK (23503) ou CHECK (23514) do Postgres. */
export function isConstraintViolation(e: unknown): boolean {
  const code = (e as { code?: string })?.code;
  return code === "23503" || code === "23514";
}

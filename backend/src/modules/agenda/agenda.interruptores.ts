/**
 * INTERRUPTORES DA ESCRITA DA AGENDA (Onda 2, item 2.2 — Hamilton ainda NÃO decidiu abrir escrita de agenda em produção).
 * Mesma disciplina do pedido (`orders/pedido.interruptores.ts`), falha FECHADA:
 *
 *  - `AGENDA_TENANTS_ESCRITA` — lista (vírgula) de NOMES EXATOS de schema onde a agenda pode gravar. Ausente/vazia = ninguém.
 *    Sem curinga: `*`, `%` e padrões são descartados.
 *  - `AGENDA_ESCRITA_ENABLED` — só `"true"` liga. Qualquer outra coisa desliga TODA escrita de agenda de uma vez.
 *
 * LEITURA (resumo, dia, mês, lista, avisos) nunca passa por aqui: depois de um retorno o REP ainda vê a agenda dele.
 * Lidos a cada chamada (não congelados no import): desligar é editar o ambiente e reiniciar, e os testes mudam o valor.
 */

/** Nome de schema aceito na lista: minúsculas, dígitos e `_`. */
const NOME_DE_SCHEMA = /^[a-z0-9_]+$/;

export function tenantsDeEscritaDaAgenda(): string[] {
  const bruto = process.env["AGENDA_TENANTS_ESCRITA"] ?? "";
  const nomes = bruto
    .split(",")
    .map((s) => s.trim())
    .filter((s) => NOME_DE_SCHEMA.test(s));
  return [...new Set(nomes)];
}

export const escritaDaAgendaLigada = (): boolean =>
  process.env["AGENDA_ESCRITA_ENABLED"] === "true";

export const AGENDA_ESCRITA_DESLIGADA = {
  codigo: "AGENDA_ESCRITA_DESLIGADA",
  mensagem:
    "Lançar e alterar a agenda ainda não está liberado para a sua empresa. Você continua vendo os seus compromissos; nada foi gravado.",
} as const;

/** A escrita da agenda está liberada para ESTE schema? (interruptor ligado E schema na lista) */
export function agendaPodeEscrever(schemaDoPool: string): boolean {
  return (
    escritaDaAgendaLigada() && tenantsDeEscritaDaAgenda().includes(schemaDoPool)
  );
}

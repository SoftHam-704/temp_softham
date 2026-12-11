/**
 * INTERRUPTOR DE ESCRITA POR MÓDULO — a disciplina do pedido (`orders/pedido.interruptores.ts`) e da agenda
 * (`agenda/agenda.interruptores.ts`), extraída aqui na 3ª ocorrência (Onda 3: Despesas, Campanhas e E-mails), para os
 * módulos novos não copiarem as mesmas 30 linhas. Pedido e agenda NÃO foram migrados (fora do escopo da rodada).
 *
 * Falha FECHADA, lida a cada chamada (desligar = editar o ambiente e reiniciar; os testes mudam o valor):
 *  - `<PREFIXO>_ENABLED`         — só `"true"` liga; qualquer outra coisa desliga toda a escrita do módulo.
 *  - `<PREFIXO>_TENANTS_ESCRITA` — lista (vírgula) de NOMES EXATOS de schema. Ausente/vazia = ninguém. Sem curinga.
 *
 * Por que todo módulo da Onda 3 nasce desligado: o `softhamdev` é a PRODUÇÃO do V2 e, até o dia D, recebe o espelho do
 * V1 (`dados/sync_softhamdev_full.js`, que faz upsert de `campanhas_promocionais` por `cmp_codigo`). Um registro criado
 * aqui antes da virada pode colidir com o código de um registro que o espelho traz depois. Liga-se no runbook do dia D.
 */

const NOME_DE_SCHEMA = /^[a-z0-9_]+$/;

export interface InterruptorDeEscrita {
  /** a escrita do módulo está liberada para ESTE schema? (interruptor ligado E schema na lista) */
  podeEscrever(schema: string): boolean;
  /** os schemas declarados (já filtrados: só nomes exatos válidos, sem repetição) */
  tenants(): string[];
  /** corpo do 403 quando desligado */
  desligada: { codigo: string; mensagem: string };
}

export function criarInterruptorDeEscrita(
  prefixo: string,
  desligada: { codigo: string; mensagem: string },
): InterruptorDeEscrita {
  const tenants = (): string[] => {
    const bruto = process.env[`${prefixo}_TENANTS_ESCRITA`] ?? "";
    const nomes = bruto
      .split(",")
      .map((s) => s.trim())
      .filter((s) => NOME_DE_SCHEMA.test(s));
    return [...new Set(nomes)];
  };
  return {
    tenants,
    podeEscrever: (schema) =>
      process.env[`${prefixo}_ENABLED`] === "true" &&
      tenants().includes(schema),
    desligada,
  };
}

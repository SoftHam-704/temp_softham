/**
 * PORTA SOMBRA — Fase 0 do war game "Jev na porta da IRIS"
 * (`T:\IRIS Global\estudos\war-game-jev-porta-da-iris\`, WAR-GAME.md §8).
 *
 * A implementação real é plugada por `ligar.ts`; o handler apenas dispara o
 * trabalho em background. A resposta não espera o Jev nem consome sua decisão.
 * Os testes da Fase 0 continuam provando esse limite de isolamento.
 *
 * ── O EMBRULHO, e o que cada peça segura (provado por sabotagem) ────────────
 * `setImmediate`   tira a sombra do caminho síncrono do handler. Segura a (d):
 *                  50 ms de CPU queimados na sombra atrasavam o handler 50 ms
 *                  na versão ingênua; embrulhada, o atraso some do handler.
 * `try/catch`      o `throw` síncrono da sombra não vira 500 para o REP (a).
 * `.catch`         a rejeição assíncrona não vira `unhandledRejection`, que no
 *                  Node ≥15 DERRUBA o processo (b, R-03).
 *
 * ⚠️ O que o embrulho NÃO faz, e ninguém deve achar que faz: CPU queimada
 * continua bloqueando o event loop do processo — só deixa de estar no
 * caminho DESTE handler. A guarda real contra (d) é a sombra não fazer
 * trabalho síncrono pesado; a p95 ≤5 ms da Fase 5 é quem mede isso.
 *
 * ⚠️ Sem `catch {}` vazio: falha da sombra é CONTADA (`contagem.falhas`).
 * Uma sombra que falha sempre e ninguém vê é o "verde que não procurou".
 */

import type { FormaGrafico } from "../formaGrafico";

export interface EntradaDaSombra {
  readonly superficie: "chat" | "environment";
  readonly pergunta: string;
  readonly tenant: string | undefined;
  /** Fase 5: quem pergunta. Opcionais porque o JWT pode não trazê-los — sem eles, não se grava. */
  readonly empresaId?: number;
  readonly userId?: number;
  readonly temHistorico?: boolean;
  /** Só no environment: o caminho que a regra de hoje escolheu para esta pergunta. */
  readonly rotaEnv?: "rota" | "carteira" | "ponte";
  /** Só metadados estruturais; sem séries, rótulos ou valores. */
  readonly grafico?: FormaGrafico;
  /** O registro do plano visual desta resposta (probabilidades brutas, uso, o que foi aplicado). Só ids e números. */
  readonly planoVisual?: object;
}

type Implementacao = (entrada: EntradaDaSombra) => unknown;

/** A sombra nasce VAZIA. A real é plugada por `ligar.ts` no boot — por injeção, e
 *  não por import aqui, porque o executor precisa das regras que vivem nos DOIS
 *  handlers, e os handlers importam este arquivo (seria um ciclo). */
const VAZIA: Implementacao = () => undefined;
let implementacao: Implementacao = VAZIA;

/** Contadores de observabilidade — a Fase 5 os usa para provar "ligada por efeito". */
export const contagem = { iniciadas: 0, falhas: 0 };

/** O boot pluga a implementação REAL aqui (uma vez). Só `porta/ligar.ts` a chama. */
export function registrarImplementacao(nova: Implementacao): void {
  implementacao = nova;
}

/** Costura para os testes de sabotagem — NUNCA usada fora de `porta/` e testes. */
export function __trocarImplementacaoParaTeste(
  nova: Implementacao | null,
): void {
  implementacao = nova ?? VAZIA;
}

/** Flag `IRIS_PORTA_SOMBRA`, desligada por padrão: só `on` liga. */
export function sombraLigada(): boolean {
  return process.env.IRIS_PORTA_SOMBRA === "on";
}

/** Fire-and-forget. Nunca lança, nunca devolve promessa, nunca é esperada. */
export function iniciarSombra(entrada: EntradaDaSombra): void {
  if (!sombraLigada()) return;
  contagem.iniciadas++;
  setImmediate(() => {
    let resultado: unknown;
    try {
      resultado = implementacao(entrada);
    } catch {
      contagem.falhas++; // (a) — contada, não engolida
      return;
    }
    Promise.resolve(resultado).catch(() => {
      contagem.falhas++; // (b) — contada, não engolida
    });
  });
}

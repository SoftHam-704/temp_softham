/**
 * A EMPRESA DA REQUISIÇÃO, em AsyncLocalStorage (war game `tenant-por-cnpj`, cópia do V1).
 *
 * Módulo SEM `config/env`, de propósito: quem só precisa saber «de quem é este trabalho» (chave de cache, gateway do
 * login) não pode passar a exigir o ambiente inteiro. As regras (modo e lista aceita) moram em `config/tenant.ts`.
 */
import { AsyncLocalStorage } from "node:async_hooks";

const contexto = new AsyncLocalStorage<{ schema: string }>();

/** Roda `fn` (e tudo o que nascer dela: promessas e timers) como trabalho da empresa `schema`. */
export function comTenant<T>(schema: string, fn: () => T): T {
  return contexto.run({ schema }, fn);
}

export function tenantDoContexto(): string | undefined {
  return contexto.getStore()?.schema;
}

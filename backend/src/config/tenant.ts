/**
 * REDIRECIONAMENTO POR EMPRESA (war game `tenant-por-cnpj`; Hamilton, 11/12/2026).
 *
 * `TENANT_POR_REQUISICAO`:
 *  - `off` (padrão): comportamento de antes, byte a byte no banco; só `TENANT_SCHEMA` entra;
 *  - `observar`: igual ao `off`, e registra a consulta feita sem empresa no contexto;
 *  - `on`: cada consulta roda com `SET LOCAL search_path` da empresa do contexto; sem contexto, ERRO.
 *
 * As duas variáveis são lidas a cada chamada, nunca em cache.
 */
import type { NextFunction, Request, Response } from "express";
import { env } from "./env";
import { comTenant, tenantDoContexto } from "./tenantContexto";

export type ModoTenant = "off" | "observar" | "on";

/** O mesmo formato que o validador do porteiro aceita: o nome entra em SQL (`SET LOCAL search_path`). */
export const SCHEMA_DE_TENANT = /^[a-z][a-z0-9_]{1,40}$/;

export function modoTenant(): ModoTenant {
  const v = process.env.TENANT_POR_REQUISICAO;
  return v === "on" || v === "observar" ? v : "off";
}

/**
 * Empresas aceitas no login e no `authMiddleware`. A empresa do servidor (`TENANT_SCHEMA`) entra SEMPRE: a lista
 * só ACRESCENTA, para que escrever nela apenas a empresa nova não tranque a que já usa. Fora do `on` a lista é
 * ignorada (as consultas continuam indo para o `TENANT_SCHEMA`). Item mal formado é ignorado.
 */
export function tenantAceito(schema: unknown): schema is string {
  if (typeof schema !== "string") return false;
  if (schema === env.TENANT_SCHEMA) return true;
  if (modoTenant() !== "on") return false;
  const lista = process.env.TENANTS_HABILITADOS ?? "";
  return (
    SCHEMA_DE_TENANT.test(schema) &&
    lista.split(",").some((s) => s.trim() === schema)
  );
}

/** A empresa do servidor: a única com IRIS, BI, portal e integrações (`middleware/modulosDoTenant.ts`). */
export function ehTenantDoServidor(schema: string): boolean {
  return schema === env.TENANT_SCHEMA;
}

export class ErroSemTenant extends Error {
  constructor(detalhe: string) {
    super(`Trabalho de banco sem a empresa certa no contexto: ${detalhe}`);
    this.name = "ErroSemTenant";
  }
}

/** A empresa do trabalho em curso. É o que o código de requisição usa no lugar de `env.TENANT_SCHEMA`. */
export function schemaAtual(): string {
  if (modoTenant() !== "on") return env.TENANT_SCHEMA;
  const s = tenantDoContexto();
  if (!s) throw new ErroSemTenant("nenhuma empresa fixada");
  return s;
}

/** Para o que continua preso à empresa do servidor (portal do lojista e `/v1`). */
export function noTenantDoServidor(
  _req: Request,
  _res: Response,
  next: NextFunction,
): void {
  comTenant(env.TENANT_SCHEMA, () => next());
}

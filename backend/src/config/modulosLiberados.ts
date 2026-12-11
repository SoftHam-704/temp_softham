/**
 * LIBERAÇÃO POR EMPRESA E POR MÓDULO (Hamilton, 11/12/2026; war game `tenant-por-cnpj`).
 *
 * `TENANT_MODULOS_LIBERADOS` = `schema:modulo,modulo;outro:modulo` (ex.: `softhamrep:lab,email,portal,customers`).
 * Lido a CADA chamada, nunca em cache. Desligado por padrão: ausente ou vazio = nenhuma empresa nova libera nada.
 *
 * - A empresa do servidor (`env.TENANT_SCHEMA`) tem todos os módulos, sempre; esta lista não a afeta.
 * - Falha FECHADA: qualquer defeito no valor (módulo desconhecido, schema inválido, par sem `:`, lista vazia, schema
 *   repetido) anula a lista INTEIRA (nada liberado) e o defeito vai ao log uma vez por valor.
 * - Módulo fora de `MODULOS_COM_PREPARO_POR_TENANT` depende de estado preso à empresa do servidor: liberado sem esse preparo,
 *   continua recusado, com código próprio. `bi` e `iris` têm preparo por empresa no código, mas LIBERAR NÃO BASTA: só abrem se o
 *   preparo do BANCO também estiver conferido (`modules/bi/preparoPorTenant.ts` e `modules/iris/preparoPorTenant.ts`; sem ele,
 *   403 `MODULO_SEM_PREPARO_POR_TENANT`). `moduloLiberado` NÃO inclui essa conferência (é síncrona e só lê o ambiente): tudo o
 *   que depende de IRIS ou BI (rota, flag do login, `iaAtiva` do token e do `req.user`, leitura dos mapas, agendadores)
 *   pergunta a `shared/moduloAberto.ts` ou às listas `empresasCom…`, que exigem liberado E preparado E a empresa em
 *   `TENANTS_HABILITADOS` (`tenantAceito`). Falha fechada.
 * - A empresa SEMPRE vem do token assinado/contexto do chamador; esta função só recebe o nome já validado pelo `authMiddleware`.
 */
import { ehTenantDoServidor, SCHEMA_DE_TENANT } from "./tenant";

export const MODULOS_DO_TENANT = [
  "lab",
  "email",
  "portal",
  "customers",
  "bi",
  "iris",
] as const;
export type ModuloDoTenant = (typeof MODULOS_DO_TENANT)[number];

/**
 * Módulos cujo estado por empresa está pronto no código. Quem preparar um deles põe o nome aqui, junto com os testes.
 * `bi` está: pool, semáforo, caches e refresh agendado são por empresa; falta só o preparo do banco, que o `authMiddleware`
 * confere a cada empresa (`bi/preparoPorTenant.ts`) — sem o papel e os objetos dela, o módulo segue fechado.
 * `iris` está: consulta livre com `search_path` da empresa do token, cota por `empresa_id`, panorama/prévias/conversas por
 * empresa e agendadores que cobrem cada empresa liberada e preparada. Falta só o preparo do banco (`iris_ro`, as 9 views
 * `v_iris_*` com `security_barrier` e as tabelas das conversas), conferido em `iris/preparoPorTenant.ts`.
 */
export const MODULOS_COM_PREPARO_POR_TENANT: ReadonlySet<ModuloDoTenant> =
  new Set<ModuloDoTenant>([
    "lab",
    "email",
    "portal",
    "customers",
    "bi",
    "iris",
  ]);

export const MODULO_SEM_PREPARO_POR_TENANT = "MODULO_SEM_PREPARO_POR_TENANT";

type Liberacao = ReadonlyMap<string, ReadonlySet<ModuloDoTenant>>;
const NADA: Liberacao = new Map();

let ultimoDefeitoAvisado: string | null = null;

function defeito(bruto: string, motivo: string): Liberacao {
  if (ultimoDefeitoAvisado !== bruto) {
    ultimoDefeitoAvisado = bruto;
    console.error(
      `❌ [tenant] TENANT_MODULOS_LIBERADOS inválido (${motivo}): nada liberado.`,
    );
  }
  return NADA;
}

/** Interpreta o valor; qualquer defeito = nada liberado. Pura (o log é só do primeiro aviso por valor). */
export function lerLiberacao(
  bruto: string | undefined = process.env.TENANT_MODULOS_LIBERADOS,
): Liberacao {
  if (bruto === undefined || bruto.trim() === "") return NADA;
  const mapa = new Map<string, Set<ModuloDoTenant>>();
  for (const parte of bruto.split(";")) {
    const par = parte.trim();
    if (par === "") continue; // `;` sobrando no fim
    const i = par.indexOf(":");
    if (i < 0) return defeito(bruto, "par sem ':'");
    const schema = par.slice(0, i).trim();
    if (!SCHEMA_DE_TENANT.test(schema)) {
      return defeito(bruto, "nome de schema inválido");
    }
    if (mapa.has(schema)) return defeito(bruto, "schema repetido");
    const modulos = new Set<ModuloDoTenant>();
    for (const m of par.slice(i + 1).split(",")) {
      const nome = m.trim();
      if (!(MODULOS_DO_TENANT as readonly string[]).includes(nome)) {
        return defeito(bruto, "módulo desconhecido ou vazio");
      }
      modulos.add(nome as ModuloDoTenant);
    }
    mapa.set(schema, modulos);
  }
  return mapa;
}

/** O módulo foi liberado para a empresa no ambiente (sem olhar o preparo)? A empresa do servidor: sempre. */
export function moduloListado(schema: string, modulo: ModuloDoTenant): boolean {
  if (ehTenantDoServidor(schema)) return true;
  return lerLiberacao().get(schema)?.has(modulo) === true;
}

export type RecusaDeModulo =
  null | "MODULO_NAO_HABILITADO" | typeof MODULO_SEM_PREPARO_POR_TENANT;

/** Por que o módulo está fechado para a empresa (`null` = aberto). */
export function recusaDoModulo(
  schema: string,
  modulo: ModuloDoTenant,
): RecusaDeModulo {
  if (ehTenantDoServidor(schema)) return null;
  if (!moduloListado(schema, modulo)) return "MODULO_NAO_HABILITADO";
  if (!MODULOS_COM_PREPARO_POR_TENANT.has(modulo)) {
    return MODULO_SEM_PREPARO_POR_TENANT;
  }
  return null;
}

/** Liberado E com o preparo DO CÓDIGO presente. Não confere o banco: para `iris`/`bi` use `shared/moduloAberto.ts`. */
export function moduloLiberado(
  schema: string,
  modulo: ModuloDoTenant,
): boolean {
  return recusaDoModulo(schema, modulo) === null;
}

/** Só para teste: esquece o último aviso de defeito. */
export function esquecerAvisoDeLiberacao(): void {
  ultimoDefeitoAvisado = null;
}

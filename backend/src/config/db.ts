import { Pool, PoolClient, QueryResult, QueryResultRow } from "pg";
import { env } from "./env";
import { erroDeConexao } from "./erroDeConexao";
import { aplicarTenantNoPool } from "./poolPorTenant";
import {
  fecharAoDesligar,
  MAX_CONEXOES_DO_POOL_PRINCIPAL,
  OCIOSA_DEVOLVE_MS,
  SEM_TRANSACAO_ESQUECIDA,
} from "./pgpool";

/**
 * Pool único pro banco `repone`. TODA conexão nasce com o search_path de `env.TENANT_SCHEMA`
 * (`-c search_path=...`, libpq option). Com `TENANT_POR_REQUISICAO=on`, `aplicarTenantNoPool`
 * (logo abaixo) fixa por transação o schema da empresa do contexto; desligado, nada muda.
 */
export const pool = new Pool({
  host: env.DB_HOST,
  port: env.DB_PORT,
  database: env.DB_NAME,
  user: env.DB_USER,
  password: env.DB_PASSWORD,
  /* 5 (era 8) — diagnóstico de 11/11/2026 (`dados/diagnostico-conexoes-salesmaster-2026-11-11.md`): o
     limite que estoura é o do PGPOOL compartilhado (80 clientes para a frota inteira, fila sem erro até o
     timeout do cliente). O painel abriu 8 conexões em 3 ms; com 5, as consultas excedentes esperam a vez
     DENTRO do V2 em vez de ocupar processos do Pgpool que outro produto precisa. */
  max: MAX_CONEXOES_DO_POOL_PRINCIPAL,
  // `min: 0` EXPLÍCITO (doutrina do Pgpool compartilhado da SoftHam — recado do
  // Curador, 2026-07-27; dois apagões já ocorreram). Vale escrito, não por default
  // de biblioteca: conexão ociosa devolvida ao Pgpool é conexão que outro produto
  // da frota pode usar.
  min: 0,
  idleTimeoutMillis: OCIOSA_DEVOLVE_MS,
  connectionTimeoutMillis: 5_000,
  application_name: "repone-v2-api",
  options: `-c search_path=${env.TENANT_SCHEMA},public ${SEM_TRANSACAO_ESQUECIDA}`,
});

aplicarTenantNoPool(pool);

pool.on("error", (err) => {
  // Erro em conexão ociosa do pool (ex.: rede caiu) — não derruba o processo.
  console.error("❌ [db] Erro inesperado no pool:", err.message);
});

/** Helper de query — todas as rotas do CRM passam por aqui. */
export function query<T extends QueryResultRow = QueryResultRow>(
  sql: string,
  params: unknown[] = [],
): Promise<QueryResult<T>> {
  return pool.query<T>(sql, params);
}

/**
 * Helper de transação (Fase 4a — o laço visita→followup precisa ser atômico: se o
 * follow-up falhar, a visita não fica gravada sozinha). Pega 1 conexão do pool,
 * BEGIN/COMMIT/ROLLBACK, sempre libera a conexão no fim (finally).
 */
export async function withTransaction<T>(
  fn: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  /* F5 (pedido): conexão que quebra NÃO volta ao pool. O pgpool derruba a sessão (XX000 "failed to read kind
     from backend") quando o COMMIT é recusado por uma conferência diferida (F4b §1b); devolver essa conexão
     envenenaria a próxima requisição. Se o ROLLBACK falha, ou o erro é de conexão, `release(true)` a destrói. */
  let quebrada = false;
  try {
    await client.query("BEGIN");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (e) {
    quebrada = erroDeConexao(e);
    try {
      await client.query("ROLLBACK");
    } catch {
      quebrada = true; // sessão morta: o erro original é que importa
    }
    throw e;
  } finally {
    client.release(quebrada);
  }
}

/* Mora em `erroDeConexao.ts` (sem env) para quem recebe o pool por parâmetro poder usá-lo sem importar este
   arquivo. Reexportado aqui: os dois chamadores antigos continuam importando de `config/db`. */
export { erroDeConexao };

/* ============================================================
   PORTEIRO EXCLUSIVO DO V2 (2026-08-23, decisão de Hamilton).

   Até aqui o V2 resolvia o tenant lendo o `public` do PRÓPRIO banco — porque
   não existia porteiro dele. Agora existe: `salesmasters_master.public.representacao`,
   tabela exclusiva do V2, que recebe rep por rep conforme migram do V1.

   Precisa de pool SEPARADO: o pool principal está preso ao banco do tenant
   (`repone`, com search_path). O control-plane mora em outro banco.
   ============================================================ */
export const masterPool = new Pool({
  /* Host/porta PRÓPRIOS (2026-09-14). Antes daqui era `env.DB_HOST` — o host do
     TENANT —, e as variáveis `MASTER_DB_HOST`/`MASTER_DB_PORT` do `.env` eram
     ignoradas. Mesmo valor hoje (mesma máquina), mas quem separasse os bancos
     configuraria e nada mudaria. Ver a nota em `config/env.ts`. */
  host: env.MASTER_DB_HOST,
  port: env.MASTER_DB_PORT,
  database: env.MASTER_DB_NAME,
  user: env.MASTER_DB_USER,
  password: env.MASTER_DB_PASSWORD,
  max: 4,
  min: 0,
  idleTimeoutMillis: OCIOSA_DEVOLVE_MS,
  connectionTimeoutMillis: 10_000,
  application_name: "repone-v2-porteiro",
  options: SEM_TRANSACAO_ESQUECIDA,
});

/* Desligamento do processo fecha estes pools (ver `fecharTodosOsPools` em `config/pgpool.ts`). Sem isto, cada
   reinício do PM2 deixava as sessões penduradas no Pgpool até o `client_idle_limit` dele (15 min) — o repone
   somava 3.405 sessões abandonadas no pg_stat_database (11/11/2026). */
fecharAoDesligar(() => pool.end().catch(() => {}));
fecharAoDesligar(() => masterPool.end().catch(() => {}));

export function queryMaster<T extends import("pg").QueryResultRow = any>(
  text: string,
  params?: unknown[],
) {
  return masterPool.query<T>(text, params);
}

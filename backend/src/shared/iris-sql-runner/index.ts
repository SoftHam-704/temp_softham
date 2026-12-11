/**
 * iris-sql-runner — executor da consulta livre da IRIS (WAR-GAME F3, porte pro
 * backend V2-nativo). Origem: `e:\Sistemas_ia\RepOne\backend\src\shared\iris-sql-runner\index.ts`
 * (V1), ver `war-games/iris-autoatendimento/specs/spec-nivel1-consulta-livre.md` §M1
 * e `corpus/referencia/war-game-iris-chat/outputs/fases/F2-spec-conversa.md` §3/§5.
 *
 * 3ª camada de defesa (a que não depende do LLM nem do validador serem perfeitos):
 * pool EXCLUSIVO com credencial própria `IRIS_RO_*` (role `iris_ro`, read-only no
 * banco, sem GRANT de escrita), transação `READ ONLY`, `statement_timeout` curto e
 * `search_path` fixado no schema do tenant da sessão — nunca o pool nem as
 * credenciais do app (`DB_USER`/`DB_PASSWORD` de `config/db.ts`).
 *
 * Adaptação V2 (F2-spec §5 — não é porte cego, a spec do V2 nomeia as 5 variáveis
 * como um conjunto FECHADO, sem fallback pros DB_* do app):
 *   IRIS_RO_HOST / IRIS_RO_PORT / IRIS_RO_USER / IRIS_RO_PASSWORD / IRIS_RO_DB
 * O V1 permitia host/porta/database caírem pros DB_* do app se ausentes (só
 * usuário/senha eram exclusivos) — o V2 endurece: as 5 têm que vir do conjunto
 * IRIS_RO_* ou o pool fica desligado (falha segura), nunca herda credencial do app.
 * Também reforçamos o pool com `default_transaction_read_only=on` (defesa em
 * profundidade a mais, além do `BEGIN READ ONLY` por request feito abaixo).
 *
 * Módulo TS puro, sem depender de `config/env.ts` (que é estrito e derruba o
 * processo se faltar variável obrigatória) — igual ao V1, pensado pra não acoplar
 * o boot do serviço à presença do IRIS_RO_* (que Hamilton preenche à parte).
 */
import { Pool, PoolClient } from "pg";
import dotenv from "dotenv";
import { validateFreeSql } from "./validator";
import {
  fecharAoDesligar,
  OCIOSA_DEVOLVE_MS,
  SEM_TRANSACAO_ESQUECIDA,
} from "../../config/pgpool";

dotenv.config();

/** Identificador de schema seguro pra entrar cru dentro de `SET LOCAL search_path`. */
const SCHEMA_NAME_RE = /^[a-z_][a-z0-9_]*$/;

/**
 * O Pgpool balanceia SELECT para a réplica, inclusive dentro de transação só-leitura. O `set_config` (SELECT com função)
 * vai ao primário; a consulta seguinte, sem a dica, pode ir à réplica, onde o vendedor não está definido: as views
 * `v_iris_*` devolvem ZERO linha, sem erro (Corpus, MAPA-DO-CLUSTER §7). Tem de ser o começo da string.
 */
const PRIMARIO = "/*NO LOAD BALANCE*/ ";

export interface RunFreeQueryInput {
  sql: string;
  tenantSchema: string;
  vendedorId: number;
  /** Views da allowlist que ESTE usuário não pode consultar (ex.: meta, D-13). */
  viewsNegadas?: ReadonlySet<string>;
}

export type RunFreeQueryResult =
  | { ok: true; rows: any[]; ms: number; truncated: boolean }
  | {
      ok: false;
      reason: "validation" | "timeout" | "db_error";
      detail: string;
    };

let readOnlyPool: Pool | null = null;

/**
 * Pool exclusivo de leitura — criado só no 1º uso (lazy). Exige as 5 credenciais
 * `IRIS_RO_*` (host/porta/user/senha/database); sem qualquer uma delas, a consulta
 * livre fica desligada por falha segura (retorna erro de validação) — nunca cai
 * pros DB_* do app (F2-spec §5, endurecimento sobre o V1).
 */
function getReadOnlyPool(): Pool | null {
  if (readOnlyPool) return readOnlyPool;

  /* `.trim()` em TUDO — e isto não é zelo, é cicatriz (2026-08-28).
     A IRIS parou de responder em produção com:
       ❌ [iris/chat tool:minhas_vendas] connect EHOSTUNREACH 10.100.33.74:12998
     O resto do app (clientes, indústrias, BI) alcançava o banco normalmente.
     A causa era o `.env` do servidor: `IRIS_RO_HOST=…saveincloud.net.br␣␣` —
     DOIS ESPAÇOS no fim da linha. O driver não apara, o DNS falha e a conexão
     cai num IP interno inalcançável. O `DB_HOST`, sem espaços, funcionava.
     Um espaço invisível derrubou a IRIS inteira e nada mais.
     `?? ""` antes do trim porque `undefined.trim()` seria outro bug. */
  const host = (process.env.IRIS_RO_HOST ?? "").trim();
  const port = Number((process.env.IRIS_RO_PORT ?? "").trim() || 5432);
  const user = (process.env.IRIS_RO_USER ?? "").trim();
  const password = process.env.IRIS_RO_PASSWORD ?? "";
  const database = (process.env.IRIS_RO_DB ?? "").trim();
  if (!host || !user || !password || !database) return null;

  readOnlyPool = new Pool({
    host,
    port,
    database,
    user,
    password,
    max: 3, // pool pequeno de propósito — não sofrer o banco compartilhado
    // statement_timeout: query pesada morre em 8s, não trava o pool.
    // default_transaction_read_only=on: defesa em profundidade a mais (além do
    // BEGIN READ ONLY explícito por request, abaixo) — mesmo se algum cliente do
    // pool for reaproveitado fora do fluxo normal, a sessão já nasce read-only.
    options: `-c statement_timeout=8000 -c default_transaction_read_only=on ${SEM_TRANSACAO_ESQUECIDA}`,
    min: 0,
    idleTimeoutMillis: OCIOSA_DEVOLVE_MS,
    connectionTimeoutMillis: 5000,
    application_name: "repone-v2-iris-ro",
  });
  const criado = readOnlyPool;
  fecharAoDesligar(() => criado.end().catch(() => {}));

  return readOnlyPool;
}

/**
 * Abre 1 conexão do pool RO já dentro do escopo de segurança (F4 — extraído do
 * corpo de `runFreeQuery` pra ser reusado por `runScopedQuery`, sem duplicar o
 * setup): valida `tenantSchema`/`vendedorId`, pega client do pool exclusivo,
 * `BEGIN READ ONLY` + `set_config('app.vendedor_id', …)` (GUC que as views
 * `v_iris_*` leem) + `SET LOCAL search_path` (schema já validado pelo regex —
 * nunca dá pra parametrizar dentro de `SET LOCAL`, por isso a sanitização vem
 * ANTES de entrar na string). Quem chama é responsável por COMMIT/ROLLBACK e
 * `client.release()` no fim (try/finally).
 */
async function openScopedClient(
  tenantSchema: string,
  vendedorId: number,
): Promise<
  | { ok: true; client: PoolClient }
  | { ok: false; reason: "validation"; detail: string }
> {
  if (!SCHEMA_NAME_RE.test(tenantSchema)) {
    return { ok: false, reason: "validation", detail: "tenantSchema inválido" };
  }
  if (!Number.isInteger(vendedorId) || vendedorId <= 0) {
    return { ok: false, reason: "validation", detail: "vendedorId inválido" };
  }

  const pool = getReadOnlyPool();
  if (!pool) {
    return {
      ok: false,
      reason: "validation",
      detail: "IRIS_RO não configurado",
    };
  }

  const client = await pool.connect();
  await client.query("BEGIN READ ONLY");
  // isolamento por vendedor: as views v_iris_* filtram por este GUC de sessão.
  await client.query(
    PRIMARIO + "SELECT set_config('app.vendedor_id', $1, true)",
    [String(vendedorId)],
  );
  // isolamento por tenant: schema já validado pelo regex acima.
  await client.query(`SET LOCAL search_path = "${tenantSchema}"`);

  return { ok: true, client };
}

/**
 * Executa uma consulta livre validada contra o banco do tenant, isolada por
 * vendedor e por schema. Único ponto de entrada do módulo pra SQL GERADO pelo
 * modelo (passa pelo validador — ver `validator.ts`). Pra SQL FIXO parametrizado
 * (as tools nomeadas da F4) use `runScopedQuery`, que pula o validador de
 * SQL-livre mas reusa o MESMO pool/escopo/read-only.
 */
export async function runFreeQuery(
  input: RunFreeQueryInput,
): Promise<RunFreeQueryResult> {
  const startedAt = Date.now();

  // 2ª camada — validador de código (ver validator.ts)
  const validated = await validateFreeSql(input.sql, input.viewsNegadas);
  if (validated.ok === false) {
    return { ok: false, reason: "validation", detail: validated.detail };
  }

  const conn = await openScopedClient(input.tenantSchema, input.vendedorId);
  if (conn.ok === false) return conn;
  const { client } = conn;

  try {
    const result = await client.query(PRIMARIO + validated.sql);
    await client.query("COMMIT");

    return {
      ok: true,
      rows: result.rows,
      ms: Date.now() - startedAt,
      truncated: validated.truncated,
    };
  } catch (err: any) {
    await client.query("ROLLBACK").catch(() => {});
    // 57014 = query_canceled — é o código do Postgres pro statement_timeout.
    if (err?.code === "57014") {
      return {
        ok: false,
        reason: "timeout",
        detail: "consulta excedeu o tempo limite (8s)",
      };
    }
    return {
      ok: false,
      reason: "db_error",
      detail: err?.message || "erro desconhecido no banco",
    };
  } finally {
    client.release();
  }
}

/**
 * Consulta de CATÁLOGO com o MESMO login `iris_ro` que roda a consulta livre — para conferir, com o papel de verdade, o
 * preparo do banco de uma empresa (`modules/iris/preparoPorTenant.ts`). Não fixa `search_path` nem vendedor: o SQL só lê
 * `pg_catalog` e recebe o schema por bind. Sem as 5 credenciais `IRIS_RO_*` devolve `null` (falha fechada), e erro de
 * conexão/consulta SOBE: quem chama decide (a sonda trata como «não preparado»).
 */
export async function consultarCatalogoComoIrisRo(
  sql: string,
  params: unknown[] = [],
): Promise<Record<string, unknown>[] | null> {
  const pool = getReadOnlyPool();
  if (!pool) return null;
  const r = await pool.query(PRIMARIO + sql, params);
  return r.rows;
}

export interface RunScopedQueryInput {
  /** SQL FIXA escrita por nós (não pelo modelo) — parâmetros SEMPRE via bind `$1,$2…`. */
  sql: string;
  params?: any[];
  tenantSchema: string;
  vendedorId: number;
}

export type RunScopedQueryResult =
  | { ok: true; rows: any[]; ms: number }
  | {
      ok: false;
      reason: "validation" | "timeout" | "db_error";
      detail: string;
    };

/**
 * Executa uma query FIXA e PARAMETRIZADA (as tools nomeadas da F4 — `minha_carteira`,
 * `meus_pedidos` etc.) no MESMO pool `iris_ro`, dentro da MESMA transação
 * `READ ONLY` + escopo (`set_config('app.vendedor_id', …)` + `search_path`) do
 * `runFreeQuery`. Diferença deliberada: NÃO passa pelo `validateFreeSql` — a SQL
 * aqui não vem do modelo, é escrita por nós (os handlers das tools montam a
 * string por um `switch`/whitelist fechado, nunca por interpolação do input do
 * usuário) e os valores variáveis do usuário entram só como bind `$N`. A 3ª
 * camada de defesa (pool exclusivo read-only, role `iris_ro` sem GRANT de
 * escrita) protege igual às duas rotas.
 */
export async function runScopedQuery(
  input: RunScopedQueryInput,
): Promise<RunScopedQueryResult> {
  const startedAt = Date.now();

  const conn = await openScopedClient(input.tenantSchema, input.vendedorId);
  if (conn.ok === false) return conn;
  const { client } = conn;

  try {
    const result = await client.query(PRIMARIO + input.sql, input.params ?? []);
    await client.query("COMMIT");

    return { ok: true, rows: result.rows, ms: Date.now() - startedAt };
  } catch (err: any) {
    await client.query("ROLLBACK").catch(() => {});
    if (err?.code === "57014") {
      return {
        ok: false,
        reason: "timeout",
        detail: "consulta excedeu o tempo limite (8s)",
      };
    }
    return {
      ok: false,
      reason: "db_error",
      detail: err?.message || "erro desconhecido no banco",
    };
  } finally {
    client.release();
  }
}

/**
 * PORTA SOMBRA — o POOL PRÓPRIO do escritor.
 *
 * 🔴 Por que não o `pool` de `config/db.ts` (achado ALTO da auditoria da F5):
 * aquele pool é pequeno (`max: 5` desde 11/11/2026) e é o que serve as tools do REP. Se os INSERTs da
 * sombra o usassem e a tabela travasse (um ALTER, um lock), os INSERTs
 * ocupariam todas as conexões e a consulta do REP esperaria 5 s pelo
 * `connectionTimeoutMillis` e daria erro na tela. A sombra é observação —
 * não pode ter o poder de derrubar o que ela observa.
 *
 * Aqui: no máximo 2 conexões, `statement_timeout` e `query_timeout` curtos
 * (a conexão LIBERA mesmo se a tabela travar — o "prazo" do escritor sozinho só
 * soltava a vaga no contador, não a conexão), `min: 0` (doutrina do Pgpool
 * compartilhado da SoftHam: conexão ociosa volta para a frota).
 *
 * O pool não conecta até a primeira escrita; com a flag desligada, nunca conecta.
 */
import { Pool } from "pg";
import { env } from "../../../config/env";
import { fecharAoDesligar, SEM_TRANSACAO_ESQUECIDA } from "../../../config/pgpool";

export const MAX_CONEXOES_DA_SOMBRA = 2;
export const STATEMENT_TIMEOUT_MS = 3_000;

export const poolDaSombra = new Pool({
  host: env.DB_HOST,
  port: env.DB_PORT,
  database: env.DB_NAME,
  user: env.DB_USER,
  password: env.DB_PASSWORD,
  max: MAX_CONEXOES_DA_SOMBRA,
  min: 0,
  idleTimeoutMillis: 10_000,
  connectionTimeoutMillis: 2_000,
  statement_timeout: STATEMENT_TIMEOUT_MS,
  query_timeout: STATEMENT_TIMEOUT_MS + 1_000,
  application_name: "repone-porta-sombra",
  options: `-c search_path=${env.TENANT_SCHEMA},public ${SEM_TRANSACAO_ESQUECIDA}`,
});

/* Desligamento do processo fecha este pool (`fecharTodosOsPools` em `config/pgpool.ts`). */
fecharAoDesligar(() => poolDaSombra.end().catch(() => {}));

poolDaSombra.on("error", (err) => {
  console.error(
    "❌ [porta/pool] erro em conexão ociosa da sombra (ignorado):",
    err.message,
  );
});

/**
 * PURGA AGENDADA DAS PRÉVIAS DA IRIS (retenção D2, 05/12/2026).
 *
 * A tabela `iris_previa` guarda cada proposta de escrita mostrada ao REP. A função do banco `iris_previa_purgar()` apaga
 * a prévia não usada com mais de 7 dias e a consumida com mais de 1 ano (os eventos saem junto, em cascata). Sem quem a
 * chame, a tabela só cresce. Esta rotina é esse "quem".
 *
 * Mesmas guardas do refresh agendado do BI: DESLIGADO por padrão (`IRIS_PREVIA_PURGA_AGENDADA=true` liga); trava em
 * memória + advisory lock no banco (nunca duas passadas, nem de dois processos); `statement_timeout` e `lock_timeout`;
 * uma conexão curta, destruída no fim; falha vira log e a próxima passada tenta de novo, NUNCA derruba o servidor.
 * Só chama a função fixa do banco: nada vindo de requisição entra no SQL. Prévia ainda válida nunca sai (a função garante).
 *
 * VÁRIAS EMPRESAS (`tenant-por-cnpj`): além da empresa do servidor, cada passada purga cada empresa com `iris` liberada E
 * preparada (`empresasComIrisPreparada`, lido a cada ciclo). Uma por vez, cada uma com a sua trava (em memória e advisory lock
 * de par de chaves por empresa); a falha de uma não pula as outras. A da empresa do servidor segue idêntica à de antes.
 */
import type { Pool, PoolClient } from "pg";
import { comTenant } from "../../../config/tenantContexto";

const SCHEMA_VALIDO = /^[a-z][a-z0-9_]{1,40}$/;

/** Chave do advisory lock (a do refresh do BI é 7_204_001). */
export const CHAVE_LOCK_PURGA_PREVIA = 7_204_002;
/** Uma vez por dia; a primeira, 10 min depois de subir (o servidor reinicia a cada deploy). */
export const INTERVALO_PADRAO_MIN = 1440;
export const ATRASO_INICIAL_MIN = 10;
export const TIMEOUT_PADRAO_S = 60;
const LOCK_TIMEOUT_MS = 5_000;
// O Pgpool do cluster balanceia SELECT para réplica; a função apaga, então tem de ir ao primário.
const PRIMARIO = "/*NO LOAD BALANCE*/ ";

export interface ConfigPurga {
  ligado: boolean;
  intervaloMin: number;
  timeoutS: number;
}

const inteiroEntre = (
  bruto: string | undefined,
  min: number,
  max: number,
  padrao: number,
): number => {
  const n = Number(bruto);
  return Number.isInteger(n) && n >= min && n <= max ? n : padrao;
};

/** Lido a cada chamada: só `"true"` liga; número fora da faixa cai no padrão. */
export function configPurga(): ConfigPurga {
  return {
    ligado: process.env["IRIS_PREVIA_PURGA_AGENDADA"] === "true",
    intervaloMin: inteiroEntre(
      process.env["IRIS_PREVIA_PURGA_INTERVALO_MIN"],
      5,
      10080,
      INTERVALO_PADRAO_MIN,
    ),
    timeoutS: inteiroEntre(
      process.env["IRIS_PREVIA_PURGA_TIMEOUT_S"],
      5,
      600,
      TIMEOUT_PADRAO_S,
    ),
  };
}

export interface ResultadoPurga {
  estado: "ok" | "falhou" | "ocupada" | "erro-de-conexao";
  ms: number;
  naoUsadas?: number;
  consumidas?: number;
  erro?: string;
}

const emAndamento = new Set<string>(); // schemas com passada em curso (a trava em memória é por empresa)
let temporizador: NodeJS.Timeout | null = null;
let agendado = false;

const msg = (e: unknown): string =>
  (e instanceof Error ? e.message : String(e)).slice(0, 200);

/** UMA passada. Recebe o pool (injetável nos testes), nunca lança. Fora de schema válido não toca em nada. */
export async function executarPurga(
  pool: Pick<Pool, "connect">,
  schema: string,
  timeoutS: number = TIMEOUT_PADRAO_S,
  log: (linha: string) => void = (l) => console.log(l),
  /** `false` só para as outras empresas (o ciclo passa): trava própria. A empresa do servidor usa a trava de sempre. */
  daEmpresaDoServidor = true,
): Promise<ResultadoPurga> {
  const t0 = Date.now();
  if (!SCHEMA_VALIDO.test(schema)) {
    return { estado: "erro-de-conexao", ms: 0, erro: "schema inválido" };
  }
  if (emAndamento.has(schema)) {
    log("[iris-previa-purga] passada anterior ainda em andamento - pulada");
    return { estado: "ocupada", ms: 0 };
  }
  emAndamento.add(schema);
  let cli: PoolClient | null = null;
  try {
    cli = await pool.connect();
    const trava = (
      daEmpresaDoServidor
        ? await cli.query(
            `${PRIMARIO}SELECT pg_try_advisory_lock($1::bigint) AS ok`,
            [CHAVE_LOCK_PURGA_PREVIA],
          )
        : await cli.query(
            `${PRIMARIO}SELECT pg_try_advisory_lock($1::int, hashtext($2::text)) AS ok`,
            [CHAVE_LOCK_PURGA_PREVIA, schema],
          )
    ).rows[0]?.ok;
    if (trava !== true) {
      log("[iris-previa-purga] outro processo está purgando - pulada");
      return { estado: "ocupada", ms: Date.now() - t0 };
    }
    await cli.query(`SET statement_timeout = ${timeoutS * 1000}`);
    await cli.query(`SET lock_timeout = ${LOCK_TIMEOUT_MS}`);
    const r = (
      await cli.query(
        `${PRIMARIO}SELECT nao_usadas, consumidas FROM "${schema}".iris_previa_purgar()`,
      )
    ).rows[0] as { nao_usadas: string | number; consumidas: string | number };
    return {
      estado: "ok",
      ms: Date.now() - t0,
      naoUsadas: Number(r?.nao_usadas ?? 0),
      consumidas: Number(r?.consumidas ?? 0),
    };
  } catch (e) {
    return {
      estado: cli ? "falhou" : "erro-de-conexao",
      ms: Date.now() - t0,
      erro: msg(e),
    };
  } finally {
    emAndamento.delete(schema);
    /* `release(true)` DESTRÓI a conexão: some o lock de sessão e os SET, sem depender de um unlock que pode falhar. */
    try {
      cli?.release(true);
    } catch {
      /* nada a fazer */
    }
  }
}

function registrar(r: ResultadoPurga, log: (linha: string) => void): void {
  if (r.estado === "ocupada") return;
  log(
    r.estado === "ok"
      ? `[iris-previa-purga] ok em ${r.ms}ms: ${r.naoUsadas} não usada(s) e ${r.consumidas} consumida(s) apagada(s)`
      : `[iris-previa-purga] ${r.estado} em ${r.ms}ms: ${r.erro ?? ""}`,
  );
}

/** O ciclo: a empresa do servidor primeiro (como sempre) e depois cada outra, uma por vez; a falha de uma não pula as demais. */
async function passadaDoCiclo(
  pool: Pick<Pool, "connect">,
  schema: string,
  log: (linha: string) => void,
  outrasEmpresas?: () => Promise<string[]>,
): Promise<void> {
  registrar(
    await executarPurga(pool, schema, configPurga().timeoutS, log),
    log,
  );
  if (!outrasEmpresas) return;
  let lista: string[] = [];
  try {
    lista = await outrasEmpresas();
  } catch (e) {
    log(
      `[iris-previa-purga] não consegui listar as outras empresas: ${msg(e)}`,
    );
    return;
  }
  for (const outra of new Set(lista)) {
    if (outra === schema) continue; // a do servidor já passou
    if (!agendado) return; // desligaram no meio do ciclo
    try {
      /* O pool principal exige a empresa no contexto (a conexão fixa o search_path dela). */
      const r = await comTenant(outra, () =>
        executarPurga(pool, outra, configPurga().timeoutS, log, false),
      );
      registrar(r, (l) => log(`${l} (empresa ${outra})`));
    } catch (e) {
      log(`[iris-previa-purga] ${outra}: erro inesperado: ${msg(e)}`);
    }
  }
}

/**
 * Liga SE `IRIS_PREVIA_PURGA_AGENDADA=true`. Devolve `true` quando ligou. Cada passada só começa depois que a anterior
 * termina (`setTimeout` encadeado); o timer não segura o processo vivo.
 */
export function iniciarPurgaAgendada(
  pool: Pick<Pool, "connect">,
  schema: string,
  log: (linha: string) => void = (l) => console.log(l),
  atrasoInicialMin: number = ATRASO_INICIAL_MIN,
  /** As outras empresas a purgar neste ciclo (liberadas e preparadas); lida a cada ciclo. Ausente = só `schema`. */
  outrasEmpresas?: () => Promise<string[]>,
): boolean {
  const cfg = configPurga();
  if (!cfg.ligado || temporizador || agendado) return false;
  if (!SCHEMA_VALIDO.test(schema)) {
    log("[iris-previa-purga] schema inválido - purga NÃO ligada");
    return false;
  }
  agendado = true;
  log(
    `[iris-previa-purga] LIGADA: schema=${schema}, a cada ${cfg.intervaloMin} min (primeira em ${atrasoInicialMin} min)`,
  );
  const agendar = (apos: number): void => {
    temporizador = setTimeout(() => {
      passadaDoCiclo(pool, schema, log, outrasEmpresas)
        .catch((e) => log(`[iris-previa-purga] erro inesperado: ${msg(e)}`))
        .finally(() => {
          if (agendado) agendar(configPurga().intervaloMin);
        });
    }, apos * 60_000);
    temporizador.unref();
  };
  agendar(atrasoInicialMin);
  return true;
}

/** Para a purga (desligamento do servidor e testes). */
export function pararPurgaAgendada(): void {
  if (temporizador) clearTimeout(temporizador);
  temporizador = null;
  agendado = false;
}

/** Só para teste: zera o estado do módulo. */
export function _zerarPurgaParaTeste(): void {
  pararPurgaAgendada();
  emAndamento.clear();
}

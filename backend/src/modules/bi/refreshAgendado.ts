/**
 * REFRESH AGENDADO DOS RESUMOS DO BI (VR-6 da virada da R.O, 24/11/2026).
 *
 * Hoje quem atualiza `mv_vendas_pedido` e `mv_vendas_pedido_grupo` é o programa de cópia (`dados/sync_softhamdev_full.js`,
 * `RESUMOS_BI`/`refreshResumosBI`). Depois da virada o sync PARA — e sem isto o painel congela. Esta rotina faz EXATAMENTE
 * o mesmo, na mesma ordem (lista fechada, a de `RESUMOS_CARIMBADOS`):
 *   1. `REFRESH MATERIALIZED VIEW CONCURRENTLY <schema>.<mv>` — o BI segue lendo a foto anterior durante o refresh;
 *   2. `COMMENT ON MATERIALIZED VIEW` com o carimbo `bi_refresh=<ISO UTC>;linhas=<n>` (o INÍCIO do refresh), que o
 *      cabeçalho do BI lê (`carimbo.ts`).
 * Se a MV não existe naquele schema, registra AUSENTE e segue (igual ao sync).
 *
 * Guardas: DESLIGADO por padrão (`BI_REFRESH_AGENDADO=true` liga); intervalo configurável; trava (em memória + advisory
 * lock no banco: nunca duas passadas, nem de dois processos); `statement_timeout` e `lock_timeout`; uma conexão curta
 * (destruída no fim, o que também solta lock e SET de sessão); uma falha vira log e a próxima passada tenta de novo —
 * NUNCA derruba o servidor. Só faz `REFRESH`/`COMMENT` das MVs da lista; nada vindo de requisição entra no SQL.
 *
 * VÁRIAS EMPRESAS (`tenant-por-cnpj`): além da empresa do servidor, cada passada atualiza as MVs de cada empresa que tem `bi`
 * liberado em `TENANT_MODULOS_LIBERADOS` E preparado no banco (`empresasComBiParaRefresh`, lido a cada ciclo). Uma empresa por vez,
 * cada uma com a sua trava (em memória e advisory lock com chave por empresa); a falha de uma não pula as outras. A da empresa
 * do servidor segue idêntica à de antes (mesma chave de lock, mesmo SQL).
 */
import type { Pool, PoolClient } from "pg";
import {
  RESUMOS_CARIMBADOS,
  type ResumoCarimbado,
} from "./motor/chart/carimbo";
import { SCHEMA_VALIDO } from "./motor/chart/sql";
import { comTenant } from "../../config/tenantContexto";

/** Lista FECHADA, na ordem do sync. Só este módulo decide o que se atualiza. */
export const MVS_DO_REFRESH: readonly ResumoCarimbado[] = RESUMOS_CARIMBADOS;

/** Chave do advisory lock (constante no código; mesmo valor em todo processo do V2). */
export const CHAVE_LOCK_REFRESH_BI = 7_204_001;

export const INTERVALO_PADRAO_MIN = 15;
export const TIMEOUT_PADRAO_S = 120;
const LOCK_TIMEOUT_MS = 5_000;

export interface ConfigRefresh {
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

/** Lido a cada chamada (não congelado no import): só `"true"` liga; número fora da faixa cai no padrão. */
export function configRefresh(): ConfigRefresh {
  return {
    ligado: process.env["BI_REFRESH_AGENDADO"] === "true",
    intervaloMin: inteiroEntre(
      process.env["BI_REFRESH_INTERVALO_MIN"],
      1,
      1440,
      INTERVALO_PADRAO_MIN,
    ),
    timeoutS: inteiroEntre(
      process.env["BI_REFRESH_TIMEOUT_S"],
      5,
      3600,
      TIMEOUT_PADRAO_S,
    ),
  };
}

export type ResultadoMv =
  | { mv: string; estado: "ok"; ms: number; linhas: number }
  | { mv: string; estado: "ausente"; ms: number }
  | { mv: string; estado: "falhou"; ms: number; erro: string };

export interface ResultadoPassada {
  estado: "ok" | "falhou" | "ocupada" | "erro-de-conexao";
  ms: number;
  mvs: ResultadoMv[];
}

export interface EstadoDaEmpresa {
  schema: string;
  em: string;
  estado: ResultadoPassada["estado"];
  falhasSeguidas: number;
  /** Última passada que terminou `ok` (ISO); `null` = nunca. */
  okEm: string | null;
}

export interface EstadoRefresh {
  ligado: boolean;
  schema: string | null;
  intervaloMin: number | null;
  rodando: boolean;
  ultima: { em: string; resultado: ResultadoPassada } | null;
  falhasSeguidas: number;
  /** As outras empresas atendidas (vazio se só a do servidor). */
  empresas: EstadoDaEmpresa[];
}

const emAndamento = new Set<string>(); // schemas com passada em curso (a trava em memória é por empresa)
const outras = new Map<string, EstadoDaEmpresa>();
let ultima: EstadoRefresh["ultima"] = null;
let falhasSeguidas = 0;
let agendado: { schema: string; intervaloMin: number } | null = null;
let temporizador: NodeJS.Timeout | null = null;

/** Para o `/health` e para o teste. */
/**
 * Resumo das OUTRAS empresas para o /health (público): SÓ contagens, sem nome de empresa e sem texto de erro.
 * `ultimoSucessoHaS` = idade, em segundos, do sucesso mais antigo entre as empresas já atendidas com sucesso (`null` = nenhum).
 */
export function resumoDasOutrasEmpresas(agora: number = Date.now()): {
  atendidas: number;
  comFalha: number;
  semSucessoAinda: number;
  ultimoSucessoHaS: number | null;
} {
  const lista = [...outras.values()];
  const idades = lista
    .map((e) => (e.okEm ? Math.max(0, agora - Date.parse(e.okEm)) : null))
    .filter((i): i is number => i !== null);
  return {
    atendidas: lista.length,
    comFalha: lista.filter((e) => e.falhasSeguidas > 0).length,
    semSucessoAinda: lista.filter((e) => e.okEm === null).length,
    ultimoSucessoHaS: idades.length
      ? Math.round(Math.max(...idades) / 1000)
      : null,
  };
}

export function estadoDoRefresh(): EstadoRefresh {
  return {
    ligado: agendado !== null,
    schema: agendado?.schema ?? null,
    intervaloMin: agendado?.intervaloMin ?? null,
    rodando: emAndamento.size > 0,
    ultima,
    falhasSeguidas,
    empresas: [...outras.values()],
  };
}

const msg = (e: unknown): string =>
  (e instanceof Error ? e.message : String(e)).slice(0, 200);

// Comentário NO LOAD BALANCE: o Pgpool do cluster balanceia SELECT para réplica; o lock e a conferência têm de ir ao primário.
const PRIMARIO = "/*NO LOAD BALANCE*/ ";

/**
 * UMA passada. Recebe o pool (injetável nos testes), nunca lança. Fora do `schema` válido não toca em nada.
 */
export async function executarPassada(
  pool: Pick<Pool, "connect">,
  schema: string,
  timeoutS: number = TIMEOUT_PADRAO_S,
  log: (linha: string) => void = (l) => console.log(l),
  /** `false` só para as outras empresas (o ciclo passa): trava própria. A empresa do servidor usa a trava de sempre. */
  daEmpresaDoServidor = true,
): Promise<ResultadoPassada> {
  const t0 = Date.now();
  if (!SCHEMA_VALIDO.test(schema)) {
    return { estado: "erro-de-conexao", ms: 0, mvs: [] };
  }
  if (emAndamento.has(schema)) {
    log("[bi-refresh] passada anterior ainda em andamento - pulada");
    return { estado: "ocupada", ms: 0, mvs: [] };
  }
  emAndamento.add(schema);
  const mvs: ResultadoMv[] = [];
  let cli: PoolClient | null = null;
  try {
    cli = await pool.connect();
    /* Empresa do servidor: a trava de sempre. Outra empresa: trava própria (par de chaves), para que uma passada de uma não
       segure a das outras entre processos. */
    const trava = (
      daEmpresaDoServidor
        ? await cli.query(
            `${PRIMARIO}SELECT pg_try_advisory_lock($1::bigint) AS ok`,
            [CHAVE_LOCK_REFRESH_BI],
          )
        : await cli.query(
            `${PRIMARIO}SELECT pg_try_advisory_lock($1::int, hashtext($2::text)) AS ok`,
            [CHAVE_LOCK_REFRESH_BI, schema],
          )
    ).rows[0]?.ok;
    if (trava !== true) {
      log("[bi-refresh] outro processo está atualizando - pulada");
      return { estado: "ocupada", ms: Date.now() - t0, mvs };
    }
    await cli.query(`SET statement_timeout = ${timeoutS * 1000}`);
    await cli.query(`SET lock_timeout = ${LOCK_TIMEOUT_MS}`);
    for (const nome of MVS_DO_REFRESH) {
      const mv = `${schema}.${nome}`; // rótulo (log e resultado)
      /* Identificador entre aspas: o schema já passou pela lista branca; as aspas são a segunda camada. */
      const mvQ = `"${schema}"."${nome}"`;
      const t1 = Date.now();
      try {
        const existe = (
          await cli.query(`SELECT to_regclass($1::text) IS NOT NULL AS ok`, [
            mvQ,
          ])
        ).rows[0]?.ok;
        if (!existe) {
          mvs.push({ mv, estado: "ausente", ms: Date.now() - t1 });
          continue;
        }
        const inicio = new Date(); // o carimbo é o INÍCIO do refresh (como no sync)
        await cli.query(`REFRESH MATERIALIZED VIEW CONCURRENTLY ${mvQ}`);
        const linhas = Number(
          (await cli.query(`SELECT count(*)::bigint AS c FROM ${mvQ}`)).rows[0]
            ?.c,
        );
        const carimbo = `bi_refresh=${inicio.toISOString().replace(/\.\d{3}Z$/, "Z")};linhas=${linhas}`;
        await cli.query(`COMMENT ON MATERIALIZED VIEW ${mvQ} IS '${carimbo}'`);
        mvs.push({ mv, estado: "ok", ms: Date.now() - t1, linhas });
      } catch (e) {
        mvs.push({
          mv,
          estado: "falhou",
          ms: Date.now() - t1,
          erro: msg(e),
        });
      }
    }
    const falhou = mvs.some((m) => m.estado === "falhou");
    return { estado: falhou ? "falhou" : "ok", ms: Date.now() - t0, mvs };
  } catch (e) {
    mvs.push({ mv: "(conexão)", estado: "falhou", ms: 0, erro: msg(e) });
    return { estado: "erro-de-conexao", ms: Date.now() - t0, mvs };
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

function registrar(
  resultado: ResultadoPassada,
  log: (linha: string) => void,
): void {
  if (resultado.estado === "ocupada") return;
  ultima = { em: new Date().toISOString(), resultado };
  falhasSeguidas = resultado.estado === "ok" ? 0 : falhasSeguidas + 1;
  const partes = resultado.mvs.map((m) =>
    m.estado === "ok"
      ? `${m.mv} ok ${m.ms}ms (${m.linhas} linhas)`
      : m.estado === "ausente"
        ? `${m.mv} AUSENTE`
        : `${m.mv} FALHOU ${m.ms}ms: ${m.erro}`,
  );
  log(
    `[bi-refresh] ${resultado.estado} em ${resultado.ms}ms | ${partes.join(" | ")}`,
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
    await executarPassada(pool, schema, configRefresh().timeoutS, log),
    log,
  );
  if (!outrasEmpresas) return;
  let lista: string[] = [];
  try {
    lista = await outrasEmpresas();
  } catch (e) {
    log(`[bi-refresh] não consegui listar as outras empresas: ${msg(e)}`);
    return;
  }
  for (const outra of new Set(lista)) {
    if (outra === schema) continue; // a do servidor já passou
    if (!agendado) return; // desligaram no meio do ciclo
    try {
      /* O pool principal exige a empresa no contexto (a conexão fixa o search_path dela). */
      const r = await comTenant(outra, () =>
        executarPassada(pool, outra, configRefresh().timeoutS, log, false),
      );
      registrarOutra(outra, r, log);
    } catch (e) {
      log(`[bi-refresh] ${outra}: erro inesperado: ${msg(e)}`);
    }
  }
}

function registrarOutra(
  schema: string,
  resultado: ResultadoPassada,
  log: (linha: string) => void,
): void {
  if (resultado.estado === "ocupada") return;
  const antes = outras.get(schema)?.falhasSeguidas ?? 0;
  outras.set(schema, {
    schema,
    em: new Date().toISOString(),
    estado: resultado.estado,
    falhasSeguidas: resultado.estado === "ok" ? 0 : antes + 1,
    okEm:
      resultado.estado === "ok"
        ? new Date().toISOString()
        : (outras.get(schema)?.okEm ?? null),
  });
  const partes = resultado.mvs.map((m) =>
    m.estado === "ok"
      ? `${m.mv} ok ${m.ms}ms (${m.linhas} linhas)`
      : m.estado === "ausente"
        ? `${m.mv} AUSENTE`
        : `${m.mv} FALHOU ${m.ms}ms: ${m.erro}`,
  );
  log(
    `[bi-refresh] ${schema}: ${resultado.estado} em ${resultado.ms}ms | ${partes.join(" | ")}`,
  );
}

/**
 * Liga o agendador SE `BI_REFRESH_AGENDADO=true`. Devolve `true` quando ligou. Cada passada só começa depois que a
 * anterior termina (`setTimeout` encadeado, não `setInterval`); o timer não segura o processo vivo.
 */
export function iniciarRefreshAgendado(
  pool: Pick<Pool, "connect">,
  schema: string,
  log: (linha: string) => void = (l) => console.log(l),
  /** As outras empresas a atualizar neste ciclo (liberadas e preparadas); lida a cada ciclo. Ausente = só `schema`. */
  outrasEmpresas?: () => Promise<string[]>,
): boolean {
  const cfg = configRefresh();
  if (!cfg.ligado || temporizador || agendado) return false;
  if (!SCHEMA_VALIDO.test(schema)) {
    log("[bi-refresh] schema inválido - agendador NÃO ligado");
    return false;
  }
  agendado = { schema, intervaloMin: cfg.intervaloMin };
  log(
    `[bi-refresh] LIGADO: schema=${schema}, a cada ${cfg.intervaloMin} min, timeout ${cfg.timeoutS}s`,
  );
  const agendar = (): void => {
    temporizador = setTimeout(
      () => {
        // Relê a config a cada ciclo: desligar sem reiniciar não existe, mas timeout/intervalo acompanham o ambiente.
        passadaDoCiclo(pool, schema, log, outrasEmpresas)
          .catch((e) => log(`[bi-refresh] erro inesperado: ${msg(e)}`))
          .finally(() => {
            if (agendado) agendar();
          });
      },
      (agendado?.intervaloMin ?? cfg.intervaloMin) * 60_000,
    );
    temporizador.unref();
  };
  agendar();
  return true;
}

/** Para o agendador (desligamento do servidor e testes). */
export function pararRefreshAgendado(): void {
  if (temporizador) clearTimeout(temporizador);
  temporizador = null;
  agendado = null;
}

/** Só para teste: zera o estado do módulo. */
export function _zerarEstadoParaTeste(): void {
  pararRefreshAgendado();
  emAndamento.clear();
  outras.clear();
  ultima = null;
  falhasSeguidas = 0;
}

export { registrar as _registrarParaTeste };

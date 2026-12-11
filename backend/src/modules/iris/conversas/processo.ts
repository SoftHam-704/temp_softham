/**
 * MANUTENÇÃO AGENDADA DAS CONVERSAS GUARDADAS (F6b). Com `IRIS_CONVERSAS=true`, no boot e depois por intervalo:
 *
 *  1. `recuperarInterrompidos` — turno `em_andamento` há mais de 10 min vira `interrompido` (spec §3.7). Sem isso ele
 *     trava a conversa (`ux_iris_turno_em_andamento`) e impede a remoção da linha no prazo de 1 ano;
 *  2. `iris_conversa_purgar()` — a função do banco (D-07, emendada em 10/12/2026): 90 dias por PERGUNTA, o título sai
 *     com a primeira, a linha inteira em 1 ano sem pergunta nova.
 *
 * A ordem importa: primeiro destrava, depois apaga. Turno em andamento nunca é tocado pela purga, então purgar antes de
 * recuperar deixaria o mesmo turno preso por mais um ciclo.
 *
 * Mesmas guardas de `previas/purgaAgendada.ts`, pelo mesmo motivo: trava em memória + advisory lock no banco (nunca
 * duas passadas, nem de dois processos), `statement_timeout` e `lock_timeout`, uma conexão curta destruída no fim,
 * falha vira log e a próxima passada tenta de novo — o servidor NUNCA cai por causa disto.
 *
 * DESLIGADO (padrão) não agenda nada. `IRIS_CONVERSAS` é lido no boot: ligar o interruptor com o processo no ar só
 * passa a valer no próximo restart, e isso está de propósito — não se começa a apagar dado por variável de ambiente
 * que apareceu no meio da madrugada.
 *
 * VÁRIAS EMPRESAS (`tenant-por-cnpj`): além da empresa do servidor, cada passada cobre cada empresa com `iris` liberada E
 * preparada (`empresasComIrisPreparada`, lido a cada ciclo; as tabelas das conversas fazem parte do preparo). Uma por vez, cada
 * uma com a sua trava (em memória e advisory lock de par de chaves por empresa); a falha de uma não pula as outras. A da
 * empresa do servidor segue idêntica à de antes.
 */
import type { PoolClient } from "pg";
import { comTenant } from "../../../config/tenantContexto";
import { conversasLigado } from "./interruptor";
import { recuperarInterrompidos } from "./servico";
import type { PoolDeConversas } from "./tipos";

const SCHEMA_VALIDO = /^[a-z][a-z0-9_]{1,40}$/;

/** Chave do advisory lock (a purga das prévias usa 7_204_002, o refresh do BI 7_204_001). */
export const CHAVE_LOCK_CONVERSAS = 7_204_003;
/** De hora em hora: a recuperação existe para destravar conversa, não para varrer à toa. */
export const INTERVALO_PADRAO_MIN = 60;
/** No boot: a primeira passada é imediata (`setTimeout` 0), logo depois do `listen`. */
export const ATRASO_INICIAL_MIN = 0;
export const TIMEOUT_PADRAO_S = 60;
const LOCK_TIMEOUT_MS = 5_000;
// O Pgpool do cluster balanceia SELECT para réplica; as duas chamadas escrevem, então vão ao primário.
const PRIMARIO = "/*NO LOAD BALANCE*/ ";

export interface ConfigManutencao {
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

/** Lido a cada chamada. O `ligado` é o MESMO interruptor do caminho novo — uma variável, um significado. */
export function configManutencao(
  ambiente: NodeJS.ProcessEnv = process.env,
): ConfigManutencao {
  return {
    ligado: conversasLigado(ambiente),
    intervaloMin: inteiroEntre(
      ambiente["IRIS_CONVERSAS_INTERVALO_MIN"],
      5,
      10080,
      INTERVALO_PADRAO_MIN,
    ),
    timeoutS: inteiroEntre(
      ambiente["IRIS_CONVERSAS_TIMEOUT_S"],
      5,
      600,
      TIMEOUT_PADRAO_S,
    ),
  };
}

export interface ResultadoManutencao {
  estado: "ok" | "falhou" | "ocupada" | "erro-de-conexao";
  ms: number;
  interrompidos?: number;
  turnosPurgados?: number;
  titulosPurgados?: number;
  conversasApagadas?: number;
  erro?: string;
}

const emAndamento = new Set<string>(); // schemas com passada em curso (a trava em memória é por empresa)
let temporizador: NodeJS.Timeout | null = null;
let agendado = false;

const msg = (e: unknown): string =>
  (e instanceof Error ? e.message : String(e)).slice(0, 200);

/** UMA passada. Recebe o pool (injetável nos testes), nunca lança. Fora de schema válido não toca em nada. */
export async function executarManutencao(
  pool: PoolDeConversas,
  schema: string,
  timeoutS: number = TIMEOUT_PADRAO_S,
  log: (linha: string) => void = (l) => console.log(l),
  /** Só na passada do boot: o tempo de vida do processo. Turno mais velho que ele é órfão (§3.7, D-09). */
  idadeSegundos?: number,
  /** `false` só para as outras empresas (o ciclo passa): trava própria. A empresa do servidor usa a trava de sempre. */
  daEmpresaDoServidor = true,
): Promise<ResultadoManutencao> {
  const t0 = Date.now();
  if (!SCHEMA_VALIDO.test(schema)) {
    return { estado: "erro-de-conexao", ms: 0, erro: "schema inválido" };
  }
  if (emAndamento.has(schema)) {
    log("[iris-conversas] passada anterior ainda em andamento - pulada");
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
            [CHAVE_LOCK_CONVERSAS],
          )
        : await cli.query(
            `${PRIMARIO}SELECT pg_try_advisory_lock($1::int, hashtext($2::text)) AS ok`,
            [CHAVE_LOCK_CONVERSAS, schema],
          )
    ).rows[0]?.ok;
    if (trava !== true) {
      log("[iris-conversas] outro processo está na manutenção - pulada");
      return { estado: "ocupada", ms: Date.now() - t0 };
    }
    await cli.query(`SET statement_timeout = ${timeoutS * 1000}`);
    await cli.query(`SET lock_timeout = ${LOCK_TIMEOUT_MS}`);
    /* 1) destrava: turno preso vira `interrompido` (atualização condicionada ao estado, §3.7). */
    const { interrompidos } = await recuperarInterrompidos(
      pool,
      idadeSegundos === undefined ? {} : { idadeSegundos },
    );
    /* 2) apaga o que venceu. Função FIXA do banco: nada vindo de requisição entra neste SQL. */
    const r = (
      await cli.query(
        `${PRIMARIO}SELECT turnos_purgados, titulos_purgados, conversas_apagadas
           FROM "${schema}".iris_conversa_purgar()`,
      )
    ).rows[0] as
      | {
          turnos_purgados: string | number;
          titulos_purgados: string | number;
          conversas_apagadas: string | number;
        }
      | undefined;
    return {
      estado: "ok",
      ms: Date.now() - t0,
      interrompidos,
      turnosPurgados: Number(r?.turnos_purgados ?? 0),
      titulosPurgados: Number(r?.titulos_purgados ?? 0),
      conversasApagadas: Number(r?.conversas_apagadas ?? 0),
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

function registrar(r: ResultadoManutencao, log: (linha: string) => void): void {
  if (r.estado === "ocupada") return;
  log(
    r.estado === "ok"
      ? `[iris-conversas] ok em ${r.ms}ms: ${r.interrompidos} interrompido(s), ${r.turnosPurgados} turno(s) purgado(s), ${r.titulosPurgados} título(s), ${r.conversasApagadas} conversa(s) apagada(s)`
      : `[iris-conversas] ${r.estado} em ${r.ms}ms: ${r.erro ?? ""}`,
  );
}

/** O ciclo: a empresa do servidor primeiro (como sempre) e depois cada outra, uma por vez; a falha de uma não pula as demais. */
async function passadaDoCiclo(
  pool: PoolDeConversas,
  schema: string,
  log: (linha: string) => void,
  orfaos: number | undefined,
  outrasEmpresas?: () => Promise<string[]>,
): Promise<void> {
  registrar(
    await executarManutencao(
      pool,
      schema,
      configManutencao().timeoutS,
      log,
      orfaos,
    ),
    log,
  );
  if (!outrasEmpresas) return;
  let lista: string[] = [];
  try {
    lista = await outrasEmpresas();
  } catch (e) {
    log(`[iris-conversas] não consegui listar as outras empresas: ${msg(e)}`);
    return;
  }
  for (const outra of new Set(lista)) {
    if (outra === schema) continue; // a do servidor já passou
    if (!agendado) return; // desligaram no meio do ciclo
    try {
      /* O pool principal exige a empresa no contexto (a conexão fixa o search_path dela). */
      const r = await comTenant(outra, () =>
        executarManutencao(
          pool,
          outra,
          configManutencao().timeoutS,
          log,
          orfaos,
          false,
        ),
      );
      registrar(r, (l) => log(`${l} (empresa ${outra})`));
    } catch (e) {
      log(`[iris-conversas] ${outra}: erro inesperado: ${msg(e)}`);
    }
  }
}

/**
 * Liga SE `IRIS_CONVERSAS=true`. Devolve `true` quando ligou. Cada passada só começa depois que a anterior termina
 * (`setTimeout` encadeado); o timer não segura o processo vivo.
 */
export function iniciarManutencaoDasConversas(
  pool: PoolDeConversas,
  schema: string,
  log: (linha: string) => void = (l) => console.log(l),
  atrasoInicialMin: number = ATRASO_INICIAL_MIN,
  /** As outras empresas a manter neste ciclo (liberadas e preparadas); lida a cada ciclo. Ausente = só `schema`. */
  outrasEmpresas?: () => Promise<string[]>,
): boolean {
  const cfg = configManutencao();
  if (!cfg.ligado || temporizador || agendado) return false;
  if (!SCHEMA_VALIDO.test(schema)) {
    log("[iris-conversas] schema inválido - manutenção NÃO ligada");
    return false;
  }
  agendado = true;
  log(
    `[iris-conversas] LIGADA: schema=${schema}, a cada ${cfg.intervaloMin} min (primeira em ${atrasoInicialMin} min)`,
  );
  let boot = true;
  const agendar = (apos: number): void => {
    temporizador = setTimeout(() => {
      const orfaos = boot ? Math.ceil(process.uptime()) : undefined;
      boot = false;
      passadaDoCiclo(pool, schema, log, orfaos, outrasEmpresas)
        .catch((e) => log(`[iris-conversas] erro inesperado: ${msg(e)}`))
        .finally(() => {
          if (agendado) agendar(configManutencao().intervaloMin);
        });
    }, apos * 60_000);
    temporizador.unref();
  };
  agendar(atrasoInicialMin);
  return true;
}

/** Para a manutenção (desligamento do servidor e testes). */
export function pararManutencaoDasConversas(): void {
  if (temporizador) clearTimeout(temporizador);
  temporizador = null;
  agendado = false;
}

/** Só para teste: zera o estado do módulo. */
export function _zerarManutencaoParaTeste(): void {
  pararManutencaoDasConversas();
  emAndamento.clear();
}

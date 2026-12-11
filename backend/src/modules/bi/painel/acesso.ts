/**
 * Acesso ao banco do BI dentro do RepOne V2 (F2 do war game "BI como janela MDI"). SÓ leitura.
 * Adaptado de `repone-bi/src/lib/dados/pg.server.ts`, com estas diferenças deliberadas:
 *  - POOL PRÓPRIO (nunca o pool do app): `application_name = 'repone-v2-bi'`, no máximo 4 conexões;
 *  - sem troca de papel na sessão (derruba a conexão atrás do pgpool): o login já é o papel de leitura;
 *  - SEMÁFORO por empresa (no máximo `max` consultas em voo por empresa; fila com teto, depois 503 em linguagem de produto);
 *  - GUARDA DE SUPERUSUÁRIO: o pool recusa iniciar se o login for superusuário (`pg_roles.rolsuper`), a menos que
 *    `BI_LAB_PERMITE_SUPERUSUARIO=1` (só local/lab);
 *  - NUNCA PENDURA: o pool tem `query_timeout`/`keepAlive`; a conferência do login, a espera na fila e cada consulta têm prazo
 *    (estourou: a vaga volta, a conexão é descartada e o pool pendurado é derrubado para ser recriado);
 *  - a guarda de superusuário é REVALIDADA a cada 5 min (e antes de reutilizar pool com mais de 5 min);
 *  - o schema é SEMPRE o validado por regex que o chamador passa (as rotas passam o schema da empresa do token/contexto, `schemaAtual()`; nunca do request).
 *
 * Modos (`BI_DB_MODO`):
 *  - ausente (lab): login `BI_DB_USER`/`BI_DB_PASSWORD`;
 *  - `login-por-tenant` (produção): login `repone_bi_<schema>`, senha em `BI_DB_SENHA__<SCHEMA_EM_MAIUSCULAS>`.
 * Os modos valem SÓ para a empresa do servidor (`TENANT_SCHEMA`). Qualquer OUTRA empresa usa sempre o login `repone_bi_<schema>`,
 * com a senha de `BI_DB_SENHA__<SCHEMA>` se existir, senão derivada de `BI_ROLE_SECRET` (ver `senhaDoPapel.ts`); sem nenhuma das
 * duas, o BI dela fica fechado.
 * Env comum: BI_DB_HOST, BI_DB_PORT, BI_DB_NAME, BI_DB_SSL, BI_DB_POOL_MAX (1 a 4), BI_FILA_MAX, BI_USAR_RESUMOS.
 * Nada de segredo é impresso; o usuário recebe mensagem genérica, o detalhe (só código e texto sem valores) vai ao log.
 */
import pg from "pg";

import { NOME_DA_FONTE, type FonteDeResumo } from "../motor/chart/fonte-vendas";
import { ErroDeConsulta, type Linha } from "../motor/consulta";
import { lerEnv } from "../motor/lerEnv";
import { ehTenantDoServidor } from "../../../config/tenant";
import { derivarSenhaDoPapelBi } from "../senhaDoPapel";
import {
  fecharAoDesligar,
  OCIOSA_DEVOLVE_MS,
  SEM_TRANSACAO_ESQUECIDA,
} from "../../../config/pgpool";

// A MESMA classe do motor (reexportada, não copiada): `equipe.server` testa `instanceof ErroDeConsulta`.
export { ErroDeConsulta };
export type { Linha };

export const SCHEMA_VALIDO = /^[a-z][a-z0-9_]{1,40}$/;
export const TIMEOUT_DA_CONSULTA = "15s";
export const TIMEOUT_DE_TRAVA = "2s";
export const PREFIXO_DO_LOGIN = "repone_bi_";
export const APPLICATION_NAME = "repone-v2-bi";
export const MSG_INDISPONIVEL = "Não consegui consultar os dados agora.";
export const MSG_BI_INDISPONIVEL = "BI indisponível";
export const MSG_OCUPADO = "O BI está ocupado; tente em instantes.";

export const fonteConfigurada = (): boolean => !!lerEnv("BI_DB_HOST");

export type ModoDeConexao = "papel-compartilhado" | "login-por-tenant";

/** `BI_DB_MODO`: ausente = login único (lab); valor desconhecido FALHA FECHADO. */
export function modoDeConexao(): ModoDeConexao {
  const v = (lerEnv("BI_DB_MODO") ?? "").toLowerCase();
  if (v === "" || v === "papel-compartilhado") return "papel-compartilhado";
  if (v === "login-por-tenant") return "login-por-tenant";
  throw new ErroDeConsulta(MSG_BI_INDISPONIVEL, "config");
}

export function usuarioDoTenant(schema: string): string {
  if (typeof schema !== "string" || !SCHEMA_VALIDO.test(schema))
    throw new ErroDeConsulta(MSG_INDISPONIVEL, "schema");
  return `${PREFIXO_DO_LOGIN}${schema}`;
}
export const nomeDaSenhaDoTenant = (schema: string): string =>
  `BI_DB_SENHA__${schema.toUpperCase()}`;

function inteiroEntre(
  nome: string,
  min: number,
  max: number,
  padrao: number,
): number {
  const v = Number(lerEnv(nome));
  return Number.isInteger(v) && v >= min && v <= max ? v : padrao;
}
/** Conexões do pool do BI: 1 a 4 (padrão 4). */
export const tamanhoDoPool = (): number =>
  inteiroEntre("BI_DB_POOL_MAX", 1, 4, 4);
const tetoDaFila = (): number => inteiroEntre("BI_FILA_MAX", 1, 500, 60);
/** Quanto uma consulta espera por vaga antes do 503 "ocupado" (padrão 10 s). */
export const prazoDaFila = (): number =>
  inteiroEntre("BI_FILA_PRAZO_MS", 50, 60_000, 10_000);
/** Teto de uma consulta inteira (conexão + comandos): acima do statement_timeout de 15 s; estourou, a conexão é descartada. */
export const prazoDaConsulta = (): number =>
  inteiroEntre("BI_CONSULTA_PRAZO_MS", 50, 120_000, 25_000);
/** Prazo da conferência do login (a consulta ao catálogo). */
export const prazoDaConferencia = (): number =>
  inteiroEntre("BI_CONFERENCIA_PRAZO_MS", 50, 60_000, 10_000);
/** De quanto em quanto tempo a guarda de superusuário é conferida de novo. */
export const REVALIDACAO_MS = 5 * 60_000;

/** Rejeita com o erro dado se `p` não resolver no prazo (o timer sempre é desarmado). */
function comPrazo<T>(p: Promise<T>, ms: number, erro: () => Error): Promise<T> {
  let t: ReturnType<typeof setTimeout> | undefined;
  const limite = new Promise<never>((_, rej) => {
    t = setTimeout(() => rej(erro()), ms);
  });
  return Promise.race([p, limite]).finally(() => clearTimeout(t));
}
const ehPrazo = (e: unknown): boolean =>
  e instanceof ErroDeConsulta && e.codigoPg === "PRAZO";

// ---- semáforo ----
class Semaforo {
  private emUso = 0;
  private pico = 0;
  private fila: Array<() => void> = [];
  constructor(
    private readonly max: () => number,
    private readonly teto: () => number,
  ) {}
  async pegar(prazoMs: number): Promise<void> {
    if (this.emUso < this.max()) {
      this.emUso++;
      this.pico = Math.max(this.pico, this.emUso);
      return;
    }
    if (this.fila.length >= this.teto())
      throw new ErroDeConsulta(MSG_OCUPADO, "limite");
    await new Promise<void>((ok, rej) => {
      const vez = () => {
        clearTimeout(t);
        ok();
      };
      // Esperou demais: sai da fila (nunca recebe a vaga depois) e responde "ocupado".
      const t = setTimeout(() => {
        const i = this.fila.indexOf(vez);
        if (i >= 0) this.fila.splice(i, 1);
        rej(new ErroDeConsulta(MSG_OCUPADO, "limite"));
      }, prazoMs);
      this.fila.push(vez);
    });
    this.pico = Math.max(this.pico, this.emUso);
  }
  soltar(): void {
    const prox = this.fila.shift();
    if (prox)
      prox(); // a vaga passa direto para o próximo (emUso não muda)
    else this.emUso--;
  }
  estado() {
    return { emUso: this.emUso, fila: this.fila.length, pico: this.pico };
  }
  zerarPico() {
    this.pico = this.emUso;
  }
}

/**
 * UM SEMÁFORO POR EMPRESA: cada empresa tem as próprias vagas e a própria fila (mesmos tetos de antes), então uma empresa com
 * fila cheia ou consulta pendurada não tira vaga nem enche a fila de outra. Para a empresa do servidor, nada muda.
 */
const semaforos = new Map<string, Semaforo>();
function semaforoDe(schema: string): Semaforo {
  let s = semaforos.get(schema);
  if (!s) {
    s = new Semaforo(tamanhoDoPool, tetoDaFila);
    semaforos.set(schema, s);
  }
  return s;
}

/** Fotografia do acesso (testes e diagnóstico): consultas em voo, fila e pico desde o último zero. Sem `schema`: soma das empresas. */
export const estadoDoAcesso = (schema?: string) => {
  const lista = schema ? [semaforos.get(schema)] : [...semaforos.values()];
  const t = { emUso: 0, fila: 0, pico: 0 };
  for (const s of lista) {
    const e = s?.estado();
    if (!e) continue;
    t.emUso += e.emUso;
    t.fila += e.fila;
    t.pico = Math.max(t.pico, e.pico);
  }
  return { ...t, poolMax: tamanhoDoPool() };
};
export const zerarPicoDoAcesso = () => {
  for (const s of semaforos.values()) s.zerarPico();
};

// ---- pool ----
interface Entrada {
  pool: pg.Pool;
  /** Resolve quando o login foi conferido (não superusuário); rejeita se recusado. */
  conferido: Promise<void>;
  /** Quando o login foi conferido pela última vez (revalidação a cada 5 min). */
  conferidoEm: number;
}
const pools = new Map<string, Entrada>();
const recusas = new Map<string, number>(); // schema -> até quando a recusa vale (evita martelar o banco)
const RECUSA_MS = 30_000;
let avisouSenha = new Set<string>();

function criarPool(usuario: string, senha: string | undefined): pg.Pool {
  const host = lerEnv("BI_DB_HOST");
  if (!host) throw new ErroDeConsulta(MSG_BI_INDISPONIVEL, "config");
  const ssl = (lerEnv("BI_DB_SSL") ?? "").toLowerCase();
  const novo = new pg.Pool({
    host,
    port: Number(lerEnv("BI_DB_PORT") ?? 5432),
    database: lerEnv("BI_DB_NAME"),
    user: usuario,
    password: senha,
    ssl:
      ssl === "verify"
        ? { rejectUnauthorized: true }
        : ["1", "true", "require"].includes(ssl)
          ? { rejectUnauthorized: false }
          : false,
    application_name: APPLICATION_NAME,
    max: tamanhoDoPool(),
    min: 0,
    idleTimeoutMillis: OCIOSA_DEVOLVE_MS,
    connectionTimeoutMillis: 10_000,
    options: SEM_TRANSACAO_ESQUECIDA,
    // Atrás do pgpool uma conexão pode ficar muda para sempre: o cliente desiste sozinho e o TCP é mantido vivo.
    query_timeout: prazoDaConsulta(),
    keepAlive: true,
    keepAliveInitialDelayMillis: 10_000,
  });
  novo.on("error", (e) =>
    console.error(
      "[bi] erro no pool:",
      (e as { code?: string }).code ?? e.name,
    ),
  );
  return novo;
}

/** Superusuário no login do BI só com a licença explícita do lab. */
async function conferirLogin(pool: pg.Pool): Promise<void> {
  const r = await comPrazo(
    pool.query("select rolsuper from pg_roles where rolname = current_user"),
    prazoDaConferencia(),
    () => new ErroDeConsulta(MSG_INDISPONIVEL, "banco", "PRAZO"),
  );
  const superusuario = r.rows[0]?.["rolsuper"] === true;
  if (superusuario && lerEnv("BI_LAB_PERMITE_SUPERUSUARIO") !== "1") {
    console.error(
      "[bi] RECUSADO: o login do BI é superusuário; use o papel de leitura próprio (BI_LAB_PERMITE_SUPERUSUARIO=1 só no lab).",
    );
    throw new ErroDeConsulta(MSG_BI_INDISPONIVEL, "config");
  }
}

function entradaDoSchema(schema: string): Entrada {
  const achada = pools.get(schema);
  if (achada) {
    // Pool com mais de 5 min sem conferência: confere de novo ANTES de reutilizar (pega ALTER ROLE … SUPERUSER pós-boot).
    if (Date.now() - achada.conferidoEm > REVALIDACAO_MS)
      conferir(schema, achada);
    return achada;
  }
  const ate = recusas.get(schema);
  if (ate && ate > Date.now())
    throw new ErroDeConsulta(MSG_BI_INDISPONIVEL, "config");
  let usuario: string | undefined;
  let senha: string | undefined;
  if (!ehTenantDoServidor(schema)) {
    // Outra empresa: SEMPRE o login próprio (nunca o compartilhado), seja qual for BI_DB_MODO. Senha explícita vence a derivada.
    usuario = usuarioDoTenant(schema);
    const variavel = nomeDaSenhaDoTenant(schema);
    senha =
      lerEnv(variavel) ??
      derivarSenhaDoPapelBi(lerEnv("BI_ROLE_SECRET"), schema) ??
      undefined;
    if (!senha) {
      if (!avisouSenha.has(schema)) {
        avisouSenha.add(schema);
        console.error(
          `[bi] BI fechado para ${schema}: sem ${variavel} e sem BI_ROLE_SECRET válido (32+ caracteres)`,
        );
      }
      throw new ErroDeConsulta(MSG_BI_INDISPONIVEL, "config");
    }
  } else if (modoDeConexao() === "login-por-tenant") {
    usuario = usuarioDoTenant(schema);
    const variavel = nomeDaSenhaDoTenant(schema);
    senha = lerEnv(variavel);
    if (!senha) {
      if (!avisouSenha.has(schema)) {
        avisouSenha.add(schema);
        console.error(
          `[bi] senha do papel de leitura ausente (variável ${variavel})`,
        );
      }
      throw new ErroDeConsulta(MSG_BI_INDISPONIVEL, "config");
    }
  } else {
    usuario = lerEnv("BI_DB_USER");
    senha = lerEnv("BI_DB_PASSWORD");
  }
  if (!lerEnv("BI_DB_HOST") || !usuario)
    throw new ErroDeConsulta(MSG_BI_INDISPONIVEL, "config");
  const pool = criarPool(usuario, senha);
  const e: Entrada = {
    pool,
    conferido: Promise.resolve(),
    conferidoEm: Date.now(),
  };
  pools.set(schema, e);
  conferir(schema, e);
  garantirRevalidacao();
  return e;
}

/** Descarta o pool do schema (se ainda for este) para que o próximo pedido crie outro. */
function derrubar(schema: string, e: Entrada): void {
  if (pools.get(schema) === e) pools.delete(schema);
  void e.pool.end().catch(() => {});
}

/** (Re)confere o login desta entrada. Recusado/falhou: derruba o pool; recusa vale 30 s, prazo estourado não (recria já). */
function conferir(schema: string, e: Entrada): void {
  e.conferidoEm = Date.now();
  const conferido = conferirLogin(e.pool);
  e.conferido = conferido;
  conferido.catch((erro) => {
    if (!ehPrazo(erro)) recusas.set(schema, Date.now() + RECUSA_MS);
    derrubar(schema, e);
  });
}

let relogio: ReturnType<typeof setInterval> | null = null;
function garantirRevalidacao(): void {
  if (relogio) return;
  relogio = setInterval(() => {
    for (const [schema, e] of pools) conferir(schema, e);
  }, REVALIDACAO_MS);
  relogio.unref?.();
}

/** Encerra os pools (testes e desligamento). */
export async function encerrar(): Promise<void> {
  const todos = [...pools.values()];
  if (relogio) clearInterval(relogio);
  relogio = null;
  pools.clear();
  semaforos.clear();
  recusas.clear();
  avisouSenha = new Set();
  await Promise.all(todos.map((e) => e.pool.end().catch(() => {})));
}
fecharAoDesligar(encerrar);

/** Diz se o acesso funciona (login conferido, banco responde). Nunca lança: a rota de capacidades usa. */
export async function acessoDisponivel(
  schema: string,
): Promise<
  { ok: true } | { ok: false; motivo: "config" | "banco" | "limite" | "schema" }
> {
  try {
    await consultar(schema, "select 1 as ok");
    return { ok: true };
  } catch (e) {
    return {
      ok: false,
      motivo: e instanceof ErroDeConsulta ? e.motivo : "banco",
    };
  }
}

// ---- consultas ----
/** O SQL equivalente sobre a view, para quando o resumo não está disponível. */
export interface AlternativaDeFonte {
  fonte: FonteDeResumo;
  sql: string;
}
export type FonteDosDados = "resumo" | "view";

const FALTA_DE_RESUMO = ["42P01", "42501"];
const TTL_DO_RESUMO_MS = 60_000;
const existencia = new Map<
  string,
  { ate: number; p: Promise<boolean | null> }
>();
const avisados = new Set<string>();

export const resumosLigados = (): boolean =>
  (lerEnv("BI_USAR_RESUMOS") ?? "") !== "0";

export function zerarCacheDeResumos(): void {
  existencia.clear();
  avisados.clear();
}

function avisarSemResumo(
  schema: string,
  fonte: FonteDeResumo,
  motivo: string,
): void {
  const chave = `${schema}|${fonte}`;
  if (avisados.has(chave)) return;
  avisados.add(chave);
  console.warn(
    `[bi] resumo ${NOME_DA_FONTE[fonte]} indisponível no schema ${schema} (${motivo}); lendo a view vw_vendas`,
  );
}

/**
 * `true`/`false` SÓ quando a sonda respondeu de fato (to_regclass). Erro, fila cheia ou prazo = `null`
 * ("não sei"): nada é guardado e quem chama NÃO deriva para a view.
 */
async function resumoExiste(
  schema: string,
  fonte: FonteDeResumo,
): Promise<boolean | null> {
  const chave = `${schema}|${fonte}`;
  const hit = existencia.get(chave);
  if (hit && hit.ate > Date.now()) return hit.p;
  const p = (async (): Promise<boolean | null> => {
    try {
      const r = await rodar(
        schema,
        `select to_regclass(quote_ident($1::text) || '.${NOME_DA_FONTE[fonte]}') is not null as existe`,
        [schema],
        [],
      );
      const ok = r[0]?.["existe"] === true;
      if (ok) avisados.delete(chave);
      return ok;
    } catch {
      return null;
    }
  })();
  existencia.set(chave, { ate: Date.now() + TTL_DO_RESUMO_MS, p });
  // Sonda sem resposta: não fica no cache (a próxima tenta de novo). Só tira se ainda for esta.
  void p.then((v) => {
    if (v === null && existencia.get(chave)?.p === p) existencia.delete(chave);
  });
  return p;
}

/** Executa UMA consulta e diz de onde vieram as linhas (resumo ou view). Ver o original no repone-bi. */
export async function consultarComFonte(
  schema: string,
  sql: string,
  params: unknown[] = [],
  fallback?: AlternativaDeFonte,
): Promise<{ linhas: Linha[]; fonte: FonteDosDados }> {
  if (!fallback)
    return { linhas: await rodar(schema, sql, params, []), fonte: "view" };
  if (!resumosLigados())
    return {
      linhas: await rodar(schema, fallback.sql, params, []),
      fonte: "view",
    };
  const existe = await resumoExiste(schema, fallback.fonte);
  // Não sei se existe (sonda falhou/lotada): erro honesto, sem cachear "não existe" e sem cair para a view mais lenta.
  if (existe === null) throw new ErroDeConsulta(MSG_OCUPADO, "limite");
  if (!existe) {
    avisarSemResumo(schema, fallback.fonte, "tabela não existe");
    return {
      linhas: await rodar(schema, fallback.sql, params, []),
      fonte: "view",
    };
  }
  try {
    return {
      linhas: await rodar(schema, sql, params, FALTA_DE_RESUMO),
      fonte: "resumo",
    };
  } catch (e) {
    if (
      !(e instanceof ErroDeConsulta) ||
      !FALTA_DE_RESUMO.includes(e.codigoPg ?? "")
    )
      throw e;
    existencia.set(`${schema}|${fallback.fonte}`, {
      ate: Date.now() + TTL_DO_RESUMO_MS,
      p: Promise.resolve(false),
    });
    avisarSemResumo(schema, fallback.fonte, `falhou: ${e.codigoPg}`);
    return {
      linhas: await rodar(schema, fallback.sql, params, []),
      fonte: "view",
    };
  }
}

export async function consultar(
  schema: string,
  sql: string,
  params: unknown[] = [],
  fallback?: AlternativaDeFonte,
): Promise<Linha[]> {
  return (await consultarComFonte(schema, sql, params, fallback)).linhas;
}

/** `semLog`: códigos do banco que o chamador trata sozinho. */
async function rodar(
  schema: string,
  sql: string,
  params: unknown[],
  semLog: string[],
): Promise<Linha[]> {
  if (typeof schema !== "string" || !SCHEMA_VALIDO.test(schema))
    throw new ErroDeConsulta(MSG_INDISPONIVEL, "schema");
  const entrada = entradaDoSchema(schema);
  const semaforo = semaforoDe(schema);
  await semaforo.pegar(prazoDaFila());
  let cliente: pg.PoolClient | null = null;
  let descartar = false;
  let encerrada = false; // o prazo estourou: nada que chegar depois pode ficar com a conexão
  let relogioDaConsulta: ReturnType<typeof setTimeout> | undefined;
  const trabalho = async (): Promise<Linha[]> => {
    await entrada.conferido;
    const c = await entrada.pool.connect();
    if (encerrada) {
      c.release(true);
      throw new ErroDeConsulta(MSG_INDISPONIVEL, "banco", "PRAZO");
    }
    cliente = c;
    await c.query("begin read only");
    await c.query(`set local statement_timeout = '${TIMEOUT_DA_CONSULTA}'`);
    await c.query(`set local lock_timeout = '${TIMEOUT_DE_TRAVA}'`);
    await c.query("set local search_path to pg_catalog");
    const r = await c.query({ text: sql, values: params });
    return r.rows as Linha[];
  };
  const limite = new Promise<never>((_, rej) => {
    relogioDaConsulta = setTimeout(() => {
      encerrada = true;
      descartar = true;
      rej(new ErroDeConsulta(MSG_INDISPONIVEL, "banco", "PRAZO"));
    }, prazoDaConsulta());
  });
  const trab = trabalho();
  trab.catch(() => {}); // se o prazo vencer primeiro, a falha tardia não vira rejeição solta
  try {
    return await Promise.race([trab, limite]);
  } catch (e) {
    // Prazo: o caminho do banco está mudo (pgpool pendurado). Derruba o pool deste schema para ser recriado.
    if (ehPrazo(e)) derrubar(schema, entrada);
    const err = e as { code?: string; message?: string };
    const semValores = String(err.message ?? "").replace(
      /"[^"]*"|'[^']*'/g,
      "…",
    );
    if (!(e instanceof ErroDeConsulta) && !semLog.includes(err.code ?? ""))
      console.error(
        `[bi] consulta falhou: ${err.code ?? "?"} ${semValores.slice(0, 160)}`,
      );
    if (e instanceof ErroDeConsulta) throw e;
    throw new ErroDeConsulta(MSG_INDISPONIVEL, "banco", err.code);
  } finally {
    clearTimeout(relogioDaConsulta);
    const c = cliente as pg.PoolClient | null;
    if (c) {
      if (!descartar) {
        try {
          await comPrazo(c.query("rollback"), 2_000, () => new Error("prazo"));
        } catch {
          descartar = true;
        }
      }
      c.release(descartar);
    }
    semaforo.soltar();
  }
}

/**
 * O POOL ÚNICO QUE RESPEITA A EMPRESA DO CONTEXTO (war game `tenant-por-cnpj`).
 *
 * Envolve `connect` e `query` do próprio pool, para que `withTransaction`, `db(req)`, o `pool` cru e quem recebe o pool
 * por parâmetro passem pela mesma porta. Fora do `on` nada muda no que vai ao banco.
 *
 * No `on`:
 *  - toda transação começa com `SET LOCAL search_path` (nunca SET + RESET);
 *  - consulta solta ganha a própria transação (`BEGIN` / `SET LOCAL` / consulta / `COMMIT`);
 *  - `BEGIN`/`COMMIT` do chamador continuam valendo; depois do `COMMIT` a consulta volta a ganhar transação própria;
 *  - sem empresa no contexto, ou com empresa diferente da de quem pegou a conexão, é ERRO (falha fechada);
 *  - conexão devolvida no meio de uma transação é destruída, nunca reaproveitada.
 */
import type { Pool, PoolClient } from "pg";
import { erroDeConexao } from "./erroDeConexao";
import { ErroSemTenant, modoTenant, SCHEMA_DE_TENANT } from "./tenant";
import { tenantDoContexto } from "./tenantContexto";

type Funcao = (...args: unknown[]) => any;

const ABRE = /^(begin|start\s+transaction)\b/i;
/* `ROLLBACK TO SAVEPOINT` não encerra a transação. */
const FECHA =
  /^(commit|end|abort|rollback(?!\s+(work\s+|transaction\s+)?to\b))\b/i;
const COMENTARIOS = /^(\s|\/\*[\s\S]*?\*\/|--[^\n]*\n)+/;

const textoDe = (consulta: unknown): string =>
  String(
    typeof consulta === "string"
      ? consulta
      : ((consulta as { text?: unknown } | null)?.text ?? ""),
  ).replace(COMENTARIOS, "");

/* `observar`: uma linha por lugar do código + consulta, sem parâmetros; teto para não encher o log. */
const TETO_DE_AVISOS = 300;
const avisados = new Set<string>();

function observar(oQue: string): void {
  if (tenantDoContexto()) return;
  const onde = (new Error().stack ?? "")
    .split("\n")
    .slice(3, 7)
    .map((l) => l.trim())
    .join(" < ");
  const chave = `${oQue}|${onde}`;
  if (avisados.size >= TETO_DE_AVISOS || avisados.has(chave)) return;
  avisados.add(chave);
  console.warn(
    `[tenant] sem empresa no contexto: ${oQue.slice(0, 120)} (${onde})`,
  );
}

function exigirTenant(): string {
  const s = tenantDoContexto();
  if (!s) throw new ErroSemTenant("nenhuma empresa fixada");
  if (!SCHEMA_DE_TENANT.test(s)) throw new ErroSemTenant("schema inválido");
  return s;
}

/** A conexão emprestada, presa à empresa de quem a pegou. */
function clienteDoTenant(cru: PoolClient, schema: string): PoolClient {
  const fixar = `SET LOCAL search_path = "${schema}", public`;
  const enviar = (...args: unknown[]): Promise<any> =>
    (cru.query as unknown as Funcao).apply(cru, args);
  let emTransacao = false;
  let quebrada = false;
  let devolvida = false;
  let pendentes = 0;
  /* Uma de cada vez: o estado da transação só vale se as consultas não se cruzarem. */
  let fila: Promise<unknown> = Promise.resolve();

  const desfazer = async () => {
    try {
      await enviar("ROLLBACK");
    } catch {
      quebrada = true;
    }
  };

  async function executar(args: unknown[]): Promise<any> {
    const texto = textoDe(args[0]);
    const abre = ABRE.test(texto);
    const fecha = FECHA.test(texto);
    if ((abre || fecha) && /;\s*\S/.test(texto)) {
      throw new ErroSemTenant("controle de transação junto de outro comando");
    }
    try {
      if (abre) {
        const r = await enviar(...args);
        emTransacao = true;
        try {
          await enviar(fixar);
        } catch (e) {
          await desfazer();
          emTransacao = false;
          throw e;
        }
        return r;
      }
      if (fecha) {
        try {
          return await enviar(...args);
        } finally {
          emTransacao = false;
        }
      }
      if (emTransacao) return await enviar(...args);
      await enviar("BEGIN");
      try {
        await enviar(fixar);
        const r = await enviar(...args);
        await enviar("COMMIT");
        return r;
      } catch (e) {
        await desfazer();
        throw e;
      }
    } catch (e) {
      if (erroDeConexao(e)) quebrada = true;
      throw e;
    }
  }

  const query = (...args: unknown[]): Promise<any> => {
    if (devolvida) {
      return Promise.reject(new ErroSemTenant("conexão já devolvida ao pool"));
    }
    if (tenantDoContexto() !== schema) {
      return Promise.reject(
        new ErroSemTenant("conexão usada fora da empresa que a pegou"),
      );
    }
    pendentes++;
    const r = fila.then(() => executar(args));
    fila = r.then(
      () => pendentes--,
      () => pendentes--,
    );
    return r;
  };

  const release = (destruir?: boolean | Error): void => {
    devolvida = true;
    cru.release(destruir || quebrada || emTransacao || pendentes > 0);
  };

  return new Proxy(cru, {
    get(alvo, p) {
      if (p === "query") return query;
      if (p === "release") return release;
      const v = Reflect.get(alvo, p, alvo);
      return typeof v === "function" ? v.bind(alvo) : v;
    },
  });
}

export function aplicarTenantNoPool(pool: Pool): void {
  const conectarCru = (pool.connect as unknown as Funcao).bind(pool);
  const consultarCru = (pool.query as unknown as Funcao).bind(pool);

  const emprestar = async (): Promise<PoolClient> => {
    const schema = exigirTenant(); // antes de ocupar uma conexão
    return clienteDoTenant(await conectarCru(), schema);
  };

  /* O `pool.query` do próprio `pg` chama `connect(callback)`: fora do `on` ele passa direto. */
  pool.connect = ((cb?: Funcao) => {
    const modo = modoTenant();
    if (modo !== "on") {
      if (modo === "observar" && !cb) observar("connect");
      return cb ? conectarCru(cb) : conectarCru();
    }
    if (cb) {
      cb(new ErroSemTenant("connect com callback não é suportado"));
      return;
    }
    return emprestar();
  }) as Pool["connect"];

  const consultarNoTenant = async (args: unknown[]): Promise<unknown> => {
    const cliente = await emprestar();
    try {
      return await (cliente.query as unknown as Funcao)(...args);
    } finally {
      cliente.release();
    }
  };

  pool.query = ((...args: unknown[]) => {
    const modo = modoTenant();
    if (modo !== "on") {
      if (modo === "observar") observar(textoDe(args[0]));
      return consultarCru(...args);
    }
    const cb =
      typeof args.at(-1) === "function" ? (args.pop() as Funcao) : null;
    const r = consultarNoTenant(args);
    if (!cb) return r;
    r.then(
      (v) => cb(undefined, v),
      (e) => cb(e),
    );
  }) as Pool["query"];
}

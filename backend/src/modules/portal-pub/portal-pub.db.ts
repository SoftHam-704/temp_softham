/**
 * ACESSO AO BANCO DA ROTA PÚBLICA. Uma única porta: transação SOMENTE LEITURA, `statement_timeout` curto, schema fixado
 * pelo SERVIDOR (`env.TENANT_SCHEMA`) com `set_config(..., is_local = true)` — vale só dentro da transação e some no
 * COMMIT/ROLLBACK, então NENHUMA conexão volta ao pool com `search_path` trocado (o defeito do V1, FT-PL-03). Nada que o
 * público manda entra no schema. Toda consulta passa pelo semáforo (no máximo 2 simultâneas do portal).
 *
 * F3: uma SEGUNDA porta, de GRAVAÇÃO, usada SÓ pelo envio da cotação (`emEscritaDoPortal`). Mesmo semáforo, mesmo
 * `statement_timeout`, mesmo schema por `set_config(..., true)`; e abre com `prepararTransacaoDeGravacao`, os MESMOS três
 * primeiros comandos da gravação do REP (lock_timeout, primário, ambiente). Quem chama já passou pela guarda de escrita.
 *
 * F6, 2º parecer (achado 1): uma TERCEIRA porta, a da TRIAGEM (`consultaDeTriagem`): UMA consulta avulsa (sem BEGIN, sem
 * `set_config`, sem COMMIT: 1 ida ao banco em vez de 4), só para perguntar se o link do token existe (e, quando a resposta
 * guardada venceu, se a ponte existe) ANTES de abrir a transação da leitura. Passa pela fila da triagem (1 por vez) E pelo
 * semáforo do portal (o público nunca passa de `MAX_CONSULTAS_SIMULTANEAS` conexões). O schema é o das conexões do pool (`-c
 * search_path=<TENANT_SCHEMA>,public`, fixado pelo servidor ao conectar); a consulta do link ainda confere `current_schema()`.
 */
import type { PoolClient } from "pg";
import { erroDeConexao, pool } from "../../config/db";
import { env } from "../../config/env";
import {
  prepararTransacaoDeGravacao,
  traduzirErroPg,
} from "../orders/pedido.service";
import { semaforoDaTriagem, semaforoDoPortal } from "./portal-pub.limites";

/** Consulta do portal que passa de 5 s é cortada pelo próprio banco. */
export const STATEMENT_TIMEOUT_MS = 5_000;

export function emLeituraDoPortal<T>(
  fn: (cx: PoolClient) => Promise<T>,
): Promise<T> {
  return naTransacaoDoPortal("BEGIN READ ONLY", fn);
}

/** A transação de GRAVAÇÃO do envio da cotação (F3). Erro do banco sai traduzido como na gravação do REP (nunca texto cru). */
export async function emEscritaDoPortal<T>(
  fn: (cx: PoolClient) => Promise<T>,
): Promise<T> {
  try {
    return await naTransacaoDoPortal("BEGIN", async (cx) => {
      await prepararTransacaoDeGravacao(cx);
      return fn(cx);
    });
  } catch (e) {
    throw traduzirErroPg(e);
  }
}

/** A porta da triagem (F6, 2º parecer, achado 1): consulta avulsa, fila da triagem + semáforo do portal, nada mais. */
export const consultaDeTriagem = {
  async query(
    sql: string,
    params: unknown[] = [],
  ): Promise<{ rows: Record<string, unknown>[] }> {
    await semaforoDaTriagem.adquirir();
    try {
      await semaforoDoPortal.adquirir();
      try {
        return await pool.query(sql, params);
      } finally {
        semaforoDoPortal.liberar();
      }
    } finally {
      semaforoDaTriagem.liberar();
    }
  },
};

async function naTransacaoDoPortal<T>(
  inicio: "BEGIN READ ONLY" | "BEGIN",
  fn: (cx: PoolClient) => Promise<T>,
): Promise<T> {
  await semaforoDoPortal.adquirir();
  let cx: PoolClient | undefined;
  let quebrada = false;
  try {
    cx = await pool.connect();
    await cx.query(inicio);
    await cx.query(
      `SELECT set_config('search_path', $1, true), set_config('statement_timeout', $2, true)`,
      [`${env.TENANT_SCHEMA},public`, String(STATEMENT_TIMEOUT_MS)],
    );
    const r = await fn(cx);
    await cx.query("COMMIT");
    return r;
  } catch (e) {
    quebrada = erroDeConexao(e);
    if (cx) {
      try {
        await cx.query("ROLLBACK");
      } catch {
        quebrada = true; // sessão morta: não volta ao pool
      }
    }
    throw e;
  } finally {
    cx?.release(quebrada);
    semaforoDoPortal.liberar();
  }
}

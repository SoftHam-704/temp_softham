/**
 * VIGIA DO V1 (VR-6, D-VR-03 c, 24/11/2026) — SÓ LEITURA, SÓ CONTAGEM.
 *
 * Depois do corte da R.O para o V2, ninguém deveria mais digitar pedido da R.O no V1. Esta rotina conta, no schema da R.O
 * do banco do V1, os pedidos com `ped_data >= corte` e avisa se houver algum. NUNCA devolve dado pessoal: só `qtd` e a
 * data mais recente. A conexão é aberta em `READ ONLY` e a consulta roda dentro de `BEGIN READ ONLY` (o servidor recusa
 * qualquer escrita). Desligada por padrão: o script `scripts/vigia-v1.ts` só age com `VIGIA_V1_ATIVO=true`.
 *
 * O núcleo (`contarPedidosDepoisDoCorte`) recebe um cliente qualquer com `query()`, para provar a lógica num schema de
 * teste sem tocar o banco do V1.
 */

/** Schema aceito: minúsculas, dígitos e `_`; o nome entra no SQL como identificador entre aspas, nunca texto livre. */
export const SCHEMA_DO_VIGIA = /^[a-z][a-z0-9_]{1,40}$/;
const DATA_ISO = /^\d{4}-\d{2}-\d{2}$/;

export interface ClienteSql {
  query(
    sql: string,
    params?: unknown[],
  ): Promise<{ rows: Array<Record<string, unknown>> }>;
}

export interface ResultadoDoVigia {
  /** Pedidos com `ped_data >= corte` no schema vigiado. */
  qtd: number;
  /** Data (AAAA-MM-DD) do pedido mais recente, ou `null` se não há. */
  maisRecente: string | null;
  corte: string;
  schema: string;
}

export function validarEntrada(schema: string, corte: string): void {
  if (!SCHEMA_DO_VIGIA.test(schema)) throw new Error("schema inválido");
  const t = new Date(`${corte}T00:00:00Z`);
  if (
    !DATA_ISO.test(corte) ||
    Number.isNaN(t.getTime()) ||
    t.toISOString().slice(0, 10) !== corte
  ) {
    throw new Error("corte inválido (use AAAA-MM-DD, data que existe)");
  }
}

/**
 * Conta os pedidos do V1 nascidos desde o corte. Roda em transação `READ ONLY` e a RECUSA se o servidor não confirmar
 * o modo somente-leitura (sem confiar só em quem abriu a conexão).
 */
export async function contarPedidosDepoisDoCorte(
  cli: ClienteSql,
  schema: string,
  corte: string,
): Promise<ResultadoDoVigia> {
  validarEntrada(schema, corte);
  await cli.query("BEGIN READ ONLY");
  try {
    const ro = (await cli.query("SHOW transaction_read_only")).rows[0]?.[
      "transaction_read_only"
    ];
    if (ro !== "on") throw new Error("a transação não ficou somente-leitura");
    await cli.query("SET LOCAL statement_timeout = 30000");
    const r = (
      await cli.query(
        `SELECT count(*)::bigint AS qtd, to_char(max(ped_data), 'YYYY-MM-DD') AS recente
           FROM "${schema}".pedidos WHERE ped_data >= $1::date`,
        [corte],
      )
    ).rows[0];
    return {
      qtd: Number(r?.["qtd"] ?? 0),
      maisRecente: (r?.["recente"] as string | null) ?? null,
      corte,
      schema,
    };
  } finally {
    await cli.query("ROLLBACK").catch(() => undefined);
  }
}

/**
 * rev. 2 (ensaio técnico do D-0, 30/11/2026): o critério por DATA dá alarme falso. Medido no V1 da R.O em 30/11: 3 pedidos
 * com `ped_data` no FUTURO (o mais adiantado em 06/01/2027, dentro da semana da virada) — pedido programado/adiantado é
 * digitado com data futura. Com `VIGIA_V1_CORTE=<D-0>` a 1ª rodada sairia 3 (ALERTA) e o runbook mandaria PARAR a abertura
 * sem ninguém ter digitado nada. O critério certo é o NÚMERO: depois do bloqueio, o gerador do V1 (`gen_pedidos_id`) não
 * anda, e nenhum pedido nasce com número acima do lido no passo 3 do runbook (`numeroBase`). Alerta = algum pedido com
 * número > base OU o gerador passou da base. Só contagem e números; mesma transação READ ONLY.
 */
export interface ResultadoPorNumero {
  qtd: number; // pedidos com número (sufixo numérico) > base
  maiorNumero: number | null; // o maior número acima da base (só número, sem dado pessoal)
  geradorAtual: number | null; // last_value de gen_pedidos_id (null = gerador ausente)
  base: number;
  schema: string;
}

export function validarBase(schema: string, base: number): void {
  if (!SCHEMA_DO_VIGIA.test(schema)) throw new Error("schema inválido");
  if (!Number.isSafeInteger(base) || base <= 0)
    throw new Error(
      "número base inválido (o last_value de gen_pedidos_id lido no passo 3)",
    );
}

export async function contarPedidosDepoisDoNumero(
  cli: ClienteSql,
  schema: string,
  base: number,
): Promise<ResultadoPorNumero> {
  validarBase(schema, base);
  await cli.query("BEGIN READ ONLY");
  try {
    const ro = (await cli.query("SHOW transaction_read_only")).rows[0]?.[
      "transaction_read_only"
    ];
    if (ro !== "on") throw new Error("a transação não ficou somente-leitura");
    await cli.query("SET LOCAL statement_timeout = 30000");
    const r = (
      await cli.query(
        `SELECT count(*)::bigint AS qtd, max(n)::bigint AS maior FROM (
           SELECT substring(ped_pedido FROM '([0-9]{6,})$')::bigint AS n FROM "${schema}".pedidos) z
          WHERE n > $1::bigint`,
        [base],
      )
    ).rows[0];
    const temGerador = (
      await cli.query(`SELECT to_regclass($1) IS NOT NULL AS tem`, [
        `"${schema}".gen_pedidos_id`,
      ])
    ).rows[0]?.["tem"];
    const g = temGerador
      ? (
          await cli.query(
            `SELECT last_value::bigint AS gen FROM "${schema}".gen_pedidos_id`,
          )
        ).rows[0]
      : undefined;
    return {
      qtd: Number(r?.["qtd"] ?? 0),
      maiorNumero: r?.["maior"] == null ? null : Number(r["maior"]),
      geradorAtual: g?.["gen"] == null ? null : Number(g["gen"]),
      base,
      schema,
    };
  } finally {
    await cli.query("ROLLBACK").catch(() => undefined);
  }
}

/** Alerta por número: pedido acima da base OU gerador do V1 andou. */
export const alertaPorNumero = (r: ResultadoPorNumero): boolean =>
  r.qtd > 0 || (r.geradorAtual !== null && r.geradorAtual > r.base);

export function linhaDoAvisoPorNumero(
  r: ResultadoPorNumero,
  agora: Date,
): string {
  const quando = agora.toISOString();
  return alertaPorNumero(r)
    ? `[vigia-v1] ${quando} ALERTA: ${r.qtd} pedido(s) no V1 (schema ${r.schema}) com número > ${r.base}${r.maiorNumero ? ` (maior ${r.maiorNumero})` : ""}; gerador do V1 em ${r.geradorAtual ?? "?"}. Alguém ainda digita no V1.`
    : `[vigia-v1] ${quando} ok: nenhum pedido no V1 (schema ${r.schema}) acima do número ${r.base}; gerador em ${r.geradorAtual ?? "?"} (não andou).`;
}

/** A linha que o script imprime (sem dado pessoal). */
export function linhaDoAviso(r: ResultadoDoVigia, agora: Date): string {
  const quando = agora.toISOString();
  return r.qtd > 0
    ? `[vigia-v1] ${quando} ALERTA: ${r.qtd} pedido(s) no V1 (schema ${r.schema}) com data >= ${r.corte}; o mais recente é de ${r.maisRecente}. Alguém ainda digita no V1.`
    : `[vigia-v1] ${quando} ok: nenhum pedido no V1 (schema ${r.schema}) com data >= ${r.corte}.`;
}

/**
 * A LISTA «Pedidos de Venda» (`GET /orders`): filtro de situação, ordenação e «A faturar» — os PEDAÇOS DE SQL, puros e
 * testáveis sem banco (raspa R2, item 9; V1 = modelo, só leitura).
 *
 * ── Situação (V1 `PedidosPage.tsx:1892-1902`, param `situacao` em `orders.controller.ts:260`) ───────────────────────────
 *  O V1 listava com `ped_situacao <> 'E'` SEMPRE (`orders.controller.ts:238`) e depois filtrava `= situacao`: o filtro
 *  «Excluído» voltava VAZIO (E nunca passa pelo `<> 'E'`) e não existia como restaurar. Aqui é ALLOWLIST (lição do Curador,
 *  27/07/2026: nunca «diferente de»): `Z` = tudo menos excluído; `E` = excluídos (`E` e `X`: os dois são «EXCLUÍDO»,
 *  `PedidosPage.tsx:190-206`); as demais = a letra. Valor fora da lista = 400 (antes virava `= 'lixo'` e a lista vinha vazia
 *  em silêncio). `U` (consolidado, D-31) aparece em «Todos» como sempre e não é filtro próprio.
 *
 * ── Ordenação ───────────────────────────────────────────────────────────────────────────────────────────────────────────
 *  O V1 ordenava NO NAVEGADOR sobre os 700 mais recentes (`PedidosPage.tsx:1651-1663`): «Maior valor» era o maior valor DOS
 *  700 MAIS RECENTES, não do período. No V2 o servidor ordena o período INTEIRO e só depois corta (`ORDER BY` antes do
 *  `LIMIT`). Desempate sempre por `ped_data` e `ped_numero` (o V1 só desempatava as duas ordens por data).
 *
 * ── Saldo a faturar e «A faturar» (V1 `src/modules/pedidos/utils/saldoPedido.ts:18-40` e
 *    `backend/src/shared/utils/faturamento-pedido-sql.ts`) ──────────────────────────────────────────────────────────────
 *  A conta é a MESMA do banco do V2 (`fn_pedido_faturamento`, `pedido.faturamento.ts`): líquido e Σ das notas em CENTAVOS
 *  inteiros (cada nota arredondada a 2 casas antes de somar, valor fora da faixa do `numeric(15,2)` conta 0) e o limiar de
 *  95% comparado em inteiros (`soma*100 >= 95*liquido`, líquido > 0). Aqui ela é refeita EM CONJUNTO (um JOIN agregado por
 *  pedido × indústria) porque a função do banco é por pedido e a lista precisa ordenar/filtrar o período inteiro; a prova de
 *  integração compara as duas contas pedido a pedido. O V1 compara em `double` (`fat >= liq * 0.95`): idêntico fora dos
 *  casos de borda de centavo, onde a conta inteira é a que está certa.
 *  - saldo: P sem nota = o líquido todo; com nota = 0 se atingiu o limiar, senão `líquido − faturado`; F com nota = idem;
 *    F SEM nota = 0 (um F sem nota lançada é só um tenant que marca F sem lançar a nota — `saldoPedido.ts:28-29`);
 *    qualquer outra situação = 0.
 *  - «A faturar» (`pendentes=1`): P sem nota, ou líquido <= 0, ou abaixo do limiar; F só COM nota, líquido > 0 e abaixo do
 *    limiar. O `L` do V1 (sinônimo legado de F) não existe no V2: venda é só P e F (`shared/situacaoPedido.ts`).
 *  - «saldo encerrado» (migration 118 do V1; no V2 desde a raspa R3b, `dados/PEDIDO-SALDO-ENCERRADO-APLICAR.sql`): pedido com
 *    encerramento ATIVO tem saldo 0 e NUNCA é «A faturar» (`faturamento-pedido-sql.ts:20,49`). Sem a tabela, nada muda.
 *  - dias parado (`saldoPedido.ts:34-40`): sem saldo = nulo; senão dias desde a ÚLTIMA nota (ou, sem nota, desde `ped_data`),
 *    contados até HOJE NO BRASIL, nunca negativos.
 *  Sem a tabela `fatura_ped` o V1 NÃO quebra a lista: o «A faturar» vira «só P» (`faturamento-pedido-sql.ts:33-35,67`). O V2
 *  faz o mesmo para o filtro e RECUSA (422) as ordenações por saldo/parado, que sem notas seriam um número inventado.
 */

/** Filtro de situação aceito. `Z` = todos (menos excluídos). */
export const SITUACOES_DO_FILTRO = [
  "Z",
  "P",
  "Q",
  "C",
  "A",
  "F",
  "G",
  "B",
  "D",
  "N",
  "J",
  "E",
] as const;

export type SituacaoDoFiltro = (typeof SITUACOES_DO_FILTRO)[number];

/** Entrada inválida (a lista responde 400). */
export class FiltroInvalido extends Error {}

/** `ped_situacao` literal por filtro. Tudo é constante do código: nada vem da entrada para dentro do SQL. */
const SQL_DA_SITUACAO: Record<Exclude<SituacaoDoFiltro, "Z">, string> = {
  P: "= 'P'",
  Q: "= 'Q'",
  C: "= 'C'",
  A: "IN ('A','CC')", // `CC` é o rótulo do V1 que GRAVA `A` (shared/situacaoPedido.ts); 0 linhas, entra por segurança
  F: "= 'F'",
  G: "= 'G'",
  B: "= 'B'",
  D: "= 'D'",
  N: "= 'N'",
  J: "= 'J'",
  E: "IN ('E','X')", // os dois são EXCLUÍDO (PedidosPage.tsx:190-206)
};

/** Predicado de situação da lista/estatística (`alias.ped_situacao …`). Vazio/ausente = `Z`. */
export function situacaoDoFiltro(valor: unknown, alias = "p"): string {
  const v = valor === undefined || valor === null ? "Z" : String(valor).trim();
  const chave = (v === "" ? "Z" : v.toUpperCase()) as SituacaoDoFiltro;
  if (!SITUACOES_DO_FILTRO.includes(chave)) {
    throw new FiltroInvalido(
      `"situacao" deve ser uma destas: ${SITUACOES_DO_FILTRO.join(", ")}.`,
    );
  }
  const col = `${alias}.ped_situacao`;
  return chave === "Z"
    ? `${col} NOT IN ('E','X')`
    : `${col} ${SQL_DA_SITUACAO[chave]}`;
}

/* ================================== ordenação ================================== */

export const ORDENS = [
  "recentes",
  "antigos",
  "valor-maior",
  "valor-menor",
  "saldo-maior",
  "parado-maior",
] as const;
export type OrdemDaLista = (typeof ORDENS)[number];

export function ordemDaLista(valor: unknown): OrdemDaLista {
  if (valor === undefined || valor === null || valor === "") return "recentes";
  const v = String(valor).trim();
  if (!(ORDENS as readonly string[]).includes(v)) {
    throw new FiltroInvalido(
      `"ordem" deve ser uma destas: ${ORDENS.join(", ")}.`,
    );
  }
  return v as OrdemDaLista;
}

/** A ordem precisa do faturamento (saldo/dias parado)? */
export const ordemUsaFaturamento = (o: OrdemDaLista): boolean =>
  o === "saldo-maior" || o === "parado-maior";

/** `ORDER BY` (sem a palavra) por ordem. Desempate final por data e número, os dois decrescentes (V1: mais recente primeiro). */
export function orderByDaLista(o: OrdemDaLista, alias = "p"): string {
  const d = `${alias}.ped_data`;
  const n = `${alias}.ped_numero`;
  const liq = `${alias}.ped_totliq`;
  switch (o) {
    case "recentes":
      return `${d} DESC, ${n} DESC`;
    case "antigos":
      return `${d} ASC, ${n} ASC`;
    case "valor-maior":
      return `${liq} DESC NULLS LAST, ${d} DESC, ${n} DESC`;
    case "valor-menor":
      return `${liq} ASC NULLS LAST, ${d} DESC, ${n} DESC`;
    case "saldo-maior":
      // V1 `compararPorSaldo`: maior saldo; empate = mais recente
      return `fat_saldo_cent DESC, ${d} DESC, ${n} DESC`;
    case "parado-maior":
      // V1 `compararPorParado`: sem saldo no fim; parado há mais tempo; empate = maior saldo, depois mais recente
      // (alias de saída só funciona SOZINHO no ORDER BY: por isso `NULLS LAST` e não `(x IS NULL)`)
      return `fat_dias_parado DESC NULLS LAST, fat_saldo_cent DESC, ${d} DESC, ${n} DESC`;
  }
}

/* ============================ faturamento (em conjunto) ============================ */

/** A faixa que o banco aceita como valor (`numeric(15,2)`); fora dela a nota/líquido conta 0 e vira «anômala» no banco. */
const FAIXA = "BETWEEN -9999999999999.99 AND 9999999999999.99";

/** Hoje no Brasil, em SQL (o servidor roda em UTC: `CURRENT_DATE` viraria o dia antes das 21h). */
export const HOJE_NO_BRASIL_SQL =
  "(now() AT TIME ZONE 'America/Sao_Paulo')::date";

export interface FaturamentoDaLista {
  /** colunas extras do SELECT (começa por vírgula) */
  select: string;
  /** JOIN agregado por pedido × indústria (e a coluna calculada do líquido em centavos) */
  join: string;
  /** predicado «A faturar», já entre parênteses (use com AND) */
  pendentes: string;
}

/**
 * Pedaços de SQL do faturamento para a lista, com a tabela de notas presente. `p` = alias de `pedidos`; o resultado define
 * `fat_saldo_cent` e `fat_dias_parado` (usados no ORDER BY) e as colunas de exibição.
 */
export function faturamentoDaLista(
  alias = "p",
  opcoes: { temEncerrado?: boolean } = {},
): FaturamentoDaLista {
  const enc = opcoes.temEncerrado === true;
  const liqCent = `(CASE WHEN COALESCE(${alias}.ped_totliq, 0) ${FAIXA}
                          THEN (round(COALESCE(${alias}.ped_totliq, 0)::numeric, 2) * 100)::bigint ELSE 0 END)`;
  const atinge = `(${liqCent} > 0 AND ft.soma_cent::numeric * 100 >= 95::numeric * ${liqCent})`;
  const saldo = `(CASE${
    enc
      ? `
        WHEN ${saldoEncerradoSQL(alias)} THEN 0`
      : ""
  }
        WHEN ${alias}.ped_situacao = 'P' AND ft.notas IS NULL THEN GREATEST(0, ${liqCent})
        WHEN ${alias}.ped_situacao IN ('P','F') AND ft.notas IS NOT NULL
             THEN (CASE WHEN ${atinge} THEN 0 ELSE GREATEST(0, ${liqCent} - ft.soma_cent) END)
        ELSE 0 END)`;
  const select = `,
        ${saldo}::bigint AS fat_saldo_cent,
        (CASE WHEN ${saldo} > 0
              THEN GREATEST(0, ${HOJE_NO_BRASIL_SQL} - COALESCE(ft.ultima, ${alias}.ped_data))::int END) AS fat_dias_parado${
                enc
                  ? `,
        ${saldoEncerradoSQL(alias)} AS ped_saldo_encerrado`
                  : ""
              }`;
  const join = `LEFT JOIN (
        SELECT fat_pedido AS fp, fat_industria AS fi, count(*)::int AS notas,
               COALESCE(sum(CASE WHEN fat_valorfat ${FAIXA}
                                 THEN (round(fat_valorfat::numeric, 2) * 100)::bigint END), 0)::bigint AS soma_cent,
               max(fat_datafat) AS ultima
          FROM fatura_ped GROUP BY fat_pedido, fat_industria
      ) ft ON ft.fp = ${alias}.ped_pedido AND ft.fi = ${alias}.ped_industria`;
  const pendentes = `(
        (${alias}.ped_situacao = 'P' AND (ft.notas IS NULL OR ${liqCent} <= 0 OR NOT ${atinge}))
        OR (${alias}.ped_situacao = 'F' AND ft.notas IS NOT NULL AND ${liqCent} > 0 AND NOT ${atinge})
      )${enc ? ` AND NOT ${saldoEncerradoSQL(alias)}` : ""}`;
  return { select, join, pendentes };
}

/** Raspa R3b: o pedido tem encerramento de saldo ATIVO (forma da 118 do V1). Só com a tabela presente. */
export const saldoEncerradoSQL = (alias = "p"): string =>
  `EXISTS (SELECT 1 FROM pedido_saldo_encerrado se
            WHERE se.ped_pedido = ${alias}.ped_pedido AND se.ped_industria = ${alias}.ped_industria AND se.reaberto_em IS NULL)`;

/** «A faturar» sem a tabela de notas: como o V1, só os pedidos em aberto (`P`) — e, com a tabela de encerramento, sem os encerrados. */
export const PENDENTES_SEM_TABELA = (
  alias = "p",
  temEncerrado = false,
): string =>
  `(${alias}.ped_situacao = 'P'${temEncerrado ? ` AND NOT ${saldoEncerradoSQL(alias)}` : ""})`;

/** `pendentes=1|true` na query. */
export function querPendentes(valor: unknown): boolean {
  return valor === "1" || valor === "true";
}

/* ============================== texto pronto da linha ============================== */

/** «1 dia», «12 dias», «hoje»; nulo = sem saldo (nada a exibir). A tela só mostra. */
export function textoParado(dias: number | null | undefined): string | null {
  if (dias === null || dias === undefined) return null;
  if (dias <= 0) return "parado desde hoje";
  return dias === 1 ? "parado há 1 dia" : `parado há ${dias} dias`;
}

/** Centavos inteiros (texto do bigint) → decimal com 2 casas, sem `number` (`"123456"` → `"1234.56"`). */
export function centavosEmDecimal(c: string | null | undefined): string | null {
  if (c === null || c === undefined || !/^-?\d+$/.test(c)) return null;
  const neg = c.startsWith("-");
  const d = (neg ? c.slice(1) : c).padStart(3, "0");
  return `${neg ? "-" : ""}${d.slice(0, -2)}.${d.slice(-2)}`;
}

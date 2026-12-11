/**
 * Validação de id ANTES de virar bind — pra não deixar o Postgres estourar cru
 * na cara do usuário.
 *
 * 🔴 RITO — achado ao provar o módulo `sellers` (2026-08-04): `vendedor_ind.vin_industria`
 * e `vendedor_reg.vin_regiao` são **`smallint`** (medição no banco), não `integer`.
 * Um id acima de 32767 vinha do path/body, ia direto pro bind, e o Postgres
 * respondia `22003 smallint out of range` — que virava **500 com erro cru**.
 * É a mesma classe de defeito do `for_nomered` corrigido em `suppliers`
 * (limite da coluna que o app não conhece): quem valida é a aplicação, com
 * mensagem em português; o banco é a última linha, não a primeira.
 *
 * Nota de projeto: no schema greenfield do V2 essas colunas deixam de ser
 * `smallint` (economia irrelevante hoje, teto baixo demais pra id) — enquanto
 * isso, o clone manda e a aplicação respeita o limite dele.
 */

/** Maior valor que cabe num `smallint` do Postgres. */
export const SMALLINT_MAX = 32767;

/**
 * Converte pra inteiro e garante que cabe num `smallint` positivo.
 * Devolve `null` quando não é número, é <= 0, ou estoura o limite da coluna —
 * o chamador responde **400** com mensagem amigável (nunca deixa chegar no banco).
 */
export function parseIdSmallint(valor: unknown): number | null {
  const n = Number.parseInt(String(valor), 10);
  if (!Number.isFinite(n) || n <= 0 || n > SMALLINT_MAX) return null;
  return n;
}

/**
 * Correção nº7 da missão "5 catálogos" (2026-08-03): id de rota/body que não
 * é número, ou é <= 0, deixava o Postgres estourar cru (`invalid input syntax
 * for type integer`, 500). As 6 tabelas medidas (`setores`, `regioes`,
 * `cidades_regioes`, `grupos`, `grupo_desc`, `transportadora`) usam `integer`
 * pras PKs/FKs — não `smallint` como em `vendedor_ind`/`vendedor_reg`
 * (`parseIdSmallint` acima) — então aqui só valida que é inteiro positivo,
 * sem o teto de 32767. Devolve `null` pro chamador responder 400 amigável.
 */
export function parseIdPositivo(valor: unknown): number | null {
  const n = Number.parseInt(String(valor), 10);
  if (!Number.isFinite(n) || n <= 0) return null;
  return n;
}

/**
 * `:industria` de path/query, com o fallback legado "id:nome" (dropdown antigo
 * que concatenava rótulo — não visto em uso na V2, mas mantido defensivo/inofensivo).
 *
 * Extraído pra cá (2026-08-05, missão `price-tables`) — era uma função privada
 * idêntica em `products.controller.ts` (R-4 daquele módulo); reaparece aqui
 * porque `price-tables` tem O MESMO parâmetro `:industria` em quase toda rota.
 * 2ª ocorrência = correção obrigatória da casa ("código duplicado: helper em
 * shared/ na 1ª ocorrência", CLAUDE.md) — `products.controller.ts` foi
 * atualizado pra importar daqui em vez de manter a cópia privada.
 */
export function parseIndustriaParam(valor: unknown): number | null {
  const s = String(valor ?? "");
  const raw = s.includes(":") ? s.split(":")[0] : s;
  return parseIdPositivo(raw);
}

/**
 * `montarSet` — o helper da lei "EM BRANCO PRESERVA" (CLAUDE.md, Hamilton
 * 2026-07-05, regra nº6): no EDIT, campo NÃO informado no body não é tocado —
 * o sistema nunca sobrescreve valor existente com vazio/null por OMISSÃO.
 * Apagar de verdade é ação EXPLÍCITA (valor `0`/`''`/`false`, ou `null` nas
 * colunas documentadas como null-válido pelo chamador).
 *
 * Nasceu na Fase 3 (módulo `clients`) porque o V1 tinha o defeito nº3 do
 * catálogo da casa (validador frouxo com `0`) combinado com upsert parcial:
 * `d.cli_desc1 || 0` no upsert de `cli_ind` fazia um PATCH parcial ZERAR a
 * cascata de desconto em silêncio — é dinheiro. Ver `modules/clients/clients.controller.ts`
 * (R-2 do Rito) pros 3 lugares que usam este helper.
 *
 * REGRAS:
 *  - chave AUSENTE do body (hasOwnProperty falso)              → NÃO entra no SET.
 *  - chave presente com `0` / `''` / `false`                    → ENTRA no SET (zerar é legítimo).
 *  - chave presente com `undefined`/`null`                      → NÃO entra no SET,
 *    EXCETO se a coluna estiver em `colunasComNulo` (o chamador documenta
 *    ali quais colunas aceitam `null` explícito como valor — ex.:
 *    `cli_transportadora=null` = "sem transportadora").
 *  - nome de coluna SEMPRE vem da allowlist `colunasPermitidas` passada pelo
 *    chamador — NUNCA do body. Body só fornece o VALOR; o NOME da coluna que
 *    vai pro SQL é sempre um literal do array allowlist. Isso é o que torna
 *    a função imune a injeção por nome de coluna (um body malicioso do tipo
 *    `{"; DROP TABLE clientes; --": 1}` nunca aparece no SQL, porque só
 *    colunas do allowlist geram fragmento).
 */

export interface MontarSetOpts {
  /**
   * Colunas onde `null` explícito é um valor válido (documentar o motivo no
   * call-site: normalmente "limpar um vínculo/campo opcional"). Fora dessa
   * lista, `null`/`undefined` são tratados como "campo não veio".
   */
  colunasComNulo?: readonly string[];
  /** Índice inicial dos binds $N (default 1) — para concatenar com params que já existem antes do SET. */
  startIndex?: number;
  /**
   * Colunas NUMÉRICAS (integer/numeric/double). Nelas, `''` vira `null` em vez
   * de ir cru pro Postgres.
   *
   * ── Por que isto existe (Hamilton, 2026-08-28) ─────────────────────────
   * Salvar a ficha de Indústria dava **500**, e o log do servidor mostrava:
   *   `invalid input syntax for type integer: ""`
   *
   * O front manda `''` quando o REP APAGA um campo numérico (código do rep,
   * % de comissão, pedido mínimo, os 10 descontos). Para uma coluna `text`,
   * `''` é um valor legítimo — a regra "zerar é legítimo" vale. Para uma
   * coluna numérica, `''` não é zero: é erro de tipo, e o Postgres derruba a
   * transação inteira.
   *
   * `null` é a leitura certa de "o REP esvaziou o campo": ausência de valor,
   * não o número zero (que aqui significaria comissão 0% — outra coisa).
   *
   * O chamador declara quais são as numéricas. Sem esta lista o
   * comportamento é o de antes, então nenhum módulo quebra por omissão.
   */
  colunasNumericas?: readonly string[];
}

export interface MontarSetResult {
  /** Fragmento `col1=$1, col2=$2` pronto pra colar num UPDATE — vazio quando `tocou` é false. */
  setSql: string;
  /** Binds na MESMA ordem das colunas do `setSql`. */
  params: unknown[];
  /** `true` se ao menos uma coluna entrou no SET. Quando `false`, o chamador NÃO deve executar UPDATE nenhum. */
  tocou: boolean;
}

export function montarSet(
  body: Record<string, unknown>,
  colunasPermitidas: readonly string[],
  opts: MontarSetOpts = {},
): MontarSetResult {
  const { colunasComNulo = [], startIndex = 1, colunasNumericas = [] } = opts;
  const nulosAceitos = new Set(colunasComNulo);
  const numericas = new Set(colunasNumericas);

  const setParts: string[] = [];
  const params: unknown[] = [];
  let idx = startIndex;

  for (const coluna of colunasPermitidas) {
    if (!Object.prototype.hasOwnProperty.call(body, coluna)) continue; // ausente: não toca

    let valor = body[coluna];
    if (valor === undefined) continue; // undefined explícito: idem ausente

    /* Campo numérico esvaziado pelo REP: `''` viraria
       `invalid input syntax for type integer` e derrubaria o save inteiro.
       `null` é a leitura certa de "sem valor" (≠ zero, que é um número). */
    if (
      typeof valor === "string" &&
      valor.trim() === "" &&
      numericas.has(coluna)
    ) {
      valor = null;
    }

    if (valor === null && !nulosAceitos.has(coluna) && !numericas.has(coluna)) {
      continue; // null sem permissão: não toca
    }

    setParts.push(`${coluna}=$${idx}`);
    params.push(valor);
    idx++;
  }

  return {
    setSql: setParts.join(", "),
    params,
    tocou: setParts.length > 0,
  };
}

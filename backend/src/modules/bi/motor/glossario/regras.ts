/**
 * Regras comuns do dicionário: uma frase só, escrita aqui, que os cartões herdam. No JSON o cartão traz o marcador
 * (`@@REGRA_VALOR@@`); `index.ts` troca pelo texto na hora de carregar.
 */
export const REGRA_VALOR =
  "Valor = preço bruto do item menos os descontos concedidos. Impostos não entram nos valores deste painel.";

export const REGRA_QUANTIDADE =
  "Quantidade = soma das unidades vendidas; caixas e unidades contam como unidades.";

export const MARCADOR_REGRA_VALOR = "@@REGRA_VALOR@@";
export const MARCADOR_REGRA_QUANTIDADE = "@@REGRA_QUANTIDADE@@";

/** Troca os marcadores de regra comum pelo texto. */
export const expandirRegras = (t: string): string =>
  t
    .split(MARCADOR_REGRA_VALOR)
    .join(REGRA_VALOR)
    .split(MARCADOR_REGRA_QUANTIDADE)
    .join(REGRA_QUANTIDADE);

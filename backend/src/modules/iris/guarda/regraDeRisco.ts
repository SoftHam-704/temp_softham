/**
 * A regra de ROTEAMENTO de risco (palavras que põem `clientes_em_risco` no
 * cardápio). Folha sem imports: mora aqui, e não em `chat.controller.ts`, para
 * `guarda/assuntos.ts` poder reusá-la sem ciclo de importação. O texto da
 * regra é o mesmo de sempre; o `chat.controller` a reexporta.
 */
export const INTENCAO_RISCO_RE =
  /\b(?:risco\w*|churn|parou\w*|esfri\w*|sangr\w*|inativ\w*|sem pedido|sem comprar ha\b|sumiu\w*|perdid\w*|atrasad\w*|encolh\w*)\b/u;

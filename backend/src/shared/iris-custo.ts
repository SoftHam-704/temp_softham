/**
 * Tabela de preços da IRIS (USD por 1M tokens) + cálculo de custo por chamada —
 * CAMADA 1 (medir em dinheiro) da TRAVA DE ORÇAMENTO DE IA (Hamilton,
 * 2026-07-31 — "35 reps, 18M tokens/mês e capaz de dobrar; precisamos de algum
 * tipo de bloqueio pra não extrapolar o orçamento"). As camadas 2-4 (cota do
 * REP, teto do tenant, disjuntor) vivem em `iris-orcamento.ts` e leem o número
 * que sai daqui; a camada 0 (gravar o consumo) vive em `iris-uso.ts`.
 *
 * Fonte dos preços: `backend/scripts/compare-modelos.ts` (medição feita por
 * Hamilton com os MESMOS 2 modelos em produção hoje — ver `modules/iris/router.ts`
 * `MODEL_SONNET`/`MODEL_HAIKU`). Preço de provedor de IA MUDA (a Anthropic já
 * reajustou antes) — isolado aqui de propósito, pra ser o ÚNICO lugar a
 * atualizar quando isso acontecer (não espalhe preço em outro arquivo).
 */

export interface PrecoModelo {
  in: number; // USD / 1M tokens de entrada
  out: number; // USD / 1M tokens de saída
  cacheRead: number; // USD / 1M tokens lidos do cache
  cacheWrite: number; // USD / 1M tokens escritos no cache (criação de cache)
}

/** USD por 1M tokens — mesmos valores medidos em `scripts/compare-modelos.ts`.
 * Atualize AQUI quando a Anthropic reajustar preço. */
export const PRECOS: Record<string, PrecoModelo> = {
  // OpenAI: mesma tabela já conferida no piloto de PDF. Mantemos cache no
  // preço de entrada até haver medição específica do cache da conta; errar
  // para cima é preferível a subestimar a nova rota de chat.
  "gpt-4o-mini": { in: 0.15, out: 0.6, cacheRead: 0.15, cacheWrite: 0.15 },
  // Sonnet 5 e 5.5 (conferido em platform.claude.com/docs/en/about-claude/pricing, 2026-10-20):
  // $2/$10 é o preço PADRÃO (o reajuste para $3/$15 previsto para 01/09/2026 NÃO ocorreu).
  // Cache de leitura: $0.20 no Sonnet 5 e $0.10 no 5.5 (0,05x da entrada).
  "claude-sonnet-5": { in: 2.0, out: 10.0, cacheRead: 0.2, cacheWrite: 2.5 },
  "claude-sonnet-5-5": { in: 2.0, out: 10.0, cacheRead: 0.1, cacheWrite: 2.5 },
  "claude-haiku-4-5-20251001": {
    in: 1.0,
    out: 5.0,
    cacheRead: 0.1,
    cacheWrite: 1.25,
  },
  // Haiku 5.5 (conferido em platform.claude.com/docs/en/about-claude/pricing, 2026-10-19).
  // ⚠️ Preço de PROMPT ATÉ 100 MIL TOKENS. Acima disso a Anthropic cobra 5x
  // (in 0.50 / out 2.50 / cacheRead 0.05 / cacheWrite 0.625) e esta tabela
  // SUBESTIMA — o inverso da regra desta trava. Só serve a rota cujo prompt
  // fica abaixo disso (medir em `iris_uso`). Está em uso (rotas simples da IRIS).
  "claude-haiku-5-5": {
    in: 0.1,
    out: 0.5,
    cacheRead: 0.01,
    cacheWrite: 0.125,
  },
};

/** Shape mínimo de `usage` que o cálculo de custo precisa — os mesmos 4
 * contadores que `runIrisTurnLoop` acumula (`modules/iris/chat.controller.ts`).
 * Campos opcionais porque o `usage` que chega aqui pode vir de `unknown`
 * (o tipo de retorno do loop) — cada campo ausente conta como 0. */
export interface UsageParaCusto {
  input_tokens?: number;
  output_tokens?: number;
  cache_read_input_tokens?: number;
  cache_creation_input_tokens?: number;
}

/**
 * Calcula o custo em USD de uma chamada (ou de um `usage` já acumulado de
 * vários turnos — é o que `runIrisTurnLoop` devolve).
 *
 * Modelo DESCONHECIDO (ex.: a Anthropic lança um modelo novo, ou o roteador
 * aponta pra um nome que ainda não entrou em `PRECOS`) → usa o preço do
 * Sonnet (hoje o mais caro dos dois) e loga um aviso. Regra de segurança da
 * trava de orçamento: ERRAR PRA CIMA é seguro (o REP degrada um pouco antes
 * do estritamente necessário); ERRAR PRA BAIXO é o que deixa a conta estourar
 * sem ninguém perceber — nunca o contrário.
 */
export function calcularCustoUsd(
  modelo: string,
  usage: UsageParaCusto,
): number {
  let preco = PRECOS[modelo];
  if (!preco) {
    console.warn(
      `⚠️ [iris-custo] modelo desconhecido "${modelo}" — usando o preço do Sonnet ` +
        `(o mais caro dos dois) pra não subestimar custo. Atualize PRECOS em iris-custo.ts.`,
    );
    preco = PRECOS["claude-sonnet-5"];
  }
  const usd =
    ((usage.input_tokens ?? 0) * preco.in +
      (usage.output_tokens ?? 0) * preco.out +
      (usage.cache_read_input_tokens ?? 0) * preco.cacheRead +
      (usage.cache_creation_input_tokens ?? 0) * preco.cacheWrite) /
    1_000_000;
  return usd;
}

/**
 * Câmbio USD→BRL — configurável via `IRIS_USD_BRL` (default 6.0, chute
 * inicial a calibrar com o câmbio real; ver nota de defaults em
 * `iris-orcamento.ts`). Lido a cada chamada (não cacheado num módulo-level
 * const) de propósito: permite mudar o env em runtime/teste sem reiniciar o
 * processo e sem depender da ordem de import.
 */
export function usdParaBrl(usd: number): number {
  const taxa = Number(process.env.IRIS_USD_BRL);
  const taxaValida = Number.isFinite(taxa) && taxa > 0 ? taxa : 6.0;
  return usd * taxaValida;
}

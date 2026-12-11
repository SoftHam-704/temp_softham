/* ============================================================================
   O DONO ÚNICO DO DINHEIRO NO BACKEND.

   ── Por que existe (15/09/2026) ────────────────────────────────────────────
   O gerente da casca mediu e escreveu a sonda: **17 lugares** transformavam
   número em dinheiro brasileiro neste repositório — 11 funções nomeadas, 6
   sítios inline, mais o `rotuloDeValor` da casca. Para os MESMOS dez valores:

     10 de 10 divergiam · até 8 respostas distintas para o mesmo número

   Três exemplos do que isso produzia:

     · `churn.service.ts` tinha um `brl` **sem o `R$`** — devolvia `999.905`;
     · `style: "currency"` emite **U+00A0** (espaço não separável) e os que
       montam `"R$ " +` à mão emitem espaço comum: `"R$ 1.234"` ≠ `"R$ 1.234"`
       byte a byte, invisível na tela e fatal em comparação de string;
     · `Mi` num arquivo, `mi` noutro — o mesmo valor, duas grafias.

   E a fronteira do milhão, que virou o `R$ 1.000 mil` na tela do REP, estava
   em QUATRO das seis: era defeito de classe, não de instância.

   ── Por que NÃO é uma função só ────────────────────────────────────────────
   O alvo combinado com ele é **"2 donos, 0 folhas"** — um de cada lado da
   fronteira. Do lado da casca o dono já existe (`rotuloDeValor`, no barrel
   desde o alpha.37). Este arquivo é o dono do nosso lado.

   Mas medir os 35 pontos de chamada mostrou que uma string fixa não serve:
   `environment.controller` precisa de duas casas (a casca recebe texto
   pronto), `ambientePanorama` de zero, `sellout` de moeda sem centavos. Forçar
   um formato único mudaria a tela em 35 lugares de uma vez — trocaria dívida
   por regressão.

   Então o dono é UM módulo com variantes DECLARADAS, não um formato só. O que
   deixa de existir é a cópia: quem quiser mudar a fronteira do milhão muda
   aqui, e muda nos 35.

   ── O que este arquivo NÃO cobre ───────────────────────────────────────────
   🔴 `consumo.controller.ts:14` tem uma função chamada `brl` que devolve
   **número**, não texto: `Number(v.toFixed(2))`. É arredondamento monetário
   para cálculo de custo, não formatação para tela. Nome igual, papel
   diferente — e incluí-la aqui quebraria o orçamento da IRIS. Fica onde está.

   Os 4 sítios inline de `bi.controller.ts` e os 2 de `iris-orcamento.ts`
   também ficam por ora: são frases de alerta com `toLocaleString`/`toFixed`
   embutido, e trocá-las exige reler cada mensagem. Estão declarados como o que
   este módulo ainda não alcança — igual a sonda dele declarava.
   ============================================================================ */

/** O separador que `Intl` usa entre `R$` e o número: U+00A0, não espaço. */
const NBSP = " ";

/**
 * `1234.5` → `R$ 1.234,50`. Duas casas SEMPRE.
 *
 * É o formato que vai para a casca dentro de `value`/`delta` — texto pronto,
 * com centavos, porque o REP lê valor de venda com centavos.
 *
 * ⚠️ Monta o prefixo à mão de propósito, com espaço COMUM: `style:"currency"`
 * emitiria U+00A0 e faria `"R$ 1.234,50"` diferir byte a byte do que os
 * outros formatadores produzem. Um dono, um espaço.
 */
export function brl(v: number): string {
  return (
    "R$ " +
    Number(v || 0).toLocaleString("pt-BR", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })
  );
}

/**
 * `1234.5` → `R$ 1.235`. Sem centavos.
 *
 * Para texto onde o centavo é ruído: prosa de alerta, rótulo de gráfico,
 * legenda. `ambientePanorama` e `sellout.service` usavam isto por caminhos
 * diferentes — e um deles com `style:"currency"`, que trazia o U+00A0.
 */
export function brlRedondo(v: number): string {
  return (
    "R$ " + Number(v || 0).toLocaleString("pt-BR", { maximumFractionDigits: 0 })
  );
}

/**
 * `8591429.47` → `R$ 8,6 Mi`. O número curto, para eixo e manchete.
 *
 * ── 🔴 A FRONTEIRA DO MILHÃO (IP-D-05, 15/09/2026) ────────────────────────
 * Quatro das seis cópias tinham o mesmo defeito: escolhiam o degrau pelo valor
 * CRU e escreviam o rótulo pelo ARREDONDADO. `999.904,78` não chega a um
 * milhão, cai em "mil", e `999,9` arredonda para `1.000` — saía
 * **`R$ 1.000 mil`**, um milhão escrito com a unidade errada. Na tela do REP.
 *
 * O conserto é o do gerente da casca: **promove quando o arredondado, de volta
 * na escala, alcança o degrau de cima.** `995.000` não sobe (995 × 1000 <
 * 1.000.000); `999.904,78` sobe.
 *
 * E o rótulo sai `R$ 1 Mi`, não `R$ 1,0 Mi`: um dígito significativo é o
 * honesto — `1,0` fingiria precisão de dois.
 */
const DEGRAUS = [
  { limite: 1_000_000_000, divisor: 1_000_000_000, sufixo: " bi" },
  { limite: 1_000_000, divisor: 1_000_000, sufixo: " Mi" },
  { limite: 1_000, divisor: 1_000, sufixo: " mil" },
] as const;

export function brlCurto(v: number): string {
  const n = Number(v || 0);
  const abs = Math.abs(n);
  const i = DEGRAUS.findIndex((d) => abs >= d.limite);
  if (i < 0) return brlRedondo(n);

  const degrau = DEGRAUS[i];
  const reduzido = n / degrau.divisor;
  const casas = Math.abs(reduzido) < 10 ? 1 : 0;

  /* A promoção: o arredondado, de volta na escala, alcança o degrau de cima? */
  const acima = i > 0 ? DEGRAUS[i - 1] : undefined;
  if (acima) {
    const p = 10 ** casas;
    if ((Math.round(reduzido * p) / p) * degrau.divisor >= acima.limite) {
      const r = n / acima.divisor;
      const c = Math.abs(r) < 10 ? 1 : 0;
      return `R$ ${r.toLocaleString("pt-BR", { maximumFractionDigits: c })}${acima.sufixo}`;
    }
  }
  return `R$ ${reduzido.toLocaleString("pt-BR", { maximumFractionDigits: casas })}${degrau.sufixo}`;
}

/** `1234` → `1.234`. Contagem, sem `R$` — clientes, pedidos, peças. */
export function inteiro(v: number): string {
  return Number(v || 0).toLocaleString("pt-BR");
}

/**
 * `6.9` → `6,9`. O decimal com vírgula, sem moeda.
 *
 * Existia IDÊNTICO em `ambienteGap.ts:99` e `ambienteVendas.ts:38` — duas
 * linhas iguais, dois arquivos. O REP lê vírgula decimal; ponto ali parece
 * milhar cortado.
 */
export function decimalBR(v: number): string {
  return String(v).replace(".", ",");
}

/** O U+00A0 que o `Intl` emite — exportado para quem precisar comparar. */
export const ESPACO_DO_INTL = NBSP;

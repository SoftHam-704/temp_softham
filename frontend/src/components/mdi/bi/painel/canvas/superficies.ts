import type { Tone, Widget } from "../engine/types";

/**
 * SUPERFÍCIE POR SINAL — o BI no padrão da IRIS aprovada (F2, 18/11/2026; war-games/bi-janela-mdi/outputs/fases/
 * BI-superficies-PLANO.md). Funções PURAS: decidem o fundo de cada cartão de uma aba; quem pinta é a F3.
 *
 * A LEI (a mesma da casca alpha.57, `@softham/iris-ui` → `resolverSuperficiesVisuais`; divergir é defeito):
 *   · risco / atenção        → PAPEL (branco, sinais escuros) ou ESCURA
 *   · positivo / neutro      → MARCA (degradê petróleo→teal, sinais brancos) ou ESCURA
 *   · narrativa (texto)      → MEIO-TOM (pontilhado num canto)
 *   · gráfico / tabela       → ESCURA, sempre
 *   · no máximo 2 PAPEL, 2 MARCA e 1 MEIO-TOM por aba; nunca duas superfícies de destaque iguais lado a lado;
 *     MARCA NUNCA recebe risco/atenção (vermelho e âmbar não têm contraste sobre teal: o sinal sumiria).
 * O que não cabe no limite cai na ESCURA, que é a base. Cores em `bi-painel.css` (`--bi-sup-*`).
 * Não importa a função da casca: os blocos do BI são outro contrato (`Widget`), e o BI não depende da casca.
 */

export type Superficie = "escura" | "papel" | "marca" | "meiotom";
export type SinalDoBloco = "risco" | "atencao" | "positivo" | "neutro" | "narrativa" | "dado";

export const LIMITE_POR_ABA: Readonly<Record<Exclude<Superficie, "escura">, number>> = {
  papel: 2,
  marca: 2,
  meiotom: 1,
};

/** Tom do motor → sinal. `danger` = queda/risco; `amber`/`orange` = aviso; `ok` = alta; o resto é série/destaque. */
export function sinalDoTom(tom: Tone | undefined): SinalDoBloco {
  if (tom === "danger") return "risco";
  if (tom === "amber" || tom === "orange") return "atencao";
  if (tom === "ok") return "positivo";
  return "neutro";
}

/** O sinal mais grave de uma lista de tons (risco > atenção > positivo > neutro). Lista vazia = neutro. */
function maisGrave(sinais: SinalDoBloco[]): SinalDoBloco {
  for (const s of ["risco", "atencao", "positivo"] as const) if (sinais.includes(s)) return s;
  return "neutro";
}

/** O sinal de um cartão do BI, lido do que o MOTOR já decidiu (faixa, delta, tons). A interface não reinterpreta número. */
export function sinalDoWidget(w: Widget): SinalDoBloco {
  switch (w.kind) {
    case "kpi": {
      /* A faixa é o julgamento do motor (meta e variação com direção própria): ela manda quando existe. */
      if (w.faixa) {
        if (w.faixa.cor === "vermelho") return "risco";
        if (w.faixa.cor === "ambar") return "atencao";
        if (w.faixa.cor === "verde") return "positivo";
        return "neutro";
      }
      /* Sem faixa, a regra de cor do BI (`tokens.ts`): queda = vermelho, alta = teal. */
      if (typeof w.delta === "number" && Number.isFinite(w.delta) && w.delta !== 0)
        return w.delta < 0 ? "risco" : "positivo";
      return "neutro";
    }
    case "kpis":
      return maisGrave(w.items.map((i) => sinalDoTom(i.tone)));
    case "list":
      return maisGrave(w.items.map((i) => sinalDoTom(i.tone)));
    case "clientes_sem_comprar":
      return "risco"; // a lista é, por definição, quem parou de comprar
    case "summary":
    case "rule":
      return "narrativa";
    case "decision":
      return "neutro";
    default:
      return "dado"; // gráficos e tabelas
  }
}

/**
 * Distribui as superfícies na ORDEM em que os cartões aparecem na aba. "Lado a lado" = vizinho na ordem
 * (a grade da aba preenche por linha). Determinística: o mesmo conjunto de sinais dá sempre o mesmo mosaico.
 */
export function distribuirSuperficies(sinais: readonly SinalDoBloco[]): Superficie[] {
  const usados = { papel: 0, marca: 0, meiotom: 0 };
  const saida: Superficie[] = [];
  for (const sinal of sinais) {
    const anterior = saida[saida.length - 1];
    const desejada: Superficie =
      sinal === "risco" || sinal === "atencao"
        ? "papel"
        : sinal === "positivo" || sinal === "neutro"
          ? "marca"
          : sinal === "narrativa"
            ? "meiotom"
            : "escura";
    const cabe =
      desejada === "escura" ||
      (usados[desejada] < LIMITE_POR_ABA[desejada] && anterior !== desejada);
    const final: Superficie = cabe ? desejada : "escura";
    if (final !== "escura") usados[final]++;
    saida.push(final);
  }
  return saida;
}

/** Atalho da F3: os widgets de uma aba → a superfície de cada um, na mesma ordem. */
export function superficiesDaAba(widgets: readonly Widget[]): Superficie[] {
  return distribuirSuperficies(widgets.map(sinalDoWidget));
}

/** O sinal de um CARTÃO (pode ter mais de um widget): o 1º widget decide; sem widget, é dado. */
export function sinalDoCartao(c: { widgets: readonly Widget[] }): SinalDoBloco {
  const w = c.widgets[0];
  return w ? sinalDoWidget(w) : "dado";
}

/**
 * As superfícies dos cartões de UMA aba, por id, na ordem em que aparecem na tela: primeiro os da "dobra" (o painel de
 * uma tela, na ordem de `idsNaDobra`), depois o resto da grade na ordem da rotina. Id repetido conta uma vez.
 */
export function superficiesDosCartoes(
  cartoes: readonly { id: string; widgets: readonly Widget[] }[],
  ordemDaDobra: readonly string[] = [],
): Map<string, Superficie> {
  const porId = new Map(cartoes.map((c) => [c.id, c] as const));
  const vistos = new Set<string>();
  const ordem: { id: string; widgets: readonly Widget[] }[] = [];
  for (const id of [...ordemDaDobra, ...cartoes.map((c) => c.id)]) {
    const c = porId.get(id);
    if (!c || vistos.has(id)) continue;
    vistos.add(id);
    ordem.push(c);
  }
  const sups = distribuirSuperficies(ordem.map(sinalDoCartao));
  return new Map(ordem.map((c, i) => [c.id, sups[i]!] as const));
}

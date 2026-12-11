import { moneyCompact, num } from "./home.derivados";

/**
 * Contas de negócio do Radar de Vendas que saíram da tela (20/11/2026): a posição de cada par na fila, a frase da IRIS,
 * os dois golpes do "Plano de ataque", o ticket estimado e a razão do ritmo de cada linha. Funções PURAS, portadas
 * literalmente de `frontend/src/lib/radarVendas.ts` (posicoesDaFila, fraseDaIris, razaoDoRitmo) e de
 * `radarVendasShared.tsx` (computeGolpes, ticketEstimado); o oráculo de paridade (`__tests__/radarVendas.derivados.test.ts`)
 * é a cópia congelada do código antigo. A tela só exibe o que vem daqui (lei da casa: a tela nunca calcula).
 *
 * Todas as contas valem sobre a FILA INTEIRA (nunca sobre a busca/filtro da tela): os filtros da janela só escolhem
 * quais linhas já recebidas aparecem, não mudam KPI, posição, frase nem golpe.
 */

export interface ItemDaFila {
  cli_codigo: string | number;
  for_codigo?: string | number | null;
  industria_nome: string;
  dias_parado: unknown;
  valor_recuperavel: unknown;
  score: unknown;
  qtd_ped_marca: unknown;
  freq_dias?: unknown;
}

export interface GolpeMarca {
  industria: string;
  clientes: number;
  score: number;
}
export interface GolpeUnica {
  count: number;
  score: number;
}
export interface Golpes {
  marca: GolpeMarca | null;
  unica: GolpeUnica | null;
}

/** Um par cliente × marca é a linha da fila. */
export function chaveDoPar(
  it: Pick<ItemDaFila, "cli_codigo" | "for_codigo" | "industria_nome">,
): string {
  return `${it.cli_codigo}-${it.for_codigo ?? it.industria_nome}`;
}

/** Posição de cada par na fila INTEIRA (1 = o mais prioritário): pontuação decrescente; empate pelo mais parado,
 *  depois pelo código do cliente (ordem estável e reprodutível). */
export function posicoesDaFila(items: ItemDaFila[]): Map<string, number> {
  const ord = [...items].sort(
    (a, b) =>
      num(b.score) - num(a.score) ||
      num(b.dias_parado) - num(a.dias_parado) ||
      String(a.cli_codigo).localeCompare(String(b.cli_codigo), "pt-BR", {
        numeric: true,
      }),
  );
  return new Map(ord.map((it, i) => [chaveDoPar(it), i + 1]));
}

/** A frase só diz o que a fila mede: a marca com mais R$ em jogo (a MESMA pontuação do KPI e das colunas) e quantos
 *  clientes a largaram. */
export function fraseDaIris(items: ItemDaFila[]): string | null {
  if (!items.length) return null;
  const por = new Map<string, { clientes: Set<string>; emJogo: number }>();
  for (const it of items) {
    const cur = por.get(it.industria_nome) ?? {
      clientes: new Set<string>(),
      emJogo: 0,
    };
    cur.clientes.add(String(it.cli_codigo));
    cur.emJogo += num(it.score);
    por.set(it.industria_nome, cur);
  }
  let top: [string, { clientes: Set<string>; emJogo: number }] | null = null;
  for (const e of por.entries())
    if (!top || e[1].emJogo > top[1].emJogo) top = e;
  if (!top) return null;
  const n = top[1].clientes.size;
  return `${top[0]} é onde mais dinheiro está parado: ${n} cliente${n === 1 ? "" : "s"} ${n === 1 ? "largou" : "largaram"}, ${moneyCompact(top[1].emJogo)} em jogo.`;
}

/** Os 2 GOLPES: a marca mais concentrada em R$ (pelo menos 2 clientes na mesma marca) e o lote "compraram 1× e
 *  sumiram". */
export function computeGolpes(items: ItemDaFila[]): Golpes {
  if (!items.length) return { marca: null, unica: null };

  const porMarca = new Map<string, { clientes: Set<string>; score: number }>();
  for (const it of items) {
    const cur = porMarca.get(it.industria_nome) ?? {
      clientes: new Set<string>(),
      score: 0,
    };
    cur.clientes.add(String(it.cli_codigo));
    cur.score += num(it.score);
    porMarca.set(it.industria_nome, cur);
  }
  let marca: GolpeMarca | null = null;
  for (const [industria, agg] of porMarca.entries()) {
    // "Concentrada" pede pelo menos 2 clientes na mesma marca — 1 cliente sozinho já é a linha nº1 da fila.
    if (agg.clientes.size < 2) continue;
    // Ranqueia por Σscore (R$ em jogo), não por nº de clientes.
    if (!marca || agg.score > marca.score) {
      marca = { industria, clientes: agg.clientes.size, score: agg.score };
    }
  }

  const unicosPorCliente = new Map<string, number>();
  for (const it of items) {
    if (num(it.qtd_ped_marca) <= 1) {
      unicosPorCliente.set(
        String(it.cli_codigo),
        (unicosPorCliente.get(String(it.cli_codigo)) ?? 0) + num(it.score),
      );
    }
  }
  const unica: GolpeUnica | null =
    unicosPorCliente.size > 0
      ? {
          count: unicosPorCliente.size,
          score: Array.from(unicosPorCliente.values()).reduce(
            (a, b) => a + b,
            0,
          ),
        }
      : null;

  return { marca, unica };
}

/** Ticket médio honesto: valor já rendido dividido pelas vezes que comprou a marca. */
export function ticketEstimado(it: ItemDaFila): number {
  const qtd = Math.max(1, num(it.qtd_ped_marca));
  return num(it.valor_recuperavel) / qtd;
}

/** Quantas vezes o ritmo do cliente já passou: dias parado ÷ intervalo médio entre pedidos da marca.
 *  `null` quando não há ritmo (comprou só 1×: o detector devolve freq nula). */
export function razaoDoRitmo(dias: unknown, freq: unknown): number | null {
  const f = num(freq);
  if (!(f > 0)) return null;
  return Math.max(0, num(dias)) / f;
}

/**
 * Tudo que o Radar acrescenta à resposta da fila, de forma ADITIVA: cada linha ganha `posicao` (na fila inteira),
 * `ticket_estimado` e `razao_ritmo`; a resposta ganha `frase_iris` e `golpes`. Nenhum campo antigo muda.
 */
export function derivadosDoRadar<T extends ItemDaFila>(
  rows: T[],
): {
  data: Array<
    T & { posicao: number; ticket_estimado: number; razao_ritmo: number | null }
  >;
  frase_iris: string | null;
  golpes: Golpes;
} {
  const posicoes = posicoesDaFila(rows);
  return {
    // entregue JÁ ordenada por `posicao` (o desempate completo): o 1º da HOME é sempre o 1º da janela, mesmo em empate
    data: rows
      .map((r) => ({
        ...r,
        posicao: posicoes.get(chaveDoPar(r)) ?? 0,
        ticket_estimado: ticketEstimado(r),
        razao_ritmo: razaoDoRitmo(r.dias_parado, r.freq_dias),
      }))
      .sort((a, b) => a.posicao - b.posicao),
    frase_iris: fraseDaIris(rows),
    golpes: computeGolpes(rows),
  };
}

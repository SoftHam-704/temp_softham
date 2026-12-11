/**
 * O FOCO da pergunta da carteira — o painel responde ao que o REP PERGUNTOU, não a um molde fixo.
 *
 * Nasceu em 11/11/2026, de um print de produção: "Maiores clientes" devolveu o painel da carteira na ordem de
 * sempre (593 · 299 nunca compraram · 107 esfriaram · leitura) e a lista pedida veio em QUARTO lugar, cortada no
 * fim da tela. Princípio da casa ("IRIS executora, não fórmula"): o que foi pedido vem primeiro e com destaque;
 * o resto é contexto, menor e depois.
 *
 * Funções puras. O texto chega em minúsculas ou não, com ou sem acento.
 */

export type FocoDaCarteira = "maiores" | "nunca" | "esfriaram";

function normalizar(texto: string): string {
  return texto.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

const PADROES: Array<[FocoDaCarteira, RegExp]> = [
  ["nunca", /\bnunca\s+(compr|fez|fize|pediu|pedir)/],
  [
    "esfriaram",
    /\besfri|\bpar(ou|aram)\s+de\s+comprar|\bsem\s+comprar\s+h|\bdeixou\s+de\s+comprar|\bdeixaram\s+de\s+comprar/,
  ],
  [
    "maiores",
    /\b(maiores|principais|melhores|top(\s*\d+)?)(\s+\d+)?\s+clientes\b|\branking\s+(de|dos)\s+clientes\b|\bquem\s+(mais\s+compra|compra\s+mais)\b|\bclientes\s+que\s+mais\s+compram\b/,
  ],
];

/** Qual parte da carteira a pergunta pediu. `null` = pergunta genérica da carteira (o painel completo). */
export function focoDaCarteira(pergunta: string): FocoDaCarteira | null {
  const t = normalizar(pergunta);
  for (const [foco, re] of PADROES) if (re.test(t)) return foco;
  return null;
}

/** O bloco que responde a cada foco (ids dos objetos de `ambienteCarteira`). */
export const BLOCO_DO_FOCO: Record<FocoDaCarteira, string> = {
  maiores: "maiores",
  nunca: "nunca-compraram",
  esfriaram: "esfriaram",
};

/**
 * Reordena e repesa os blocos: o bloco do foco vai PRIMEIRO com peso 1; as outras métricas vêm em seguida, como
 * contexto (pesos decrescentes a partir de 0,7, na ordem original); a leitura da IRIS fecha. Sem foco, devolve os
 * blocos como vieram (o panorama do dia e a pergunta genérica continuam iguais).
 */
export function ordenarPorFoco<T extends { id: string; weight?: number }>(
  objetos: T[],
  foco: FocoDaCarteira | null,
): T[] {
  if (!foco) return objetos;
  const alvo = BLOCO_DO_FOCO[foco];
  const principal = objetos.find((o) => o.id === alvo);
  if (!principal) return objetos;
  const leitura = objetos.filter((o) => o.id === "leitura");
  const resto = objetos.filter((o) => o !== principal && o.id !== "leitura");
  return [
    { ...principal, weight: 1 },
    ...resto.map((o, i) => ({
      ...o,
      weight: Math.round((0.7 - i * 0.05) * 100) / 100,
    })),
    ...leitura.map((o) => ({ ...o, weight: 0.5 })),
  ];
}

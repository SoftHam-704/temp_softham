/**
 * Comparativo de Clientes — funções PURAS da tela: a frase de leitura, o texto para o REP colar numa mensagem, o agrupamento
 * por linha e a matriz do Excel. Os números vêm do backend (`/comparativo/clientes`, provado contra o cubo de Vendas até o
 * centavo); aqui só se APRESENTA.
 *
 * Fidelidade ao V1 (`ComparativoClientes.tsx`): Referência × Alvo, escopo Cliente ou Grupo de lojas, e os modos que o REP conhece
 * — GAP (a Referência compra e o Alvo não) e FULL (os dois compram) — viram abas. O que é novo: a aba "Só o Alvo" (o V1 nunca
 * mostrava o que o Alvo compra e a Referência não), a sobreposição, a diferença de mix em dinheiro e a leitura da IRIS.
 */
import type { Matriz } from "./pivot/paraMatriz";

export type StatusComparativo = "SO_A" | "SO_B" | "AMBOS";

export interface ItemComparativo {
  cod: string;
  nome: string | null;
  aplicacao: string | null;
  grupo: string | null;
  status: StatusComparativo;
  qtdA: number;
  valA: number;
  qtdB: number;
  valB: number;
  /** Pedidos que contêm o item em cada lado (E3a). Um pedido tem vários itens: não soma entre itens. */
  pedA: number;
  pedB: number;
  deltaPct: number | null;
  /** O mesmo Δ% medido em peças e em pedidos (E3a), só onde os dois compram. */
  deltaPctPecas: number | null;
  deltaPctPedidos: number | null;
}

export interface LadoResumo {
  valor: number;
  qtd: number;
  /** Pedidos DISTINTOS deste lado no escopo todo, do banco (E3a): nunca a soma dos itens. */
  pedidos: number;
  itens: number;
  lojas: number;
}

export interface ResumoComparativo {
  a: LadoResumo;
  b: LadoResumo;
  itensTotal: number;
  soA: number;
  soB: number;
  ambos: number;
  sobreposicao: number | null;
  valorSoA: number;
  valorSoB: number;
  /** Peças dos itens que só um lado compra (E3a). */
  pecasSoA: number;
  pecasSoB: number;
}

/** As abas: os dois modos do V1 (GAP, FULL) + o que o V1 não tinha. */
export type Aba = "SO_A" | "AMBOS" | "SO_B" | "TODOS";

export const ROTULO_ABA: Record<Aba, string> = {
  SO_A: "Só a Referência compra",
  AMBOS: "Os dois compram",
  SO_B: "Só o Alvo compra",
  TODOS: "Todos",
};

const brl0 = (n: number) =>
  n.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
const pct0 = (x: number) => `${Math.round(x * 100)}%`;
const plural = (n: number, um: string, varios: string) =>
  `${n.toLocaleString("pt-BR")} ${n === 1 ? um : varios}`;

/** A manchete: a conclusão em uma frase, com os fatos que a sustentam (nada projetado). */
export function leituraComparativo(
  r: ResumoComparativo,
  nomeA: string,
  nomeB: string,
  industria: string,
  metrica: "valores" | "pecas" | "pedidos" = "valores",
): string {
  if (r.itensTotal === 0)
    return `Nenhum dos dois comprou ${industria} neste período — não há o que comparar.`;
  if (r.a.itens === 0 || r.b.itens === 0) {
    const sem = r.a.itens === 0 ? nomeA : nomeB;
    return `${sem} não comprou ${industria} neste período, então a comparação mostra só o que o outro lado compra.`;
  }
  const partes = [
    `${nomeA} e ${nomeB} compram ${pct0(r.sobreposicao ?? 0)} dos mesmos itens de ${industria} (${plural(r.ambos, "item em comum", "itens em comum")}).`,
  ];
  /* o que vem entre parênteses acompanha a métrica; em pedidos não há soma entre itens (um pedido tem vários), então some */
  const medida = (reais: number, pecas: number) =>
    metrica === "valores"
      ? brl0(reais)
      : metrica === "pecas"
        ? `${pecas.toLocaleString("pt-BR")} peças`
        : null;
  const mA = medida(r.valorSoA, r.pecasSoA);
  const mB = medida(r.valorSoB, r.pecasSoB);
  if (r.soA > 0)
    partes.push(
      `${nomeA} leva ${plural(r.soA, "item", "itens")} que ${nomeB} não leva${mA ? ` (${mA} em compras de ${nomeA})` : ""}.`,
    );
  if (r.soB > 0)
    partes.push(
      `${nomeB} leva ${plural(r.soB, "item", "itens")} que ${nomeA} não leva${mB ? ` (${mB})` : ""}.`,
    );
  return partes.join(" ");
}

export interface FamiliaComparativo {
  grupo: string;
  itens: ItemComparativo[];
  valA: number;
  valB: number;
  qtdA: number;
  qtdB: number;
}

export function agruparPorLinha(itens: ItemComparativo[]): FamiliaComparativo[] {
  const m = new Map<string, FamiliaComparativo>();
  for (const i of itens) {
    const g = i.grupo ?? "SEM GRUPO";
    const f = m.get(g) ?? { grupo: g, itens: [], valA: 0, valB: 0, qtdA: 0, qtdB: 0 };
    f.itens.push(i);
    f.valA += i.valA;
    f.valB += i.valB;
    f.qtdA += i.qtdA;
    f.qtdB += i.qtdB;
    m.set(g, f);
  }
  return [...m.values()].sort(
    (a, b) =>
      Math.max(b.valA, b.valB) - Math.max(a.valA, a.valB) ||
      a.grupo.localeCompare(b.grupo, "pt-BR"),
  );
}

/**
 * Texto para o REP colar numa mensagem ao Alvo: os itens que a Referência leva e ele não, por linha — SEM nomear a
 * Referência e sem valores. Um cliente nunca deve saber o que outro cliente compra: fala-se em "clientes do seu perfil".
 */
export function textoParaOAlvo(
  itens: ItemComparativo[],
  nomeB: string,
  industria: string,
  max = 15,
): string {
  const alvo = itens.filter((i) => i.status === "SO_A").slice(0, max);
  if (alvo.length === 0) return "";
  const linhas = agruparPorLinha(alvo).flatMap((f) => [
    `${f.grupo}:`,
    ...f.itens.map((i) => `  • ${i.cod}${i.nome ? ` — ${i.nome}` : ""}`),
  ]);
  return [
    `${nomeB}: itens de ${industria} que clientes do seu perfil já levam e você ainda não levou:`,
    ...linhas,
  ].join("\n");
}

/** O Excel do V1 (Código, Descrição, Qtd/Valor de cada lado, Δ Valor %) + a situação e a linha. */
export function matrizComparativo(itens: ItemComparativo[], nomeA: string, nomeB: string): Matriz {
  const extras = ["Descrição", "Linha", "Situação"];
  const colunas = [
    { medida: "qa", rotulo: `${nomeA} — Qtd`, formato: "inteiro" as const, total: false },
    { medida: "va", rotulo: `${nomeA} — Valor`, formato: "moeda" as const, total: false },
    { medida: "qb", rotulo: `${nomeB} — Qtd`, formato: "inteiro" as const, total: false },
    { medida: "vb", rotulo: `${nomeB} — Valor`, formato: "moeda" as const, total: false },
    { medida: "d", rotulo: "Δ Valor %", formato: "percentual" as const, total: false },
  ];
  const sit: Record<StatusComparativo, string> = {
    SO_A: "Só a Referência",
    SO_B: "Só o Alvo",
    AMBOS: "Os dois",
  };
  return {
    cabecalhos: [["Código", ...extras, ...colunas.map((c) => c.rotulo)]],
    mesclagens: [],
    colunas,
    nExtras: extras.length,
    linhas: itens.map((i) => ({
      id: i.cod,
      tipo: "folha" as const,
      nivel: 1,
      rotulo: i.cod,
      extras: [i.nome, i.grupo, sit[i.status]],
      valores: [
        Math.round(i.qtdA),
        i.valA > 0 ? i.valA : null,
        Math.round(i.qtdB),
        i.valB > 0 ? i.valB : null,
        i.deltaPct,
      ],
    })),
  };
}

export const AJUDA_ABA: Record<Aba, string> = {
  SO_A: "O 'GAP' do V1: itens que a Referência compra e o Alvo ainda não — a conversa de venda para o Alvo.",
  AMBOS:
    "O 'FULL' do V1: itens que os dois compram. A coluna Δ mostra quanto o Alvo compra a mais ou a menos que a Referência.",
  SO_B: "Itens que o Alvo compra e a Referência não (o V1 nunca mostrava): o gap no outro sentido.",
  TODOS: "Tudo o que qualquer um dos dois comprou no período.",
};

export const AJUDA_COLUNA = {
  delta:
    "Quanto o Alvo comprou a mais (↑) ou a menos (↓) que a Referência, em valor, nos itens que os dois compram. 'Não comprou' = o Alvo nunca levou o item.",
  deltaPecas:
    "Quanto o Alvo comprou a mais (↑) ou a menos (↓) que a Referência, em peças, nos itens que os dois compram. 'Não comprou' = o Alvo nunca levou o item.",
  deltaPedidos:
    "Quantos pedidos a mais (↑) ou a menos (↓) o Alvo fez com o item, comparado à Referência, nos itens que os dois compram. 'Não comprou' = o Alvo nunca levou o item.",
  pedidos:
    "Em quantos pedidos do período o cliente levou o item. Um pedido tem vários itens, então esta coluna não soma.",
  sobreposicao:
    "Dos itens que qualquer um dos dois comprou, quantos os dois compram. 100% = compram exatamente a mesma coisa.",
} as const;

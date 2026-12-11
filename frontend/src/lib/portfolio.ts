/**
 * Portfólio × Cliente — funções PURAS da tela: a leitura (frase), o texto dos críticos para copiar e a matriz do Excel.
 * Os números vêm do backend (`/portfolio/cliente`, provado contra o cubo de Vendas); aqui só se APRESENTA — nada é
 * recalculado e nada é projetado (o que o cliente "poderia" comprar não é medido, então não aparece como dinheiro).
 */
import type { Matriz } from "./pivot/paraMatriz";

export type StatusItem = "COMPRA_ATUAL" | "DEIXOU_DE_COMPRAR" | "NUNCA_COMPROU";

export interface ItemPortfolio {
  cod: string;
  nome: string | null;
  cadastro: "CATALOGO" | "FORA_DO_CATALOGO" | "NAO_CADASTRADO";
  status: StatusItem;
  critico: boolean;
  valorPeriodo: number;
  qtdPeriodo: number;
  /** Quantos pedidos do período contêm o item (E3a). Um pedido tem vários itens: não soma entre itens. */
  pedidosPeriodo: number;
  ultimaCompra: string | null;
  diasSemOItem: number | null;
  pedidosSemOItem: number | null;
  clientesCompram: number;
  curva: "A" | "B" | "C" | null;
}

export interface ResumoPortfolio {
  itensCatalogo: number;
  compraAtual: number;
  deixouDeComprar: number;
  nuncaComprou: number;
  foraDoCatalogo: number;
  cobertura: number | null;
  coberturaPonderada: number | null;
  criticos: number;
  valorPeriodo: number;
  /** Peças do período (inteiro) e pedidos DISTINTOS do cliente, pronto do servidor (E3a). */
  pecasPeriodo: number;
  pedidosPeriodo: number;
  ritmoDias: number | null;
}

export const ROTULO_STATUS: Record<StatusItem, string> = {
  COMPRA_ATUAL: "Compra",
  DEIXOU_DE_COMPRAR: "Deixou de comprar",
  NUNCA_COMPROU: "Nunca comprou",
};

const pct = (x: number) => `${Math.round(x * 100)}%`;
const int = (n: number) => n.toLocaleString("pt-BR");

/** A conclusão em uma frase: cobertura simples × ponderada e por onde começar (os críticos). */
export function leituraPortfolio(r: ResumoPortfolio, cliente: string, industria: string): string {
  if (r.itensCatalogo === 0) return `Não há itens cadastrados para ${industria}.`;
  const partes = [
    `${cliente} compra ${int(r.compraAtual)} de ${int(r.itensCatalogo)} itens de ${industria} no período (${pct(r.cobertura ?? 0)})`,
  ];
  if (r.coberturaPonderada !== null)
    partes[0] += ` — mas esses itens são ${pct(r.coberturaPonderada)} do que a indústria mais vende`;
  partes[0] += ".";
  if (r.criticos > 0)
    partes.push(
      `${int(r.criticos)} ${r.criticos === 1 ? "item da classe A que ele não compra" : "itens da classe A que ele não compra"}: é por onde começar.`,
    );
  else partes.push("Ele já compra todos os itens da classe A.");
  if (r.deixouDeComprar > 0)
    partes.push(
      `${int(r.deixouDeComprar)} ${r.deixouDeComprar === 1 ? "item que comprava e parou" : "itens que comprava e parou"}.`,
    );
  return partes.join(" ");
}

/** Texto pronto para colar (mensagem, anotação): os críticos mais vendidos, só fatos — nunca preço nem desconto. */
export function textoCriticos(itens: ItemPortfolio[], cliente: string, max = 10): string {
  const criticos = itens
    .filter((i) => i.critico)
    .sort((a, b) => b.clientesCompram - a.clientesCompram || a.cod.localeCompare(b.cod))
    .slice(0, max);
  if (criticos.length === 0) return "";
  const linhas = criticos.map(
    (i) => `• ${i.cod}${i.nome ? ` — ${i.nome}` : ""} (${int(i.clientesCompram)} clientes compram)`,
  );
  return `Itens para apresentar a ${cliente}:\n${linhas.join("\n")}`;
}

/** Os itens como `Matriz` (a mesma do exportador do pivot): rótulo = código; textos como colunas extras. */
export function matrizPortfolio(itens: ItemPortfolio[]): Matriz {
  const extras = ["Item", "Situação", "Curva", "Crítico"];
  const colunas = [
    { medida: "valor", rotulo: "Valor no período", formato: "moeda" as const, total: false },
    { medida: "qtd", rotulo: "Peças", formato: "inteiro" as const, total: false },
    {
      medida: "clientes",
      rotulo: "Clientes que compram",
      formato: "inteiro" as const,
      total: false,
    },
    { medida: "dias", rotulo: "Dias sem o item", formato: "inteiro" as const, total: false },
  ];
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
      extras: [i.nome, ROTULO_STATUS[i.status], i.curva, i.critico ? "sim" : null],
      valores: [
        i.valorPeriodo > 0 ? i.valorPeriodo : null,
        i.qtdPeriodo > 0 ? i.qtdPeriodo : null,
        i.clientesCompram,
        i.diasSemOItem,
      ],
    })),
  };
}

/* ══ Ajuda para LER o portfólio (tooltips) ═════════════════════════════════════════════════════════════════════ */

export const AJUDA_ABA: Record<"criticos" | StatusItem, string> = {
  criticos:
    "Itens da classe A (os que mais vendem na indústria) que este cliente não comprou no período. É por onde começar.",
  DEIXOU_DE_COMPRAR: "Itens que ele comprou desde janeiro de 2025, mas não comprou neste período.",
  NUNCA_COMPROU:
    "Itens do catálogo da indústria que ele nunca comprou. A lista mostra os mais vendidos primeiro.",
  COMPRA_ATUAL: "Itens que ele comprou no período escolhido (inclui o que não está no catálogo).",
};

export const AJUDA_COLUNA = {
  curva:
    "Classe do item pelo que a indústria vende: A são os que mais vendem (até 80% do total), B os seguintes (até 95%) e C o resto.",
  clientes: "Quantos clientes compraram este item no período. Quanto maior, mais fácil de vender.",
  valor: "Quanto este cliente comprou deste item no período.",
  pecas: "Quantas peças este cliente comprou deste item no período (soma das quantidades).",
  pedidos:
    "Em quantos pedidos do período este cliente levou este item. Um pedido tem vários itens, então esta coluna não soma.",
  ultima: "Data da última compra deste item por este cliente.",
  pedidosSemOItem:
    "Quantos pedidos desta indústria o cliente fez depois da última vez que levou este item. Quanto mais pedidos sem ele, mais provável que tenha deixado de comprar.",
};

export const AJUDA_COBERTURA =
  "Cobertura é a parte do catálogo que o cliente compra. A primeira porcentagem conta itens; a segunda pesa cada item pelo quanto a indústria vende dele, por isso costuma ser bem maior: o cliente pode comprar poucos itens, mas os que mais vendem.";

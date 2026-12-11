/**
 * Comparativo de Clientes — a leitura pura do SQL (`comparativo.sql.ts`): status de cada item, totais por lado e o que mais
 * pesa em cada diferença. Sem banco e sem Express (testável). Os valores do SQL são fatos medidos; aqui só se ORGANIZA.
 *
 * Lados: A = Referência, B = Alvo (os nomes do V1). Status de cada item, sobre o mesmo período:
 *   · SO_A  — A compra, B não  (o "GAP" do V1: oportunidade de levar a B o que A já compra);
 *   · SO_B  — B compra, A não  (o que o V1 nunca mostrava: o gap no outro sentido);
 *   · AMBOS — os dois compram  (o "FULL" do V1).
 * Δ% = (B − A) ÷ A sobre o valor, só nos itens que os dois compram (onde a comparação faz sentido).
 */
export type StatusComparativo = "SO_A" | "SO_B" | "AMBOS";

export interface LinhaComparativo {
  cod: string;
  pro_nome: string | null;
  aplicacao: string | null;
  grupo_nome: string | null;
  qtd_a: string | number | null;
  val_a: string | number | null;
  lojas_a: number;
  /** Pedidos DISTINTOS de cada lado que contêm o item (E3a). */
  ped_a?: number | null;
  ped_b?: number | null;
  /** Pedidos DISTINTOS de cada lado no escopo todo (o mesmo em toda linha; nunca a soma dos itens). */
  pedidos_a?: number | null;
  pedidos_b?: number | null;
  qtd_b: string | number | null;
  val_b: string | number | null;
  lojas_b: number;
}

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
  /** Pedidos que contêm o item em cada lado (um pedido tem vários itens: NÃO soma entre itens). */
  pedA: number;
  pedB: number;
  /** (valB − valA) ÷ valA, só quando os dois compram e valA > 0; senão null. */
  deltaPct: number | null;
  /** O mesmo Δ% medido em peças e em pedidos (só onde os dois compram e o lado A é > 0). */
  deltaPctPecas: number | null;
  deltaPctPedidos: number | null;
}

export interface LadoResumo {
  valor: number;
  qtd: number;
  /** Itens (códigos) que este lado comprou. */
  itens: number;
  /** Pedidos DISTINTOS deste lado no escopo todo, direto do banco: nunca a soma dos itens (E3a). */
  pedidos: number;
  /** Quantas lojas compraram (no escopo "rede": as filiais da rede que compraram). */
  lojas: number;
}

export interface ResumoComparativo {
  a: LadoResumo;
  b: LadoResumo;
  itensTotal: number;
  soA: number;
  soB: number;
  ambos: number;
  /** Itens em comum ÷ itens de qualquer um dos dois (0–1): o quanto os dois compram a mesma coisa. */
  sobreposicao: number | null;
  /** Valor dos itens que só A compra / só B compra — o tamanho da diferença de mix, em dinheiro medido. */
  valorSoA: number;
  valorSoB: number;
  /** Peças dos itens que só A compra / só B compra (peça é medida aditiva; pedidos não somam entre itens). */
  pecasSoA: number;
  pecasSoB: number;
}

const num = (v: unknown): number => {
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : 0;
};
const arred2 = (x: number) => Math.round(x * 100) / 100;

export function organizarComparativo(rows: LinhaComparativo[]): {
  resumo: ResumoComparativo;
  itens: ItemComparativo[];
} {
  const itens: ItemComparativo[] = rows.map((l) => {
    const valA = num(l.val_a);
    const valB = num(l.val_b);
    const qtdA = num(l.qtd_a);
    const qtdB = num(l.qtd_b);
    const status: StatusComparativo =
      qtdA > 0 && qtdB > 0 ? "AMBOS" : qtdA > 0 ? "SO_A" : "SO_B";
    return {
      cod: l.cod,
      nome: l.pro_nome,
      aplicacao: l.aplicacao,
      grupo: l.grupo_nome,
      status,
      qtdA,
      valA,
      qtdB,
      valB,
      pedA: num(l.ped_a),
      pedB: num(l.ped_b),
      deltaPct: status === "AMBOS" && valA > 0 ? (valB - valA) / valA : null,
      deltaPctPecas:
        status === "AMBOS" && qtdA > 0 ? (qtdB - qtdA) / qtdA : null,
      deltaPctPedidos:
        status === "AMBOS" && num(l.ped_a) > 0
          ? (num(l.ped_b) - num(l.ped_a)) / num(l.ped_a)
          : null,
    };
  });
  // ordem de trabalho: o que mais pesa primeiro (o maior dos dois lados), código como desempate estável
  itens.sort(
    (x, y) =>
      Math.max(y.valA, y.valB) - Math.max(x.valA, x.valB) ||
      x.cod.localeCompare(y.cod),
  );

  const lado = (k: "A" | "B"): LadoResumo => ({
    valor: arred2(itens.reduce((s, i) => s + (k === "A" ? i.valA : i.valB), 0)),
    qtd: Math.round(
      itens.reduce((s, i) => s + (k === "A" ? i.qtdA : i.qtdB), 0),
    ),
    itens: itens.filter((i) => (k === "A" ? i.qtdA : i.qtdB) > 0).length,
    pedidos:
      rows.length > 0
        ? num(k === "A" ? rows[0].pedidos_a : rows[0].pedidos_b)
        : 0,
    lojas:
      rows.length > 0 ? (k === "A" ? rows[0].lojas_a : rows[0].lojas_b) : 0,
  });
  const soA = itens.filter((i) => i.status === "SO_A");
  const soB = itens.filter((i) => i.status === "SO_B");
  const ambos = itens.filter((i) => i.status === "AMBOS").length;
  const resumo: ResumoComparativo = {
    a: lado("A"),
    b: lado("B"),
    itensTotal: itens.length,
    soA: soA.length,
    soB: soB.length,
    ambos,
    sobreposicao: itens.length > 0 ? ambos / itens.length : null,
    valorSoA: arred2(soA.reduce((s, i) => s + i.valA, 0)),
    valorSoB: arred2(soB.reduce((s, i) => s + i.valB, 0)),
    pecasSoA: Math.round(soA.reduce((s, i) => s + i.qtdA, 0)),
    pecasSoB: Math.round(soB.reduce((s, i) => s + i.qtdB, 0)),
  };
  return { resumo, itens };
}

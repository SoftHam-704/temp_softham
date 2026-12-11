/**
 * Portfólio × Cliente — a leitura pura do resultado do SQL (`portfolio.sql.ts`): resumo, cobertura e "críticos".
 * Sem banco, sem Express: testável. Os números do SQL já foram provados contra o cubo de Vendas (dba, 0 centavo);
 * aqui só se ORGANIZA o que veio, sem recalcular valor.
 *
 * Definições (propostas pelo dba, adotadas por serem as mesmas do V1 refeitas sem os remendos):
 *   · item do catálogo  = `cadastro = 'CATALOGO'`; o que foi vendido e não está no catálogo vem marcado
 *     (FORA_DO_CATALOGO / NAO_CADASTRADO) e NÃO entra na cobertura, mas também não some;
 *   · status (relativo ao PERÍODO escolhido): COMPRA_ATUAL · DEIXOU_DE_COMPRAR · NUNCA_COMPROU;
 *   · cobertura = itens do catálogo comprados no período ÷ itens do catálogo; a ponderada usa o valor que a
 *     indústria vende de cada item (o que pesa no mercado), não a contagem;
 *   · crítico = item do catálogo, classe A da curva ABC da indústria no período, que o cliente NÃO comprou no período.
 */
export type StatusItem = "COMPRA_ATUAL" | "DEIXOU_DE_COMPRAR" | "NUNCA_COMPROU";
export type CadastroItem = "CATALOGO" | "FORA_DO_CATALOGO" | "NAO_CADASTRADO";

export interface LinhaPortfolio {
  cli: number;
  cod: string;
  pro_nome: string | null;
  pro_grupo: number | null;
  cadastro: CadastroItem;
  status: StatusItem;
  valor_periodo: string | number | null;
  qtd_periodo: string | number | null;
  /** Pedidos DISTINTOS do cliente que contêm o item, no período (E3a). */
  pedidos_periodo?: number | null;
  /** Pedidos DISTINTOS do cliente no período (o mesmo em toda linha dele; nunca a soma dos itens). */
  pedidos_total_periodo?: number | null;
  compras_periodo: number;
  compras_hist: number;
  primeira: string | Date | null;
  ultima: string | Date | null;
  dias_sem_o_item: number | null;
  pedidos_sem_o_item: number | null;
  ritmo_dias: string | number | null;
  atraso_relativo: string | number | null;
  clientes_compram: number;
  valor_mercado: string | number | null;
  curva_mercado: "A" | "B" | "C" | null;
}

export interface ItemPortfolio {
  cod: string;
  nome: string | null;
  cadastro: CadastroItem;
  status: StatusItem;
  critico: boolean;
  valorPeriodo: number;
  qtdPeriodo: number;
  /** Quantos pedidos do período contêm o item (não soma entre itens). */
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
  /** itens vendidos fora do catálogo (não cadastrados / fora de linha): aparecem, mas não contam na cobertura. */
  foraDoCatalogo: number;
  /** itens comprados ÷ itens do catálogo (0–1). */
  cobertura: number | null;
  /** o mesmo, pesado pelo valor que a indústria vende de cada item (0–1). */
  coberturaPonderada: number | null;
  /** classe A da curva da indústria que ele não comprou no período. */
  criticos: number;
  valorPeriodo: number;
  /** Peças (soma das quantidades) do período, inteiro (E3a). */
  pecasPeriodo: number;
  /** Pedidos DISTINTOS do cliente no período, direto do banco: nunca a soma dos itens (E3a). */
  pedidosPeriodo: number;
  ritmoDias: number | null;
}

const n = (v: string | number | null | undefined): number =>
  v === null || v === undefined ? 0 : Number(v);
const iso = (d: string | Date | null): string | null =>
  d === null
    ? null
    : d instanceof Date
      ? d.toISOString().slice(0, 10)
      : String(d).slice(0, 10);

export function organizarPortfolio(linhas: LinhaPortfolio[]): {
  resumo: ResumoPortfolio;
  itens: ItemPortfolio[];
} {
  const itens: ItemPortfolio[] = linhas.map((l) => ({
    cod: l.cod,
    nome: l.pro_nome,
    cadastro: l.cadastro,
    status: l.status,
    critico:
      l.cadastro === "CATALOGO" &&
      l.curva_mercado === "A" &&
      l.status !== "COMPRA_ATUAL",
    valorPeriodo: n(l.valor_periodo),
    qtdPeriodo: n(l.qtd_periodo),
    pedidosPeriodo: n(l.pedidos_periodo),
    ultimaCompra: iso(l.ultima),
    diasSemOItem: l.dias_sem_o_item,
    pedidosSemOItem: l.pedidos_sem_o_item,
    clientesCompram: l.clientes_compram,
    curva: l.curva_mercado,
  }));

  const catalogo = linhas.filter((l) => l.cadastro === "CATALOGO");
  const comprados = catalogo.filter((l) => l.status === "COMPRA_ATUAL");
  const pesoTotal = catalogo.reduce((s, l) => s + n(l.valor_mercado), 0);
  const pesoComprado = comprados.reduce((s, l) => s + n(l.valor_mercado), 0);
  const ritmo = linhas.find((l) => l.ritmo_dias !== null)?.ritmo_dias;

  const resumo: ResumoPortfolio = {
    itensCatalogo: catalogo.length,
    compraAtual: comprados.length,
    deixouDeComprar: catalogo.filter((l) => l.status === "DEIXOU_DE_COMPRAR")
      .length,
    nuncaComprou: catalogo.filter((l) => l.status === "NUNCA_COMPROU").length,
    foraDoCatalogo: linhas.length - catalogo.length,
    cobertura:
      catalogo.length === 0 ? null : comprados.length / catalogo.length,
    coberturaPonderada: pesoTotal > 0 ? pesoComprado / pesoTotal : null,
    criticos: itens.filter((i) => i.critico).length,
    valorPeriodo: linhas.reduce((s, l) => s + n(l.valor_periodo), 0),
    pecasPeriodo: Math.round(linhas.reduce((s, l) => s + n(l.qtd_periodo), 0)),
    pedidosPeriodo: n(
      linhas.find((l) => l.pedidos_total_periodo != null)
        ?.pedidos_total_periodo,
    ),
    ritmoDias:
      ritmo === undefined || ritmo === null ? null : Math.round(Number(ritmo)),
  };
  return { resumo, itens };
}

/** Ordem de trabalho: críticos primeiro, depois o que mais vende no mercado — o REP começa pelo que mais pesa. */
export function ordenarParaTrabalho(itens: ItemPortfolio[]): ItemPortfolio[] {
  return [...itens].sort(
    (a, b) =>
      Number(b.critico) - Number(a.critico) ||
      b.valorPeriodo - a.valorPeriodo ||
      b.clientesCompram - a.clientesCompram ||
      a.cod.localeCompare(b.cod),
  );
}

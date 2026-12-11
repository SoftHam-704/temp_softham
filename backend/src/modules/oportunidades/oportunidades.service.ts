/**
 * Mapa de Oportunidades — a leitura pura do SQL (`oportunidades.sql.ts`): classifica cada item e monta o resumo.
 * Sem banco e sem Express (testável). Os números do SQL são fatos medidos; aqui só se ORGANIZA o que veio.
 *
 * UMA definição de "crítico" (o V1 tinha três, em lugares diferentes, e a tela e o servidor discordavam):
 *   crítico = o cliente NUNCA comprou o item no período E o mercado compra em pelo menos METADE dos meses do período
 *             (mínimo 3 meses) E pelo menos 3 outros clientes compram. O V1 fixava "6 meses", certo só para 12.
 *
 * Os outros estados, todos sobre o mesmo período:
 *   · oportunidade  = nunca comprou, o mercado compra, mas não chega a crítico;
 *   · compra pouco  = comprou, mas em menos da METADE dos meses em que um cliente que compra o item o compra
 *                     (o "ritmo do mercado" = meses-cliente ÷ clientes que compram — medido, sem projeção);
 *   · em dia        = compra no ritmo do mercado ou mais;
 *   · só dele       = ninguém mais compra (não é oportunidade, é exclusividade dele — fica à parte).
 *
 * A "régua" (`valorDeixado`) NÃO é previsão de venda: é o que um cliente que compra o item leva, em média, por mês
 * (valor ÷ meses-cliente) vezes os meses que faltam para o cliente chegar no ritmo do mercado. Ordena o trabalho;
 * não promete dinheiro (mesma disciplina do "em jogo" do Radar).
 */
export type StatusOportunidade =
  | "CRITICO"
  | "OPORTUNIDADE"
  | "COMPRA_POUCO"
  | "EM_DIA"
  | "SO_DELE"
  | "SEM_VENDA";

export const MIN_MESES_PERIODO = 3;
export const MIN_CLIENTES_MERCADO = 3;

export interface LinhaOportunidade {
  cod: string;
  pro_id: number | null;
  pro_nome: string | null;
  aplicacao: string | null;
  pro_grupo: number | null;
  grupo_nome: string | null;
  clientes_compram: number;
  meses_mercado: number;
  /** Meses em que ALGUÉM (ele incluído) comprou o item — a "Freq. Mercado" do V1. */
  meses_todos: number;
  pares_cli_mes: number;
  valor_mercado: string | number | null;
  qtd_mercado: string | number | null;
  meses_cliente: number;
  valor_cliente: string | number | null;
  qtd_cliente: string | number | null;
  /** Pedidos DISTINTOS (do mercado, sem ele) que contêm o item no período (E3a). */
  pedidos_mercado?: number | null;
  /** Pedidos DISTINTOS dele que contêm o item no período (E3a). */
  pedidos_cliente?: number | null;
  ultimo_mes: string | Date | null;
  curva_mercado: "A" | "B" | "C" | null;
  parecidos_compram: number;
  parecidos_total: number;
}

export interface ItemOportunidade {
  cod: string;
  proId: number | null;
  nome: string | null;
  grupo: string | null;
  aplicacao: string | null;
  status: StatusOportunidade;
  curva: "A" | "B" | "C" | null;
  clientesCompram: number;
  /** "Freq. Mercado" do V1: meses em que alguém (ele incluído) comprou. */
  freqMercado: number;
  /** "Gap" do V1: freqMercado − meses dele. */
  gapFreq: number;
  /** "Captação" do V1: a fatia dele nas unidades vendidas do item (0–100). */
  captacaoPct: number;
  /** Quantos dos clientes MAIS PARECIDOS com ele (os que compram os mesmos itens) compram este. */
  parecidosCompram: number;
  mesesMercado: number;
  /** Quantos meses, em média, um cliente que compra o item o compra no período (medido). */
  mesesTipicos: number;
  mesesCliente: number;
  qtdMercado: number;
  qtdCliente: number;
  /** Pedidos que contêm o item: o mercado (sem ele) e ele. Um pedido tem vários itens: NÃO some entre itens. */
  pedidosMercado: number;
  pedidosCliente: number;
  valorMercado: number;
  valorCliente: number;
  ultimaCompra: string | null;
  /** Régua: R$ que um cliente que compra o item leva por mês. `null` sem base. */
  refMensal: number | null;
  /** Régua: refMensal × meses que faltam para o ritmo do mercado. 0 se já está no ritmo. */
  valorDeixado: number;
  /** A mesma régua em peças (inteiro) e em pedidos (1 casa): peças ou pedidos que um cliente que compra o item leva por mês × meses que faltam. */
  pecasDeixadas: number;
  pedidosDeixados: number;
}

export interface ResumoOportunidades {
  /** "Produtos no Portfólio" do V1: itens na lista (mercado, dele e, se pedido, o catálogo inteiro). */
  totalItens: number;
  /** "Gap total (unidades)" do V1: unidades que o mercado levou dos itens em que ele tem lacuna, menos o que ele levou. */
  gapUnidades: number;
  /** Quantos clientes parecidos foram achados (até 15; 0 = cliente com poucos itens, sem base para comparar). */
  parecidosTotal: number;
  mesesPeriodo: number;
  limiarCritico: number;
  itensMercado: number;
  criticos: number;
  oportunidades: number;
  compraPouco: number;
  emDia: number;
  soDele: number;
  /** Itens do mercado que o cliente compra ÷ itens do mercado (0–1). */
  captacao: number | null;
  /** Régua somada dos críticos / de todas as lacunas (crítico + oportunidade + compra pouco). */
  valorDeixadoCriticos: number;
  valorDeixadoTotal: number;
  /** A régua em peças (soma é permitida: peça é medida aditiva). Em pedidos NÃO há soma: um pedido tem vários itens. */
  pecasDeixadasCriticos: number;
  pecasDeixadasTotal: number;
}

const num = (v: unknown): number => {
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : 0;
};
const iso = (v: string | Date | null | undefined): string | null => {
  if (!v) return null;
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  return String(v).slice(0, 10);
};

/** Meses de calendário que o período toca (jan/15 a mar/10 = 3). */
export function mesesDoPeriodo(de: string, ate: string): number {
  const [ya, ma] = de.split("-").map(Number);
  const [yb, mb] = ate.split("-").map(Number);
  return (yb - ya) * 12 + (mb - ma) + 1;
}

export function limiarCritico(mesesPeriodo: number): number {
  return Math.max(MIN_MESES_PERIODO, Math.ceil(mesesPeriodo / 2));
}

export function classificar(
  l: LinhaOportunidade,
  mesesPeriodo: number,
): Pick<
  ItemOportunidade,
  | "status"
  | "mesesTipicos"
  | "refMensal"
  | "valorDeixado"
  | "pecasDeixadas"
  | "pedidosDeixados"
> {
  const limiar = limiarCritico(mesesPeriodo);
  const mesesTipicos =
    l.clientes_compram > 0 ? l.pares_cli_mes / l.clientes_compram : 0;
  const valorMercado = num(l.valor_mercado);
  const refMensal = l.pares_cli_mes > 0 ? valorMercado / l.pares_cli_mes : null;
  const mercadoReal = l.clientes_compram >= MIN_CLIENTES_MERCADO;

  let status: StatusOportunidade;
  if (l.clientes_compram === 0)
    status = l.meses_cliente > 0 ? "SO_DELE" : "SEM_VENDA";
  else if (l.meses_cliente === 0) {
    status =
      mercadoReal && l.meses_mercado >= limiar ? "CRITICO" : "OPORTUNIDADE";
  } else if (mercadoReal && l.meses_cliente < mesesTipicos * 0.5)
    status = "COMPRA_POUCO";
  else status = "EM_DIA";

  const faltam =
    status === "CRITICO" ||
    status === "OPORTUNIDADE" ||
    status === "COMPRA_POUCO"
      ? Math.max(0, mesesTipicos - l.meses_cliente)
      : 0;
  const valorDeixado =
    refMensal !== null ? Math.round(refMensal * faltam * 100) / 100 : 0;
  const porClienteMes = (x: number | string | null | undefined) =>
    l.pares_cli_mes > 0 ? (num(x) / l.pares_cli_mes) * faltam : 0;
  return {
    status,
    mesesTipicos: Math.round(mesesTipicos * 10) / 10,
    refMensal,
    valorDeixado,
    pecasDeixadas: Math.round(porClienteMes(l.qtd_mercado)),
    pedidosDeixados: Math.round(porClienteMes(l.pedidos_mercado) * 10) / 10,
  };
}

const ORDEM: Record<StatusOportunidade, number> = {
  CRITICO: 0,
  COMPRA_POUCO: 1,
  OPORTUNIDADE: 2,
  EM_DIA: 3,
  SO_DELE: 4,
  SEM_VENDA: 5,
};

export function organizarOportunidades(
  rows: LinhaOportunidade[],
  de: string,
  ate: string,
): { resumo: ResumoOportunidades; itens: ItemOportunidade[] } {
  const mesesPeriodo = mesesDoPeriodo(de, ate);
  const itens: ItemOportunidade[] = rows.map((l) => {
    const c = classificar(l, mesesPeriodo);
    return {
      cod: l.cod,
      proId: l.pro_id,
      nome: l.pro_nome,
      grupo: l.grupo_nome,
      aplicacao: l.aplicacao,
      status: c.status,
      curva: l.curva_mercado,
      clientesCompram: l.clientes_compram,
      freqMercado: l.meses_todos,
      gapFreq: Math.max(0, l.meses_todos - l.meses_cliente),
      captacaoPct:
        num(l.qtd_mercado) + num(l.qtd_cliente) > 0
          ? Math.round(
              (1000 * num(l.qtd_cliente)) /
                (num(l.qtd_mercado) + num(l.qtd_cliente)),
            ) / 10
          : 0,
      parecidosCompram: l.parecidos_compram,
      mesesMercado: l.meses_mercado,
      mesesTipicos: c.mesesTipicos,
      mesesCliente: l.meses_cliente,
      qtdMercado: num(l.qtd_mercado),
      qtdCliente: num(l.qtd_cliente),
      pedidosMercado: num(l.pedidos_mercado),
      pedidosCliente: num(l.pedidos_cliente),
      valorMercado: num(l.valor_mercado),
      valorCliente: num(l.valor_cliente),
      ultimaCompra: iso(l.ultimo_mes),
      refMensal: c.refMensal,
      valorDeixado: c.valorDeixado,
      pecasDeixadas: c.pecasDeixadas,
      pedidosDeixados: c.pedidosDeixados,
    };
  });

  // ordem de trabalho: o status (crítico primeiro), depois o que mais pesa (régua), depois quem mais compra
  itens.sort(
    (a, b) =>
      ORDEM[a.status] - ORDEM[b.status] ||
      b.parecidosCompram - a.parecidosCompram ||
      b.valorDeixado - a.valorDeixado ||
      b.clientesCompram - a.clientesCompram ||
      a.cod.localeCompare(b.cod),
  );

  const doMercado = itens.filter(
    (i) => i.status !== "SO_DELE" && i.status !== "SEM_VENDA",
  );
  const conta = (s: StatusOportunidade) =>
    itens.filter((i) => i.status === s).length;
  const compra = doMercado.filter((i) => i.mesesCliente > 0).length;
  const soma = (xs: ItemOportunidade[]) =>
    Math.round(xs.reduce((s, i) => s + i.valorDeixado, 0) * 100) / 100;
  const lacuna = itens.filter(
    (i) =>
      i.status === "CRITICO" ||
      i.status === "OPORTUNIDADE" ||
      i.status === "COMPRA_POUCO",
  );
  const resumo: ResumoOportunidades = {
    totalItens: itens.length,
    gapUnidades: Math.round(
      lacuna.reduce((t, i) => t + Math.max(0, i.qtdMercado - i.qtdCliente), 0),
    ),
    parecidosTotal: rows[0]?.parecidos_total ?? 0,
    mesesPeriodo,
    limiarCritico: limiarCritico(mesesPeriodo),
    itensMercado: doMercado.length,
    criticos: conta("CRITICO"),
    oportunidades: conta("OPORTUNIDADE"),
    compraPouco: conta("COMPRA_POUCO"),
    emDia: conta("EM_DIA"),
    soDele: conta("SO_DELE"),
    captacao: doMercado.length > 0 ? compra / doMercado.length : null,
    valorDeixadoCriticos: soma(itens.filter((i) => i.status === "CRITICO")),
    valorDeixadoTotal: soma(itens),
    pecasDeixadasCriticos: itens
      .filter((i) => i.status === "CRITICO")
      .reduce((t, i) => t + i.pecasDeixadas, 0),
    pecasDeixadasTotal: itens.reduce((t, i) => t + i.pecasDeixadas, 0),
  };
  return { resumo, itens };
}

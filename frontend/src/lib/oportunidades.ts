/**
 * Mapa de Oportunidades — funções PURAS da tela: a frase de leitura dos números, o texto para mandar ao cliente, as linhas
 * por família e a matriz do Excel. Os números vêm do backend (`/oportunidades/cliente`, provado contra o cubo de Vendas até
 * o centavo); aqui só se APRESENTA. A "régua" nunca é chamada de previsão: é o que um cliente que compra o item leva por mês.
 *
 * Fidelidade ao V1 (`MapaOportunidades.tsx`): as colunas e o vocabulário que o REP da RO já conhece continuam — Aplicação,
 * Freq. Mercado, Freq. Cliente, Gap com nível (Crítico · Atenção · Bom · Baixo), Qtd Mercado, PDVs, preço com IPI+ST,
 * Qtd Cliente e Captação. O que é novo (clientes parecidos, a régua e a leitura da IRIS) vem DEPOIS delas.
 */
import type { Matriz } from "./pivot/paraMatriz";

export type StatusOportunidade =
  "CRITICO" | "OPORTUNIDADE" | "COMPRA_POUCO" | "EM_DIA" | "SO_DELE" | "SEM_VENDA";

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
  parecidosCompram: number;
  mesesMercado: number;
  mesesTipicos: number;
  mesesCliente: number;
  qtdMercado: number;
  qtdCliente: number;
  /** Pedidos que contêm o item: o mercado (sem ele) e ele (E3a). Um pedido tem vários itens: não soma entre itens. */
  pedidosMercado: number;
  pedidosCliente: number;
  valorMercado: number;
  valorCliente: number;
  ultimaCompra: string | null;
  refMensal: number | null;
  valorDeixado: number;
  /** A mesma régua em peças (inteiro) e em pedidos (1 casa), prontas do servidor (E3a). */
  pecasDeixadas: number;
  pedidosDeixados: number;
}

export interface ResumoOportunidades {
  /** "Produtos no Portfólio" do V1. */
  totalItens: number;
  /** "Gap total (unidades)" do V1. */
  gapUnidades: number;
  parecidosTotal: number;
  mesesPeriodo: number;
  limiarCritico: number;
  itensMercado: number;
  criticos: number;
  oportunidades: number;
  compraPouco: number;
  emDia: number;
  soDele: number;
  captacao: number | null;
  valorDeixadoCriticos: number;
  valorDeixadoTotal: number;
  /** A régua em peças (soma permitida: peça é aditiva). Em pedidos não há soma entre itens. */
  pecasDeixadasCriticos: number;
  pecasDeixadasTotal: number;
}

export const ROTULO_STATUS: Record<StatusOportunidade, string> = {
  CRITICO: "Crítico",
  OPORTUNIDADE: "Oportunidade",
  COMPRA_POUCO: "Compra pouco",
  EM_DIA: "Em dia",
  SO_DELE: "Só dele",
  SEM_VENDA: "Sem venda",
};

/** O "nível" que o V1 mostrava (Crítico · Atenção · Bom · Baixo), derivado da definição ÚNICA de status. */
export function nivelV1(s: StatusOportunidade): "Crítico" | "Atenção" | "Bom" | "Baixo" {
  return s === "CRITICO"
    ? "Crítico"
    : s === "COMPRA_POUCO" || s === "OPORTUNIDADE"
      ? "Atenção"
      : s === "EM_DIA"
        ? "Bom"
        : "Baixo";
}

const brl0 = (n: number) =>
  n.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
const pct0 = (x: number) => `${Math.round(x * 100)}%`;
const plural = (n: number, um: string, varios: string) =>
  `${n.toLocaleString("pt-BR")} ${n === 1 ? um : varios}`;

/** A manchete: a conclusão em uma frase, com os fatos que a sustentam (nada projetado). */
export function leituraOportunidades(
  r: ResumoOportunidades,
  cliente: string,
  industria: string,
  metrica: "valores" | "pecas" | "pedidos" = "valores",
): string {
  if (r.itensMercado === 0)
    return `Nenhum outro cliente comprou ${industria} neste período — não há mercado para comparar com ${cliente}.`;
  // sem nenhuma compra dele nesta indústria não há como achar clientes parecidos: a lista é só o que o mercado mais compra
  if (r.parecidosTotal === 0 && (r.captacao ?? 0) === 0)
    return `${cliente} não comprou de ${industria} neste período, então não há como achar clientes parecidos com ele. A lista mostra o que o mercado mais compra — serve de vitrine para a primeira conversa.`;
  const partes = [
    `${cliente} compra ${pct0(r.captacao ?? 0)} dos itens de ${industria} que o mercado compra.`,
  ];
  if (r.criticos > 0)
    partes.push(
      `${plural(r.criticos, "item crítico", "itens críticos")}: o mercado compra, ele nunca comprou` +
        /* a régua acompanha a métrica; em pedidos não há soma entre itens (um pedido tem vários), então a frase não a cita */
        (metrica === "valores" && r.valorDeixadoCriticos > 0
          ? ` (${brl0(r.valorDeixadoCriticos)} de referência).`
          : metrica === "pecas" && r.pecasDeixadasCriticos > 0
            ? ` (${r.pecasDeixadasCriticos.toLocaleString("pt-BR")} peças de referência).`
            : "."),
    );
  else partes.push("Nenhum item crítico — ele não deixa de comprar nada de peso.");
  if (r.compraPouco > 0)
    partes.push(
      `${plural(r.compraPouco, "item que compra", "itens que compra")} bem abaixo do ritmo de quem compra.`,
    );
  return partes.join(" ");
}

/** Linhas de produto (família). `v1`: a ordem do V1 (mais unidades vendidas no mercado primeiro);
 *  `trabalho`: onde mais faltam críticos primeiro. */
export interface FamiliaOportunidade {
  grupo: string;
  itens: ItemOportunidade[];
  criticos: number;
  valorDeixado: number;
  pecasDeixadas: number;
  qtdMercado: number;
}

export function agruparPorLinha(
  itens: ItemOportunidade[],
  ordem: "v1" | "trabalho" = "trabalho",
): FamiliaOportunidade[] {
  const m = new Map<string, FamiliaOportunidade>();
  for (const i of itens) {
    const g = i.grupo ?? "SEM GRUPO";
    const f = m.get(g) ?? {
      grupo: g,
      itens: [],
      criticos: 0,
      valorDeixado: 0,
      pecasDeixadas: 0,
      qtdMercado: 0,
    };
    f.itens.push(i);
    if (i.status === "CRITICO") f.criticos++;
    f.valorDeixado += i.valorDeixado;
    f.pecasDeixadas += i.pecasDeixadas;
    f.qtdMercado += i.qtdMercado;
    m.set(g, f);
  }
  const fams = [...m.values()];
  if (ordem === "v1") {
    for (const f of fams)
      f.itens.sort((a, b) => b.qtdMercado - a.qtdMercado || a.cod.localeCompare(b.cod));
    return fams.sort(
      (a, b) => b.qtdMercado - a.qtdMercado || a.grupo.localeCompare(b.grupo, "pt-BR"),
    );
  }
  return fams.sort(
    (a, b) =>
      b.criticos - a.criticos ||
      b.valorDeixado - a.valorDeixado ||
      a.grupo.localeCompare(b.grupo, "pt-BR"),
  );
}

/** Texto para o REP colar numa mensagem: só fatos (código e nome), por linha de produto, sem preço e sem régua. */
export function textoParaOCliente(
  itens: ItemOportunidade[],
  cliente: string,
  industria: string,
  max = 15,
): string {
  const alvo = itens.filter((i) => i.status === "CRITICO").slice(0, max);
  if (alvo.length === 0) return "";
  const linhas = agruparPorLinha(alvo).flatMap((f) => [
    `${f.grupo}:`,
    ...f.itens.map((i) => `  • ${i.cod}${i.nome ? ` — ${i.nome}` : ""}`),
  ]);
  return [
    `${cliente}: itens de ${industria} que outros clientes compram com frequência e você ainda não levou:`,
    ...linhas,
  ].join("\n");
}

export interface PrecoDoItem {
  preco: number;
  preco_com_imposto: number;
}

/** O Excel do V1 (Família, Código, Aplicação, Freq., Gap, Qtd, PDVs, preços, Captação, Nível) + o que é novo no fim. */
export function matrizOportunidades(
  itens: ItemOportunidade[],
  precos?: Map<string, PrecoDoItem> | null,
): Matriz {
  const extras = ["Família", "Item", "Aplicação", "Nível"];
  const colunas = [
    { medida: "fm", rotulo: "Freq. Mercado", formato: "inteiro" as const, total: false },
    { medida: "fc", rotulo: "Freq. Cliente", formato: "inteiro" as const, total: false },
    { medida: "gap", rotulo: "Gap Frequência", formato: "inteiro" as const, total: false },
    { medida: "qm", rotulo: "Qtd Mercado", formato: "inteiro" as const, total: false },
    { medida: "pdv", rotulo: "PDVs", formato: "inteiro" as const, total: false },
    { medida: "pl", rotulo: "Preço líquido", formato: "moeda" as const, total: false },
    { medida: "pi", rotulo: "Preço c/ IPI+ST", formato: "moeda" as const, total: false },
    { medida: "qc", rotulo: "Qtd Cliente", formato: "inteiro" as const, total: false },
    { medida: "cap", rotulo: "% Captação", formato: "decimal" as const, total: false },
    { medida: "par", rotulo: "Parecidos que compram", formato: "inteiro" as const, total: false },
    { medida: "ref", rotulo: "Em jogo no período (R$)", formato: "moeda" as const, total: false },
  ];
  return {
    cabecalhos: [["Código", ...extras, ...colunas.map((c) => c.rotulo)]],
    mesclagens: [],
    colunas,
    nExtras: extras.length,
    linhas: itens.map((i) => {
      const p = precos?.get(i.cod);
      return {
        id: i.cod,
        tipo: "folha" as const,
        nivel: 1,
        rotulo: i.cod,
        extras: [i.grupo, i.nome, i.aplicacao, nivelV1(i.status)],
        valores: [
          i.freqMercado,
          i.mesesCliente,
          i.gapFreq,
          Math.round(i.qtdMercado),
          i.clientesCompram,
          p?.preco ?? null,
          p?.preco_com_imposto ?? null,
          Math.round(i.qtdCliente),
          i.captacaoPct,
          i.parecidosCompram,
          i.valorDeixado > 0 ? i.valorDeixado : null,
        ],
      };
    }),
  };
}

/* ══ Ajuda para LER o mapa (tooltips) ══════════════════════════════════════════════════════════════════════════ */

export const AJUDA_ABA: Record<StatusOportunidade | "TODOS", string> = {
  TODOS:
    "Tudo o que o mercado compra ou ele compra, na ordem do V1: as linhas que mais vendem primeiro.",
  CRITICO:
    "O cliente nunca comprou o item neste período, e o mercado compra em pelo menos metade dos meses (mínimo 3), com pelo menos 3 outros clientes. É por onde começar.",
  COMPRA_POUCO:
    "Ele compra, mas em menos da metade dos meses em que um cliente que compra o item o compra. Está levando menos do que o ritmo do mercado.",
  OPORTUNIDADE:
    "Ele nunca comprou, o mercado compra, mas ainda sem a força de um crítico (compra em poucos meses ou poucos clientes).",
  EM_DIA: "Ele compra no ritmo de quem compra, ou mais. Não há lacuna aqui.",
  SO_DELE:
    "Só ele compra este item (nenhum outro cliente no escopo escolhido). Exclusividade dele, não oportunidade.",
  SEM_VENDA:
    "Itens do catálogo que ninguém comprou neste período (aparecem só se você pedir o catálogo inteiro).",
};

export const AJUDA_COLUNA = {
  aplicacao: "A que veículo ou aplicação o item serve, como está no cadastro.",
  freqMercado: "Em quantos meses do período alguém (ele incluído) comprou o item.",
  freqCliente: "Em quantos meses do período este cliente comprou o item.",
  gap: "Freq. Mercado menos Freq. Cliente, com o nível: Crítico, Atenção, Bom ou Baixo.",
  qtdMercado: "Unidades que o mercado comprou do item no período, sem contar ele.",
  pdvs: "Quantos outros clientes compraram o item (PDVs = pontos de venda).",
  preco:
    "O preço que este cliente paga hoje por unidade, COM IPI e ST, na tabela e na política dele (o mesmo cálculo do pedido). Passe o mouse para ver o líquido. Sem tabela cadastrada para ele, não há preço.",
  qtdCliente: "Unidades que este cliente comprou do item no período.",
  pedidosMercado:
    "Em quantos pedidos do período o mercado (sem ele) levou o item. Um pedido tem vários itens, então esta coluna não soma.",
  pedidosCliente: "Em quantos pedidos do período este cliente levou o item.",
  captacao:
    "A fatia dele nas unidades vendidas do item (o que ele levou dividido pelo total vendido).",
  parecidos:
    "Dos clientes MAIS PARECIDOS com ele (os que compram os mesmos itens que ele), quantos compram este. É o sinal mais forte: não é o mercado inteiro, é quem se comporta como ele.",
  deixado:
    "Régua de prioridade, NÃO previsão de venda: o que um cliente que compra o item leva por mês, vezes os meses que faltam para ele chegar no ritmo do mercado.",
  deixadoPecas:
    "Régua de prioridade, NÃO previsão de venda: as peças que um cliente que compra o item leva por mês, vezes os meses que faltam para ele chegar no ritmo do mercado.",
  deixadoPedidos:
    "Régua de prioridade, NÃO previsão de venda: os pedidos com este item que um cliente que o compra faz por mês, vezes os meses que faltam para ele chegar no ritmo do mercado.",
} as const;

export const AJUDA_PARECIDOS =
  "Os 15 clientes que mais compram os mesmos itens que ele (mínimo de 3 itens em comum). Comparar com eles é mais justo do que com o mercado inteiro: uma oficina e uma rede grande não compram igual.";

export const UFS = [
  "AC",
  "AL",
  "AP",
  "AM",
  "BA",
  "CE",
  "DF",
  "ES",
  "GO",
  "MA",
  "MT",
  "MS",
  "MG",
  "PA",
  "PB",
  "PR",
  "PE",
  "PI",
  "RJ",
  "RN",
  "RS",
  "RO",
  "RR",
  "SC",
  "SP",
  "SE",
  "TO",
] as const;

/**
 * Mapa de Pedidos — funções PURAS da tela: filtro, agrupamento por indústria, leitura (o que importa agora), ajuda e a
 * matriz do Excel. Os números vêm do backend (`GET /estatisticas/pedidos`, provado contra o cubo de Vendas até o centavo).
 *
 * "Pedido" = situação P (feito, ainda sem baixa de faturamento); "Faturado" = F (o vocabulário do V1). Cotação NUNCA entra.
 *
 * 🔴 A TELA NUNCA CALCULA (E2 dos Mapas, 21/11/2026): o resumo (totais, em aberto, faturados, parados, "faturamento é
 * baixado aqui?") e a frase de abertura vêm PRONTOS do servidor, um para cada limite de "parado" (7, 15 e 30 dias), em
 * `resumos` (regra em `backend/src/modules/estatisticas/pedidos.derivados.ts`). Aqui ficam o filtro de exibição, o
 * agrupamento por indústria (soma de medida aditiva sobre a lista filtrada) e a matriz do Excel.
 *
 * 🔴 O ALERTA DE "PARADO" SÓ VALE ONDE O FATURAMENTO É BAIXADO. Medido no laboratório: 99% dos pedidos ficam em P para
 * sempre (os F são um punhado). Ali, "em aberto há 269 dias" não é indústria parada — é baixa que ninguém dá. Mostrar
 * isso como alarme seria número que parece certo e não é. Por isso `faturamentoRegistrado` (parte de F ≥ 20%, com
 * volume mínimo) decide: sem ele, a tela diz isso em palavras e NÃO aponta pedido parado.
 */
import type { Matriz } from "./pivot/paraMatriz";

export interface LinhaPedido {
  pedido: string;
  industria_id: number;
  industria: string;
  data: string;
  situacao: "P" | "F" | string;
  oc: string | null;
  cliente_id: number;
  cliente: string;
  vendedor: string | null;
  itens: number;
  qtd: number;
  bruto: number;
  ipi: number;
  liquido: number;
  faturado_em: string | null;
  nf: string | null;
  /** Só pedido P: dias desde a data do pedido até a última venda da base. */
  dias_aberto: number | null;
}

export const LIMITES_ABERTO = [7, 15, 30] as const;
export const LIMITE_PADRAO = 15;

export type FiltroSituacao = "todos" | "P" | "F";

export interface Recorte {
  situacao: FiltroSituacao;
  /** Mostra só os em aberto há mais do que o limite. */
  soParados: boolean;
  limiteDias: number;
  termo: string;
}

const sem = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLocaleLowerCase("pt-BR");

export const estaParado = (l: LinhaPedido, limiteDias: number): boolean =>
  l.situacao === "P" && l.dias_aberto !== null && l.dias_aberto >= limiteDias;

/** Filtra a lista (tudo local: a lista do período já veio inteira do servidor). */
export function filtrarPedidos(linhas: LinhaPedido[], r: Recorte): LinhaPedido[] {
  const termo = sem(r.termo.trim());
  return linhas.filter((l) => {
    if (r.situacao !== "todos" && l.situacao !== r.situacao) return false;
    if (r.soParados && !estaParado(l, r.limiteDias)) return false;
    if (!termo) return true;
    return [l.pedido, l.oc ?? "", l.cliente, l.vendedor ?? "", l.nf ?? ""].some((c) =>
      sem(c).includes(termo),
    );
  });
}

export interface GrupoIndustria {
  industriaId: number;
  industria: string;
  linhas: LinhaPedido[];
  liquido: number;
  bruto: number;
  ipi: number;
  itens: number;
  qtd: number;
}

export function agruparPorIndustria(linhas: LinhaPedido[]): GrupoIndustria[] {
  const m = new Map<number, GrupoIndustria>();
  for (const l of linhas) {
    const g = m.get(l.industria_id) ?? {
      industriaId: l.industria_id,
      industria: l.industria,
      linhas: [],
      liquido: 0,
      bruto: 0,
      ipi: 0,
      itens: 0,
      qtd: 0,
    };
    g.linhas.push(l);
    g.liquido += l.liquido;
    g.bruto += l.bruto;
    g.ipi += l.ipi;
    g.itens += l.itens;
    g.qtd += l.qtd;
    m.set(l.industria_id, g);
  }
  return [...m.values()].sort((a, b) => a.industria.localeCompare(b.industria, "pt-BR"));
}

/** O resumo de um limite de "parado" e a frase de abertura, como o servidor entrega (`resumos["7" | "15" | "30"]`). */
export interface ResumoPedidos {
  total: number;
  /** O faturamento é baixado aqui? Só então "em aberto há N dias" quer dizer indústria parada. */
  faturamento_registrado: boolean;
  parte_faturada: number;
  liquido: number;
  em_aberto: { n: number; valor: number };
  faturados: { n: number; valor: number };
  parados: { n: number; valor: number; mais_antigo: LinhaPedido | null };
  sem_itens: number;
  /** A frase de abertura da janela para este limite. */
  leitura: string;
  /** As peças do recorte (E3a): total, em aberto, faturados e parados. */
  pecas: { total: number; em_aberto: number; faturados: number; parados: number };
  /** A mesma frase medida em Peças e em Pedidos (E3a); em Valores é `leitura`. */
  leituras: { pecas: string; pedidos: string };
}

export const ROTULO_SITUACAO: Record<string, string> = { P: "Pedido", F: "Faturado" };

export const AJUDA = {
  situacao:
    "Pedido é o que foi feito. Faturado é o que a indústria já faturou, quando essa baixa é registrada no sistema.",
  oc: "Número da ordem de compra do cliente, quando ele informou.",
  aberto:
    "Quantos dias o pedido está sem baixa de faturamento, contados da data do pedido até a última venda registrada. Só aparece onde o faturamento é baixado.",
  liquido:
    "Soma dos itens do pedido, depois dos descontos. É o mesmo valor do Mapa de Vendas, então os totais conferem.",
  bruto: "Soma dos itens antes dos descontos.",
  ipi: "IPI do pedido, como está no cabeçalho.",
  itens: "Quantas linhas de produto o pedido tem. Clique no pedido para ver quais.",
  pecas: "Soma das quantidades dos itens do pedido (peças).",
  parados:
    "Pedidos sem faturar há mais dias do que o limite escolhido. São os que a indústria deixou parados: vale cobrar.",
} as const;

const dataBR = (iso: string | null) => (iso ? iso.split("-").reverse().join("/") : null);

/** A lista como `Matriz` (o exportador do Mapa de Vendas desenha): rótulo = pedido; textos como colunas extras. */
export function matrizPedidos(linhas: LinhaPedido[]): Matriz {
  const extras = ["Indústria", "Data", "OC", "Cliente", "Vendedor", "Situação", "Nota fiscal"];
  const colunas = [
    { medida: "dias", rotulo: "Dias em aberto", formato: "inteiro" as const, total: false },
    { medida: "itens", rotulo: "Itens", formato: "inteiro" as const, total: false },
    { medida: "qtd", rotulo: "Peças", formato: "inteiro" as const, total: false },
    { medida: "bruto", rotulo: "Total bruto", formato: "moeda" as const, total: false },
    { medida: "ipi", rotulo: "IPI", formato: "moeda" as const, total: false },
    { medida: "liquido", rotulo: "Total líquido", formato: "moeda" as const, total: false },
  ];
  return {
    cabecalhos: [["Pedido", ...extras, ...colunas.map((c) => c.rotulo)]],
    mesclagens: [],
    colunas,
    nExtras: extras.length,
    linhas: linhas.map((l, i) => ({
      id: `${l.industria_id}|${l.pedido}|${i}`,
      tipo: "folha" as const,
      nivel: 1,
      rotulo: l.pedido,
      extras: [
        l.industria,
        dataBR(l.data),
        l.oc,
        l.cliente,
        l.vendedor,
        ROTULO_SITUACAO[l.situacao] ?? l.situacao,
        l.nf,
      ],
      valores: [l.dias_aberto, l.itens, l.qtd, l.bruto, l.ipi, l.liquido],
    })),
  };
}

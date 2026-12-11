import { api } from "@/lib/api";

/* ============================================================
   LISTA «Pedidos de Venda» — filtros, ordenações e o RESUMO DO CLIENTE no detalhe (raspa R2, item 9).
   Tudo é decidido e calculado no SERVIDOR (`backend/src/modules/orders/pedido.lista.ts`, `pedido.resumoCliente.ts`): a tela
   só escolhe o filtro e exibe os textos prontos. V1 = modelo (`RepOne/src/modules/pedidos/pages/PedidosPage.tsx`):
   situações :1892-1902, ordenações :1915-1920 (no V1, no navegador e só sobre os 700 mais recentes), chip «A faturar» :2080-2092,
   curva ABC :711-719/:903 e histórico mensal :727-739/:847-895.
   ============================================================ */

/** Filtro de situação (o servidor aceita só estes; `E` = excluídos E e X). `Q` mora na janela «Fila de consolidação». */
export const SITUACOES_DA_LISTA = [
  { v: "Z", t: "Todos" },
  { v: "P", t: "Pedido" },
  { v: "C", t: "Cotação pendente" },
  { v: "A", t: "Cotação confirmada" },
  { v: "F", t: "Faturado" },
  { v: "G", t: "Garantia" },
  { v: "B", t: "Bonificação" },
  { v: "D", t: "Bonificação pendente" },
  { v: "N", t: "Notificação" },
  /* J = WhatsApp (V1) e o portal do lojista do V2: a mesma situação, o selo de cada pedido diz qual */
  { v: "J", t: "WhatsApp / Portal" },
  { v: "E", t: "Excluídos" },
] as const;

/** As 6 ordenações do V1 (o SERVIDOR ordena o período inteiro, antes do corte de 700). */
export const ORDENS_DA_LISTA = [
  { v: "recentes", t: "Mais recentes" },
  { v: "antigos", t: "Mais antigos" },
  { v: "valor-maior", t: "Maior valor" },
  { v: "valor-menor", t: "Menor valor" },
  { v: "saldo-maior", t: "Maior saldo a faturar" },
  { v: "parado-maior", t: "Parado há mais tempo" },
] as const;
export type OrdemDaLista = (typeof ORDENS_DA_LISTA)[number]["v"];

/** A ordem precisa do faturamento? (então a linha traz saldo e «parado há N dias» prontos) */
export const ordemComSaldo = (o: OrdemDaLista): boolean =>
  o === "saldo-maior" || o === "parado-maior";

/** Os parâmetros de `GET /orders` e `GET /orders/stats` para o filtro da tela (puro). */
export function paramsDaLista(f: {
  dataInicio: string;
  dataFim: string;
  situacao: string;
  ordem: OrdemDaLista;
  aFaturar: boolean;
  busca: string;
}): { lista: Record<string, string | number>; stats: Record<string, string | number> } {
  const lista: Record<string, string | number> = {
    dataInicio: f.dataInicio,
    dataFim: f.dataFim,
    limit: 700,
  };
  const stats: Record<string, string | number> = { dataInicio: f.dataInicio, dataFim: f.dataFim };
  if (f.situacao !== "Z") {
    lista.situacao = f.situacao;
    stats.situacao = f.situacao;
  }
  if (f.ordem !== "recentes") lista.ordem = f.ordem;
  if (f.aFaturar) {
    lista.pendentes = "1";
    stats.pendentes = "1";
  }
  if (f.busca) lista.pesquisa = f.busca;
  return { lista, stats };
}

/* ----------------------------- resumo do cliente ----------------------------- */

export interface CurvaDoCliente {
  classe: "A" | "B" | "C" | null;
  sem_compras: boolean;
  pct_txt: string | null;
  total_txt: string | null;
  total_industria_txt: string | null;
  posicao_txt: string | null;
  dica: string;
  periodo_txt: string;
  recorte_da_carteira: boolean;
}

export interface PontoMensal {
  rotulo: string;
  mes: string;
  /** só para DESENHAR (a tela não soma nem converte) */
  fat: number;
  fat_txt: string;
  qtd: number;
  qtd_txt: string;
}

export interface ResumoDoCliente {
  curva: CurvaDoCliente;
  historico: {
    pontos: PontoMensal[];
    fat_max_txt: string;
    qtd_max_txt: string;
    fat_total_txt: string;
    qtd_total_txt: string;
    vazio: boolean;
    janela_txt: string;
  };
}

/** `GET /orders/cliente-resumo` — curva ABC do cliente na indústria (no período da lista) + 12 meses. */
export async function resumoDoCliente(
  cliente: number,
  industria: number,
  inicio: string,
  fim: string,
  signal?: AbortSignal,
): Promise<ResumoDoCliente> {
  const r = await api.get("/orders/cliente-resumo", {
    params: { cliente, industria, inicio, fim },
    signal,
  });
  return r.data?.data as ResumoDoCliente;
}

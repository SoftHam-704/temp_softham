import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { num } from "../CrmWindow";

/* ============================================================
   homeDiaShared — "o DIA do REP" no Portal Executivo (Estação 04,
   P3/Lote C do handoff BI): os últimos mocks do home ("IRIS organizou
   seu dia", "Agenda de hoje", "Dica da IRIS") viram real aqui, sobre
   endpoints do backend V1 (proxy /api → 3001 — NÃO o backend V2-nativo
   `/bi`/`/crm`, porta 3002). Este dado é operacional/produto — nenhum
   hook aqui é BI-gated (não precisa de `podeUsarBi`).

   "Hoje" é sempre a data-calendário REAL do navegador (fuso do REP,
   BR) — nunca um "hoje" fabricado. No laboratório (dado congelado em
   2026-07-06) isso costuma dar zero/vazio para os cortes por DATA
   (pedidos/agenda de hoje): É O COMPORTAMENTO CERTO (vazio honesto),
   nunca um número velho fingindo ser de hoje. Já os pedidos do portal do
   lojista (J) e as cotações (C) são "estoque atual" — não bounded por data
   — então normalmente têm dado real mesmo no lab.

   retry:false em todo hook — o V1 é um serviço separado do V2-nativo e
   pode estar fora do ar; erro vira estado "não foi possível carregar"
   discreto na UI (routes/index.tsx), nunca crash nem skeleton eterno.
   ============================================================ */

/** YYYY-MM-DD no fuso LOCAL do navegador — nunca `toISOString()` puro
    (isso é UTC: à noite no fuso BR já "seria" o dia seguinte em UTC, e a
    comparação de "hoje" bateria com a data errada). */
export function hojeISO(): string {
  const d = new Date();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${mm}-${dd}`;
}

export type PedidoResumo = {
  ped_pedido: string;
  cli_nomred?: string | null;
  ped_totliq?: number | string | null;
  ped_data?: string | null;
  /* Vêm do mesmo `GET /orders` e só passaram a ser lidos com o grid de
     cotações (2026-08-29) — a marca e a contagem de itens são o que
     distingue uma proposta da outra na lista. */
  for_nomered?: string | null;
  ped_total_items?: number | string | null;
};

/** Pedidos do PORTAL DO LOJISTA (situação 'J' — o J vem de loJista: o
    lojista fez o pedido pelo portal e ele aguarda o REP conferir e aceitar;
    no V1 o mesmo J é rotulado WHATSAPP). Lista compacta (até 50,
    `GET /orders?situacao=J`) + o total honesto (`GET /orders/count-whatsapp`
    — nome de endpoint LEGADO; conta o mesmo `ped_situacao='J'` no backend,
    sem o teto do `limit` da listagem).
    Quem usa: o chip «pedidos do portal» da `FaixaDoDia` — CLICÁVEL, abre a
    janela Pedidos já filtrada em J, onde o REP confere (texto do lojista,
    linhas fora, avisos) e aceita. Este hook só LÊ; a ação mora na janela. */
export function usePedidosPortal(enabled = true) {
  return useQuery({
    /* `enabled=false` quando o grupo do usuário não vê Pedidos: a consulta nem sai (sem chuva de 403). */
    enabled,
    queryKey: ["v1", "orders", "pendentes-j"],
    queryFn: async (): Promise<{ itens: PedidoResumo[]; total: number }> => {
      const [lista, count] = await Promise.all([
        api.get("/orders", { params: { situacao: "J", limit: 50 } }),
        api.get("/orders/count-whatsapp"),
      ]);
      return {
        itens: (lista.data?.pedidos ?? []) as PedidoResumo[],
        total: num(count.data?.count),
      };
    },
    retry: false,
  });
}

/** Cotações em aberto (situação 'C') — só o total (o estoque atual de
    cotações aguardando retorno, não bounded por "hoje"): `orders/stats`
    já sabe contar por situação específica (`total_pedidos`). */
export function useCotacoesAbertas(enabled = true) {
  return useQuery({
    enabled,
    queryKey: ["v1", "orders", "cotacoes-c", "lista"],
    queryFn: async (): Promise<{
      itens: PedidoResumo[];
      total: number;
      valor: number;
      parcial: boolean;
    }> => {
      /* Duas chamadas de propósito, como no card do portal:
           · `/orders/stats` dá o total HONESTO (sem o teto do `limit`);
           · `/orders` dá as linhas para o grid.
         Contar `itens.length` daria 50 onde há 38 — ou 50 onde há 200. É o
         bug do "200 vs 281" que a casa já pagou; o total vem do campo, nunca
         do tamanho do array. */
      const [stats, lista] = await Promise.all([
        api.get("/orders/stats", { params: { situacao: "C" } }),
        api.get("/orders", { params: { situacao: "C", limit: 50 } }),
      ]);
      const itens = (lista.data?.pedidos ?? []) as PedidoResumo[];
      const total = num(stats.data?.data?.total_pedidos);
      return {
        itens,
        total,
        /* O valor soma o que VEIO. Quando a lista está truncada isso é um
           piso, não o total — e o `parcial` avisa para a tela dizer "+". */
        valor: itens.reduce((s, p) => s + num(p.ped_totliq), 0),
        parcial: total > itens.length,
      };
    },
    retry: false,
  });
}

/** Dias entre a data da cotação e hoje — é por ela que o grid ordena.
    Cotação velha é a que morre; valor alto sem idade não é urgência. */
export function diasEmAberto(data?: string | null): number | null {
  if (!data) return null;
  const d = new Date(String(data).slice(0, 10) + "T12:00:00");
  if (Number.isNaN(d.getTime())) return null;
  const hoje = new Date();
  return Math.max(0, Math.round((hoje.getTime() - d.getTime()) / 86_400_000));
}

/** Pedidos TRANSMITIDOS hoje (situação P/F por padrão do endpoint,
    `ped_data` = hoje-calendário) — total + faturamento do dia. */
export function usePedidosHoje(enabled = true) {
  const hoje = hojeISO();
  return useQuery({
    enabled,
    queryKey: ["v1", "orders", "stats", "hoje", hoje],
    queryFn: async (): Promise<{ total_pedidos: number; total_faturamento: number }> => {
      const { data } = await api.get("/orders/stats", {
        params: { dataInicio: hoje, dataFim: hoje },
      });
      return {
        total_pedidos: num(data?.data?.total_pedidos),
        total_faturamento: num(data?.data?.total_faturamento),
      };
    },
    retry: false,
  });
}

export type ProximoCompromisso = { titulo: string; hora_inicio: string | null; tipo: string };
export type AniversarioHoje = { con_nome: string; empresa: string; origem: string };

export type AgendaResumo = {
  tarefas_hoje: number;
  atrasadas: number;
  proximo_compromisso: ProximoCompromisso | null;
  aniversarios_hoje: AniversarioHoje[];
};

/** `GET /agenda/resumo` — tarefas de hoje, atrasadas, o próximo
    compromisso do dia e quem faz aniversário hoje (clientes + contatos
    de indústria, já resolvidos pelo backend). */
export function useAgendaResumo() {
  const hoje = hojeISO();
  return useQuery({
    queryKey: ["v1", "agenda", "resumo", hoje],
    queryFn: async (): Promise<AgendaResumo> => {
      const { data } = await api.get("/agenda/resumo");
      const d = data?.data ?? {};
      return {
        tarefas_hoje: num(d.tarefas_hoje),
        atrasadas: num(d.atrasadas),
        proximo_compromisso: d.proximo_compromisso ?? null,
        aniversarios_hoje: Array.isArray(d.aniversarios_hoje) ? d.aniversarios_hoje : [],
      };
    },
    retry: false,
  });
}

import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { lerHistorico, type HistoricoCliente } from "@/lib/raioXCliente";
import {
  lerPlacar,
  lerProdutos,
  lerVisitas,
  type PlacarDoMes,
  type ProdutosDaMarca,
  type VisitaDoCliente,
} from "@/lib/radarVendas";
import type { Followup } from "../CrmWindow";

/* ============================================================
   radarVendasDados — as consultas do painel lateral e do placar do Radar de
   Vendas. Cada hook usa uma rota que JÁ existia (histórico do cliente, visitas e
   promessas do CRM) ou uma das duas rotas aditivas (`/bi/radar-vendas/produtos`
   e `/placar`). As chaves de cache são as MESMAS do Raio-X de Clientes e da home,
   então o que já foi lido por lá não é pedido de novo.
   ============================================================ */

/** Placar do mês (rota aditiva). `null` = a rota não respondeu o contrato inteiro (a tela não finge). */
export function usePlacarDoMes() {
  return useQuery<PlacarDoMes | null>({
    queryKey: ["bi", "radar-vendas", "placar"],
    queryFn: async () => lerPlacar((await api.get("/bi/radar-vendas/placar")).data),
    staleTime: 60_000,
  });
}

/** O que o cliente comprava da marca, por produto (rota aditiva). */
export function useProdutosDaMarca(cliente: string, industria: string) {
  return useQuery<ProdutosDaMarca | null>({
    queryKey: ["bi", "radar-vendas", "produtos", cliente, industria],
    queryFn: async () =>
      lerProdutos(
        (await api.get("/bi/radar-vendas/produtos", { params: { cliente, industria } })).data,
      ),
    staleTime: 60_000,
  });
}

/** As outras marcas do cliente (e a última compra de cada uma) — a MESMA consulta do Raio-X de Clientes. */
export function useHistoricoDoCliente(cliente: string) {
  return useQuery<HistoricoCliente>({
    queryKey: ["cliente", "historico", cliente],
    queryFn: async () => lerHistorico((await api.get(`/clients/${cliente}/historico`)).data),
    staleTime: 60_000,
  });
}

/** Últimas visitas registradas do cliente (rota do CRM). */
export function useVisitasDoCliente(cliente: string) {
  return useQuery<VisitaDoCliente[]>({
    queryKey: ["crm", "visitas", cliente],
    queryFn: async () =>
      lerVisitas(
        (await api.get("/crm/visitas", { params: { cli_codigo: cliente, limit: 5 } })).data,
      ),
    staleTime: 60_000,
    retry: false,
  });
}

/** Promessas pendentes de TODOS os clientes — a mesma chave e o mesmo formato do card da home e do CRM, então o
 *  cache é compartilhado. Serve à marca "tem promessa" da fila e ao painel. */
export function useFollowupsPendentes() {
  const q = useQuery({
    queryKey: ["crm", "followups"],
    queryFn: async (): Promise<{ total: number; items: Followup[] }> => {
      const { data } = await api.get("/crm/followups");
      const items = (data?.data ?? []) as Followup[];
      return { total: Number(data?.total ?? items.length), items };
    },
  });
  const porCliente = React.useMemo(() => {
    const m = new Map<string, Followup[]>();
    for (const f of q.data?.items ?? []) {
      const k = String(f.cli_codigo);
      m.set(k, [...(m.get(k) ?? []), f]);
    }
    return m;
  }, [q.data]);
  return { ...q, porCliente };
}

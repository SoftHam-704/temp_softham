/* ============================================================
   RAIO-X do cliente — leitura do que as rotas devolvem.
   Nenhum cálculo de venda aqui, nenhum número inventado:
     · `GET /clients/:id/historico` (pedidos P e F): última compra por indústria
       e os últimos pedidos. Desde 02/11/2026 (F6, rotas de Clientes) a rota
       soma os ITENS (`ite_totliquido`, a regra de valor da casa) em `ped_totliq`
       e devolve o total real + `truncado` — antes devolvia o total do cabeçalho
       e cortava calada em 200 pedidos.
     · `GET /clients/:id/pulso`: série dos 12 meses (valor = soma dos itens,
       pedidos P/F), com `total_12m` e `pedidos_12m` já fechados pelo backend.
     · `GET /churn/carteira` (detector `churn.service`): só lista quem está EM
       RISCO. Estar fora da lista NÃO significa "saudável" — a tela não afirma.
   ============================================================ */

import { dataISO } from "@/lib/silencio";

export type CompraPorIndustria = { codigo: string; nome: string; ultimaCompra: string };
export type PedidoRecente = { numero: string; data: string; industria: string; valor: number };

export type HistoricoCliente = {
  /** AAAA-MM-DD da compra mais recente (P/F) ou null = sem compra */
  ultimaCompra: string | null;
  industrias: CompraPorIndustria[];
  pedidos: PedidoRecente[];
  /** true = a rota devolveu só os mais recentes (há mais pedidos que o limite) */
  truncado: boolean;
  /** total real de pedidos P/F do cliente (0 se a rota não informou) */
  totalPedidos: number;
};

const s = (v: unknown) => (v == null ? "" : String(v));

/** Resposta crua de `/clients/:id/historico` → modelo da tela (descarta linha sem data válida). */
export function lerHistorico(raw: unknown): HistoricoCliente {
  const r = (raw ?? {}) as {
    industrias?: unknown;
    pedidos?: unknown;
    truncado?: unknown;
    total_pedidos?: unknown;
  };
  const industrias: CompraPorIndustria[] = [];
  for (const x of Array.isArray(r.industrias) ? r.industrias : []) {
    const o = x as Record<string, unknown>;
    const d = dataISO(o.ultima_compra);
    if (d) industrias.push({ codigo: s(o.for_codigo), nome: s(o.for_nomered), ultimaCompra: d });
  }
  const pedidos: PedidoRecente[] = [];
  for (const x of Array.isArray(r.pedidos) ? r.pedidos : []) {
    const o = x as Record<string, unknown>;
    const d = dataISO(o.ped_data);
    if (d)
      pedidos.push({
        numero: s(o.ped_pedido),
        data: d,
        industria: s(o.for_nomered),
        valor: Number(o.ped_totliq) || 0,
      });
  }
  industrias.sort((a, b) => (a.ultimaCompra < b.ultimaCompra ? 1 : -1));
  pedidos.sort((a, b) => (a.data < b.data ? 1 : -1));
  const datas = [...industrias.map((i) => i.ultimaCompra), ...pedidos.map((p) => p.data)];
  const ultimaCompra = datas.length ? datas.reduce((a, b) => (a > b ? a : b)) : null;
  return {
    ultimaCompra,
    industrias,
    pedidos,
    truncado: r.truncado === true,
    totalPedidos: Number(r.total_pedidos) || 0,
  };
}

export type MesDoPulso = { mes: string; valor: number; pedidos: number };
export type PulsoCliente = { meses: MesDoPulso[]; total12m: number; pedidos12m: number };

/**
 * Resposta crua de `/clients/:id/pulso` → modelo da tela. Só aceita o contrato inteiro:
 * 12 meses `AAAA-MM`, valor/pedidos numéricos finitos e `total_12m`. Qualquer outra coisa → null
 * (a tela então diz que não conseguiu ler — nunca desenha barras de dado pela metade).
 */
export function lerPulso(raw: unknown): PulsoCliente | null {
  const r = (raw ?? {}) as { meses?: unknown; total_12m?: unknown; pedidos_12m?: unknown };
  if (!Array.isArray(r.meses) || r.meses.length !== 12) return null;
  const meses: MesDoPulso[] = [];
  for (const x of r.meses) {
    const o = (x ?? {}) as Record<string, unknown>;
    const valor = Number(o.valor);
    const pedidos = Number(o.pedidos);
    if (typeof o.mes !== "string" || !/^\d{4}-(0[1-9]|1[0-2])$/.test(o.mes)) return null;
    if (!Number.isFinite(valor) || !Number.isFinite(pedidos)) return null;
    meses.push({ mes: o.mes, valor, pedidos });
  }
  const total12m = Number(r.total_12m);
  const pedidos12m = Number(r.pedidos_12m);
  if (!Number.isFinite(total12m) || !Number.isFinite(pedidos12m)) return null;
  return { meses, total12m, pedidos12m };
}

const INICIAIS_MES = ["J", "F", "M", "A", "M", "J", "J", "A", "S", "O", "N", "D"];
const NOMES_MES = [
  "jan",
  "fev",
  "mar",
  "abr",
  "mai",
  "jun",
  "jul",
  "ago",
  "set",
  "out",
  "nov",
  "dez",
];

/** "2026-03" → "M" (inicial do mês, para o eixo das barras). */
export function inicialDoMes(mes: string): string {
  return INICIAIS_MES[Number(mes.slice(5, 7)) - 1] ?? "";
}

/** "2026-03" → "mar/2026" (para o título de cada barra). */
export function rotuloDoMes(mes: string): string {
  return `${NOMES_MES[Number(mes.slice(5, 7)) - 1] ?? ""}/${mes.slice(0, 4)}`;
}

/** O que o detector de churn diz de UM cliente (só existe se ele está na lista de risco). */
export type SinalDeRisco = {
  estado: string;
  motivo: string;
  valorEmRisco: number;
  diasParado: number | null;
};

/** Acha o cliente na lista de risco; ausente → null (a tela então NÃO diz nada: lista é só de risco e limitada). */
export function sinalDeRisco(raw: unknown, clienteId: string): SinalDeRisco | null {
  const lista = (raw as { emRisco?: unknown })?.emRisco;
  if (!Array.isArray(lista)) return null;
  const x = lista.find((c) => String((c as { clienteId?: unknown })?.clienteId) === clienteId) as
    Record<string, unknown> | undefined;
  if (!x) return null;
  return {
    estado: s(x.estado),
    motivo: s(x.motivo),
    valorEmRisco: Number(x.valorEmRisco) || 0,
    diasParado: x.diasParado == null ? null : Number(x.diasParado),
  };
}

export const ROTULO_ESTADO_CHURN: Record<string, string> = {
  SANGRANDO: "Sangrando",
  ENCOLHENDO: "Encolhendo",
  PERDIDO: "Perdido",
  ATRASADO: "Atrasado",
};

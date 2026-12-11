import {
  distribuirSuperficies,
  type SinalDoBloco,
  type Superficie,
} from "./painel/canvas/superficies";

/**
 * SUPERFÍCIE POR SINAL nas janelas MDI do BI (R3, 18/11/2026; war-games/bi-janela-mdi/outputs/fases/
 * BI-superficies-RODADA2-PLANO.md). Funções PURAS: cada janela diz o sinal dos seus cartões a partir do que ELA JÁ
 * decide (delta que o servidor entrega, tom que a janela já pintou, texto da IRIS) e `distribuirSuperficies` (o mesmo do
 * painel, limites 2 PAPEL / 2 MARCA / 1 MEIO-TOM) escolhe o fundo. Aqui nada é calculado nem reinterpretado: sem campo que
 * diga o sinal, o cartão é DADO (escura). "Vizinho" = ordem de leitura (linha por linha) dos cartões da janela.
 */

export type SuperficiesPorId = Readonly<Record<string, Superficie>>;

/** Os cartões na ordem de leitura → a superfície de cada um, por id. */
function mosaico(itens: readonly { id: string; sinal: SinalDoBloco }[]): SuperficiesPorId {
  const sups = distribuirSuperficies(itens.map((i) => i.sinal));
  return Object.fromEntries(itens.map((it, i) => [it.id, sups[i]!]));
}

/**
 * Sinal de um KPI com variação, sem faixa: a regra do `sinalDoWidget` kind "kpi" (queda = risco, alta = positivo,
 * zero/sem delta = neutro). `null`/`undefined`/NaN = a janela não recebeu variação = neutro.
 */
export function sinalDeDelta(delta: number | null | undefined): SinalDoBloco {
  if (typeof delta !== "number" || !Number.isFinite(delta) || delta === 0) return "neutro";
  return delta < 0 ? "risco" : "positivo";
}

/** O tom que a janela já pinta no cartão (`risk`/`attention`/`iris`) → sinal. É tom de CATEGORIA, decidido pela janela. */
export type TomDaJanela = "risk" | "attention" | "iris";
export function sinalDoTomDaJanela(tom: TomDaJanela): SinalDoBloco {
  if (tom === "risk") return "risco";
  if (tom === "attention") return "atencao";
  return "positivo";
}

/* ── Radar de Vendas ─────────────────────────────────────────────────────────────────────────────────────────────
   Os 4 cartões da faixa de cima têm tom FIXO por categoria (decidido pela janela): Clientes em risco = risk, R$ em
   jogo = iris, Marcas paradas = attention, Reconquistado no mês = iris. Hamilton, 18/11/2026: o tom de alerta só vira
   SINAL quando há o que alertar — contagem 0 (ou ainda sem dado) = escura, nunca papel de alerta "gritando" zero.
   A fila (DbGrid) e o painel lateral não são cartões do mosaico: ficam como estão (dado). */
export const CARTOES_DO_RADAR = [
  { id: "clientes-em-risco", tom: "risk" },
  { id: "em-jogo", tom: "iris" },
  { id: "marcas-paradas", tom: "attention" },
  { id: "reconquistado", tom: "iris" },
] as const satisfies readonly { id: string; tom: TomDaJanela }[];

export interface ContagensDoRadar {
  /** `kpis.clientes_em_risco` do servidor; `null` = ainda não chegou. */
  clientesEmRisco: number | null;
  /** `kpis.marcas_adormecidas` do servidor; `null` = ainda não chegou. */
  marcasParadas: number | null;
}

/** Alerta de categoria só vale com contagem > 0; zero ou sem dado = dado (escura). */
function alertaSeHouver(tom: "risk" | "attention", qtd: number | null): SinalDoBloco {
  return typeof qtd === "number" && Number.isFinite(qtd) && qtd > 0
    ? sinalDoTomDaJanela(tom)
    : "dado";
}

export function superficiesDoRadar(c: ContagensDoRadar): SuperficiesPorId {
  return mosaico(
    CARTOES_DO_RADAR.map((cartao) => ({
      id: cartao.id,
      sinal:
        cartao.id === "clientes-em-risco"
          ? alertaSeHouver("risk", c.clientesEmRisco)
          : cartao.id === "marcas-paradas"
            ? alertaSeHouver("attention", c.marcasParadas)
            : sinalDoTomDaJanela(cartao.tom),
    })),
  );
}

/* ── Evolução das vendas ────────────────────────────────────────────────────────────────────────────────────────
   Ordem de leitura: faixa de KPIs (vendas · pedidos · ticket · meta, quando há meta) · Evolução mensal · Corrida. */
export interface DadosDaEvolucao {
  deltaVendas: number | null;
  deltaPedidos: number | null;
  deltaTicket: number | null;
  /** `meta.pct` do servidor; `null` = sem meta no período (o cartão da meta nem aparece). Tom da janela: >= 100 iris, senão attention. */
  metaPct: number | null;
}

export function superficiesDaEvolucao(d: DadosDaEvolucao): SuperficiesPorId {
  const itens: { id: string; sinal: SinalDoBloco }[] = [
    { id: "vendas", sinal: sinalDeDelta(d.deltaVendas) },
    { id: "pedidos", sinal: sinalDeDelta(d.deltaPedidos) },
    { id: "ticket", sinal: sinalDeDelta(d.deltaTicket) },
  ];
  if (d.metaPct != null && Number.isFinite(d.metaPct))
    itens.push({
      id: "meta",
      sinal: sinalDoTomDaJanela(d.metaPct >= 100 ? "iris" : "attention"),
    });
  itens.push({ id: "evolucao-mensal", sinal: "dado" }, { id: "corrida", sinal: "dado" });
  return mosaico(itens);
}

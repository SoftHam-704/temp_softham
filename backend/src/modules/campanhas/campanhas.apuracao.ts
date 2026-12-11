/**
 * CAMPANHAS — as consultas de APURAÇÃO (base da simulação e realizado). Porte das SQL do V1
 * (`campaigns.controller.ts`: simulate / auto-progress), com a amarra de pedido da casa:
 *  - item ↔ pedido pelos DOIS campos (`ite_pedido`, `ite_industria`), sem TRIM (o V1 fazia TRIM e perdia o índice);
 *  - venda = situação P/F (`SITUACOES_DE_VENDA_SQL`) e nunca com data FUTURA (`vendaAteHojeSQL`, D-PF-05);
 *  - MIX conta famílias por `cad_prod.pro_grupo` via `ite_idproduto` (o V1 citava `produtos.pro_codigo`, tabela que o
 *    schema do V2 não tem).
 * Nada aqui escreve.
 */
import { SITUACOES_DE_VENDA_SQL } from "../../shared/situacaoPedido";
import { vendaAteHojeSQL } from "../../shared/pedidoComItens";
import type { TipoCampanha } from "./campanhas.regras";

export type Consulta = (
  sql: string,
  params?: unknown[],
) => Promise<{ rows: Record<string, unknown>[] }>;

const num = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

/** O escopo da apuração: FILIAL (só o cliente) ou GRUPO (todas as filiais da rede congelada na criação). */
export async function clientesDoEscopo(
  q: Consulta,
  escopo: string,
  cliente: number,
  rede: string | null,
): Promise<number[]> {
  const r = (rede ?? "").trim();
  if (escopo !== "GRUPO" || r === "") return [cliente];
  const f = await q("SELECT cli_codigo FROM clientes WHERE cli_redeloja = $1", [
    r,
  ]);
  const lista = f.rows.map((x) => num(x["cli_codigo"])).filter((n) => n > 0);
  return lista.length ? lista : [cliente];
}

const JUNCAO_VENDA = `FROM itens_ped i
  JOIN pedidos p ON p.ped_pedido = i.ite_pedido AND p.ped_industria = i.ite_industria
 WHERE p.ped_cliente = ANY($1::int[]) AND i.ite_industria = $2
   AND p.ped_data BETWEEN $3::date AND $4::date
   AND p.ped_situacao IN ${SITUACOES_DE_VENDA_SQL}
   AND ${vendaAteHojeSQL("p")}`;

/** Sell-in (o que o cliente comprou da indústria) em R$ e unidades. */
export async function sellIn(
  q: Consulta,
  clis: number[],
  ind: number,
  ini: string,
  fim: string,
): Promise<{ valor: number; qtd: number }> {
  const r = await q(
    `SELECT COALESCE(ROUND(SUM(i.ite_totliquido)::numeric, 2), 0) AS valor,
            COALESCE(SUM(i.ite_quant), 0) AS qtd
     ${JUNCAO_VENDA}`,
    [clis, ind, ini, fim],
  );
  return { valor: num(r.rows[0]?.["valor"]), qtd: num(r.rows[0]?.["qtd"]) };
}

/** Sell-out reportado (`crm_sellout`, um registro por mês) dentro da janela (meses cheios). */
export async function sellOut(
  q: Consulta,
  clis: number[],
  ind: number,
  ini: string,
  fim: string,
): Promise<{
  valor: number;
  qtd: number;
  meses: number;
  mesesComVenda: number;
}> {
  const r = await q(
    `SELECT COALESCE(ROUND(SUM(s.valor)::numeric, 2), 0) AS valor,
            COALESCE(SUM(s.quantidade), 0) AS qtd,
            COUNT(*)::int AS meses,
            COUNT(*) FILTER (WHERE s.valor > 0)::int AS com_venda
       FROM crm_sellout s
      WHERE s.cli_codigo = ANY($1::int[]) AND s.for_codigo = $2
        AND s.periodo >= DATE_TRUNC('month', $3::date)
        AND s.periodo <= DATE_TRUNC('month', $4::date)`,
    [clis, ind, ini, fim],
  );
  const l = r.rows[0] ?? {};
  return {
    valor: num(l["valor"]),
    qtd: num(l["qtd"]),
    meses: num(l["meses"]),
    mesesComVenda: num(l["com_venda"]),
  };
}

/** Cobertura de sell-out do par nos últimos 6 meses — sugere a base de apuração (decisões D5/D6 do V1). */
export async function coberturaSellOut(
  q: Consulta,
  cli: number,
  ind: number,
): Promise<{
  total: number;
  recentes: number;
  ultimoPeriodo: string | null;
  temCobertura: boolean;
  sugestaoBase: "SELL_IN" | "SELL_OUT";
}> {
  const r = await q(
    `SELECT COUNT(*)::int AS total,
            COUNT(*) FILTER (WHERE periodo >= DATE_TRUNC('month', CURRENT_DATE) - INTERVAL '6 months')::int AS recentes,
            MAX(periodo)::text AS ultimo
       FROM crm_sellout WHERE cli_codigo = $1 AND for_codigo = $2`,
    [cli, ind],
  );
  const l = r.rows[0] ?? {};
  const recentes = num(l["recentes"]);
  return {
    total: num(l["total"]),
    recentes,
    ultimoPeriodo: (l["ultimo"] as string | null) ?? null,
    temCobertura: recentes > 0,
    sugestaoBase: recentes > 0 ? "SELL_OUT" : "SELL_IN",
  };
}

/** O realizado pelo tipo e pela base (V1 `autoProgressHandler`). */
export async function realizadoDoTipo(
  q: Consulta,
  tipo: TipoCampanha,
  base: "SELL_IN" | "SELL_OUT",
  clis: number[],
  ind: number,
  ini: string,
  fim: string,
  venda: {
    sellIn: { valor: number; qtd: number };
    sellOut: { valor: number; qtd: number; mesesComVenda: number };
  },
): Promise<{ realizado: number; rotulo: string }> {
  const so = base === "SELL_OUT";
  if (tipo === "CRESCIMENTO")
    return so
      ? {
          realizado: venda.sellOut.valor,
          rotulo: "R$ vendido na ponta (sell-out)",
        }
      : { realizado: venda.sellIn.valor, rotulo: "R$ comprado (sell-in)" };
  if (tipo === "VOLUME")
    return so
      ? { realizado: venda.sellOut.qtd, rotulo: "unidades vendidas (sell-out)" }
      : { realizado: venda.sellIn.qtd, rotulo: "unidades compradas (sell-in)" };
  if (tipo === "POSITIVACAO") {
    if (so)
      return {
        realizado: venda.sellOut.mesesComVenda,
        rotulo: "meses com venda (sell-out)",
      };
    const r = await q(
      `SELECT COUNT(DISTINCT DATE_TRUNC('month', p.ped_data))::int AS n ${JUNCAO_VENDA}`,
      [clis, ind, ini, fim],
    );
    return {
      realizado: num(r.rows[0]?.["n"]),
      rotulo: "meses com pedido (sell-in)",
    };
  }
  const r = await q(
    `SELECT COUNT(DISTINCT pr.pro_grupo)::int AS n
     FROM itens_ped i
     JOIN pedidos p ON p.ped_pedido = i.ite_pedido AND p.ped_industria = i.ite_industria
     JOIN cad_prod pr ON pr.pro_id = i.ite_idproduto
    WHERE p.ped_cliente = ANY($1::int[]) AND i.ite_industria = $2
      AND p.ped_data BETWEEN $3::date AND $4::date
      AND p.ped_situacao IN ${SITUACOES_DE_VENDA_SQL}
      AND ${vendaAteHojeSQL("p")}
      AND pr.pro_grupo IS NOT NULL`,
    [clis, ind, ini, fim],
  );
  return {
    realizado: num(r.rows[0]?.["n"]),
    rotulo: "famílias compradas (sell-in)",
  };
}

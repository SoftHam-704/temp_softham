import { pedidoTemItensSQL } from "../../shared/pedidoComItens";
import { SITUACOES_DE_VENDA_SQL } from "../../shared/situacaoPedido";

/**
 * SQL e montagem pura das rotas de COMPRA do cliente (`ultima_compra` na lista,
 * `/pulso`, `/historico`). Mora aqui — fora do controller — para o teste e a
 * bateria de prova (`scripts/prove-rotas-clientes.ts`) usarem EXATAMENTE o SQL
 * que vai ao ar, e não uma cópia que pode divergir.
 *
 * Leis (CLAUDE.md): venda = pedido `P` ou `F` (`shared/situacaoPedido.ts`);
 * valor = `SUM(itens_ped.ite_totliquido)` (bruto menos descontos, IMPOSTOS
 * NUNCA — decisão de Hamilton, mesma do BI) e NÃO `pedidos.ped_totliq`, que é o
 * total do cabeçalho e diverge dos itens (medido no lab em 02/11/2026: 30 de
 * 4.623 pedidos P/F dos últimos 12 meses → R$ 76.087.458,75 pelo cabeçalho
 * contra R$ 76.071.835,77 pelos itens). Histórico de dinheiro NUNCA filtra por
 * cliente ativo: o que foi vendido foi vendido.
 */

/** Piso de sanidade de data — o pedido `MF002578` está gravado como
 *  `0202-10-27`. Mesma constante do `churn.service.ts`. */
export const DATA_MINIMA = "1990-01-01";

/** Teto de pedidos devolvidos por `/historico`. Acima disso a rota AVISA
 *  (`truncado: true` + `limite`) — nunca corta calada. O maior cliente do lab
 *  tem 238 pedidos em 12 meses; 1000 cobre o histórico de qualquer cliente
 *  medido, e o total real vem sempre das agregações, não da lista. */
export const HISTORICO_LIMITE = 1000;

/**
 * `ultima_compra` da lista: DATE como texto `YYYY-MM-DD` calculado NO SQL
 * (`to_char`), portanto independente do fuso do servidor e do `Date` que o
 * driver `pg` montaria — o front lê o dia sem conversão. `null` = nunca comprou
 * (pedido P/F com data válida). Subconsulta correlacionada, aplicada só às
 * linhas da PÁGINA (envolve a lista já paginada) e servida por índice em
 * `pedidos(ped_cliente, …)` quando existir — ver o relatório da missão.
 */
export const SQL_ULTIMA_COMPRA = `
  (SELECT to_char(MAX(p.ped_data), 'YYYY-MM-DD')
     FROM pedidos p
    WHERE p.ped_cliente = t.cli_codigo
      AND p.ped_situacao IN ${SITUACOES_DE_VENDA_SQL}
      AND p.ped_data >= DATE '${DATA_MINIMA}'
      AND ${pedidoTemItensSQL("p")}) AS ultima_compra`;

/**
 * Série dos 12 meses (mês corrente incluído, do mais antigo ao mais novo).
 * `$1` = código do cliente; `$2` = data de referência (NULL = hoje no servidor
 * do banco; só a bateria de prova passa uma data). Meses sem compra voltam com
 * valor 0 e pedidos 0 — o preenchimento é feito aqui, no SQL, com
 * `generate_series`, e não no JS. `valor` sai como texto de 2 casas
 * (`numeric`) para não perder centavo no caminho.
 * `pedidos` conta pedidos P/F do mês, inclusive os sem item (valor 0) — o
 * mesmo critério de contagem do `/historico`.
 *
 * ⚠️ ARREDONDAMENTO: `ite_totliquido` é `double precision` e 138 mil dos 368 mil
 * itens têm fração de centavo. Dinheiro arredonda UMA vez, no fim do que se
 * soma: cada mês é `ROUND(SUM)` do mês e `total_12m` é `ROUND(SUM)` dos 12
 * meses (coluna repetida em todas as linhas, via janela) — NÃO a soma dos meses
 * já arredondados, que pode destoar do total por alguns centavos (medido: até
 * 4 centavos em 3.780 meses-cliente). O total é o número que bate com o BI.
 */
export const SQL_PULSO = `
  WITH ref AS (
    SELECT date_trunc('month', COALESCE($2::date, CURRENT_DATE))::date AS fim
  ),
  meses AS (
    SELECT (ref.fim - make_interval(months => n))::date AS mes
      FROM ref, generate_series(11, 0, -1) AS n
  ),
  ped AS (
    SELECT p.ped_pedido, p.ped_industria,
           date_trunc('month', p.ped_data)::date AS mes
      FROM pedidos p, ref
     WHERE p.ped_cliente = $1
       AND p.ped_situacao IN ${SITUACOES_DE_VENDA_SQL}
       AND p.ped_data >= (ref.fim - make_interval(months => 11))
       AND p.ped_data <  (ref.fim + make_interval(months => 1))
       AND ${pedidoTemItensSQL("p")}
  ),
  val AS (
    SELECT ped.mes, SUM(i.ite_totliquido) AS valor
      FROM ped
      JOIN itens_ped i
        ON i.ite_pedido = ped.ped_pedido AND i.ite_industria = ped.ped_industria
     GROUP BY ped.mes
  ),
  qtd AS (SELECT mes, COUNT(*) AS pedidos FROM ped GROUP BY mes)
  SELECT to_char(m.mes, 'YYYY-MM')                          AS mes,
         ROUND(COALESCE(val.valor, 0)::numeric, 2)::text    AS valor,
         COALESCE(qtd.pedidos, 0)::int                      AS pedidos,
         ROUND(SUM(COALESCE(val.valor, 0)) OVER ()::numeric, 2)::text AS total_12m
    FROM meses m
    LEFT JOIN val ON val.mes = m.mes
    LEFT JOIN qtd ON qtd.mes = m.mes
   ORDER BY m.mes`;

/** `/historico` — lista (valor = soma dos ITENS; pedido sem item = 0). */
export const SQL_HISTORICO_PEDIDOS = `
  SELECT p.ped_pedido, p.ped_data,
         COALESCE((SELECT SUM(i.ite_totliquido)
                     FROM itens_ped i
                    WHERE i.ite_pedido = p.ped_pedido
                      AND i.ite_industria = p.ped_industria), 0) AS ped_totliq,
         COALESCE(f.for_nomered, f.for_nome, '') AS for_nomered
    FROM pedidos p
    LEFT JOIN fornecedores f ON f.for_codigo = p.ped_industria
   WHERE p.ped_cliente = $1
     AND p.ped_situacao IN ${SITUACOES_DE_VENDA_SQL}
     AND ${pedidoTemItensSQL("p")}
   ORDER BY p.ped_data DESC, p.ped_numero DESC
   LIMIT ${HISTORICO_LIMITE}`;

/** `/historico` — o TOTAL REAL (todos os pedidos P/F do cliente, sem o limite). */
export const SQL_HISTORICO_TOTAIS = `
  SELECT (SELECT COUNT(*)
            FROM pedidos p
           WHERE p.ped_cliente = $1
             AND p.ped_situacao IN ${SITUACOES_DE_VENDA_SQL}
             AND ${pedidoTemItensSQL("p")})::int AS total_pedidos,
         ROUND(COALESCE((SELECT SUM(i.ite_totliquido)
                           FROM pedidos p
                           JOIN itens_ped i
                             ON i.ite_pedido = p.ped_pedido
                            AND i.ite_industria = p.ped_industria
                          WHERE p.ped_cliente = $1
                            AND p.ped_situacao IN ${SITUACOES_DE_VENDA_SQL}), 0)::numeric, 2)::text AS valor_total`;

export interface PulsoMes {
  /** `YYYY-MM`. */
  mes: string;
  /** SUM(ite_totliquido) do mês, em reais (2 casas). 0 = sem compra. */
  valor: number;
  /** Pedidos P/F do mês. */
  pedidos: number;
}

/** Monta o corpo de `GET /clients/:id/pulso` a partir das linhas do SQL.
 *  `total_12m` vem do SQL (arredondado uma vez); `pedidos_12m` é inteiro exato. */
export function montarPulso(
  rows: Array<{
    mes: string;
    valor: string | number;
    pedidos: number;
    total_12m: string | number;
  }>,
): {
  meses: PulsoMes[];
  total_12m: number;
  pedidos_12m: number;
} {
  const meses = rows.map((r) => ({
    mes: String(r.mes),
    valor: Number(r.valor),
    pedidos: Number(r.pedidos),
  }));
  return {
    meses,
    total_12m: Number(rows[0]?.total_12m ?? 0),
    pedidos_12m: meses.reduce((s, m) => s + m.pedidos, 0),
  };
}

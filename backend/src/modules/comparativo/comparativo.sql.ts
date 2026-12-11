import { pedidoTemItensSQL } from "../../shared/pedidoComItens";
/**
 * SQL do Comparativo de Clientes — dois lados (clientes ou redes), UMA indústria, item a item.
 *
 * O Comparativo do V1 (`estatisticas.controller.ts` → `comparativoClientesHandler`), refeito sem os remendos:
 *   · venda = P + F, soma dos ITENS (`ite_totliquido`); cotação NUNCA entra; JOIN (pedido, indústria) sem TRIM;
 *   · produto pela chave natural (indústria + btrim(código)), nunca `pro_codigonormalizado` (353 colisões);
 *   · a REDE é a do cubo (`cli_redeloja` normalizado: maiúsculas e espaços colapsados) — a mesma da janela Vendas;
 *   · o V1 só devolvia os itens da Referência (GAP: ela compra e o Alvo não; FULL: os dois compram) — o que SÓ o Alvo compra
 *     nunca aparecia em lugar nenhum. Aqui o resultado traz os itens dos DOIS lados e o status sai em `comparativo.service.ts`
 *     (os modos do V1 viram filtros, sem perder nada);
 *   · escopo do REP: só os clientes da carteira dele (`cli_vendedor`), nos dois lados; master/gerência: todos.
 *
 * Parâmetros: $1 indústria · $2 data_ini · $3 data_fim · $4 lado A (int do cliente OU texto da rede) ·
 * $5 lado B (idem) · $6 vendedor da carteira (int; NULL = sem restrição).
 * O texto muda só na condição do lado (cliente × rede): montado por `sqlComparativo(porRede)` — nunca por concatenação de entrada.
 */
const REDE = `(NULLIF(upper(regexp_replace(btrim(c.cli_redeloja), '\\s+', ' ', 'g')), '')) COLLATE "C"`;

export function sqlComparativo(porRede: boolean): string {
  const ladoA = porRede ? `${REDE} = $4::text` : `p.ped_cliente = $4::int`;
  const ladoB = porRede ? `${REDE} = $5::text` : `p.ped_cliente = $5::int`;
  return `
WITH lados AS MATERIALIZED (
  SELECT CASE WHEN ${ladoA} THEN 'A' ELSE 'B' END AS lado,
         p.ped_cliente AS cli, p.ped_pedido AS ped,
         btrim(i.ite_produto) COLLATE "C" AS cod,
         i.ite_quant AS q, i.ite_totliquido AS v
    FROM pedidos p
    JOIN itens_ped i ON i.ite_pedido = p.ped_pedido AND i.ite_industria = p.ped_industria
    JOIN clientes c ON c.cli_codigo = p.ped_cliente
   WHERE p.ped_industria = $1
     AND p.ped_situacao IN ('P','F')
     AND p.ped_data >= GREATEST(DATE '1990-01-01', $2::date)
     AND p.ped_data <= $3::date
     AND ($6::int IS NULL OR c.cli_vendedor = $6::int)
     AND ((${ladoA}) OR (${ladoB}))
),
a AS (SELECT cod, SUM(q)::numeric AS qtd, SUM(v)::numeric AS val, COUNT(DISTINCT ped)::int AS ped FROM lados WHERE lado = 'A' GROUP BY cod),
b AS (SELECT cod, SUM(q)::numeric AS qtd, SUM(v)::numeric AS val, COUNT(DISTINCT ped)::int AS ped FROM lados WHERE lado = 'B' GROUP BY cod)
SELECT COALESCE(a.cod, b.cod) AS cod,
       pr.pro_nome, NULLIF(btrim(pr.pro_aplicacao), '') AS aplicacao, NULLIF(btrim(g.gru_nome), '') AS grupo_nome,
       COALESCE(a.qtd, 0) AS qtd_a, round(COALESCE(a.val, 0), 4) AS val_a, COALESCE(a.ped, 0) AS ped_a,   -- ped = pedidos que contêm o item (E3a)
       COALESCE(b.qtd, 0) AS qtd_b, round(COALESCE(b.val, 0), 4) AS val_b, COALESCE(b.ped, 0) AS ped_b,
       (SELECT COUNT(DISTINCT cli)::int FROM lados WHERE lado = 'A') AS lojas_a,   -- lojas que compraram, de verdade (no escopo rede: as filiais)
       (SELECT COUNT(DISTINCT cli)::int FROM lados WHERE lado = 'B') AS lojas_b,
       (SELECT COUNT(DISTINCT ped)::int FROM lados WHERE lado = 'A') AS pedidos_a,   -- pedidos DISTINTOS de cada lado (nunca a soma dos itens) (E3a)
       (SELECT COUNT(DISTINCT ped)::int FROM lados WHERE lado = 'B') AS pedidos_b
  FROM a FULL OUTER JOIN b ON b.cod = a.cod
  LEFT JOIN cad_prod pr ON pr.pro_industria = $1 AND btrim(pr.pro_codprod) = COALESCE(a.cod, b.cod)
  LEFT JOIN grupos g ON g.gru_codigo = pr.pro_grupo
`;
}

/** As redes que compraram da indústria (e quantas lojas), dentro da carteira do REP — alimenta os seletores do escopo "rede". */
export const SQL_REDES_DA_INDUSTRIA = `
SELECT (NULLIF(upper(regexp_replace(btrim(c.cli_redeloja), '\\s+', ' ', 'g')), '')) AS grupo,
       COUNT(DISTINCT c.cli_codigo)::int AS lojas
  FROM clientes c
 WHERE NULLIF(btrim(c.cli_redeloja), '') IS NOT NULL
   AND ($2::int IS NULL OR c.cli_vendedor = $2::int)
   AND EXISTS (SELECT 1 FROM pedidos p WHERE p.ped_cliente = c.cli_codigo AND p.ped_industria = $1 AND p.ped_situacao IN ('P','F') AND ${pedidoTemItensSQL("p")})
 GROUP BY 1 ORDER BY 1
`;

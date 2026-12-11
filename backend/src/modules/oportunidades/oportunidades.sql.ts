/**
 * SQL do Mapa de Oportunidades — "o que os OUTROS clientes compram desta indústria e este cliente não compra (ou compra pouco)".
 *
 * O Mapa de Oportunidades do V1 (`estatisticas.controller.ts` → `mapaOportunidadesHandler`), refeito sem os remendos:
 *   · venda = P + F, soma dos ITENS (`ite_totliquido`); cotação NUNCA entra; JOIN (pedido, indústria) sem TRIM;
 *   · produto pela chave natural (indústria + btrim(código)), nunca `pro_codigonormalizado` (353 colisões);
 *   · o MERCADO exclui o cliente-alvo ("o que os outros compram") — no V1 ele entrava nos dois lados e diluía o gap;
 *   · escopo do mercado: todos os clientes da indústria OU só os da mesma UF do cliente (`$5`);
 *   · a unidade de ritmo é o MÊS-CLIENTE (um cliente que comprou o item naquele mês), medida direta, sem projeção;
 *   · NOVO (V1 não tinha): os CLIENTES PARECIDOS — os 15 que mais compram os MESMOS itens que o cliente-alvo (índice de
 *     Jaccard sobre o conjunto de itens, mínimo de 3 itens em comum). "O mercado inteiro compra" mistura a oficina do
 *     interior com a rede da capital; "os mais parecidos com ele compram" é o sinal que o REP não consegue ver sozinho.
 *
 * Parâmetros: $1 indústria · $2 cliente-alvo · $3 data_ini · $4 data_fim · $5 UF do mercado (text; NULL = todas) ·
 * $6 incluir o catálogo inteiro (boolean; o "somente gap" desligado do V1: itens que ninguém comprou também aparecem).
 * Saída: uma linha por código (mercado ∪ cliente) com os fatos; classificação e régua em `oportunidades.service.ts`.
 *
 * 🔴 CATÁLOGO: nome/grupo vêm de `cad_prod` SEM olhar `pro_status` (1.326 "inativos" da MOBENSANI são falsos: o import de
 * tabela de preço marca "suspensão" como inativo — ver `portfolio.sql.ts`). Preço NÃO sai daqui: o front pede ao resolvedor
 * único (`/products/prices-for-order`), nunca cascata em SQL.
 */
export const SQL_OPORTUNIDADES = `
WITH ped AS MATERIALIZED (
  SELECT p.ped_pedido, p.ped_industria, p.ped_cliente, p.ped_data AS d, (p.ped_cliente = $2) AS eh_alvo
    FROM pedidos p
   WHERE p.ped_industria = $1
     AND p.ped_situacao IN ('P','F')
     AND p.ped_data >= GREATEST(DATE '1990-01-01', $3::date)
     AND p.ped_data <= $4::date
     AND (p.ped_cliente = $2 OR $5::text IS NULL OR EXISTS (
            SELECT 1 FROM clientes c2
             WHERE c2.cli_codigo = p.ped_cliente AND UPPER(btrim(c2.cli_uf)) = $5::text))
),
itens AS MATERIALIZED (
  SELECT p.ped_cliente AS cli, p.eh_alvo, date_trunc('month', p.d)::date AS mes, p.ped_pedido AS ped,
         btrim(i.ite_produto) COLLATE "C" AS cod, i.ite_totliquido, i.ite_quant
    FROM ped p JOIN itens_ped i ON i.ite_pedido = p.ped_pedido AND i.ite_industria = p.ped_industria
),
mercado AS MATERIALIZED (
  SELECT cod,
         COUNT(DISTINCT cli)::int          AS clientes_compram,
         COUNT(DISTINCT mes)::int          AS meses_mercado,
         COUNT(DISTINCT (cli, mes))::int   AS pares_cli_mes,
         SUM(ite_totliquido)::numeric      AS valor_mercado,
         SUM(ite_quant)::numeric           AS qtd_mercado,
         COUNT(DISTINCT ped)::int          AS pedidos_mercado   -- pedidos que contêm o item (E3a): não soma entre itens
    FROM itens WHERE NOT eh_alvo GROUP BY cod
),
todos AS MATERIALIZED (   -- a frequência do V1: meses em que ALGUÉM (ele incluído) comprou o item
  SELECT cod, COUNT(DISTINCT mes)::int AS meses_todos FROM itens GROUP BY cod
),
dele AS MATERIALIZED (
  SELECT cod, COUNT(DISTINCT mes)::int AS meses_cliente, SUM(ite_totliquido)::numeric AS valor_cliente,
         SUM(ite_quant)::numeric AS qtd_cliente, MAX(mes) AS ultimo_mes,
         COUNT(DISTINCT ped)::int AS pedidos_cliente
    FROM itens WHERE eh_alvo GROUP BY cod
),
cods_alvo AS MATERIALIZED (SELECT DISTINCT cod FROM itens WHERE eh_alvo),
sim AS (        -- quanto cada outro cliente se parece com o alvo: itens em comum ÷ itens de qualquer um dos dois
  SELECT i.cli, COUNT(DISTINCT i.cod)::numeric AS total,
         COUNT(DISTINCT i.cod) FILTER (WHERE i.cod IN (SELECT cod FROM cods_alvo))::numeric AS comum
    FROM itens i WHERE NOT i.eh_alvo GROUP BY i.cli
),
parecidos AS MATERIALIZED (
  SELECT cli FROM sim, (SELECT count(*)::numeric AS n FROM cods_alvo) a
   WHERE comum >= 3
   ORDER BY comum / (total + a.n - comum) DESC, cli
   LIMIT 15
),
par AS (
  SELECT i.cod, COUNT(DISTINCT i.cli)::int AS parecidos_compram
    FROM itens i JOIN parecidos p ON p.cli = i.cli GROUP BY i.cod
),
abc AS (        -- regra da casa: quem CRUZA o limite fica na classe mais alta
  SELECT cod,
         CASE WHEN valor_mercado > 0 THEN
           CASE WHEN (SUM(valor_mercado) OVER w - valor_mercado) / SUM(GREATEST(valor_mercado,0)) OVER () < 0.80 THEN 'A'
                WHEN (SUM(valor_mercado) OVER w - valor_mercado) / SUM(GREATEST(valor_mercado,0)) OVER () < 0.95 THEN 'B'
                ELSE 'C' END END AS curva_mercado
    FROM mercado
  WINDOW w AS (ORDER BY valor_mercado DESC, cod ROWS UNBOUNDED PRECEDING)
)
SELECT b.cod,
       pr.pro_id, pr.pro_nome, NULLIF(btrim(pr.pro_aplicacao), '') AS aplicacao, pr.pro_grupo,
       NULLIF(btrim(g.gru_nome), '') AS grupo_nome,
       COALESCE(m.clientes_compram, 0) AS clientes_compram,
       COALESCE(m.meses_mercado, 0)    AS meses_mercado,
       COALESCE(t.meses_todos, 0)      AS meses_todos,
       COALESCE(m.pares_cli_mes, 0)    AS pares_cli_mes,
       round(COALESCE(m.valor_mercado, 0), 4) AS valor_mercado,
       COALESCE(m.qtd_mercado, 0)      AS qtd_mercado,
       COALESCE(d.meses_cliente, 0)    AS meses_cliente,
       round(COALESCE(d.valor_cliente, 0), 4) AS valor_cliente,
       COALESCE(d.qtd_cliente, 0)      AS qtd_cliente,
       COALESCE(m.pedidos_mercado, 0)  AS pedidos_mercado,
       COALESCE(d.pedidos_cliente, 0)  AS pedidos_cliente,
       d.ultimo_mes,
       a.curva_mercado,
       COALESCE(pa.parecidos_compram, 0) AS parecidos_compram,
       (SELECT count(*)::int FROM parecidos) AS parecidos_total
  FROM (
    SELECT cod FROM mercado
    UNION SELECT cod FROM dele
    UNION SELECT btrim(c.pro_codprod) COLLATE "C" FROM cad_prod c WHERE $6::boolean AND c.pro_industria = $1
  ) b
  LEFT JOIN mercado m ON m.cod = b.cod
  LEFT JOIN dele d ON d.cod = b.cod
  LEFT JOIN todos t ON t.cod = b.cod
  LEFT JOIN abc a ON a.cod = b.cod
  LEFT JOIN par pa ON pa.cod = b.cod
  LEFT JOIN cad_prod pr ON pr.pro_industria = $1 AND btrim(pr.pro_codprod) = b.cod
  LEFT JOIN grupos g ON g.gru_codigo = pr.pro_grupo
`;

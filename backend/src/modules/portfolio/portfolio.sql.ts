import { pedidoTemItensSQL } from "../../shared/pedidoComItens";
/**
 * SQL do Portfólio × Cliente — o grão cliente × produto de UMA indústria (desenho e prova do `dba`, 2026-10-19:
 * `corpus/referencia/PORTFOLIO-CLIENTE-BASE-DBA-2026-10-19.md`; prova reproduzível em
 * `corpus/referencia/portfolio-cliente-base/prova-portfolio-cliente.ts`, 0 centavo contra o cubo de Vendas).
 *
 * Parâmetros: $1 indústria · $2 clientes int[] · $3 data_ini · $4 data_fim · $5 historico_ini.
 *
 * Regras (as do cubo, sem exceção): valor = SUM(ite_totliquido) dos itens; venda = P+F (cotação NUNCA entra); JOIN
 * (pedido, indústria); produto pela chave natural (indústria + btrim(código)), nunca `pro_codigonormalizado`;
 * "crítico" = classe A da curva ABC da indústria no período (quem cruza o limite fica na mais alta).
 *
 * 🔴 CATÁLOGO = TODO item cadastrado na indústria, SEM olhar `pro_status`. O dba mediu que, no laboratório, 100% dos itens
 * com `pro_status = false` são FALSOS inativos (1.326 da MOBENSANI, que venderam R$ 28 mi desde 2025): o import de tabela de
 * preço marca como inativo todo nome que contém "suspensão" (peça de suspensão). Filtrar por esse flag esconderia do mapa
 * item que o cliente compra. Quando o cadastro for corrigido, o filtro pode voltar.
 * Esta versão NÃO carrega a ajuda de código "gêmeo" do dba (troca de formato de código de uma indústria): fora do escopo.
 */
export const SQL_PORTFOLIO_CLIENTE = `
WITH ped AS MATERIALIZED (
  SELECT p.ped_pedido, p.ped_industria, p.ped_cliente, p.ped_data AS d,
         (p.ped_cliente = ANY($2::int[])) AS alvo
    FROM pedidos p
   WHERE p.ped_industria = $1
     AND p.ped_situacao IN ('P','F')
     AND p.ped_data >= GREATEST(DATE '1990-01-01', $5::date)
     AND p.ped_data <= $4::date
     AND ${pedidoTemItensSQL("p")}
),
itens AS MATERIALIZED (
  SELECT p.ped_cliente AS cli, p.alvo, p.d, p.ped_pedido AS ped, btrim(i.ite_produto) COLLATE "C" AS cod, i.ite_totliquido, i.ite_quant
    FROM ped p JOIN itens_ped i ON i.ite_pedido = p.ped_pedido AND i.ite_industria = p.ped_industria
   WHERE p.alvo OR p.d >= $3::date
),
fato AS MATERIALIZED (
  SELECT cli, cod,
         SUM(ite_totliquido) FILTER (WHERE d >= $3::date)::numeric AS valor_periodo,
         SUM(ite_quant)      FILTER (WHERE d >= $3::date)::numeric AS qtd_periodo,
         COUNT(DISTINCT d)   FILTER (WHERE d >= $3::date)          AS dias_periodo,
         COUNT(DISTINCT ped) FILTER (WHERE d >= $3::date)          AS pedidos_periodo,  -- "pedidos que contêm o item" (E3a)
         COUNT(DISTINCT d)                                         AS dias_hist,
         MIN(d) AS primeira, MAX(d) AS ultima
    FROM itens WHERE alvo GROUP BY cli, cod
),
dias_cli AS (   -- dias com pedido da indústria, por cliente; quantos vieram DEPOIS de cada dia
  SELECT cli, d, (count(*) OVER (PARTITION BY cli) - row_number() OVER (PARTITION BY cli ORDER BY d))::int AS pedidos_depois,
         d - lag(d) OVER (PARTITION BY cli ORDER BY d) AS gap
    FROM (SELECT DISTINCT ped_cliente AS cli, d FROM ped WHERE alvo) t
),
ritmo AS (      -- mesma régua do churn: mediana dos intervalos, exige 3+ compras (2+ intervalos)
  SELECT cli, percentile_cont(0.5) WITHIN GROUP (ORDER BY gap) AS ritmo_dias
    FROM dias_cli WHERE gap IS NOT NULL GROUP BY cli HAVING count(*) >= 2
),
ped_cli AS (    -- pedidos DISTINTOS de cada cliente-alvo no período (o total NUNCA é a soma dos itens: um pedido tem vários) (E3a)
  SELECT ped_cliente AS cli, COUNT(*)::int AS n FROM ped WHERE alvo AND d >= $3::date GROUP BY 1
),
mercado AS (    -- TODOS os clientes, mesmo período = a MESMA curva ABC da janela Vendas (produto × indústria). MEDIDO
  SELECT cod, COUNT(DISTINCT cli) AS clientes_compram, SUM(ite_totliquido)::numeric AS valor_mercado
    FROM itens WHERE d >= $3::date GROUP BY cod
),
abc AS (        -- regra da casa: quem CRUZA o limite fica na classe mais alta (acumulado ANTES do item < limite)
  SELECT cod, clientes_compram, valor_mercado,
         CASE WHEN valor_mercado > 0 THEN
           CASE WHEN (SUM(valor_mercado) OVER w - valor_mercado) / SUM(GREATEST(valor_mercado,0)) OVER () < 0.80 THEN 'A'
                WHEN (SUM(valor_mercado) OVER w - valor_mercado) / SUM(GREATEST(valor_mercado,0)) OVER () < 0.95 THEN 'B'
                ELSE 'C' END END AS curva_mercado
    FROM mercado
  WINDOW w AS (ORDER BY valor_mercado DESC, cod ROWS UNBOUNDED PRECEDING)
),
cat AS (
  SELECT btrim(pr.pro_codprod) COLLATE "C" AS cod FROM cad_prod pr
   WHERE pr.pro_industria = $1
),
grade AS (
  SELECT c.cli, cat.cod FROM unnest($2::int[]) AS c(cli) CROSS JOIN cat
  UNION
  SELECT cli, cod FROM fato          -- o que ele comprou e não está no catálogo (fora de linha / não cadastrado) NÃO some
)
SELECT g.cli, g.cod,
       pr.pro_id, pr.pro_nome, pr.pro_grupo,
       CASE WHEN pr.pro_id IS NULL THEN 'NAO_CADASTRADO'
            ELSE 'CATALOGO' END                                      AS cadastro,
       CASE WHEN f.dias_periodo > 0 THEN 'COMPRA_ATUAL'
            WHEN f.cli IS NOT NULL  THEN 'DEIXOU_DE_COMPRAR'
            ELSE 'NUNCA_COMPROU' END                                 AS status,
       round(COALESCE(f.valor_periodo, 0), 4) AS valor_periodo,   -- MESMO contrato de saída do cubo (round 4): evita o duplo arredondamento
       COALESCE(f.qtd_periodo, 0) AS qtd_periodo,
       COALESCE(f.pedidos_periodo, 0)::int AS pedidos_periodo, COALESCE(pc.n, 0) AS pedidos_total_periodo,
       COALESCE(f.dias_periodo, 0)::int AS compras_periodo, COALESCE(f.dias_hist, 0)::int AS compras_hist,
       f.primeira, f.ultima,
       ($4::date - f.ultima)                                         AS dias_sem_o_item,
       dc.pedidos_depois                                             AS pedidos_sem_o_item,
       r.ritmo_dias,
       round((($4::date - f.ultima) / NULLIF(r.ritmo_dias, 0))::numeric, 1) AS atraso_relativo,
       COALESCE(a.clientes_compram, 0)::int AS clientes_compram, COALESCE(a.valor_mercado, 0) AS valor_mercado, a.curva_mercado
  FROM grade g
  LEFT JOIN fato     f  ON f.cli = g.cli AND f.cod = g.cod
  LEFT JOIN cad_prod pr ON pr.pro_industria = $1 AND btrim(pr.pro_codprod) = g.cod
  LEFT JOIN abc      a  ON a.cod = g.cod
  LEFT JOIN ritmo    r  ON r.cli = g.cli
  LEFT JOIN ped_cli  pc ON pc.cli = g.cli
  LEFT JOIN dias_cli dc ON dc.cli = f.cli AND dc.d = f.ultima
`;

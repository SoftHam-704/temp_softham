import { SITUACOES_DE_VENDA_SQL } from "../../shared/situacaoPedido";
import { clienteAtivoSQL, industriaAtivaSQL } from "../../shared/clienteAtivo";

/**
 * SQL e montagem pura das rotas ADITIVAS do Radar de Vendas (`/bi/radar-vendas/produtos`
 * e `/bi/radar-vendas/placar`). Mora aqui — fora do controller — para o teste e a
 * bateria de prova (`scripts/prove-radar-vendas.ts`) usarem EXATAMENTE o SQL que vai
 * ao ar, e não uma cópia que pode divergir.
 *
 * Leis (CLAUDE.md): venda = pedido `P` ou `F` (`shared/situacaoPedido.ts`); valor =
 * `SUM(itens_ped.ite_totliquido)` (bruto menos descontos, IMPOSTOS NUNCA), junção
 * pedido↔item pela chave COMPOSTA (ped_pedido, ped_industria). Histórico de dinheiro
 * NUNCA filtra por cliente/indústria ativos; só a ELEGIBILIDADE da fila (quem entra
 * no placar como "estava na fila") usa os ativos, como o próprio Radar.
 */

/** Mesmas réguas do detector do Radar (`bi.controller.ts`): não são novas, são repetidas
 *  aqui só porque o controller não as exporta. O teste de paridade trava a igualdade. */
export const RADAR_CLIENTE_ATIVO_DIAS = 90;
export const RADAR_MARCA_LARGADA_DIAS = 120;

/** Quantos produtos a rota devolve (o painel lateral mostra os de maior valor). */
export const PRODUTOS_LIMITE = 8;

/**
 * O que o cliente comprava da indústria — por produto, com o CÓDIGO do produto.
 * `$1` = cliente, `$2` = indústria, `$3` = vendedor DONO DA CARTEIRA do cliente (NULL = sem recorte, master).
 * Histórico inteiro do par (a marca está parada há mais de 120 dias; uma janela de
 * 12 meses viria vazia). Agrupa pelo código do produto (`TRIM(ite_produto)`); item
 * sem código (linha livre) cai num grupo próprio de código vazio, que a rota devolve
 * como está — nunca descartado, para a soma bater.
 * `valor` = ROUND(SUM(ite_totliquido)) arredondado UMA vez; `total_produtos` e
 * `valor_marca` são o total REAL do par (independem do limite da lista).
 */
export const SQL_RADAR_PRODUTOS = `
  WITH it AS (
    SELECT TRIM(COALESCE(i.ite_produto, '')) AS codigo,
           i.ite_nomeprod, i.ite_quant, i.ite_totliquido,
           p.ped_pedido, p.ped_data
      FROM pedidos p
      JOIN itens_ped i
        ON i.ite_pedido = p.ped_pedido AND i.ite_industria = p.ped_industria
     WHERE p.ped_cliente = $1
       AND p.ped_industria = $2
       AND p.ped_situacao IN ${SITUACOES_DE_VENDA_SQL}
       AND p.ped_data IS NOT NULL AND p.ped_data <= CURRENT_DATE
       -- carteira = cadastro do CLIENTE (cli_vendedor), não autoria do pedido; NULL = sem recorte
       AND ($3::int IS NULL OR p.ped_cliente IN (SELECT cc.cli_codigo FROM clientes cc WHERE cc.cli_vendedor = $3))
  ), g AS (
    SELECT codigo,
           (array_agg(ite_nomeprod ORDER BY ped_data DESC, ped_pedido DESC))[1] AS nome,
           COUNT(DISTINCT ped_pedido)::int AS pedidos,
           SUM(ite_quant) AS quantidade,
           SUM(ite_totliquido) AS valor,
           to_char(MAX(ped_data), 'YYYY-MM-DD') AS ultima_compra
      FROM it GROUP BY codigo
  )
  SELECT codigo, nome, pedidos,
         ROUND(COALESCE(quantidade, 0)::numeric, 3)::text AS quantidade,
         ROUND(COALESCE(valor, 0)::numeric, 2)::text AS valor,
         ultima_compra,
         (COUNT(*) OVER ())::int AS total_produtos,
         ROUND(COALESCE(SUM(valor) OVER (), 0)::numeric, 2)::text AS valor_marca
    FROM g
   -- g.valor (numérico): sem o prefixo, ORDER BY pegaria a coluna de SAÍDA valor, que é texto
   ORDER BY g.valor DESC NULLS LAST, g.codigo
   LIMIT ${PRODUTOS_LIMITE}`;

export interface RadarProduto {
  codigo: string;
  nome: string;
  pedidos: number;
  quantidade: number;
  valor: number;
  ultima_compra: string | null;
}

/** Monta o corpo de `GET /bi/radar-vendas/produtos` a partir das linhas do SQL. */
export function montarProdutos(
  rows: Array<{
    codigo: string;
    nome: string | null;
    pedidos: number;
    quantidade: string | number;
    valor: string | number;
    ultima_compra: string | null;
    total_produtos: number;
    valor_marca: string | number;
  }>,
): {
  produtos: RadarProduto[];
  total_produtos: number;
  valor_marca: number;
  truncado: boolean;
} {
  const produtos = rows.map((r) => ({
    codigo: String(r.codigo ?? ""),
    nome: String(r.nome ?? "").trim(),
    pedidos: Number(r.pedidos),
    quantidade: Number(r.quantidade),
    valor: Number(r.valor),
    ultima_compra: r.ultima_compra ?? null,
  }));
  const total = Number(rows[0]?.total_produtos ?? 0);
  return {
    produtos,
    total_produtos: total,
    valor_marca: Number(rows[0]?.valor_marca ?? 0),
    truncado: total > produtos.length,
  };
}

/**
 * PLACAR — "dos pares cliente × marca que estavam na fila do Radar no 1º dia do mês,
 * quantos já voltaram a comprar a marca neste mês e quanto isso rendeu".
 *
 * A fila do dia 1º é reconstruída com a MESMA régua do detector, aplicada à foto do
 * dia anterior: referência `mx0` = data do último pedido P/F anterior ao mês (como o
 * Radar usa o último pedido do banco); o cliente comprou em qualquer marca nos 90 dias
 * até `mx0`; a marca estava parada há mais de 120 dias em `mx0`; cliente e indústria
 * ATIVOS hoje (a fila é análise de "agir agora"). "Voltou" = há pedido P/F da marca,
 * pelo cliente, de 1º do mês até hoje. `rendeu` = SUM(ite_totliquido) desses pedidos
 * (histórico de dinheiro: não filtra ativos além da pertinência à fila).
 *
 * `$1` = vendedor (NULL = sem recorte, master). `$2` = data de referência (NULL = hoje
 * no servidor do banco; só a bateria de prova passa uma data, a rota nunca a recebe
 * do cliente). Mesmo filtro de pedidos do detector (P/F, data não nula, não futura).
 */
export const SQL_RADAR_PLACAR = `
  WITH ref AS (
    SELECT COALESCE($2::date, CURRENT_DATE) AS hoje,
           date_trunc('month', COALESCE($2::date, CURRENT_DATE))::date AS ini
  ),
  vp AS (
    -- pedidos P/F que têm ao menos 1 item (o mesmo efeito do JOIN do detector, sem
    -- espalhar a fila em milhares de linhas de item: é isto que mantém a rota barata)
    SELECT p.ped_cliente cli, p.ped_industria ind, p.ped_pedido ped, p.ped_data dt
      FROM pedidos p, ref
     WHERE p.ped_situacao IN ${SITUACOES_DE_VENDA_SQL}
       AND p.ped_data IS NOT NULL AND p.ped_data <= ref.hoje
       -- carteira = cadastro do CLIENTE (cli_vendedor), não autoria do pedido; NULL = sem recorte
       AND ($1::int IS NULL OR p.ped_cliente IN (SELECT cc.cli_codigo FROM clientes cc WHERE cc.cli_vendedor = $1))
       AND EXISTS (SELECT 1 FROM itens_ped i
                    WHERE i.ite_pedido = p.ped_pedido AND i.ite_industria = p.ped_industria)
  ),
  antes AS (SELECT cli, ind, dt FROM vp, ref WHERE dt < ref.ini),
  mx0 AS (SELECT MAX(dt) d FROM antes),
  ult_cli0 AS (SELECT cli, MAX(dt) ult FROM antes GROUP BY cli),
  ci0 AS (SELECT cli, ind, MAX(dt) ult_marca FROM antes GROUP BY cli, ind),
  fila0 AS (
    SELECT ci0.cli, ci0.ind
      FROM ci0
      JOIN ult_cli0 uc ON uc.cli = ci0.cli
      CROSS JOIN mx0
      JOIN clientes c ON c.cli_codigo = ci0.cli
      JOIN fornecedores f ON f.for_codigo = ci0.ind
     WHERE uc.ult >= mx0.d - INTERVAL '${RADAR_CLIENTE_ATIVO_DIAS} days'
       AND ci0.ult_marca < mx0.d - INTERVAL '${RADAR_MARCA_LARGADA_DIAS} days'
       AND ${clienteAtivoSQL("c")}
       AND ${industriaAtivaSQL("f")}
  ),
  mes AS (
    SELECT vp.cli, vp.ind, SUM(i.ite_totliquido) AS valor, COUNT(DISTINCT vp.ped) AS pedidos,
           COALESCE(SUM(i.ite_quant), 0) AS pecas
      FROM vp
      JOIN itens_ped i ON i.ite_pedido = vp.ped AND i.ite_industria = vp.ind,
           ref
     WHERE vp.dt >= ref.ini
     GROUP BY vp.cli, vp.ind
  )
  SELECT (SELECT COUNT(*) FROM fila0)::int                          AS pares_inicio,
         (SELECT COUNT(DISTINCT cli) FROM fila0)::int               AS clientes_inicio,
         COUNT(mes.cli)::int                                        AS pares_voltaram,
         COUNT(DISTINCT mes.cli)::int                               AS clientes_voltaram,
         COALESCE(SUM(mes.pedidos), 0)::int                         AS pedidos,
         COALESCE(SUM(mes.pecas), 0)::text                          AS pecas,
         ROUND(COALESCE(SUM(mes.valor), 0)::numeric, 2)::text       AS rendeu,
         to_char((SELECT d FROM mx0), 'YYYY-MM-DD')                 AS foto_em,
         to_char((SELECT ini FROM ref), 'YYYY-MM-DD')               AS mes_inicio
    FROM fila0
    LEFT JOIN mes ON mes.cli = fila0.cli AND mes.ind = fila0.ind`;

export interface RadarPlacar {
  pares_inicio: number;
  clientes_inicio: number;
  pares_voltaram: number;
  clientes_voltaram: number;
  pedidos: number;
  /** Peças pedidas (SUM ite_quant) do reconquistado — aditivo (J1). */
  pecas: number;
  rendeu: number;
  foto_em: string | null;
  mes_inicio: string;
}

/** Monta o corpo de `GET /bi/radar-vendas/placar` (uma linha do SQL). */
export function montarPlacar(row: {
  pares_inicio: number;
  clientes_inicio: number;
  pares_voltaram: number;
  clientes_voltaram: number;
  pedidos: number;
  pecas?: string | number;
  rendeu: string | number;
  foto_em: string | null;
  mes_inicio: string;
}): RadarPlacar {
  return {
    pares_inicio: Number(row.pares_inicio),
    clientes_inicio: Number(row.clientes_inicio),
    pares_voltaram: Number(row.pares_voltaram),
    clientes_voltaram: Number(row.clientes_voltaram),
    pedidos: Number(row.pedidos),
    pecas: Number(row.pecas ?? 0),
    rendeu: Number(row.rendeu),
    foto_em: row.foto_em ?? null,
    mes_inicio: String(row.mes_inicio),
  };
}

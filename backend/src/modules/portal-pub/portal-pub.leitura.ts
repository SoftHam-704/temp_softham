/**
 * LEITURAS DO PORTAL (F2): as rotas de leitura do V1 sobre o contrato novo. Toda função recebe a conexão da transação
 * SOMENTE LEITURA (`emLeituraDoPortal`) e o `ContextoDoLink`; NENHUMA recebe cliente ou schema da entrada. Regras:
 *  - ESCOPO: a indústria pedida tem de estar nas do link (`exigirIndustria`); fora do escopo = o MESMO 404 de inexistente.
 *  - Toda consulta presa a `ped_cliente = cliente do link` (a única exceção, as sugestões, devolve só código e nome de
 *    produto, sem contagem, só de clientes ativos e só com 3 ou mais compradores).
 *  - PREÇO = o motor do V2 (`resolverPrecos`), o mesmo do pedido do REP. Produto sem preço na tabela DO CLIENTE =
 *    «sem preço na sua tabela»: nunca se pega outra tabela (D-PL-04).
 *  - Dinheiro e quantidade saem como TEXTO pronto (a tela só exibe). Linhas com teto; excedeu = `truncado`, nunca calado.
 */
import type { PoolClient } from "pg";
import { clienteAtivoSQL } from "../../shared/clienteAtivo";
import {
  pedidoTemItensSQL,
  vendaAteHojeSQL,
} from "../../shared/pedidoComItens";
import {
  SITUACOES_DE_VENDA_SQL,
  rotuloDaSituacaoNoPortal,
} from "../../shared/situacaoPedido";
import { resolverPrecos } from "../orders/pedido.consultaCliente";
import { brlTexto, canonico } from "../orders/pedido.regras";
import * as repo from "../orders/pedido.repositorio";
import {
  ErroPortal,
  type ContextoDoLink,
  type IndustriaDoLink,
} from "./portal-pub.tipos";

type Cx = Pick<PoolClient, "query">;

/* ================================ tetos ================================ */
export const TAMANHO_DA_PAGINA_DE_PEDIDOS = 50;
export const MAX_PAGINA_DE_PEDIDOS = 1000;
export const MAX_PRODUTOS_POR_PAGINA = 50;
export const MAX_DESLOCAMENTO_DE_PRODUTOS = 100_000;
export const MAX_ITENS_DA_CURVA_ABC = 200;
export const MAX_ITENS_DA_RECOMPRA = 30;
export const MAX_ITENS_DA_TABELA_DE_PRECOS = 5_000;
export const MAX_TEXTO_DE_BUSCA = 60;
/** Sugestão só aparece se pelo menos este número de OUTROS clientes ativos compraram (o número nunca sai). */
export const MIN_COMPRADORES_DA_SUGESTAO = 3;
/** Logotipo (base64) maior que isto não vai na resposta: a tela cai no nome. */
const MAX_LOGOTIPO = 2_000_000;
const MAX_LINHAS_LIDAS_DA_CURVA = 5_000;

/* As cercas da casa (D-PF-05 e a de 06/11): pedido SEM itens não conta para nada, e venda com data FUTURA não entra em conta
   nenhuma (continua na listagem). Predicados únicos de `shared/pedidoComItens.ts`; aqui só os apelidos (`p`, `p2`). */
const TEM_ITENS = pedidoTemItensSQL("p");
const ATE_HOJE = vendaAteHojeSQL("p");
const ATE_HOJE_P2 = vendaAteHojeSQL("p2");

export const SEM_PRECO_NA_TABELA = "sem preço na sua tabela";

/* ============================== formatação ============================== */

/** «12.5000» → «12,5»: quantidade pronta para exibir. */
const numTxt = (t: string | null | undefined): string =>
  (canonico(t ?? "0") ?? "0").replace(".", ",");

/** «5.00» → «5,00%». */
const pctTxt = (t: string | null | undefined): string =>
  `${(t ?? "0").replace(".", ",")}%`;

const dinheiro = (t: string | null | undefined): string => brlTexto(t ?? "0");

/* ================================= escopo ================================= */

const nada = (): ErroPortal => new ErroPortal("NAO_ENCONTRADO");

/** A indústria pedida, DENTRO do escopo do link. Sintaxe ruim = 400; fora do escopo ou inexistente = o mesmo 404. */
export function exigirIndustria(
  link: ContextoDoLink,
  entrada: unknown,
): IndustriaDoLink {
  if (typeof entrada !== "string" || !/^\d{1,9}$/.test(entrada)) {
    throw new ErroPortal("PARAMETRO_INVALIDO");
  }
  const id = Number.parseInt(entrada, 10);
  const ind = link.industrias.find((i) => i.id === id);
  if (!ind) throw nada();
  return ind;
}

const idsDoEscopo = (link: ContextoDoLink): number[] =>
  link.industrias.map((i) => i.id);

const COLUNAS_DE_DESCONTO = [1, 2, 3, 4, 5, 6, 7, 8, 9]
  .map((i) => `COALESCE(ci.cli_desc${i}, 0)::numeric(7,2)::text AS d${i}`)
  .join(", ");

/** Política do cliente na indústria (a PRIMEIRA linha do `cli_ind`, como o pedido do REP lê). */
async function linhaDaPolitica(
  cx: Cx,
  cliente: number,
  industria: number,
): Promise<{ tabela: string | null; row: Record<string, unknown> | null }> {
  const r = await cx.query(
    `SELECT NULLIF(btrim(ci.cli_tabela), '') AS tabela, NULLIF(btrim(ci.cli_comprador), '') AS comprador,
            NULLIF(btrim(ci.cli_frete), '') AS frete, NULLIF(btrim(ci.cli_prazopg), '') AS prazo,
            NULLIF(btrim(t.tra_nome), '') AS transportadora, ${COLUNAS_DE_DESCONTO}
       FROM cli_ind ci
       LEFT JOIN transportadora t ON t.tra_codigo = ci.cli_transportadora
      WHERE ci.cli_codigo = $1 AND ci.cli_forcodigo = $2
      ORDER BY ci.cli_lancamento LIMIT 1`,
    [cliente, industria],
  );
  const row = (r.rows[0] as Record<string, unknown> | undefined) ?? null;
  return {
    tabela: (row?.["tabela"] as string | null | undefined) ?? null,
    row,
  };
}

const FRETE: Record<string, string> = { C: "CIF", F: "FOB" };

function descontosTxt(row: Record<string, unknown> | null): string[] {
  if (!row) return [];
  const out: string[] = [];
  for (let i = 1; i <= 9; i++) {
    const v = String(row[`d${i}`] ?? "0");
    if ((canonico(v) ?? "0") !== "0") out.push(pctTxt(v));
  }
  return out;
}

/* ================================ /validate ================================ */

export async function lerValidacao(cx: Cx, link: ContextoDoLink) {
  const r = await cx.query(
    `SELECT COUNT(*)::int AS total,
            COALESCE(SUM(COALESCE(p.ped_totliq, p.ped_totbruto, 0)) FILTER (WHERE p.ped_situacao = 'F' AND ${ATE_HOJE}), 0)::numeric(15,2)::text AS faturado
       FROM pedidos p
      WHERE p.ped_cliente = $1 AND p.ped_industria = ANY($2::int[])
        AND COALESCE(p.ped_situacao, '') NOT IN ('E', 'X') AND ${TEM_ITENS}`,
    [link.cliente, idsDoEscopo(link)],
  );
  return {
    cliente: {
      nome: link.clienteNome,
      cidade: link.cidade,
      uf: link.uf,
    },
    industrias: link.industrias.map((i) => ({
      id: i.id,
      nome: i.nome,
      catalogo_url: i.catalogoUrl,
    })),
    stats: {
      total_pedidos: Number(r.rows[0]?.total ?? 0),
      total_faturado_txt: dinheiro(r.rows[0]?.faturado),
    },
    valido_ate: link.validoAte,
  };
}

/* ================================ /pedidos ================================ */

export async function lerPedidos(
  cx: Cx,
  link: ContextoDoLink,
  filtro: { industria?: IndustriaDoLink | undefined; pagina: number },
) {
  const ids = filtro.industria ? [filtro.industria.id] : idsDoEscopo(link);
  const desloc = (filtro.pagina - 1) * TAMANHO_DA_PAGINA_DE_PEDIDOS;
  const r = await cx.query(
    `SELECT p.ped_pedido AS pedido, NULLIF(btrim(p.ped_oc), '') AS oc,
            to_char(p.ped_data, 'DD/MM/YYYY') AS data, p.ped_situacao AS situacao, p.ped_industria AS industria,
            COALESCE(p.ped_totliq, p.ped_totbruto, 0)::numeric(15,2)::text AS total,
            COUNT(*) OVER()::int AS total_geral
       FROM pedidos p
      WHERE p.ped_cliente = $1 AND p.ped_industria = ANY($2::int[])
        AND COALESCE(p.ped_situacao, '') NOT IN ('E', 'X') AND ${TEM_ITENS}
      ORDER BY p.ped_data DESC NULLS LAST, p.ped_numero DESC
      LIMIT $3 OFFSET $4`,
    [link.cliente, ids, TAMANHO_DA_PAGINA_DE_PEDIDOS, desloc],
  );
  const nomes = new Map(link.industrias.map((i) => [i.id, i.nome]));
  return {
    pedidos: r.rows.map((x) => ({
      pedido: x.pedido as string,
      oc: (x.oc as string | null) ?? null,
      data: x.data as string,
      situacao: x.situacao as string,
      situacao_txt: rotuloDaSituacaoNoPortal(x.situacao as string | null),
      industria: {
        id: Number(x.industria),
        nome: nomes.get(Number(x.industria)) ?? "",
      },
      total_txt: dinheiro(x.total as string),
    })),
    paginacao: {
      total: Number(r.rows[0]?.total_geral ?? 0),
      pagina: filtro.pagina,
      por_pagina: TAMANHO_DA_PAGINA_DE_PEDIDOS,
    },
  };
}

/* ================================ /politica ================================ */

export async function lerPolitica(
  cx: Cx,
  link: ContextoDoLink,
  ind: IndustriaDoLink,
) {
  const { tabela, row } = await linhaDaPolitica(cx, link.cliente, ind.id);
  const frete = (row?.["frete"] as string | null | undefined) ?? null;
  return {
    industria: { id: ind.id, nome: ind.nome },
    politica: row
      ? {
          tabela,
          comprador: (row["comprador"] as string | null) ?? null,
          frete: frete ? (FRETE[frete] ?? frete) : null,
          prazo: (row["prazo"] as string | null) ?? null,
          transportadora: (row["transportadora"] as string | null) ?? null,
          descontos: descontosTxt(row),
        }
      : null,
  };
}

/* ================================ /produtos ================================ */

/** Sem tabela (ou tabela que não existe para a indústria), ninguém tem preço: nunca se cai em outra tabela. */
async function tabelaDoClienteValida(
  cx: Cx,
  ind: IndustriaDoLink,
  tabela: string | null,
): Promise<string | null> {
  if (tabela === null) return null;
  return (await repo.tabelaExiste(cx, ind.id, tabela)) ? tabela : null;
}

/** `resolverPrecos` (o motor do pedido do REP) para ESTE cliente, SEM descontos de cabeçalho (o padrão dele). */
async function motorDePreco(
  cx: Cx,
  link: ContextoDoLink,
  ind: IndustriaDoLink,
  tabela: string,
  produtos?: repo.ProdutoComPreco[],
) {
  const lida = await repo.lerIndustria(cx, ind.id);
  const { itens } = await resolverPrecos(cx, {
    cliente: link.cliente,
    industria: ind.id,
    tabela,
    usaMenorPreco: lida?.usaMenorPreco ?? false,
    doPedido: {},
    ...(produtos ? { produtos } : {}),
  });
  return itens;
}

export async function lerProdutos(
  cx: Cx,
  link: ContextoDoLink,
  ind: IndustriaDoLink,
  filtro: {
    q: string;
    categoria: number | null;
    limite: number;
    deslocamento: number;
  },
) {
  const { tabela: tabelaCad } = await linhaDaPolitica(cx, link.cliente, ind.id);
  const tabela = await tabelaDoClienteValida(cx, ind, tabelaCad);
  const onde = `p.pro_industria = $1 AND p.pro_status IS NOT FALSE
         AND ($2 = '' OR p.pro_codprod ILIKE '%' || $2 || '%' OR p.pro_nome ILIKE '%' || $2 || '%')
         AND ($3::int IS NULL OR p.pro_grupo = $3::int)`;
  const base = [ind.id, filtro.q, filtro.categoria];
  const total = await cx.query(
    `SELECT COUNT(*)::int AS n FROM cad_prod p WHERE ${onde}`,
    base,
  );
  const pagina = await cx.query(
    `SELECT p.pro_id AS id, p.pro_codprod AS codigo, p.pro_nome AS nome, p.pro_grupo AS grupo,
            g.gru_nome AS grupo_nome, p.pro_embalagem AS embalagem
       FROM cad_prod p LEFT JOIN grupos g ON g.gru_codigo = p.pro_grupo
      WHERE ${onde}
      ORDER BY p.pro_codprod, p.pro_id
      LIMIT $4 OFFSET $5`,
    [...base, filtro.limite, filtro.deslocamento],
  );
  const categorias = await cx.query(
    `SELECT DISTINCT p.pro_grupo AS id, COALESCE(NULLIF(btrim(g.gru_nome), ''), 'GERAL') AS nome
       FROM cad_prod p LEFT JOIN grupos g ON g.gru_codigo = p.pro_grupo
      WHERE p.pro_industria = $1 AND p.pro_status IS NOT FALSE AND p.pro_grupo IS NOT NULL
      ORDER BY 2, 1`,
    [ind.id],
  );
  const precos = new Map<string, { preco: string | null; preco_txt: string }>();
  if (tabela !== null && pagina.rows.length > 0) {
    const prods = await repo.produtosPorIdComPreco(
      cx,
      ind.id,
      tabela,
      pagina.rows.map((x) => Number(x.id)),
    );
    for (const it of await motorDePreco(cx, link, ind, tabela, prods)) {
      precos.set(it.codigo, {
        preco: it.preco,
        preco_txt: it.preco_txt ?? SEM_PRECO_NA_TABELA,
      });
    }
  }
  return {
    total: Number(total.rows[0]?.n ?? 0),
    limite: filtro.limite,
    deslocamento: filtro.deslocamento,
    tabela,
    produtos: pagina.rows.map((x) => {
      const p = precos.get(x.codigo as string);
      return {
        codigo: x.codigo as string,
        nome: (x.nome as string | null) ?? null,
        categoria:
          x.grupo === null
            ? null
            : {
                id: Number(x.grupo),
                nome: ((x.grupo_nome as string | null) ?? "GERAL").trim(),
              },
        embalagem: x.embalagem === null ? null : Number(x.embalagem),
        preco: p?.preco ?? null,
        preco_txt: p?.preco_txt ?? SEM_PRECO_NA_TABELA,
      };
    }),
    categorias: categorias.rows.map((c) => ({
      id: Number(c.id),
      nome: c.nome as string,
    })),
  };
}

/* ================================== /abc ================================== */

export async function lerCurvaAbc(
  cx: Cx,
  link: ContextoDoLink,
  ind: IndustriaDoLink,
) {
  const acumulado = `SUM(v.valor) OVER (ORDER BY v.valor DESC, v.codigo ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW) / t.total * 100`;
  const r = await cx.query(
    `WITH v AS (
       SELECT ip.ite_produto AS codigo, MIN(ip.ite_nomeprod) AS nome,
              COALESCE(SUM(ip.ite_quant), 0)::numeric AS quantidade,
              ROUND(COALESCE(SUM(ip.ite_totliquido), 0)::numeric, 2) AS valor,
              COUNT(DISTINCT p.ped_pedido)::int AS pedidos,
              to_char(MAX(p.ped_data), 'DD/MM/YYYY') AS ultima_compra
         FROM itens_ped ip
         JOIN pedidos p ON TRIM(ip.ite_pedido) = TRIM(p.ped_pedido) AND ip.ite_industria = p.ped_industria
        WHERE p.ped_cliente = $1 AND p.ped_industria = $2
          AND p.ped_situacao IN ${SITUACOES_DE_VENDA_SQL} AND ${ATE_HOJE}
          AND p.ped_data >= (now() - INTERVAL '12 months')::date
        GROUP BY ip.ite_produto
       HAVING COALESCE(SUM(ip.ite_totliquido), 0) > 0
     ), t AS (SELECT SUM(valor) AS total FROM v)
     SELECT v.codigo, v.nome, v.quantidade::text AS quantidade, v.valor::text AS valor, v.pedidos, v.ultima_compra,
            ROUND(v.valor / t.total * 100, 2)::text AS pct,
            ROUND(${acumulado}, 2)::text AS pct_acumulado,
            CASE WHEN ${acumulado} <= 80 THEN 'A' WHEN ${acumulado} <= 95 THEN 'B' ELSE 'C' END AS classe,
            t.total::text AS total
       FROM v CROSS JOIN t
      ORDER BY v.valor DESC, v.codigo
      LIMIT ${MAX_LINHAS_LIDAS_DA_CURVA}`,
    [link.cliente, ind.id],
  );
  const linhas = r.rows;
  const por = (c: string): number =>
    linhas.filter((x) => x.classe === c).length;
  return {
    industria: { id: ind.id, nome: ind.nome },
    resumo: {
      total_valor_txt: dinheiro(
        (linhas[0]?.total as string | undefined) ?? "0",
      ),
      total_produtos: linhas.length,
      quantidade_a: por("A"),
      quantidade_b: por("B"),
      quantidade_c: por("C"),
    },
    truncado: linhas.length > MAX_ITENS_DA_CURVA_ABC,
    itens: linhas.slice(0, MAX_ITENS_DA_CURVA_ABC).map((x) => ({
      codigo: x.codigo as string,
      nome: (x.nome as string | null) ?? null,
      quantidade_txt: numTxt(x.quantidade as string),
      valor_txt: dinheiro(x.valor as string),
      pedidos: Number(x.pedidos),
      ultima_compra: x.ultima_compra as string,
      pct_txt: pctTxt(x.pct as string),
      pct_acumulado_txt: pctTxt(x.pct_acumulado as string),
      classe: x.classe as string,
    })),
  };
}

/* ================================ /recompra ================================ */

export async function lerRecompra(
  cx: Cx,
  link: ContextoDoLink,
  ind: IndustriaDoLink,
) {
  const r = await cx.query(
    `WITH historico AS (
       SELECT ip.ite_produto AS codigo, MIN(ip.ite_nomeprod) AS nome, p.ped_data::date AS data_compra,
              SUM(ip.ite_quant)::numeric AS qtd
         FROM itens_ped ip
         JOIN pedidos p ON TRIM(ip.ite_pedido) = TRIM(p.ped_pedido) AND ip.ite_industria = p.ped_industria
        WHERE p.ped_cliente = $1 AND p.ped_industria = $2
          AND p.ped_situacao IN ${SITUACOES_DE_VENDA_SQL} AND ${ATE_HOJE}
          AND p.ped_data >= (now() - INTERVAL '18 months')::date
        GROUP BY ip.ite_produto, p.ped_data::date
     ), agregado AS (
       SELECT codigo, MIN(nome) AS nome, COUNT(*)::int AS num_compras, MAX(data_compra) AS ultima_compra,
              AVG(qtd)::numeric AS qtd_media,
              CASE WHEN COUNT(*) > 1 THEN (MAX(data_compra) - MIN(data_compra))::numeric / (COUNT(*) - 1) END AS intervalo_dias
         FROM historico GROUP BY codigo HAVING COUNT(*) >= 2
     )
     SELECT codigo, nome, num_compras, to_char(ultima_compra, 'DD/MM/YYYY') AS ultima_compra,
            ROUND(qtd_media, 2)::text AS qtd_media, ROUND(intervalo_dias, 0)::int AS intervalo_dias,
            (CURRENT_DATE - ultima_compra)::int AS dias_desde_ultima,
            ((CURRENT_DATE - ultima_compra) - ROUND(intervalo_dias)::int)::int AS atraso_dias
       FROM agregado
      WHERE intervalo_dias IS NOT NULL AND intervalo_dias BETWEEN 7 AND 180
        AND (CURRENT_DATE - ultima_compra) >= intervalo_dias
      ORDER BY atraso_dias DESC, codigo
      LIMIT ${MAX_ITENS_DA_RECOMPRA}`,
    [link.cliente, ind.id],
  );
  return {
    industria: { id: ind.id, nome: ind.nome },
    itens: r.rows.map((x) => ({
      codigo: x.codigo as string,
      nome: (x.nome as string | null) ?? null,
      compras: Number(x.num_compras),
      ultima_compra: x.ultima_compra as string,
      quantidade_media_txt: numTxt(x.qtd_media as string),
      intervalo_dias: Number(x.intervalo_dias),
      dias_desde_ultima: Number(x.dias_desde_ultima),
      atraso_dias: Number(x.atraso_dias),
    })),
  };
}

/* ================================= /painel ================================= */

export async function lerPainel(
  cx: Cx,
  link: ContextoDoLink,
  ind: IndustriaDoLink,
) {
  const args = [link.cliente, ind.id];
  const mensal = await cx.query(
    `SELECT to_char(date_trunc('month', p.ped_data), 'MM/YYYY') AS mes,
            ROUND(SUM(COALESCE(p.ped_totliq, p.ped_totbruto, 0))::numeric, 2)::text AS total
       FROM pedidos p
      WHERE p.ped_cliente = $1 AND p.ped_industria = $2 AND p.ped_situacao IN ${SITUACOES_DE_VENDA_SQL} AND ${ATE_HOJE} AND ${TEM_ITENS}
        AND p.ped_data >= date_trunc('month', now()) - INTERVAL '5 months'
      GROUP BY date_trunc('month', p.ped_data) ORDER BY date_trunc('month', p.ped_data)`,
    args,
  );
  const esquecidos = await cx.query(
    `SELECT ip.ite_produto AS codigo, MIN(ip.ite_nomeprod) AS nome, to_char(MAX(p.ped_data), 'DD/MM/YYYY') AS ultima_compra
       FROM itens_ped ip
       JOIN pedidos p ON TRIM(ip.ite_pedido) = TRIM(p.ped_pedido) AND ip.ite_industria = p.ped_industria
      WHERE p.ped_cliente = $1 AND p.ped_industria = $2 AND p.ped_situacao IN ${SITUACOES_DE_VENDA_SQL} AND ${ATE_HOJE}
        AND ip.ite_produto NOT IN (
          SELECT ip2.ite_produto FROM itens_ped ip2
            JOIN pedidos p2 ON TRIM(ip2.ite_pedido) = TRIM(p2.ped_pedido) AND ip2.ite_industria = p2.ped_industria
           WHERE p2.ped_cliente = $1 AND p2.ped_industria = $2 AND p2.ped_situacao IN ${SITUACOES_DE_VENDA_SQL} AND ${ATE_HOJE_P2}
             AND p2.ped_data >= (now() - INTERVAL '90 days')::date AND ip2.ite_produto IS NOT NULL)
      GROUP BY ip.ite_produto ORDER BY MAX(p.ped_data) DESC, ip.ite_produto LIMIT 6`,
    args,
  );
  const topo = await cx.query(
    `SELECT ip.ite_produto AS codigo, MIN(ip.ite_nomeprod) AS nome,
            ROUND(SUM(COALESCE(ip.ite_totliquido, 0))::numeric, 2)::text AS total
       FROM itens_ped ip
       JOIN pedidos p ON TRIM(ip.ite_pedido) = TRIM(p.ped_pedido) AND ip.ite_industria = p.ped_industria
      WHERE p.ped_cliente = $1 AND p.ped_industria = $2 AND p.ped_situacao IN ${SITUACOES_DE_VENDA_SQL} AND ${ATE_HOJE}
        AND p.ped_data >= (now() - INTERVAL '12 months')::date
      GROUP BY ip.ite_produto ORDER BY SUM(COALESCE(ip.ite_totliquido, 0)) DESC, ip.ite_produto LIMIT 5`,
    args,
  );
  /* SUGESTÕES («outros lojistas compram»): a ÚNICA consulta que olha para outros clientes. Só clientes ATIVOS, só pedido
     de venda com itens, só da MESMA indústria, e só o que pelo menos N outros compraram; devolve código e nome, NUNCA a
     contagem (nem o cliente): o número de compradores sozinho já diz quem compra. */
  const sugestoes = await cx.query(
    `SELECT ip.ite_produto AS codigo, MIN(ip.ite_nomeprod) AS nome
       FROM itens_ped ip
       JOIN pedidos p ON TRIM(ip.ite_pedido) = TRIM(p.ped_pedido) AND ip.ite_industria = p.ped_industria
       JOIN clientes c ON c.cli_codigo = p.ped_cliente
      WHERE p.ped_industria = $2 AND p.ped_situacao IN ${SITUACOES_DE_VENDA_SQL} AND ${ATE_HOJE}
        AND p.ped_cliente <> $1 AND ${clienteAtivoSQL("c")}
        AND ip.ite_produto IS NOT NULL
        AND ip.ite_produto NOT IN (
          SELECT ip2.ite_produto FROM itens_ped ip2
            JOIN pedidos p2 ON TRIM(ip2.ite_pedido) = TRIM(p2.ped_pedido) AND ip2.ite_industria = p2.ped_industria
           WHERE p2.ped_cliente = $1 AND p2.ped_industria = $2 AND p2.ped_situacao IN ${SITUACOES_DE_VENDA_SQL} AND ${ATE_HOJE_P2}
             AND ip2.ite_produto IS NOT NULL)
      GROUP BY ip.ite_produto
     HAVING COUNT(DISTINCT p.ped_cliente) >= ${MIN_COMPRADORES_DA_SUGESTAO}
      ORDER BY COUNT(DISTINCT p.ped_cliente) DESC, ip.ite_produto LIMIT 5`,
    args,
  );
  const ultimo = await cx.query(
    `SELECT p.ped_pedido AS pedido, (CURRENT_DATE - p.ped_data::date)::int AS dias
       FROM pedidos p
      WHERE p.ped_cliente = $1 AND p.ped_industria = $2 AND p.ped_situacao IN ${SITUACOES_DE_VENDA_SQL} AND ${ATE_HOJE} AND ${TEM_ITENS}
      ORDER BY p.ped_data DESC NULLS LAST, p.ped_numero DESC LIMIT 1`,
    args,
  );
  let itensDoUltimo: {
    codigo: string;
    nome: string | null;
    quantidade_txt: string;
  }[] = [];
  if (ultimo.rows[0]) {
    const it = await cx.query(
      `SELECT ite_produto AS codigo, MIN(ite_nomeprod) AS nome, SUM(ite_quant)::numeric::text AS quantidade
         FROM itens_ped WHERE ite_pedido = $1 AND ite_industria = $2
        GROUP BY ite_produto ORDER BY SUM(ite_quant) DESC, ite_produto LIMIT 50`,
      [ultimo.rows[0].pedido, ind.id],
    );
    itensDoUltimo = it.rows.map((x) => ({
      codigo: x.codigo as string,
      nome: (x.nome as string | null) ?? null,
      quantidade_txt: numTxt(x.quantidade as string),
    }));
  }
  return {
    industria: { id: ind.id, nome: ind.nome },
    mensal: mensal.rows.map((x) => ({
      mes: x.mes as string,
      total_txt: dinheiro(x.total as string),
    })),
    esquecidos: esquecidos.rows.map((x) => ({
      codigo: x.codigo as string,
      nome: (x.nome as string | null) ?? null,
      ultima_compra: x.ultima_compra as string,
    })),
    top_produtos: topo.rows.map((x) => ({
      codigo: x.codigo as string,
      nome: (x.nome as string | null) ?? null,
      total_comprado_txt: dinheiro(x.total as string),
    })),
    sugestoes: sugestoes.rows.map((x) => ({
      codigo: x.codigo as string,
      nome: (x.nome as string | null) ?? null,
    })),
    ultimo_pedido: ultimo.rows[0]
      ? { dias: Number(ultimo.rows[0].dias), itens: itensDoUltimo }
      : null,
  };
}

/* =============================== /tabela-precos =============================== */

const logoOuNada = (t: unknown): string | null =>
  typeof t === "string" && t.length > 0 && t.length <= MAX_LOGOTIPO ? t : null;

interface ItemDaTabela {
  codigo: string;
  nome: string | null;
  grupo: string;
  embalagem: number | null;
  lista_txt: string;
  preco: string;
  preco_txt: string;
}

interface ItensDaTabela {
  itens: ItemDaTabela[];
  sem_preco: number;
  truncado: boolean;
  gerado_em: string;
}

/**
 * F6 (achado 3 do revisor): a parte cara da tabela (o motor sobre a tabela inteira) fica guardada por 60 s por (link, indústria,
 * tabela): o mesmo lojista que reabre a tabela não roda o motor de novo. Só em memória, vence por tempo e tem teto de entradas
 * (cheio, a mais antiga sai). O preço depende do CLIENTE (descontos), por isso a chave tem o link.
 */
export const VALIDADE_DA_TABELA_GUARDADA_MS = 60_000;
const MAX_TABELAS_GUARDADAS = 50;
const tabelasGuardadas = new Map<string, { ate: number; v: ItensDaTabela }>();

function tabelaGuardada(chave: string, agora: number): ItensDaTabela | null {
  const g = tabelasGuardadas.get(chave);
  if (!g) return null;
  if (g.ate <= agora) {
    tabelasGuardadas.delete(chave);
    return null;
  }
  return g.v;
}

function guardarTabela(chave: string, v: ItensDaTabela, agora: number): void {
  for (const [k, g] of tabelasGuardadas)
    if (g.ate <= agora) tabelasGuardadas.delete(k);
  if (tabelasGuardadas.size >= MAX_TABELAS_GUARDADAS) {
    const maisAntiga = tabelasGuardadas.keys().next().value;
    if (maisAntiga !== undefined) tabelasGuardadas.delete(maisAntiga);
  }
  tabelasGuardadas.set(chave, {
    ate: agora + VALIDADE_DA_TABELA_GUARDADA_MS,
    v,
  });
}

/** Só para teste: esquece as tabelas guardadas. */
export function esquecerTabelasParaTeste(): void {
  tabelasGuardadas.clear();
}

const ordemDaTabela = (
  a: { grupo: string; codigo: string },
  b: { grupo: string; codigo: string },
): number =>
  (a.grupo === "GERAL" ? 1 : 0) - (b.grupo === "GERAL" ? 1 : 0) ||
  a.grupo.localeCompare(b.grupo, "pt-BR") ||
  a.codigo.localeCompare(b.codigo, "pt-BR");

/** Os itens da tabela com o preço do motor. Ordena e CORTA no teto ANTES do motor (o motor só roda no que vai sair). */
async function itensDaTabela(
  cx: Cx,
  link: ContextoDoLink,
  ind: IndustriaDoLink,
  tabela: string,
): Promise<ItensDaTabela> {
  const prods = await repo.produtosDaTabelaComPreco(cx, ind.id, tabela);
  const inativos = new Set(
    (
      await cx.query(
        `SELECT pro_id FROM cad_prod WHERE pro_industria = $1 AND pro_status IS FALSE`,
        [ind.id],
      )
    ).rows.map((x) => Number(x.pro_id)),
  );
  const gruposUsados = [
    ...new Set(prods.flatMap((p) => (p.grupo !== null ? [p.grupo] : []))),
  ];
  const grupos = new Map(
    (
      await cx.query(
        `SELECT gru_codigo, btrim(gru_nome) AS nome FROM grupos WHERE gru_codigo = ANY($1::int[])`,
        [gruposUsados],
      )
    ).rows.map((g) => [Number(g.gru_codigo), String(g.nome ?? "")]),
  );
  const ativos = prods
    .filter((p) => !inativos.has(p.proId))
    .map((p) => ({
      p,
      codigo: p.codigo,
      grupo: (p.grupo !== null ? grupos.get(p.grupo) : "") || "GERAL",
    }))
    .sort(ordemDaTabela);
  const truncado = ativos.length > MAX_ITENS_DA_TABELA_DE_PRECOS;
  const daVez = ativos.slice(0, MAX_ITENS_DA_TABELA_DE_PRECOS);
  const motor = new Map(
    (
      await motorDePreco(
        cx,
        link,
        ind,
        tabela,
        daVez.map((x) => x.p),
      )
    ).map((i) => [i.codigo, i]),
  );
  const itens: ItemDaTabela[] = [];
  let semPreco = 0;
  for (const { p, grupo } of daVez) {
    const m = motor.get(p.codigo);
    if (!m || m.preco === null || m.preco_txt === null) {
      semPreco++;
      continue;
    }
    itens.push({
      codigo: p.codigo,
      nome: p.nome,
      grupo,
      embalagem: p.embalagem,
      lista_txt: p.tabela.bruto
        ? dinheiro(p.tabela.bruto)
        : SEM_PRECO_NA_TABELA,
      preco: m.preco,
      preco_txt: m.preco_txt,
    });
  }
  return {
    itens,
    sem_preco: semPreco,
    truncado,
    gerado_em: new Date().toISOString(),
  };
}

/**
 * A tabela de preços do lojista para imprimir. F6 (achado 3): sem os logotipos (até 2 imagens de ~2 MB vão por
 * `/tabela-precos/logotipos`, rota própria com limite próprio); os itens vêm do que foi guardado há menos de 60 s, quando há.
 */
export async function lerTabelaDePrecos(
  cx: Cx,
  link: ContextoDoLink,
  ind: IndustriaDoLink,
  agora = Date.now(),
) {
  const cli = await cx.query(
    `SELECT COALESCE(NULLIF(btrim(cli_nomred), ''), btrim(cli_nome), '') AS nome, cli_cnpj AS cnpj,
            cli_cidade AS cidade, cli_uf AS uf FROM clientes WHERE cli_codigo = $1`,
    [link.cliente],
  );
  const fab = await cx.query(
    `SELECT for_nome AS razao_social, for_cgc AS cnpj FROM fornecedores WHERE for_codigo = $1`,
    [ind.id],
  );
  const emp = await cx.query(
    `SELECT emp_nome AS nome, emp_cnpj AS cnpj, emp_endereco AS endereco, emp_bairro AS bairro,
            emp_cidade AS cidade, emp_uf AS uf, emp_cep AS cep, emp_fones AS fones
       FROM empresa_status ORDER BY emp_id LIMIT 1`,
  );
  const { tabela: tabelaCad, row } = await linhaDaPolitica(
    cx,
    link.cliente,
    ind.id,
  );
  const tabela = await tabelaDoClienteValida(cx, ind, tabelaCad);

  let parte: ItensDaTabela = {
    itens: [],
    sem_preco: 0,
    truncado: false,
    gerado_em: new Date(agora).toISOString(),
  };
  if (tabela !== null) {
    const chave = JSON.stringify([link.linkId, ind.id, tabela]);
    const guardada = tabelaGuardada(chave, agora);
    if (guardada) {
      parte = guardada;
    } else {
      parte = await itensDaTabela(cx, link, ind, tabela);
      guardarTabela(chave, parte, agora);
    }
  }
  const e = emp.rows[0];
  const c = cli.rows[0];
  return {
    representante: e
      ? {
          nome: e.nome ?? null,
          cnpj: e.cnpj ?? null,
          endereco: e.endereco ?? null,
          bairro: e.bairro ?? null,
          cidade: e.cidade ?? null,
          uf: e.uf ?? null,
          cep: e.cep ?? null,
          fones: e.fones ?? null,
          logotipo: null, // F6: vem de /tabela-precos/logotipos
        }
      : null,
    cliente: c
      ? {
          nome: c.nome as string,
          cnpj: (c.cnpj as string | null) ?? null,
          cidade: (c.cidade as string | null) ?? null,
          uf: (c.uf as string | null) ?? null,
        }
      : null,
    industria: {
      id: ind.id,
      nome: ind.nome,
      razao_social: (fab.rows[0]?.razao_social as string | null) ?? null,
      cnpj: (fab.rows[0]?.cnpj as string | null) ?? null,
      logotipo: null, // F6: vem de /tabela-precos/logotipos
    },
    politica: { tabela, descontos: descontosTxt(row) },
    itens: parte.itens,
    sem_preco: parte.sem_preco,
    truncado: parte.truncado,
    gerado_em: parte.gerado_em,
  };
}

/** F6 (achado 3): os 2 logotipos da tabela de preços (do representante e da indústria), à parte e com limite próprio. */
export async function lerLogotiposDaTabela(cx: Cx, ind: IndustriaDoLink) {
  const fab = await cx.query(
    `SELECT for_logotipo AS logotipo FROM fornecedores WHERE for_codigo = $1`,
    [ind.id],
  );
  const emp = await cx.query(
    `SELECT emp_logotipo AS logotipo FROM empresa_status ORDER BY emp_id LIMIT 1`,
  );
  return {
    representante: logoOuNada(emp.rows[0]?.logotipo),
    industria: logoOuNada(fab.rows[0]?.logotipo),
  };
}

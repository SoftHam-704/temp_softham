import { pedidoTemItensSQL } from "../../shared/pedidoComItens";
import { Request, Response } from "express";
import { query, withTransaction } from "../../config/db";
import { ADMIN_ROLES, resolveVendedorScope } from "../../shared/scope";
import { excluiInativoSQL, clienteAtivoSQL } from "../../shared/clienteAtivo";
import { carteiraClienteClause, escopoDeTela } from "../../shared/carteira";
import { podeVerMeta } from "../../shared/meta";
import { ErroDeEntrada, inteiroPositivo } from "../../shared/entrada";

/**
 * RADAR — Fase 2 do CRM V2 (leitura). Os 3 handlers abaixo são o PORTE VERBATIM dos
 * handlers do backend V1 (RepOne/backend/src/modules/crm/crm.controller.ts:492/595/715):
 * a matemática (janelas de trimestre, NOT EXISTS de recompra, meta×3 pivotada, LTV,
 * ciclo por LAG, faixas 90/120/150/180, dossiê 360º) é LEI — não se toca.
 *
 * Autorizadas (contrato do arquiteto, crm-03-arquitetura.md §3) só 3 mudanças:
 *   1. Fonte de visita: repcrm_visita (fantasma no V1) → crm_visita (Fase 0).
 *      ⚠️ SUPERADA em 2026-08-26: a fonte agora é o PAR `visitas_campo` +
 *      `registro_visitas`, e a `crm_visita` está aposentada (aguarda DROP).
 *      Ver o cabeçalho de `upsertVisita` para a medição que motivou.
 *   2. Escopo por vendedor: o token não traz ven_codigo — resolve-se via
 *      vendedores.ven_codusu; master/gerencia/admin/superadmin veem a carteira toda.
 *   3. Rename mecânico: v.id → v.crm_visita_id (a PK nova da crm_visita).
 *
 * Achados registrados no relatório de entrega (não corrigidos aqui em silêncio):
 *   - V1 tinha um alias `v` ausente na query de "visitas da semana" (FROM repcrm_visita
 *     sem alias, mas o filtro usava `v.ven_codigo`) — corrigido aqui (FROM crm_visita v),
 *     porque agora o filtro por vendedor dispara SEMPRE pra REP comum (no V1 dependia de
 *     um ?ven_codigo opcional que raramente vinha preenchido).
 *   - V1 montava os placeholders extras do filtro de carteira (venId/indústria/busca)
 *     como $8+, mas executava a query com `params.slice(0, 7)` — os binds extras nunca
 *     eram enviados. Corrigido: passa o array `params` inteiro.
 */

function err(res: Response, e: any, ctx = "") {
  // entrada inválida do cliente (inteiro enorme, formato errado) = 400 em PT-BR, nunca 500
  if (e instanceof ErroDeEntrada) {
    res.status(400).json({ code: "BAD_REQUEST", message: e.message });
    return;
  }
  console.error(`❌ [CRM]${ctx ? " " + ctx : ""}:`, e?.message ?? e);
  res
    .status(500)
    .json({ code: "INTERNAL_ERROR", message: e?.message ?? "Erro interno" });
}

// excluiInativoSQL morou aqui até 2026-07-06 — extraída pra `shared/clienteAtivo.ts`
// quando o BI (Portal Home) virou a 2ª ocorrência da mesma função. Import no topo.

// Helper: início/fim do trimestre atual e anterior — VERBATIM V1 (crm.controller.ts:481).
function trimestre(offset = 0) {
  const now = new Date();
  const q = Math.floor(now.getMonth() / 3) + offset;
  const year = now.getFullYear() + Math.floor(q / 4);
  const qNorm = ((q % 4) + 4) % 4;
  const start = new Date(year, qNorm * 3, 1);
  const end = new Date(year, qNorm * 3 + 3, 0);
  return {
    start: start.toISOString().slice(0, 10),
    end: end.toISOString().slice(0, 10),
  };
}

// ADMIN_ROLES e resolveVendedorScope moraram aqui até 2026-07-06 — extraídos pra
// `src/shared/scope.ts` quando o BI (Radar de Vendas) virou a 2ª ocorrência da mesma
// função (regra da casa: não duplicar). Import no topo do arquivo.

// ════════════════════════════════════════════════════════════════════
// GET /crm/radar
// ════════════════════════════════════════════════════════════════════
export async function radarHandler(req: Request, res: Response): Promise<void> {
  try {
    const { venId, isMaster } = await escopoDeTela(req);
    const tAtual = trimestre(0);
    const tAnter = trimestre(-1);

    if (!isMaster && venId === null) {
      // REP sem vendedor vinculado — carteira vazia, não é erro (mission: "retorna vazio").
      res.json({
        success: true,
        data: {
          trimestre_atual: tAtual,
          trimestre_anterior: tAnter,
          em_risco: [],
          metas: [],
          metas_visiveis: false,
          visitas_semana: { total: 0, com_pedido: 0, hoje: 0 },
        },
      });
      return;
    }

    /* 🔒 CARTEIRA = cadastro do cliente (`cli_vendedor`), não autoria do pedido (Hamilton). Os clientes em risco são
       os da carteira do operador, com TODAS as compras deles (qualquer autor). */
    const paramsAlertas: unknown[] = [
      tAnter.start,
      tAnter.end,
      tAtual.start,
      tAtual.end,
    ];
    const rosterAlertas = await carteiraClienteClause(
      req,
      paramsAlertas,
      "c.cli_vendedor",
    );
    /* D-13/D-17: a meta (da indústria, com a venda da empresa ao lado) só para quem tem papel de gestor (`podeVerMeta`). */
    const veMeta = await podeVerMeta(req);
    const venWhereV = venId ? `AND v.ven_codigo = ${venId}` : "";

    const [alertas, metaRows, visitaRows] = await Promise.all([
      // Clientes que compraram no trimestre anterior mas NÃO no atual — VERBATIM V1 (:506).
      query(
        `
        SELECT
          c.cli_codigo,
          c.cli_nomred,
          c.cli_cidade,
          c.cli_uf,
          c.cli_fone1,
          MAX(p_ant.ped_data) AS ultima_compra,
          COUNT(DISTINCT p_ant.ped_pedido) AS pedidos_trimestre_anterior,
          COALESCE(SUM(p_ant.ped_totliq), 0) AS valor_trimestre_anterior
        FROM clientes c
        JOIN pedidos p_ant ON p_ant.ped_cliente = c.cli_codigo
          AND p_ant.ped_data BETWEEN $1 AND $2
          AND p_ant.ped_situacao IN ('P','F')
          AND ${pedidoTemItensSQL("p_ant")}
        WHERE NOT EXISTS (
          SELECT 1 FROM pedidos p_atual
          WHERE p_atual.ped_cliente = c.cli_codigo
            AND p_atual.ped_data BETWEEN $3 AND $4
            AND p_atual.ped_situacao IN ('P','F')
            AND ${pedidoTemItensSQL("p_atual")}
        )
          AND ${excluiInativoSQL("c")}
          AND ${clienteAtivoSQL("c")}${rosterAlertas}
        GROUP BY c.cli_codigo, c.cli_nomred, c.cli_cidade, c.cli_uf, c.cli_fone1
        ORDER BY valor_trimestre_anterior DESC
        LIMIT 50
      `,
        paramsAlertas,
      ),

      // Meta do trimestre atual por indústria — VERBATIM V1 (:535).
      !veMeta
        ? Promise.resolve({ rows: [] })
        : query(
            `
        SELECT
          f.for_codigo,
          f.for_nomered,
          COALESCE(
            CASE EXTRACT(MONTH FROM CURRENT_DATE)::int
              WHEN 1 THEN m.met_jan WHEN 2 THEN m.met_fev WHEN 3 THEN m.met_mar
              WHEN 4 THEN m.met_abr WHEN 5 THEN m.met_mai WHEN 6 THEN m.met_jun
              WHEN 7 THEN m.met_jul WHEN 8 THEN m.met_ago WHEN 9 THEN m.met_set
              WHEN 10 THEN m.met_out WHEN 11 THEN m.met_nov WHEN 12 THEN m.met_dez
            END, 0
          ) * 3 AS meta_trimestre,
          COALESCE(SUM(p.ped_totliq), 0) AS realizado
        FROM fornecedores f
        LEFT JOIN ind_metas m ON m.met_industria = f.for_codigo
          AND m.met_ano = EXTRACT(YEAR FROM CURRENT_DATE)::int
        LEFT JOIN pedidos p ON p.ped_industria = f.for_codigo
          AND p.ped_data BETWEEN $1 AND $2
          AND p.ped_situacao IN ('P','F')
          AND ${pedidoTemItensSQL("p")}
        GROUP BY f.for_codigo, f.for_nomered, m.met_jan, m.met_fev, m.met_mar,
          m.met_abr, m.met_mai, m.met_jun, m.met_jul, m.met_ago, m.met_set,
          m.met_out, m.met_nov, m.met_dez
        HAVING COALESCE(
          CASE EXTRACT(MONTH FROM CURRENT_DATE)::int
            WHEN 1 THEN m.met_jan WHEN 2 THEN m.met_fev WHEN 3 THEN m.met_mar
            WHEN 4 THEN m.met_abr WHEN 5 THEN m.met_mai WHEN 6 THEN m.met_jun
            WHEN 7 THEN m.met_jul WHEN 8 THEN m.met_ago WHEN 9 THEN m.met_set
            WHEN 10 THEN m.met_out WHEN 11 THEN m.met_nov WHEN 12 THEN m.met_dez
          END, 0
        ) > 0
        ORDER BY meta_trimestre DESC
      `,
            [tAtual.start, tAtual.end],
          ),

      // Visitas desta semana — hoje sobre `visitas_campo` (o consolidado do par).
      // Alias `v`
      // acrescentado: no V1 a FROM não tinha alias mas o filtro usava `v.ven_codigo`
      // (bug latente — só não estourava porque ?ven_codigo raramente vinha na querystring).
      query(
        `
        SELECT
          COUNT(*) AS total_semana,
          COUNT(*) FILTER (WHERE resultado = 'positivou') AS com_pedido,
          COUNT(*) FILTER (WHERE data = CURRENT_DATE) AS hoje
        FROM visitas_campo v
        WHERE data >= date_trunc('week', CURRENT_DATE)
        ${venWhereV}
      `,
        [],
      ),
    ]);

    res.json({
      success: true,
      data: {
        trimestre_atual: tAtual,
        trimestre_anterior: tAnter,
        em_risco: alertas.rows,
        metas: metaRows.rows,
        metas_visiveis: veMeta,
        visitas_semana: {
          total: Number(visitaRows.rows[0]?.total_semana ?? 0),
          com_pedido: Number(visitaRows.rows[0]?.com_pedido ?? 0),
          hoje: Number(visitaRows.rows[0]?.hoje ?? 0),
        },
      },
    });
  } catch (e) {
    err(res, e, "radar");
  }
}

// ════════════════════════════════════════════════════════════════════
// GET /crm/carteira?status=&industria=&search=
// ════════════════════════════════════════════════════════════════════
export async function carteiraHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const { status, industria, search } = req.query as Record<string, string>;
    const { venId, isMaster } = await escopoDeTela(req);

    if (!isMaster && venId === null) {
      res.json({ success: true, data: [] });
      return;
    }

    const tAtual = trimestre(0);
    const tAnter = trimestre(-1);
    const t3Anter = trimestre(-3);

    // NOTA: o V1 também computava `t2Anter` (trimestre(-2)) e empurrava seu start/end
    // pro array de params ($5/$6) — mas NUNCA referenciava esses 2 placeholders em
    // lugar nenhum do texto da query. O Postgres não consegue inferir o tipo de um
    // parâmetro que nunca aparece no SQL ("could not determine data type of parameter
    // $5"), então essa chamada sempre quebrava (confirmado ao vivo — ver relatório).
    // Removido por ser código morto; $7 (t3Anter.start) vira $5, sem mudar nenhum filtro.
    const params: any[] = [
      tAtual.start,
      tAtual.end,
      tAnter.start,
      tAnter.end,
      t3Anter.start,
    ];
    let extraWhere = "";

    /* 🔒 CARTEIRA = cadastro do cliente (`c.cli_vendedor`), não autoria do pedido: as compras do cliente contam
       inteiras (qualquer autor). UMA regra só: o operador vê exatamente o que o master vê nesta tela (mesmo JOIN /
       mesma janela de compras), filtrado pela carteira dele. Master/gerência/interruptor desligado: tudo. */
    const rosterCarteira = await carteiraClienteClause(
      req,
      params,
      "c.cli_vendedor",
    );
    if (industria && !isNaN(parseInt(industria))) {
      params.push(inteiroPositivo(industria, "industria"));
      extraWhere += ` AND p_all.ped_industria = $${params.length}`;
    }

    // AJUSTE (achado ao vivo — ver relatório): o V1 empurrava esse filtro pra dentro do
    // `extraWhere` da CTE `compras`, que só enxerga `p_all` — `c.cli_nomred`/`c.cli_nome`
    // lá dentro estoura "missing FROM-clause entry for table c" (SEMPRE quebrava quando
    // `search` era usado). `c` só existe no SELECT externo (mesmo lugar do statusFiltro),
    // então o predicado de busca por nome vai pra `searchWhere` e é aplicado lá — mesmo
    // conjunto final de clientes, só corrigido de escopo de alias, sem tocar LTV/faixas.
    let searchWhere = "";
    if (search) {
      params.push(`%${search}%`);
      searchWhere = ` AND (c.cli_nomred ILIKE $${params.length} OR c.cli_nome ILIKE $${params.length})`;
    }

    const VALID_STATUS = [
      "ativo",
      "quase_inativo",
      "inativo_recente",
      "inativo",
      "ex_cliente",
    ];
    const statusFiltro =
      status && status !== "todos" && VALID_STATUS.includes(status)
        ? status
        : null;

    // VERBATIM V1 (:617) — CTEs compras/ultima_visita/ciclos, LTV, ciclo por LAG, faixas
    // exatas 90/120/150/180, ordenação recuperável-primeiro. ÚNICA troca de fonte na CTE
    // ultima_visita: hoje sobre `visitas_campo` (o consolidado do par).
    const result = await query(
      `
      WITH compras AS (
        SELECT
          p_all.ped_cliente,
          MAX(p_all.ped_data)                                                  AS ultima_compra,
          COUNT(DISTINCT p_all.ped_pedido)                                     AS total_pedidos,
          COALESCE(SUM(p_all.ped_totliq), 0)                                   AS ltv,
          COUNT(DISTINCT p_all.ped_pedido) FILTER (
            WHERE p_all.ped_data BETWEEN $1 AND $2)                           AS ped_t0,
          COUNT(DISTINCT p_all.ped_pedido) FILTER (
            WHERE p_all.ped_data BETWEEN $3 AND $4)                           AS ped_t1,
          COALESCE(SUM(p_all.ped_totliq) FILTER (
            WHERE p_all.ped_data BETWEEN $1 AND $2), 0)                       AS valor_t0,
          COALESCE(SUM(p_all.ped_totliq) FILTER (
            WHERE p_all.ped_data BETWEEN $3 AND $4), 0)                       AS valor_t1
        FROM pedidos p_all
        WHERE p_all.ped_situacao IN ('P','F')
          AND ${pedidoTemItensSQL("p_all")}
          AND p_all.ped_data >= $5
          ${extraWhere}
        GROUP BY p_all.ped_cliente
      ),
      ultima_visita AS (
        SELECT cli_codigo, MAX(data) AS data_visita, MAX(resultado::text) AS ultimo_resultado
        FROM visitas_campo
        WHERE cli_codigo IS NOT NULL
        -- visitas fora do escopo de carteira (Hamilton, 03/11/2026): o operador vê a MESMA última visita que o master vê
        GROUP BY cli_codigo
      ),
      ciclos AS (
        -- Ciclo médio de compra: mediana dos intervalos entre pedidos consecutivos
        SELECT ped_cliente, ROUND(AVG(intervalo))::int AS ciclo_dias
        FROM (
          SELECT ped_cliente,
                 ped_data - LAG(ped_data) OVER (PARTITION BY ped_cliente ORDER BY ped_data) AS intervalo
          FROM pedidos
          WHERE ped_situacao IN ('P','F')
            AND ${pedidoTemItensSQL("pedidos")}
            AND ped_cliente IN (SELECT ped_cliente FROM compras)
        ) sub
        WHERE intervalo IS NOT NULL AND intervalo > 0
        GROUP BY ped_cliente
        HAVING COUNT(*) >= 1
      )
      SELECT
        c.cli_codigo,
        c.cli_nomred,
        c.cli_nome,
        c.cli_cidade,
        c.cli_uf,
        c.cli_fone1,
        cp.ultima_compra,
        COALESCE(cp.total_pedidos, 0)                                          AS total_pedidos,
        COALESCE(cp.ltv, 0)                                                    AS ltv,
        COALESCE(cp.ped_t0, 0)                                                 AS ped_t0,
        COALESCE(cp.ped_t1, 0)                                                 AS ped_t1,
        COALESCE(cp.valor_t0, 0)                                               AS valor_t0,
        COALESCE(cp.valor_t1, 0)                                               AS valor_t1,
        uv.data_visita                                                         AS ultima_visita,
        uv.ultimo_resultado,
        COALESCE((CURRENT_DATE - cp.ultima_compra::date), 9999)                AS dias_sem_comprar,
        ci.ciclo_dias                                                          AS ciclo_compra_dias,
        CASE
          WHEN cp.ultima_compra IS NULL                                        THEN 'ex_cliente'
          WHEN (CURRENT_DATE - cp.ultima_compra::date) <= 90                  THEN 'ativo'
          WHEN (CURRENT_DATE - cp.ultima_compra::date) <= 120                 THEN 'quase_inativo'
          WHEN (CURRENT_DATE - cp.ultima_compra::date) <= 150                 THEN 'inativo_recente'
          WHEN (CURRENT_DATE - cp.ultima_compra::date) <= 180                 THEN 'inativo'
          ELSE                                                                      'ex_cliente'
        END                                                                    AS status_carteira
      FROM clientes c
      JOIN compras cp ON cp.ped_cliente = c.cli_codigo
      LEFT JOIN ultima_visita uv ON uv.cli_codigo = c.cli_codigo
      LEFT JOIN ciclos ci ON ci.ped_cliente = c.cli_codigo
      WHERE ${excluiInativoSQL("c")} AND ${clienteAtivoSQL("c")}${rosterCarteira}
      ${
        statusFiltro
          ? `AND CASE
        WHEN cp.ultima_compra IS NULL THEN 'ex_cliente'
        WHEN (CURRENT_DATE - cp.ultima_compra::date) <= 90  THEN 'ativo'
        WHEN (CURRENT_DATE - cp.ultima_compra::date) <= 120 THEN 'quase_inativo'
        WHEN (CURRENT_DATE - cp.ultima_compra::date) <= 150 THEN 'inativo_recente'
        WHEN (CURRENT_DATE - cp.ultima_compra::date) <= 180 THEN 'inativo'
        ELSE 'ex_cliente'
      END = '${statusFiltro}'`
          : ""
      }
      ${searchWhere}
      ORDER BY
        CASE
          WHEN cp.ultima_compra IS NULL                                        THEN 1
          WHEN (CURRENT_DATE - cp.ultima_compra::date) <= 90                  THEN 5
          WHEN (CURRENT_DATE - cp.ultima_compra::date) <= 120                 THEN 2
          WHEN (CURRENT_DATE - cp.ultima_compra::date) <= 150                 THEN 3
          WHEN (CURRENT_DATE - cp.ultima_compra::date) <= 180                 THEN 4
          ELSE                                                                      1
        END,
        COALESCE(cp.valor_t1, 0) DESC
    `,
      params,
    );
    // ^ FIX vs V1: o V1 executava com `params.slice(0, 7)`, cortando os binds extras
    //   (venId/indústria/busca) que a própria query referenciava como $8+ — sempre
    //   quebrava quando qualquer filtro extra era aplicado. Aqui passa o array inteiro.

    res.json({ success: true, data: result.rows });
  } catch (e) {
    err(res, e, "carteira");
  }
}

// ════════════════════════════════════════════════════════════════════
// GET /crm/carteira/:cli_codigo/ficha
// ════════════════════════════════════════════════════════════════════
export async function fichaHandler(req: Request, res: Response): Promise<void> {
  try {
    const { cli_codigo } = req.params;
    const tAnter = trimestre(-1);

    // VERBATIM V1 (:723) — dossiê 360º: 10 últimos pedidos, 10 últimas visitas, produtos
    // favoritos (TRIM em itens_ped — dívida de performance conhecida, ver arquitetura §8.1),
    // áreas de atuação, ciclo/previsão de próxima compra por LAG.
    const [cliente, pedidos, visitas, produtosFavs, areas, ciclo] =
      await Promise.all([
        query(
          `
        SELECT c.cli_codigo, c.cli_nome, c.cli_nomred,
               c.cli_cidade, c.cli_uf, c.cli_fone1,
               c.cli_atuacaoprincipal
        FROM clientes c
        WHERE c.cli_codigo = $1
      `,
          [cli_codigo],
        ),

        query(
          `
        SELECT p.ped_pedido, p.ped_data, p.ped_totliq, p.ped_situacao,
               f.for_nomered AS industria
        FROM pedidos p
        LEFT JOIN fornecedores f ON f.for_codigo = p.ped_industria
        WHERE p.ped_cliente = $1 AND p.ped_situacao <> 'E'
        ORDER BY p.ped_data DESC LIMIT 10
      `,
          [cli_codigo],
        ),

        /* Hoje sobre `visitas_campo`. A PK volta a ser `id` (era
           `crm_visita_id`) e a coluna de criação chama `criado_em` — o alias
           `created_at` preserva o contrato da API para o frontend. */
        query(
          `
        SELECT v.id, v.cli_codigo, v.data AS data_visita, v.resultado::text AS resultado,
               v.notas, v.duracao_minutos, v.criado_em AS created_at, v.marketing_acao
        FROM visitas_campo v
        WHERE v.cli_codigo = $1
        ORDER BY v.data DESC, v.criado_em DESC LIMIT 10
      `,
          [cli_codigo],
        ),

        query(
          `
        SELECT i.ite_produto, i.ite_nomeprod,
               COUNT(*) AS vezes, SUM(i.ite_quant) AS qtd_total
        FROM itens_ped i
        -- 🔴 AND i.ite_industria = p.ped_industria: ite_pedido NAO e unico (o mesmo
        -- numero existe em industrias diferentes). Sem isto, os "produtos favoritos"
        -- do cliente contam item de OUTRA marca. Bug sistemico cacado no V1 em 3
        -- passes (a649bab, e7f61ab, a851895 + 57632a8: R$ 2,8 mi inflados).
        JOIN pedidos p ON TRIM(p.ped_pedido) = TRIM(i.ite_pedido)
                      AND i.ite_industria = p.ped_industria
        WHERE p.ped_cliente = $1 AND p.ped_situacao IN ('P','F')
          AND p.ped_data >= $2
        GROUP BY i.ite_produto, i.ite_nomeprod
        ORDER BY vezes DESC, qtd_total DESC LIMIT 10
      `,
          [cli_codigo, tAnter.start],
        ),

        query(
          `
        SELECT a.atu_descricao
        FROM area_atu a
        JOIN atua_cli ac ON ac.atu_atuaid = a.atu_id AND ac.atu_idcli = $1
        ORDER BY a.atu_descricao
      `,
          [parseInt(String(cli_codigo))],
        ),

        query(
          `
        SELECT ROUND(AVG(intervalo))::int AS ciclo_dias,
               MAX(ultima)::date          AS ultima_compra
        FROM (
          SELECT
            ped_data - LAG(ped_data) OVER (ORDER BY ped_data) AS intervalo,
            MAX(ped_data) OVER ()                              AS ultima
          FROM pedidos
          WHERE ped_cliente = $1 AND ped_situacao IN ('P','F')
            AND ${pedidoTemItensSQL("pedidos")}
        ) sub
        WHERE intervalo IS NOT NULL AND intervalo > 0
      `,
          [cli_codigo],
        ),
      ]);

    if (!cliente.rows[0]) {
      res
        .status(404)
        .json({ success: false, message: "Cliente não encontrado" });
      return;
    }

    const cicloDias: number | null = ciclo.rows[0]?.ciclo_dias ?? null;
    const ultimaCompra: string | null = ciclo.rows[0]?.ultima_compra ?? null;
    let proximaCompraEm: number | null = null;
    if (cicloDias && ultimaCompra) {
      const proximaData = new Date(ultimaCompra);
      proximaData.setDate(proximaData.getDate() + cicloDias);
      proximaCompraEm = Math.round(
        (proximaData.getTime() - Date.now()) / 86400000,
      );
    }

    res.json({
      success: true,
      data: {
        cliente: cliente.rows[0],
        pedidos: pedidos.rows,
        visitas: visitas.rows,
        produtos_favs: produtosFavs.rows,
        areas: areas.rows.map((r: any) => r.atu_descricao),
        ciclo_compra_dias: cicloDias,
        proxima_compra_em: proximaCompraEm,
      },
    });
  } catch (e) {
    err(res, e, "ficha cliente");
  }
}

// ════════════════════════════════════════════════════════════════════
// Captura de visita — Fase 4a (ESCRITA). Grava no PAR (visitas_campo +
// registro_visitas, mesma transação) o rastro
// do trabalho de campo; idempotente por client_uuid (blinda o offline: reenvio
// da mesma visita nunca duplica) e fecha o laço visita→followup na mesma transação.
// ════════════════════════════════════════════════════════════════════

const VALID_ORIGEM = new Set(["mobile_gps", "ficha", "retroativo"]);

/** Resultado COMERCIAL da visita. Domínio do CHECK da `visitas_campo`.
 *  ⚠️ OPCIONAL desde 2026-08-26 — ver `buildVisitaInput`. */
const VALID_RESULTADO = new Set([
  "positivou",
  "nao_positivou",
  "reagendou",
  "ausente",
  "fechado",
]);

/**
 * AÇÃO da visita — o que o REP/promotor FEZ no ponto de venda.
 *
 * 🔑 É o campo que o REP realmente preenche. Medido no `softhamdev`
 * (2026-08-26): `marketing_acao` **90 de 159 (57%)** contra `resultado`
 * 45 de 159 (28%) e `notas` **0 de 159**. Mesma tela, mesmas pessoas, mesmo
 * momento — o que muda é a pergunta corresponder ao trabalho.
 *
 * Os valores saem do dado REAL, não de invenção: `relacionamento` (80),
 * `dia_foco` (7), `sellout_cliente` (3). Fechar o domínio é o ponto — opção
 * fechada vira estatística, texto livre não vira nada (a prova é o `notas`).
 */
const VALID_MARKETING_ACAO = new Set([
  "relacionamento",
  "dia_foco",
  "sellout_cliente",
  "treinamento",
  "reposicao",
  "cobranca",
]);

interface FollowupInput {
  data_prevista: string;
  titulo?: string;
}

interface VisitaInput {
  client_uuid: string;
  cli_codigo: number;
  ven_codigo: number;
  itinerario_id: number | null;
  origem: string;
  /** Resultado COMERCIAL. `null` = não informado — e isso é legítimo:
   *  visita de merchandising não tem "positivou". Ver `buildVisitaInput`. */
  resultado: string | null;
  motivo_nao_positivo: string | null;
  checkin_at: Date | null; // null = "não informado": insert assume now(), update preserva o existente
  checkin_lat: number | null;
  checkin_lng: number | null;
  checkout_at: Date | null;
  checkout_lat: number | null;
  checkout_lng: number | null;
  duracao_minutos: number | null;
  marketing_acao: string | null;
  notas: string | null;
  created_by: string;
  followup: FollowupInput | null;
}

function parseNum(v: unknown): number | null {
  if (v === undefined || v === null || v === "") return null;
  const n = Number(v);
  return Number.isNaN(n) ? null : n;
}

function parseDateTime(v: unknown): Date | null {
  if (v === undefined || v === null || v === "") return null;
  const d = new Date(v as string);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** Erro de FK (23503) ou CHECK (23514) do Postgres — vira 400 claro, não 500 genérico. */
function isConstraintViolation(e: any): boolean {
  return e?.code === "23503" || e?.code === "23514";
}

/**
 * Resolve ven_codigo pra ESCRITA (espelha resolveVendedorScope, mudança #2 do Radar,
 * mas pro lado de gravação). REP comum é sempre o dono (userId -> vendedores.ven_codusu);
 * master/gerencia/admin/superadmin PODE informar ven_codigo no body (lança em nome de
 * outro vendedor — ex.: reconciliação/backoffice). Sem vínculo e sem ser gestor -> erro
 * claro (nunca grava visita "órfã" de vendedor).
 */
async function resolveVenCodigoWrite(
  userId: number | undefined,
  role: string | undefined,
  bodyVenCodigo: unknown,
): Promise<{ venCodigo: number | null; error?: string }> {
  const overriden = parseNum(bodyVenCodigo);

  if (userId) {
    const r = await query<{ ven_codigo: number }>(
      "SELECT ven_codigo FROM vendedores WHERE ven_codusu = $1",
      [userId],
    );
    if (r.rows[0]?.ven_codigo) return { venCodigo: r.rows[0].ven_codigo };
  }

  /* SÓ ADMIN_ROLES informa o vendedor (war game níveis-de-usuário F1-3): a linha que aceitava o `ven_codigo` do body de
     qualquer um sem vínculo deixava gravar visita em nome de outro vendedor. */
  if (role && ADMIN_ROLES.has(role) && overriden !== null)
    return { venCodigo: overriden };

  return {
    venCodigo: null,
    error:
      role && ADMIN_ROLES.has(role)
        ? "Usuário sem vendedor vinculado (vendedores.ven_codusu) — informe ven_codigo explicitamente no body."
        : "Usuário sem vendedor vinculado: vincule o login a um vendedor no cadastro de Vendedores (campo «Código do usuário») para registrar visitas.",
  };
}

/**
 * UPSERT da visita no PAR (`visitas_campo` + `registro_visitas`), na MESMA
 * TRANSAÇÃO, mais o laço visita→followup.
 *
 * ── POR QUE O PAR, E NÃO A `crm_visita` (Hamilton, 2026-08-26) ──────────────
 * O V2 gravava em `crm_visita`, tabela criada pelo MVP para achatar as duas
 * camadas numa só. Ela **morreu em 06/07 com 37 linhas**, enquanto o par
 * legado seguia vivo (313 eventos + 159 consolidados, cobertura 159/159).
 * Medido em `crm-06-levantamento`: não são duplicatas, são CAMADAS —
 * `registro_visitas` é o log de eventos GPS, `visitas_campo` é a visita
 * consolidada. Modelagem correta, 3 meses de produção a favor.
 * Hamilton: *"assim ficamos livres e nao deixamos rabo pra tras"*.
 *
 * ── A CORREÇÃO QUE JUSTIFICA A MUDANÇA ─────────────────────────────────────
 * O V1 dá `COMMIT` no evento e SÓ DEPOIS tenta o consolidado, fora da
 * transação e dentro de `try/catch` com `console.warn`
 * (`RepOne/backend/.../crm.controller.ts:1268-1290`). Como `resultado` mora no
 * consolidado, **falha ali = resultado comercial perdido em silêncio** — e é
 * provavelmente parte da causa dos 78 check-outs sem resultado que medimos.
 * Aqui as duas escritas vivem na MESMA transação: ou as duas entram, ou
 * nenhuma entra.
 *
 * ── IDEMPOTÊNCIA ───────────────────────────────────────────────────────────
 * `client_uuid` (coluna adicionada em 2026-08-26 com índice único PARCIAL) é a
 * chave do reenvio da fila offline. O evento em `registro_visitas` só é
 * inserido quando o consolidado é NOVO ou quando o campo correspondente ainda
 * estava vazio — senão o reenvio duplicaria eventos GPS.
 *
 * "Em branco preserva" (Lei, CLAUDE.md): no reenvio, campo não informado
 * (null) NÃO sobrescreve o valor já gravado — `COALESCE($param, coluna)`.
 * `cli_codigo`/`ven_codigo` são identidade resolvida a cada chamada, não
 * "editáveis em branco".
 */
async function upsertVisita(
  input: VisitaInput,
): Promise<{ visita: any; followup: any | null }> {
  return withTransaction(async (client) => {
    const params = [
      input.client_uuid, // $1
      input.cli_codigo, // $2
      input.ven_codigo, // $3
      input.checkin_at, // $4
      input.checkin_lat, // $5
      input.checkin_lng, // $6
      input.checkout_at, // $7
      input.checkout_lat, // $8
      input.checkout_lng, // $9
      input.resultado, // $10
      input.motivo_nao_positivo, // $11
      input.duracao_minutos, // $12
      input.marketing_acao, // $13
      input.notas, // $14
    ];

    /* Estado ANTES do upsert, na mesma transação: precisamos saber se o
       consolidado já tinha checkout para decidir se emitimos o evento GPS.
       Ler DEPOIS não serve — o upsert já teria preenchido o campo. */
    const antes = await client.query(
      `SELECT checkout_at FROM visitas_campo WHERE client_uuid = $1::uuid`,
      [input.client_uuid],
    );
    const jaTinhaCheckout = antes.rows[0]?.checkout_at != null;

    /* `xmax = 0` distingue INSERT de UPDATE no mesmo RETURNING — é o truque
       padrão do Postgres para saber se o ON CONFLICT disparou. Precisamos
       disso para decidir se o evento GPS entra (ver abaixo). */
    const visitaResult = await client.query(
      `
      INSERT INTO visitas_campo (
        client_uuid, cli_codigo, ven_codigo, data,
        checkin_at, checkin_lat, checkin_lng,
        checkout_at, checkout_lat, checkout_lng,
        resultado, motivo_nao_positivo, duracao_minutos, marketing_acao, notas
      ) VALUES (
        $1::uuid, $2, $3,
        (COALESCE($4::timestamptz, now()) AT TIME ZONE 'America/Sao_Paulo')::date,
        COALESCE($4::timestamptz, now()), $5, $6,
        $7::timestamptz, $8, $9,
        $10, $11, $12, $13, $14
      )
      ON CONFLICT (client_uuid) WHERE client_uuid IS NOT NULL DO UPDATE SET
        cli_codigo          = EXCLUDED.cli_codigo,
        ven_codigo          = EXCLUDED.ven_codigo,
        data                = (COALESCE($4::timestamptz, visitas_campo.checkin_at) AT TIME ZONE 'America/Sao_Paulo')::date,
        checkin_at          = COALESCE($4::timestamptz, visitas_campo.checkin_at),
        checkin_lat         = COALESCE($5::numeric, visitas_campo.checkin_lat),
        checkin_lng         = COALESCE($6::numeric, visitas_campo.checkin_lng),
        checkout_at         = COALESCE($7::timestamptz, visitas_campo.checkout_at),
        checkout_lat        = COALESCE($8::numeric, visitas_campo.checkout_lat),
        checkout_lng        = COALESCE($9::numeric, visitas_campo.checkout_lng),
        resultado           = COALESCE($10, visitas_campo.resultado),
        motivo_nao_positivo = COALESCE($11, visitas_campo.motivo_nao_positivo),
        duracao_minutos     = COALESCE($12::int, visitas_campo.duracao_minutos),
        marketing_acao      = COALESCE($13, visitas_campo.marketing_acao),
        notas               = COALESCE($14, visitas_campo.notas)
      RETURNING *, (xmax = 0) AS inseriu
    `,
      params,
    );

    const consolidado = visitaResult.rows[0];
    const nasceuAgora: boolean = consolidado.inseriu === true;

    /* ── O LOG DE EVENTOS, na MESMA transação ───────────────────────────────
       `registro_visitas` é append-only e NÃO tem `client_uuid` (de propósito:
       é log, não entidade). A idempotência vem do consolidado: só emitimos o
       evento quando ele é novidade de verdade.
         · CHECKIN  — só quando o consolidado NASCEU agora;
         · CHECKOUT — só na transição "não tinha checkout → passou a ter".
       Sem essa guarda, cada reenvio da fila offline empilharia eventos GPS
       falsos e o log deixaria de descrever a realidade.

       ⚠️ `vis_valido` NÃO é preenchido aqui, e isso é deliberado: a coluna tem
       `DEFAULT false` e ninguém no V1 jamais a escreveu (medido: 313 de 313
       `false`, 274 sem distância). Escrever nela agora daria vida a um campo
       que não valida nada. Ela morre com a migração. */
    /* CHECKOUT entra só na TRANSIÇÃO "não tinha → passou a ter". Reenvio da
       fila offline com o mesmo checkout não emite evento de novo. */
    const houveCheckoutAgora = input.checkout_at !== null && !jaTinhaCheckout;

    if (nasceuAgora) {
      await client.query(
        `INSERT INTO registro_visitas
           (vis_promotor_id, vis_cliente_id, vis_datahora,
            vis_latitude_checkin, vis_longitude_checkin, vis_tipo)
         VALUES ($1, $2, COALESCE($3::timestamptz, now()), COALESCE($4::numeric, 0), COALESCE($5::numeric, 0), 'CHECKIN')`,
        [
          input.ven_codigo,
          input.cli_codigo,
          input.checkin_at,
          input.checkin_lat,
          input.checkin_lng,
        ],
      );
    }

    if (houveCheckoutAgora) {
      await client.query(
        `INSERT INTO registro_visitas
           (vis_promotor_id, vis_cliente_id, vis_datahora,
            vis_latitude_checkin, vis_longitude_checkin, vis_tipo)
         VALUES ($1, $2, COALESCE($3::timestamptz, now()), COALESCE($4::numeric, 0), COALESCE($5::numeric, 0), 'CHECKOUT')`,
        [
          input.ven_codigo,
          input.cli_codigo,
          input.checkout_at,
          input.checkout_lat,
          input.checkout_lng,
        ],
      );
    }

    /* O resto do módulo (radar, ficha, listagem) fala em `crm_visita_id`. O
       consolidado usa `id` — expomos os dois para não quebrar o contrato da
       API. A `crm_visita` foi DROPADA em 2026-08-26 (as 26 linhas que só
       existiam nela foram migradas antes); o alias fica porque o contrato
       público não muda junto com a tabela. */
    const visita = { ...consolidado, crm_visita_id: consolidado.id };

    let followup: any = null;

    if (input.followup?.data_prevista) {
      // Idempotência do laço: reenvio da MESMA visita com followup não cria um 2º
      // follow-up — atualiza o que já nasceu dela (visita_id é o vínculo do laço).
      const existing = await client.query(
        "SELECT crm_followup_id FROM crm_followup WHERE visita_id = $1 ORDER BY crm_followup_id LIMIT 1",
        [visita.crm_visita_id],
      );
      if (existing.rows[0]) {
        const upd = await client.query(
          `
          UPDATE crm_followup SET
            titulo        = COALESCE($2, titulo),
            data_prevista = COALESCE($3::date, data_prevista),
            updated_at    = now()
          WHERE crm_followup_id = $1
          RETURNING *
        `,
          [
            existing.rows[0].crm_followup_id,
            input.followup.titulo || null,
            input.followup.data_prevista,
          ],
        );
        followup = upd.rows[0];
      } else {
        const ins = await client.query(
          `
          INSERT INTO crm_followup (cli_codigo, ven_codigo, visita_id, titulo, data_prevista, created_by)
          VALUES ($1, $2, $3, $4, $5, $6)
          RETURNING *
        `,
          [
            input.cli_codigo,
            input.ven_codigo,
            visita.crm_visita_id,
            input.followup.titulo || "Retornar",
            input.followup.data_prevista,
            input.created_by,
          ],
        );
        followup = ins.rows[0];
      }
    }

    return { visita, followup };
  });
}

/** Monta o VisitaInput a partir de um body cru (POST /visitas e cada item do /sync). Lança em campo obrigatório ausente. */
async function buildVisitaInput(
  raw: Record<string, any>,
  user: { userId?: number; role?: string; username?: string; name?: string },
): Promise<VisitaInput> {
  const clientUuid =
    typeof raw?.client_uuid === "string" ? raw.client_uuid.trim() : "";
  if (!clientUuid)
    throw new Error(
      "client_uuid é obrigatório (idempotência do sync offline).",
    );

  const cliCodigo = parseNum(raw?.cli_codigo);
  if (cliCodigo === null) throw new Error("cli_codigo é obrigatório.");

  /* ── `resultado` é OPCIONAL desde 2026-08-26 ──────────────────────────────
     Explicação de Hamilton que mudou a regra: *"Promotores não efetuam vendas,
     o escritório decide pra quem direcionar. Mesmo que quem esteja visitando
     seja o próprio representante, ao digitar o pedido ele informa ele mesmo
     como vendedor."*

     Ou seja: perguntar "positivou?" a uma visita de MERCHANDISING é pergunta
     sem sentido — ela nunca teve intenção de gerar pedido. Exigir a resposta
     obrigava o REP a escolher uma opção falsa para conseguir salvar.

     Isso reinterpreta o dado: os 28% de preenchimento NÃO eram desleixo do
     REP; era a tela cobrando o que não se aplicava ao trabalho dele.

     Continua VALIDADO quando vem — informar lixo segue sendo erro. O que caiu
     foi a obrigatoriedade, não o domínio. */
  const resultado =
    typeof raw?.resultado === "string" && raw.resultado ? raw.resultado : null;
  if (resultado !== null && !VALID_RESULTADO.has(resultado)) {
    throw new Error(
      `resultado inválido — use um de: ${[...VALID_RESULTADO].join(", ")}.`,
    );
  }

  const { venCodigo, error: venError } = await resolveVenCodigoWrite(
    user.userId,
    user.role,
    raw?.ven_codigo,
  );
  if (venCodigo === null) throw new Error(venError);

  /* AÇÃO da visita — domínio FECHADO. Antes entrava texto livre sem
     validação, o que deixaria a estatística nascer suja: "relacionamento",
     "Relacionamento" e "relacionamneto" virariam três categorias. Opção
     fechada só vale se for fechada de verdade. */
  const marketingAcao =
    typeof raw?.marketing_acao === "string" && raw.marketing_acao
      ? raw.marketing_acao.trim().toLowerCase()
      : null;
  if (marketingAcao !== null && !VALID_MARKETING_ACAO.has(marketingAcao)) {
    throw new Error(
      `marketing_acao inválida — use uma de: ${[...VALID_MARKETING_ACAO].join(", ")}.`,
    );
  }

  const checkinLat = parseNum(raw?.checkin_lat);
  const checkinLng = parseNum(raw?.checkin_lng);

  let origem =
    typeof raw?.origem === "string" && raw.origem ? raw.origem : null;
  if (!origem)
    origem =
      checkinLat !== null && checkinLng !== null ? "mobile_gps" : "ficha";
  if (!VALID_ORIGEM.has(origem))
    throw new Error(
      `origem inválida — use um de: ${[...VALID_ORIGEM].join(", ")}.`,
    );

  return {
    client_uuid: clientUuid,
    cli_codigo: cliCodigo,
    ven_codigo: venCodigo,
    itinerario_id: parseNum(raw?.itinerario_id),
    origem,
    resultado,
    motivo_nao_positivo: raw?.motivo_nao_positivo || null,
    checkin_at: parseDateTime(raw?.checkin_at),
    checkin_lat: checkinLat,
    checkin_lng: checkinLng,
    checkout_at: parseDateTime(raw?.checkout_at),
    checkout_lat: parseNum(raw?.checkout_lat),
    checkout_lng: parseNum(raw?.checkout_lng),
    duracao_minutos: parseNum(raw?.duracao_minutos),
    marketing_acao: marketingAcao,
    notas: raw?.notas || null,
    created_by: user.username ?? user.name ?? "api",
    followup: raw?.followup?.data_prevista
      ? {
          data_prevista: raw.followup.data_prevista,
          titulo: raw.followup.titulo,
        }
      : null,
  };
}

// ════════════════════════════════════════════════════════════════════
// POST /crm/visitas — upsert por client_uuid (cria/atualiza 1 visita)
// ════════════════════════════════════════════════════════════════════
/* Visitas e follow-ups fora do escopo de carteira por decisão do Hamilton (03/11/2026): promotores visitam
   clientes de outras carteiras; evolução = roteiro atribuído. */
export async function criarVisitaHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const input = await buildVisitaInput(req.body ?? {}, {
      userId: req.user?.userId,
      role: req.user?.role,
      username: req.user?.username,
      name: req.user?.name,
    });
    const { visita, followup } = await upsertVisita(input);
    res.json({ success: true, data: { visita, followup } });
  } catch (e: any) {
    if (isConstraintViolation(e)) {
      res
        .status(400)
        .json({ code: "CONSTRAINT_VIOLATION", message: e.detail || e.message });
      return;
    }
    if (e instanceof Error && !(e as any).code) {
      // Erro sem `.code` de driver = validação de buildVisitaInput/resolveVenCodigoWrite
      // (plain Error) — 400, não 500.
      res.status(400).json({ code: "BAD_REQUEST", message: e.message });
      return;
    }
    err(res, e, "criar visita");
  }
}

// ════════════════════════════════════════════════════════════════════
// POST /crm/visitas/sync — lote offline (mesmo upsert, idempotente por item)
// ════════════════════════════════════════════════════════════════════
export async function syncVisitasHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const visitasBody = Array.isArray(req.body?.visitas)
      ? req.body.visitas
      : [];
    const confirmados: string[] = [];
    const erros: { client_uuid: string; message: string }[] = [];
    const user = {
      userId: req.user?.userId,
      role: req.user?.role,
      username: req.user?.username,
      name: req.user?.name,
    };

    for (const raw of visitasBody) {
      const uuidForLog =
        typeof raw?.client_uuid === "string" ? raw.client_uuid : "(sem uuid)";
      try {
        const input = await buildVisitaInput(raw, user);
        await upsertVisita(input);
        confirmados.push(input.client_uuid);
      } catch (e: any) {
        erros.push({
          client_uuid: uuidForLog,
          message: e?.detail || e?.message || "erro desconhecido",
        });
      }
    }

    res.json({ success: true, confirmados, erros });
  } catch (e) {
    err(res, e, "sync visitas");
  }
}

// ════════════════════════════════════════════════════════════════════
// GET /crm/visitas?cli_codigo=&limit= — histórico (escopo por vendedor)
// ════════════════════════════════════════════════════════════════════
export async function listarVisitasHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const { cli_codigo, limit } = req.query as Record<string, string>;
    const { venId, isMaster } = await resolveVendedorScope(
      req.user?.userId,
      req.user?.role,
    );

    if (!isMaster && venId === null) {
      res.json({ success: true, data: [] });
      return;
    }

    const lim = Math.min(Math.max(parseInt(limit) || 50, 1), 500);
    const params: any[] = [];
    let where = "1=1";
    if (cli_codigo && !isNaN(parseInt(cli_codigo))) {
      params.push(inteiroPositivo(cli_codigo, "cli_codigo"));
      where += ` AND cli_codigo = $${params.length}`;
    }
    if (!isMaster) {
      params.push(venId);
      where += ` AND ven_codigo = $${params.length}`;
    }
    params.push(lim);

    /* `id AS crm_visita_id` preserva o contrato da API: o frontend e a fila
       offline já falam essa chave. A tabela mudou; o contrato não. */
    const result = await query(
      `
      SELECT id AS crm_visita_id, id, client_uuid, cli_codigo, ven_codigo, data,
             checkin_at, checkin_lat, checkin_lng, checkout_at, checkout_lat, checkout_lng,
             resultado, motivo_nao_positivo, duracao_minutos, marketing_acao, notas,
             criado_em AS created_at
      FROM visitas_campo
      WHERE ${where}
      ORDER BY data DESC, checkin_at DESC
      LIMIT $${params.length}
    `,
      params,
    );

    res.json({ success: true, data: result.rows });
  } catch (e) {
    err(res, e, "listar visitas");
  }
}

// ════════════════════════════════════════════════════════════════════
// DELETE /crm/visitas/:crm_visita_id — remove (escopo por vendedor; master remove qualquer)
// ════════════════════════════════════════════════════════════════════
export async function excluirVisitaHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const id = parseInt(req.params.crm_visita_id);
    if (Number.isNaN(id)) {
      res
        .status(400)
        .json({ code: "BAD_REQUEST", message: "crm_visita_id inválido." });
      return;
    }

    const { venId, isMaster } = await resolveVendedorScope(
      req.user?.userId,
      req.user?.role,
    );
    if (!isMaster && venId === null) {
      res
        .status(404)
        .json({ success: false, message: "Visita não encontrada." });
      return;
    }

    const deletedId = await withTransaction(async (client) => {
      const scopeParams: any[] = [id];
      /* PK do consolidado é `id` (era `crm_visita_id`). O PARÂMETRO da rota
         mantém o nome antigo de propósito — é contrato público de API. */
      let scopeWhere = "id = $1";
      if (!isMaster) {
        scopeParams.push(venId);
        scopeWhere += " AND ven_codigo = $2";
      }

      const found = await client.query(
        `SELECT id FROM visitas_campo WHERE ${scopeWhere}`,
        scopeParams,
      );
      if (!found.rows[0]) return null;

      // O follow-up nasceu DESSA visita (o laço visita->followup) — some junto quando a
      // visita é explicitamente excluída (senão a FK RESTRICT de crm_followup.visita_id
      // bloquearia o DELETE). Não mexe em follow-ups de outras origens do mesmo cliente.
      await client.query("DELETE FROM crm_followup WHERE visita_id = $1", [id]);
      await client.query("DELETE FROM visitas_campo WHERE id = $1", [id]);
      return id;
    });

    if (deletedId === null) {
      res.status(404).json({
        success: false,
        message: "Visita não encontrada (ou fora do seu escopo).",
      });
      return;
    }
    res.json({ success: true, data: { crm_visita_id: deletedId } });
  } catch (e: any) {
    if (isConstraintViolation(e)) {
      res.status(400).json({
        code: "CONSTRAINT_VIOLATION",
        message: "Visita possui vínculo que impede exclusão.",
      });
      return;
    }
    err(res, e, "excluir visita");
  }
}

// ════════════════════════════════════════════════════════════════════
// Follow-ups — Fase 5b (gestão, ESCRITA sobre crm_followup, tabela da Fase 0/
// populada pelo laço visita→followup da Fase 4a). Fecha o loop "concluir → cria
// o próximo": ao concluir um follow-up, o REP já deixa o próximo agendado.
// ════════════════════════════════════════════════════════════════════

const VALID_FUP_STATUS = new Set(["pendente", "concluido", "cancelado"]);
const VALID_FUP_TIPO = new Set([
  "visita",
  "ligacao",
  "whatsapp",
  "email",
  "tarefa",
]);
const VALID_FUP_PRIORIDADE = new Set(["baixa", "media", "alta"]);

/** Formato de data (YYYY-MM-DD) — mesma disciplina de validação simples do resto do módulo. */
function isValidDateStr(v: unknown): v is string {
  return (
    typeof v === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(v) &&
    !Number.isNaN(new Date(v).getTime())
  );
}

// ════════════════════════════════════════════════════════════════════
// GET /crm/followups?status=&cli_codigo= — lista escopada (default status=pendente)
// ════════════════════════════════════════════════════════════════════
export async function listarFollowupsHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const { status, cli_codigo } = req.query as Record<string, string>;
    const { venId, isMaster } = await resolveVendedorScope(
      req.user?.userId,
      req.user?.role,
    );

    if (!isMaster && venId === null) {
      res.json({ success: true, data: [], total: 0 });
      return;
    }

    const params: any[] = [];
    // cliente precisa estar ATIVO — promessa (follow-up) pra cliente que o REP
    // desativou virou stale, mesma regra do resto do balde vermelho (Hamilton, 2026-07-07).
    let where = `1=1 AND ${clienteAtivoSQL("c")}`;

    if (status && status !== "todos") {
      if (!VALID_FUP_STATUS.has(status)) {
        res.status(400).json({
          code: "BAD_REQUEST",
          message: `status inválido — use um de: ${[...VALID_FUP_STATUS].join(", ")}, ou 'todos'.`,
        });
        return;
      }
      params.push(status);
      where += ` AND f.status = $${params.length}`;
    } else if (!status) {
      // Default: só o que ainda precisa de ação (mission: "Filtro default status='pendente'").
      params.push("pendente");
      where += ` AND f.status = $${params.length}`;
    }

    if (cli_codigo) {
      const cli = Number.isNaN(parseInt(cli_codigo))
        ? NaN
        : inteiroPositivo(cli_codigo, "cli_codigo");
      if (Number.isNaN(cli)) {
        res
          .status(400)
          .json({ code: "BAD_REQUEST", message: "cli_codigo inválido." });
        return;
      }
      params.push(cli);
      where += ` AND f.cli_codigo = $${params.length}`;
    }

    if (!isMaster) {
      params.push(venId);
      where += ` AND f.ven_codigo = $${params.length}`;
    }

    const result = await query(
      `
      SELECT
        -- interacao_id e oportunidade_id SAIRAM em 2026-08-26 junto com as
        -- tabelas crm_interacao/crm_oportunidade (dropadas: 0 linhas cada,
        -- DDL sem uso). Eram colunas que so existiam para as FKs delas.
        f.crm_followup_id, f.cli_codigo, f.ven_codigo, f.visita_id,
        f.tipo, f.status, f.prioridade, f.titulo, f.descricao,
        f.data_prevista, f.data_conclusao, f.created_at, f.updated_at, f.created_by,
        (CURRENT_DATE - f.data_prevista)::int AS atraso_dias,
        c.cli_nome, c.cli_nomred, c.cli_cidade, c.cli_uf, c.cli_fone1
      FROM crm_followup f
      JOIN clientes c ON c.cli_codigo = f.cli_codigo
      WHERE ${where}
      ORDER BY f.data_prevista ASC
    `,
      params,
    );

    res.json({ success: true, data: result.rows, total: result.rows.length });
  } catch (e) {
    err(res, e, "listar followups");
  }
}

/** Valida o body `proximo` do loop concluir→criar contra os CHECKs da tabela. */
function validarProximo(proximo: any):
  | {
      titulo: string | null;
      tipo: string | null;
      prioridade: string | null;
      data_prevista: string;
    }
  | { error: string } {
  if (!isValidDateStr(proximo?.data_prevista)) {
    return {
      error:
        "proximo.data_prevista é obrigatório e deve ser uma data válida (YYYY-MM-DD).",
    };
  }
  if (proximo.tipo !== undefined && !VALID_FUP_TIPO.has(proximo.tipo)) {
    return {
      error: `proximo.tipo inválido — use um de: ${[...VALID_FUP_TIPO].join(", ")}.`,
    };
  }
  if (
    proximo.prioridade !== undefined &&
    !VALID_FUP_PRIORIDADE.has(proximo.prioridade)
  ) {
    return {
      error: `proximo.prioridade inválido — use um de: ${[...VALID_FUP_PRIORIDADE].join(", ")}.`,
    };
  }
  return {
    titulo: proximo.titulo || null,
    tipo: proximo.tipo || null,
    prioridade: proximo.prioridade || null,
    data_prevista: proximo.data_prevista,
  };
}

// ════════════════════════════════════════════════════════════════════
// PATCH /crm/followups/:id/concluir — body opcional { proximo: {...} }
// ════════════════════════════════════════════════════════════════════
export async function concluirFollowupHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const id = parseInt(req.params.id);
    if (Number.isNaN(id)) {
      res.status(400).json({ code: "BAD_REQUEST", message: "id inválido." });
      return;
    }

    const { venId, isMaster } = await resolveVendedorScope(
      req.user?.userId,
      req.user?.role,
    );
    if (!isMaster && venId === null) {
      res
        .status(404)
        .json({ success: false, message: "Follow-up não encontrado." });
      return;
    }

    let proximoValidado: {
      titulo: string | null;
      tipo: string | null;
      prioridade: string | null;
      data_prevista: string;
    } | null = null;
    if (req.body?.proximo) {
      const v = validarProximo(req.body.proximo);
      if ("error" in v) {
        res.status(400).json({ code: "BAD_REQUEST", message: v.error });
        return;
      }
      proximoValidado = v;
    }

    const createdBy = req.user?.username ?? req.user?.name ?? "api";

    const outcome = await withTransaction(async (client) => {
      const scopeParams: any[] = [id];
      let scopeWhere = "crm_followup_id = $1";
      if (!isMaster) {
        scopeParams.push(venId);
        scopeWhere += " AND ven_codigo = $2";
      }

      const found = await client.query(
        `SELECT * FROM crm_followup WHERE ${scopeWhere}`,
        scopeParams,
      );
      if (!found.rows[0]) return { code: "NOT_FOUND" as const };
      if (found.rows[0].status === "concluido")
        return { code: "ALREADY_DONE" as const };

      const upd = await client.query(
        `
        UPDATE crm_followup SET status = 'concluido', data_conclusao = now()
        WHERE crm_followup_id = $1
        RETURNING *
      `,
        [id],
      );
      const concluido = upd.rows[0];

      let proximo: any = null;
      if (proximoValidado) {
        // Coluna só entra no INSERT quando informada — ausente = usa o DEFAULT da
        // tabela de verdade (não duplica o valor default aqui em JS).
        const cols = [
          "cli_codigo",
          "ven_codigo",
          "titulo",
          "data_prevista",
          "created_by",
        ];
        const vals: any[] = [
          concluido.cli_codigo,
          concluido.ven_codigo,
          proximoValidado.titulo,
          proximoValidado.data_prevista,
          createdBy,
        ];
        if (proximoValidado.tipo) {
          cols.push("tipo");
          vals.push(proximoValidado.tipo);
        }
        if (proximoValidado.prioridade) {
          cols.push("prioridade");
          vals.push(proximoValidado.prioridade);
        }

        const placeholders = vals.map((_, i) => `$${i + 1}`).join(", ");
        const ins = await client.query(
          `
          INSERT INTO crm_followup (${cols.join(", ")})
          VALUES (${placeholders})
          RETURNING *
        `,
          vals,
        );
        proximo = ins.rows[0];
      }

      return { code: "OK" as const, concluido, proximo };
    });

    if (outcome.code === "NOT_FOUND") {
      res
        .status(404)
        .json({ success: false, message: "Follow-up não encontrado." });
      return;
    }
    if (outcome.code === "ALREADY_DONE") {
      res
        .status(409)
        .json({ success: false, message: "Follow-up já concluído." });
      return;
    }

    res.json({
      success: true,
      data: { concluido: outcome.concluido, proximo: outcome.proximo },
    });
  } catch (e: any) {
    if (isConstraintViolation(e)) {
      res
        .status(400)
        .json({ code: "CONSTRAINT_VIOLATION", message: e.detail || e.message });
      return;
    }
    err(res, e, "concluir followup");
  }
}

// ════════════════════════════════════════════════════════════════════
// PATCH /crm/followups/:id/cancelar — soft (preserva histórico, não é DELETE)
// ════════════════════════════════════════════════════════════════════
export async function cancelarFollowupHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const id = parseInt(req.params.id);
    if (Number.isNaN(id)) {
      res.status(400).json({ code: "BAD_REQUEST", message: "id inválido." });
      return;
    }

    const { venId, isMaster } = await resolveVendedorScope(
      req.user?.userId,
      req.user?.role,
    );
    if (!isMaster && venId === null) {
      res
        .status(404)
        .json({ success: false, message: "Follow-up não encontrado." });
      return;
    }

    const scopeParams: any[] = [id];
    let scopeWhere = "crm_followup_id = $1";
    if (!isMaster) {
      scopeParams.push(venId);
      scopeWhere += " AND ven_codigo = $2";
    }

    const found = await query(
      `SELECT status FROM crm_followup WHERE ${scopeWhere}`,
      scopeParams,
    );
    if (!found.rows[0]) {
      res
        .status(404)
        .json({ success: false, message: "Follow-up não encontrado." });
      return;
    }
    if (found.rows[0].status !== "pendente") {
      res.status(409).json({
        success: false,
        message: `Follow-up já está '${found.rows[0].status}' — não é possível cancelar.`,
      });
      return;
    }

    const upd = await query(
      "UPDATE crm_followup SET status = 'cancelado' WHERE crm_followup_id = $1 RETURNING *",
      [id],
    );
    res.json({ success: true, data: upd.rows[0] });
  } catch (e) {
    err(res, e, "cancelar followup");
  }
}

/* ============================================================================
   Exposição para teste — `test/crm-visita-par.test.ts`.

   `upsertVisita` é o ponto ÚNICO de escrita de visita (POST /visitas e cada
   item do /sync passam por aqui), então é ele que precisa de rede. Exportar um
   alias explícito é mais honesto que afrouxar a visibilidade da função de
   produção ou testar por dentro do handler HTTP: o nome diz para que serve.
   ============================================================================ */
export const upsertVisitaParaTeste = upsertVisita;

/** Validação de entrada da visita — exposta para `test/crm-visita-acao.test.ts`,
 *  que guarda as regras de campo (resultado opcional, ação de domínio fechado). */
export const buildVisitaInputParaTeste = buildVisitaInput;

/** Resolução do vendedor da escrita — exposta para o teste de que só gestor lança em nome de outro. */
export const resolveVenCodigoWriteParaTeste = resolveVenCodigoWrite;

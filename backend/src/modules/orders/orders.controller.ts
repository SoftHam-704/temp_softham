import { pedidoTemItensSQL } from "../../shared/pedidoComItens";
import { Request, Response } from "express";
import { db } from "../../shared/db";
import { buildIndustryScope } from "../../shared/orderScope";
import {
  dataOpcional,
  inteiroEntre,
  inteiroPositivo,
  responderErroDeEntrada,
} from "../../shared/entrada";
import { pedidoAutoriaClause } from "../../shared/carteira";
import {
  FiltroInvalido,
  centavosEmDecimal,
  faturamentoDaLista,
  ordemDaLista,
  ordemUsaFaturamento,
  orderByDaLista,
  PENDENTES_SEM_TABELA,
  querPendentes,
  situacaoDoFiltro,
  textoParado,
} from "./pedido.lista";
import { brlTexto } from "./pedido.regras";

/**
 * `orders` — Fase 2 (missão "HOME VIVA"), SÓ os 3 endpoints que o home
 * (`frontend/src/components/mdi/bi/homeDiaShared.tsx`) consome: listagem
 * (pedidos do portal do lojista, situação 'J'), contagem rápida e
 * estatísticas (cotações abertas, faturamento de hoje). O módulo Pedidos
 * completo (CRUD, consolidação, IA…) é frente futura (roteiro §"Pedidos —
 * por último", CLAUDE.md).
 *
 * 🔴 RITO — `ped_situacao`: o V1 excluía com `<> 'E'`, mas **`X` TAMBÉM é EXCLUÍDO**
 * (mapa completo em `RepOne/src/modules/pedidos/pages/PedidosPage.tsx:190-206`:
 * P=PEDIDO · C=COTACAO · A/CC=COT.CONFIRMADA · **F=FATURADO** · Q=FILA ·
 * G=GARANTIA · **B=BONIFICAÇÃO** · D=BONIF.PENDENTE · N=NOTIFICAÇÃO ·
 * **E e X=EXCLUÍDO** · J=WHATSAPP). Com `<> 'E'` os pedidos `X` vazavam pra
 * listagem (5 no tenant do lab). Corrigido pra `NOT IN ('E','X')`.
 * ⚠️ Lição adotada (Curador, 2026-07-27): **allowlist, nunca "diferente de"** — o
 * domínio de situação é maior do que qualquer um lembra de cabeça.
 * RESOLVIDO em 2026-08-28: Hamilton, 2026-08-28: venda = `P` (pedido) ou `F` (faturado), SO. O `L` foi retirado das ~30 consultas onde estava como "sinonimo legado de F": medido no lab, tem ZERO linhas -- era hipotese de migracao nunca conferida contra o banco. Constante unica em `shared/situacaoPedido.ts`. Onde a regra e "comprou",
 * o predicado correto é `IN ('P','F')`, não só `('P','F')`. No tenant do lab
 * não há `L` (0 linhas), mas outros tenants podem ter — ver lacuna registrada.
 *
 * 🔴 RITO — os TRÊS handlers abaixo aplicam `buildIndustryScope`, mesmo os
 * dois que no V1 (`RepOne/backend/src/modules/orders/orders.controller.ts:703-755`
 * e :170-181) respondiam o TENANT INTEIRO pra qualquer REP (só a listagem
 * filtrava). Isso é vazamento corrigido na entrada — ver `shared/orderScope.ts`.
 * Pra master/gerência o escopo fica vazio → números idênticos ao V1.
 */

// ─── GET /orders ────────────────────────────────────────────────────────────
export async function listOrdersHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const {
      industria,
      cliente,
      ignorarIndustria,
      pesquisa,
      situacao,
      dataInicio,
      dataFim,
      limit,
      ordem,
      pendentes,
    } = req.query;

    /* R2 item 9: situação por ALLOWLIST (D/N/E entram; E = excluídos E+X), ordenação e «A faturar» no SERVIDOR
       (`pedido.lista.ts`). Entrada inválida = 400 antes de tocar o banco. */
    const filtroSituacao = situacaoDoFiltro(situacao);
    const ordemEscolhida = ordemDaLista(ordem);
    const soPendentes = querPendentes(pendentes);
    const precisaFat = soPendentes || ordemUsaFaturamento(ordemEscolhida);

    /* a tabela de notas pode não existir (2 dos 36 tenants do V1): sem ela o «A faturar» vira «só P» e as ordenações por
       saldo/parado são RECUSADAS (um saldo sem notas seria número inventado) */
    const cat = precisaFat
      ? ((
          await db(req).query(
            `SELECT to_regclass('fatura_ped') IS NOT NULL AS ok, to_regclass('pedido_saldo_encerrado') IS NOT NULL AS enc`,
          )
        ).rows[0] as { ok?: boolean; enc?: boolean } | undefined)
      : undefined;
    const temNotas = cat?.ok === true;
    /* raspa R3b: com a tabela do saldo encerrado, o encerrado sai do «A faturar» e tem saldo 0 */
    const temEncerrado = cat?.enc === true;
    if (ordemUsaFaturamento(ordemEscolhida) && !temNotas) {
      res.status(422).json({
        success: false,
        message:
          "Este ambiente não tem o registro de notas fiscais: não dá para ordenar por saldo a faturar nem por tempo parado.",
      });
      return;
    }
    const fat =
      precisaFat && temNotas ? faturamentoDaLista("p", { temEncerrado }) : null;

    const params: unknown[] = [];
    const { clause: escopo } = await buildIndustryScope(
      req,
      "p.ped_industria",
      params,
    );
    const autoria = await pedidoAutoriaClause(req, params, "p");

    let sql = `
      SELECT
        p.*,
        c.cli_nomred, c.cli_nome, c.cli_cnpj,
        f.for_nomered, f.for_email,
        v.ven_nome,
        -- 🔴 AND i.ite_industria = p.ped_industria e OBRIGATORIO: ite_pedido NAO e
        -- unico — o MESMO numero de pedido existe em industrias diferentes. Sem o
        -- filtro, a subquery soma itens de OUTRA industria e infla qtd/contagem.
        -- (Bug sistemico cacado no V1 em 3 passes: a649bab, e7f61ab e a851895 — o
        -- ultimo achou 21 juncoes em 8 arquivos; e 57632a8: "88 juncoes sem
        -- ite_industria, tmbrep inflado R$ 2,8 mi". Vale para as 5 formas de
        -- escrever o ON, inclusive esta — subquery correlacionada.)
        (SELECT COALESCE(SUM(i.ite_quant), 0) FROM itens_ped i
          WHERE i.ite_pedido = p.ped_pedido AND i.ite_industria = p.ped_industria) AS ped_total_quant,
        (SELECT COUNT(*) FROM itens_ped i
          WHERE i.ite_pedido = p.ped_pedido AND i.ite_industria = p.ped_industria) AS ped_total_items${fat?.select ?? ""}
      FROM pedidos p
      LEFT JOIN clientes c ON p.ped_cliente = c.cli_codigo
      LEFT JOIN fornecedores f ON p.ped_industria = f.for_codigo
      LEFT JOIN vendedores v ON p.ped_vendedor = v.ven_codigo
      ${fat?.join ?? ""}
      WHERE 1=1 AND ${filtroSituacao} ${escopo}${autoria}
    `;
    if (soPendentes) {
      sql += ` AND ${fat ? fat.pendentes : PENDENTES_SEM_TABELA("p", temEncerrado)}`;
    }

    let idx = params.length + 1;

    if (industria && industria !== "all" && ignorarIndustria !== "true") {
      sql += ` AND p.ped_industria = $${idx++}`;
      params.push(inteiroPositivo(industria, "industria"));
    }
    if (cliente) {
      sql += ` AND p.ped_cliente = $${idx++}`;
      params.push(inteiroPositivo(cliente, "cliente"));
    }
    if (pesquisa) {
      sql += ` AND (
        p.ped_pedido ILIKE $${idx}
        OR c.cli_nomred ILIKE $${idx}
        OR p.ped_cliind ILIKE $${idx}
        OR p.ped_oc ILIKE $${idx}
      )`;
      params.push(`%${pesquisa}%`);
      idx++;
    }
    const dIni = dataOpcional(dataInicio, "dataInicio");
    if (dIni) {
      sql += ` AND p.ped_data >= $${idx++}`;
      params.push(dIni);
    }
    const dFim = dataOpcional(dataFim, "dataFim");
    if (dFim) {
      sql += ` AND p.ped_data <= $${idx++}`;
      params.push(dFim);
    }

    /* ORDER BY antes do LIMIT: a ordem vale para o PERÍODO inteiro (o V1 ordenava só os 700 mais recentes, no navegador) */
    sql += ` ORDER BY ${orderByDaLista(ordemEscolhida, "p")} LIMIT $${idx}`;
    params.push(inteiroEntre(limit, "limit", 1, 2_147_483_647, 700));

    const result = await db(req).query(sql, params);
    /* saldo e «parado há N dias» saem como TEXTO pronto (a tela não calcula); só nas consultas que pediram o faturamento */
    const pedidos = fat
      ? result.rows.map((r: Record<string, unknown>) => {
          const { fat_saldo_cent, fat_dias_parado, ...resto } = r;
          const saldo = centavosEmDecimal(String(fat_saldo_cent ?? ""));
          const aberto = saldo !== null && saldo !== "0.00";
          return {
            ...resto,
            ped_saldo_aberto: aberto ? saldo : null,
            ped_saldo_txt: aberto && saldo ? brlTexto(saldo) : null,
            ped_parado_txt:
              aberto && typeof fat_dias_parado === "number"
                ? textoParado(fat_dias_parado)
                : null,
          };
        })
      : result.rows;
    res.json({
      success: true,
      pedidos,
      total: pedidos.length,
      ...(soPendentes && !fat
        ? {
            aviso:
              "Este ambiente não tem o registro de notas fiscais: «A faturar» mostra só os pedidos em aberto.",
          }
        : {}),
    });
  } catch (error: any) {
    if (error instanceof FiltroInvalido) {
      res.status(400).json({ success: false, message: error.message });
      return;
    }
    if (responderErroDeEntrada(res, error)) return;
    console.error("❌ [ORDERS] list:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

// ─── GET /orders/count-whatsapp ─────────────────────────────────────────────
export async function countWhatsappHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const params: unknown[] = [];
    const { clause: escopo } = await buildIndustryScope(
      req,
      "p.ped_industria",
      params,
    );
    const autoria = await pedidoAutoriaClause(req, params, "p");

    const r = await db(req).query(
      `SELECT COUNT(*)::int AS count FROM pedidos p WHERE p.ped_situacao = 'J' ${escopo}${autoria}`,
      params,
    );
    res.json({ success: true, count: r.rows[0].count });
  } catch (error: any) {
    console.error("❌ [ORDERS] count-whatsapp:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

// ─── GET /orders/stats ───────────────────────────────────────────────────────
export async function orderStatsHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const {
      dataInicio,
      dataFim,
      industria,
      cliente,
      situacao,
      ignorarIndustria,
      pendentes,
    } = req.query;

    /* R2 item 9: os totais acompanham o filtro da lista (mesmo predicado de situação e o mesmo «A faturar») */
    const soPendentes = querPendentes(pendentes);
    const cat = soPendentes
      ? ((
          await db(req).query(
            `SELECT to_regclass('fatura_ped') IS NOT NULL AS ok, to_regclass('pedido_saldo_encerrado') IS NOT NULL AS enc`,
          )
        ).rows[0] as { ok?: boolean; enc?: boolean } | undefined)
      : undefined;
    const temEncerrado = cat?.enc === true;
    const fat =
      cat?.ok === true ? faturamentoDaLista("p", { temEncerrado }) : null;

    const params: unknown[] = [];
    const { clause: escopo } = await buildIndustryScope(
      req,
      "p.ped_industria",
      params,
    );
    const autoria = await pedidoAutoriaClause(req, params, "p");

    const conditions: string[] = [];
    let idx = params.length + 1;

    if (industria && industria !== "all" && ignorarIndustria !== "true") {
      conditions.push(`p.ped_industria = $${idx++}`);
      params.push(inteiroPositivo(industria, "industria"));
    }
    if (cliente) {
      conditions.push(`p.ped_cliente = $${idx++}`);
      params.push(inteiroPositivo(cliente, "cliente"));
    }
    // 🔴 CORRIGIDO 2026-08-06 — faltava o `'L'`, e faltava por causa de um
    // COMENTÁRIO QUE MENTIA: a linha abaixo dizia "regra da casa" e a regra da
    // casa diz outra coisa.
    //
    // O predicado mínimo de venda é **`IN ('P','F')`** — `L` é SINÔNIMO de
    // faturado (`products/repone/knowledge/regras-negocio.md`, E2, aterrado no
    // `statusLabel()` do V1). Onde `L` existir, **venda faturada some da conta
    // em silêncio** e o faturamento fica subnotificado.
    //
    // Reportado pelo Curador do Corpus em 2026-07-31
    // (`RECADO-CURADOR-2026-07-31.md` §3) e não corrigido até hoje — o recado
    // ficou 6 dias na raiz do projeto sem ser lido. Ver a lição nº 11.
    //
    // ⚠️ Medido no laboratório antes de mexer: `L` tem **volume ZERO** neste
    // tenant (P 5.367 · E 222 · B 162 · F 47 · C 46 · A 26 · X 5 · J 4 · D 3).
    // Ou seja: **aqui a correção não muda número nenhum na tela.** Condição
    // achada ≠ consequência disparando; as duas foram verificadas.
    //
    // 🔴 Correção de uma justificativa MINHA que estava errada (Hamilton,
    // 2026-08-06): a 1ª versão deste comentário dizia que a correção existia
    // "pelos outros 31 tenants". **Não existe.** Os outros 31 rodam o V1, que
    // este backend não toca — o V2 tem tenant único DE PROPÓSITO (o laboratório
    // onde se erra barato) e a migração deles é fase POSTERIOR, contra o
    // espelho consolidado. A razão é mais simples: *"os erros cometidos lá
    // devem ser corrigidos aqui"* — o V2 tem que estar certo porque é o V2.
    //
    // Cotação (`C`) e excluído (`E`/`X`) continuam FORA, como manda a regra.
    // Se vier situação específica no filtro, ela é respeitada.
    const baseSitFilter =
      situacao && situacao !== "Z"
        ? situacaoDoFiltro(situacao, "p")
        : `p.ped_situacao IN ('P','F')`;

    const dIni = dataOpcional(dataInicio, "dataInicio");
    if (dIni) {
      conditions.push(`p.ped_data >= $${idx++}`);
      params.push(dIni);
    }
    const dFim = dataOpcional(dataFim, "dataFim");
    if (dFim) {
      conditions.push(`p.ped_data <= $${idx++}`);
      params.push(dFim);
    }

    const where = conditions.length ? `AND ${conditions.join(" AND ")}` : "";

    const result = await db(req).query(
      `
      WITH ped AS (
        SELECT p.ped_pedido, p.ped_cliente, p.ped_industria, p.ped_totliq
        FROM pedidos p
        ${fat?.join ?? ""}
        WHERE ${baseSitFilter} ${escopo}${autoria} ${where}
          AND ${pedidoTemItensSQL("p")}
          ${soPendentes ? `AND ${fat ? fat.pendentes : PENDENTES_SEM_TABELA("p", temEncerrado)}` : ""}
      )
      SELECT
        COUNT(*) AS total_pedidos,
        COUNT(DISTINCT ped_cliente) AS total_clientes,
        COALESCE(ROUND(SUM(ped_totliq)::NUMERIC, 2), 0) AS total_faturamento,
        -- 🔴 idem: o IN (SELECT ped_pedido ...) perdia a associacao com a INDUSTRIA e
        -- somava itens de outras marcas. O JOIN com a CTE amarra os DOIS campos.
        COALESCE((
          SELECT SUM(i.ite_quant) FROM itens_ped i
            JOIN ped ON ped.ped_pedido = i.ite_pedido
                    AND ped.ped_industria = i.ite_industria
        ), 0) AS total_quantidade,
        COALESCE(ROUND(AVG(ped_totliq)::NUMERIC, 2), 0) AS ticket_medio,
        COUNT(DISTINCT ped_industria) AS total_industrias
      FROM ped
      `,
      params,
    );

    res.json({ success: true, data: result.rows[0] });
  } catch (error: any) {
    if (error instanceof FiltroInvalido) {
      res.status(400).json({ success: false, message: error.message });
      return;
    }
    if (responderErroDeEntrada(res, error)) return;
    console.error("❌ [ORDERS] stats:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

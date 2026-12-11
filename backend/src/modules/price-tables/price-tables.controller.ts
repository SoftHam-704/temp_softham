import { Request, Response } from "express";
import { db } from "../../shared/db";
import { withTransaction } from "../../config/db";
import { buildIndustryScope } from "../../shared/orderScope";
import { temAcessoIndustria } from "../../shared/scope";
import { parseIdPositivo, parseIndustriaParam } from "../../shared/idsPg";
import { clausulaEscopoMassa } from "../../shared/grupoProdutoSql";
import { nomeIndicaInativo } from "./inativo";

/**
 * `price-tables` (Tabelas de Preço) — porte da LEVA 1 (17 dos 18 endpoints)
 * do V1 (`RepOne/backend/src/modules/price-tables/price-tables.controller.ts`).
 * O 18º (`POST /import`) fica pra uma 2ª leva, sozinho — ~700 linhas de
 * lógica de colisão war-gameada (spec da missão: "NÃO comece codando o
 * import agora"). Mesmo estilo/shape de resposta dos módulos `products`/
 * `sellers` desta fase ({success,data} / {success,message,total}).
 *
 * Medições no banco (2026-08-05, confirmando a spec da missão — 67.969
 * linhas em `cad_tabelaspre`): `itab_idindustria` é a coluna REAL (integer,
 * NOT NULL, 100% preenchida); `itab_industria` é um ALIAS solto (integer,
 * NULLABLE, só 38.383/67.969 preenchido — 0 discordantes onde preenchido).
 * A PK real é `(itab_idprod, itab_tabela)` — SEM indústria (funciona só
 * porque `pro_id` já é único por indústria; frágil, anotado pro schema
 * greenfield, NÃO é rework desta missão). `itab_datavencimento` está 100%
 * NULL no lab — `POST /desativar-vencidas` nunca dispara aqui (porte fiel,
 * sem prova ao vivo). `itab_grupodesconto` tem 0 linhas usadas (mas
 * `grupo_desc` tem 4 cadastrados) — Prio 2 do resolver sem dado pra provar.
 * Nenhuma FK (nem de `cad_tabelaspre` pra fora, nem apontando pra ela) —
 * `DELETE`/`DELETE /catalog` não estouram erro de constraint.
 *
 * ══════════════════════════════════════════════════════════════════════════
 * 🔴 As correções do Rito (spec da missão, itens 1-8) — marcadas nos pontos
 * onde se aplicam:
 * ══════════════════════════════════════════════════════════════════════════
 *  item 1/2 — ESCOPO. No V1 só `GET /` e `POST /desativar-vencidas`
 *      filtravam por carteira; `DELETE /catalog/:industria` era master-only
 *      (`requireLevel(LEVEL.MASTER)`); as outras 14 rotas não tinham
 *      restrição NENHUMA. Aqui: `requireMasterWrite` (`price-tables.routes.ts`,
 *      montado no topo, method-aware) barra TODO POST/PUT/PATCH/DELETE pra
 *      quem não é master/gerência — superset do antigo master-only do
 *      catalog. Leitura (GET) fica LIVRE pro tenant, mas escopada por
 *      carteira dentro do handler (`temAcessoIndustria`, `shared/scope.ts`,
 *      ou `buildIndustryScope`, `shared/orderScope.ts`) — 404, não 403 (quem
 *      não tem a indústria na carteira não deve saber que ela existe; a
 *      escrita já barrada por permissão SIM responde 403, é outra
 *      disciplina — ver `shared/writeGuard.ts`).
 *  item 3 — 404 em toda escrita em massa quando a tabela não existe.
 *      (2026-10-02) Todas as ações em massa ganharam o ESCOPO do V1
 *      (`shared/grupoProdutoSql.ts`: só produto que existe em `cad_prod` +
 *      `?grupo=`), que é predicado extra — então `rowCount=0` deixou de provar
 *      "tabela inexistente" e a existência é checada SEPARADO, antes
 *      (`tabelaExiste`). Antes disso só `remove-product-group` fazia assim.
 *      `desativar-vencidas` também é diferente: é uma VARREDURA sobre todas
 *      as tabelas do escopo — preview vazio é resultado válido, não 404.
 *  item 4 — ids sem guarda. Todo `:industria`/`:productId` passa por
 *      `parseIndustriaParam`/`parseIdPositivo` (`shared/idsPg.ts`) — 400
 *      amigável, nunca `NaN` no bind.
 *  item 5 — filtro SEMPRE por `itab_idindustria` (nunca o alias
 *      `itab_industria`). Esta leva só LÊ o campo indústria (nenhuma destas
 *      17 rotas GRAVA `itab_idindustria` — quem cria linha é o `/import` da
 *      leva 2), então "preencher os dois ao gravar" não se aplica aqui.
 *  item 6 — `PUT /clear-preco` + o `COALESCE(NULLIF(...,0), existente)` do
 *      import (leva 2): NÃO MEXER, é a lei "EM BRANCO PRESERVA" — comentário
 *      destacado no handler.
 *  item 7 — `DELETE /catalog/:industria` exige confirmação explícita
 *      (`?confirmar=<nome-da-indústria>`, comparado ao `for_nomered`) e
 *      devolve a contagem ANTES de apagar.
 *  item 8 — `GET /:industria/items` continua devolvendo preço CRU (os 3
 *      níveis) — o resolver único (`shared/precoResolver.ts`) roda em
 *      `GET /products/prices-for-order`, não aqui.
 */

const MSG_INDUSTRIA_INVALIDA = "Indústria inválida.";
const MSG_TABELA_OBRIGATORIA = "Tabela é obrigatória.";
const MSG_TABELA_NAO_ENCONTRADA = "Tabela não encontrada.";
const MSG_PRODUTO_INVALIDO = "Produto inválido.";
const MSG_INDUSTRIA_NAO_ENCONTRADA = "Indústria não encontrada.";

/** `tabela` sempre vem de `?tabela=` (nunca no path — evita problema com "/" no nome). */
function tabelaDaQuery(req: Request): string {
  return String(req.query.tabela || "").trim();
}

/** `?grupo=` das ações em massa (ver `shared/grupoProdutoSql.ts` — vazio / número / 'sem'). */
function grupoDaQuery(req: Request): string {
  return req.query.grupo != null ? String(req.query.grupo) : "";
}

/**
 * Existência da tabela, checada À PARTE nas ações em massa. Com o escopo
 * (`clausulaEscopoMassa`: só produto que existe em `cad_prod`, + grupo), o UPDATE
 * ganha predicado extra e `rowCount=0` deixa de significar "tabela inexistente":
 * pode ser "a tabela existe e nada casou" — resultado legítimo (mesmo raciocínio
 * do `remove-product-group`, item 3 do cabeçalho).
 */
async function tabelaExiste(
  req: Request,
  industriaId: number,
  tabela: string,
): Promise<boolean> {
  const r = await db(req).query(
    `SELECT 1 FROM cad_tabelaspre WHERE itab_idindustria = $1 AND itab_tabela = $2 LIMIT 1`,
    [industriaId, tabela],
  );
  return (r.rowCount ?? 0) > 0;
}

// ─── GET /price-tables/?incluirInativas=true ─────────────────────────────────
export async function listAllPriceTablesHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const incluirInativas =
      String(req.query.incluirInativas || "").toLowerCase() === "true";

    // Já filtrava no V1 (`getLinkedSellerId` + `buildIndustryFilterClause`) —
    // porte pro house helper `buildIndustryScope`, mesmo comportamento.
    const params: unknown[] = [];
    const scope = await buildIndustryScope(req, "t.itab_idindustria", params);

    // BOOL_OR: tabela é "ativa" se PELO MENOS UM item tiver itab_status=true.
    const result = await db(req).query(
      `
      SELECT
        itab_tabela        AS nome_tabela,
        itab_idindustria   AS industria,
        f.for_nomered      AS industria_nome,
        COUNT(*)           AS total_produtos,
        MIN(itab_datatabela)      AS data_criacao,
        MAX(itab_datavencimento)  AS data_vencimento,
        COALESCE(BOOL_OR(itab_status), true) AS ativa,
        CASE WHEN MAX(itab_datavencimento) IS NOT NULL
                  AND MAX(itab_datavencimento) < CURRENT_DATE
             THEN true ELSE false END AS vencida
      FROM cad_tabelaspre t
      INNER JOIN fornecedores f ON f.for_codigo = t.itab_idindustria
      WHERE 1=1 ${scope.clause}
      GROUP BY itab_tabela, itab_idindustria, f.for_nomered
      ${incluirInativas ? "" : "HAVING COALESCE(BOOL_OR(itab_status), true) = true"}
      ORDER BY itab_idindustria, itab_tabela
    `,
      scope.params,
    );

    res.json({ success: true, data: result.rows });
  } catch (error: any) {
    console.error("❌ [PRICE-TABLES] list all:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

// ─── GET /price-tables/:industria?incluirInativas= ───────────────────────────
export async function getPriceTablesByIndustriaHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    // Contrato preservado do V1: industria inválida (não numérica) → lista
    // vazia, não erro (mesma disciplina de `getPriceTablesHandler` em
    // `products.controller.ts`).
    const cleanId = parseIndustriaParam(req.params.industria);
    if (cleanId === null) {
      res.json({ success: true, data: [] });
      return;
    }

    // 🔴 item 1/2 — o V1 NÃO filtrava aqui (uma das 15 rotas sem escopo
    // nenhum). REP fora da carteira → 404 (não revela que a indústria
    // existe — mesma disciplina de `guardIndustriaNoEscopo`/
    // `guardProdutoNoEscopo`).
    if (
      !(await temAcessoIndustria(req.user?.userId, req.user?.role, cleanId, req))
    ) {
      res
        .status(404)
        .json({ success: false, message: MSG_INDUSTRIA_NAO_ENCONTRADA });
      return;
    }

    const incluirInativas =
      String(req.query.incluirInativas || "").toLowerCase() === "true";
    const result = await db(req).query(
      `
      SELECT
        itab_tabela        AS nome_tabela,
        COUNT(*)           AS total_produtos,
        MIN(itab_datatabela)     AS data_criacao,
        MAX(itab_datavencimento) AS data_vencimento,
        COALESCE(BOOL_OR(itab_status), true) AS ativa,
        CASE WHEN MAX(itab_datavencimento) IS NOT NULL
                  AND MAX(itab_datavencimento) < CURRENT_DATE
             THEN true ELSE false END AS vencida
      FROM cad_tabelaspre
      -- 🔴 item 5 — SEMPRE itab_idindustria (real, 100% preenchida), NUNCA
      -- o alias itab_industria (medição 2026-08-05: 67.969 linhas, só
      -- 38.383 com o alias preenchido, 0 discordantes onde preenchido).
      WHERE itab_idindustria = $1
      GROUP BY itab_tabela
      ${incluirInativas ? "" : "HAVING COALESCE(BOOL_OR(itab_status), true) = true"}
      ORDER BY itab_tabela
    `,
      [cleanId],
    );

    res.json({ success: true, data: result.rows });
  } catch (error: any) {
    console.error("❌ [PRICE-TABLES] by industria:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

// ─── GET /price-tables/:industria/items?tabela= — itens para uso no pedido ──
export async function getPriceTableItemsHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const cleanId = parseIndustriaParam(req.params.industria);
    const tabela = tabelaDaQuery(req);

    // Contrato preservado do V1: industria/tabela ausentes ou inválidas → 400.
    if (cleanId === null || !tabela) {
      res.status(400).json({
        success: false,
        message: "industria e tabela são obrigatórios.",
      });
      return;
    }

    // 🔴 item 1/2 — mesma correção de `getPriceTablesByIndustriaHandler`
    // acima (o V1 não filtrava aqui). 404 quando fora da carteira.
    if (
      !(await temAcessoIndustria(req.user?.userId, req.user?.role, cleanId, req))
    ) {
      res
        .status(404)
        .json({ success: false, message: MSG_INDUSTRIA_NAO_ENCONTRADA });
      return;
    }

    const result = await db(req).query(
      `
      SELECT
        t.itab_idprod        AS pro_id,
        p.pro_codprod        AS pro_codigo,
        p.pro_nome           AS pro_nome,
        p.pro_grupo          AS pro_grupo,
        p.pro_embalagem      AS pro_embalagem,
        p.pro_peso            AS pro_peso,
        p.pro_conversao      AS pro_conversao,
        t.itab_precobruto    AS preco_bruto,
        t.itab_precopromo    AS preco_promo,
        t.itab_precoespecial AS preco_especial,
        t.itab_prepeso       AS preco_peso,
        t.itab_ipi           AS ipi,
        t.itab_st            AS st,
        p.pro_codigooriginal AS pro_codigooriginal,
        p.pro_codbarras      AS pro_codbarras,
        t.itab_grupodesconto AS grupo_desconto,
        t.itab_descontoadd   AS desconto_add
      FROM cad_tabelaspre t
      INNER JOIN cad_prod p ON p.pro_id = t.itab_idprod
      WHERE t.itab_idindustria = $1
        AND t.itab_tabela = $2
        -- Só itens ATIVOS (mesma regra do V1): este endpoint alimenta o
        -- PEDIDO — item inativado (itab_status=false) não é oferecível. A
        -- GESTÃO (GET /products/:industria) usa outro endpoint, que mostra
        -- todos, ativos e inativos.
        AND COALESCE(t.itab_status, true) = true
      ORDER BY p.pro_nome
    `,
      [cleanId, tabela],
    );

    // 🔴 item 8 — preço CRU, DE PROPÓSITO nesta rodada: o resolver único
    // (`shared/precoResolver.ts`) roda em `GET /products/prices-for-order`.
    // Pedidos (frente futura) vai consumir o resolvido, NÃO este endpoint —
    // não plugar o resolver aqui.
    res.json({ success: true, data: result.rows });
  } catch (error: any) {
    console.error("❌ [PRICE-TABLES] items:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

// ─── GET /price-tables/:industria/grupos?tabela= ─────────────────────────────
/**
 * Grupos PRESENTES nesta tabela de preço, com quantos itens de cada nível de
 * preço estão preenchidos.
 *
 * Alimenta o seletor de grupo da tela E serve de PRÉVIA da ação em massa: a
 * usuária lê "CANAPARTS AGRICOLA — 73 com promo" ANTES de mandar zerar.
 *
 * A justificativa é do V1 e vale herdar inteira: *uma ação em massa
 * irreversível sem contagem prévia é aposta* — quem clica não tem como saber se
 * vai zerar 73 ou 250 itens.
 *
 * Portado em 2026-08-26 (era a ÚNICA rota faltante de price-tables no V2).
 * ⚠️ COM a correção que o V2 aplicou nas rotas irmãs e o V1 não tem: filtro de
 * carteira (`temAcessoIndustria`). No V1 qualquer usuário autenticado lia os
 * grupos de qualquer indústria; aqui, fora da carteira → 404.
 */
export async function getPriceTableGruposHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const cleanId = parseIndustriaParam(req.params.industria);
    const tabela = tabelaDaQuery(req);

    if (cleanId === null || !tabela) {
      res.status(400).json({
        success: false,
        message: "industria e tabela são obrigatórios.",
      });
      return;
    }

    if (
      !(await temAcessoIndustria(req.user?.userId, req.user?.role, cleanId, req))
    ) {
      res
        .status(404)
        .json({ success: false, message: MSG_INDUSTRIA_NAO_ENCONTRADA });
      return;
    }

    const result = await db(req).query(
      `
      SELECT
        p.pro_grupo                                                   AS grupo,
        COALESCE(g.gru_nome, '(sem grupo)')                            AS nome,
        COUNT(*)                                                       AS itens,
        COUNT(*) FILTER (WHERE COALESCE(t.itab_precobruto,    0) > 0)  AS com_bruto,
        COUNT(*) FILTER (WHERE COALESCE(t.itab_precopromo,    0) > 0)  AS com_promo,
        COUNT(*) FILTER (WHERE COALESCE(t.itab_precoespecial, 0) > 0)  AS com_especial
      FROM cad_tabelaspre t
      INNER JOIN cad_prod p ON p.pro_id = t.itab_idprod
      LEFT  JOIN grupos   g ON g.gru_codigo = p.pro_grupo
      WHERE t.itab_idindustria = $1
        AND t.itab_tabela = $2
      GROUP BY p.pro_grupo, g.gru_nome
      ORDER BY COALESCE(g.gru_nome, 'zzz'), p.pro_grupo
    `,
      [cleanId, tabela],
    );

    /* `grupo: null` vira a string 'sem' — contrato do V1, preservado: o seletor
       da tela usa esse valor como chave, e null não serve de chave de <option>.
       Produto SEM grupo não é a mesma coisa que produto fora do catálogo. */
    res.json({
      success: true,
      data: result.rows.map((r: any) => ({
        grupo: r.grupo === null ? "sem" : String(r.grupo),
        nome: String(r.nome || "").trim() || "(sem grupo)",
        itens: parseInt(r.itens) || 0,
        com_bruto: parseInt(r.com_bruto) || 0,
        com_promo: parseInt(r.com_promo) || 0,
        com_especial: parseInt(r.com_especial) || 0,
      })),
    });
  } catch (error: any) {
    console.error("❌ [PRICE-TABLES] grupos:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

// ─── DELETE /price-tables/product/:industria/:productId?tabela= ──────────────
export async function deletePriceTableProductHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    // 🔴 item 4 — ids sem guarda no V1 (`parseInt(String(...))` cru).
    const industriaId = parseIndustriaParam(req.params.industria);
    const productId = parseIdPositivo(req.params.productId);
    const tabela = tabelaDaQuery(req);

    if (industriaId === null) {
      res.status(400).json({ success: false, message: MSG_INDUSTRIA_INVALIDA });
      return;
    }
    if (productId === null) {
      res.status(400).json({ success: false, message: MSG_PRODUTO_INVALIDO });
      return;
    }
    if (!tabela) {
      res.status(400).json({ success: false, message: MSG_TABELA_OBRIGATORIA });
      return;
    }

    // Escrita já gated a master/gerência pelo router (`requireMasterWrite`)
    // — master tem a carteira inteira por definição, sem checagem de escopo
    // extra aqui (mesma disciplina de `sellers`/`products`: escopo só nos
    // GETs, escrita só precisa do papel).
    const result = await db(req).query(
      `DELETE FROM cad_tabelaspre
       WHERE itab_idprod = $1 AND itab_idindustria = $2 AND itab_tabela = $3
       RETURNING itab_idprod`,
      [productId, industriaId, tabela],
    );

    if (result.rowCount === 0) {
      res.status(404).json({
        success: false,
        message: "Produto não encontrado nesta tabela.",
      });
      return;
    }
    res.json({ success: true, message: "Produto removido da tabela." });
  } catch (error: any) {
    console.error("❌ [PRICE-TABLES] delete product:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

// ─── DELETE /price-tables/:industria?tabela= ──────────────────────────────────
export async function deletePriceTableHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const industriaId = parseIndustriaParam(req.params.industria);
    const tabela = tabelaDaQuery(req);
    if (industriaId === null) {
      res.status(400).json({ success: false, message: MSG_INDUSTRIA_INVALIDA });
      return;
    }
    if (!tabela) {
      res.status(400).json({ success: false, message: MSG_TABELA_OBRIGATORIA });
      return;
    }

    const result = await db(req).query(
      `DELETE FROM cad_tabelaspre WHERE itab_idindustria = $1 AND itab_tabela = $2 RETURNING itab_idprod`,
      [industriaId, tabela],
    );

    if (result.rowCount === 0) {
      res
        .status(404)
        .json({ success: false, message: MSG_TABELA_NAO_ENCONTRADA });
      return;
    }
    res.json({
      success: true,
      message: `Tabela ${tabela} excluída.`,
      total: result.rowCount,
    });
  } catch (error: any) {
    console.error("❌ [PRICE-TABLES] delete table:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

// ─── DELETE /price-tables/catalog/:industria?confirmar= ──────────────────────
// Apaga o catálogo INTEIRO da indústria (produtos + preços), em cascata —
// IRREVERSÍVEL. Master-only via `requireMasterWrite` (router). 🔴 item 7 —
// operação irreversível não pode ser um clique: exige `?confirmar=` batendo
// com o nome (reduzido) da indústria, e devolve a contagem ANTES de apagar
// (tanto no "preview" de confirmação quanto no resultado final).
export async function deleteCatalogHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const industriaId = parseIndustriaParam(req.params.industria);
    if (industriaId === null) {
      res.status(400).json({ success: false, message: MSG_INDUSTRIA_INVALIDA });
      return;
    }

    const forRes = await db(req).query(
      `SELECT for_nomered, for_nome FROM fornecedores WHERE for_codigo = $1`,
      [industriaId],
    );
    if (forRes.rows.length === 0) {
      res
        .status(404)
        .json({ success: false, message: MSG_INDUSTRIA_NAO_ENCONTRADA });
      return;
    }
    const nomeIndustria = String(
      forRes.rows[0].for_nomered || forRes.rows[0].for_nome || "",
    ).trim();

    const contagem = await db(req).query(
      `SELECT
         (SELECT COUNT(*) FROM cad_prod WHERE pro_industria = $1) AS produtos,
         (SELECT COUNT(*) FROM cad_tabelaspre
            WHERE itab_idprod IN (SELECT pro_id FROM cad_prod WHERE pro_industria = $1)) AS precos`,
      [industriaId],
    );
    const produtos = Number(contagem.rows[0]?.produtos ?? 0);
    const precos = Number(contagem.rows[0]?.precos ?? 0);

    const confirmar = String(req.query.confirmar || "").trim();
    const confirmou =
      confirmar.length > 0 &&
      nomeIndustria.length > 0 &&
      confirmar.toLowerCase() === nomeIndustria.toLowerCase();

    if (!confirmou) {
      res.status(400).json({
        success: false,
        confirmacaoNecessaria: true,
        message: `Confirmação necessária. Envie ?confirmar=${nomeIndustria} para apagar DEFINITIVAMENTE ${produtos} produto(s) e ${precos} preço(s) desta indústria.`,
        industria: nomeIndustria,
        produtos,
        precos,
      });
      return;
    }

    const apagado = await withTransaction(async (client) => {
      // 1) tabelas de preço primeiro (FK conceitual itab_idprod → cad_prod;
      // não há FK real no banco — medição 2026-08-05 —, mas a ordem evita
      // deixar preço órfão mesmo assim).
      const tp = await client.query(
        `DELETE FROM cad_tabelaspre
          WHERE itab_idprod IN (SELECT pro_id FROM cad_prod WHERE pro_industria = $1)`,
        [industriaId],
      );
      // 2) produtos
      const pr = await client.query(
        `DELETE FROM cad_prod WHERE pro_industria = $1`,
        [industriaId],
      );
      return { precos: tp.rowCount || 0, produtos: pr.rowCount || 0 };
    });

    res.json({
      success: true,
      message: `Catálogo apagado: ${apagado.produtos} produto(s) e ${apagado.precos} preço(s).`,
      produtos: apagado.produtos,
      precos: apagado.precos,
    });
  } catch (error: any) {
    console.error("❌ [PRICE-TABLES] delete-catalog:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

// ─── PUT /price-tables/rename/:industria?tabela= ──────────────────────────────
export async function renamePriceTableHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const industriaId = parseIndustriaParam(req.params.industria);
    const tabela = tabelaDaQuery(req);
    const novoNome = String(req.body?.novoNome ?? "").trim();

    if (industriaId === null) {
      res.status(400).json({ success: false, message: MSG_INDUSTRIA_INVALIDA });
      return;
    }
    if (!tabela) {
      res.status(400).json({ success: false, message: MSG_TABELA_OBRIGATORIA });
      return;
    }
    if (!novoNome) {
      res
        .status(400)
        .json({ success: false, message: "novoNome obrigatório." });
      return;
    }

    const result = await db(req).query(
      `UPDATE cad_tabelaspre SET itab_tabela = $1
       WHERE itab_idindustria = $2 AND itab_tabela = $3
       RETURNING itab_tabela`,
      [novoNome, industriaId, tabela],
    );

    if (result.rowCount === 0) {
      res
        .status(404)
        .json({ success: false, message: MSG_TABELA_NAO_ENCONTRADA });
      return;
    }
    res.json({
      success: true,
      message: `Tabela renomeada para "${novoNome}".`,
      total: result.rowCount,
    });
  } catch (error: any) {
    console.error("❌ [PRICE-TABLES] rename:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

// ─── PUT /price-tables/adjust-linear/:industria?tabela= ──────────────────────
export async function adjustLinearHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const industriaId = parseIndustriaParam(req.params.industria);
    const tabela = tabelaDaQuery(req);
    const percentual = Number.parseFloat(
      String(req.body?.percentual ?? req.query.percentual ?? ""),
    );

    if (industriaId === null) {
      res.status(400).json({ success: false, message: MSG_INDUSTRIA_INVALIDA });
      return;
    }
    if (!tabela) {
      res.status(400).json({ success: false, message: MSG_TABELA_OBRIGATORIA });
      return;
    }
    if (Number.isNaN(percentual)) {
      res.status(400).json({ success: false, message: "percentual inválido." });
      return;
    }
    if (Math.abs(percentual) > 100) {
      res.status(400).json({
        success: false,
        message: "Percentual deve estar entre -100 e 100.",
      });
      return;
    }

    const fator = 1 + percentual / 100;

    // 🔴 item 3 — existência checada À PARTE: o escopo de massa (só produto
    // que existe em cad_prod, + ?grupo=) é predicado extra, então rowCount=0
    // já não prova "tabela inexistente".
    if (!(await tabelaExiste(req, industriaId, tabela))) {
      res
        .status(404)
        .json({ success: false, message: MSG_TABELA_NAO_ENCONTRADA });
      return;
    }
    const params: unknown[] = [industriaId, tabela, fator];
    const filtroGrupo = clausulaEscopoMassa(grupoDaQuery(req), params);
    const r = await db(req).query(
      `
      UPDATE cad_tabelaspre
      SET
        itab_precobruto  = ROUND((itab_precobruto::NUMERIC  * $3), 4),
        itab_precopromo  = CASE WHEN COALESCE(itab_precopromo, 0) > 0
                           THEN ROUND((itab_precopromo::NUMERIC * $3), 4)
                           ELSE itab_precopromo END,
        itab_precoespecial = CASE WHEN COALESCE(itab_precoespecial, 0) > 0
                             THEN ROUND((itab_precoespecial::NUMERIC * $3), 4)
                             ELSE itab_precoespecial END
      WHERE itab_idindustria = $1 AND itab_tabela = $2 ${filtroGrupo}
      RETURNING itab_idprod
    `,
      params,
    );

    res.json({
      success: true,
      message: `Ajuste de ${percentual > 0 ? "+" : ""}${percentual}% aplicado a ${r.rowCount} produto(s).`,
      total: r.rowCount,
    });
  } catch (error: any) {
    console.error("❌ [PRICE-TABLES] adjust-linear:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

// ─── PUT /price-tables/update-ipi/:industria?tabela= ──────────────────────────
export async function updateIpiHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const industriaId = parseIndustriaParam(req.params.industria);
    const tabela = tabelaDaQuery(req);
    const { percentage } = req.body ?? {};

    if (industriaId === null) {
      res.status(400).json({ success: false, message: MSG_INDUSTRIA_INVALIDA });
      return;
    }
    if (!tabela) {
      res.status(400).json({ success: false, message: MSG_TABELA_OBRIGATORIA });
      return;
    }
    if (percentage === undefined || percentage === null) {
      res
        .status(400)
        .json({ success: false, message: "Percentual é obrigatório." });
      return;
    }
    const pct = Number.parseFloat(String(percentage));
    if (Number.isNaN(pct)) {
      res.status(400).json({ success: false, message: "Percentual inválido." });
      return;
    }

    // 🔴 item 3 — mesmo raciocínio de `adjustLinearHandler`: existência à
    // parte, escopo de massa no UPDATE.
    if (!(await tabelaExiste(req, industriaId, tabela))) {
      res
        .status(404)
        .json({ success: false, message: MSG_TABELA_NAO_ENCONTRADA });
      return;
    }
    const params: unknown[] = [pct, industriaId, tabela];
    const filtroGrupo = clausulaEscopoMassa(grupoDaQuery(req), params);
    const result = await db(req).query(
      `UPDATE cad_tabelaspre SET itab_ipi = $1 WHERE itab_idindustria = $2 AND itab_tabela = $3 ${filtroGrupo} RETURNING itab_idprod`,
      params,
    );

    res.json({
      success: true,
      message: `IPI atualizado em ${result.rowCount} produtos.`,
      total: result.rowCount,
    });
  } catch (error: any) {
    console.error("❌ [PRICE-TABLES] update-ipi:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

// ─── PUT /price-tables/update-st/:industria?tabela= ───────────────────────────
export async function updateStHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const industriaId = parseIndustriaParam(req.params.industria);
    const tabela = tabelaDaQuery(req);
    const { percentage } = req.body ?? {};

    if (industriaId === null) {
      res.status(400).json({ success: false, message: MSG_INDUSTRIA_INVALIDA });
      return;
    }
    if (!tabela) {
      res.status(400).json({ success: false, message: MSG_TABELA_OBRIGATORIA });
      return;
    }
    if (percentage === undefined || percentage === null) {
      res
        .status(400)
        .json({ success: false, message: "Percentual é obrigatório." });
      return;
    }
    const pct = Number.parseFloat(String(percentage));
    if (Number.isNaN(pct)) {
      res.status(400).json({ success: false, message: "Percentual inválido." });
      return;
    }

    // 🔴 item 3 — mesmo raciocínio de `adjustLinearHandler`.
    if (!(await tabelaExiste(req, industriaId, tabela))) {
      res
        .status(404)
        .json({ success: false, message: MSG_TABELA_NAO_ENCONTRADA });
      return;
    }
    const params: unknown[] = [pct, industriaId, tabela];
    const filtroGrupo = clausulaEscopoMassa(grupoDaQuery(req), params);
    const result = await db(req).query(
      `UPDATE cad_tabelaspre SET itab_st = $1 WHERE itab_idindustria = $2 AND itab_tabela = $3 ${filtroGrupo} RETURNING itab_idprod`,
      params,
    );

    res.json({
      success: true,
      message: `ST atualizado em ${result.rowCount} produtos.`,
      total: result.rowCount,
    });
  } catch (error: any) {
    console.error("❌ [PRICE-TABLES] update-st:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

// ─── PUT /price-tables/clear-preco/:industria?tabela=&campo= ─────────────────
// Zera em massa um dos 3 campos de preço da tabela inteira (bruto/promo/especial).
const CAMPOS_PRECO: Record<string, { col: string; label: string }> = {
  bruto: { col: "itab_precobruto", label: "Preço bruto" },
  promo: { col: "itab_precopromo", label: "Preço promo" },
  especial: { col: "itab_precoespecial", label: "Preço especial" },
};

export async function clearPrecoHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const industriaId = parseIndustriaParam(req.params.industria);
    const tabela = tabelaDaQuery(req);
    const campo = String(req.query.campo || "").toLowerCase();

    if (industriaId === null) {
      res.status(400).json({ success: false, message: MSG_INDUSTRIA_INVALIDA });
      return;
    }
    if (!tabela) {
      res.status(400).json({ success: false, message: MSG_TABELA_OBRIGATORIA });
      return;
    }
    const def = CAMPOS_PRECO[campo];
    if (!def) {
      res.status(400).json({
        success: false,
        message: "Campo inválido (use bruto, promo ou especial).",
      });
      return;
    }

    // ════════════════════════════════════════════════════════════════════
    // 🔴 NÃO "CONSERTAR" — lei da casa "EM BRANCO PRESERVA" (CLAUDE.md,
    // Hamilton 2026-07-05, regra nº6) vista do lado da EXCLUSÃO explícita.
    // O `POST /import` (leva 2) grava preço com
    // `COALESCE(NULLIF(valor,0), existente)`: célula vazia/0 na planilha
    // NÃO apaga o preço já gravado — "não informado" preserva. Apagar de
    // VERDADE é sempre esta ação EXPLÍCITA (`SET col = 0`, aqui). Os dois
    // comportamentos são A MESMA regra vista de dois lados — não fundir,
    // não "corrigir" nenhum dos dois isoladamente.
    // ════════════════════════════════════════════════════════════════════
    // 🔴 item 3 — existência à parte (o escopo + `<> 0` abaixo são predicados
    // extras: 0 linhas pode ser "nada tinha esse preço", resultado legítimo).
    if (!(await tabelaExiste(req, industriaId, tabela))) {
      res
        .status(404)
        .json({ success: false, message: MSG_TABELA_NAO_ENCONTRADA });
      return;
    }
    const grupo = grupoDaQuery(req);
    const params: unknown[] = [industriaId, tabela];
    const filtroGrupo = clausulaEscopoMassa(grupo, params);
    // `COALESCE(col,0) <> 0`: só toca em quem REALMENTE tem preço naquele nível —
    // senão o total conta linhas já zeradas e a mensagem mente ("zerado em 250"
    // quando só 73 tinham promo). NULL fica NULL: a precificação trata NULL e 0
    // igual (`> 0`).
    const result = await db(req).query(
      `UPDATE cad_tabelaspre SET ${def.col} = 0
        WHERE itab_idindustria = $1 AND itab_tabela = $2
          AND COALESCE(${def.col}, 0) <> 0 ${filtroGrupo}
        RETURNING itab_idprod`,
      params,
    );

    res.json({
      success: true,
      message: `${def.label} zerado em ${result.rowCount} produto(s)${grupo ? " no grupo selecionado" : ""}.`,
      total: result.rowCount,
    });
  } catch (error: any) {
    console.error("❌ [PRICE-TABLES] clear-preco:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

// ─── PUT /price-tables/set-discount-group/:industria?tabela= ─────────────────
export async function setDiscountGroupHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const industriaId = parseIndustriaParam(req.params.industria);
    const tabela = tabelaDaQuery(req);
    const grupoId = parseIdPositivo(req.body?.itab_grupodesconto);

    if (industriaId === null) {
      res.status(400).json({ success: false, message: MSG_INDUSTRIA_INVALIDA });
      return;
    }
    if (!tabela) {
      res.status(400).json({ success: false, message: MSG_TABELA_OBRIGATORIA });
      return;
    }
    if (grupoId === null) {
      res.status(400).json({
        success: false,
        message: "Grupo de desconto é obrigatório.",
      });
      return;
    }

    // 🔴 item 3 — existência à parte; escopo de massa no UPDATE.
    if (!(await tabelaExiste(req, industriaId, tabela))) {
      res
        .status(404)
        .json({ success: false, message: MSG_TABELA_NAO_ENCONTRADA });
      return;
    }
    const params: unknown[] = [grupoId, industriaId, tabela];
    const filtroGrupo = clausulaEscopoMassa(grupoDaQuery(req), params);
    const result = await db(req).query(
      `UPDATE cad_tabelaspre SET itab_grupodesconto = $1 WHERE itab_idindustria = $2 AND itab_tabela = $3 ${filtroGrupo} RETURNING itab_idprod`,
      params,
    );

    res.json({
      success: true,
      message: `Grupo de desconto aplicado a ${result.rowCount} produtos.`,
      total: result.rowCount,
    });
  } catch (error: any) {
    console.error("❌ [PRICE-TABLES] set-discount-group:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

// ─── PUT /price-tables/remove-discount-group/:industria?tabela= ──────────────
export async function removeDiscountGroupHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const industriaId = parseIndustriaParam(req.params.industria);
    const tabela = tabelaDaQuery(req);
    if (industriaId === null) {
      res.status(400).json({ success: false, message: MSG_INDUSTRIA_INVALIDA });
      return;
    }
    if (!tabela) {
      res.status(400).json({ success: false, message: MSG_TABELA_OBRIGATORIA });
      return;
    }

    // 🔴 item 3 — existência à parte; escopo de massa no UPDATE.
    if (!(await tabelaExiste(req, industriaId, tabela))) {
      res
        .status(404)
        .json({ success: false, message: MSG_TABELA_NAO_ENCONTRADA });
      return;
    }
    const params: unknown[] = [industriaId, tabela];
    const filtroGrupo = clausulaEscopoMassa(grupoDaQuery(req), params);
    const result = await db(req).query(
      `UPDATE cad_tabelaspre SET itab_grupodesconto = NULL WHERE itab_idindustria = $1 AND itab_tabela = $2 ${filtroGrupo} RETURNING itab_idprod`,
      params,
    );

    res.json({
      success: true,
      message: `Grupo de desconto removido de ${result.rowCount} produtos.`,
      total: result.rowCount,
    });
  } catch (error: any) {
    console.error("❌ [PRICE-TABLES] remove-discount-group:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

// ─── PUT /price-tables/remove-product-group/:industria?tabela= ───────────────
// Grupo de produtos vive no PRODUTO (cad_prod.pro_grupo), não na tabela de
// preço — zera só nos produtos que aparecem NESSA industria+tabela.
export async function removeProductGroupHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const industriaId = parseIndustriaParam(req.params.industria);
    const tabela = tabelaDaQuery(req);
    if (industriaId === null) {
      res.status(400).json({ success: false, message: MSG_INDUSTRIA_INVALIDA });
      return;
    }
    if (!tabela) {
      res.status(400).json({ success: false, message: MSG_TABELA_OBRIGATORIA });
      return;
    }

    // 🔴 item 3 — julgamento documentado no cabeçalho do arquivo: o UPDATE
    // abaixo tem um predicado EXTRA (`pro_grupo IS NOT NULL`) além de
    // indústria+tabela — rowCount=0 é AMBÍGUO (pode ser "tabela não existe"
    // OU "tabela existe, mas nenhum produto tinha grupo pra remover", que é
    // um resultado LEGÍTIMO). Por isso a existência da tabela é checada
    // SEPARADO, antes — diferente dos irmãos acima (update-ipi/st/
    // clear-preco/set|remove-discount-group), cujo WHERE não tem predicado
    // extra e por isso podem usar o próprio rowCount como sinal de existência.
    if (!(await tabelaExiste(req, industriaId, tabela))) {
      res
        .status(404)
        .json({ success: false, message: MSG_TABELA_NAO_ENCONTRADA });
      return;
    }

    const params: unknown[] = [industriaId, tabela];
    const filtroGrupo = clausulaEscopoMassa(grupoDaQuery(req), params);
    const result = await db(req).query(
      `UPDATE cad_prod SET pro_grupo = NULL
        WHERE pro_id IN (
          SELECT DISTINCT itab_idprod FROM cad_tabelaspre
           WHERE itab_idindustria = $1 AND itab_tabela = $2 ${filtroGrupo}
        )
        AND pro_grupo IS NOT NULL
        RETURNING pro_id`,
      params,
    );

    // total pode ser 0 aqui LEGITIMAMENTE (tabela existe, ninguém tinha
    // grupo pra remover) — não é erro, checado acima.
    res.json({
      success: true,
      message: `Grupo de produtos removido de ${result.rowCount} produtos.`,
      total: result.rowCount,
    });
  } catch (error: any) {
    console.error("❌ [PRICE-TABLES] remove-product-group:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

// ─── PATCH /price-tables/:industria/status?tabela= — body:{ ativa } ──────────
// Desativa ou reativa uma tabela inteira (todos os itens dela). Não apaga dados.
export async function setPriceTableStatusHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const industriaId = parseIndustriaParam(req.params.industria);
    const tabela = tabelaDaQuery(req);
    const ativa =
      req.body?.ativa === true || String(req.body?.ativa) === "true";

    if (industriaId === null) {
      res.status(400).json({ success: false, message: MSG_INDUSTRIA_INVALIDA });
      return;
    }
    if (!tabela) {
      res.status(400).json({ success: false, message: MSG_TABELA_OBRIGATORIA });
      return;
    }

    const result = await db(req).query(
      `UPDATE cad_tabelaspre
          SET itab_status = $3
        WHERE itab_idindustria = $1 AND itab_tabela = $2
      RETURNING itab_idprod`,
      [industriaId, tabela, ativa],
    );
    if (result.rowCount === 0) {
      res
        .status(404)
        .json({ success: false, message: MSG_TABELA_NAO_ENCONTRADA });
      return;
    }
    res.json({
      success: true,
      message: `Tabela "${tabela}" ${ativa ? "reativada" : "desativada"} (${result.rowCount} itens).`,
      total: result.rowCount,
    });
  } catch (error: any) {
    console.error("❌ [PRICE-TABLES] set status:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

// ─── PATCH /price-tables/product/:industria/:productId/status?tabela= ────────
// Inativa/reativa UM ITEM (produto) da tabela — só o itab_status, NÃO apaga o
// preço. A precificação já exclui itab_status=false em toda cotação.
export async function setPriceTableItemStatusHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const industriaId = parseIndustriaParam(req.params.industria);
    const productId = parseIdPositivo(req.params.productId);
    const tabela = tabelaDaQuery(req);
    const ativa =
      req.body?.ativa === true || String(req.body?.ativa) === "true";

    if (industriaId === null) {
      res.status(400).json({ success: false, message: MSG_INDUSTRIA_INVALIDA });
      return;
    }
    if (productId === null) {
      res.status(400).json({ success: false, message: MSG_PRODUTO_INVALIDO });
      return;
    }
    if (!tabela) {
      res.status(400).json({ success: false, message: MSG_TABELA_OBRIGATORIA });
      return;
    }

    const result = await db(req).query(
      `UPDATE cad_tabelaspre
          SET itab_status = $4
        WHERE itab_idindustria = $1 AND itab_tabela = $2 AND itab_idprod = $3
      RETURNING itab_idprod`,
      [industriaId, tabela, productId, ativa],
    );
    if (result.rowCount === 0) {
      res
        .status(404)
        .json({ success: false, message: "Item não encontrado nesta tabela." });
      return;
    }
    res.json({
      success: true,
      message: `Item ${ativa ? "reativado" : "inativado"} na tabela "${tabela}".`,
      ativa,
    });
  } catch (error: any) {
    console.error("❌ [PRICE-TABLES] set item status:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

// ─── POST /price-tables/desativar-vencidas?dryRun=true ───────────────────────
// Lista (dryRun=true) ou desativa tabelas com data de vencimento < hoje.
export async function desativarTabelasVencidasHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const dryRun = String(req.query.dryRun || "").toLowerCase() === "true";

    // Já filtrava no V1. `requireMasterWrite` (router) já restringe ESTA
    // rota inteira (é POST) a master/gerência — pra quem chega aqui o
    // escopo sempre resolve vazio (carteira inteira); `buildIndustryScope`
    // é mantido mesmo assim por defesa em profundidade / consistência com
    // o V1, caso a definição de "master" mude no futuro.
    const params: unknown[] = [];
    const scope = await buildIndustryScope(req, "t.itab_idindustria", params, {
      administrativo: true,
    });

    // ⚠️ itab_datavencimento está 100% NULL no laboratório (medição
    // 2026-08-05, 67.969 linhas) — esta rota NUNCA dispara no lab. Porte
    // fiel; sem prova ao vivo possível aqui (anotado na spec da missão).
    const preview = await db(req).query(
      `
      SELECT
        t.itab_idindustria   AS industria,
        f.for_nomered        AS industria_nome,
        t.itab_tabela        AS nome_tabela,
        MAX(t.itab_datavencimento) AS data_vencimento,
        COUNT(*)             AS total_produtos
      FROM cad_tabelaspre t
      INNER JOIN fornecedores f ON f.for_codigo = t.itab_idindustria
      WHERE 1=1 ${scope.clause}
        AND t.itab_status = true
        AND t.itab_datavencimento IS NOT NULL
        AND t.itab_datavencimento < CURRENT_DATE
      GROUP BY t.itab_idindustria, f.for_nomered, t.itab_tabela
      HAVING MAX(t.itab_datavencimento) < CURRENT_DATE
      ORDER BY t.itab_idindustria, t.itab_tabela
    `,
      scope.params,
    );

    // 🔴 item 3 — preview vazio é RESULTADO LEGÍTIMO (varredura sobre TODAS
    // as tabelas do escopo, nenhuma vencida encontrada) — não é erro, nunca
    // vira 404. Diferente do rowCount=0 de um UPDATE mirado numa ÚNICA
    // tabela (adjust-linear etc., acima), onde 0 significa "não existe".
    if (dryRun) {
      res.json({
        success: true,
        dryRun: true,
        count: preview.rowCount,
        data: preview.rows,
      });
      return;
    }

    // Aplica desativação em todos os itens encontrados. Porte fiel do V1: o
    // subselect não repete o filtro de escopo (`t2` varre TODAS as
    // indústrias) — inofensivo aqui porque só master/gerência chega neste
    // ramo (requireMasterWrite bloqueia POST de quem não é), e master já
    // enxerga o tenant inteiro por definição.
    const upd = await db(req).query(`
      UPDATE cad_tabelaspre t
         SET itab_status = false
        FROM (
          SELECT DISTINCT t2.itab_idindustria, t2.itab_tabela
            FROM cad_tabelaspre t2
           WHERE t2.itab_status = true
             AND t2.itab_datavencimento IS NOT NULL
             AND t2.itab_datavencimento < CURRENT_DATE
        ) v
       WHERE t.itab_idindustria = v.itab_idindustria
         AND t.itab_tabela = v.itab_tabela
      RETURNING t.itab_idprod
    `);
    res.json({
      success: true,
      message: `${preview.rowCount} tabela(s) desativada(s), ${upd.rowCount} itens afetados.`,
      tabelas: preview.rows,
      total: upd.rowCount,
    });
  } catch (error: any) {
    console.error("❌ [PRICE-TABLES] desativar vencidas:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// ─── POST /price-tables/import ───────────────────────────────────────────────
// LEVA 2 — porte fiel do `importPriceTableHandler` do V1
// (`RepOne/backend/src/modules/price-tables/price-tables.controller.ts:541-1263`,
// ~700 linhas de lógica de colisão war-gameada em 2026-07-25). É a rota mais
// perigosa do sistema: SOBRESCREVE preço. Tratada como porte de código caro,
// não feature nova — fluxo de dedup/colisão/USE/upsert é o MESMO do V1,
// símbolo por símbolo onde possível. As 4 correções do Rito desta leva estão
// marcadas 🔴 abaixo; o resto (dedup intra-arquivo, colisão intra/cross-lote,
// autorização suffix/dedup, ON CONFLICT DO NOTHING, COALESCE(NULLIF(...,0),
// existente)) é PORTE FIEL — não "consertar".
//
// 🔴 correção 1 — ESCOPO. O V1 não chamava NENHUM porteiro aqui: qualquer
//     autenticado importava em QUALQUER indústria, sobrescrevendo tabela de
//     preço alheia. `requireMasterWrite` (`price-tables.routes.ts`) já está
//     montado no TOPO do router, method-aware — barra todo POST (inclusive
//     este) pra quem não é master/gerência, ANTES de chegar neste handler.
//     Mesma disciplina de `deleteCatalogHandler`/`saveProductHandler`: master
//     tem a carteira inteira por definição, sem checagem de escopo extra por
//     indústria aqui — o guard do router já é o porteiro completo.
// 🔴 correção 2 — falha silenciosa. O V1 tinha `if (!nc) continue;` (linha
//     ~669): linha de planilha sem código utilizável (só símbolos, vazio)
//     sumia sem aviso — "importou tudo" era mentira. Aqui, cada descarte
//     vira uma entrada em `resumo.ignorados[]` com `idx` (linha do Excel pro
//     REP auditar), `codigo` (o que veio) e `motivo`.
// 🔴 correção 3 — `hasItabIndustria` (checagem em `information_schema` em
//     runtime, V1) SOME. No V2 a coluna `itab_industria` (alias) EXISTE
//     sempre (medição 2026-08-05) — grava-se as DUAS colunas
//     (`itab_idindustria` REAL + `itab_industria` alias) incondicionalmente,
//     sem query extra pra descobrir isso a cada import.
// 🔴 correção 4 — ids sem guarda. `industria` do body passa por
//     `parseIndustriaParam` (400 amigável) em vez do `Number(industria)` cru
//     do V1. Não há teto de itens por requisição no V1 (medido: nenhum
//     `produtos.length > N` no handler original — só o FRONT faz chunking de
//     1000 em 1000, por convenção, não por limite do backend) — não
//     inventado um aqui (inventar teto novo não é "não cortar calado", é
//     feature nova fora do escopo desta missão).
//
// 🔴 ACHADO EXTRA (fora dos 4 da spec, mas bloqueador) — `fn_upsert_produto`
//     no lab (`repone.softhamdev`, medido 2026-08-05 via
//     `pg_get_function_identity_arguments`) tem 21 parâmetros; NÃO existe
//     `p_permite_sufixo`. O V1 chama a função com 22 argumentos
//     (`$1..$22`, o último = `true`) no ramo de colisão autorizada com
//     `suffix` — retalho nº11 da RASPA ("regra em migração, dois estados
//     convivendo": a função de PRODUÇÃO ganhou o parâmetro de sufixo depois
//     que o clone foi tirado; e o `ON CONFLICT` de `cad_prod` já mudou pra
//     identidade `(pro_industria, btrim(pro_codprod))` nesta leva). Chamar a
//     função com 22 argumentos aqui estouraria `function does not exist`
//     (500 cru). RESOLVIDO SEM DDL (proibido nesta missão): o grupo de
//     colisão autorizado com `suffix` é detectado ANTES de abrir a
//     transação — nada é gravado (nem esse grupo, nem o resto do lote) — e o
//     handler devolve 501 com mensagem honesta, listando os códigos
//     bloqueados, em vez de estourar um erro cru ou gravar pela metade. Ver
//     `TODO(DDL)` no ponto exato. Reportado pra Hamilton decidir: recriar a
//     função com `p_permite_sufixo` é DDL — fora do escopo desta missão.
// ═══════════════════════════════════════════════════════════════════════════

/** Item já processado e validado — um produto da planilha, pronto pra gravar. */
interface ProdProcessed {
  idx: number; // linha do Excel (1-based) pro REP localizar — vem de p.idx ou fallback i+1
  codigo: string;
  normalizedCode: string;
  codigooriginal: string | null;
  nome: string | null;
  peso: number | null;
  embalagem: number | null;
  grupoProd: number | null;
  linha: string | null;
  ncm: string | null;
  aplicacao: string | null;
  codbarras: string | null;
  conversao: string | null;
  precobruto: number;
  precopromo: number | null;
  precoespecial: number | null;
  ipi: number | null;
  st: number | null;
  grupoDesc: number | null;
  descontoadd: number | null;
  prepeso: number | null;
  ciclo: string;
  origem: string | null; // '0' Nacional, '1' Importada (CST SEFAZ). null = não informado
  linhaleve: boolean | null;
  linhapesada: boolean | null;
  linhaagricola: boolean | null;
  linhautilitarios: boolean | null;
  motocicletas: boolean | null;
  offroad: boolean | null;
  linhaamarela: boolean | null;
  useRef: string | null; // referência "USE <código>" no preço (equivalência)
  inativo: boolean; // pro_status=false (suspenso/inativo ou USE órfão)
}

/** Linha ignorada por falta de código utilizável — correção 2 do Rito. */
interface ItemIgnorado {
  idx: number;
  codigo: string;
  motivo: string;
}

interface DuplicateRow {
  codigo_normalizado: string;
  total_ocorrencias: number;
  ocorrencias: Array<{ idx: number; codigo: string; descricao: string | null }>;
  mantido_idx: number;
}

interface ColisaoRow {
  codprod_novo: string;
  codprod_existente: string;
  descricao_nova: string | null;
  descricao_existente: string | null;
  preco_novo: number;
  preco_existente: number | null;
  base_normalizada: string;
}

// ── Helpers de parsing tolerante — porte fiel dos safe* do V1 ────────────────
function safeFloatImport(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = Number.parseFloat(String(v).replace(",", "."));
  return Number.isNaN(n) ? null : n;
}
function safeIntImport(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = Number.parseInt(String(v), 10);
  return Number.isNaN(n) ? null : n;
}
function safeBoolImport(v: unknown): boolean | null {
  if (v === null || v === undefined || v === "") return null;
  const s = String(v).trim().toUpperCase();
  if (["S", "SIM", "1", "X", "TRUE", "YES", "T"].includes(s)) return true;
  if (["N", "NAO", "NÃO", "0", "NO", "FALSE", "F"].includes(s)) return false;
  return null;
}
function normalizeCode(c: string): string | null {
  return c
    ? c
        .toUpperCase()
        .replace(/[^A-Z0-9]/g, "")
        .trim() || null
    : null;
}

/** Deriva flags de segmento (leve/pesada/agrícola/...) do texto livre "linha"/"categoria". */
function parseLinhaFlags(raw: string | null | undefined) {
  if (!raw)
    return {
      linhaleve: null,
      linhapesada: null,
      linhaagricola: null,
      linhautilitarios: null,
      motocicletas: null,
      offroad: null,
      linhaamarela: null,
    };
  const s = ` ${String(raw)
    .toUpperCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[-/]/g, " ")
    .replace(/\s+/g, " ")
    .trim()} `;
  const word = (...kws: string[]) => kws.some((k) => s.includes(` ${k} `));
  const sub = (...kws: string[]) => kws.some((k) => s.includes(k));
  return {
    linhaleve:
      word(
        "LEVE",
        "PASSEIO",
        "HATCH",
        "SEDAN",
        "POPULAR",
        "AUTOMOVEL",
        "VUC",
      ) || null,
    linhapesada:
      word(
        "PESADA",
        "CAMINHAO",
        "CAMINHOES",
        "ONIBUS",
        "CARRETA",
        "SEMIRREBOQUE",
        "REBOQUE",
        "TRUCK",
        "BUS",
      ) || null,
    linhaagricola:
      word(
        "AGRICOLA",
        "COLHEITADEIRA",
        "PLANTADEIRA",
        "PULVERIZADOR",
        "PULVERIZADORA",
        "SEMEADEIRA",
        "CEIFEIRA",
        "IMPLEMENTOS",
      ) || null,
    linhautilitarios:
      word(
        "UTILITARIO",
        "UTILITARIOS",
        "PICKUP",
        "PICKUPS",
        "SUV",
        "CAMIONETE",
        "CAMIONETA",
        "VAN",
        "FURGAO",
        "FURGOES",
      ) ||
      sub(" PICK UP ") ||
      null,
    motocicletas:
      word(
        "MOTO",
        "MOTOCICLETA",
        "MOTOCICLETAS",
        "SCOOTER",
        "CICLOMOTOR",
        "TRICICLO",
      ) || null,
    offroad:
      word(
        "OFFROAD",
        "4X4",
        "ATV",
        "UTV",
        "BUGGY",
        "ENDURO",
        "TRILHA",
        "TODOTERRENO",
        "QUADRICICLO",
      ) ||
      sub("FORA DE ESTRADA") ||
      sub(" OFF ROAD ") ||
      null,
    linhaamarela:
      word(
        "AMARELA",
        "TRATOR",
        "TRATORES",
        "ESCAVADEIRA",
        "RETROESCAVADEIRA",
        "MOTONIVELADORA",
        "COMPACTADOR",
        "EMPILHADEIRA",
        "FORKLIFT",
        "RETRO",
        "OBRAS",
      ) ||
      sub("PA CARREGADEIRA") ||
      sub("LINHA AMARELA") ||
      null,
  };
}

/** Tolerante a variações: 0/1, N/I, NAC/IMP, NACIONAL/IMPORTADA, etc. → CST SEFAZ. */
function normOrigemImport(v: unknown): string | null {
  if (v == null) return null;
  const s = String(v).trim().toUpperCase();
  if (!s) return null;
  if (s === "0" || s === "N" || s.startsWith("NAC")) return "0";
  if (s === "1" || s === "I" || s.startsWith("IMP") || s.startsWith("EST"))
    return "1";
  if (/^[2-8]$/.test(s)) return s;
  return null;
}

const ng = (s: unknown) =>
  String(s).toUpperCase().normalize("NFD").replace(/[̀-ͯ]/g, "").trim();
const STOP_WORDS_GRUPO = new Set([
  "DE",
  "DO",
  "DA",
  "DOS",
  "DAS",
  "E",
  "A",
  "O",
  "AS",
  "OS",
  "EM",
  "NO",
  "NA",
  "NOS",
  "NAS",
  "DU",
  "DEL",
]);
const ngSem = (s: unknown) =>
  String(s)
    .toUpperCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/^#?\d+\s*/, "")
    .replace(/[^A-Z0-9\s]/g, "")
    .split(/\s+/)
    .filter((w) => w.length > 0 && !STOP_WORDS_GRUPO.has(w))
    .sort()
    .join(" ");

export async function importPriceTableHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const {
      industria,
      nomeTabela: rawNomeTabela,
      grupoDesconto,
      produtos,
      dataTabela,
      dataVencimento,
    } = req.body ?? {};
    const nomeTabela = String(rawNomeTabela || "")
      .trim()
      .substring(0, 60);

    if (
      !industria ||
      !nomeTabela ||
      !Array.isArray(produtos) ||
      produtos.length === 0
    ) {
      res.status(400).json({
        success: false,
        message:
          "Campos obrigatórios: industria, nomeTabela, produtos (array).",
      });
      return;
    }

    // 🔴 correção 4 — `Number(industria)` cru (V1) vira guarda amigável.
    const indId = parseIndustriaParam(industria);
    if (indId === null) {
      res.status(400).json({ success: false, message: MSG_INDUSTRIA_INVALIDA });
      return;
    }

    const today = dataTabela || new Date().toISOString().split("T")[0];

    // ── Query 1: lookups de grupos (fora da transação — só leitura) ─────────
    const [discRes, grpRes] = await Promise.all([
      db(req).query(`SELECT gde_id, gid, gde_nome FROM grupo_desc`),
      db(req).query(`SELECT gru_codigo, gru_nome FROM grupos`),
    ]);
    const discMap: Record<string, number> = {};
    for (const g of discRes.rows as any[]) {
      if (g.gid) discMap[String(g.gid).toUpperCase().trim()] = g.gde_id;
      if (g.gde_nome)
        discMap[String(g.gde_nome).toUpperCase().trim()] = g.gde_id;
      discMap[String(g.gde_id)] = g.gde_id;
    }
    const grpMap: Record<string, number> = {};
    for (const g of grpRes.rows as any[]) {
      if (g.gru_nome) {
        grpMap[ng(g.gru_nome)] = g.gru_codigo;
        grpMap[ngSem(g.gru_nome)] = g.gru_codigo;
      }
      if (g.gid) grpMap[ng(g.gid)] = g.gru_codigo;
      grpMap[String(g.gru_codigo)] = g.gru_codigo;
    }

    // ── Pré-processar produtos no JS (zero round-trips) ──────────────────────
    const processed: ProdProcessed[] = [];
    // 🔴 correção 2 — cada descarte por falta de código vira uma entrada
    // reportada, em vez de sumir mudo (`if (!nc) continue;` do V1).
    const ignorados: ItemIgnorado[] = [];

    for (let i = 0; i < produtos.length; i++) {
      const p: any = produtos[i];
      const rowIdx = Number.isFinite(p?.idx) ? Number(p.idx) : i + 1;
      const nc = normalizeCode(String(p?.codigo || ""));
      if (!nc) {
        ignorados.push({
          idx: rowIdx,
          codigo: String(p?.codigo ?? ""),
          motivo:
            "Código do produto ausente ou sem caracteres alfanuméricos aproveitáveis.",
        });
        continue;
      }
      const gDescVal =
        grupoDesconto && grupoDesconto !== "none"
          ? grupoDesconto
          : p.grupodesconto;
      // Segmento pode vir de "Marca / Linha" OU "Categoria" (campo morto no
      // V1 original que o backend ignorava — ambos alimentam a derivação).
      const linhaFlags = parseLinhaFlags(
        [p.linha, p.categoria].filter(Boolean).join(" "),
      );
      const useM = /^\s*USE\b\s*(.+)$/i.exec(String(p.precobruto ?? ""));
      const useRef = useM ? normalizeCode(useM[1]) : null;

      processed.push({
        idx: rowIdx,
        // Limites alinhados ao schema medido (2026-08-05): pro_codprod
        // varchar(25), pro_codigooriginal varchar(50), pro_nome varchar(100),
        // pro_linha varchar(50), pro_ncm varchar(10), pro_codbarras varchar(13).
        codigo: String(p.codigo || "").substring(0, 25),
        normalizedCode: nc,
        codigooriginal: p.codigooriginal
          ? String(p.codigooriginal).substring(0, 50)
          : null,
        nome: p.descricao ? String(p.descricao).substring(0, 100) : null,
        peso: safeFloatImport(p.peso),
        embalagem: safeIntImport(p.embalagem),
        grupoProd: p.grupo
          ? (grpMap[ng(p.grupo)] ?? grpMap[ngSem(p.grupo)] ?? null)
          : null,
        linha: p.linha ? String(p.linha).substring(0, 50) : null,
        ncm: p.ncm ? String(p.ncm).substring(0, 10) : null,
        aplicacao: p.aplicacao ? String(p.aplicacao).substring(0, 200) : null,
        codbarras: p.codbarras ? String(p.codbarras).substring(0, 13) : null,
        conversao: p.conversao ? String(p.conversao) : null,
        precobruto: safeFloatImport(p.precobruto) ?? 0,
        precopromo: safeFloatImport(p.precopromo),
        precoespecial: safeFloatImport(p.precoespecial),
        ipi: safeFloatImport(p.ipi),
        st: safeFloatImport(p.st),
        grupoDesc: gDescVal
          ? (discMap[String(gDescVal).toUpperCase().trim()] ??
            safeIntImport(gDescVal))
          : null,
        descontoadd: safeFloatImport(p.descontoadd),
        prepeso: safeFloatImport(p.prepeso),
        ciclo: p.ciclo === "L" || p.ciclo === "l" ? "L" : "C",
        origem: normOrigemImport(p.origem),
        linhaleve: safeBoolImport(p.linhaleve) ?? linhaFlags.linhaleve,
        linhapesada: safeBoolImport(p.linhapesada) ?? linhaFlags.linhapesada,
        linhaagricola:
          safeBoolImport(p.linhaagricola) ?? linhaFlags.linhaagricola,
        linhautilitarios:
          safeBoolImport(p.linhautilitarios) ?? linhaFlags.linhautilitarios,
        motocicletas: safeBoolImport(p.motocicletas) ?? linhaFlags.motocicletas,
        offroad: safeBoolImport(p.offroad) ?? linhaFlags.offroad,
        linhaamarela: safeBoolImport(p.linhaamarela) ?? linhaFlags.linhaamarela,
        useRef,
        inativo: false,
      });
    }

    if (processed.length === 0) {
      res.json({
        success: true,
        message: "Nenhum produto válido.",
        resumo: {
          total: produtos.length,
          produtosNovos: 0,
          produtosAtualizados: 0,
          erros: 0,
          detalhesErros: [],
          ignorados,
        },
      });
      return;
    }

    // ── Dedup por CÓDIGO EXATO repetido no arquivo (mantém a ÚLTIMA) ─────────
    // Diferente de COLISÃO (codprod diferente, mesmo normalizado — abaixo):
    // aqui é o MESMO codprod 2x no Excel, erro real de planilha.
    const codeKey = (c: string) => c.trim().toUpperCase();
    const exactGroups = new Map<string, ProdProcessed[]>();
    for (const p of processed) {
      const arr = exactGroups.get(codeKey(p.codigo)) ?? [];
      arr.push(p);
      exactGroups.set(codeKey(p.codigo), arr);
    }
    const duplicatas: DuplicateRow[] = [];
    const deduped: ProdProcessed[] = [];
    for (const arr of exactGroups.values()) {
      const mantido = arr[arr.length - 1];
      if (arr.length > 1) {
        duplicatas.push({
          codigo_normalizado: mantido.normalizedCode,
          total_ocorrencias: arr.length,
          ocorrencias: arr.map((o) => ({
            idx: o.idx,
            codigo: o.codigo,
            descricao: o.nome,
          })),
          mantido_idx: mantido.idx,
        });
      }
      deduped.push(mantido);
    }

    // Item marcado como suspenso/inativo no arquivo entra INATIVO
    // (pro_status=false): some do catálogo/pedidos/portal/IRIS, mas fica
    // rastreável e reativável.
    // ("SUSPENSÃO" é peça, não status — ver `inativo.ts`.)
    for (const item of deduped) {
      if (nomeIndicaInativo(item.nome ?? "")) item.inativo = true;
    }

    // ── Resolver "USE <código>" (equivalência de preço) ──────────────────────
    const byCode = new Map<string, ProdProcessed>();
    for (const pr of deduped) byCode.set(pr.normalizedCode, pr);
    const resolveLote = (
      code: string,
      seen: Set<string>,
    ): ProdProcessed | null => {
      if (!code || seen.has(code)) return null;
      seen.add(code);
      const tgt = byCode.get(code);
      if (!tgt) return null;
      return tgt.useRef ? resolveLote(tgt.useRef, seen) : tgt;
    };
    const herdarPreco = (
      item: ProdProcessed,
      s: {
        precobruto: number;
        precopromo: number | null;
        precoespecial: number | null;
        ipi: number | null;
        st: number | null;
      },
    ) => {
      item.precobruto = s.precobruto;
      item.precopromo = s.precopromo;
      item.precoespecial = s.precoespecial;
      item.ipi = s.ipi;
      item.st = s.st;
      item.useRef = null;
    };

    let useResolvidosLote = 0;
    let useResolvidosCatalogo = 0;
    let useOrfaos = 0;
    const pendentesUse: ProdProcessed[] = [];
    for (const item of deduped.filter((p) => p.useRef)) {
      const tgt = resolveLote(item.useRef!, new Set([item.normalizedCode]));
      if (tgt && !tgt.useRef) {
        herdarPreco(item, tgt);
        useResolvidosLote++;
      } else {
        pendentesUse.push(item);
      }
    }
    if (pendentesUse.length > 0) {
      const codes = [
        ...new Set(pendentesUse.map((i) => i.useRef!).filter(Boolean)),
      ];
      const catRes = await db(req).query(
        `SELECT pr.pro_codigonormalizado AS code,
                t.itab_precobruto, t.itab_precopromo, t.itab_precoespecial, t.itab_ipi, t.itab_st
           FROM cad_prod pr
           JOIN cad_tabelaspre t ON t.itab_idprod = pr.pro_id
          WHERE pr.pro_industria = $1
            AND COALESCE(t.itab_status, true) = true
            AND pr.pro_codigonormalizado = ANY($2::text[])`,
        [indId, codes],
      );
      const catMap = new Map<string, any>();
      for (const r of catRes.rows as any[])
        if (!catMap.has(r.code)) catMap.set(r.code, r);
      for (const item of pendentesUse) {
        const cr = catMap.get(item.useRef!);
        if (cr) {
          herdarPreco(item, {
            precobruto: Number.parseFloat(cr.itab_precobruto) || 0,
            precopromo:
              cr.itab_precopromo != null
                ? Number.parseFloat(cr.itab_precopromo)
                : null,
            precoespecial:
              cr.itab_precoespecial != null
                ? Number.parseFloat(cr.itab_precoespecial)
                : null,
            ipi: cr.itab_ipi != null ? Number.parseFloat(cr.itab_ipi) : null,
            st: cr.itab_st != null ? Number.parseFloat(cr.itab_st) : null,
          });
          useResolvidosCatalogo++;
        } else {
          item.inativo = true;
          useOrfaos++;
        }
      }
    }

    // ── Query 2: existentes por CÓDIGO EXATO (identidade — war-game 2026-07-25) ──
    // "Exato" = case/trim-insensitive, SEM stripar pontuação (normalizado é
    // usado só pra achar COLISÃO, nunca pra match de identidade).
    const allCodesExact = deduped.map((p) => codeKey(p.codigo));
    const existingRes = await db(req).query(
      `SELECT DISTINCT ON (upper(trim(pro_codprod)))
              pro_id, pro_codigonormalizado, upper(trim(pro_codprod)) AS match_code
         FROM cad_prod
        WHERE pro_industria = $1
          AND upper(trim(pro_codprod)) = ANY($2::text[])
        ORDER BY upper(trim(pro_codprod)), pro_id ASC`,
      [indId, allCodesExact],
    );
    const existingByCode = new Map<
      string,
      { proId: number; normalizado: string | null }
    >(
      (existingRes.rows as any[]).map((r) => [
        r.match_code as string,
        {
          proId: r.pro_id as number,
          normalizado: r.pro_codigonormalizado as string | null,
        },
      ]),
    );

    const updProdsExact = deduped.filter((p) =>
      existingByCode.has(codeKey(p.codigo)),
    );
    const newCandidates = deduped.filter(
      (p) => !existingByCode.has(codeKey(p.codigo)),
    );

    // ── Detectar COLISÃO DE NORMALIZADO (codprod diferente, mesmo normalizado) ──
    const byNorm = new Map<string, ProdProcessed[]>();
    for (const p of newCandidates) {
      const arr = byNorm.get(p.normalizedCode) ?? [];
      arr.push(p);
      byNorm.set(p.normalizedCode, arr);
    }
    const candNormCodes = [...byNorm.keys()];
    type ExistingCollisionRow = {
      proId: number;
      codprod: string;
      nome: string | null;
      preco: number | null;
    };
    const crossByNorm = new Map<string, ExistingCollisionRow[]>();
    if (candNormCodes.length > 0) {
      const crossRes = await db(req).query(
        `SELECT pr.pro_id, pr.pro_codprod, pr.pro_nome,
                regexp_replace(upper(pr.pro_codprod), '[^A-Z0-9]', '', 'g') AS calc_norm,
                tp.itab_precobruto
           FROM cad_prod pr
           LEFT JOIN LATERAL (
             SELECT itab_precobruto FROM cad_tabelaspre
              WHERE itab_idprod = pr.pro_id
              ORDER BY (itab_tabela = $3) DESC, COALESCE(itab_status, true) DESC, itab_datatabela DESC NULLS LAST
              LIMIT 1
           ) tp ON true
          WHERE pr.pro_industria = $1
            AND regexp_replace(upper(pr.pro_codprod), '[^A-Z0-9]', '', 'g') = ANY($2::text[])`,
        [indId, candNormCodes, nomeTabela],
      );
      for (const r of crossRes.rows as any[]) {
        const arr = crossByNorm.get(r.calc_norm) ?? [];
        arr.push({
          proId: r.pro_id,
          codprod: r.pro_codprod,
          nome: r.pro_nome,
          preco:
            r.itab_precobruto != null
              ? Number.parseFloat(r.itab_precobruto)
              : null,
        });
        crossByNorm.set(r.calc_norm, arr);
      }
    }

    // Autorização do rep, chaveada pela BASE NORMALIZADA (decisão do GRUPO,
    // não de um codprod isolado).
    const autorizacoesRaw = req.body?.autorizacoes;
    const autorizacoes: Record<string, "suffix" | "dedup"> =
      autorizacoesRaw && typeof autorizacoesRaw === "object"
        ? autorizacoesRaw
        : {};

    const colisoes: ColisaoRow[] = [];
    const finalNewProds: ProdProcessed[] = []; // INSERT em bloco (sem colisão)
    const suffixInserts: ProdProcessed[] = []; // ⚠️ ver bloqueio abaixo — TODO(DDL)
    const dedupMergeTargets: Array<{ item: ProdProcessed; proId: number }> = []; // merge no pro_id existente

    for (const [norm, newItems] of byNorm.entries()) {
      const existingRows = crossByNorm.get(norm) ?? [];
      const isColisao = newItems.length > 1 || existingRows.length > 0;
      if (!isColisao) {
        finalNewProds.push(newItems[0]);
        continue;
      }

      const decisao = autorizacoes[norm];
      if (decisao === "suffix") {
        // Produtos distintos, sufixo A..Z — ver bloqueio TODO(DDL) abaixo:
        // coletado aqui só pra DETECTAR o pedido antes de escrever qualquer
        // coisa; NENHUM destes é gravado por fn_upsert_produto nesta leva.
        for (const item of newItems) suffixInserts.push(item);
      } else if (decisao === "dedup") {
        // "É o mesmo produto": funde no produto já existente — vira update.
        if (existingRows.length > 0) {
          const alvo = existingRows[0];
          for (const item of newItems)
            dedupMergeTargets.push({ item, proId: alvo.proId });
        } else {
          finalNewProds.push(newItems[newItems.length - 1]);
        }
      } else {
        // Sem autorização: NÃO grava nada deste grupo — fica pendente em
        // colisoes[] pro rep decidir. O resto do import segue normal.
        const ref = existingRows[0] ?? null;
        if (ref) {
          for (const item of newItems) {
            colisoes.push({
              codprod_novo: item.codigo,
              codprod_existente: ref.codprod,
              descricao_nova: item.nome,
              descricao_existente: ref.nome,
              preco_novo: item.precobruto,
              preco_existente: ref.preco,
              base_normalizada: norm,
            });
          }
        } else {
          const [primeiro, ...resto] = newItems;
          for (const item of resto) {
            colisoes.push({
              codprod_novo: item.codigo,
              codprod_existente: primeiro.codigo,
              descricao_nova: item.nome,
              descricao_existente: primeiro.nome,
              preco_novo: item.precobruto,
              preco_existente: primeiro.precobruto,
              base_normalizada: norm,
            });
          }
        }
      }
    }

    // ════════════════════════════════════════════════════════════════════
    // TODO(DDL) — 🔴 ACHADO EXTRA (ver cabeçalho da função). `fn_upsert_produto`
    // neste banco NÃO tem `p_permite_sufixo` (medido: 21 parâmetros). O V1
    // chamaria a função com 22 argumentos pra gravar cada item autorizado
    // como 'suffix' — aqui isso quebraria com "function does not exist".
    // Em vez de deixar o Postgres estourar um 500 cru NO MEIO da transação
    // (o que gravaria os grupos SEM colisão pela metade), o bloqueio
    // acontece AQUI, ANTES de abrir qualquer transação — nada é gravado,
    // nem este grupo, nem o resto do lote. Corrigir de verdade exige recriar
    // `fn_upsert_produto` com o parâmetro extra — é DDL, decisão de Hamilton,
    // fora do escopo desta missão.
    // ════════════════════════════════════════════════════════════════════
    if (suffixInserts.length > 0) {
      const gruposBloqueados = suffixInserts.map((item) => ({
        codigo: item.codigo,
        descricao: item.nome,
        base_normalizada: item.normalizedCode,
      }));
      res.status(501).json({
        success: false,
        message:
          "Autorização por sufixo ('suffix') indisponível neste banco: " +
          "fn_upsert_produto aqui tem 21 parâmetros (medição 2026-08-05, " +
          "pg_get_function_identity_arguments) — sem p_permite_sufixo, que o " +
          "fluxo de colisão autorizada por sufixo do V1 exige. Nada foi " +
          "gravado (nem estes itens, nem o resto do lote). Peça a Hamilton " +
          "pra decidir: recriar a função com o parâmetro extra é DDL, fora " +
          "do escopo desta rota. Enquanto isso, reenvie estas colisões com " +
          "autorização 'dedup' (se forem o mesmo produto) ou deixe-as " +
          "pendentes (sem autorização) pra decidir depois.",
        colisoesSuffixBloqueadas: gruposBloqueados,
      });
      return;
    }

    // Updates "normais" (match exato) + os que vieram de 'dedup' (merge no
    // produto já existente) — mesmo UPDATE em bloco pros dois casos.
    const updPairs: Array<{ proId: number; item: ProdProcessed }> = [
      ...updProdsExact.map((p) => ({
        proId: existingByCode.get(codeKey(p.codigo))!.proId,
        item: p,
      })),
      ...dedupMergeTargets,
    ];

    const insertedMap = new Map<string, number>(); // normCode (INSERT em bloco) → pro_id

    const resultado = await withTransaction(async (client) => {
      // ── Query 3: bulk INSERT novos produtos (sem colisão) ──────────────────
      if (finalNewProds.length > 0) {
        const insRes = await client.query(
          `INSERT INTO cad_prod
             (pro_industria, pro_codprod, pro_codigonormalizado, pro_codigooriginal, pro_nome,
              pro_peso, pro_embalagem, pro_grupo, pro_linha, pro_ncm,
              pro_aplicacao, pro_codbarras, pro_conversao, pro_ciclo,
              pro_linhaleve, pro_linhapesada, pro_linhaagricola, pro_linhautilitarios,
              pro_motocicletas, pro_offroad, pro_linhaamarela, pro_origem, pro_status)
           SELECT
             unnest($1::int[]), unnest($2::text[]), unnest($3::text[]), unnest($4::text[]), unnest($5::text[]),
             unnest($6::float8[]), unnest($7::int[]), unnest($8::int[]), unnest($9::text[]),
             unnest($10::text[]), unnest($11::text[]), unnest($12::text[]), unnest($13::text[]),
             unnest($14::char[]),
             unnest($15::bool[]), unnest($16::bool[]), unnest($17::bool[]), unnest($18::bool[]),
             unnest($19::bool[]), unnest($20::bool[]), unnest($21::bool[]),
             unnest($22::text[]),
             unnest($23::bool[])
           ON CONFLICT DO NOTHING
           RETURNING pro_id, pro_codigonormalizado`,
          [
            finalNewProds.map(() => indId),
            finalNewProds.map((p) => p.codigo),
            finalNewProds.map((p) => p.normalizedCode),
            finalNewProds.map((p) => p.codigooriginal),
            finalNewProds.map((p) => p.nome),
            finalNewProds.map((p) => p.peso),
            finalNewProds.map((p) => p.embalagem),
            finalNewProds.map((p) => p.grupoProd),
            finalNewProds.map((p) => p.linha),
            finalNewProds.map((p) => p.ncm),
            finalNewProds.map((p) => p.aplicacao),
            finalNewProds.map((p) => p.codbarras),
            finalNewProds.map((p) => p.conversao),
            finalNewProds.map((p) => p.ciclo),
            finalNewProds.map((p) => p.linhaleve ?? false),
            finalNewProds.map((p) => p.linhapesada ?? false),
            finalNewProds.map((p) => p.linhaagricola ?? false),
            finalNewProds.map((p) => p.linhautilitarios ?? false),
            finalNewProds.map((p) => p.motocicletas ?? false),
            finalNewProds.map((p) => p.offroad ?? false),
            finalNewProds.map((p) => p.linhaamarela ?? false),
            finalNewProds.map((p) => p.origem),
            finalNewProds.map((p) => !p.inativo),
          ],
        );
        for (const r of insRes.rows as any[])
          insertedMap.set(r.pro_codigonormalizado, r.pro_id);
      }

      // Query 3b (colisões autorizadas com sufixo) INTENCIONALMENTE OMITIDA
      // nesta leva — ver TODO(DDL) acima. `suffixInserts` está SEMPRE vazio
      // neste ponto (o `return` acima já barrou o caso não-vazio).

      // ── Query 4: bulk UPDATE existentes (match exato + merges 'dedup') ─────
      if (updPairs.length > 0) {
        await client.query(
          `UPDATE cad_prod SET
             pro_codigonormalizado= CASE
               WHEN NOT EXISTS (
                 SELECT 1 FROM cad_prod x
                  WHERE x.pro_industria = cad_prod.pro_industria
                    AND x.pro_codigonormalizado = v.normcode
                    AND x.pro_id <> cad_prod.pro_id
               )
               THEN v.normcode ELSE pro_codigonormalizado END,
             pro_codigooriginal   = COALESCE(NULLIF(v.codigooriginal,''), pro_codigooriginal),
             pro_nome             = COALESCE(NULLIF(v.nome, ''),      pro_nome),
             pro_peso             = COALESCE(v.peso,                  pro_peso),
             pro_embalagem        = COALESCE(v.embalagem,             pro_embalagem),
             pro_grupo            = COALESCE(v.grupo,                 pro_grupo),
             pro_linha            = COALESCE(NULLIF(v.linha,''),      pro_linha),
             pro_ncm              = COALESCE(NULLIF(v.ncm,''),        pro_ncm),
             pro_aplicacao        = COALESCE(NULLIF(v.aplicacao,''),  pro_aplicacao),
             pro_codbarras        = COALESCE(NULLIF(v.codbarras,''),  pro_codbarras),
             pro_conversao        = COALESCE(NULLIF(v.conversao,''),  pro_conversao),
             pro_ciclo            = v.ciclo,
             pro_linhaleve        = COALESCE(v.linhaleve,        pro_linhaleve),
             pro_linhapesada      = COALESCE(v.linhapesada,      pro_linhapesada),
             pro_linhaagricola    = COALESCE(v.linhaagricola,    pro_linhaagricola),
             pro_linhautilitarios = COALESCE(v.linhautilitarios, pro_linhautilitarios),
             pro_motocicletas     = COALESCE(v.motocicletas,     pro_motocicletas),
             pro_offroad          = COALESCE(v.offroad,          pro_offroad),
             pro_linhaamarela     = COALESCE(v.linhaamarela,     pro_linhaamarela),
             pro_origem           = COALESCE(NULLIF(v.origem,''), pro_origem),
             pro_status           = CASE WHEN v.inativo THEN false ELSE pro_status END
           FROM (SELECT
             unnest($1::int[])    AS pro_id,
             unnest($2::text[])   AS normcode,
             unnest($3::text[])   AS codigooriginal,
             unnest($4::text[])   AS nome,
             unnest($5::float8[]) AS peso,
             unnest($6::int[])    AS embalagem,
             unnest($7::int[])    AS grupo,
             unnest($8::text[])   AS linha,
             unnest($9::text[])   AS ncm,
             unnest($10::text[])  AS aplicacao,
             unnest($11::text[])  AS codbarras,
             unnest($12::text[])  AS conversao,
             unnest($13::char[])  AS ciclo,
             unnest($14::bool[])  AS linhaleve,
             unnest($15::bool[])  AS linhapesada,
             unnest($16::bool[])  AS linhaagricola,
             unnest($17::bool[])  AS linhautilitarios,
             unnest($18::bool[])  AS motocicletas,
             unnest($19::bool[])  AS offroad,
             unnest($20::bool[])  AS linhaamarela,
             unnest($21::text[])  AS origem,
             unnest($22::bool[])  AS inativo
           ) AS v
           WHERE cad_prod.pro_id = v.pro_id`,
          [
            updPairs.map((p) => p.proId),
            updPairs.map((p) => p.item.normalizedCode),
            updPairs.map((p) => p.item.codigooriginal),
            updPairs.map((p) => p.item.nome),
            updPairs.map((p) => p.item.peso),
            updPairs.map((p) => p.item.embalagem),
            updPairs.map((p) => p.item.grupoProd),
            updPairs.map((p) => p.item.linha),
            updPairs.map((p) => p.item.ncm),
            updPairs.map((p) => p.item.aplicacao),
            updPairs.map((p) => p.item.codbarras),
            updPairs.map((p) => p.item.conversao),
            updPairs.map((p) => p.item.ciclo),
            updPairs.map((p) => p.item.linhaleve),
            updPairs.map((p) => p.item.linhapesada),
            updPairs.map((p) => p.item.linhaagricola),
            updPairs.map((p) => p.item.linhautilitarios),
            updPairs.map((p) => p.item.motocicletas),
            updPairs.map((p) => p.item.offroad),
            updPairs.map((p) => p.item.linhaamarela),
            updPairs.map((p) => p.item.origem ?? ""),
            updPairs.map((p) => p.item.inativo),
          ],
        );
      }

      // Mapa completo pro_id por item — INSERT em bloco + UPDATE em bloco
      // (incl. merges 'dedup'). Colisões SEM autorização não entram aqui.
      const prodsWithId: Array<ProdProcessed & { proId: number }> = [];
      for (const p of finalNewProds) {
        const proId = insertedMap.get(p.normalizedCode);
        if (proId != null) prodsWithId.push({ ...p, proId });
      }
      for (const { proId, item } of updPairs)
        prodsWithId.push({ ...item, proId });

      // Dedup por proId — ON CONFLICT DO UPDATE falharia se o mesmo id
      // aparecesse 2x no lote de preços.
      const seenIds = new Set<number>();
      const dedupedProds = prodsWithId.filter((p) => {
        if (seenIds.has(p.proId)) return false;
        seenIds.add(p.proId);
        return true;
      });

      // ── Query 5: bulk UPSERT preços ──────────────────────────────────────
      if (dedupedProds.length > 0) {
        const params = [
          dedupedProds.map((p) => p.proId),
          indId,
          nomeTabela,
          dedupedProds.map((p) => p.precobruto),
          dedupedProds.map((p) => p.precopromo),
          dedupedProds.map((p) => p.precoespecial),
          dedupedProds.map((p) => p.ipi),
          dedupedProds.map((p) => p.st),
          dedupedProds.map((p) => p.grupoDesc),
          dedupedProds.map((p) => p.descontoadd),
          today,
          dataVencimento || null,
          dedupedProds.map((p) => p.prepeso),
        ];
        await client.query(
          `INSERT INTO cad_tabelaspre
             (itab_idprod, itab_idindustria, itab_industria, itab_tabela,
              itab_precobruto, itab_precopromo, itab_precoespecial,
              itab_ipi, itab_st, itab_grupodesconto, itab_descontoadd,
              itab_datatabela, itab_datavencimento, itab_prepeso, itab_status)
           SELECT
             unnest($1::int[]), $2, $2, $3,
             unnest($4::float8[]), unnest($5::float8[]), unnest($6::float8[]),
             unnest($7::float8[]), unnest($8::float8[]), unnest($9::int[]),
             unnest($10::float8[]), $11, $12,
             unnest($13::float8[]), true
           -- ════════════════════════════════════════════════════════════════
           -- 🔴 correção 6 do módulo (spec price-tables) / item 6 do Rito —
           -- NÃO "CONSERTAR". Lei "EM BRANCO PRESERVA" (CLAUDE.md, Hamilton
           -- 2026-07-05, regra 6): preço 0/vazio na planilha significa "não
           -- informado" e PRESERVA o valor já gravado. Zerar de verdade é a
           -- ação EXPLÍCITA do PUT /clear-preco (leva 1) — os dois
           -- comportamentos são A MESMA regra vista de dois lados.
           -- ════════════════════════════════════════════════════════════════
           ON CONFLICT (itab_idprod, itab_tabela) DO UPDATE SET
             itab_precobruto    = COALESCE(NULLIF(EXCLUDED.itab_precobruto,    0), cad_tabelaspre.itab_precobruto),
             itab_precopromo    = COALESCE(NULLIF(EXCLUDED.itab_precopromo,    0), cad_tabelaspre.itab_precopromo),
             itab_precoespecial = COALESCE(NULLIF(EXCLUDED.itab_precoespecial, 0), cad_tabelaspre.itab_precoespecial),
             itab_ipi           = COALESCE(NULLIF(EXCLUDED.itab_ipi,           0), cad_tabelaspre.itab_ipi),
             itab_st            = COALESCE(NULLIF(EXCLUDED.itab_st,            0), cad_tabelaspre.itab_st),
             itab_grupodesconto = COALESCE(EXCLUDED.itab_grupodesconto, cad_tabelaspre.itab_grupodesconto),
             itab_descontoadd   = COALESCE(EXCLUDED.itab_descontoadd,   cad_tabelaspre.itab_descontoadd),
             itab_datatabela    = COALESCE(EXCLUDED.itab_datatabela,    cad_tabelaspre.itab_datatabela),
             itab_datavencimento= COALESCE(EXCLUDED.itab_datavencimento,cad_tabelaspre.itab_datavencimento),
             itab_prepeso       = COALESCE(EXCLUDED.itab_prepeso,       cad_tabelaspre.itab_prepeso),
             itab_status        = true`,
          params,
        );
      }

      return { produtosAtualizados: updPairs.length };
    });

    res.json({
      success: true,
      message: "Importação concluída.",
      resumo: {
        total: processed.length,
        produtosNovos: insertedMap.size,
        produtosAtualizados: resultado.produtosAtualizados,
        erros: 0,
        detalhesErros: [],
        duplicatas,
        // Colisões pendentes de autorização — nada foi gravado pra elas.
        // Reenviar com `autorizacoes: { [base_normalizada]: 'dedup' }`
        // ('suffix' está bloqueado nesta leva — ver TODO(DDL) acima).
        colisoes,
        useResolvidosLote,
        useResolvidosCatalogo,
        useOrfaosInativados: useOrfaos,
        // 🔴 correção 2 — linhas descartadas por falta de código, agora
        // reportadas em vez de sumirem mudas.
        ignorados,
      },
    });
  } catch (error: any) {
    const det = error.detail ? ` | detail=${error.detail}` : "";
    const col = error.column ? ` | col=${error.column}` : "";
    const tbl = error.table ? ` | table=${error.table}` : "";
    const code = error.code ? ` | code=${error.code}` : "";
    console.error(
      `❌ [PRICE-TABLES] import: ${error.message}${det}${col}${tbl}${code}`,
    );
    res.status(500).json({
      success: false,
      message: error.message,
      detail: error.detail || null,
    });
  }
}

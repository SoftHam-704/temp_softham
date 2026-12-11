import { NextFunction, Request, Response } from "express";
import { db } from "../../shared/db";
import { withTransaction } from "../../config/db";
import { buildIndustryScope } from "../../shared/orderScope";
import { temAcessoIndustria } from "../../shared/scope";
import { escopoDoRequest } from "../../shared/carteira";
import { parseIdPositivo, parseIndustriaParam } from "../../shared/idsPg";
import { isConstraintViolation } from "../../shared/pgErrors";
import { clausulaGrupoProduto } from "../../shared/grupoProdutoSql";
import {
  resolverPrecoFinal,
  montarPoliticaDeCliInd,
  type PoliticaCliente,
} from "../../shared/precoResolver";

/**
 * `products` (Produtos/Tabela de Preços) — porte dos 9 endpoints do V1
 * (`RepOne/backend/src/modules/products/products.controller.ts`). Mesmo
 * estilo/shape de resposta dos módulos `suppliers`/`sellers` desta fase.
 *
 * ══════════════════════════════════════════════════════════════════════════
 * 🔴 A IDENTIDADE — `pro_codprod` é NEGÓCIO, `pro_id` é chave TÉCNICA,
 * `pro_codigonormalizado` é APENAS ajuda de busca (Hamilton, 2026-08-04).
 * ══════════════════════════════════════════════════════════════════════════
 * `101.001`, `10.1001` e `1010.01` normalizam igual e são peças DIFERENTES
 * (353 grupos de colisão medidos em produção, 5 tenants). Por isso:
 *   - JOIN/upsert/dedup usam SEMPRE `pro_id` (técnica) ou `pro_codprod`
 *     (negócio) — `pro_codigonormalizado` só aparece em cláusula `LIKE` de
 *     busca (ver `getProductsWithPricesHandler`/`searchClause`), nunca em
 *     `WHERE ... = `, `ON CONFLICT` ou comparação de igualdade.
 *   - A garantia real mora no BANCO: `uq_cad_prod_industria_codprod`
 *     (UNIQUE em `pro_industria, btrim(pro_codprod)`, medido no lab
 *     2026-08-05) — a UNIQUE do normalizado foi dropada. Este arquivo não
 *     reimplementa a regra, só respeita ela.
 *
 * ══════════════════════════════════════════════════════════════════════════
 * 🔴 CHAMAR AS FUNÇÕES DO BANCO — não reescrever
 * ══════════════════════════════════════════════════════════════════════════
 * `fn_upsert_produto` (21 args), `fn_upsert_preco` (13 args) e
 * `fn_listar_tabelas_industria` (1 arg) SÃO a regra de negócio — inclusive a
 * normalização do código. Assinaturas medidas no lab (2026-08-05, `pg_proc`),
 * batem com os call-sites do V1. Mover essa lógica pra TypeScript é
 * pendência do schema greenfield, não desta missão.
 *
 * As correções do Rito (estranheza do V1 não entra sem ajuste) estão
 * marcadas 🔴 R-1..R-8 nos pontos onde se aplicam — ver cada handler.
 */

// ─────────────────────────────────────────────────────────────────────────
// Constantes e helpers de validação — mesma disciplina de
// `auxiliary.controller.ts` (CIDADES_LIMIT_MAX) e `shared/idsPg.ts`.
// ─────────────────────────────────────────────────────────────────────────

const PRODUCTS_LIMIT_DEFAULT = 700; // default do V1, mantido

/**
 * 🔴 R-3 — teto do `LIMIT` em `GET /products/:industria`.
 * O V1 fazia `Math.min(limit, 5000)` — corte SILENCIOSO. Medição no lab
 * (2026-08-05, `cad_tabelaspre` agrupado por indústria+tabela): a tabela
 * mais carregada tem **5.071 linhas** (indústria 18, "RIO") — o teto de 5000
 * do V1 já cortava essa tabela em produção, sem avisar ninguém. Mesma
 * disciplina de `CIDADES_LIMIT_MAX`: o teto cobre o uso real medido, e pedir
 * acima dele vira **400 explícito** — nunca corte mudo ("veio tudo" quando
 * não veio).
 */
const PRODUCTS_LIMIT_MAX = 6000;

/** CST/SEFAZ (`pro_origem`) — exatamente 1 caractere, '0'..'8'. */
const ORIGEM_REGEX = /^[0-8]$/;

/**
 * 🔴 R-5 (spec da missão) — "pro_origem aceita '01' porque só testa faixa
 * '0'..'8' como string". Medição (2026-08-05): a regex do V1 JÁ tem âncoras
 * (`/^[0-8]$/`, `RepOne/backend/src/modules/products/products.controller.ts:307`)
 * e portanto REJEITA `'01'` (2 caracteres não casam com `^...$` de 1 char) —
 * o defeito descrito na spec não reproduz no código atual (recon pode ter
 * lido versão anterior, ou a correção já foi aplicada rio abaixo). PORTO a
 * MESMA validação estrita aqui (é o que a spec pede como resultado final) e
 * REPORTO a divergência — não decidido por conta própria, é fato medido.
 */
function normalizarOrigem(origem: unknown): string | null {
  if (typeof origem !== "string") return null;
  const trimmed = origem.trim();
  return ORIGEM_REGEX.test(trimmed) ? trimmed : null;
}

// 🔴 R-4 — `parseInt(String(industria))` sem guarda em `cleanInd` (V1).
// `parseIndustriaParam` (fallback legado "id:nome" + `parseIdPositivo`) mora
// em `shared/idsPg.ts` desde 2026-08-05 (missão `price-tables`, que reusa o
// mesmo parâmetro em quase toda rota — 2ª ocorrência, extraída pra shared/).

function safeInt(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = Number.parseInt(String(v), 10);
  return Number.isNaN(n) ? null : n;
}

function safeFloat(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = Number.parseFloat(String(v).replace(",", "."));
  return Number.isNaN(n) ? null : n;
}

/**
 * ⚠️ 🔴 item 6 do Rito (spec da missão) — semântica INVERTIDA entre PREÇO e
 * IMPOSTO em `POST /products/save`, PORTE FIEL (não corrigido por conta
 * própria — pode ser regra de negócio deliberada, decisão fica com
 * Hamilton):
 *   - PREÇO (bruto/promo/especial): campo vazio → grava **0** ("zera a
 *     promoção" — o REP apagou o campo porque a promoção acabou).
 *   - IMPOSTO/EXTRA (ipi/st/grupodesconto/descontoadd/prepeso): campo vazio
 *     → grava **null**, ou seja PRESERVA o valor já gravado (o REP editou só
 *     o preço e não tocou no IPI).
 * Isso CONTRARIA a lei "EM BRANCO PRESERVA" (CLAUDE.md) pro campo PREÇO —
 * mantido porque já foi corrigido intencionalmente uma vez no V1 (comentário
 * original: "Antes tudo era `?? 0` e apagava IPI quando ajustava preço...
 * Depois tudo virou safeFloat → null e o usuário não conseguia mais zerar
 * promoção" — os dois lados já foram tentados e abandonados). REPORTAR pra
 * Hamilton, não mudar aqui.
 */
function precoOuZero(v: unknown): number {
  if (v === null || v === undefined || v === "") return 0;
  const n = Number.parseFloat(String(v).replace(",", "."));
  return Number.isNaN(n) ? 0 : n;
}

/**
 * Carrega os 2 mapas de desconto por grupo — porte fiel de
 * `carregarDescontosPorGrupo` (`RepOne/backend/src/shared/utils/preco-resolver.ts:249-294`),
 * a carga que alimenta as Prio 1/2 do `precoResolver.ts` (V2). Chamada uma
 * vez por `GET /prices-for-order`.
 *   Prio 1 — `cli_descpro` (carteira do cliente×indústria, colunas cli_desc1..9).
 *   Prio 2 — `grupo_desc` (global do tenant, colunas gde_desc1..9 — nome de
 *            coluna diferente de `cli_descpro`, confirmado no módulo
 *            `grupo-desc` desta fase).
 */
async function carregarDescontosPorGrupo(
  conexao: ReturnType<typeof db>,
  cliCodigo: number,
  forCodigo: number,
): Promise<{
  descontosPorGrupoCliente: Record<number, number[]>;
  descontosPorGrupoTabela: Record<number, number[]>;
}> {
  const cliRes = await conexao.query(
    `SELECT cli_grupo,
            COALESCE(cli_desc1,0) AS d1, COALESCE(cli_desc2,0) AS d2,
            COALESCE(cli_desc3,0) AS d3, COALESCE(cli_desc4,0) AS d4,
            COALESCE(cli_desc5,0) AS d5, COALESCE(cli_desc6,0) AS d6,
            COALESCE(cli_desc7,0) AS d7, COALESCE(cli_desc8,0) AS d8,
            COALESCE(cli_desc9,0) AS d9
     FROM cli_descpro
     WHERE cli_codigo = $1 AND cli_forcodigo = $2`,
    [cliCodigo, forCodigo],
  );
  const descontosPorGrupoCliente: Record<number, number[]> = {};
  for (const r of cliRes.rows as Record<string, unknown>[]) {
    descontosPorGrupoCliente[Number(r.cli_grupo)] = [
      r.d1,
      r.d2,
      r.d3,
      r.d4,
      r.d5,
      r.d6,
      r.d7,
      r.d8,
      r.d9,
    ].map((d) => Number(d) || 0);
  }

  const tabRes = await conexao.query(
    `SELECT gde_id,
            COALESCE(gde_desc1,0) AS d1, COALESCE(gde_desc2,0) AS d2,
            COALESCE(gde_desc3,0) AS d3, COALESCE(gde_desc4,0) AS d4,
            COALESCE(gde_desc5,0) AS d5, COALESCE(gde_desc6,0) AS d6,
            COALESCE(gde_desc7,0) AS d7, COALESCE(gde_desc8,0) AS d8,
            COALESCE(gde_desc9,0) AS d9
     FROM grupo_desc`,
  );
  const descontosPorGrupoTabela: Record<number, number[]> = {};
  for (const r of tabRes.rows as Record<string, unknown>[]) {
    descontosPorGrupoTabela[Number(r.gde_id)] = [
      r.d1,
      r.d2,
      r.d3,
      r.d4,
      r.d5,
      r.d6,
      r.d7,
      r.d8,
      r.d9,
    ].map((d) => Number(d) || 0);
  }

  return { descontosPorGrupoCliente, descontosPorGrupoTabela };
}

// ─────────────────────────────────────────────────────────────────────────
// 🔴 R-1/R-2 — porteiro de sub-rota de PRODUTO. Mesma disciplina de
// `guardIndustriaNoEscopo` (`shared/industriaGuard.ts`), mas resolvendo o
// escopo a partir do PRODUTO (`cad_prod.pro_industria`) — usado nas duas
// sub-rotas de `:proId` que não tocam `cad_prod` na query de negócio
// (`purchase-history`, `sales-summary`: juntam só `itens_ped`/`pedidos`/
// `clientes`, sem coluna de indústria pra pendurar o filtro sem reescrever
// o JOIN). O V1 não checava NADA aqui (spec da missão, item 1). Montado como
// middleware no router — sub-rota nova nasce protegida. Responde 404 (não
// 403): quem não tem o produto na carteira não deve saber que ele existe.
// ─────────────────────────────────────────────────────────────────────────
export async function guardProdutoNoEscopo(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const proId = parseIdPositivo(req.params.proId);
    if (proId === null) {
      res.status(400).json({ success: false, message: "Produto inválido." });
      return;
    }

    const escopo = await escopoDoRequest(req, { administrativo: true });
    if (escopo.modo === "livre") {
      next();
      return;
    }
    if (escopo.modo === "vazio") {
      res
        .status(404)
        .json({ success: false, message: "Produto não encontrado." });
      return;
    }
    const venId = escopo.venId;

    const r = await db(req).query(
      `SELECT 1 FROM cad_prod p
       WHERE p.pro_id = $1
         AND (NOT EXISTS (SELECT 1 FROM vendedor_ind WHERE vin_codigo = $2)
              OR p.pro_industria IN (SELECT vin_industria FROM vendedor_ind WHERE vin_codigo = $2)) LIMIT 1`,
      [proId, venId],
    );
    if (r.rowCount === 0) {
      res
        .status(404)
        .json({ success: false, message: "Produto não encontrado." });
      return;
    }
    next();
  } catch (error: any) {
    console.error("❌ [GUARD produto]:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

// ─── GET /products/tables/:industria ───────────────────────────────────────
export async function getPriceTablesHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const cleanId = parseIndustriaParam(req.params.industria);
    if (cleanId === null) {
      res.json({ success: true, data: [] });
      return;
    }

    // Já filtrava no V1 (spec: "Só /catalog e /tables filtram") — porte pro
    // house helper `temAcessoIndustria` (`shared/scope.ts`), mesmo
    // comportamento (fora da carteira → lista vazia, não erro).
    if (
      !(await temAcessoIndustria(
        req.user?.userId,
        req.user?.role,
        cleanId,
        req,
      ))
    ) {
      res.json({ success: true, data: [] });
      return;
    }

    // 🔴 item 7 do Rito — `SELECT *` vem de FUNÇÃO, não de tabela (mantido,
    // igual V1). Colunas devolvidas por `fn_listar_tabelas_industria`
    // (medido no lab, `pg_proc`, 2026-08-05): itab_idindustria (integer),
    // itab_tabela (text), itab_datatabela (date), itab_datavencimento (date),
    // itab_status (boolean), total_produtos (bigint).
    const result = await db(req).query(
      `SELECT * FROM fn_listar_tabelas_industria($1) ORDER BY 1`,
      [cleanId],
    );
    res.json({ success: true, data: result.rows });
  } catch (error: any) {
    console.error("❌ [PRODUCTS] tables:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

// ─── GET /products/catalog/:industria ──────────────────────────────────────
export async function getCatalogHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const cleanId = parseIndustriaParam(req.params.industria);
    if (cleanId === null) {
      res.json({ success: true, data: [] });
      return;
    }

    const params: unknown[] = [cleanId];
    const scope = await buildIndustryScope(req, "pro_industria", params);

    const result = await db(req).query(
      `
      SELECT
        pro_id, pro_codprod, pro_nome, pro_ncm, pro_peso,
        pro_embalagem, pro_grupo, pro_aplicacao, pro_codbarras,
        pro_status, pro_linhaleve, pro_linhapesada, pro_linhaagricola,
        pro_linhautilitarios, pro_motocicletas, pro_offroad, pro_linhaamarela,
        pro_origem, pro_codigonormalizado, pro_conversao, pro_ciclo
      FROM cad_prod
      WHERE pro_industria = $1 ${scope.clause}
      ORDER BY pro_codprod
    `,
      scope.params,
    );

    res.json({ success: true, data: result.rows });
  } catch (error: any) {
    console.error("❌ [PRODUCTS] catalog:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

// ─── GET /products/detail/:proId?tabela= ───────────────────────────────────
export async function getProductDetailHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const proId = parseIdPositivo(req.params.proId);
    if (proId === null) {
      res.status(400).json({ success: false, message: "Produto inválido." });
      return;
    }
    const tabela = req.query.tabela ? String(req.query.tabela) : "";

    // 🔴 R-1 (spec item 1) — escopo por carteira. O V1 não checava NADA
    // aqui: qualquer autenticado abria a ficha de produto de indústria
    // alheia direto pelo `pro_id` na URL.
    const params: unknown[] = [proId, tabela];
    const scope = await buildIndustryScope(req, "p.pro_industria", params);

    const result = await db(req).query(
      `
      SELECT
        p.pro_id, p.pro_industria, p.pro_codprod, p.pro_codigooriginal,
        p.pro_codbarras, p.pro_conversao, p.pro_nome, p.pro_ncm,
        p.pro_grupo, p.pro_embalagem, p.pro_peso, p.pro_aplicacao,
        p.pro_linhaleve, p.pro_linhapesada, p.pro_linhaagricola,
        p.pro_linhautilitarios, p.pro_motocicletas, p.pro_offroad,
        p.pro_codigonormalizado, p.pro_setor, p.pro_linha, p.pro_ciclo,
        p.pro_origem,
        t.itab_idprod, t.itab_tabela, t.itab_idindustria,
        t.itab_precobruto, t.itab_precopromo, t.itab_precoespecial,
        t.itab_ipi, t.itab_st, t.itab_descontoadd,
        t.itab_grupodesconto, t.itab_prepeso,
        t.itab_datatabela, t.itab_datavencimento, t.itab_status
      FROM cad_prod p
      LEFT JOIN cad_tabelaspre t ON t.itab_idprod = p.pro_id AND t.itab_tabela = $2
      WHERE p.pro_id = $1 ${scope.clause}
    `,
      scope.params,
    );

    if (!result.rows.length) {
      res
        .status(404)
        .json({ success: false, message: "Produto não encontrado." });
      return;
    }
    res.json({ success: true, data: result.rows[0] });
  } catch (error: any) {
    console.error("❌ [PRODUCTS] detail:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

// ─── GET /products/prices-for-order?industria=&tabela=&cliente= ───────────
// O RESOLVER ÚNICO plugado (`shared/precoResolver.ts`) — coração desta
// rodada. Retorna preço já resolvido (líquido, bruto e com imposto) + o
// `motivo` da decisão: o FRONT MOSTRA, nunca recalcula.
export async function getPricesForOrderHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const industria = parseIdPositivo(req.query.industria) ?? 0;
    const tabela = String(req.query.tabela || "").trim();
    const clienteParam = req.query.cliente ? String(req.query.cliente) : "";
    const cliente = clienteParam ? (parseIdPositivo(clienteParam) ?? 0) : 0;

    if (!industria || !tabela) {
      res.json({ success: true, data: [] });
      return;
    }

    // 🔴 escopo por carteira — ACHADO EXTRA do Rito, além dos 5 enumerados na
    // spec da missão: o V1 não filtrava NADA aqui (`industria` livre na
    // query). Mesma disciplina de `getPriceTablesHandler` (fora da carteira
    // → lista vazia, não erro — este endpoint já tinha esse contrato pra
    // industria/tabela ausentes). `temAcessoIndustria` (`shared/scope.ts`).
    if (
      !(await temAcessoIndustria(
        req.user?.userId,
        req.user?.role,
        industria,
        req,
      ))
    ) {
      res.json({ success: true, data: [] });
      return;
    }

    let effectiveTabela = tabela;
    let politica: PoliticaCliente = {
      canal: "varejo",
      descontos: new Array(11).fill(0),
    };
    let descontosPorGrupoCliente: Record<number, number[]> = {};
    let descontosPorGrupoTabela: Record<number, number[]> = {};

    if (cliente > 0) {
      const cliRes = await db(req).query(
        `SELECT cli_tabela, cli_canal,
                cli_desc1, cli_desc2, cli_desc3, cli_desc4, cli_desc5,
                cli_desc6, cli_desc7, cli_desc8, cli_desc9, cli_desc10, cli_desc11
         FROM cli_ind WHERE cli_codigo = $1 AND cli_forcodigo = $2 LIMIT 1`,
        [cliente, industria],
      );
      if (cliRes.rows.length > 0) {
        const row = cliRes.rows[0] as Record<string, unknown>;
        if (row.cli_tabela && String(row.cli_tabela).trim()) {
          effectiveTabela = String(row.cli_tabela).trim();
        }
        politica = montarPoliticaDeCliInd(row);
      }
      const maps = await carregarDescontosPorGrupo(db(req), cliente, industria);
      descontosPorGrupoCliente = maps.descontosPorGrupoCliente;
      descontosPorGrupoTabela = maps.descontosPorGrupoTabela;
    }
    politica.descontosPorGrupoCliente = descontosPorGrupoCliente;
    politica.descontosPorGrupoTabela = descontosPorGrupoTabela;

    // 🔴 `usaMenorPreco` ← `fornecedores.for_usa_menor_preco` DAQUELA
    // indústria. O V1 NÃO passa isso aqui — a política do menor preço vive
    // só no frontend dele (`ItemsSection.tsx:530-568`). No V2 ela entra
    // como opção do resolver — é a unificação que justifica esta rodada.
    const forRes = await db(req).query(
      `SELECT for_usa_menor_preco FROM fornecedores WHERE for_codigo = $1`,
      [industria],
    );
    const usaMenorPreco = forRes.rows[0]?.for_usa_menor_preco === true;

    const result = await db(req).query(
      `SELECT p.pro_codprod,
              p.pro_grupo,
              t.itab_grupodesconto,
              COALESCE(t.itab_precobruto,    0) AS preco_bruto,
              COALESCE(t.itab_precopromo,    0) AS preco_promo,
              COALESCE(t.itab_precoespecial, 0) AS preco_especial,
              COALESCE(t.itab_ipi, 0) AS ipi,
              COALESCE(t.itab_st,  0) AS st
       FROM cad_tabelaspre t
       JOIN cad_prod p ON p.pro_id = t.itab_idprod
       WHERE t.itab_idindustria = $1
         AND TRIM(t.itab_tabela) = TRIM($2)
         AND COALESCE(t.itab_status, true) = true
         AND (COALESCE(t.itab_precobruto, 0) > 0
              OR COALESCE(t.itab_precopromo, 0) > 0
              OR COALESCE(t.itab_precoespecial, 0) > 0)`,
      [industria, effectiveTabela],
    );

    const data = result.rows.map((row: any) => {
      const r = resolverPrecoFinal(
        {
          precoBruto: Number.parseFloat(row.preco_bruto) || 0,
          precoPromo: Number.parseFloat(row.preco_promo) || 0,
          precoEspecial: Number.parseFloat(row.preco_especial) || 0,
        },
        politica,
        { proGrupo: row.pro_grupo, itabGrupoDesconto: row.itab_grupodesconto },
        undefined,
        { usaMenorPreco },
      );
      // 3 preços: bruto (tabela), líquido (resolvido) e com impostos —
      // `preco_com_imposto = preco × (1 + IPI/100) × (1 + ST/100)`.
      const ipi = Number.parseFloat(row.ipi) || 0;
      const st = Number.parseFloat(row.st) || 0;
      const precoComImposto =
        Math.round(r.preco * (1 + ipi / 100) * (1 + st / 100) * 100) / 100;
      return {
        pro_codprod: String(row.pro_codprod),
        preco: r.preco,
        preco_bruto: Number.parseFloat(row.preco_bruto) || 0,
        preco_com_imposto: precoComImposto,
        // 🔴 novo no V2 — o resolver devolve a explicação; o front MOSTRA,
        // nunca recalcula (lei do `precoResolver.ts`).
        motivo: r.motivo,
      };
    });

    const descontosAtivos = (politica.descontos || []).filter((d) => d > 0);
    const tabelaExclusiva = effectiveTabela !== tabela;

    res.json({
      success: true,
      data,
      meta: {
        tabela_usada: effectiveTabela,
        tem_politica: tabelaExclusiva || descontosAtivos.length > 0,
        tabela_exclusiva: tabelaExclusiva,
        descontos_aplicados: descontosAtivos,
        usa_menor_preco: usaMenorPreco,
      },
    });
  } catch (error: any) {
    console.error("❌ [PRODUCTS] prices-for-order:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

// ─── GET /products/:industria?tabela=&q=&limit=&offset= ───────────────────
export async function getProductsWithPricesHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const cleanId = parseIndustriaParam(req.params.industria);
    if (cleanId === null) {
      res.json({ success: true, data: [], total: 0 });
      return;
    }
    const tabela = req.query.tabela ? String(req.query.tabela) : "";
    const q = req.query.q ? `%${String(req.query.q).toLowerCase()}%` : null;

    if (!tabela) {
      res.json({ success: true, data: [], total: 0 });
      return;
    }

    // 🔴 R-3 — corte silencioso do `limit`. O V1 fazia
    // `Math.min(parseInt(limit)||700, 5000)` — cap MUDO. Aqui, pedir acima
    // do teto vira 400 explícito (ver `PRODUCTS_LIMIT_MAX` no topo do
    // arquivo pra medição).
    let limit = Number.parseInt(String(req.query.limit ?? ""), 10);
    if (!Number.isFinite(limit) || limit <= 0) limit = PRODUCTS_LIMIT_DEFAULT;
    if (limit > PRODUCTS_LIMIT_MAX) {
      res.status(400).json({
        success: false,
        message: `Limite máximo de produtos por consulta é ${PRODUCTS_LIMIT_MAX}.`,
      });
      return;
    }
    const offset = Math.max(
      Number.parseInt(String(req.query.offset ?? "0"), 10) || 0,
      0,
    );

    // 🔴 R-1 (spec item 1) — escopo por carteira. O V1 filtrava só por
    // indústria+tabela, sem checar se a indústria pertence à carteira do REP.
    const params: unknown[] = [cleanId, tabela];
    const scope = await buildIndustryScope(req, "t.itab_idindustria", params);

    // `?grupo=` (vazio / número / 'sem') — MESMA cláusula das ações em massa da
    // Tabela de Preços (`shared/grupoProdutoSql.ts`): o que a tela lista é o que
    // a ação atinge.
    const grupoClause = clausulaGrupoProduto(
      req.query.grupo != null ? String(req.query.grupo) : "",
      scope.params,
      "t.itab_idprod",
    );

    let searchClause = "";
    if (q) {
      scope.params.push(q);
      // 🔴 lei da identidade — `pro_codigonormalizado` entra SÓ aqui, num
      // `LIKE` de busca. Nunca em `=`, `ON CONFLICT` ou JOIN.
      // 🔴 `pro_conversao` (pedido do Hamilton no V1, 18/08/2026): em autopeça guarda o código
      // CONCORRENTE do mesmo item, e o REP costuma receber do cliente o código do concorrente.
      // Sem ela na busca o produto EXISTE e parece não existir. É texto livre com VÁRIOS códigos
      // (vírgula/barra, até 1.211 chars no V1) — por isso LIKE no meio do texto, nunca `=`.
      searchClause = ` AND (LOWER(p.pro_codprod) LIKE $${scope.params.length}
              OR LOWER(p.pro_nome)   LIKE $${scope.params.length}
              OR LOWER(COALESCE(p.pro_codigonormalizado,'')) LIKE $${scope.params.length}
              OR LOWER(COALESCE(p.pro_conversao,'')) LIKE $${scope.params.length})`;
    }
    scope.params.push(limit, offset);
    const pLimit = scope.params.length - 1;
    const pOffset = scope.params.length;

    const result = await db(req).query(
      `
      SELECT
        t.itab_idprod,
        p.pro_id,
        p.pro_codprod,
        p.pro_nome,
        p.pro_grupo,
        p.pro_embalagem,
        p.pro_peso,
        p.pro_codigonormalizado,
        p.pro_conversao,
        p.pro_ciclo,
        t.itab_precobruto,
        t.itab_precopromo,
        t.itab_precoespecial,
        t.itab_ipi,
        t.itab_st,
        t.itab_descontoadd,
        t.itab_grupodesconto,
        t.itab_prepeso,
        t.itab_tabela,
        t.itab_datatabela,
        t.itab_status,
        COUNT(*) OVER() AS total_count
      FROM cad_tabelaspre t
      INNER JOIN cad_prod p ON p.pro_id = t.itab_idprod
      WHERE t.itab_idindustria = $1
        AND t.itab_tabela = $2
        ${scope.clause}
        ${grupoClause}
        ${searchClause}
      ORDER BY p.pro_nome
      LIMIT $${pLimit} OFFSET $${pOffset}
    `,
      scope.params,
    );

    const total =
      result.rows.length > 0
        ? Number.parseInt(result.rows[0].total_count, 10) || 0
        : 0;
    res.json({ success: true, data: result.rows, total });
  } catch (error: any) {
    console.error("❌ [PRODUCTS] with-prices:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

// ─── POST /products/save ────────────────────────────────────────────────────
// Upsert atômico (fn_upsert_produto + fn_upsert_preco×N) — CHAMA as funções
// do banco, não reescreve a regra. `requireMasterWrite` (routes.ts) já
// barrou quem não é master/gerência antes de chegar aqui.
export async function saveProductHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const {
      codigo,
      codigoOriginal,
      codigoBarras,
      conversao,
      descricao,
      aplicacao,
      ncm,
      grupo,
      embalagem,
      peso,
      industria,
      tabela,
      precobruto,
      precopromo,
      precoespecial,
      ipi,
      st,
      descontoadd,
      grupodesconto,
      prepeso,
      linhaleve,
      linhapesada,
      linhaagricola,
      linhautilitarios,
      motocicletas,
      offroad,
      linhaamarela,
      ciclo,
      origem,
      replicate,
    } = req.body;

    // 🔴 R-4 — mesma disciplina de `parseIdPositivo` aplicada à `industria`
    // do body: o V1 mandava `cleanInd(industria)` (que pode virar `NaN`)
    // direto pro bind da função — Postgres estourando cru. Aqui, 400 amigável.
    const cleanId = parseIndustriaParam(industria);
    if (cleanId === null) {
      res.status(400).json({ success: false, message: "Indústria inválida." });
      return;
    }

    const origemNorm = normalizarOrigem(origem);
    const today = new Date().toISOString().split("T")[0];

    const proId = await withTransaction(async (client) => {
      const prodResult = await client.query(
        `SELECT fn_upsert_produto($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21) as pro_id`,
        [
          cleanId,
          codigo || "",
          descricao || "",
          safeFloat(peso),
          safeInt(embalagem),
          safeInt(grupo),
          null, // setor
          null, // linha
          ncm || "",
          origemNorm, // pro_origem (CST SEFAZ: '0' Nacional, '1' Estrangeira etc.)
          aplicacao || "",
          codigoBarras || "",
          conversao || "",
          linhaleve || false,
          linhapesada || false,
          linhaagricola || false,
          linhautilitarios || false,
          motocicletas || false,
          offroad || false,
          linhaamarela || false,
          ciclo || "C",
        ],
      );

      const id = prodResult.rows[0].pro_id;

      if (codigoOriginal !== undefined) {
        await client.query(
          `UPDATE cad_prod SET pro_codigooriginal = $1 WHERE pro_id = $2`,
          [codigoOriginal || "", id],
        );
      }

      if (tabela) {
        const tables: string[] = [];
        if (replicate) {
          const tablesRes = await client.query(
            `SELECT DISTINCT itab_tabela FROM cad_tabelaspre WHERE itab_idindustria = $1`,
            [cleanId],
          );
          tables.push(...tablesRes.rows.map((r: any) => r.itab_tabela));
          if (!tables.includes(tabela)) tables.push(tabela);
        } else {
          tables.push(tabela);
        }

        for (const t of tables) {
          // $3::varchar força resolver o overload pra fn_upsert_preco(varchar)
          // — porte fiel do comentário do V1 (existe um zumbi fn_upsert_preco(text)
          // com lógica NULLIF antiga que impediria zerar precopromo).
          await client.query(
            `SELECT fn_upsert_preco($1,$2,$3::varchar,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
            [
              id,
              cleanId,
              t,
              precoOuZero(precobruto), // ⚠️ item 6 do Rito — PREÇO: vazio → 0
              precoOuZero(precopromo), // ⚠️ item 6 do Rito — PREÇO: vazio → 0
              precoOuZero(precoespecial), // ⚠️ item 6 do Rito — PREÇO: vazio → 0
              safeFloat(ipi), // ⚠️ item 6 do Rito — IMPOSTO: vazio → null (preserva)
              safeFloat(st), // ⚠️ item 6 do Rito — IMPOSTO: vazio → null (preserva)
              safeInt(grupodesconto), // EXTRA: vazio → null (preserva)
              safeFloat(descontoadd), // EXTRA: vazio → null (preserva)
              today,
              null,
              safeFloat(prepeso), // EXTRA: vazio → null (preserva)
            ],
          );
        }
      }

      return id;
    });

    res.json({
      success: true,
      message: replicate ? "Produto salvo e replicado." : "Produto salvo.",
      // `id` é o contrato do house style (suppliers/sellers `create`); `pro_id`
      // mantido também — é o nome que o V1/`ProdutoForm.ts` (V2) já esperam.
      id: proId,
      pro_id: proId,
    });
  } catch (error: any) {
    console.error("❌ [PRODUCTS] save:", error.message);
    res.status(500).json({
      success: false,
      message: error.message,
      detail: error.detail || null,
    });
  }
}

// ─── DELETE /products/:proId ────────────────────────────────────────────────
// HARD delete (igual V1 — não há histórico/fiscal pendurado direto no
// cadastro-mestre do produto). `requireMasterWrite` (routes.ts) já barrou
// quem não é master/gerência.
export async function deleteProductHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    // 🔴 R-4 — `parseInt(String(proId))` sem guarda no V1.
    const proId = parseIdPositivo(req.params.proId);
    if (proId === null) {
      res.status(400).json({ success: false, message: "Produto inválido." });
      return;
    }

    const result = await db(req).query(
      `DELETE FROM cad_prod WHERE pro_id = $1`,
      [proId],
    );

    // 🔴 R-2 — o V1 respondia 200 mesmo sem apagar linha nenhuma
    // (`DELETE ... WHERE pro_id=$1` sem checar `rowCount`).
    if (result.rowCount === 0) {
      res
        .status(404)
        .json({ success: false, message: "Produto não encontrado." });
      return;
    }

    res.json({ success: true, message: "Produto excluído com sucesso." });
  } catch (error: any) {
    // 🔴 R-2 — mantido o catch de FK como 409 (padrão da casa via
    // `isConstraintViolation`, mesmo helper de suppliers/sellers), em vez do
    // 400 que o V1 devolvia.
    if (isConstraintViolation(error)) {
      res.status(409).json({
        success: false,
        message: "Produto em uso — não pode ser excluído.",
      });
      return;
    }
    console.error("❌ [PRODUCTS] delete:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

// ─── GET /products/:proId/purchase-history ─────────────────────────────────
// Escopo aplicado via `guardProdutoNoEscopo` (montado em routes.ts).
export async function getProductPurchaseHistoryHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    // 🔴 R-4 — mesma guarda de id (independente do guard de rota — os
    // handlers deste arquivo são testados diretamente, sem passar pelo
    // middleware, então cada um valida a própria entrada).
    const proId = parseIdPositivo(req.params.proId);
    if (proId === null) {
      res.status(400).json({ success: false, message: "Produto inválido." });
      return;
    }

    const result = await db(req).query(
      `
      SELECT
        c.cli_nomred AS cliente_nome,
        MAX(p.ped_data) AS ultima_compra
      FROM itens_ped i
      JOIN pedidos p ON TRIM(p.ped_pedido) = TRIM(i.ite_pedido) AND i.ite_industria = p.ped_industria
      JOIN clientes c ON c.cli_codigo = p.ped_cliente
      WHERE i.ite_idproduto = $1
        -- 🔴 allowlist do domínio — mesma correção de
        -- suppliers.controller.ts R-3 / clients.controller.ts R-3: 'L'
        -- também é FATURADO (par de sinônimo F=L). O V1 filtrava só
        -- IN ('P','F') aqui.
        AND p.ped_situacao IN ('P','F')
      GROUP BY c.cli_nomred
      ORDER BY ultima_compra DESC
    `,
      [proId],
    );

    res.json({ success: true, data: result.rows });
  } catch (error: any) {
    console.error("❌ [PRODUCTS] purchase-history:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

// ─── GET /products/:proId/sales-summary ────────────────────────────────────
// Escopo aplicado via `guardProdutoNoEscopo` (montado em routes.ts).
export async function getProductSalesSummaryHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    // 🔴 R-4 — mesma guarda de id.
    const proId = parseIdPositivo(req.params.proId);
    if (proId === null) {
      res.status(400).json({ success: false, message: "Produto inválido." });
      return;
    }

    const result = await db(req).query(
      `
      SELECT
        TO_CHAR(p.ped_data, 'MM/YYYY') AS periodo,
        SUM(i.ite_quant) AS total_qtd
      FROM itens_ped i
      JOIN pedidos p ON TRIM(p.ped_pedido) = TRIM(i.ite_pedido) AND i.ite_industria = p.ped_industria
      WHERE i.ite_idproduto = $1
        -- 🔴 allowlist do domínio — mesma correção de R-3 acima.
        AND p.ped_situacao IN ('P','F')
      GROUP BY periodo, DATE_TRUNC('month', p.ped_data)
      ORDER BY DATE_TRUNC('month', p.ped_data) ASC
    `,
      [proId],
    );

    res.json({ success: true, data: result.rows });
  } catch (error: any) {
    console.error("❌ [PRODUCTS] sales-summary:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

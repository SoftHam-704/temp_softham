import { Request, Response } from "express";
import { db } from "../../shared/db";
import { consultarCnpj } from "../../shared/cnpj";
import { carteiraClienteClause } from "../../shared/carteira";

/**
 * `aux` — PORTE VERBATIM dos 11 endpoints do V1
 * (`RepOne/backend/src/modules/auxiliary/auxiliary.routes.ts`), SQL igual, só
 * trocando `req.db!` (middleware de tenant do V1, que este projeto não tem)
 * por `db(req).query` (seam multi-tenant do V2, `shared/db.ts`).
 *
 * São todos endpoints de APOIO a formulário (selects, autocomplete) — o V1
 * tolera falha de query devolvendo `{success:true, data:[]}` em vez de 500
 * (um select vazio não pode quebrar a ficha inteira). Mantido aqui pelos
 * mesmos motivos, EXCETO `industrias`/`vendedores`, onde o V1 propaga o erro
 * (500) — também mantido.
 */

// ─── GET /aux/industrias ───────────────────────────────────────────────────
export async function industriasHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const { search = "", all = "" } = req.query;
    const skipTypeFilter = all === "true";

    let sql = `
      SELECT
        for_codigo AS value,
        for_nomered AS label,
        for_nomered,
        for_nome,
        for_codigo
      FROM fornecedores
      WHERE 1=1
      ${skipTypeFilter ? "" : "AND (for_tipo2 = 'A' OR for_tipo2 IS NULL)"}
    `;
    const params: unknown[] = [];

    if (search) {
      params.push(`%${search}%`);
      sql += ` AND (for_nome ILIKE $1 OR for_nomered ILIKE $1)`;
    }

    sql += ` ORDER BY for_nomered`;

    const result = await db(req).query(sql, params);
    res.json({ success: true, data: result.rows });
  } catch (error: any) {
    console.error("❌ [AUX/INDUSTRIAS] Error:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

// ─── GET /aux/vendedores ────────────────────────────────────────────────────
export async function vendedoresHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const { search = "" } = req.query;

    let sql = `
      SELECT ven_codigo AS value, ven_nome AS label, ven_codigo, ven_nome
      FROM vendedores
      WHERE 1=1
    `;
    const params: unknown[] = [];

    if (search) {
      params.push(`%${search}%`);
      sql += ` AND ven_nome ILIKE $1`;
    }

    sql += ` ORDER BY ven_nome`;

    const result = await db(req).query(sql, params);
    res.json({ success: true, data: result.rows });
  } catch (error: any) {
    console.error("❌ [AUX/VENDEDORES] Error:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

// ─── GET /aux/regioes ───────────────────────────────────────────────────────
export async function regioesHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const result = await db(req).query(
      `SELECT reg_codigo, reg_descricao AS reg_nome FROM regioes ORDER BY reg_descricao`,
    );
    res.json({ success: true, data: result.rows });
  } catch {
    res.json({ success: true, data: [] });
  }
}

// ─── GET /aux/regiao-by-cidade/:cidId ───────────────────────────────────────
export async function regiaoByCidadeHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const result = await db(req).query(
      `SELECT cr.reg_id AS reg_codigo, r.reg_descricao AS reg_nome
       FROM cidades_regioes cr
       INNER JOIN regioes r ON r.reg_codigo = cr.reg_id
       WHERE cr.cid_id = $1
       LIMIT 1`,
      [parseInt(req.params.cidId, 10)],
    );
    res.json({ success: true, data: result.rows[0] || null });
  } catch {
    res.json({ success: true, data: null });
  }
}

// ─── GET /aux/transportadoras ───────────────────────────────────────────────
// ⚠️ tabela no SINGULAR (`transportadora`) — assim no schema legado, não é erro de digitação.
export async function transportadorasHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const result = await db(req).query(
      `SELECT tra_codigo AS value, tra_nome AS label FROM transportadora ORDER BY tra_nome`,
    );
    res.json({ success: true, data: result.rows });
  } catch {
    res.json({ success: true, data: [] });
  }
}

// ─── GET /aux/grupos/:industria ─────────────────────────────────────────────
/**
 * ⚠️ ESTRANHEZA DO V1, documentada (não corrigida — o Rito exige ajustar
 * comportamento estranho, mas aqui o comportamento É o real: grupos são
 * FLAT no schema, não por indústria — decisão já registrada no CLAUDE.md do
 * V2). O param `:industria` é CAPTURADO e IGNORADO de propósito — a rota
 * continua recebendo o segmento porque o frontend chama `/aux/grupos/0` e
 * `/aux/grupos/{codigo}` (ver `frontend/src/lib/forms/*.ts`), mas a query
 * NUNCA filtra por ele.
 */
export async function gruposHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const result = await db(req).query(
      `SELECT gru_codigo AS value, gru_codigo::text || ' - ' || gru_nome AS label
       FROM grupos
       ORDER BY gru_nome`,
    );
    res.json({ success: true, data: result.rows });
  } catch {
    res.json({ success: true, data: [] });
  }
}

// ─── GET /aux/price-tables/:industria?cliente= ──────────────────────────────
// Se `cliente` informado e tiver `cli_ind.cli_tabela` preenchida, retorna SÓ
// aquela tabela. Caso contrário, retorna todas as tabelas ativas da indústria.
export async function priceTablesHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const indId = parseInt(String(req.params.industria), 10);
    const cliente = req.query.cliente
      ? parseInt(String(req.query.cliente), 10)
      : null;

    if (cliente) {
      const cliRes = await db(req).query(
        `SELECT cli_tabela FROM cli_ind WHERE cli_codigo = $1 AND cli_forcodigo = $2 LIMIT 1`,
        [cliente, indId],
      );
      const tabela = cliRes.rows[0]?.cli_tabela?.trim?.();
      if (tabela) {
        res.json({ success: true, data: [{ value: tabela, label: tabela }] });
        return;
      }
    }

    const result = await db(req).query(
      `SELECT itab_tabela AS value, itab_tabela AS label
       FROM cad_tabelaspre
       WHERE itab_idindustria = $1
       GROUP BY itab_tabela
       HAVING COALESCE(BOOL_OR(itab_status), true) = true
       ORDER BY itab_tabela`,
      [indId],
    );
    res.json({ success: true, data: result.rows });
  } catch {
    res.json({ success: true, data: [] });
  }
}

// ─── GET /aux/clientes ───────────────────────────────────────────────────────
export async function clientesHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    // LIMIT 3000 herdado do V1 — teto que trunca em silêncio se a base
    // crescer além disso (dívida anotada, não corrigida nesta fase).
    /* 🔒 Carteira (atendimento): operador restrito só vê os clientes DELE; sem vínculo = lista vazia. */
    const params: unknown[] = [];
    const carteira = await carteiraClienteClause(req, params, "cli_vendedor");
    const result = await db(req).query(
      `SELECT cli_codigo AS value, COALESCE(cli_nomred, cli_nome) AS label
       FROM clientes
       WHERE cli_nomred IS NOT NULL AND cli_nomred != ''${carteira}
       ORDER BY cli_nomred
       LIMIT 3000`,
      params,
    );
    res.json({ success: true, data: result.rows });
  } catch {
    res.json({ success: true, data: [] });
  }
}

// ─── GET /aux/redes-loja ─────────────────────────────────────────────────────
export async function redesLojaHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    /* 🔒 Carteira: só as redes dos clientes do operador (nome de rede é dado de cliente). */
    const params: unknown[] = [];
    const carteira = await carteiraClienteClause(req, params, "cli_vendedor");
    const result = await db(req).query(
      `SELECT DISTINCT cli_redeloja AS value, cli_redeloja AS label
       FROM clientes
       WHERE cli_redeloja IS NOT NULL AND cli_redeloja != ''${carteira}
       ORDER BY cli_redeloja`,
      params,
    );
    res.json({ success: true, data: result.rows });
  } catch {
    res.json({ success: true, data: [] });
  }
}

// ─── GET /aux/grupo-desc ─────────────────────────────────────────────────────
export async function grupoDescHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const result = await db(req).query(
      `SELECT gde_id AS value, gde_id::text || ' - ' || COALESCE(gde_nome, '') AS label, gid, gde_nome
       FROM grupo_desc
       ORDER BY gde_id`,
    );
    res.json({ success: true, data: result.rows });
  } catch {
    res.json({ success: true, data: [] });
  }
}

// ─── GET /aux/cnpj/:cnpj ─────────────────────────────────────────────────────
// Cascata BrasilAPI → ReceitaWS → cnpj.ws — lógica em `shared/cnpj.ts` (reuso
// previsto por outros CRUDs com campo CNPJ).
export async function cnpjHandler(req: Request, res: Response): Promise<void> {
  try {
    const cnpj = req.params.cnpj.replace(/\D/g, "");
    if (cnpj.length !== 14) {
      res.status(400).json({ success: false, message: "CNPJ inválido" });
      return;
    }

    const info = await consultarCnpj(cnpj);
    if (!info) {
      res.status(404).json({
        success: false,
        message: "CNPJ não encontrado nas bases consultadas.",
      });
      return;
    }

    res.json({ success: true, data: info });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
}

// ─── GET /aux/cidades?search=&limit= ────────────────────────────────────────
// Catálogo GLOBAL (`public.cidades`, 5.569 linhas — fora do schema do
// tenant), não pertence a `/regioes` como estava no V1 (`GET /api/cidades`
// vivia dentro do controller de regiões). Movido pra `/aux` na missão dos 5
// catálogos (2026-08-03) — é apoio a formulário (select de cidade em
// `setores`/`regioes`), mesma família dos outros endpoints deste arquivo.
//
// 🔴 Correção do Rito: o V1 fazia `parseInt(limit)` sem guarda nenhuma — um
// `?limit=abc` virava `NaN`, e `LIMIT NaN` estourava erro cru do Postgres.
//
// 🔴 SEGUNDA correção, na revisão (2026-08-04): o teto nasceu em 200 e o
// clamp era SILENCIOSO — mas os selects de cidade de `SetorForm`/`RegiaoForm`
// pedem `limit=1000`, e há **5.569 cidades ativas**. O REP escolheria a cidade
// numa lista cortada em 200 e **nunca saberia por quê** a dele não aparecia.
// Duas mudanças: teto sobe pra cobrir a tabela inteira, e pedir MAIS que o
// teto vira **400 explícito** em vez de corte mudo. Regra da casa: cap
// silencioso lê-se como "veio tudo" quando não veio.
const CIDADES_LIMIT_DEFAULT = 20;
const CIDADES_LIMIT_MAX = 6000;

export async function cidadesHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const { search = "" } = req.query;

    let limit = Number.parseInt(String(req.query.limit ?? ""), 10);
    if (!Number.isFinite(limit) || limit <= 0) limit = CIDADES_LIMIT_DEFAULT;
    if (limit > CIDADES_LIMIT_MAX) {
      // Nunca cortar em silêncio: quem pediu demais recebe um NÃO explícito.
      res.status(400).json({
        success: false,
        message: `Limite máximo de cidades por consulta é ${CIDADES_LIMIT_MAX}.`,
      });
      return;
    }

    const result = await db(req).query(
      `SELECT cid_codigo, cid_nome, cid_uf FROM cidades
       WHERE cid_nome ILIKE $1 AND cid_ativo = true
       ORDER BY cid_nome LIMIT $2`,
      [`%${search}%`, limit],
    );
    res.json({ success: true, data: result.rows });
  } catch (error: any) {
    console.error("❌ [AUX/CIDADES] search:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

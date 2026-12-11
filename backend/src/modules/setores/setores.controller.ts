import { Request, Response } from "express";
import { db } from "../../shared/db";
import { montarSet } from "../../shared/upsertParcial";
import { isConstraintViolation } from "../../shared/pgErrors";
import { parseIdPositivo } from "../../shared/idsPg";

/* Colunas NUMÉRICAS — nelas, `''` (campo esvaziado pelo REP) vira `null` em
   vez de ir cru pro Postgres, que responderia
   `invalid input syntax for type integer: ""` e derrubaria o save inteiro
   (bug achado na ficha de Indústrias, Hamilton 2026-08-28 — o mesmo helper
   `montarSet` serve todos os CRUDs, então o buraco era de todos).
   Lista extraída do `information_schema`, não escrita à mão. */
const SETORES_NUMERICAS = [
  "set_cidade_id",
  "set_codigo",
  "set_ordem",
  "set_regiao",
] as const;

const MSG_ID_INVALIDO =
  "Código inválido — deve ser um número inteiro positivo.";

/**
 * `setores` (Setores/Bairros) — porte dos 5 endpoints do V1
 * (`RepOne/backend/src/modules/setores/setores.controller.ts`). Mesmo
 * estilo/shape de resposta de `suppliers`/`sellers` — ver aquelas pro
 * precedente de cada decisão espelhada aqui.
 *
 * Medição no banco (2026-08-03, ver spec da missão): `setores` tem 9
 * colunas — `set_codigo` (PK), `set_nome`, `set_obs`, `set_ordem`,
 * `set_cor`, `set_ativo` (boolean), `set_cidade_id` (FK `cidades`),
 * `set_regiao` (FK `regioes`) e `gid` (varchar). **`set_regiao` e `gid` NÃO
 * são tocados aqui** — o controller do V1 nunca os selecionava/gravava
 * (código morto de uma feature que não nasceu), e o `SetorForm` do frontend
 * (`lib/forms/cadastrosSimples.ts`) também não tem campo pra nenhum dos
 * dois. Decisão conservadora (fora do que a spec pediu para corrigir):
 * mantido de fora do contrato, igual ao V1 — não é uma "estranheza
 * corrigida", é escopo que não existe ainda.
 *
 * As correções do Rito estão marcadas 🔴 R-1..R-3:
 *  R-1 PUT/DELETE checam `rowCount`/existência e devolvem 404 honesto — o
 *      V1 respondia 200 mesmo sem tocar nenhuma linha no UPDATE.
 *  R-2 EM BRANCO PRESERVA no PUT via `montarSet` — o V1 fazia
 *      `UPDATE setores SET todas-as-colunas`, então uma ficha parcial podia
 *      zerar `set_cor`/`set_ordem` não tocados.
 *  R-3 LIST ganha `?active=true|false|all` (default "true") — a coluna
 *      `set_ativo` existe e o V1 devolvia setor inativo junto, sem filtro.
 */

// ─────────────────────────────────────────────────────────────────────────
// R-2 — allowlist de colunas para o upsert parcial ("EM BRANCO PRESERVA").
// Nome de coluna SEMPRE vem daqui, NUNCA do body (ver shared/upsertParcial.ts).
// ─────────────────────────────────────────────────────────────────────────
const SETORES_COLUMNS = [
  "set_nome",
  "set_obs",
  "set_cidade_id",
  "set_ordem",
  "set_cor",
  "set_ativo",
] as const;

/** `set_cidade_id=null` = "sem cidade vinculada" (valor legítimo, não ausência). */
const SETORES_NULOS_VALIDOS = ["set_cidade_id"] as const;

const SELECT_SETOR = `
  SELECT s.set_codigo, s.set_nome, s.set_obs, s.set_ordem, s.set_cor, s.set_ativo,
         s.set_cidade_id, c.cid_nome, c.cid_uf
  FROM setores s
  LEFT JOIN cidades c ON c.cid_codigo = s.set_cidade_id
`;

// ─── GET /setores ───────────────────────────────────────────────────────────
export async function listSetoresHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const { search, cidade, active = "true" } = req.query;
    const params: unknown[] = [];
    let query = `${SELECT_SETOR} WHERE 1=1`;

    if (search) {
      params.push(`%${search}%`);
      query += ` AND s.set_nome ILIKE $${params.length}`;
    }
    if (cidade) {
      params.push(cidade);
      query += ` AND s.set_cidade_id = $${params.length}`;
    }

    // 🔴 R-3 — o V1 devolvia setor inativo junto, sem filtro nenhum.
    if (active === "true")
      query += ` AND (s.set_ativo = true OR s.set_ativo IS NULL)`;
    else if (active === "false") query += ` AND s.set_ativo = false`;

    query += ` ORDER BY c.cid_nome NULLS LAST, s.set_ordem, s.set_nome`;

    const result = await db(req).query(query, params);
    res.json({ success: true, data: result.rows });
  } catch (error: any) {
    console.error("❌ [SETORES] list:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

// ─── GET /setores/:id ───────────────────────────────────────────────────────
export async function getSetorHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const id = parseIdPositivo(req.params.id);
    if (id === null) {
      res.status(400).json({ success: false, message: MSG_ID_INVALIDO });
      return;
    }

    const result = await db(req).query(
      `${SELECT_SETOR} WHERE s.set_codigo = $1`,
      [id],
    );
    if (!result.rows.length) {
      res
        .status(404)
        .json({ success: false, message: "Setor não encontrado." });
      return;
    }
    res.json({ success: true, data: result.rows[0] });
  } catch (error: any) {
    console.error("❌ [SETORES] get:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

// ─── POST /setores ──────────────────────────────────────────────────────────
export async function createSetorHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const { set_nome, set_obs, set_cidade_id, set_ordem, set_cor, set_ativo } =
      req.body;

    if (!String(set_nome ?? "").trim()) {
      res
        .status(400)
        .json({ success: false, message: "Nome do setor é obrigatório." });
      return;
    }

    const result = await db(req).query(
      `INSERT INTO setores (set_nome, set_obs, set_cidade_id, set_ordem, set_cor, set_ativo)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING set_codigo`,
      [
        String(set_nome).trim(),
        set_obs?.trim() || null,
        set_cidade_id || null,
        set_ordem ?? 0,
        set_cor || "#FFD200",
        set_ativo ?? true,
      ],
    );

    res.json({
      success: true,
      message: "Setor criado com sucesso!",
      id: result.rows[0].set_codigo,
    });
  } catch (error: any) {
    console.error("❌ [SETORES] create:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

// ─── PUT /setores/:id ───────────────────────────────────────────────────────
export async function updateSetorHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const id = parseIdPositivo(req.params.id);
    if (id === null) {
      res.status(400).json({ success: false, message: MSG_ID_INVALIDO });
      return;
    }

    // R-2 — "EM BRANCO PRESERVA": SET dinâmico a partir das chaves PRESENTES
    // no body. O V1 fazia UPDATE setores SET todas-as-colunas — uma ficha
    // parcial zerava set_cor/set_ordem não tocados pelo REP.
    const { setSql, params, tocou } = montarSet(req.body, SETORES_COLUMNS, {
      colunasComNulo: SETORES_NULOS_VALIDOS,
      colunasNumericas: SETORES_NUMERICAS,
    });

    if (!tocou) {
      res.json({ success: true, message: "Setor atualizado com sucesso!" });
      return;
    }

    const result = await db(req).query(
      `UPDATE setores SET ${setSql} WHERE set_codigo=$${params.length + 1}`,
      [...params, id],
    );

    // 🔴 R-1 — o V1 respondia 200 mesmo sem afetar nenhuma linha.
    if (result.rowCount === 0) {
      res
        .status(404)
        .json({ success: false, message: "Setor não encontrado." });
      return;
    }

    res.json({ success: true, message: "Setor atualizado com sucesso!" });
  } catch (error: any) {
    console.error("❌ [SETORES] update:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

// ─── DELETE /setores/:id ─────────────────────────────────────────────────────
// HARD delete (mesmo comportamento do V1 — set_ativo serve pra ocultar, não
// pra excluir). FK real: clientes.cli_setor_id (ON DELETE NO ACTION) — o
// banco barra sozinho; aqui só troca o 500 cru por 409 honesto.
export async function deleteSetorHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const id = parseIdPositivo(req.params.id);
    if (id === null) {
      res.status(400).json({ success: false, message: MSG_ID_INVALIDO });
      return;
    }

    const result = await db(req).query(
      `DELETE FROM setores WHERE set_codigo = $1`,
      [id],
    );

    // 🔴 R-1 — checagem explícita de rowCount (o V1 já usava RETURNING aqui,
    // mantido o mesmo resultado, só sem SELECT extra).
    if (result.rowCount === 0) {
      res
        .status(404)
        .json({ success: false, message: "Setor não encontrado." });
      return;
    }

    res.json({ success: true, message: "Setor excluído com sucesso!" });
  } catch (error: any) {
    if (isConstraintViolation(error)) {
      res.status(409).json({
        success: false,
        message:
          "Este setor está em uso por clientes — não é possível excluir.",
      });
      return;
    }
    console.error("❌ [SETORES] delete:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

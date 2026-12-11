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
const REGIOES_NUMERICAS = ["reg_codigo"] as const;

const MSG_ID_INVALIDO =
  "Código inválido — deve ser um número inteiro positivo.";

/**
 * `regioes` (Regiões) + vínculo M:M `cidades_regioes` — porte dos 6
 * endpoints do V1 (`RepOne/backend/src/modules/regioes/regioes.controller.ts`,
 * SEM o `GET /api/cidades` — esse é catálogo global, movido pra `/aux/cidades`,
 * ver `auxiliary.controller.ts:cidadesHandler`).
 *
 * Medição no banco (2026-08-03): `regioes` tem SÓ 2 colunas (`reg_codigo` PK,
 * `reg_descricao`) — o recon da spec chegou a listar mais, a medição é a
 * verdade. `cidades_regioes(reg_id, cid_id)` TEM PK composta de verdade
 * (o recon duvidou disso; existe) — o `ON CONFLICT DO NOTHING` do V1
 * funciona de verdade, mantido.
 *
 * As correções do Rito estão marcadas 🔴 R-1..R-2:
 *  R-1 PUT/DELETE (região) e DELETE de cidade da região checam
 *      `rowCount`/existência e devolvem 404 honesto — o V1 respondia 200
 *      mesmo sem afetar nenhuma linha nesses 3 pontos.
 *  R-2 EM BRANCO PRESERVA no PUT via `montarSet` — irrelevante na prática
 *      aqui (só 1 coluna editável, `reg_descricao`), mas usa o MESMO
 *      mecanismo dos outros 4 catálogos por consistência (nunca 2 caminhos
 *      pra mesma regra).
 *
 * Não há `?active=` aqui — `regioes` não tem coluna de status (medição no
 * banco), diferente de `setores`.
 */

const REGIOES_COLUMNS = ["reg_descricao"] as const;

// ─── GET /regioes ───────────────────────────────────────────────────────────
export async function listRegioesHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const { search } = req.query;
    const params: unknown[] = [];
    let query = `SELECT reg_codigo, reg_descricao FROM regioes WHERE 1=1`;

    if (search) {
      params.push(`%${search}%`);
      query += ` AND reg_descricao ILIKE $${params.length}`;
    }
    query += ` ORDER BY reg_descricao`;

    const result = await db(req).query(query, params);
    res.json({ success: true, data: result.rows });
  } catch (error: any) {
    console.error("❌ [REGIOES] list:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

// ─── GET /regioes/:id ───────────────────────────────────────────────────────
export async function getRegiaoHandler(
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
      `SELECT reg_codigo, reg_descricao FROM regioes WHERE reg_codigo = $1`,
      [id],
    );
    if (!result.rows.length) {
      res
        .status(404)
        .json({ success: false, message: "Região não encontrada." });
      return;
    }
    res.json({ success: true, data: result.rows[0] });
  } catch (error: any) {
    console.error("❌ [REGIOES] get:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

// ─── POST /regioes ──────────────────────────────────────────────────────────
export async function createRegiaoHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const { reg_descricao } = req.body;
    if (!String(reg_descricao ?? "").trim()) {
      res
        .status(400)
        .json({ success: false, message: "Nome da região é obrigatório." });
      return;
    }

    const result = await db(req).query(
      `INSERT INTO regioes (reg_descricao) VALUES ($1) RETURNING reg_codigo`,
      [String(reg_descricao).trim()],
    );

    res.json({
      success: true,
      message: "Região criada com sucesso!",
      id: result.rows[0].reg_codigo,
    });
  } catch (error: any) {
    console.error("❌ [REGIOES] create:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

// ─── PUT /regioes/:id ───────────────────────────────────────────────────────
export async function updateRegiaoHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const id = parseIdPositivo(req.params.id);
    if (id === null) {
      res.status(400).json({ success: false, message: MSG_ID_INVALIDO });
      return;
    }

    // R-2 — EM BRANCO PRESERVA, mesmo mecanismo dos outros catálogos.
    const { setSql, params, tocou } = montarSet(req.body, REGIOES_COLUMNS, {
      colunasNumericas: REGIOES_NUMERICAS,
    });

    if (!tocou) {
      res.json({ success: true, message: "Região atualizada com sucesso!" });
      return;
    }

    const result = await db(req).query(
      `UPDATE regioes SET ${setSql} WHERE reg_codigo=$${params.length + 1}`,
      [...params, id],
    );

    // 🔴 R-1 — o V1 respondia 200 mesmo sem afetar nenhuma linha.
    if (result.rowCount === 0) {
      res
        .status(404)
        .json({ success: false, message: "Região não encontrada." });
      return;
    }

    res.json({ success: true, message: "Região atualizada com sucesso!" });
  } catch (error: any) {
    console.error("❌ [REGIOES] update:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

// ─── DELETE /regioes/:id ────────────────────────────────────────────────────
// HARD delete (mesmo comportamento do V1). FKs reais: setores.set_regiao e
// itinerarios.iti_regiao_id (ambas ON DELETE NO ACTION) — o banco barra
// sozinho; aqui só troca o 500 cru por 409 honesto.
export async function deleteRegiaoHandler(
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
      `DELETE FROM regioes WHERE reg_codigo = $1`,
      [id],
    );

    if (result.rowCount === 0) {
      res
        .status(404)
        .json({ success: false, message: "Região não encontrada." });
      return;
    }

    res.json({ success: true, message: "Região excluída com sucesso!" });
  } catch (error: any) {
    if (isConstraintViolation(error)) {
      res.status(409).json({
        success: false,
        message:
          "Esta região está em uso (setores/itinerários) — não é possível excluir.",
      });
      return;
    }
    console.error("❌ [REGIOES] delete:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

// ─── GET /regioes/:id/cidades ───────────────────────────────────────────────
export async function listCidadesRegiaoHandler(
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
      `SELECT c.cid_codigo, c.cid_nome, c.cid_uf
       FROM cidades c
       INNER JOIN cidades_regioes cr ON cr.cid_id = c.cid_codigo
       WHERE cr.reg_id = $1
       ORDER BY c.cid_nome`,
      [id],
    );
    res.json({ success: true, data: result.rows });
  } catch (error: any) {
    console.error("❌ [REGIOES/CIDADES] list:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

// ─── POST /regioes/:id/cidades ──────────────────────────────────────────────
export async function addCidadeRegiaoHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const id = parseIdPositivo(req.params.id);
    if (id === null) {
      res.status(400).json({ success: false, message: MSG_ID_INVALIDO });
      return;
    }

    const cidId = parseIdPositivo(req.body.cid_id);
    if (cidId === null) {
      res
        .status(400)
        .json({ success: false, message: "cid_id é obrigatório." });
      return;
    }

    // PK composta (reg_id, cid_id) EXISTE de verdade (medição no banco) — o
    // ON CONFLICT DO NOTHING do V1 funciona, mantido.
    await db(req).query(
      `INSERT INTO cidades_regioes (reg_id, cid_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
      [id, cidId],
    );
    res.json({ success: true, message: "Cidade adicionada à região." });
  } catch (error: any) {
    console.error("❌ [REGIOES/CIDADES] add:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

// ─── DELETE /regioes/:id/cidades/:cidId ─────────────────────────────────────
export async function removeCidadeRegiaoHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const id = parseIdPositivo(req.params.id);
    const cidId = parseIdPositivo(req.params.cidId);
    if (id === null || cidId === null) {
      res.status(400).json({ success: false, message: MSG_ID_INVALIDO });
      return;
    }

    const result = await db(req).query(
      `DELETE FROM cidades_regioes WHERE reg_id = $1 AND cid_id = $2`,
      [id, cidId],
    );

    // 🔴 R-1 — "+ o DELETE de cidade da região" citado na spec: o V1
    // respondia 200 mesmo quando o vínculo não existia.
    if (result.rowCount === 0) {
      res.status(404).json({
        success: false,
        message: "Esta cidade não está vinculada a esta região.",
      });
      return;
    }

    res.json({ success: true, message: "Cidade removida da região." });
  } catch (error: any) {
    console.error("❌ [REGIOES/CIDADES] remove:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

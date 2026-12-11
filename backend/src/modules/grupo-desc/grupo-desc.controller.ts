import { Request, Response } from "express";
import { db } from "../../shared/db";
import { montarSet } from "../../shared/upsertParcial";
import { parseIdPositivo } from "../../shared/idsPg";

/* Colunas NUMÉRICAS — nelas, `''` (campo esvaziado pelo REP) vira `null` em
   vez de ir cru pro Postgres, que responderia
   `invalid input syntax for type integer: ""` e derrubaria o save inteiro
   (bug achado na ficha de Indústrias, Hamilton 2026-08-28 — o mesmo helper
   `montarSet` serve todos os CRUDs, então o buraco era de todos).
   Lista extraída do `information_schema`, não escrita à mão. */
const GRUPO_DESC_NUMERICAS = [
  "gde_desc1",
  "gde_desc2",
  "gde_desc3",
  "gde_desc4",
  "gde_desc5",
  "gde_desc6",
  "gde_desc7",
  "gde_desc8",
  "gde_desc9",
  "gde_id",
] as const;

const MSG_ID_INVALIDO =
  "Código inválido — deve ser um número inteiro positivo.";

/**
 * `grupo_desc` (Grupos de Descontos) — porte dos 5 endpoints do V1
 * (`RepOne/backend/src/modules/grupo-desc/grupo-desc.controller.ts`).
 *
 * Medição no banco (2026-08-03 — CONTRADIZ o recon): 12 colunas, 4 linhas,
 * PK real em `gde_id`, mas **`gid` NÃO é UNIQUE no banco** — só existe um
 * índice comum (não-único). O recon dizia "gid UNIQUE"; a medição é a
 * verdade: a checagem de duplicidade abaixo é 100% de APLICAÇÃO e **racy**
 * (duas requisições concorrentes com o mesmo `gid` podem passar as duas).
 * Mantida (é regra de negócio legítima do V1), documentado o limite —
 * corrigir de verdade exigiria `ALTER TABLE ... ADD CONSTRAINT UNIQUE`, e
 * esta missão não roda DDL.
 *
 * Medição de uso solto (correção nº8 da spec): NENHUMA tabela referencia
 * `grupo_desc` de verdade. `fornecedores.gid` e `clientes.gid` também se
 * chamam "gid", mas são UUIDs de sincronização SEM relação nenhuma com
 * `grupo_desc.gid` (que é um código curto tipo "1"/"2"/"3"/"4") — colisão de
 * NOME de coluna entre conceitos diferentes no schema legado, não um
 * vínculo real (join `fornecedores.gid = grupo_desc.gid` bate 0 linhas).
 * DELETE aqui é realmente livre — sem guarda de FK/uso, como a spec previu
 * pro caso de nada ser encontrado.
 *
 * As correções do Rito estão marcadas 🔴 R-1..R-2:
 *  R-1 PUT/DELETE checam `rowCount` e devolvem 404 honesto.
 *  R-2 EM BRANCO PRESERVA no PUT via `montarSet` — o V1 fazia
 *      `UPDATE grupo_desc SET as-12-colunas-com-default-0`, então uma
 *      ficha parcial ZERAVA os 9 níveis de desconto não tocados. É dinheiro
 *      (o exemplo citado explicitamente na spec da missão).
 */

const GRUPO_DESC_COLUMNS = [
  "gid",
  "gde_nome",
  "gde_desc1",
  "gde_desc2",
  "gde_desc3",
  "gde_desc4",
  "gde_desc5",
  "gde_desc6",
  "gde_desc7",
  "gde_desc8",
  "gde_desc9",
] as const;

const SELECT_COLS = `gde_id, gid, gde_nome,
       gde_desc1, gde_desc2, gde_desc3, gde_desc4, gde_desc5,
       gde_desc6, gde_desc7, gde_desc8, gde_desc9`;

// ─── GET /grupo-desc ─────────────────────────────────────────────────────────
export async function listGrupoDescHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const { search } = req.query;
    const params: unknown[] = [];
    let query = `SELECT ${SELECT_COLS} FROM grupo_desc WHERE 1=1`;

    if (search) {
      params.push(`%${search}%`);
      query += ` AND (gid ILIKE $${params.length} OR gde_nome ILIKE $${params.length})`;
    }
    query += ` ORDER BY gde_id`;

    const result = await db(req).query(query, params);
    res.json({ success: true, data: result.rows });
  } catch (error: any) {
    console.error("❌ [GRUPO-DESC] list:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

// ─── GET /grupo-desc/:id ─────────────────────────────────────────────────────
export async function getGrupoDescHandler(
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
      `SELECT ${SELECT_COLS} FROM grupo_desc WHERE gde_id = $1`,
      [id],
    );
    if (!result.rows.length) {
      res
        .status(404)
        .json({ success: false, message: "Grupo de desconto não encontrado." });
      return;
    }
    res.json({ success: true, data: result.rows[0] });
  } catch (error: any) {
    console.error("❌ [GRUPO-DESC] get:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

// ─── POST /grupo-desc ────────────────────────────────────────────────────────
export async function createGrupoDescHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const {
      gid,
      gde_nome,
      gde_desc1 = 0,
      gde_desc2 = 0,
      gde_desc3 = 0,
      gde_desc4 = 0,
      gde_desc5 = 0,
      gde_desc6 = 0,
      gde_desc7 = 0,
      gde_desc8 = 0,
      gde_desc9 = 0,
    } = req.body;

    if (!String(gid ?? "").trim()) {
      res
        .status(400)
        .json({ success: false, message: "Identificador é obrigatório." });
      return;
    }

    // Duplicidade — checagem de APLICAÇÃO, racy (ver nota de topo do arquivo:
    // `gid` NÃO é UNIQUE no banco). Mantida por ser regra de negócio legítima
    // do V1, mesmo sem garantia real por trás.
    const dup = await db(req).query(
      `SELECT gde_id FROM grupo_desc WHERE gid = $1`,
      [String(gid).trim()],
    );
    if (dup.rows.length > 0) {
      res.status(400).json({
        success: false,
        message: "Já existe um grupo com este identificador.",
      });
      return;
    }

    const result = await db(req).query(
      `INSERT INTO grupo_desc (gid, gde_nome, gde_desc1, gde_desc2, gde_desc3, gde_desc4, gde_desc5, gde_desc6, gde_desc7, gde_desc8, gde_desc9)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
       RETURNING gde_id`,
      [
        String(gid).trim(),
        gde_nome?.trim() || "",
        gde_desc1,
        gde_desc2,
        gde_desc3,
        gde_desc4,
        gde_desc5,
        gde_desc6,
        gde_desc7,
        gde_desc8,
        gde_desc9,
      ],
    );

    res.json({
      success: true,
      message: "Grupo de desconto criado com sucesso!",
      id: result.rows[0].gde_id,
    });
  } catch (error: any) {
    console.error("❌ [GRUPO-DESC] create:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

// ─── PUT /grupo-desc/:id ──────────────────────────────────────────────────────
export async function updateGrupoDescHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const id = parseIdPositivo(req.params.id);
    if (id === null) {
      res.status(400).json({ success: false, message: MSG_ID_INVALIDO });
      return;
    }

    // Duplicidade só quando `gid` VEM no body (mesma disciplina "só valida o
    // que veio" do PUT parcial) — evita 1 SELECT extra em todo PUT que não
    // toca o identificador.
    if (Object.prototype.hasOwnProperty.call(req.body, "gid")) {
      const gid = String(req.body.gid ?? "").trim();
      if (!gid) {
        res
          .status(400)
          .json({ success: false, message: "Identificador é obrigatório." });
        return;
      }
      const dup = await db(req).query(
        `SELECT gde_id FROM grupo_desc WHERE gid = $1 AND gde_id != $2`,
        [gid, id],
      );
      if (dup.rows.length > 0) {
        res.status(400).json({
          success: false,
          message: "Já existe outro grupo com este identificador.",
        });
        return;
      }
    }

    // 🔴 R-2 — "EM BRANCO PRESERVA": o V1 fazia
    // `UPDATE grupo_desc SET gid=$1, gde_nome=$2, gde_desc1..9=$3..$11` com
    // TODOS os campos sempre presentes (default 0 no destructuring) — uma
    // ficha parcial ZERAVA os 9 níveis de desconto não tocados. Exemplo
    // citado explicitamente na spec da missão.
    const { setSql, params, tocou } = montarSet(req.body, GRUPO_DESC_COLUMNS, {
      colunasNumericas: GRUPO_DESC_NUMERICAS,
    });

    if (!tocou) {
      res.json({
        success: true,
        message: "Grupo de desconto atualizado com sucesso!",
      });
      return;
    }

    const result = await db(req).query(
      `UPDATE grupo_desc SET ${setSql} WHERE gde_id=$${params.length + 1}`,
      [...params, id],
    );

    // 🔴 R-1 — o V1 respondia 200 mesmo sem afetar nenhuma linha.
    if (result.rowCount === 0) {
      res.status(404).json({
        success: false,
        message: "Grupo de desconto não encontrado.",
      });
      return;
    }

    res.json({
      success: true,
      message: "Grupo de desconto atualizado com sucesso!",
    });
  } catch (error: any) {
    console.error("❌ [GRUPO-DESC] update:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

// ─── DELETE /grupo-desc/:id ──────────────────────────────────────────────────
// HARD delete. Medição no banco: NENHUMA FK e NENHUM uso solto real aponta
// pra `grupo_desc` (ver nota de topo do arquivo) — DELETE é realmente livre,
// sem guarda nenhuma (a spec previu explicitamente este caso).
export async function deleteGrupoDescHandler(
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
      `DELETE FROM grupo_desc WHERE gde_id = $1`,
      [id],
    );

    if (result.rowCount === 0) {
      res.status(404).json({
        success: false,
        message: "Grupo de desconto não encontrado.",
      });
      return;
    }

    res.json({
      success: true,
      message: "Grupo de desconto excluído com sucesso!",
    });
  } catch (error: any) {
    console.error("❌ [GRUPO-DESC] delete:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

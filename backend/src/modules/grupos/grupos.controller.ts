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
const GRUPOS_NUMERICAS = ["gru_codigo", "gru_percomiss"] as const;

const MSG_ID_INVALIDO =
  "Código inválido — deve ser um número inteiro positivo.";

/**
 * `grupos` (Grupos de Produtos) — porte dos 5 endpoints do V1
 * (`RepOne/backend/src/modules/grupos/grupos.controller.ts`).
 *
 * Medição no banco (2026-08-03 — CONTRADIZ o recon): `grupos` tem 5 colunas
 * e **NENHUMA CONSTRAINT — nem PK** (`gru_codigo` só tem sequence +
 * um índice NÃO-único). O recon dizia "PK gru_codigo"; a medição é a
 * verdade. Hoje são 144 códigos distintos em 144 linhas (sem duplicata, por
 * sorte) — `WHERE gru_codigo = $1` continua semanticamente correto
 * enquanto isso segurar, mas nada no banco garante que vá continuar. Fora
 * do escopo desta missão criar a PK que falta (proibido rodar DDL); fica
 * anotado pro schema greenfield.
 *
 * `gid` (varchar) existe na tabela mas está **vazio em todas as 144
 * linhas** (medido) e não é usado por V1 nem pelo `GrupoForm` do frontend —
 * mesma decisão de `set_regiao`/`gid` em `setores`: fora do contrato.
 *
 * As correções do Rito estão marcadas 🔴 R-1..R-3:
 *  R-1 PUT/DELETE checam `rowCount` e devolvem 404 honesto.
 *  R-2 EM BRANCO PRESERVA no PUT via `montarSet` — o V1 fazia
 *      `UPDATE grupos SET todas-as-colunas`, então uma ficha parcial ZERAVA
 *      `gru_percomiss` (% de comissão) não tocado. É dinheiro.
 *  R-3 DELETE: `grupos` NÃO TEM FK apontando pra ela (medição confirma) —
 *      o `catch(23503)` do V1 é código morto aqui. Uso real solto: 8.107
 *      produtos (`cad_prod.pro_grupo`) apontam pra um `gru_codigo` sem
 *      barreira nenhuma no banco. Conta os produtos ANTES de apagar e
 *      devolve 409 honesto com a contagem — mesma disciplina do DELETE de
 *      vendedor (`sellers.controller.ts`).
 */

const GRUPOS_COLUMNS = [
  "gru_nome",
  "gru_percomiss",
  "gru_usa_percomiss",
] as const;

// ─── GET /grupos ─────────────────────────────────────────────────────────────
export async function listGruposHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const { search } = req.query;
    const params: unknown[] = [];
    let query = `SELECT gru_codigo, gru_nome, gru_percomiss, gru_usa_percomiss FROM grupos WHERE 1=1`;

    if (search) {
      params.push(`%${search}%`);
      query += ` AND gru_nome ILIKE $${params.length}`;
    }
    query += ` ORDER BY gru_nome`;

    const result = await db(req).query(query, params);
    res.json({ success: true, data: result.rows });
  } catch (error: any) {
    console.error("❌ [GRUPOS] list:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

// ─── GET /grupos/:id ─────────────────────────────────────────────────────────
export async function getGrupoHandler(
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
      `SELECT gru_codigo, gru_nome, gru_percomiss, gru_usa_percomiss FROM grupos WHERE gru_codigo = $1`,
      [id],
    );
    if (!result.rows.length) {
      res
        .status(404)
        .json({ success: false, message: "Grupo não encontrado." });
      return;
    }
    res.json({ success: true, data: result.rows[0] });
  } catch (error: any) {
    console.error("❌ [GRUPOS] get:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

// ─── POST /grupos ────────────────────────────────────────────────────────────
export async function createGrupoHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const { gru_nome, gru_percomiss, gru_usa_percomiss } = req.body;
    if (!String(gru_nome ?? "").trim()) {
      res
        .status(400)
        .json({ success: false, message: "Nome do grupo é obrigatório." });
      return;
    }

    const result = await db(req).query(
      `INSERT INTO grupos (gru_nome, gru_percomiss, gru_usa_percomiss) VALUES ($1, $2, $3) RETURNING gru_codigo`,
      [String(gru_nome).trim(), gru_percomiss || 0, gru_usa_percomiss === true],
    );

    res.json({
      success: true,
      message: "Grupo criado com sucesso!",
      id: result.rows[0].gru_codigo,
    });
  } catch (error: any) {
    console.error("❌ [GRUPOS] create:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

// ─── PUT /grupos/:id ─────────────────────────────────────────────────────────
export async function updateGrupoHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const id = parseIdPositivo(req.params.id);
    if (id === null) {
      res.status(400).json({ success: false, message: MSG_ID_INVALIDO });
      return;
    }

    // 🔴 R-2 — "EM BRANCO PRESERVA": o V1 fazia
    // `UPDATE grupos SET gru_nome=$1, gru_percomiss=$2, gru_usa_percomiss=$3`
    // sempre com os 3, então editar só o nome zerava a comissão. É dinheiro.
    const { setSql, params, tocou } = montarSet(req.body, GRUPOS_COLUMNS, {
      colunasNumericas: GRUPOS_NUMERICAS,
    });

    if (!tocou) {
      res.json({ success: true, message: "Grupo atualizado com sucesso!" });
      return;
    }

    const result = await db(req).query(
      `UPDATE grupos SET ${setSql} WHERE gru_codigo=$${params.length + 1}`,
      [...params, id],
    );

    // 🔴 R-1 — o V1 respondia 200 mesmo sem afetar nenhuma linha.
    if (result.rowCount === 0) {
      res
        .status(404)
        .json({ success: false, message: "Grupo não encontrado." });
      return;
    }

    res.json({ success: true, message: "Grupo atualizado com sucesso!" });
  } catch (error: any) {
    console.error("❌ [GRUPOS] update:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

// ─── DELETE /grupos/:id ──────────────────────────────────────────────────────
export async function deleteGrupoHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const id = parseIdPositivo(req.params.id);
    if (id === null) {
      res.status(400).json({ success: false, message: MSG_ID_INVALIDO });
      return;
    }

    // 🔴 R-3 — sem FK nenhuma barrando (medição no banco), o `catch(23503)`
    // do V1 é código morto. Conta o uso solto ANTES de apagar
    // (`cad_prod.pro_grupo`, 8.107 produtos preenchidos no total) e devolve
    // 409 honesto — mesma disciplina do DELETE de vendedor.
    const produtos = await db(req).query(
      `SELECT COUNT(*)::int AS total FROM cad_prod WHERE pro_grupo = $1`,
      [id],
    );
    const totalProdutos = produtos.rows[0]?.total ?? 0;
    if (totalProdutos > 0) {
      res.status(409).json({
        success: false,
        message: `Este grupo possui ${totalProdutos} produto(s) vinculado(s) — não é possível excluir.`,
      });
      return;
    }

    const result = await db(req).query(
      `DELETE FROM grupos WHERE gru_codigo = $1`,
      [id],
    );

    if (result.rowCount === 0) {
      res
        .status(404)
        .json({ success: false, message: "Grupo não encontrado." });
      return;
    }

    res.json({ success: true, message: "Grupo excluído com sucesso!" });
  } catch (error: any) {
    console.error("❌ [GRUPOS] delete:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

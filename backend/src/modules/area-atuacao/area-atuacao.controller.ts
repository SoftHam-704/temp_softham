import { Request, Response } from "express";
import { db } from "../../shared/db";
import { parseIdPositivo } from "../../shared/idsPg";
import { isConstraintViolation } from "../../shared/pgErrors";

/**
 * `area-atuacao` — CATÁLOGO FECHADO, mantido pela SoftHam.
 *
 * ── O QUE É (e por que é diferente de todo o resto) ────────────────────────
 * Segmentos de mercado que o CLIENTE atende (`AGRICOLA-JOHN DEERE`,
 * `LINHA LEVE`, `MOTO`…). O REP marca quais valem pra cada cliente, na ficha
 * dele; a LISTA em si não é dele.
 *
 * 🔴 A tabela mestra é **GLOBAL**: `public.area_atu` — fora do schema do
 * tenant, como `public.cidades`. Em produção o `public` é compartilhado pelos
 * 31 tenants, então essa lista é **da frota inteira**. Só o vínculo
 * `softhamdev.atua_cli` (cliente × área) é do tenant.
 *
 * ⚠️ Precisão (medido 2026-08-05, corrigindo o que eu tinha afirmado antes):
 * existe TAMBÉM uma `area_atu` dentro de cada schema de tenant — 35 delas em
 * produção. **Elas são resíduo da migração do Firebird**, não o catálogo: os
 * vínculos reais casam com o `public` (no `softham`: 8 de 10 batem com
 * `public.area_atu`, só 2 com a cópia local). Ou seja, o V1 está certo em
 * escrever no `public`; a cópia por tenant é lixo herdado, junto com a
 * sequence fantasma `public.gen_area_atu_id` (nunca usada). **Não ler nem
 * escrever nas cópias de tenant.** No schema greenfield elas não nascem.
 *
 * ⚠️ E o uso REAL na frota é pequeno: 14 vínculos somando 7 tenants
 * (tenant A 10 · tenant B 3 · tenant C 1 · demais tenants
 * com ZERO). É funcionalidade de nicho — o que não a torna menos correta,
 * mas evita superdimensionar investimento nela.
 *
 * ── A DECISÃO DE ARQUITETURA JÁ ESTAVA TOMADA ─────────────────────────────
 * Eu tinha levantado isto como pergunta aberta pro Hamilton (global admin-only
 * × por tenant × read-only). Ao ler o V1, a resposta estava escrita no próprio
 * código, deliberada e com mensagem pro usuário: catálogo fechado, **escrita
 * só de `superadmin`**, leitura livre pra qualquer logado. Não é buraco de
 * segurança — é design. Portado FIEL.
 *
 * A pergunta que continua aberta (pro schema greenfield, não pra hoje): se
 * essa taxonomia deveria mesmo ser global ou descer pro tenant. Enquanto for
 * global, o gate de superadmin é o que impede um REP de mexer na lista dos
 * outros 30.
 *
 * ── 🔴 ACHADO DO LABORATÓRIO (medido 2026-08-05) ──────────────────────────
 * O `public.area_atu` do `repone` **não tem um id em comum** com o da
 * produção: lá são 51 áreas (ids 0–57, `AMARELA-JCB`, `LINHA LEVE`, `MOTO`…),
 * aqui são 59 (ids 59–118, a família `AGRICOLA-*`). Os vínculos que vieram no
 * clone apontam pros ids ANTIGOS ⇒ **9 dos 13 vínculos são órfãos aqui**
 * (na produção são 2 de 10). **É inconsistência do NOSSO laboratório, não
 * defeito do V1** — quem for provar o vínculo cliente×área precisa saber
 * disso antes de achar que achou um bug.
 */

/** Mensagem única do catálogo fechado — o texto é do V1, e é bom: explica e
 *  diz o que fazer, em vez de só negar. */
const MSG_FECHADO =
  "Áreas de atuação são mantidas pela equipe SoftHam. " +
  "Solicite ao suporte se precisar adicionar uma área nova.";

/** Porteiro da escrita. Leitura é livre; criar/editar/excluir é superadmin. */
function exigeSuperadmin(req: Request, res: Response): boolean {
  if (req.user?.role !== "superadmin") {
    res
      .status(403)
      .json({ success: false, code: "CATALOGO_FECHADO", message: MSG_FECHADO });
    return false;
  }
  return true;
}

/** R-2 — id inválido virava `parseInt` cru direto no bind. */
function idOuErro(req: Request, res: Response): number | null {
  const id = parseIdPositivo(req.params.id);
  if (id === null) {
    res.status(400).json({ success: false, message: "Código inválido." });
    return null;
  }
  return id;
}

// ─── GET /area-atuacao ───────────────────────────────────────────────────────
export async function listAreaAtuacaoHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const { search } = req.query;
    const params: unknown[] = [];
    let query = `SELECT atu_id, atu_descricao, atu_sel FROM public.area_atu WHERE 1=1`;
    if (search) {
      params.push(`%${String(search)}%`);
      query += ` AND atu_descricao ILIKE $${params.length}`;
    }
    query += ` ORDER BY atu_descricao`;
    const result = await db(req).query(query, params);
    res.json({ success: true, data: result.rows });
  } catch (error: any) {
    console.error("❌ [AREA-ATUACAO] list:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

// ─── GET /area-atuacao/:id ───────────────────────────────────────────────────
export async function getAreaAtuacaoHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const id = idOuErro(req, res);
    if (id === null) return;
    const result = await db(req).query(
      `SELECT atu_id, atu_descricao, atu_sel FROM public.area_atu WHERE atu_id = $1`,
      [id],
    );
    if (!result.rows.length) {
      res
        .status(404)
        .json({ success: false, message: "Área de atuação não encontrada." });
      return;
    }
    res.json({ success: true, data: result.rows[0] });
  } catch (error: any) {
    console.error("❌ [AREA-ATUACAO] get:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

// ─── POST /area-atuacao ──────────────────────────────────────────────────────
export async function createAreaAtuacaoHandler(
  req: Request,
  res: Response,
): Promise<void> {
  if (!exigeSuperadmin(req, res)) return;
  try {
    const { atu_descricao, atu_sel } = req.body ?? {};
    const desc = String(atu_descricao ?? "").trim();
    if (!desc) {
      res
        .status(400)
        .json({ success: false, message: "Descrição é obrigatória." });
      return;
    }
    // R-3 — `atu_descricao` é varchar(60) e o V1 mandava direto: o Postgres
    // estourava cru na cara de quem digitou demais.
    if (desc.length > 60) {
      res.status(400).json({
        success: false,
        message: "Descrição excede o limite de 60 caracteres.",
      });
      return;
    }
    const result = await db(req).query(
      `INSERT INTO public.area_atu (atu_descricao, atu_sel) VALUES ($1, $2) RETURNING atu_id`,
      [desc, atu_sel || "S"],
    );
    res.json({
      success: true,
      message: "Área de atuação criada com sucesso!",
      id: result.rows[0].atu_id,
    });
  } catch (error: any) {
    console.error("❌ [AREA-ATUACAO] create:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

// ─── PUT /area-atuacao/:id ───────────────────────────────────────────────────
export async function updateAreaAtuacaoHandler(
  req: Request,
  res: Response,
): Promise<void> {
  if (!exigeSuperadmin(req, res)) return;
  try {
    const id = idOuErro(req, res);
    if (id === null) return;
    const { atu_descricao, atu_sel } = req.body ?? {};
    const desc = String(atu_descricao ?? "").trim();
    if (!desc) {
      res
        .status(400)
        .json({ success: false, message: "Descrição é obrigatória." });
      return;
    }
    if (desc.length > 60) {
      res.status(400).json({
        success: false,
        message: "Descrição excede o limite de 60 caracteres.",
      });
      return;
    }
    const result = await db(req).query(
      `UPDATE public.area_atu SET atu_descricao = $1, atu_sel = $2 WHERE atu_id = $3`,
      [desc, atu_sel || "S", id],
    );
    // R-1 — o V1 respondia "atualizada com sucesso" mesmo sem afetar linha.
    if (result.rowCount === 0) {
      res
        .status(404)
        .json({ success: false, message: "Área de atuação não encontrada." });
      return;
    }
    res.json({
      success: true,
      message: "Área de atuação atualizada com sucesso!",
    });
  } catch (error: any) {
    console.error("❌ [AREA-ATUACAO] update:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

// ─── DELETE /area-atuacao/:id ────────────────────────────────────────────────
export async function deleteAreaAtuacaoHandler(
  req: Request,
  res: Response,
): Promise<void> {
  if (!exigeSuperadmin(req, res)) return;
  try {
    const id = idOuErro(req, res);
    if (id === null) return;

    // R-4 — excluir uma área GLOBAL some com ela pra todo mundo. O V1 confiava
    // só no erro de FK, e `atua_cli` (o vínculo) NÃO tem FK pra `area_atu`
    // (medido) — ou seja, a proteção não existia: apagar deixava vínculo órfão
    // em silêncio, que é exatamente o estado que encontramos no laboratório.
    // Contar o uso ANTES é a única proteção real.
    const uso = await db(req).query(
      `SELECT COUNT(*)::int AS total FROM atua_cli WHERE atu_atuaid = $1`,
      [id],
    );
    const total = uso.rows[0]?.total ?? 0;
    if (total > 0) {
      res.status(409).json({
        success: false,
        message: `Esta área está vinculada a ${total} cliente(s) — desvincule antes de excluir.`,
      });
      return;
    }

    const result = await db(req).query(
      `DELETE FROM public.area_atu WHERE atu_id = $1 RETURNING atu_id`,
      [id],
    );
    if (!result.rows.length) {
      res
        .status(404)
        .json({ success: false, message: "Área de atuação não encontrada." });
      return;
    }
    res.json({
      success: true,
      message: "Área de atuação excluída com sucesso!",
    });
  } catch (error: any) {
    if (isConstraintViolation(error)) {
      res.status(409).json({
        success: false,
        message: "Área em uso — não é possível excluir.",
      });
      return;
    }
    console.error("❌ [AREA-ATUACAO] delete:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

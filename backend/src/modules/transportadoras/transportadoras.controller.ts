import { Request, Response } from "express";
import { db } from "../../shared/db";
import { montarSet } from "../../shared/upsertParcial";
import { isValidCNPJ } from "../../shared/cnpj";
import { parseIdPositivo } from "../../shared/idsPg";

/* Colunas NUMÉRICAS — nelas, `''` (campo esvaziado pelo REP) vira `null` em
   vez de ir cru pro Postgres, que responderia
   `invalid input syntax for type integer: ""` e derrubaria o save inteiro
   (bug achado na ficha de Indústrias, Hamilton 2026-08-28 — o mesmo helper
   `montarSet` serve todos os CRUDs, então o buraco era de todos).
   Lista extraída do `information_schema`, não escrita à mão. */
const TRANSPORTADORA_NUMERICAS = ["tra_codigo"] as const;

const MSG_ID_INVALIDO =
  "Código inválido — deve ser um número inteiro positivo.";

/**
 * `transportadora` (nome no SINGULAR na tabela — medição no banco) — porte
 * dos 5 endpoints do V1
 * (`RepOne/backend/src/modules/transportadoras/transportadoras.controller.ts`).
 *
 * Medição no banco (2026-08-03): 13 colunas, 61 linhas, PK `tra_codigo`,
 * SEM coluna de status (por isso HARD-delete é a única opção — não existe
 * "inativar"). `tra_cgc varchar(50)`.
 *
 * As correções do Rito estão marcadas 🔴 R-1..R-4:
 *  R-1 PUT/DELETE checam `rowCount` e devolvem 404 honesto.
 *  R-2 EM BRANCO PRESERVA no PUT via `montarSet`.
 *  R-3 GET /:id troca `SELECT *` por colunas explícitas (as 13 medidas) —
 *      contrato estável mesmo se a tabela ganhar coluna nova amanhã.
 *  R-4 `tra_cgc` validado com dígito verificador (`shared/cnpj.ts:isValidCNPJ`,
 *      mesmo critério do `br-format.ts` do frontend) e gravado SÓ com
 *      dígitos. Medição no banco (61 transportadoras): 12 com `tra_cgc`
 *      vazio + 3 com valor corrompido/inválido (ex.: "08..83.1.3/45/0-00")
 *      — 15/61 (24%) quebrariam se a validação fosse aplicada a TODA
 *      gravação. Mesma solução de `ven_codusu` em `sellers`: valida só
 *      quando o valor MUDA (create: sempre "muda"; update: só se o dígito
 *      novo for diferente do que já está gravado). Registro legado
 *      corrompido continua editável em todos os OUTROS campos sem ser
 *      barrado por um CNPJ que ninguém está tentando corrigir agora.
 *
 * Uso solto medido (correção nº8 da spec — sem FK nenhuma pra `transportadora`,
 * igual `grupos`/`grupo_desc`, mas aqui HÁ uso real): `pedidos.ped_transp`
 * preenchido em 5.882 linhas e `cli_ind.cli_transportadora` em 367 — ambas
 * colunas soltas, sem FK. DELETE conta as duas ANTES de apagar e devolve 409
 * honesto com a contagem, mesma disciplina do DELETE de vendedor/grupo.
 */

const TRANSPORTADORA_COLUMNS = [
  "tra_nome",
  "tra_endereco",
  "tra_bairro",
  "tra_cidade",
  "tra_uf",
  "tra_cep",
  "tra_fone",
  "tra_cgc",
  "tra_inscricao",
  "tra_email",
  "tra_contato",
  "tra_obs",
] as const;

const SELECT_COLS = `tra_codigo, tra_nome, tra_endereco, tra_bairro, tra_cidade,
       tra_uf, tra_cep, tra_fone, tra_cgc, tra_inscricao, tra_email,
       tra_contato, tra_obs`;

/**
 * 🔴 R-4 — valida o CNPJ SÓ quando há valor (campo opcional, igual V1) e o
 * chamador decidiu que ele MUDOU (ver create/update abaixo). Devolve
 * mensagem amigável ou `null`. Nunca deixa o Postgres estourar cru.
 */
function validarCgc(cgcDigits: string): string | null {
  if (!cgcDigits) return null; // vazio é permitido — campo opcional
  if (!isValidCNPJ(cgcDigits)) return "CNPJ inválido.";
  return null;
}

// ─── GET /transportadoras ────────────────────────────────────────────────────
export async function listTransportadorasHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const { search } = req.query;
    const params: unknown[] = [];
    let query = `SELECT tra_codigo, tra_nome, tra_cidade, tra_uf, tra_fone, tra_email, tra_contato FROM transportadora WHERE 1=1`;

    if (search) {
      params.push(`%${search}%`);
      query += ` AND (tra_nome ILIKE $${params.length} OR tra_cidade ILIKE $${params.length})`;
    }
    query += ` ORDER BY tra_nome`;

    const result = await db(req).query(query, params);
    res.json({ success: true, data: result.rows });
  } catch (error: any) {
    console.error("❌ [TRANSPORTADORAS] list:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

// ─── GET /transportadoras/:id ────────────────────────────────────────────────
export async function getTransportadoraHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const id = parseIdPositivo(req.params.id);
    if (id === null) {
      res.status(400).json({ success: false, message: MSG_ID_INVALIDO });
      return;
    }

    // 🔴 R-3 — colunas explícitas, nunca SELECT *.
    const result = await db(req).query(
      `SELECT ${SELECT_COLS} FROM transportadora WHERE tra_codigo = $1`,
      [id],
    );
    if (!result.rows.length) {
      res
        .status(404)
        .json({ success: false, message: "Transportadora não encontrada." });
      return;
    }
    res.json({ success: true, data: result.rows[0] });
  } catch (error: any) {
    console.error("❌ [TRANSPORTADORAS] get:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

// ─── POST /transportadoras ───────────────────────────────────────────────────
export async function createTransportadoraHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const {
      tra_nome,
      tra_endereco,
      tra_bairro,
      tra_cidade,
      tra_uf,
      tra_cep,
      tra_fone,
      tra_cgc,
      tra_inscricao,
      tra_email,
      tra_contato,
      tra_obs,
    } = req.body;

    if (!String(tra_nome ?? "").trim()) {
      res.status(400).json({
        success: false,
        message: "Nome da transportadora é obrigatório.",
      });
      return;
    }

    // R-4 — create: valor novo "sempre muda" (não existe atual). Grava só dígitos.
    const cgcDigits = String(tra_cgc ?? "").replace(/\D/g, "");
    const erroCgc = validarCgc(cgcDigits);
    if (erroCgc) {
      res.status(400).json({ success: false, message: erroCgc });
      return;
    }

    const result = await db(req).query(
      `INSERT INTO transportadora (tra_nome, tra_endereco, tra_bairro, tra_cidade, tra_uf, tra_cep, tra_fone, tra_cgc, tra_inscricao, tra_email, tra_contato, tra_obs)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING tra_codigo`,
      [
        String(tra_nome).trim(),
        tra_endereco || "",
        tra_bairro || "",
        tra_cidade || "",
        tra_uf || "",
        tra_cep || "",
        tra_fone || "",
        cgcDigits,
        tra_inscricao || "",
        tra_email || "",
        tra_contato || "",
        tra_obs || "",
      ],
    );

    res.json({
      success: true,
      message: "Transportadora criada com sucesso!",
      id: result.rows[0].tra_codigo,
    });
  } catch (error: any) {
    console.error("❌ [TRANSPORTADORAS] create:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

// ─── PUT /transportadoras/:id ────────────────────────────────────────────────
export async function updateTransportadoraHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const id = parseIdPositivo(req.params.id);
    if (id === null) {
      res.status(400).json({ success: false, message: MSG_ID_INVALIDO });
      return;
    }

    const body = { ...req.body } as Record<string, unknown>;

    // R-4 — valida o CNPJ só quando `tra_cgc` VEM no body E o dígito é
    // DIFERENTE do que já está gravado (mesmo padrão de `ven_codusu` em
    // `sellers`). Grava só dígitos — normaliza o body ANTES do montarSet.
    if (Object.prototype.hasOwnProperty.call(body, "tra_cgc")) {
      const novoDigits = String(body.tra_cgc ?? "").replace(/\D/g, "");

      const atual = await db(req).query(
        `SELECT tra_cgc FROM transportadora WHERE tra_codigo = $1`,
        [id],
      );
      const atualDigits = String(atual.rows[0]?.tra_cgc ?? "").replace(
        /\D/g,
        "",
      );

      if (novoDigits !== atualDigits) {
        const erroCgc = validarCgc(novoDigits);
        if (erroCgc) {
          res.status(400).json({ success: false, message: erroCgc });
          return;
        }
      }
      body.tra_cgc = novoDigits;
    }

    // 🔴 R-2 — "EM BRANCO PRESERVA": o V1 fazia
    // `UPDATE transportadora SET as-12-colunas` sempre, então uma ficha
    // parcial apagava telefone/contato/etc não tocado pelo REP.
    const { setSql, params, tocou } = montarSet(body, TRANSPORTADORA_COLUMNS, {
      colunasNumericas: TRANSPORTADORA_NUMERICAS,
    });

    if (!tocou) {
      res.json({
        success: true,
        message: "Transportadora atualizada com sucesso!",
      });
      return;
    }

    const result = await db(req).query(
      `UPDATE transportadora SET ${setSql} WHERE tra_codigo=$${params.length + 1}`,
      [...params, id],
    );

    // 🔴 R-1 — o V1 respondia 200 mesmo sem afetar nenhuma linha.
    if (result.rowCount === 0) {
      res.status(404).json({
        success: false,
        message: "Transportadora não encontrada.",
      });
      return;
    }

    res.json({
      success: true,
      message: "Transportadora atualizada com sucesso!",
    });
  } catch (error: any) {
    console.error("❌ [TRANSPORTADORAS] update:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

// ─── DELETE /transportadoras/:id ─────────────────────────────────────────────
// HARD delete (não existe coluna de status). Sem FK nenhuma no banco (medição
// confirma — igual `grupos`/`grupo_desc`), mas aqui HÁ uso solto real e
// substancial: `pedidos.ped_transp` e `cli_ind.cli_transportadora`. Conta os
// dois ANTES de apagar e devolve 409 honesto com a contagem.
export async function deleteTransportadoraHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const id = parseIdPositivo(req.params.id);
    if (id === null) {
      res.status(400).json({ success: false, message: MSG_ID_INVALIDO });
      return;
    }

    const [pedidos, clientesInd] = await Promise.all([
      db(req).query(
        `SELECT COUNT(*)::int AS total FROM pedidos WHERE ped_transp = $1`,
        [id],
      ),
      db(req).query(
        `SELECT COUNT(*)::int AS total FROM cli_ind WHERE cli_transportadora = $1`,
        [id],
      ),
    ]);
    const totalPedidos = pedidos.rows[0]?.total ?? 0;
    const totalClientes = clientesInd.rows[0]?.total ?? 0;

    if (totalPedidos > 0 || totalClientes > 0) {
      const partes: string[] = [];
      if (totalPedidos > 0) partes.push(`${totalPedidos} pedido(s)`);
      if (totalClientes > 0)
        partes.push(`${totalClientes} vínculo(s) de cliente/indústria`);
      res.status(409).json({
        success: false,
        message: `Esta transportadora possui ${partes.join(" e ")} — não é possível excluir.`,
      });
      return;
    }

    const result = await db(req).query(
      `DELETE FROM transportadora WHERE tra_codigo = $1`,
      [id],
    );

    if (result.rowCount === 0) {
      res.status(404).json({
        success: false,
        message: "Transportadora não encontrada.",
      });
      return;
    }

    res.json({
      success: true,
      message: "Transportadora excluída com sucesso!",
    });
  } catch (error: any) {
    console.error("❌ [TRANSPORTADORAS] delete:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

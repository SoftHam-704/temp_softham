import { Request, Response } from "express";
import { db } from "../../shared/db";
import { schemaAtual } from "../../config/tenant";
import {
  agendaPodeEscrever,
  AGENDA_ESCRITA_DESLIGADA,
} from "./agenda.interruptores";
import {
  dataValida,
  validarEntrada,
  validarIntervalo,
  vazio,
  STATUS,
} from "./agenda.regras";

/**
 * Agenda do REP — leitura da lista/aviso e ESCRITA (Onda 2, item 2.2). Escopo: cada um vê e mexe só na SUA agenda
 * (`usuario_id` do token + `empresa_id`). Sem delegação nem visão de equipe: o V1 faz isso pela tabela
 * `agenda_delegacao`, que NÃO existe no `softhamdev` (decisão de nascer ou não é do Hamilton, ver modulo-agenda.md).
 *
 * Toda escrita passa por `liberarEscrita` (interruptor + lista de tenants, falha fechada). Leitura nunca.
 */

type Dono = { userId: number; empresaId: number | undefined };

/** Usuário do token ou 401. */
function dono(req: Request, res: Response): Dono | null {
  const userId = req.user?.userId;
  if (!userId) {
    res.status(401).json({ success: false, message: "Sessão inválida." });
    return null;
  }
  return { userId, empresaId: req.user?.empresaId };
}

/** Dono + escrita liberada para este tenant, ou resposta 403 já enviada. */
function liberarEscrita(req: Request, res: Response): Dono | null {
  const d = dono(req, res);
  if (!d) return null;
  if (!agendaPodeEscrever(schemaAtual())) {
    res.status(403).json({
      success: false,
      code: AGENDA_ESCRITA_DESLIGADA.codigo,
      message: AGENDA_ESCRITA_DESLIGADA.mensagem,
    });
    return null;
  }
  return d;
}

function idDaRota(req: Request, res: Response): number | null {
  const n = Number(req.params["id"]);
  if (!Number.isInteger(n) || n <= 0) {
    res.status(400).json({ success: false, message: "Compromisso inválido." });
    return null;
  }
  return n;
}

function falha(res: Response, rotulo: string, error: unknown): void {
  const m = error instanceof Error ? error.message : String(error);
  console.error(`❌ [AGENDA] ${rotulo}:`, m);
  res
    .status(500)
    .json({ success: false, message: "Não foi possível concluir agora." });
}

const COLUNAS_LISTA = `a.id, a.titulo, a.descricao, a.tipo, a.status, a.prioridade,
              a.data_inicio::text AS data_inicio, a.hora_inicio, a.hora_fim,
              a.cliente_id, c.cli_nomred AS cliente_nome,
              a.lembrete_ativo, a.lembrete_antes, a.vezes_adiada,
              a.concluido_em, a.notas_conclusao`;

/**
 * GET /agenda?de=&ate=&status=&tipo= — a lista do usuário.
 * Sem `de`/`ate`: o que está EM ABERTO (qualquer data, inclui atrasadas) + o que foi feito/marcado nos últimos 30 dias.
 */
export async function listaAgendaHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const d = dono(req, res);
    if (!d) return;
    const iv = validarIntervalo(req.query["de"], req.query["ate"]);
    if (iv.erro) {
      res.status(400).json({ success: false, message: iv.erro });
      return;
    }
    const params: unknown[] = [d.userId, d.empresaId];
    let where = "a.usuario_id = $1 AND a.empresa_id = $2";
    if (iv.de || iv.ate) {
      if (iv.de) {
        params.push(iv.de);
        where += ` AND a.data_inicio >= $${params.length}::date`;
      }
      if (iv.ate) {
        params.push(iv.ate);
        where += ` AND a.data_inicio <= $${params.length}::date`;
      }
    } else {
      where += ` AND (a.status IN ('pendente','em_andamento','adiada')
                      OR a.data_inicio >= CURRENT_DATE - 30)`;
    }
    const st = String(req.query["status"] ?? "");
    if (!vazio(st) && st !== "todos") {
      if (![...STATUS, "adiada"].includes(st as never)) {
        res.status(400).json({ success: false, message: "Situação inválida." });
        return;
      }
      params.push(st);
      where += ` AND a.status = $${params.length}`;
    }
    const tipo = String(req.query["tipo"] ?? "");
    if (!vazio(tipo) && tipo !== "todos") {
      params.push(tipo);
      where += ` AND a.tipo = $${params.length}`;
    }
    const r = await db(req).query(
      `SELECT ${COLUNAS_LISTA}
         FROM agenda a
         LEFT JOIN clientes c ON c.cli_codigo = a.cliente_id
        WHERE ${where}
        ORDER BY a.data_inicio ASC, a.hora_inicio ASC NULLS LAST, a.id ASC
        LIMIT 1000`,
      params,
    );
    res.json({ success: true, data: r.rows, total: r.rows.length });
  } catch (error) {
    falha(res, "lista", error);
  }
}

/** GET /agenda/:id */
export async function agendaPorIdHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const d = dono(req, res);
    const id = d && idDaRota(req, res);
    if (!d || !id) return;
    const r = await db(req).query(
      `SELECT ${COLUNAS_LISTA}
         FROM agenda a LEFT JOIN clientes c ON c.cli_codigo = a.cliente_id
        WHERE a.id = $1 AND a.usuario_id = $2 AND a.empresa_id = $3`,
      [id, d.userId, d.empresaId],
    );
    if (!r.rows.length) {
      res
        .status(404)
        .json({ success: false, message: "Compromisso não encontrado." });
      return;
    }
    res.json({ success: true, data: r.rows[0] });
  } catch (error) {
    falha(res, "por-id", error);
  }
}

/** POST /agenda */
export async function criarAgendaHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const d = liberarEscrita(req, res);
    if (!d) return;
    const v = validarEntrada(req.body, true);
    if (v.erros.length) {
      res
        .status(400)
        .json({
          success: false,
          message: v.erros[0].mensagem,
          campos: v.erros,
        });
      return;
    }
    const c = v.campos;
    const r = await db(req).query(
      `INSERT INTO agenda (usuario_id, empresa_id, titulo, descricao, tipo, data_inicio, hora_inicio, hora_fim,
                           status, prioridade, cliente_id, lembrete_ativo, lembrete_antes)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
       RETURNING id`,
      [
        d.userId,
        d.empresaId,
        c.titulo,
        c.descricao ?? null,
        c.tipo,
        c.data_inicio,
        c.hora_inicio ?? null,
        c.hora_fim ?? null,
        c.status,
        c.prioridade,
        c.cliente_id ?? null,
        c.lembrete_ativo,
        c.lembrete_antes,
      ],
    );
    res
      .status(201)
      .json({
        success: true,
        message: "Compromisso lançado.",
        data: { id: r.rows[0].id },
      });
  } catch (error) {
    falha(res, "criar", error);
  }
}

/** PUT /agenda/:id — «em branco preserva»; `limpar` apaga de propósito. */
export async function atualizarAgendaHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const d = liberarEscrita(req, res);
    const id = d && idDaRota(req, res);
    if (!d || !id) return;
    const v = validarEntrada(req.body, false);
    if (v.erros.length) {
      res
        .status(400)
        .json({
          success: false,
          message: v.erros[0].mensagem,
          campos: v.erros,
        });
      return;
    }
    const sets: string[] = [];
    const params: unknown[] = [];
    const por = (col: string, val: unknown) => {
      params.push(val);
      sets.push(`${col} = $${params.length}`);
    };
    const c = v.campos;
    if (c.titulo !== undefined) por("titulo", c.titulo);
    if (c.descricao !== undefined) por("descricao", c.descricao);
    if (c.tipo !== undefined) por("tipo", c.tipo);
    if (c.data_inicio !== undefined) por("data_inicio", c.data_inicio);
    if (c.hora_inicio !== undefined) por("hora_inicio", c.hora_inicio);
    if (c.hora_fim !== undefined) por("hora_fim", c.hora_fim);
    if (c.prioridade !== undefined) por("prioridade", c.prioridade);
    if (c.cliente_id !== undefined) por("cliente_id", c.cliente_id);
    if (c.lembrete_ativo !== undefined) por("lembrete_ativo", c.lembrete_ativo);
    if (c.lembrete_antes !== undefined) por("lembrete_antes", c.lembrete_antes);
    for (const col of v.limpar) sets.push(`${col} = NULL`);
    if (c.status !== undefined) {
      por("status", c.status);
      sets.push(
        c.status === "concluida"
          ? "concluido_em = COALESCE(concluido_em, NOW())"
          : "concluido_em = NULL",
      );
    }
    if (!sets.length) {
      res.status(400).json({ success: false, message: "Nada para atualizar." });
      return;
    }
    // mudou quando avisar → o aviso volta a valer
    if (
      c.data_inicio !== undefined ||
      c.hora_inicio !== undefined ||
      c.lembrete_antes !== undefined ||
      v.limpar.includes("hora_inicio")
    )
      sets.push("lembrete_enviado = false");
    sets.push("updated_at = NOW()");
    params.push(id, d.userId, d.empresaId);
    const r = await db(req).query(
      `UPDATE agenda SET ${sets.join(", ")}
        WHERE id = $${params.length - 2} AND usuario_id = $${params.length - 1} AND empresa_id = $${params.length}
        RETURNING id`,
      params,
    );
    if (!r.rows.length) {
      res
        .status(404)
        .json({ success: false, message: "Compromisso não encontrado." });
      return;
    }
    res.json({
      success: true,
      message: "Compromisso atualizado.",
      data: { id },
    });
  } catch (error) {
    falha(res, "atualizar", error);
  }
}

/** PATCH /agenda/:id/status — concluir, reabrir, cancelar. */
export async function statusAgendaHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const d = liberarEscrita(req, res);
    const id = d && idDaRota(req, res);
    if (!d || !id) return;
    const status = String(req.body?.status ?? "");
    if (!(STATUS as readonly string[]).includes(status)) {
      res.status(400).json({ success: false, message: "Situação inválida." });
      return;
    }
    const notas = vazio(req.body?.notas_conclusao)
      ? null
      : String(req.body.notas_conclusao).trim();
    const r = await db(req).query(
      `UPDATE agenda SET status = $1::varchar,
              concluido_em = CASE WHEN $1::varchar = 'concluida' THEN COALESCE(concluido_em, NOW()) ELSE NULL END,
              notas_conclusao = COALESCE($2, notas_conclusao),
              updated_at = NOW()
        WHERE id = $3 AND usuario_id = $4 AND empresa_id = $5
        RETURNING id, status`,
      [status, notas, id, d.userId, d.empresaId],
    );
    if (!r.rows.length) {
      res
        .status(404)
        .json({ success: false, message: "Compromisso não encontrado." });
      return;
    }
    res.json({
      success: true,
      message: "Situação atualizada.",
      data: r.rows[0],
    });
  } catch (error) {
    falha(res, "status", error);
  }
}

/** PATCH /agenda/:id/adiar — só move data/hora; o status NÃO muda (estranheza nº 1 do V1). */
export async function adiarAgendaHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const d = liberarEscrita(req, res);
    const id = d && idDaRota(req, res);
    if (!d || !id) return;
    const nova = req.body?.nova_data;
    if (!dataValida(nova)) {
      res
        .status(400)
        .json({ success: false, message: "Informe a nova data (AAAA-MM-DD)." });
      return;
    }
    const v = validarEntrada({ hora_inicio: req.body?.nova_hora }, false);
    if (v.erros.length) {
      res.status(400).json({ success: false, message: v.erros[0].mensagem });
      return;
    }
    const r = await db(req).query(
      `UPDATE agenda SET
              data_original = COALESCE(data_original, data_inicio),
              data_inicio = $1,
              hora_inicio = COALESCE($2::time, hora_inicio),
              vezes_adiada = COALESCE(vezes_adiada, 0) + 1,
              lembrete_enviado = false,
              updated_at = NOW()
        WHERE id = $3 AND usuario_id = $4 AND empresa_id = $5
          AND status IN ('pendente','em_andamento')
        RETURNING id`,
      [nova, v.campos.hora_inicio ?? null, id, d.userId, d.empresaId],
    );
    if (!r.rows.length) {
      res
        .status(404)
        .json({
          success: false,
          message: "Compromisso em aberto não encontrado.",
        });
      return;
    }
    res.json({ success: true, message: `Adiado para ${nova}.`, data: { id } });
  } catch (error) {
    falha(res, "adiar", error);
  }
}

/** DELETE /agenda/:id — HARD delete do compromisso do próprio usuário (como no V1). */
export async function excluirAgendaHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const d = liberarEscrita(req, res);
    const id = d && idDaRota(req, res);
    if (!d || !id) return;
    const r = await db(req).query(
      `DELETE FROM agenda WHERE id = $1 AND usuario_id = $2 AND empresa_id = $3 RETURNING titulo`,
      [id, d.userId, d.empresaId],
    );
    if (!r.rows.length) {
      res
        .status(404)
        .json({ success: false, message: "Compromisso não encontrado." });
      return;
    }
    res.json({ success: true, message: `«${r.rows[0].titulo}» excluído.` });
  } catch (error) {
    if ((error as { code?: string })?.code === "23503") {
      res.status(409).json({
        success: false,
        message:
          "Este compromisso tem desdobramentos ligados a ele e não pode ser excluído.",
      });
      return;
    }
    falha(res, "excluir", error);
  }
}

/**
 * GET /agenda/avisos — compromissos COM HORA cuja hora de avisar já chegou e ainda não foram dispensados.
 * Janela: do `lembrete_antes` antes do início até 1 hora depois do início (passou disso, não é mais aviso: é atraso,
 * que mora na lista). Tarefa sem hora não gera aviso.
 */
export async function avisosAgendaHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const d = dono(req, res);
    if (!d) return;
    const r = await db(req).query(
      `SELECT id, titulo, tipo, data_inicio::text AS data_inicio, hora_inicio, lembrete_antes,
              ROUND(EXTRACT(EPOCH FROM ((data_inicio + hora_inicio) - LOCALTIMESTAMP)) / 60)::int AS minutos_para
         FROM agenda
        WHERE usuario_id = $1 AND empresa_id = $2
          AND status IN ('pendente','em_andamento')
          AND lembrete_ativo = true AND COALESCE(lembrete_enviado, false) = false
          AND hora_inicio IS NOT NULL
          AND (data_inicio + hora_inicio) - (COALESCE(lembrete_antes, 15) * INTERVAL '1 minute') <= LOCALTIMESTAMP
          AND (data_inicio + hora_inicio) + INTERVAL '1 hour' > LOCALTIMESTAMP
        ORDER BY data_inicio, hora_inicio
        LIMIT 20`,
      [d.userId, d.empresaId],
    );
    res.json({ success: true, data: r.rows });
  } catch (error) {
    falha(res, "avisos", error);
  }
}

/** PATCH /agenda/:id/aviso — dispensa o aviso (já vi). */
export async function dispensarAvisoHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const d = liberarEscrita(req, res);
    const id = d && idDaRota(req, res);
    if (!d || !id) return;
    const r = await db(req).query(
      `UPDATE agenda SET lembrete_enviado = true
        WHERE id = $1 AND usuario_id = $2 AND empresa_id = $3 RETURNING id`,
      [id, d.userId, d.empresaId],
    );
    if (!r.rows.length) {
      res
        .status(404)
        .json({ success: false, message: "Compromisso não encontrado." });
      return;
    }
    res.json({ success: true, data: { id } });
  } catch (error) {
    falha(res, "aviso", error);
  }
}

/** GET /agenda/escrita — o front pergunta se pode lançar (esconde os botões em vez de errar na cara do REP). */
export function escritaLiberadaHandler(_req: Request, res: Response): void {
  res.json({
    success: true,
    data: { liberada: agendaPodeEscrever(schemaAtual()) },
  });
}

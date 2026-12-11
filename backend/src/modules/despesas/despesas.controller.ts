import { schemaAtual } from "../../config/tenant";
import { Request, Response } from "express";
import { db } from "../../shared/db";
import { resolveVendedorScope } from "../../shared/scope";
import {
  dataOpcional,
  ErroDeEntrada,
  inteiroPositivo,
  responderErroDeEntrada,
} from "../../shared/entrada";
import { montarSet } from "../../shared/upsertParcial";
import { criarInterruptorDeEscrita } from "../../shared/interruptorDeEscrita";
import { CATEGORIAS_DESPESA, validarDespesa } from "./despesas.regras";

/**
 * DESPESAS DE VIAGEM — porte do V1 (`RepOne/backend/src/modules/despesas`), tabela `despesas` do tenant (já existe no
 * `softhamdev` e no ensaio; 0 linhas no clone em 30/11/2026). Rito (ver `corpus/referencia/modulo-despesas.md`):
 *  R-1 ESCOPO: no V1 um usuário SEM vendedor vinculado e sem nível de gestão via TODAS as despesas (o helper devolvia
 *      "sem filtro"). Aqui: gestão vê tudo (e filtra por vendedor); o REP vê só as suas; sem vínculo = nada.
 *  R-2 EDITAR: o V1 só incluía e excluía (errou o valor = apagar e lançar de novo). Aqui há PUT com EM BRANCO PRESERVA.
 *  R-3 os totais por categoria são somados no BANCO (o V1 somava no navegador).
 *  R-4 categoria validada contra a lista do servidor; valor lido no servidor; data com ano 2000–2100.
 *  R-5 escrita atrás de interruptor próprio, desligado por padrão (`DESPESAS_ENABLED` + `DESPESAS_TENANTS_ESCRITA`).
 * Comprovante (foto): a coluna `desp_comprovante` existe, mas o V1 também não a usa (decisão de armazenamento pendente).
 */

export const despesasEscrita = criarInterruptorDeEscrita("DESPESAS", {
  codigo: "DESPESAS_ESCRITA_DESLIGADA",
  mensagem:
    "Lançar despesas ainda não está liberado para a sua empresa. Você continua vendo o que já foi lançado; nada foi gravado.",
});

/* O Pgpool do cluster balanceia SELECT para a réplica: a lista/resumo/ficha relidos LOGO DEPOIS de gravar podiam vir sem a
   gravação (medido na prova de integração: a descrição editada voltava velha). Estas leituras vão ao primário. */
const PRIMARIO = "/*NO LOAD BALANCE*/ ";

const COLUNAS = `d.desp_id, d.desp_vendedor, d.desp_data::text AS desp_data, d.desp_categoria,
       d.desp_valor::text AS desp_valor, d.desp_descricao, d.desp_km,
       d.desp_criado_em, v.ven_nome AS vendedor_nome`;

function falha(res: Response, rotulo: string, error: unknown): void {
  if (responderErroDeEntrada(res, error)) return;
  const m = error instanceof Error ? error.message : String(error);
  console.error(`❌ [DESPESAS] ${rotulo}:`, m);
  res
    .status(500)
    .json({ success: false, message: "Não foi possível concluir agora." });
}

/** Filtro de escopo (`AND d.desp_vendedor = $n` para o REP). `null` = sem vínculo: a resposta é vazia, não erro. */
async function clausulaDeEscopo(
  req: Request,
  params: unknown[],
): Promise<string | null> {
  const { venId, isMaster } = await resolveVendedorScope(
    req.user?.userId,
    req.user?.role,
  );
  if (isMaster) {
    const v = req.query["vendedor"];
    if (v === undefined || v === "") return "";
    params.push(inteiroPositivo(v, "vendedor"));
    return ` AND d.desp_vendedor = $${params.length}`;
  }
  if (venId === null) return null;
  params.push(venId);
  return ` AND d.desp_vendedor = $${params.length}`;
}

/** Filtros comuns da lista e do resumo: período e categoria. */
function filtros(req: Request, params: unknown[]): string {
  let w = "";
  const de = dataOpcional(req.query["de"], "de");
  const ate = dataOpcional(req.query["ate"], "ate");
  if (de && ate && ate < de)
    throw new ErroDeEntrada("O fim do período é anterior ao início.");
  if (de) {
    params.push(de);
    w += ` AND d.desp_data >= $${params.length}::date`;
  }
  if (ate) {
    params.push(ate);
    w += ` AND d.desp_data <= $${params.length}::date`;
  }
  const cat = String(req.query["categoria"] ?? "").trim();
  if (cat !== "") {
    params.push(cat);
    w += ` AND d.desp_categoria = $${params.length}`;
  }
  return w;
}

/** GET /despesas/categorias — a lista fixa (fonte única: o servidor). */
export function categoriasHandler(_req: Request, res: Response): void {
  res.json({ success: true, data: CATEGORIAS_DESPESA });
}

/** GET /despesas/escrita — a tela pergunta antes de oferecer «Lançar». */
export function escritaHandler(_req: Request, res: Response): void {
  res.json({
    success: true,
    data: { liberada: despesasEscrita.podeEscrever(schemaAtual()) },
  });
}

/** GET /despesas?de=&ate=&categoria=&vendedor= */
export async function listarHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const params: unknown[] = [];
    const escopo = await clausulaDeEscopo(req, params);
    if (escopo === null) {
      res.json({ success: true, data: [], total: 0 });
      return;
    }
    const where = escopo + filtros(req, params);
    const r = await db(req).query(
      `${PRIMARIO}SELECT ${COLUNAS}
         FROM despesas d
         LEFT JOIN vendedores v ON v.ven_codigo = d.desp_vendedor
        WHERE TRUE ${where}
        ORDER BY d.desp_data DESC, d.desp_id DESC
        LIMIT 5000`,
      params,
    );
    res.json({ success: true, data: r.rows, total: r.rows.length });
  } catch (e) {
    falha(res, "lista", e);
  }
}

/** GET /despesas/resumo — total do período e por categoria, somados no banco (mesmos filtros da lista). */
export async function resumoHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const params: unknown[] = [];
    const escopo = await clausulaDeEscopo(req, params);
    if (escopo === null) {
      res.json({
        success: true,
        data: { total: "0.00", qtd: 0, porCategoria: [] },
      });
      return;
    }
    const where = escopo + filtros(req, params);
    const r = await db(req).query(
      `${PRIMARIO}SELECT d.desp_categoria AS categoria, COUNT(*)::int AS qtd,
              COALESCE(SUM(d.desp_valor), 0)::numeric(14,2)::text AS total
         FROM despesas d
        WHERE TRUE ${where}
        GROUP BY d.desp_categoria
        ORDER BY SUM(d.desp_valor) DESC, d.desp_categoria`,
      params,
    );
    const t = await db(req).query(
      `${PRIMARIO}SELECT COUNT(*)::int AS qtd, COALESCE(SUM(d.desp_valor), 0)::numeric(14,2)::text AS total
         FROM despesas d WHERE TRUE ${where}`,
      params,
    );
    res.json({
      success: true,
      data: {
        total: t.rows[0].total,
        qtd: t.rows[0].qtd,
        porCategoria: r.rows,
      },
    });
  } catch (e) {
    falha(res, "resumo", e);
  }
}

/** A despesa `id` dentro do escopo do usuário, ou null (fora do escopo = não existe: 404, nunca 403). */
async function despesaNoEscopo(
  req: Request,
  id: number,
): Promise<Record<string, unknown> | null> {
  const params: unknown[] = [id];
  const escopo = await clausulaDeEscopo(
    Object.assign(Object.create(req), { query: {} }) as Request,
    params,
  );
  if (escopo === null) return null;
  const r = await db(req).query(
    `${PRIMARIO}SELECT ${COLUNAS}
       FROM despesas d
       LEFT JOIN vendedores v ON v.ven_codigo = d.desp_vendedor
      WHERE d.desp_id = $1 ${escopo}`,
    params,
  );
  return r.rows[0] ?? null;
}

const idDaRota = (req: Request): number =>
  inteiroPositivo(req.params["id"], "despesa");

/** GET /despesas/:id */
export async function porIdHandler(req: Request, res: Response): Promise<void> {
  try {
    const d = await despesaNoEscopo(req, idDaRota(req));
    if (!d) {
      res
        .status(404)
        .json({ success: false, message: "Despesa não encontrada." });
      return;
    }
    res.json({ success: true, data: d });
  } catch (e) {
    falha(res, "por id", e);
  }
}

function escritaLiberada(res: Response): boolean {
  if (despesasEscrita.podeEscrever(schemaAtual())) return true;
  res.status(403).json({
    success: false,
    code: despesasEscrita.desligada.codigo,
    message: despesasEscrita.desligada.mensagem,
  });
  return false;
}

/**
 * De QUEM é a despesa: do vendedor vinculado ao usuário (`ven_codusu`), qualquer que seja o nível — despesa é de quem
 * gastou (regra do V1). Sem vínculo, só a gestão pode lançar EM NOME de um vendedor (`desp_vendedor` do corpo).
 */
async function vendedorDaDespesa(req: Request): Promise<number> {
  const userId = req.user?.userId;
  const r = await db(req).query<{ ven_codigo: number }>(
    "SELECT ven_codigo FROM vendedores WHERE ven_codusu = $1 LIMIT 1",
    [userId],
  );
  if (r.rows[0]) return r.rows[0].ven_codigo;
  const { isMaster } = await resolveVendedorScope(userId, req.user?.role);
  const pedido = (req.body ?? {})["desp_vendedor"];
  if (!isMaster || pedido === undefined || pedido === "")
    throw new ErroDeEntrada(
      "Seu usuário não está ligado a um vendedor: a despesa não tem dono. Peça à gestão para fazer o vínculo.",
    );
  const ven = inteiroPositivo(pedido, "vendedor");
  const ex = await db(req).query(
    "SELECT 1 FROM vendedores WHERE ven_codigo = $1",
    [ven],
  );
  if (!ex.rowCount) throw new ErroDeEntrada("Vendedor não encontrado.");
  return ven;
}

/** POST /despesas */
export async function criarHandler(req: Request, res: Response): Promise<void> {
  try {
    if (!escritaLiberada(res)) return;
    const e = validarDespesa(req.body ?? {}, true);
    const ven = await vendedorDaDespesa(req);
    const r = await db(req).query<{ desp_id: number }>(
      `INSERT INTO despesas (desp_vendedor, desp_data, desp_categoria, desp_valor, desp_descricao, desp_km)
       VALUES ($1, $2::date, $3, $4, $5, $6) RETURNING desp_id`,
      [
        ven,
        e.desp_data,
        e.desp_categoria,
        e.desp_valor,
        e.desp_descricao ?? null,
        e.desp_km ?? null,
      ],
    );
    const nova = await despesaNoEscopo(req, r.rows[0]!.desp_id);
    res
      .status(201)
      .json({ success: true, message: "Despesa lançada.", data: nova });
  } catch (e) {
    falha(res, "criar", e);
  }
}

/** PUT /despesas/:id — EM BRANCO PRESERVA (só o que veio preenchido entra no UPDATE). */
export async function atualizarHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    if (!escritaLiberada(res)) return;
    const id = idDaRota(req);
    const atual = await despesaNoEscopo(req, id);
    if (!atual) {
      res
        .status(404)
        .json({ success: false, message: "Despesa não encontrada." });
      return;
    }
    const e = validarDespesa(req.body ?? {}, false);
    const set = montarSet(
      e as Record<string, unknown>,
      [
        "desp_data",
        "desp_categoria",
        "desp_valor",
        "desp_descricao",
        "desp_km",
      ],
      { colunasComNulo: ["desp_descricao", "desp_km"], startIndex: 2 },
    );
    if (set.tocou)
      await db(req).query(
        `UPDATE despesas SET ${set.setSql} WHERE desp_id = $1`,
        [id, ...set.params],
      );
    res.json({
      success: true,
      message: "Despesa atualizada.",
      data: await despesaNoEscopo(req, id),
    });
  } catch (e) {
    falha(res, "atualizar", e);
  }
}

/** DELETE /despesas/:id — exclusão DEFINITIVA, como no V1 (não há situação "inativa" na tabela). */
export async function excluirHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    if (!escritaLiberada(res)) return;
    const id = idDaRota(req);
    if (!(await despesaNoEscopo(req, id))) {
      res
        .status(404)
        .json({ success: false, message: "Despesa não encontrada." });
      return;
    }
    await db(req).query("DELETE FROM despesas WHERE desp_id = $1", [id]);
    res.json({ success: true, message: "Despesa excluída." });
  } catch (e) {
    falha(res, "excluir", e);
  }
}

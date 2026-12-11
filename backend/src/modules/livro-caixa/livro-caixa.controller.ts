import { Request, Response } from "express";
import { db } from "../../shared/db";

// ─── helpers ─────────────────────────────────────────────────────────────────
function err(res: Response, e: any, ctx = "") {
  console.error(`❌ [LIVRO-CAIXA]${ctx ? " " + ctx : ""}:`, e?.message ?? e);
  res
    .status(500)
    .json({ success: false, message: e?.message ?? "Erro interno" });
}

// ════════════════════════════════════════════════════════════════════
// CONTAS (caixa / banco / pix)
// ════════════════════════════════════════════════════════════════════

// GET /contas — lista contas ativas com saldo atual (saldo_inicial + Σ lançamentos)
export async function listContasCaixaHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const r = await db(req).query(`
      SELECT c.id, c.conta_nome, c.conta_tipo, c.saldo_inicial, c.data_saldo_inicial, c.ativo,
        (c.saldo_inicial + COALESCE((
          SELECT SUM(CASE WHEN l.tipo='C' THEN l.valor ELSE -l.valor END)
          FROM livro_caixa_lancamentos l WHERE l.conta_id = c.id
        ), 0)) AS saldo_atual
      FROM livro_caixa_contas c
      WHERE c.ativo = true
      ORDER BY c.conta_nome
    `);
    const data = r.rows.map((x: any) => ({
      ...x,
      saldo_inicial: Number(x.saldo_inicial),
      saldo_atual: Number(x.saldo_atual),
    }));
    res.json({ success: true, data });
  } catch (e) {
    err(res, e, "list contas");
  }
}

// POST /contas
export async function createContaCaixaHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const { conta_nome, conta_tipo, saldo_inicial, data_saldo_inicial } =
      req.body;
    if (!conta_nome || !String(conta_nome).trim()) {
      res
        .status(400)
        .json({ success: false, message: "Nome da conta é obrigatório." });
      return;
    }
    const r = await db(req).query(
      `
      INSERT INTO livro_caixa_contas (conta_nome, conta_tipo, saldo_inicial, data_saldo_inicial)
      VALUES ($1,$2,$3,$4) RETURNING *
    `,
      [
        String(conta_nome).trim(),
        conta_tipo || "caixa",
        Number(saldo_inicial) || 0,
        data_saldo_inicial || new Date().toISOString().split("T")[0],
      ],
    );
    res.json({ success: true, data: r.rows[0] });
  } catch (e) {
    err(res, e, "create conta");
  }
}

// PUT /contas/:id
export async function updateContaCaixaHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const { id } = req.params;
    const { conta_nome, conta_tipo, saldo_inicial, data_saldo_inicial, ativo } =
      req.body;
    const r = await db(req).query(
      `
      UPDATE livro_caixa_contas
      SET conta_nome=$1, conta_tipo=$2, saldo_inicial=$3, data_saldo_inicial=$4, ativo=$5
      WHERE id=$6 RETURNING *
    `,
      [
        String(conta_nome).trim(),
        conta_tipo || "caixa",
        Number(saldo_inicial) || 0,
        data_saldo_inicial,
        ativo !== false,
        id,
      ],
    );
    if (!r.rows.length) {
      res
        .status(404)
        .json({ success: false, message: "Conta não encontrada." });
      return;
    }
    res.json({ success: true, data: r.rows[0] });
  } catch (e) {
    err(res, e, "update conta");
  }
}

// DELETE /contas/:id — inativa se tiver lançamento, senão exclui de fato
export async function deleteContaCaixaHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const { id } = req.params;
    const usos = await db(req).query(
      "SELECT COUNT(*)::int AS n FROM livro_caixa_lancamentos WHERE conta_id=$1",
      [id],
    );
    if (usos.rows[0].n > 0) {
      await db(req).query(
        "UPDATE livro_caixa_contas SET ativo=false WHERE id=$1",
        [id],
      );
      res.json({
        success: true,
        message: "Conta inativada (possui lançamentos).",
      });
      return;
    }
    await db(req).query("DELETE FROM livro_caixa_contas WHERE id=$1", [id]);
    res.json({ success: true, message: "Conta excluída." });
  } catch (e) {
    err(res, e, "delete conta");
  }
}

// ════════════════════════════════════════════════════════════════════
// RESUMO + CONFIG
// ════════════════════════════════════════════════════════════════════

// GET /resumo — saldo de cada conta ativa + total geral
export async function resumoCaixaHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const r = await db(req).query(`
      SELECT c.id, c.conta_nome, c.conta_tipo,
        (c.saldo_inicial + COALESCE((
          SELECT SUM(CASE WHEN l.tipo='C' THEN l.valor ELSE -l.valor END)
          FROM livro_caixa_lancamentos l WHERE l.conta_id = c.id
        ), 0)) AS saldo_atual
      FROM livro_caixa_contas c WHERE c.ativo = true ORDER BY c.conta_nome
    `);
    const contas = r.rows.map((x: any) => ({
      ...x,
      saldo_atual: Number(x.saldo_atual),
    }));
    const total = contas.reduce((s: number, x: any) => s + x.saldo_atual, 0);
    res.json({ success: true, data: { contas, total } });
  } catch (e) {
    err(res, e, "resumo");
  }
}

// GET /config — teto mensal de imposto + acumulado do mês atual (p/ a baixa do Contas a Pagar)
export async function configCaixaHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const cfg = await db(req).query(
      "SELECT COALESCE(emp_teto_com_imposto_mensal,0) AS teto FROM empresa_status WHERE emp_id=1 LIMIT 1",
    );
    const teto = Number(cfg.rows[0]?.teto || 0);
    const acc = await db(req).query(`
      SELECT COALESCE(SUM(valor_com_imposto),0) AS acc
      FROM fin_parcelas_pagar
      WHERE status='PAGO'
        AND data_pagamento >= date_trunc('month', CURRENT_DATE)
        AND data_pagamento <  date_trunc('month', CURRENT_DATE) + INTERVAL '1 month'
    `);
    res.json({
      success: true,
      data: {
        teto_com_imposto_mensal: teto,
        acumulado_mes: Number(acc.rows[0].acc),
      },
    });
  } catch (e) {
    err(res, e, "config");
  }
}

// ════════════════════════════════════════════════════════════════════
// LANÇAMENTOS (conta corrente) — ordenados por DATA (depois id)
// ════════════════════════════════════════════════════════════════════

// Retroativo PERMITIDO (pedido Remap 2026-06-27): só bloqueia data anterior à ABERTURA
// da conta (data_saldo_inicial) — antes disso não há estado definido. O extrato ordena
// por DATA (não por id), então um lançamento retroativo entra na posição cronológica
// certa e o saldo corrido recalcula sozinho. Aceita db OU client.
// Retorna o "piso" (DD/MM/YYYY) quando a data fura a abertura, senão null.
async function checkRetroativo(
  db: any,
  contaId: number,
  data: string,
): Promise<string | null> {
  /* `db` aqui é PARÂMETRO — o chamador passa `db(req)` ou o `client` da
     transação (é o que o comentário acima quer dizer com "aceita db OU
     client"). Por isso NÃO leva `(req)`: já chega resolvido. */
  const r = await db.query(
    `
    SELECT ($2::date < c.data_saldo_inicial) AS retro,
           to_char(c.data_saldo_inicial, 'DD/MM/YYYY') AS piso
    FROM livro_caixa_contas c WHERE c.id = $1
  `,
    [contaId, data],
  );
  return r.rows[0]?.retro ? (r.rows[0].piso as string) : null;
}

// GET /lancamentos?conta_id=&de=&ate=  → saldo anterior + KPIs + lançamentos (ordem = id/sequence)
export async function listLancamentosHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const contaId = parseInt(String(req.query.conta_id));
    const de = String(req.query.de || ""); // YYYY-MM-DD
    const ate = String(req.query.ate || ""); // YYYY-MM-DD
    if (!Number.isFinite(contaId) || !de || !ate) {
      res.status(400).json({
        success: false,
        message: "conta_id, de e ate são obrigatórios.",
      });
      return;
    }
    // saldo anterior = saldo_inicial + Σ lançamentos com data < de
    const ant = await db(req).query(
      `
      SELECT (c.saldo_inicial + COALESCE((
        SELECT SUM(CASE WHEN l.tipo='C' THEN l.valor ELSE -l.valor END)
        FROM livro_caixa_lancamentos l WHERE l.conta_id = c.id AND l.data < $2
      ), 0)) AS saldo_anterior
      FROM livro_caixa_contas c WHERE c.id = $1
    `,
      [contaId, de],
    );
    if (!ant.rows.length) {
      res
        .status(404)
        .json({ success: false, message: "Conta não encontrada." });
      return;
    }
    const saldoAnterior = Number(ant.rows[0].saldo_anterior);

    // lançamentos do período ordenados por DATA (depois id como desempate). Suporta
    // retroativo: o lançamento de data passada entra na posição cronológica e o saldo
    // corrido (delta_acum) acompanha. Casa com o saldo_anterior, que também é por data.
    const r = await db(req).query(
      `
      SELECT l.id, l.data, l.historico, l.tipo, l.valor, l.documento, l.origem,
             l.id_parcela_origem, l.id_transferencia,
             l.id_plano_contas, pc.descricao AS plano_descricao,
             l.id_centro_custo, cc.descricao AS centro_descricao,
             SUM(CASE WHEN l.tipo='C' THEN l.valor ELSE -l.valor END)
               OVER (ORDER BY l.data, l.id ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW) AS delta_acum
      FROM livro_caixa_lancamentos l
      LEFT JOIN fin_plano_contas pc ON pc.id = l.id_plano_contas
      LEFT JOIN fin_centro_custo  cc ON cc.id = l.id_centro_custo
      WHERE l.conta_id = $1 AND l.data >= $2 AND l.data <= $3
      ORDER BY l.data, l.id
    `,
      [contaId, de, ate],
    );

    let entradas = 0,
      saidas = 0;
    const lancamentos = r.rows.map((x: any) => {
      const v = Number(x.valor);
      if (x.tipo === "C") entradas += v;
      else saidas += v;
      return { ...x, valor: v, saldo: saldoAnterior + Number(x.delta_acum) };
    });
    const saldoFinal = lancamentos.length
      ? lancamentos[lancamentos.length - 1].saldo
      : saldoAnterior;
    res.json({
      success: true,
      data: {
        saldo_anterior: saldoAnterior,
        saldo_final: saldoFinal,
        total_entradas: entradas,
        total_saidas: saidas,
        resultado: entradas - saidas,
        lancamentos,
      },
    });
  } catch (e) {
    err(res, e, "list lancamentos");
  }
}

// POST /lancamentos — lançamento MANUAL (retroativo permitido até a abertura da conta)
export async function createLancamentoHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const {
      conta_id,
      data,
      historico,
      tipo,
      valor,
      id_plano_contas,
      id_centro_custo,
      documento,
    } = req.body;
    const valorNum = Number(valor);
    if (!conta_id || !data || !historico || !String(historico).trim()) {
      res.status(400).json({
        success: false,
        message: "Conta, data e histórico são obrigatórios.",
      });
      return;
    }
    if (tipo !== "C" && tipo !== "D") {
      res
        .status(400)
        .json({ success: false, message: "Tipo deve ser C ou D." });
      return;
    }
    if (!Number.isFinite(valorNum) || valorNum <= 0) {
      res.status(400).json({ success: false, message: "Valor inválido." });
      return;
    }
    const piso = await checkRetroativo(db, Number(conta_id), data);
    if (piso) {
      res.status(400).json({
        success: false,
        message: `Data anterior à abertura da conta (saldo inicial em ${piso}). Não é possível lançar antes disso.`,
      });
      return;
    }
    const r = await db(req).query(
      `
      INSERT INTO livro_caixa_lancamentos
        (conta_id, data, historico, tipo, valor, id_plano_contas, id_centro_custo, documento, origem)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'MA') RETURNING id
    `,
      [
        conta_id,
        data,
        String(historico).trim(),
        tipo,
        valorNum,
        id_plano_contas || null,
        id_centro_custo || null,
        documento || null,
      ],
    );
    res.json({
      success: true,
      message: "Lançamento registrado.",
      id: r.rows[0].id,
    });
  } catch (e) {
    err(res, e, "create lancamento");
  }
}

// PUT /lancamentos/:id — só lançamento MANUAL pode ser editado
export async function updateLancamentoHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const { id } = req.params;
    const {
      conta_id,
      data,
      historico,
      tipo,
      valor,
      id_plano_contas,
      id_centro_custo,
      documento,
    } = req.body;
    const valorNum = Number(valor);
    if (tipo !== "C" && tipo !== "D") {
      res
        .status(400)
        .json({ success: false, message: "Tipo deve ser C ou D." });
      return;
    }
    if (!Number.isFinite(valorNum) || valorNum <= 0) {
      res.status(400).json({ success: false, message: "Valor inválido." });
      return;
    }

    const cur = await db(req).query(
      "SELECT origem FROM livro_caixa_lancamentos WHERE id=$1",
      [id],
    );
    if (!cur.rows.length) {
      res
        .status(404)
        .json({ success: false, message: "Lançamento não encontrado." });
      return;
    }
    if (cur.rows[0].origem !== "MA") {
      res.status(400).json({
        success: false,
        message:
          "Lançamento de baixa/transferência não pode ser editado aqui. Use a conta a pagar/receber.",
      });
      return;
    }
    await db(req).query(
      `
      UPDATE livro_caixa_lancamentos
      SET conta_id=$1, data=$2, historico=$3, tipo=$4, valor=$5, id_plano_contas=$6, id_centro_custo=$7, documento=$8
      WHERE id=$9
    `,
      [
        conta_id,
        data,
        String(historico).trim(),
        tipo,
        valorNum,
        id_plano_contas || null,
        id_centro_custo || null,
        documento || null,
        id,
      ],
    );
    res.json({ success: true, message: "Lançamento atualizado." });
  } catch (e) {
    err(res, e, "update lancamento");
  }
}

// DELETE /lancamentos/:id — manual: exclui; transferência: exclui o par; CP/CR: bloqueia
export async function deleteLancamentoHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const { id } = req.params;
    const cur = await db(req).query(
      "SELECT origem, id_transferencia FROM livro_caixa_lancamentos WHERE id=$1",
      [id],
    );
    if (!cur.rows.length) {
      res
        .status(404)
        .json({ success: false, message: "Lançamento não encontrado." });
      return;
    }
    const { origem, id_transferencia } = cur.rows[0];
    if (origem === "CP" || origem === "CR") {
      res.status(400).json({
        success: false,
        message: "Lançamento de baixa: estorne pela conta a pagar/receber.",
      });
      return;
    }
    if (origem === "TR" && id_transferencia) {
      await db(req).query(
        "DELETE FROM livro_caixa_lancamentos WHERE id_transferencia=$1",
        [id_transferencia],
      );
    } else {
      await db(req).query("DELETE FROM livro_caixa_lancamentos WHERE id=$1", [
        id,
      ]);
    }
    res.json({ success: true, message: "Lançamento excluído." });
  } catch (e) {
    err(res, e, "delete lancamento");
  }
}

// POST /transferencia — par vinculado (D na origem + C no destino)
export async function transferenciaHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const { conta_origem, conta_destino, valor, data, historico } = req.body;
    const valorNum = Number(valor);
    if (!conta_origem || !conta_destino) {
      res.status(400).json({
        success: false,
        message: "Contas de origem e destino são obrigatórias.",
      });
      return;
    }
    if (conta_origem === conta_destino) {
      res.status(400).json({
        success: false,
        message: "Origem e destino devem ser diferentes.",
      });
      return;
    }
    if (!data) {
      res.status(400).json({ success: false, message: "Data é obrigatória." });
      return;
    }
    if (!Number.isFinite(valorNum) || valorNum <= 0) {
      res.status(400).json({ success: false, message: "Valor inválido." });
      return;
    }
    const hist =
      (historico && String(historico).trim()) || "Transferência entre contas";

    // Bloqueia só data anterior à abertura de alguma das contas (checa antes da transação).
    for (const cid of [Number(conta_origem), Number(conta_destino)]) {
      const piso = await checkRetroativo(db, cid, data);
      if (piso) {
        res.status(400).json({
          success: false,
          message: `Data anterior à abertura de uma das contas (saldo inicial em ${piso}).`,
        });
        return;
      }
    }

    await db(req).transaction(async (client: any) => {
      const deb = await client.query(
        `
        INSERT INTO livro_caixa_lancamentos (conta_id, data, historico, tipo, valor, origem)
        VALUES ($1,$2,$3,'D',$4,'TR') RETURNING id
      `,
        [conta_origem, data, hist, valorNum],
      );
      const tid = deb.rows[0].id;
      const cred = await client.query(
        `
        INSERT INTO livro_caixa_lancamentos (conta_id, data, historico, tipo, valor, origem, id_transferencia)
        VALUES ($1,$2,$3,'C',$4,'TR',$5) RETURNING id
      `,
        [conta_destino, data, hist, valorNum, tid],
      );
      await client.query(
        "UPDATE livro_caixa_lancamentos SET id_transferencia=$1 WHERE id IN ($2,$3)",
        [tid, tid, cred.rows[0].id],
      );
    });
    res.json({ success: true, message: "Transferência registrada." });
  } catch (e) {
    err(res, e, "transferencia");
  }
}

// ════════════════════════════════════════════════════════════════════
// HELPER usado pelo módulo financeiro (baixa → caixa). Recebe o `client`
// da transação aberta no handler de baixa, para tudo ser atômico.
// ════════════════════════════════════════════════════════════════════
export async function lancarBaixaNoCaixa(
  client: any,
  p: {
    conta_id: number;
    data: string;
    valor: number;
    tipo: "C" | "D";
    origem: "CP" | "CR";
    id_parcela_origem: number;
    historico: string;
    id_plano_contas?: number | null;
    id_centro_custo?: number | null;
    documento?: string | null;
  },
): Promise<number> {
  const r = await client.query(
    `
    INSERT INTO livro_caixa_lancamentos
      (conta_id, data, historico, tipo, valor, id_plano_contas, id_centro_custo, documento, origem, id_parcela_origem)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
    RETURNING id
  `,
    [
      p.conta_id,
      p.data,
      p.historico,
      p.tipo,
      p.valor,
      p.id_plano_contas ?? null,
      p.id_centro_custo ?? null,
      p.documento ?? null,
      p.origem,
      p.id_parcela_origem,
    ],
  );
  return r.rows[0].id;
}

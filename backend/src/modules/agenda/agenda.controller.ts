import { Request, Response } from "express";
import { db } from "../../shared/db";
import { carteiraClienteClause } from "../../shared/carteira";

/**
 * `agenda` — Fase 2 (missão "HOME VIVA"), SÓ `GET /resumo`: os 4 campos que o
 * home lê (`homeDiaShared.tsx:103-108`) — tarefas de hoje, atrasadas, próximo
 * compromisso e aniversariantes de HOJE. O módulo Agenda completo (CRUD de
 * tarefas, aniversariantes do MÊS, delegação) é frente futura — NÃO portado
 * aqui (YAGNI: o frontend desta fase não lê mais que isso).
 *
 * Porte do V1 (`RepOne/backend/src/modules/agenda/agenda.controller.ts:172-290`)
 * com 2 desvios deliberados:
 *
 *   1. Delegação: o V1 resolve o "dono" da agenda via `resolveAgendaAlvo`
 *      (um gestor pode ver a agenda de outro usuário). Aqui usamos SEMPRE
 *      `req.user.userId` — delegação entra junto com o módulo Agenda completo.
 *
 *   2. 🟡 RITO — o V1 tinha um filtro de aniversariantes CHUMBADO por NOME DE
 *      TENANT: `if (req.schema === 'borcatorep') AND c.cli_vendedor = userId`
 *      (agenda.controller.ts ~:238). Isso é política de UM tenant específico
 *      resolvida com `if` no nome do schema — antipadrão que o Rito do Módulo
 *      proíbe repetir. NÃO portado. Sem ele, o comportamento no nosso tenant
 *      (`softhamdev`) é IDÊNTICO ao V1 (lá o filtro já era vazio pra
 *      `softhamdev`). Se "aniversariantes escopados por vendedor" precisar
 *      virar regra deste tenant também, isso deve nascer como CONFIGURAÇÃO
 *      explícita (ex.: `empresa_status`), nunca `if nome-do-schema`.
 */
export async function resumoAgendaHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const userId = req.user?.userId;
    const empresaId = req.user?.empresaId;

    const hoje = await db(req).query(
      `SELECT COUNT(*)::int AS total FROM agenda
       WHERE usuario_id = $1 AND empresa_id = $2
         AND status IN ('pendente','em_andamento') AND data_inicio = CURRENT_DATE`,
      [userId, empresaId],
    );

    const atrasadas = await db(req).query(
      `SELECT COUNT(*)::int AS total FROM agenda
       WHERE usuario_id = $1 AND empresa_id = $2
         AND status IN ('pendente','em_andamento') AND data_inicio < CURRENT_DATE`,
      [userId, empresaId],
    );

    const proximo = await db(req).query(
      `SELECT titulo, hora_inicio, tipo FROM agenda
       WHERE usuario_id = $1 AND empresa_id = $2
         AND status IN ('pendente','em_andamento') AND data_inicio = CURRENT_DATE
         AND (hora_inicio IS NULL OR hora_inicio >= CURRENT_TIME)
       ORDER BY hora_inicio ASC NULLS LAST LIMIT 1`,
      [userId, empresaId],
    );

    // Aniversariantes de clientes HOJE — CTE `datas_alvo` porta verbatim o
    // "estica pro fim de semana" do V1: numa SEGUNDA-feira (DOW=1), inclui
    // sábado e domingo também (ninguém checa a agenda no fim de semana).
    /* 🔒 Carteira (atendimento): o operador restrito só vê aniversário de contato dos clientes DELE; sem vínculo =
       nenhum; master/gerência/interruptor desligado = todos. */
    const paramsAniv: unknown[] = [];
    const carteiraAniv = await carteiraClienteClause(
      req,
      paramsAniv,
      "c.cli_vendedor",
    );
    const aniversariosCliente = await db(req)
      .query(
        `WITH datas_alvo AS (
         SELECT EXTRACT(MONTH FROM CURRENT_DATE) AS m, EXTRACT(DAY FROM CURRENT_DATE) AS d
         UNION ALL SELECT EXTRACT(MONTH FROM CURRENT_DATE - INTERVAL '1 day'), EXTRACT(DAY FROM CURRENT_DATE - INTERVAL '1 day') WHERE EXTRACT(DOW FROM CURRENT_DATE) = 1
         UNION ALL SELECT EXTRACT(MONTH FROM CURRENT_DATE - INTERVAL '2 days'), EXTRACT(DAY FROM CURRENT_DATE - INTERVAL '2 days') WHERE EXTRACT(DOW FROM CURRENT_DATE) = 1
       )
       SELECT ca.ani_nome AS con_nome, COALESCE(c.cli_nomred, 'Cliente s/ nome') AS empresa,
              (EXTRACT(YEAR FROM CURRENT_DATE)::int || '-' ||
               LPAD(ca.ani_mes::text, 2, '0') || '-' ||
               LPAD(ca.ani_diaaniv::text, 2, '0'))::date AS con_dtnasc,
              'cliente' AS origem,
              COALESCE(c.cli_redeloja, '') AS cli_redeloja
       FROM cli_aniv ca
       INNER JOIN clientes c ON c.cli_codigo = ca.ani_cliente AND c.cli_tipopes = 'A'
       WHERE (ca.ani_mes::int, ca.ani_diaaniv::int) IN (SELECT m::int, d::int FROM datas_alvo)
         AND ca.ani_diaaniv > 0 AND ca.ani_mes > 0${carteiraAniv}`,
        paramsAniv,
      )
      .catch(() => ({ rows: [] as any[] }));

    // Aniversariantes de contatos de INDÚSTRIA hoje — mesma CTE.
    const aniversariosIndustria = await db(req)
      .query(
        `WITH datas_alvo AS (
         SELECT EXTRACT(MONTH FROM CURRENT_DATE) AS m, EXTRACT(DAY FROM CURRENT_DATE) AS d
         UNION ALL SELECT EXTRACT(MONTH FROM CURRENT_DATE - INTERVAL '1 day'), EXTRACT(DAY FROM CURRENT_DATE - INTERVAL '1 day') WHERE EXTRACT(DOW FROM CURRENT_DATE) = 1
         UNION ALL SELECT EXTRACT(MONTH FROM CURRENT_DATE - INTERVAL '2 days'), EXTRACT(DAY FROM CURRENT_DATE - INTERVAL '2 days') WHERE EXTRACT(DOW FROM CURRENT_DATE) = 1
       )
       SELECT cf.con_nome AS con_nome, COALESCE(f.for_nomered, '') AS empresa,
              cf.con_dtnasc, 'industria' AS origem, '' AS cli_redeloja
       FROM contato_for cf
       LEFT JOIN fornecedores f ON f.for_codigo = cf.con_fornec
       WHERE cf.con_dtnasc IS NOT NULL
         AND (EXTRACT(MONTH FROM cf.con_dtnasc)::int, EXTRACT(DAY FROM cf.con_dtnasc)::int) IN (SELECT m::int, d::int FROM datas_alvo)`,
      )
      .catch(() => ({ rows: [] as any[] }));

    const aniversariosHoje = [
      ...aniversariosCliente.rows,
      ...aniversariosIndustria.rows,
    ].sort((a: any, b: any) =>
      (a.con_nome ?? "").localeCompare(b.con_nome ?? ""),
    );

    res.json({
      success: true,
      data: {
        tarefas_hoje: hoje.rows[0]?.total ?? 0,
        atrasadas: atrasadas.rows[0]?.total ?? 0,
        proximo_compromisso: proximo.rows[0] || null,
        aniversarios_hoje: aniversariosHoje,
      },
    });
  } catch (error: any) {
    console.error("❌ [AGENDA] resumo:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

/**
 * GET /agenda/mes?ano=&mes= — os dias do mês que TÊM compromisso.
 *
 * ── Por que existe (Hamilton, 2026-08-29) ─────────────────────────────────
 * O card "Agenda de hoje" passava o dia dizendo "Nenhum compromisso hoje" —
 * meia largura da tela para informar um zero. Pelo teste do DMAIC ele falhava
 * nas três perguntas: ninguém decide nada com um zero, não há referência, e
 * não há caminho de investigação.
 *
 * O calendário do mês responde outra coisa: **onde está o trabalho**. Um dia
 * vazio deixa de ser notícia quando se vê que a semana tem três marcados.
 *
 * ── O que ele devolve, e o que NÃO devolve ────────────────────────────────
 * Só o RESUMO por dia (quantos, de que tipo) — não os títulos. O detalhe vem
 * quando o REP clica no dia, porque:
 *   · o mês inteiro com títulos é payload grande para uma tela de abertura;
 *   · título de compromisso pode ter nome de cliente, e o que não se mostra
 *     não vaza.
 *
 * Escopo por `usuario_id` + `empresa_id`, como o `/resumo` — a agenda é
 * pessoal, não da empresa.
 */
export async function agendaDoMesHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const userId = req.user?.userId;
    const empresaId = req.user?.empresaId;

    /* Ano/mês vêm do cliente, mas NUNCA entram na SQL como texto: viram
       inteiro e são conferidos. `mes` fora de 1–12 monta data inválida e o
       Postgres devolve erro cru na cara do REP. */
    const ano = Number(req.query.ano);
    const mes = Number(req.query.mes);
    if (
      !Number.isInteger(ano) ||
      ano < 2000 ||
      ano > 2100 ||
      !Number.isInteger(mes) ||
      mes < 1 ||
      mes > 12
    ) {
      res.status(400).json({
        success: false,
        message: "Informe ano (2000–2100) e mes (1–12).",
      });
      return;
    }

    const dias = await db(req).query(
      `SELECT data_inicio::date                                   AS dia,
              COUNT(*)::int                                       AS total,
              COUNT(*) FILTER (WHERE status = 'concluida')::int    AS concluidas,
              /* Atrasada = pendente com data no passado. É o que pinta o dia
                 de vermelho: compromisso que passou e ninguém fechou. */
              COUNT(*) FILTER (WHERE status IN ('pendente','em_andamento')
                                 AND data_inicio < CURRENT_DATE)::int AS atrasadas,
              MIN(tipo)                                           AS tipo
         FROM agenda
        WHERE usuario_id = $1 AND empresa_id = $2
          AND data_inicio >= make_date($3, $4, 1)
          AND data_inicio <  (make_date($3, $4, 1) + INTERVAL '1 month')
        GROUP BY 1
        ORDER BY 1`,
      [userId, empresaId, ano, mes],
    );

    res.json({
      success: true,
      data: {
        ano,
        mes,
        dias: dias.rows,
        total_no_mes: dias.rows.reduce<number>(
          (s, d) => s + Number(d.total),
          0,
        ),
      },
    });
  } catch (error: any) {
    console.error("❌ [AGENDA] mes:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

/**
 * GET /agenda/dia?data=YYYY-MM-DD — os compromissos de UM dia.
 *
 * O detalhe que o calendário não carrega: só é buscado quando o REP clica no
 * dia marcado. Mesmo escopo pessoal do `/mes`.
 */
export async function agendaDoDiaHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const userId = req.user?.userId;
    const empresaId = req.user?.empresaId;
    const data = String(req.query.data ?? "");

    /* Formato conferido ANTES de virar date: `data` vem do cliente. O regex
       barra o que não é ISO; o `::date` do Postgres barra o resto (31/02). */
    if (!/^\d{4}-\d{2}-\d{2}$/.test(data)) {
      res.status(400).json({
        success: false,
        message: "Informe data no formato AAAA-MM-DD.",
      });
      return;
    }

    const itens = await db(req).query(
      `SELECT id, titulo, descricao, tipo, status,
              hora_inicio, hora_fim, data_inicio::date AS dia
         FROM agenda
        WHERE usuario_id = $1 AND empresa_id = $2 AND data_inicio = $3::date
        ORDER BY hora_inicio ASC NULLS LAST, id ASC`,
      [userId, empresaId, data],
    );

    res.json({ success: true, data: { data, itens: itens.rows } });
  } catch (error: any) {
    console.error("❌ [AGENDA] dia:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

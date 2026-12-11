/**
 * Relatórios do V2 — o primeiro é COTAÇÕES PENDENTES.
 *
 * ── Por que nasce agora (Hamilton, 2026-08-29) ────────────────────────────
 * O grid de cotações do home mostra as 6 mais paradas. *"insira um link caso
 * o usuário queira um relatório das cotações em aberto (mapa); no v1 tem esse
 * relatório pronto"* — este é o destino desse link.
 *
 * ── O RITO: duas estranhezas do V1 ajustadas na entrada ───────────────────
 * Portado de `RepOne/backend/src/modules/reports/reports.routes.ts:811`, com
 * duas correções (Rito do Módulo: estranheza vista no V1 NÃO entra sem ajuste):
 *
 * 1. **`INNER JOIN clientes` → LEFT.** O mesmo defeito que corrigimos hoje nas
 *    views `v_iris_*`: pedido cujo `ped_cliente` não existe em `clientes`
 *    SOME do relatório, sem erro e sem aviso. Medido no lab: 2 pedidos,
 *    R$ 4.631,00. Dinheiro não pode sumir por cadastro órfão.
 *
 * 2. **A situação fica explícita na resposta.** O V1 usa `IN ('A','C')` — e é
 *    por isso que o relatório dele mostra 38 onde o card do home mostra 30:
 *    o card conta só `'C'`. Nenhum dos dois está errado; o que faltava era
 *    dizer QUAL recorte cada tela usa. Aqui a resposta carrega `situacoes`,
 *    e a tela mostra.
 *
 * O escopo por vendedor segue a lei da casa (`resolveVendedorScope`): REP vê
 * o que é dele; master vê a carteira inteira.
 */
import { Request, Response } from "express";
import { db } from "../../shared/db";
import { resolveVendedorScope } from "../../shared/scope";
import { inteiroPositivo, responderErroDeEntrada } from "../../shared/entrada";

/** `A` = cotação confirmada · `C` = cotação em aberto (mapa do V1). */
const SITUACOES_COTACAO = ["A", "C"] as const;

export async function cotacoesPendentesHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const { venId, isMaster } = await resolveVendedorScope(
      req.user?.userId,
      req.user?.role,
    );
    if (!isMaster && venId === null) {
      res.json({
        success: true,
        data: [],
        resumo: { cotacoes: 0, itens: 0, valor: 0, mais_antiga_dias: null },
        situacoes: SITUACOES_COTACAO,
        aviso: "Seu usuário não está vinculado a um vendedor.",
      });
      return;
    }

    const params: unknown[] = [];
    const conditions: string[] = [`p.ped_situacao = ANY($1)`];
    params.push([...SITUACOES_COTACAO]);
    let idx = 2;

    /* REP vê só o dele. Master vê tudo — e pode filtrar por vendedor. */
    if (!isMaster) {
      conditions.push(`p.ped_vendedor = $${idx++}`);
      params.push(venId);
    } else if (req.query.vendedor) {
      conditions.push(`p.ped_vendedor = $${idx++}`);
      params.push(inteiroPositivo(req.query.vendedor, "vendedor"));
    }
    if (req.query.industria) {
      conditions.push(`p.ped_industria = $${idx++}`);
      params.push(inteiroPositivo(req.query.industria, "industria"));
    }
    /* Datas conferidas ANTES de virar parâmetro — vêm do cliente. */
    for (const [campo, op] of [
      ["data_inicio", ">="],
      ["data_fim", "<="],
    ] as const) {
      const v = String(req.query[campo] ?? "");
      if (v && /^\d{4}-\d{2}-\d{2}$/.test(v)) {
        conditions.push(`p.ped_data ${op} $${idx++}::date`);
        params.push(v);
      }
    }

    const r = await db(req).query(
      `SELECT TRIM(p.ped_pedido)                          AS pedido,
              p.ped_data::date                            AS data,
              p.ped_situacao                              AS situacao,
              /* LEFT + rótulo com o CÓDIGO dentro: um "(cliente não
                 cadastrado)" genérico fundiria órfãos diferentes num só —
                 mentira nova no lugar da antiga. */
              COALESCE(NULLIF(TRIM(c.cli_nomred), ''),
                       '(cliente ' || p.ped_cliente || ' nao cadastrado)') AS cliente,
              c.cli_fone1                                 AS telefone,
              COALESCE(f.for_nomered, '')                 AS industria,
              f.for_codigo                                AS industria_id,
              COALESCE(v.ven_nome, '')                    AS vendedor,
              ROUND(p.ped_totliq::numeric, 2)::float8     AS valor,
              COALESCE(NULLIF(TRIM(p.ped_obs), ''), '')   AS obs,
              (CURRENT_DATE - p.ped_data::date)::int      AS dias_em_aberto,
              (SELECT COUNT(*)::int FROM itens_ped i
                WHERE TRIM(i.ite_pedido) = TRIM(p.ped_pedido)
                  AND i.ite_industria = p.ped_industria)  AS itens
         FROM pedidos p
         LEFT JOIN clientes     c ON c.cli_codigo = p.ped_cliente
         LEFT JOIN fornecedores f ON f.for_codigo = p.ped_industria
         LEFT JOIN vendedores   v ON v.ven_codigo = p.ped_vendedor
        WHERE ${conditions.join(" AND ")}
        ORDER BY dias_em_aberto DESC, industria, cliente`,
      params,
    );

    const linhas = r.rows;
    res.json({
      success: true,
      data: linhas,
      resumo: {
        cotacoes: linhas.length,
        itens: linhas.reduce<number>((s, l) => s + Number(l.itens), 0),
        valor: linhas.reduce<number>((s, l) => s + Number(l.valor), 0),
        mais_antiga_dias: linhas.length
          ? Math.max(...linhas.map((l) => Number(l.dias_em_aberto)))
          : null,
      },
      /* O recorte, explícito: é o que explica 38 aqui × 30 no card do home. */
      situacoes: SITUACOES_COTACAO,
      escopo: isMaster ? "carteira_inteira" : "meu",
    });
  } catch (error: any) {
    if (responderErroDeEntrada(res, error)) return;
    console.error("❌ [REPORTS] cotacoes-pendentes:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

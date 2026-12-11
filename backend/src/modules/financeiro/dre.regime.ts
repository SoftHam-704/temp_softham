/**
 * DRE com seletor de REGIME (porte da correção do V1 de 30/11/2026, e9278a9, pedida pela conquistarep):
 *  - «caixa» (PADRÃO, o que sempre foi): o que foi recebido/pago no mês, pela data da baixa no ledger; captura baixas
 *    parciais e desconta estornos;
 *  - «competencia»: o valor da PARCELA pelo mês do seu VENCIMENTO, recebida ou não (cancelada fora). Evita que a
 *    comissão de outubro, paga em novembro, caia no DRE de novembro.
 * O padrão continua caixa: quem não pede não vê mudança nenhuma. Texto de SQL puro (sem I/O), com $1 = mês e $2 = ano.
 */
export type RegimeDoDre = "caixa" | "competencia";

/** Só `competencia` (exato) liga a competência; qualquer outra coisa, ausente ou lixo cai no caixa. */
export function regimeDoDre(valor: unknown): RegimeDoDre {
  return String(valor ?? "caixa") === "competencia" ? "competencia" : "caixa";
}

const MOVIMENTO_CAIXA = `
        SELECT cr.id_plano_contas AS id_plano,
               (CASE WHEN b.tipo='BAIXA' THEN b.valor_recebido ELSE -b.valor_recebido END) AS valor
        FROM fin_baixas_receber b
        JOIN fin_parcelas_receber pr ON pr.id = b.id_parcela
        JOIN fin_contas_receber cr   ON cr.id = pr.id_conta_receber
        WHERE EXTRACT(MONTH FROM b.data) = $1 AND EXTRACT(YEAR FROM b.data) = $2
        UNION ALL
        SELECT cp.id_plano_contas,
               (CASE WHEN b.tipo='BAIXA' THEN b.valor_pago ELSE -b.valor_pago END) AS valor
        FROM fin_baixas_pagar b
        JOIN fin_parcelas_pagar pp ON pp.id = b.id_parcela
        JOIN fin_contas_pagar cp   ON cp.id = pp.id_conta_pagar
        WHERE EXTRACT(MONTH FROM b.data) = $1 AND EXTRACT(YEAR FROM b.data) = $2`;

const MOVIMENTO_COMPETENCIA = `
        SELECT cr.id_plano_contas AS id_plano, pr.valor AS valor
        FROM fin_parcelas_receber pr
        JOIN fin_contas_receber cr ON cr.id = pr.id_conta_receber
        WHERE cr.status <> 'CANCELADO' AND pr.status <> 'CANCELADO'
          AND EXTRACT(MONTH FROM pr.data_vencimento) = $1 AND EXTRACT(YEAR FROM pr.data_vencimento) = $2
        UNION ALL
        SELECT cp.id_plano_contas, pp.valor
        FROM fin_parcelas_pagar pp
        JOIN fin_contas_pagar cp ON cp.id = pp.id_conta_pagar
        WHERE cp.status <> 'CANCELADO' AND pp.status <> 'CANCELADO'
          AND EXTRACT(MONTH FROM pp.data_vencimento) = $1 AND EXTRACT(YEAR FROM pp.data_vencimento) = $2`;

export const movimentoDoDre = (regime: RegimeDoDre): string =>
  regime === "competencia" ? MOVIMENTO_COMPETENCIA : MOVIMENTO_CAIXA;

/** A consulta inteira do DRE; o movimento muda com o regime, o resto (plano de contas, filtro, ordem) é um só. */
export const sqlDoDre = (regime: RegimeDoDre): string => `
      SELECT
        pc.tipo,
        pc.codigo,
        pc.descricao,
        COALESCE(SUM(mov.valor), 0) AS valor
      FROM fin_plano_contas pc
      LEFT JOIN (${movimentoDoDre(regime)}
      ) mov ON mov.id_plano = pc.id
      WHERE pc.ativo = true
      GROUP BY pc.tipo, pc.codigo, pc.descricao, pc.nivel
      HAVING COALESCE(SUM(mov.valor), 0) != 0 OR pc.nivel = 1
      ORDER BY pc.codigo
    `;

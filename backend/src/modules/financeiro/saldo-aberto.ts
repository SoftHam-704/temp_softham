/**
 * FONTE ÚNICA do critério de "SALDO EM ABERTO" do Financeiro (FIN itens 1-2, 03/11/2026).
 *
 * Frase de produto: "Saldo em aberto = o que ainda falta receber/pagar, já descontados os abatimentos;
 * juros pagos não entram."
 *
 * Critério (por PARCELA; a conta é a soma das suas parcelas):
 *   - parcela quitada (PAGO/RECEBIDO) ............................ 0
 *   - parcela de conta CANCELADA ................................. 0
 *   - parcela ABERTA (ou VENCIDA, ou sem status) .................
 *         GREATEST(valor − valor_pago/recebido − desconto_líquido_das_baixas, 0)
 *     · valor_pago/recebido = Σ BAIXA − Σ ESTORNO (já mantido pelo recompute da parcela);
 *     · desconto_líquido    = Σ BAIXA.desconto − Σ ESTORNO.desconto (o estorno devolve o abatimento);
 *     · JUROS/MULTA nunca entram na conta: pagar a mais por atraso não reduz nem negativa o saldo (GREATEST 0).
 *
 * O ANTIGO `valor − valor_pago` errava nos dois sentidos: parcela quitada COM desconto aparecia com saldo > 0
 * e o saldo ficava negativo quando se pagava acima do valor. Todo ponto que mostra "em aberto" (listas de Contas,
 * relatório, Dashboard Hub) monta o SQL por AQUI, para nunca mais divergirem entre si.
 *
 * Só gera FRAGMENTOS de SQL a partir de nomes fixos (modo + aliases escritos no código): nada de dado do usuário.
 */
export type ModoFin = "pagar" | "receber";

const T = {
  pagar: {
    parcelas: "fin_parcelas_pagar",
    baixas: "fin_baixas_pagar",
    fk: "id_conta_pagar",
    quitado: "valor_pago",
  },
  receber: {
    parcelas: "fin_parcelas_receber",
    baixas: "fin_baixas_receber",
    fk: "id_conta_receber",
    quitado: "valor_recebido",
  },
} as const;

/** `LEFT JOIN LATERAL` que expõe `<bx>.desconto` = desconto líquido (BAIXA − ESTORNO) do ledger da parcela `<p>`. */
export function descontoLedgerJoin(
  modo: ModoFin,
  p: string,
  bx = "bx",
): string {
  return `LEFT JOIN LATERAL (
        SELECT COALESCE(SUM(CASE WHEN b.tipo = 'BAIXA' THEN b.desconto ELSE -b.desconto END), 0) AS desconto
        FROM ${T[modo].baixas} b WHERE b.id_parcela = ${p}.id
      ) ${bx} ON true`;
}

/** Expressão do saldo em aberto de UMA parcela (alias `p`), usando o desconto de `bx` e o status da conta `c`. */
export function saldoAbertoParcelaSql(
  modo: ModoFin,
  p: string,
  bx: string,
  c: string,
): string {
  const q = T[modo].quitado;
  return `(CASE WHEN COALESCE(${p}.status, 'ABERTO') IN ('ABERTO', 'VENCIDO') AND ${c}.status IS DISTINCT FROM 'CANCELADO'
        THEN GREATEST(${p}.valor - COALESCE(${p}.${q}, 0) - COALESCE(${bx}.desconto, 0), 0)
        ELSE 0 END)`;
}

/** `LEFT JOIN LATERAL` que expõe `<out>.saldo_aberto` (Σ saldo em aberto das parcelas da conta `<c>`) e `<out>.saldo_vencido` (a parte que já venceu). */
export function saldoAbertoContaJoin(
  modo: ModoFin,
  c: string,
  out = "sa",
): string {
  const t = T[modo];
  return `LEFT JOIN LATERAL (
        SELECT COALESCE(SUM(${saldoAbertoParcelaSql(modo, "sp", "sbx", c)}), 0)::numeric AS saldo_aberto,
               COALESCE(SUM(CASE WHEN sp.data_vencimento < CURRENT_DATE
                                 THEN ${saldoAbertoParcelaSql(modo, "sp", "sbx", c)} ELSE 0 END), 0)::numeric AS saldo_vencido
        FROM ${t.parcelas} sp
        ${descontoLedgerJoin(modo, "sp", "sbx")}
        WHERE sp.${t.fk} = ${c}.id
      ) ${out} ON true`;
}

/** Status de parcela que ainda conta como "em aberto" (para filtros de janela). */
export const PARCELA_EM_ABERTO = (p: string) =>
  `COALESCE(${p}.status, 'ABERTO') IN ('ABERTO', 'VENCIDO')`;

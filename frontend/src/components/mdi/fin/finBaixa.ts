/* ============================================================
   finBaixa — lógica PURA da gaveta de baixa individual (pagamento/recebimento), porte das correções do V1 de 26/11/2026
   (`b82e907`): baixa SÓ DE DESCONTO (valor 0 + desconto), trava de EXCESSO (valor + desconto > saldo) e conta de caixa só
   quando entra/sai dinheiro. A tela avisa antes; quem decide é o servidor (trava-baixa.ts responde 400 com a mesma frase).
   Tudo em CENTAVOS inteiros (somar reais em float deriva centavo).
   ============================================================ */

const cent = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n * 100) : 0;
};

/**
 * Saldo em aberto da parcela em centavos. Fonte: `saldo_aberto` do detalhe da conta (critério único do servidor, já
 * descontados os descontos das baixas anteriores). Sem ele (backend antigo): valor − já baixado, nunca negativo.
 */
export function saldoDaParcela(parcela: Record<string, unknown>, campoBaixado: string): number {
  if (parcela.saldo_aberto != null) return Math.max(0, cent(parcela.saldo_aberto));
  return Math.max(0, cent(parcela.valor) - cent(parcela[campoBaixado]));
}

export type AnaliseBaixa = {
  /** saldo que sobra na parcela depois desta baixa (centavos; negativo = excesso) */
  saldoDepois: number;
  excede: boolean;
  soDesconto: boolean;
  quita: boolean;
  /** a baixa movimenta o caixa (valor + juros > 0) */
  mexeNoCaixa: boolean;
  /** frase do bloqueio (null = pode enviar) */
  erro: string | null;
};

/** Analisa a baixa digitada (centavos). `rotulo` = "pago" | "recebido"; `ato` = "pagamento" | "recebimento". */
export function analisarBaixa(a: {
  saldo: number;
  valor: number;
  juros: number;
  desconto: number;
  temCaixa: boolean;
  rotulo: string;
  fmt: (centavos: number) => string;
}): AnaliseBaixa {
  const saldoDepois = a.saldo - a.valor - a.desconto;
  const excede = saldoDepois < 0;
  const soDesconto = !(a.valor > 0) && a.desconto > 0;
  const mexeNoCaixa = a.valor + a.juros > 0;
  let erro: string | null = null;
  if (!(a.valor > 0) && !(a.desconto > 0)) erro = `Informe o valor ${a.rotulo} (ou só o desconto).`;
  else if (excede)
    erro = `Valor ${a.rotulo} + desconto passa do saldo da parcela (${a.fmt(a.saldo)}). Reduza o valor ${a.rotulo}: o desconto já abate o saldo.`;
  else if (mexeNoCaixa && !a.temCaixa) erro = "Escolha a conta de caixa.";
  return { saldoDepois, excede, soDesconto, quita: saldoDepois === 0, mexeNoCaixa, erro };
}

/** Digitou o desconto → sugere o valor = saldo − desconto (nunca negativo), como no V1. A pessoa ainda pode ajustar. */
export function valorSugeridoComDesconto(saldo: number, desconto: number): number {
  return Math.max(0, saldo - desconto);
}

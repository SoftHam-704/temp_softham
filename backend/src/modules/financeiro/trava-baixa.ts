/**
 * TRAVAS DA BAIXA individual de Contas a Pagar/Receber — porte das 3 correções do V1 de 26/11/2026 (L-10 da RASPA):
 *
 *  1. BAIXA SÓ DE DESCONTO (V1 `b82e907`): valor pago/recebido 0 + desconto > 0 é válida — quita sem mexer no caixa.
 *     Antes o servidor exigia valor > 0 e empurrava a secretária a lançar um "pagamento" que saía do caixa.
 *     A conta de caixa só é exigida quando ENTRA/SAI dinheiro (valor + juros > 0). Juros sozinhos não são baixa.
 *  2. TRAVA DE EXCESSO (V1 `b82e907`): valor + desconto não pode passar do SALDO EM ABERTO da parcela (juros ficam de
 *     fora). O saldo é o critério ÚNICO de `saldo-aberto.ts` (parcela quitada ou de conta cancelada = 0). O V1 aceitava
 *     abater R$ 3.428,63 de uma parcela de R$ 2.262,17 e debitava o caixa a mais.
 *  3. TRAVA CONTRA BAIXA DUPLICADA (V1 `4fa2317`): a MESMA baixa (parcela, data, valor, juros, desconto) gravada há
 *     menos de 30 s é recusada (clique duplo, Enter repetido, reenvio de rede). A parcela é travada com `FOR UPDATE`
 *     antes de ler o saldo: duas requisições simultâneas entram em fila, e a segunda já enxerga a primeira.
 *     Ajuste sobre o V1: a baixa que JÁ FOI ESTORNADA não conta como repetida (estornou por engano e relançou).
 *
 * Tudo aqui vira `ValidacaoFin` → HTTP 400 com a frase, DENTRO da transação: nada é gravado. Vale para a baixa
 * individual e para a baixa em lote, porque as duas passam pelo mesmo núcleo (`registrarBaixaPagar/Receber`).
 * Não exige DDL: `id_conta_caixa` já é anulável e `created_at` já existe nas duas tabelas de baixa.
 */
import {
  descontoLedgerJoin,
  saldoAbertoParcelaSql,
  type ModoFin,
} from "./saldo-aberto";

/** Erro de regra de negócio da baixa: vira HTTP 400 com a mensagem (nunca 500). */
export class ValidacaoFin extends Error {}

/** Janela da trava de repetição (a mesma do V1). */
export const JANELA_REPETICAO_SEG = 30;

const CFG = {
  pagar: {
    parcelas: "fin_parcelas_pagar",
    contas: "fin_contas_pagar",
    baixas: "fin_baixas_pagar",
    fk: "id_conta_pagar",
    valor: "valor_pago",
    quitado: "PAGO",
    // textos
    campo: "pago",
    ato: "pagamento",
  },
  receber: {
    parcelas: "fin_parcelas_receber",
    contas: "fin_contas_receber",
    baixas: "fin_baixas_receber",
    fk: "id_conta_receber",
    valor: "valor_recebido",
    quitado: "RECEBIDO",
    campo: "recebido",
    ato: "recebimento",
  },
} as const;

/** Número de dinheiro vindo do corpo: number ou texto "123.45"; vazio/nulo = 0; qualquer outra coisa = NaN. */
export function numeroDaBaixa(v: unknown): number {
  if (v == null || v === "") return 0;
  if (typeof v === "number") return v;
  if (typeof v === "string" && /^-?\d+(\.\d+)?$/.test(v.trim()))
    return Number(v);
  return NaN;
}

const brl = (v: number) =>
  v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

export type ValoresBaixa = {
  valor: number;
  juros: number;
  desconto: number;
  /** a baixa movimenta o caixa (valor + juros > 0) */
  mexeNoCaixa: boolean;
};

/**
 * Regras 1 (só desconto) e conta de caixa — PURA, sem banco. Devolve a frase do erro ou os valores normalizados.
 * Ordem das mensagens igual à do V1: valor ausente → negativos → conta de caixa.
 */
export function validarValoresBaixa(
  modo: ModoFin,
  entrada: {
    valor: unknown;
    juros: unknown;
    desconto: unknown;
    idContaCaixa: unknown;
  },
): { ok: true; dados: ValoresBaixa } | { ok: false; message: string } {
  const t = CFG[modo];
  const valor = numeroDaBaixa(entrada.valor);
  const juros = numeroDaBaixa(entrada.juros);
  const desconto = numeroDaBaixa(entrada.desconto);
  if (![valor, juros, desconto].every(Number.isFinite))
    return { ok: false, message: "Valor, juros e desconto devem ser números." };
  if (valor < 0 || juros < 0 || desconto < 0)
    return { ok: false, message: "Valores não podem ser negativos." };
  if (!(valor > 0) && !(desconto > 0))
    return {
      ok: false,
      message: `Informe o valor ${t.campo} (ou só o desconto).`,
    };
  const mexeNoCaixa = valor + juros > 0;
  if (mexeNoCaixa && !entrada.idContaCaixa)
    return { ok: false, message: `Informe a conta de caixa do ${t.ato}.` };
  return { ok: true, dados: { valor, juros, desconto, mexeNoCaixa } };
}

type Cliente = {
  query: (
    sql: string,
    params: unknown[],
  ) => Promise<{ rows: Record<string, any>[] }>;
};

/**
 * Regras 2 (excesso) e 3 (repetição) — DENTRO da transação de gravação, ANTES do INSERT. Trava a parcela
 * (`FOR UPDATE`), confere que ela é desta conta, lê o saldo em aberto pelo critério único e procura a mesma baixa
 * recente. Qualquer recusa lança `ValidacaoFin` (a transação desfaz tudo).
 */
export async function conferirBaixaNaParcela(
  client: Cliente,
  modo: ModoFin,
  a: {
    idConta: unknown;
    idParcela: unknown;
    data: string;
    valor: number;
    juros: number;
    desconto: number;
  },
): Promise<void> {
  const t = CFG[modo];
  // 1) trava a parcela: quem chegar depois espera e, ao seguir, lê o saldo já com a baixa de quem chegou antes
  const trava = await client.query(
    `SELECT id, ${t.fk} AS id_conta FROM ${t.parcelas} WHERE id = $1 FOR UPDATE`,
    [a.idParcela],
  );
  if (!trava.rows.length)
    throw new ValidacaoFin("Parcela não encontrada (pode ter sido excluída).");
  if (a.idConta != null && String(trava.rows[0].id_conta) !== String(a.idConta))
    throw new ValidacaoFin("Esta parcela não pertence a esta conta.");

  // 2) saldo em aberto pelo critério ÚNICO (saldo-aberto.ts)
  const s = await client.query(
    `SELECT COALESCE(p.status, 'ABERTO') AS status_parcela, c.status AS status_conta,
            ${saldoAbertoParcelaSql(modo, "p", "bx", "c")}::numeric AS saldo_aberto
       FROM ${t.parcelas} p
       JOIN ${t.contas} c ON c.id = p.${t.fk}
       ${descontoLedgerJoin(modo, "p", "bx")}
      WHERE p.id = $1`,
    [a.idParcela],
  );
  const x = s.rows[0];
  if (x.status_conta === "CANCELADO")
    throw new ValidacaoFin("A conta desta parcela está cancelada.");
  if (x.status_parcela === t.quitado)
    throw new ValidacaoFin("A parcela já está quitada.");
  const saldo = Math.round(Number(x.saldo_aberto) * 100);
  const abate = Math.round((a.valor + a.desconto) * 100);
  if (abate > saldo) {
    const rot = modo === "pagar" ? "pago" : "recebido";
    throw new ValidacaoFin(
      `Valor ${rot} + desconto (${brl(abate / 100)}) é maior que o saldo da parcela (${brl(Math.max(0, saldo) / 100)}). ` +
        `Reduza o valor ${rot}: o desconto já abate o saldo.`,
    );
  }

  // 3) a MESMA baixa acabou de ser gravada (e não foi estornada)?
  const repetida = await client.query(
    `SELECT b.id FROM ${t.baixas} b
      WHERE b.id_parcela = $1 AND b.tipo = 'BAIXA' AND b.${t.valor} = $2 AND b.desconto = $3 AND b.juros = $4
        AND b.data = $5::date
        AND b.created_at > LOCALTIMESTAMP - make_interval(secs => $6)
        AND NOT EXISTS (SELECT 1 FROM ${t.baixas} e WHERE e.estorno_de = b.id)
      LIMIT 1`,
    // created_at é `timestamp` sem fuso (DEFAULT CURRENT_TIMESTAMP): compara com LOCALTIMESTAMP, mesmo tipo e mesmo fuso
    [a.idParcela, a.valor, a.desconto, a.juros, a.data, JANELA_REPETICAO_SEG],
  );
  if (repetida.rows.length)
    throw new ValidacaoFin(
      `Este mesmo ${t.ato} acabou de ser lançado (há instantes). Confira o extrato da conta antes de lançar de novo.`,
    );
}

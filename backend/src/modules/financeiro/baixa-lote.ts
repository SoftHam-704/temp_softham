/**
 * BAIXA EM LOTE de parcelas (FIN item 3, 03/11/2026) — funcionalidade NOVA do V2 (o V1 não tem).
 *
 * Regras conservadoras (a validar pelo Hamilton):
 *  - SÓ QUITAÇÃO TOTAL: cada parcela é baixada pelo seu `saldo_aberto` (critério único de saldo-aberto.ts), com
 *    juros = 0 e desconto = 0. Baixa parcial, juros ou desconto = baixa individual.
 *  - Mesma data, mesma conta de caixa/banco e mesma observação para todas as parcelas do lote.
 *  - Cada parcela tem que existir, estar ABERTA (nunca quitada nem de conta cancelada) e ter saldo > 0; a conta de
 *    caixa tem que existir e estar ativa. Qualquer falha = NADA é gravado (tudo ou nada, uma transação).
 *  - Cada baixa é feita pela MESMA função da baixa individual (`registrarBaixaPagar/Receber`): ledger, lançamento no
 *    Livro Caixa e recálculo da parcela/conta saem idênticos a N baixas individuais.
 *  - `total_esperado` (opcional, o total que o usuário viu e confirmou na prévia): se o total recalculado na
 *    gravação for diferente, recusa (409) — protege contra prévia velha (outra pessoa baixou/estornou no meio).
 *  - Limite: MAX_PARCELAS_BAIXA_LOTE parcelas por lote.
 *
 * Limite conhecido: o `id` de parcela de Pagar e o de Receber são sequências independentes; o servidor não consegue
 * saber se um id "era do outro tipo" — ele só olha na tabela do `tipo` informado. A proteção real é o
 * `total_esperado` + a tela só listar parcelas do tipo certo.
 */
import { dataIsoValida, TETO_VALOR } from "./validar-conta";
import {
  descontoLedgerJoin,
  saldoAbertoParcelaSql,
  type ModoFin,
} from "./saldo-aberto";

/** Limite de parcelas por lote de baixa (cada uma faz ~6 consultas dentro da transação). */
export const MAX_PARCELAS_BAIXA_LOTE = 200;

type Consulta = (
  sql: string,
  params: unknown[],
) => Promise<{ rows: Record<string, any>[] }>;

const CFG = {
  pagar: {
    parcelas: "fin_parcelas_pagar",
    contas: "fin_contas_pagar",
    fk: "id_conta_pagar",
    fav: "id_fornecedor",
    favTabela: "fin_fornecedores",
  },
  receber: {
    parcelas: "fin_parcelas_receber",
    contas: "fin_contas_receber",
    fk: "id_conta_receber",
    fav: "id_cliente",
    favTabela: "fin_clientes",
  },
} as const;

export type ParcelaAnalisada = {
  id_parcela: number;
  ok: boolean;
  erro: string | null;
  id_conta: number | null;
  numero_parcela: number | null;
  descricao: string | null;
  numero_documento: string | null;
  favorecido: string | null;
  data_vencimento: string | null;
  valor_centavos: number | null;
  /** o que seria baixado (= saldo em aberto, centavos); 0 se recusada */
  saldo_centavos: number;
};

export type EntradaBaixaLote = {
  tipo: ModoFin;
  ids: number[];
  data: string;
  idContaCaixa: number;
};

/** Valida o envelope (sem tocar no banco). Devolve a mensagem de erro ou os dados normalizados. */
export function validarEnvelopeBaixa(
  b: Record<string, unknown> | undefined,
): { ok: true; dados: EntradaBaixaLote } | { ok: false; message: string } {
  const falha = (message: string) => ({ ok: false as const, message });
  const x = b ?? {};
  if (x.tipo !== "pagar" && x.tipo !== "receber")
    return falha('Informe o tipo da baixa: "pagar" ou "receber".');
  if (!Array.isArray(x.ids_parcela) || x.ids_parcela.length === 0)
    return falha("Selecione ao menos uma parcela.");
  if (x.ids_parcela.length > MAX_PARCELAS_BAIXA_LOTE)
    return falha(
      `Uma baixa em lote aceita no máximo ${MAX_PARCELAS_BAIXA_LOTE} parcelas (vieram ${x.ids_parcela.length}). Divida em mais de um lote.`,
    );
  const ids: number[] = [];
  const vistos = new Set<number>();
  for (const v of x.ids_parcela) {
    const n =
      typeof v === "string" && /^\d+$/.test(v.trim()) ? Number(v.trim()) : v;
    if (
      typeof n !== "number" ||
      !Number.isInteger(n) ||
      n <= 0 ||
      n > 2147483647
    )
      return falha("Há uma parcela inválida na seleção.");
    if (vistos.has(n)) return falha(`A parcela ${n} aparece mais de uma vez.`);
    vistos.add(n);
    ids.push(n);
  }
  if (x.data == null || x.data === "") return falha("Informe a data da baixa.");
  if (!dataIsoValida(x.data))
    return falha(
      "A data da baixa é inválida. Use uma data real entre 2000 e 2100.",
    );
  const cx =
    typeof x.id_conta_caixa === "string" && /^\d+$/.test(x.id_conta_caixa)
      ? Number(x.id_conta_caixa)
      : x.id_conta_caixa;
  if (
    typeof cx !== "number" ||
    !Number.isInteger(cx) ||
    cx <= 0 ||
    cx > 2147483647
  )
    return falha("Informe a conta de caixa/banco da baixa.");
  if (x.observacoes != null && typeof x.observacoes !== "string")
    return falha("As observações devem ser um texto.");
  if (typeof x.observacoes === "string" && x.observacoes.length > 2000)
    return falha("As observações passam de 2000 caracteres.");
  return {
    ok: true,
    dados: {
      tipo: x.tipo,
      ids,
      data: x.data as string,
      idContaCaixa: cx,
    },
  };
}

/** Trava as parcelas (ordem fixa de id, para não gerar deadlock entre dois lotes). SÓ dentro de transação de gravação. */
export async function travarParcelas(
  client: { query: Consulta },
  tipo: ModoFin,
  ids: number[],
): Promise<void> {
  await client.query(
    `SELECT id FROM ${CFG[tipo].parcelas} WHERE id = ANY($1::int[]) ORDER BY id FOR UPDATE`,
    [ids],
  );
}

/** Confere a conta de caixa/banco (existe e ativa) e devolve nome + saldo atual (mesma conta do Livro Caixa). */
export async function lerContaCaixa(
  consulta: Consulta,
  idContaCaixa: number,
): Promise<
  | { ok: true; nome: string; saldoAtualCentavos: number }
  | { ok: false; message: string }
> {
  const r = await consulta(
    `SELECT c.id, c.conta_nome, c.ativo,
            (c.saldo_inicial + COALESCE((
              SELECT SUM(CASE WHEN l.tipo='C' THEN l.valor ELSE -l.valor END)
              FROM livro_caixa_lancamentos l WHERE l.conta_id = c.id
            ), 0)) AS saldo_atual
       FROM livro_caixa_contas c WHERE c.id = $1`,
    [idContaCaixa],
  );
  if (!r.rows.length)
    return {
      ok: false,
      message: "A conta de caixa/banco escolhida não existe mais.",
    };
  if (r.rows[0].ativo === false)
    return {
      ok: false,
      message: "A conta de caixa/banco escolhida está inativa.",
    };
  return {
    ok: true,
    nome: String(r.rows[0].conta_nome),
    saldoAtualCentavos: Math.round(Number(r.rows[0].saldo_atual) * 100),
  };
}

/**
 * Lê as parcelas pedidas e decide, uma a uma, se podem ser baixadas e por quanto (saldo_aberto do critério único).
 * Não grava. A ordem devolvida é a da seleção.
 */
export async function analisarBaixaLote(
  consulta: Consulta,
  tipo: ModoFin,
  ids: number[],
): Promise<ParcelaAnalisada[]> {
  const c = CFG[tipo];
  const r = await consulta(
    `SELECT p.id, p.${c.fk} AS id_conta, p.numero_parcela, p.valor,
            to_char(p.data_vencimento, 'YYYY-MM-DD') AS venc,
            COALESCE(p.status, 'ABERTO') AS status_parcela,
            ct.status AS status_conta, ct.descricao, ct.numero_documento,
            COALESCE(f.nome_fantasia, f.nome_razao) AS favorecido,
            ${saldoAbertoParcelaSql(tipo, "p", "bx", "ct")} AS saldo_aberto
       FROM ${c.parcelas} p
       JOIN ${c.contas} ct ON ct.id = p.${c.fk}
       LEFT JOIN ${c.favTabela} f ON f.id = ct.${c.fav}
       ${descontoLedgerJoin(tipo, "p", "bx")}
      WHERE p.id = ANY($1::int[])`,
    [ids],
  );
  const porId = new Map<number, Record<string, any>>(
    r.rows.map((x) => [Number(x.id), x]),
  );
  return ids.map((id): ParcelaAnalisada => {
    const x = porId.get(id);
    const base = {
      id_parcela: id,
      id_conta: null as number | null,
      numero_parcela: null as number | null,
      descricao: null as string | null,
      numero_documento: null as string | null,
      favorecido: null as string | null,
      data_vencimento: null as string | null,
      valor_centavos: null as number | null,
      saldo_centavos: 0,
    };
    if (!x)
      return {
        ...base,
        ok: false,
        erro: "Parcela não encontrada (pode ter sido excluída).",
      };
    const comDados = {
      ...base,
      id_conta: Number(x.id_conta),
      numero_parcela: Number(x.numero_parcela),
      descricao: x.descricao as string | null,
      numero_documento: (x.numero_documento as string | null) ?? null,
      favorecido: (x.favorecido as string | null) ?? null,
      data_vencimento: String(x.venc),
      valor_centavos: Math.round(Number(x.valor) * 100),
    };
    if (x.status_conta === "CANCELADO")
      return {
        ...comDados,
        ok: false,
        erro: "A conta desta parcela está cancelada.",
      };
    if (x.status_parcela !== "ABERTO" && x.status_parcela !== "VENCIDO")
      return {
        ...comDados,
        ok: false,
        erro:
          x.status_parcela === "PAGO" || x.status_parcela === "RECEBIDO"
            ? "A parcela já está quitada."
            : "A parcela não está em aberto.",
      };
    const saldo = Math.round(Number(x.saldo_aberto) * 100);
    if (!(saldo > 0))
      return {
        ...comDados,
        ok: false,
        erro: "A parcela não tem saldo em aberto para baixar.",
      };
    if (saldo / 100 > TETO_VALOR)
      return {
        ...comDados,
        ok: false,
        erro: "O saldo da parcela passa do limite aceito.",
      };
    return { ...comDados, ok: true, erro: null, saldo_centavos: saldo };
  });
}

export function resumoBaixa(parcelas: ParcelaAnalisada[]) {
  const comErro = parcelas.filter((p) => !p.ok).length;
  const total = parcelas.reduce((s, p) => s + p.saldo_centavos, 0);
  return {
    total_parcelas: parcelas.length,
    parcelas_com_erro: comErro,
    total_centavos: total,
    pode_gravar: parcelas.length > 0 && comErro === 0,
  };
}

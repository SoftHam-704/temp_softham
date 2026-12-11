/**
 * Reserva de cota da análise de PDF por IA.
 *
 * A reserva ocorre ANTES da chamada externa e fica registrada mesmo se o
 * provedor falhar: tentativa também consome o orçamento. O advisory lock só
 * protege `COUNT → INSERT`; jamais fica aberto enquanto esperamos a rede.
 */
import { pool, query } from "../../../config/db";
import type { JwtPayload } from "../../../middleware/auth";
import type { UsoDaAnaliseIa } from "./analisePedidoComIa.service";

const ORIGEM = "pdf_import_ia";
const TZ_REP = process.env.IRIS_TZ || "America/Sao_Paulo";

export class ErroLimiteAnalisePedidoIa extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly status: number,
  ) {
    super(message);
  }
}

export type ReservaAnalisePedidoIa = Readonly<{
  id: number;
  empresaId: number;
}>;

function limiteDiario(): number {
  const bruto = Number(process.env.PDF_IA_LIMITE_USUARIO_DIA ?? "20");
  return Number.isInteger(bruto) && bruto > 0 ? bruto : 20;
}

function alertaMensalUsd(): number {
  const valor = Number(process.env.PDF_IA_ALERTA_MENSAL_USD);
  return Number.isFinite(valor) && valor > 0 ? valor : 0;
}

const inicioLocal = (unidade: "day" | "month") =>
  `(date_trunc('${unidade}', now() AT TIME ZONE '${TZ_REP}') AT TIME ZONE '${TZ_REP}')`;

function identidade(user: JwtPayload | undefined): {
  userId: number;
  empresaId: number;
  schema: string;
} {
  if (
    !user ||
    !Number.isInteger(user.userId) ||
    typeof user.empresaId !== "number" ||
    !Number.isInteger(user.empresaId)
  ) {
    throw new ErroLimiteAnalisePedidoIa(
      "PDF_IA_IDENTIDADE_INCOMPLETA",
      "A análise por IA exige um usuário e uma empresa identificados.",
      403,
    );
  }
  return {
    userId: user.userId,
    empresaId: user.empresaId,
    schema: user.schema ?? "",
  };
}

export async function reservarAnalisePedidoIa(
  user: JwtPayload | undefined,
): Promise<ReservaAnalisePedidoIa> {
  const quem = identidade(user);
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    // A chave inclui o dia civil do Postgres no fuso do REP; lock barato,
    // transacional e apenas durante a reserva, nunca durante a chamada HTTP.
    await client.query(
      `SELECT pg_advisory_xact_lock(hashtext($1 || ':' || (now() AT TIME ZONE $2)::date::text))`,
      [`pdf-import-ia:${quem.empresaId}:${quem.userId}`, TZ_REP],
    );
    const consumo = await client.query<{ total: string }>(
      `SELECT COUNT(*)::text AS total
         FROM public.iris_uso
        WHERE user_id = $1
          AND origem = $2
          AND empresa_id = $3
          AND criado_em >= ${inicioLocal("day")}`,
      [quem.userId, ORIGEM, quem.empresaId],
    );
    if (Number(consumo.rows[0]?.total) >= limiteDiario()) {
      throw new ErroLimiteAnalisePedidoIa(
        "PDF_IA_LIMITE_DIARIO_ATINGIDO",
        `Você atingiu o limite de ${limiteDiario()} análises de PDF por IA hoje. Tente novamente amanhã.`,
        429,
      );
    }
    const registro = await client.query<{ id: number }>(
      `INSERT INTO public.iris_uso
         (empresa_id, tenant_schema, user_id, vendedor_id, modelo, classe,
          input_tokens, output_tokens, cache_read_tokens, cache_write_tokens,
          custo_usd, stop_reason, duracao_ms, origem)
       VALUES ($1, $2, $3, NULL, 'pendente', 'pdf_texto', 0, 0, 0, 0, 0,
               'reservada', NULL, $4)
       RETURNING id`,
      [quem.empresaId, quem.schema, quem.userId, ORIGEM],
    );
    await client.query("COMMIT");
    const id = registro.rows[0]?.id;
    if (!id) throw new Error("reserva de IA sem identificador");
    return { id, empresaId: quem.empresaId };
  } catch (erro) {
    try {
      await client.query("ROLLBACK");
    } catch {
      // Se o BEGIN já foi encerrado, nada há para recuperar.
    }
    if (erro instanceof ErroLimiteAnalisePedidoIa) throw erro;
    console.error(
      "⚠️ [orders/pdf-ia] telemetria indisponível; análise bloqueada:",
      erro instanceof Error ? erro.message : erro,
    );
    throw new ErroLimiteAnalisePedidoIa(
      "PDF_IA_TELEMETRIA_INDISPONIVEL",
      "A análise por IA está temporariamente indisponível para preservar seu limite de uso.",
      503,
    );
  } finally {
    client.release();
  }
}

/** Não deixa uma falha de telemetria derrubar a resposta depois da reserva.
 * A reserva já protege a cota; esta atualização melhora custo e auditoria. */
export async function finalizarAnalisePedidoIa(
  reserva: ReservaAnalisePedidoIa,
  uso: UsoDaAnaliseIa | null,
  stopReason: string,
  duracaoMs: number,
): Promise<void> {
  try {
    await query(
      `UPDATE public.iris_uso
          SET modelo = $2,
              input_tokens = $3,
              output_tokens = $4,
              custo_usd = $5,
              stop_reason = $6,
              duracao_ms = $7
        WHERE id = $1
          AND origem = $8`,
      [
        reserva.id,
        uso?.modelo ?? "openai_indisponivel",
        uso?.inputTokens ?? 0,
        uso?.outputTokens ?? 0,
        uso?.custoUsd ?? 0,
        stopReason,
        Math.max(0, Math.trunc(duracaoMs)),
        ORIGEM,
      ],
    );
  } catch (erro) {
    console.error(
      "⚠️ [orders/pdf-ia] não foi possível finalizar telemetria:",
      erro instanceof Error ? erro.message : erro,
    );
  }
}

/** Alerta não bloqueante: a chamada já aconteceu e a prévia continua visível. */
export async function avisoMensalDaAnalisePdfIa(
  empresaId: number,
): Promise<string | null> {
  const teto = alertaMensalUsd();
  if (teto === 0) return null;
  try {
    const resultado = await query<{ custo: string }>(
      `SELECT COALESCE(SUM(custo_usd), 0)::text AS custo
         FROM public.iris_uso
        WHERE empresa_id = $1
          AND origem = $2
          AND criado_em >= ${inicioLocal("month")}`,
      [empresaId, ORIGEM],
    );
    const custo = Number(resultado.rows[0]?.custo) || 0;
    return custo >= teto
      ? `O piloto de análise de PDF atingiu US$ ${custo.toFixed(2)} neste mês (alerta configurado: US$ ${teto.toFixed(2)}).`
      : null;
  } catch (erro) {
    console.error(
      "⚠️ [orders/pdf-ia] alerta mensal indisponível:",
      erro instanceof Error ? erro.message : erro,
    );
    return null;
  }
}

/**
 * CAMADA 0 (medir) da TRAVA DE ORÇAMENTO DE IA (Hamilton, 2026-07-31) — grava
 * cada chamada ao modelo em `public.iris_uso` (tabela do `dba`, banco `repone`)
 * e lê de volta os agregados que as camadas 2-4 (`iris-orcamento.ts`) precisam
 * pra decidir se degrada. Este módulo NÃO decide nada — só mede.
 *
 * ⚠️ `public.iris_uso` é QUALIFICADO sempre: o pool (`config/db.ts`) abre com
 * `search_path=softhamdev,public` (schema do tenant primeiro), e essa tabela é
 * a única do `public` puro que este módulo toca — sem o prefixo, um dia em que
 * `softhamdev` ganhar uma tabela `iris_uso` própria isso quebraria em silêncio.
 *
 * ── DOUTRINA FAIL-OPEN (o OPOSTO do auth, de propósito) ─────────────────────
 * Em auth, fail-CLOSED é a lei: na dúvida, nega. AQUI é o contrário: se a
 * telemetria de custo estiver fora do ar (banco caiu, query deu erro), a IRIS
 * TEM que continuar respondendo — bloquear os 35 REPs porque um SELECT de
 * telemetria falhou seria trocar um problema pequeno (a trava cega por um
 * instante) por um problema grande (ninguém mais usa a IRIS). Por isso TODA
 * função de leitura abaixo devolve zero (nunca lança) quando a query falha —
 * zero de consumo lido = "não há indício de estouro" = `avaliarOrcamento`
 * segue no nível "ok". `registrarUso` (a escrita) segue a mesma lei por outro
 * caminho: fire-and-forget com catch interno, o mesmo padrão da PONTE DE
 * SENHA (`modules/auth/auth-service.ts` — "falha de escrita NUNCA derruba
 * quem já autenticou"; aqui, "falha de telemetria NUNCA atrasa/derruba a
 * resposta da IRIS").
 */
import { query } from "../config/db";

export interface RegistroUso {
  empresaId?: number;
  tenantSchema: string;
  userId?: number;
  vendedorId?: number | null;
  modelo: string;
  /** "simples" | "complexa" | "erro" (ver `modules/iris/router.ts`), ou uma
   * marca própria (ex.: "haiku_only(orcamento)") quando a trava força o
   * modelo sem passar pelo roteador — string livre, telemetria não valida. */
  classe?: string | null;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  custoUsd: number;
  stopReason?: string | null;
  duracaoMs?: number | null;
  /** 'chat' | 'roteador' — de onde veio a chamada ao modelo. Default 'chat'. */
  origem?: string;
  /**
   * D-12 (F6b): o turno guardado a que esta chamada pertence. OPCIONAL e ausente em todo chamador que não é o chat
   * com `conversas_v1` — sem ele, o SQL é EXATAMENTE o de antes desta missão, byte a byte.
   *
   * A coluna `public.iris_uso.turno_id` ainda não existe no cluster (a migration não foi aplicada). Se o `INSERT` com
   * ela falhar por coluna inexistente (`42703`), a gravação é repetida sem ela: perder o registro de custo cegaria a
   * trava de orçamento, que é pior do que perder o vínculo com o turno.
   */
  turnoId?: string | null;
}

export interface ConsumoResumo {
  custoUsd: number;
  consultas: number;
}

/**
 * Insere 1 linha de telemetria em `public.iris_uso`. FIRE-AND-FORGET: o
 * chamador (`chat.controller.ts`) NÃO deve `await` isto no caminho crítico —
 * a função nunca rejeita (catch interno), então mesmo se alguém esquecer o
 * `await` o processo não quebra e a resposta da IRIS já foi enviada de
 * qualquer forma.
 */
export async function registrarUso(dados: RegistroUso): Promise<void> {
  try {
    const valores = [
      dados.empresaId ?? null,
      dados.tenantSchema,
      dados.userId ?? null,
      dados.vendedorId ?? null,
      dados.modelo,
      dados.classe ?? null,
      dados.inputTokens,
      dados.outputTokens,
      dados.cacheReadTokens,
      dados.cacheWriteTokens,
      dados.custoUsd,
      dados.stopReason ?? null,
      dados.duracaoMs ?? null,
      dados.origem ?? "chat",
    ];
    /* D-12 (F6b): com `turnoId` a coluna entra; se ela ainda não existir no cluster, cai no INSERT de baixo. */
    if (dados.turnoId) {
      try {
        await query(
          `INSERT INTO public.iris_uso
             (empresa_id, tenant_schema, user_id, vendedor_id, modelo, classe,
              input_tokens, output_tokens, cache_read_tokens, cache_write_tokens,
              custo_usd, stop_reason, duracao_ms, origem, turno_id)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,
          [...valores, dados.turnoId],
        );
        return;
      } catch (e) {
        /* `42703` = coluna inexistente. Qualquer outro erro sobe para o catch de fora, que loga e segue. */
        if ((e as { code?: string } | null)?.code !== "42703") throw e;
      }
    }
    /* SQL de HOJE, byte a byte: é o que roda quando não há `turnoId` (todos os chamadores anteriores à F6b). */
    await query(
      `INSERT INTO public.iris_uso
         (empresa_id, tenant_schema, user_id, vendedor_id, modelo, classe,
          input_tokens, output_tokens, cache_read_tokens, cache_write_tokens,
          custo_usd, stop_reason, duracao_ms, origem)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
      valores,
    );
  } catch (e) {
    console.error(
      "⚠️ [iris-uso] falha ao gravar telemetria de custo (ignorada de propósito — " +
        "nunca derruba/atrasa a resposta da IRIS):",
      e instanceof Error ? e.message : e,
    );
  }
}

/** Doutrina fail-open (ver cabeçalho do arquivo) aplicada a toda leitura:
 * devolve `fallback` e loga em vez de deixar a exceção subir. */
async function contarSeguro<T>(
  label: string,
  fallback: T,
  fn: () => Promise<T>,
): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    console.error(
      `⚠️ [iris-uso] telemetria indisponível (${label}) — seguindo fail-open (0):`,
      e instanceof Error ? e.message : e,
    );
    return fallback;
  }
}

/**
 * FUSO DO REP — o servidor Postgres roda em **UTC**, mas "hoje" e "este mês" são do
 * REP, no fuso dele (`America/Sao_Paulo`, achado do `dba` ao criar a tabela). Sem isto,
 * a cota diária **vira 3h mais cedo**: às 21h de Brasília o dia UTC já mudou e o REP
 * ganharia cota nova no meio da noite de trabalho. Idem pro teto mensal na virada do mês.
 *
 * A expressão `date_trunc(u, now() AT TIME ZONE TZ) AT TIME ZONE TZ` devolve o
 * **timestamptz** da meia-noite local — e como vira uma CONSTANTE no plano, o índice
 * `(user_id, criado_em DESC)` continua sendo usado (sargável). Não envolver `criado_em`
 * numa função, senão o índice morre.
 */
const TZ_REP = process.env.IRIS_TZ || "America/Sao_Paulo";
const inicioDe = (unidade: "day" | "month") =>
  `(date_trunc('${unidade}', now() AT TIME ZONE '${TZ_REP}') AT TIME ZONE '${TZ_REP}')`;

/* `iris_uso` é do `public` e o código do usuário se repete entre empresas: a cota do REP é por empresa também. */
const daEmpresa = (empresaId?: number) =>
  empresaId === undefined ? "" : " AND empresa_id = $2";
const comEmpresa = (userId: number, empresaId?: number) =>
  empresaId === undefined ? [userId] : [userId, empresaId];

/** Consumo do REP desde o início do DIA de hoje **no fuso do REP** — alimenta a
 * CAMADA 2 (cota diária). */
export function consumoDoRepHoje(
  userId: number,
  empresaId?: number,
): Promise<ConsumoResumo> {
  return contarSeguro(
    "consumoDoRepHoje",
    { custoUsd: 0, consultas: 0 },
    async () => {
      const r = await query<{ custo: string | null; consultas: string }>(
        `SELECT COALESCE(SUM(custo_usd), 0) AS custo, COUNT(*) AS consultas
         FROM public.iris_uso
        WHERE user_id = $1
          AND criado_em >= ${inicioDe("day")}${daEmpresa(empresaId)}`,
        comEmpresa(userId, empresaId),
      );
      return {
        custoUsd: Number(r.rows[0]?.custo) || 0,
        consultas: Number(r.rows[0]?.consultas) || 0,
      };
    },
  );
}

/** Consumo do TENANT desde o início do MÊS (`date_trunc('month', now())`) —
 * alimenta a CAMADA 3 (teto do tenant). */
export function consumoDoTenantNoMes(
  empresaId: number,
): Promise<ConsumoResumo> {
  return contarSeguro(
    "consumoDoTenantNoMes",
    { custoUsd: 0, consultas: 0 },
    async () => {
      const r = await query<{ custo: string | null; consultas: string }>(
        `SELECT COALESCE(SUM(custo_usd), 0) AS custo, COUNT(*) AS consultas
           FROM public.iris_uso
          WHERE empresa_id = $1
            AND criado_em >= ${inicioDe("month")}`,
        [empresaId],
      );
      return {
        custoUsd: Number(r.rows[0]?.custo) || 0,
        consultas: Number(r.rows[0]?.consultas) || 0,
      };
    },
  );
}

/** Consumo (USD) do REP na ÚLTIMA 1 HORA corrida — o lado "esse REP" do
 * disjuntor (CAMADA 4). */
export function consumoDoRepUltimaHora(
  userId: number,
  empresaId?: number,
): Promise<number> {
  return contarSeguro("consumoDoRepUltimaHora", 0, async () => {
    const r = await query<{ custo: string | null }>(
      `SELECT COALESCE(SUM(custo_usd), 0) AS custo
         FROM public.iris_uso
        WHERE user_id = $1
          AND criado_em >= now() - interval '1 hour'${daEmpresa(empresaId)}`,
      comEmpresa(userId, empresaId),
    );
    return Number(r.rows[0]?.custo) || 0;
  });
}

/** Mediana (USD) do consumo POR REP do tenant na última 1 hora — o lado
 * "padrão da equipe" do disjuntor (CAMADA 4). Agrupa por `user_id` e tira a
 * mediana (`percentile_cont`, nativo do Postgres) dos totais — mediana em vez
 * de média porque 1 REP muito ativo não deve puxar o próprio limiar pra cima. */
export function medianaPorRepUltimaHora(empresaId: number): Promise<number> {
  return contarSeguro("medianaPorRepUltimaHora", 0, async () => {
    const r = await query<{ mediana: string | null }>(
      `SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY total) AS mediana
         FROM (
           SELECT user_id, SUM(custo_usd) AS total
             FROM public.iris_uso
            WHERE empresa_id = $1
              AND criado_em >= now() - interval '1 hour'
            GROUP BY user_id
         ) por_rep`,
      [empresaId],
    );
    return Number(r.rows[0]?.mediana) || 0;
  });
}

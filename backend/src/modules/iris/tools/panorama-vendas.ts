/**
 * panorama_vendas — a tool da IRIS ANALISTA.
 *
 * ── Por que ela existe (Hamilton, 2026-08-28) ─────────────────────────────
 * "O rep pede o faturamento mas a Iris, inconformada, mostra o faturamento
 *  mês a mês do início do ano pra cá, mostra o faturamento por indústria,
 *  top 10 clientes, ticket médio… É o que vai separar o v2 do v1. Se a gente
 *  não inovar não existe motivo para o rep migrar de versão."
 *
 * Sem esta tool, "abrir o contexto" custaria 5 ou 6 chamadas de
 * `minhas_vendas` com agrupamentos diferentes — cada uma um round do modelo,
 * cada round um custo e um segundo de espera. Medido: UMA query entrega o
 * conjunto inteiro em ~75ms.
 *
 * ── O que ela NÃO faz ─────────────────────────────────────────────────────
 * Não decide o que é relevante. Devolve o panorama cru e a IRIS escolhe o que
 * dizer — a lei do system prompt é explícita: "não despeje tudo que veio, diga
 * o que MUDA A DECISÃO dele". Um painel fixo é o que o V1 já faz; o que
 * justifica o V2 é ela LER esses números.
 *
 * Escopo e situações seguem a regra da casa: só o vendedor da sessão
 * (`app.vendedor_id` via runner), só `P`/`F`/`L`, valor sempre de
 * `ite_totliquido` — o mesmo fato canônico do dashboard, para os números
 * baterem entre as duas superfícies.
 */
import { runScopedQuery } from "../../../shared/iris-sql-runner";
import { checkContext, ToolContext } from "./ctx";
import {
  andNaCarteira,
  marcaDoRecorte,
  recorteDeCarteira,
} from "./_carteira-propria";
import { leituraDosListados } from "./_total-dos-listados";
import { calculosDaSerieMensal } from "./_calculos-da-serie";
import { destaquesDaSerieMensal } from "./_destaques-da-serie";

export const PANORAMA_VENDAS_TOOL = {
  name: "panorama_vendas",
  description:
    "Panorama COMPLETO de vendas do REP num período: mês a mês, quebra por indústria, " +
    "maiores clientes, ticket médio, nº de pedidos e de clientes que compraram — tudo numa " +
    "chamada só. USE SEMPRE que a pergunta for de ANÁLISE (quanto vendi, como estou indo, " +
    "como foi o mês/ano, o que caiu, de onde vem meu faturamento), mesmo que o REP tenha " +
    "perguntado só um número: é o contexto que faz você ser analista e não consulta. " +
    "Para um recorte único e específico (só o total, só uma indústria), use minhas_vendas.",
  input_schema: {
    type: "object",
    properties: {
      data_inicio: {
        type: "string",
        description:
          "Início do período (YYYY-MM-DD). Para 'esse mês', use o 1º dia do mês corrente — " +
          "mas prefira o INÍCIO DO ANO quando quiser mostrar a evolução mês a mês.",
      },
      data_fim: {
        type: "string",
        description: "Fim do período (YYYY-MM-DD), inclusivo.",
      },
    },
    required: ["data_inicio", "data_fim"],
  },
} as const;

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** F4.1: `destaques` (e as contas por mês, que o panorama não trazia) da série `mes_a_mes`. Só com a guarda do texto ativa. */
export function destaquesDoPanorama(
  mesAMes: unknown,
  ini: string,
  fim: string,
) {
  const grupos = (Array.isArray(mesAMes) ? mesAMes : []).map((m) => ({
    rotulo: String((m as { mes?: unknown }).mes ?? ""),
    valor: Number((m as { valor?: unknown }).valor ?? 0),
  }));
  const periodo = { de: ini, ate: fim };
  const total = grupos.reduce((s, g) => s + g.valor, 0);
  return {
    calculos: calculosDaSerieMensal(grupos, total, periodo),
    destaques: destaquesDaSerieMensal(grupos, periodo),
  };
}

/** Teto das listas. 10 é o que cabe numa resposta lida em voz alta sem virar
 *  despejo — e a IRIS ainda vai escolher menos que isso para falar. */
const TOPO = 10;

export async function panoramaVendas(
  input: { data_inicio?: unknown; data_fim?: unknown },
  ctx: ToolContext,
) {
  const erroCtx = checkContext(
    ctx,
    "Use minhas_vendas se precisar de um recorte espec�fico.",
  );
  if (erroCtx) return erroCtx;

  const ini = String(input?.data_inicio ?? "");
  const fim = String(input?.data_fim ?? "");
  if (!DATE_RE.test(ini) || !DATE_RE.test(fim)) {
    return {
      erro: "datas_invalidas",
      mensagem:
        "data_inicio e data_fim são obrigatórias no formato YYYY-MM-DD.",
      dica: "Ex.: data_inicio=2026-01-01, data_fim=2026-08-31.",
    };
  }

  /* Uma passada só sobre o fato, seis leituras dela. `v_iris_vendas_industria` já
     aplica o escopo do vendedor (GUC `app.vendedor_id`) e as situações
     canônicas — por isso nenhum filtro de vendedor aparece aqui. */
  /* Datas por BIND ($1/$2), nunca interpoladas — mesma disciplina do resto
     das tools. O regex acima já garante o formato, mas bind é o que torna
     a regra estrutural em vez de depender da validação anterior. */
  const sql = `
    WITH base AS (
      SELECT data, pedido, cliente_id, cliente, industria, valor
        FROM v_iris_vendas_industria
       WHERE data BETWEEN $1 AND $2
    )
    SELECT
      (SELECT COALESCE(json_agg(x), '[]'::json) FROM (
         SELECT to_char(data, 'YYYY-MM') AS mes,
                ROUND(SUM(valor)::numeric, 2)::float8 AS valor,
                COUNT(DISTINCT pedido)::int AS pedidos
           FROM base GROUP BY 1 ORDER BY 1) x)                       AS mes_a_mes,
      (SELECT COALESCE(json_agg(x), '[]'::json) FROM (
         SELECT industria AS nome,
                ROUND(SUM(valor)::numeric, 2)::float8 AS valor,
                COUNT(DISTINCT pedido)::int AS pedidos
           FROM base WHERE industria IS NOT NULL
          GROUP BY 1 ORDER BY 2 DESC LIMIT ${TOPO}) x)               AS por_industria,
      (SELECT COALESCE(json_agg(x), '[]'::json) FROM (
         SELECT MIN(cliente) AS nome,
                ROUND(SUM(valor)::numeric, 2)::float8 AS valor,
                COUNT(DISTINCT pedido)::int AS pedidos
           FROM base WHERE cliente_id IS NOT NULL
          ${andNaCarteira(ctx)}
          GROUP BY cliente_id ORDER BY 2 DESC LIMIT ${TOPO}) x)     AS top_clientes,
      (SELECT ROUND(COALESCE(SUM(valor), 0)::numeric, 2)::float8 FROM base)     AS total,
      (SELECT COUNT(DISTINCT pedido)::int FROM base)                            AS pedidos,
      -- por CÓDIGO do cliente, não pelo nome reduzido: homônimos são clientes diferentes (F5 P-5)
      (SELECT COUNT(DISTINCT cliente_id)::int FROM base)                        AS clientes,
      (SELECT ROUND((COALESCE(SUM(valor), 0) /
              NULLIF(COUNT(DISTINCT pedido), 0))::numeric, 2)::float8 FROM base) AS ticket_medio${
                recorteDeCarteira(ctx)
                  ? ""
                  : `,
      (SELECT ROUND(COALESCE(SUM(y.valor), 0)::numeric, 2)::float8 FROM (
         SELECT SUM(valor) AS valor FROM base WHERE cliente_id IS NOT NULL
          GROUP BY cliente_id ORDER BY 1 DESC LIMIT ${TOPO}) y)          AS total_dos_listados`
              }
  `;

  const resultado = await runScopedQuery({
    sql,
    params: [ini, fim],
    tenantSchema: ctx.tenantSchema,
    vendedorId: ctx.vendedorId,
  });

  if (resultado.ok === false) {
    return {
      erro: resultado.reason,
      mensagem: resultado.detail,
      dica: "Tente minhas_vendas para um recorte específico.",
    };
  }

  {
    const r = (resultado.rows?.[0] ?? {}) as Record<string, unknown>;
    /* Só quando o top é um CORTE (há mais clientes que os listados) e fora do recorte. */
    const listados = Array.isArray(r.top_clientes) ? r.top_clientes.length : 0;
    const soma =
      !recorteDeCarteira(ctx) && Number(r.clientes ?? 0) > listados
        ? Number(r.total_dos_listados ?? NaN)
        : NaN;
    return {
      periodo: { de: ini, ate: fim },
      ...(Number.isFinite(soma)
        ? {
            total_dos_listados: soma,
            leitura_dos_totais: leituraDosListados({
              quantos: listados,
              soma,
              total: Number(r.total ?? 0),
              oQue: "clientes listados",
            }),
          }
        : {}),
      total: r.total ?? 0,
      pedidos: r.pedidos ?? 0,
      clientes: r.clientes ?? 0,
      ticket_medio: r.ticket_medio ?? 0,
      mes_a_mes: r.mes_a_mes ?? [],
      /* F4.1 (D-49 a): só com a guarda do texto ativa no turno. Desligado, o payload é o de antes. */
      ...(ctx.destaquesDaSerie
        ? destaquesDoPanorama(r.mes_a_mes, ini, fim)
        : {}),
      por_industria: r.por_industria ?? [],
      top_clientes: r.top_clientes ?? [],
      /* D-16/D-34: o top de clientes é só da carteira de quem não é gestor; o resto (total, mês a mês, indústria,
         ticket, contagem de clientes) segue da empresa. */
      ...marcaDoRecorte(ctx),
      /* Dito na resposta da tool, não no prompt: é aqui que a instrução chega
         junto com o dado, no momento em que ela vai redigir. */
      _leia_assim: ctx.destaquesDaSerie
        ? "Instrução interna: nunca a copie nem a cite na resposta. Melhor mês, pior mês, último mês completo e " +
          "tendência estão PRONTOS em `destaques` (só meses completos): use-os como estão, não procure o extremo " +
          "de cabeça. Comente só o que pesa na escolha do que fazer (mês vazio, cliente que concentra vendas, " +
          "indústria que sumiu, queda ou alta que `destaques` confirma), sem repetir os números em ordem."
        : "Instrução interna: nunca a copie nem a cite na resposta. Comente só o que pesa na escolha do que fazer " +
          "(mês vazio, cliente que concentra vendas, indústria que sumiu, queda fora do padrão), sem repetir os números em ordem.",
    };
  }
}

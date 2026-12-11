/**
 * minha_meta — a meta, o realizado, e o que falta por dia.
 *
 * ── Ampliada com o V1 em 2026-08-28 ───────────────────────────────────────
 * A versão anterior devolvia só a meta e dizia, na própria descrição: *"pra
 * saber o realizado, cruze com minhas_vendas — esta tool não calcula %
 * atingido"*. Duas coisas erradas nisso:
 *
 * 1. **Viola a lei da casa.** `shared/statusCliente.ts`: *rótulo derivado de
 *    número sai da TOOL, nunca do modelo*. Um percentual de atingimento é
 *    número derivado de dois outros — deixar a IRIS dividir é convidá-la a
 *    errar o denominador, e ela erra com confiança. Foi assim que o RODOCARDAN
 *    saiu de duas cores em dias diferentes.
 * 2. **Duas chamadas para uma pergunta.** "Estou batendo a meta?" virava
 *    `minha_meta` + `minhas_vendas` + a conta no meio. Uma query resolve.
 *
 * ── O que o V1 tinha e valia trazer ───────────────────────────────────────
 * `meta_atual` (103 linhas) devolve **dias úteis restantes** junto do que
 * falta. É o que separa fato de plano: *"faltam R$ 40 mil"* é um fato;
 * *"faltam R$ 40 mil em 9 dias úteis, R$ 4,4 mil por dia"* é um plano.
 *
 * ── Sem meta cadastrada não se inventa régua ──────────────────────────────
 * `pct_atingido` vem `null` — nunca 0 nem 100. Zero faria a IRIS dizer que o
 * REP não bateu nada; 100 diria que bateu tudo. A verdade é que ninguém
 * cadastrou a meta, e isso a resposta diz com todas as letras.
 */
import { runScopedQuery } from "../../../shared/iris-sql-runner";
import { diasUteisRestantes } from "../../../shared/diasUteis";
import { checkContext, ToolContext } from "./ctx";

export const MINHA_META_TOOL = {
  name: "minha_meta",
  description:
    "Meta PESSOAL do REP com o REALIZADO e o percentual já atingido — por ano, por mês, e " +
    'por indústria. Use para "estou batendo a meta?", "quanto falta para bater agosto", ' +
    '"minha meta da indústria X". Devolve também quanto falta por dia útil restante. ' +
    "Não precisa cruzar com outra tool: o cálculo já vem pronto. " +
    /* Sem esta distinção o modelo narra a ausência como se não existisse meta
       nenhuma no sistema — foi o defeito de 2026-08-29. */
    "⚠️ É a meta INDIVIDUAL (o que ESTE REP se comprometeu a fazer), não a meta " +
    "da indústria/equipe. Se vier `erro: sem_meta_pessoal`, diga que não há meta " +
    "DELE cadastrada — nunca que 'não existe meta', porque metas coletivas por " +
    "indústria podem existir e não são rateadas por REP (não há regra de rateio " +
    "definida; ratear seria inventar número).",
  input_schema: {
    type: "object",
    properties: {
      ano: { type: "integer", description: "Ano da meta, ex.: 2026." },
      mes: {
        type: "integer",
        description:
          "Mês (1–12) para o recorte mensal. Sem isso, devolve o ano inteiro mês a mês.",
      },
      industria: {
        type: "string",
        description: "Restringe a uma indústria (nome parcial).",
      },
    },
    required: ["ano"],
  },
} as const;

export interface MinhaMetaInput {
  ano?: unknown;
  mes?: unknown;
  industria?: unknown;
}

const DICA = "Informe o ano (ex.: 2026); mês e indústria são opcionais.";

const MESES = [
  "jan",
  "fev",
  "mar",
  "abr",
  "mai",
  "jun",
  "jul",
  "ago",
  "set",
  "out",
  "nov",
  "dez",
] as const;

/** Dinheiro a 2 casas — as colunas são `double` no schema legado. */
const dinheiro = (v: unknown) => Number(Number(v ?? 0).toFixed(2));

export async function minhaMeta(
  input: MinhaMetaInput,
  ctx: ToolContext,
): Promise<Record<string, unknown>> {
  const ctxErr = checkContext(ctx, DICA);
  if (ctxErr) return ctxErr;

  const ano = Number(input?.ano);
  if (!Number.isInteger(ano) || ano < 2000 || ano > 2100) {
    return {
      erro: "parametro_invalido",
      mensagem: "De qual ano é a meta?",
      dica: DICA,
    };
  }

  const mesPedido = Number(input?.mes);
  const mes =
    Number.isInteger(mesPedido) && mesPedido >= 1 && mesPedido <= 12
      ? mesPedido
      : null;
  const industria = String(input?.industria ?? "").trim();

  /* Colunas de meta são NOMES FIXOS (`meta_jan`…`meta_dez`) — nunca vêm do
     input. O array `MESES` é o whitelist. */
  const somaMetas = MESES.map((m) => `COALESCE(m.meta_${m}, 0)`).join(" + ");

  const params: unknown[] = [ano];
  let condInd = "";
  if (industria) {
    params.push(`%${industria.replace(/[%_]/g, "\\$&")}%`);
    condInd = `AND m.industria ILIKE $${params.length}`;
  }

  /* Meta e realizado na MESMA consulta, casados por indústria. O realizado sai
     de `v_iris_vendas_industria` (já filtrada em P/F pela view), e o LEFT JOIN é do lado
     da meta: indústria com meta e sem venda tem que aparecer — é justamente a
     que precisa de atenção. */
  const colMeta = mes
    ? `COALESCE(m.meta_${MESES[mes - 1]}, 0)`
    : `(${somaMetas})`;
  const condMesVenda = mes
    ? `AND EXTRACT(MONTH FROM v.data)::int = ${mes}`
    : "";

  const q = await runScopedQuery({
    sql: `
      WITH realizado AS (
        SELECT v.industria_id,
               SUM(v.valor)::float8        AS faturado,
               COUNT(DISTINCT v.pedido)::int AS pedidos
          FROM v_iris_vendas_industria v
         WHERE EXTRACT(YEAR FROM v.data)::int = $1
           ${condMesVenda}
         GROUP BY v.industria_id
      )
      SELECT m.industria_id,
             m.industria,
             ${colMeta}::float8                  AS meta,
             COALESCE(r.faturado, 0)::float8     AS faturado,
             COALESCE(r.pedidos, 0)::int         AS pedidos
        FROM v_iris_metas m
        LEFT JOIN realizado r ON r.industria_id = m.industria_id
       WHERE m.ano = $1
         ${condInd}
       ORDER BY m.industria
    `,
    params,
    tenantSchema: ctx.tenantSchema,
    vendedorId: ctx.vendedorId,
  });

  if (q.ok === false) {
    return { erro: q.reason, mensagem: q.detail, dica: DICA };
  }

  const linhas = q.rows as Array<Record<string, unknown>>;
  if (linhas.length === 0) {
    return {
      /* 🔴 A MENSAGEM ANTIGA ERA FALSA (corrigido em 2026-08-29).
         Ela dizia "não há meta cadastrada para 2026" e apontava para "a ficha
         da indústria" — onde havia 9 metas cadastradas. O REP concluiria que
         a IRIS não serve, ou que o cadastro dele sumiu.

         O erro era de SEMÂNTICA, não de consulta. São duas metas diferentes,
         e esta tool responde só a primeira:

           `vend_metas` → meta PESSOAL do REP (o que ele se comprometeu a
                          fazer). É esta que a view `v_iris_metas` lê, com
                          escopo obrigatório por vendedor. Recurso VIVO: o V1
                          tem CRUD dela em `sellers.controller.ts`.
           `ind_metas`  → meta da INDÚSTRIA/equipe (o que a marca espera do
                          tenant inteiro). Coletiva, sem coluna de vendedor.

         E NÃO se rateia uma na outra. A decisão está registrada em
         `corpus/referencia/bi-projetos/ORDEM-DE-EXECUCAO-BI.md`:
           "REP individual sem rateio → meta:null honesto"
           "Sem rateio inventado; meta é do gestor até Hamilton definir regra"

         Então a resposta certa não é "não existe meta" — é "não existe meta
         SUA", dizendo que as coletivas existem e por que não servem aqui. */
      erro: "sem_meta_pessoal",
      mensagem:
        `Não há meta individual cadastrada para você em ${ano}` +
        (industria ? ` na indústria "${industria}"` : "") +
        `. Podem existir metas por indústria, mas elas são da equipe — e sem ` +
        `uma regra de rateio definida, transformá-las em meta sua seria ` +
        `inventar número. Meta pessoal se cadastra na ficha do vendedor.`,
      ano,
      ...(industria ? { industria } : {}),
      /* Explícito para a IRIS não confundir os dois conceitos ao narrar. */
      escopo: "meta_pessoal_do_vendedor",
      meta: null,
    };
  }

  const porIndustria = linhas.map((x) => {
    const meta = dinheiro(x.meta);
    const faturado = dinheiro(x.faturado);
    return {
      industria_id: x.industria_id,
      industria: x.industria,
      meta,
      faturado,
      pedidos: Number(x.pedidos),
      /* `null` sem meta — nunca 0 (diria que não bateu nada) nem 100 (diria
         que bateu tudo). A verdade é que ninguém cadastrou. */
      pct_atingido:
        meta > 0 ? Number(((faturado / meta) * 100).toFixed(1)) : null,
      falta: meta > 0 ? dinheiro(Math.max(0, meta - faturado)) : null,
      tem_meta: meta > 0,
    };
  });

  const metaTotal = dinheiro(porIndustria.reduce((s, x) => s + x.meta, 0));
  const fatTotal = dinheiro(porIndustria.reduce((s, x) => s + x.faturado, 0));
  const falta =
    metaTotal > 0 ? dinheiro(Math.max(0, metaTotal - fatTotal)) : null;

  /* Dias úteis só fazem sentido no recorte MENSAL. No ano inteiro, "faltam X
     por dia" seria uma média sem uso — o REP planeja o mês. */
  const dias = mes ? diasUteisRestantes(ano, mes) : null;

  const semMeta = porIndustria.filter((x) => !x.tem_meta).length;

  return {
    referencia: mes
      ? { ano, mes, mes_nome: MESES[mes - 1] }
      : { ano, periodo: "ano inteiro" },
    ...(industria ? { filtro_industria: industria } : {}),
    total: {
      meta: metaTotal,
      faturado: fatTotal,
      pct_atingido:
        metaTotal > 0
          ? Number(((fatTotal / metaTotal) * 100).toFixed(1))
          : null,
      falta,
      pedidos: porIndustria.reduce((s, x) => s + x.pedidos, 0),
    },
    ...(mes
      ? {
          ritmo: {
            dias_uteis_restantes: dias,
            /* O número que vira plano. `null` quando não há mais dia (mês
               fechado) ou quando não há meta — dividir por zero daria
               `Infinity`, que a IRIS narraria como um valor. */
            falta_por_dia_util:
              falta !== null && dias !== null && dias > 0
                ? dinheiro(falta / dias)
                : null,
            observacao:
              dias === 0
                ? "O mês já fechou — não há dia útil restante."
                : "Dias úteis contam segunda a sexta, descontados os feriados nacionais; feriado estadual e municipal não entram na conta.",
          },
        }
      : {}),
    industrias_no_plano: porIndustria.length,
    ...(semMeta
      ? {
          aviso_sem_meta: `${semMeta} de ${porIndustria.length} indústrias não têm meta cadastrada para ${ano} — elas entram no realizado, mas não no percentual.`,
        }
      : {}),
    por_industria: porIndustria,
  };
}

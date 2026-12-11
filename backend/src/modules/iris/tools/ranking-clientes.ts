/**
 * ranking_clientes — o top N da carteira no período, com status pronto.
 *
 * ── Portada do V1 (2026-08-28) ────────────────────────────────────────────
 * Origem: `RepOne/backend/src/modules/iris/tools/ranking-clientes.ts` (64 l.).
 *
 * ── 🔴 Ajuste do Rito: o `pct` do V1 mente ────────────────────────────────
 * Lá o percentual de cada cliente é calculado sobre a soma dos N devolvidos.
 * Com `limite: 20` numa carteira de 200, os percentuais somam 100% — como se
 * os 20 do topo fossem o faturamento inteiro. O REP lê "esse cliente é 12% da
 * minha venda" quando ele é 3%.
 *
 * Aqui o total vem de consulta própria, sobre a carteira toda, e o `pct` é
 * sobre ele. Os percentuais do top N somam menos de 100% — que é a verdade,
 * e a resposta ainda diz quanto ficou de fora.
 *
 * ── O que veio junto e vale mais que a tool ───────────────────────────────
 * `statusCompleto()` — a régua de status que o V1 criou depois que a IRIS
 * pintou o mesmo cliente de duas cores em dias diferentes. O status sai DA
 * TOOL, pronto; o modelo narra, não classifica. Ver `shared/statusCliente.ts`.
 */
import { runScopedQuery } from "../../../shared/iris-sql-runner";
import { dataISO } from "../../../shared/dataISO";
import { legendaStatus, statusCompleto } from "../../../shared/statusCliente";
import { checkContext, ToolContext } from "./ctx";
import { leituraDosListados } from "./_total-dos-listados";
import {
  idsDaCarteira,
  marcaDoRecorte,
  recorteDeCarteira,
} from "./_carteira-propria";

export const RANKING_CLIENTES_TOOL = {
  name: "ranking_clientes",
  description:
    "Top N clientes de um período por faturamento ou por peças, com última compra, dias " +
    "parado e status (ativo/morno/frio) já classificado. Use para 'meus maiores clientes', " +
    "'top 10 do semestre', 'quem mais comprou'. Para a classificação A/B/C da carteira " +
    "inteira use curva_abc; este é o ranking simples do topo. " +
    "SÓ CLIENTES: 'top/principais/maiores INDÚSTRIAS' (marcas, fábricas, representadas, " +
    "mesmo com erro de digitação como 'industrais') NÃO é aqui — é consultar_vendas_periodo " +
    "com agrupar_por='industria', mesmo quando a conversa vinha falando de clientes.",
  input_schema: {
    type: "object",
    properties: {
      data_inicio: {
        type: "string",
        description: "Início do período (YYYY-MM-DD).",
      },
      data_fim: {
        type: "string",
        description: "Fim do período (YYYY-MM-DD), inclusivo.",
      },
      por: {
        type: "string",
        enum: ["valor", "quantidade"],
        description: "Critério do ranking. Padrão: valor.",
      },
      industria: {
        type: "string",
        description: "Restringe a uma indústria (nome parcial).",
      },
      limite: {
        type: "number",
        description: "Quantos clientes (1 a 100; padrão 20).",
      },
    },
    required: ["data_inicio", "data_fim"],
  },
} as const;

const DICA =
  "Informe o período (YYYY-MM-DD); opcionalmente por='quantidade' e limite.";
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export async function rankingClientes(
  input: {
    data_inicio?: unknown;
    data_fim?: unknown;
    por?: unknown;
    industria?: unknown;
    limite?: unknown;
  },
  ctx: ToolContext,
) {
  const erroCtx = checkContext(ctx, DICA);
  if (erroCtx) return erroCtx;

  const ini = String(input?.data_inicio ?? "");
  const fim = String(input?.data_fim ?? "");
  if (!DATE_RE.test(ini) || !DATE_RE.test(fim)) {
    return {
      erro: "datas_invalidas",
      mensagem: "De qual período você quer o ranking?",
      dica: DICA,
    };
  }

  const por = input?.por === "quantidade" ? "quantidade" : "valor";
  const limite = Math.max(1, Math.min(100, Number(input?.limite) || 20));
  const industria = String(input?.industria ?? "").trim();

  const params: unknown[] = [ini, fim];
  let condInd = "";
  if (industria) {
    params.push(`%${industria}%`);
    condInd = `AND v.industria ILIKE $${params.length}`;
  }

  /* D-16/D-34: o ranking é da EMPRESA (posição, total, %); a lista que chega ao modelo é só a carteira de quem não é
     gestor. Sem LIMIT no SQL nesse caso: o corte vem DEPOIS do recorte, senão o topo da empresa esconderia a carteira. */
  const porCarteira = recorteDeCarteira(ctx);
  const consulta = `
    WITH por_cliente AS (
      SELECT v.cliente_id,
             MAX(v.cliente)                          AS cliente,
             MAX(v.cnpj)                             AS cnpj,
             MAX(v.uf)                               AS uf,
             COALESCE(SUM(v.valor), 0)::float8       AS valor,
             COALESCE(SUM(v.quantidade), 0)::float8  AS quantidade,
             COUNT(DISTINCT v.pedido)::int           AS pedidos,
             MAX(v.data)                             AS ultima_compra
        FROM v_iris_vendas_industria v
       WHERE v.data BETWEEN $1::date AND $2::date
         ${condInd}
       GROUP BY v.cliente_id
    )
    SELECT k.*,
           (CURRENT_DATE - k.ultima_compra)::int AS dias_sem_compra,
           COUNT(*)      OVER ()::int            AS clientes_no_periodo,
           SUM(k.valor)  OVER ()::float8         AS total_valor,
           SUM(k.quantidade) OVER ()::float8     AS total_pecas
      FROM por_cliente k
     ORDER BY k.${por} DESC${
       porCarteira
         ? ""
         : `
     LIMIT ${limite}`
     }
  `;
  /* A soma dos LISTADOS sai do banco, por janela sobre as linhas do LIMIT. Com o recorte ela não é calculada: seria
     um total que hoje não é exposto. */
  const sql = porCarteira
    ? consulta
    : `
    SELECT l.*, ROUND((SUM(l.valor) OVER ())::numeric, 2)::float8 AS total_dos_listados
      FROM (${consulta}) l
     ORDER BY l.${por} DESC
  `;

  const r = await runScopedQuery({
    sql,
    params,
    tenantSchema: ctx.tenantSchema,
    vendedorId: ctx.vendedorId,
  });
  if (r.ok === false) {
    return { erro: r.reason, mensagem: r.detail, dica: DICA };
  }

  const todas = r.rows as Array<Record<string, unknown>>;
  /* A posição é a da EMPRESA: numera ANTES de recortar. */
  const numeradas: Array<Record<string, unknown> & { __posicao: number }> =
    todas.map((x, i) => ({ ...x, __posicao: i + 1 }));
  let linhas: Array<Record<string, unknown>> = todas;
  let carteiraIds = new Set<number>();
  if (porCarteira) {
    const carteira = await idsDaCarteira(ctx);
    if (carteira.ok === false)
      return { erro: carteira.erro, mensagem: carteira.mensagem, dica: DICA };
    carteiraIds = carteira.ids;
    linhas = numeradas
      .filter((x) => carteira.ids.has(Number(x.cliente_id)))
      .slice(0, limite);
  }
  const posicaoDe = (x: Record<string, unknown>, i: number) =>
    porCarteira ? Number(x.__posicao) : i + 1;
  /* O total sai da JANELA (antes do LIMIT), não da soma das linhas devolvidas
     — é a correção do `pct` inflado do V1. */
  const totalValor = todas.length > 0 ? Number(todas[0].total_valor) : 0;
  const totalPecas = todas.length > 0 ? Number(todas[0].total_pecas) : 0;
  const noPeriodo = todas.length > 0 ? Number(todas[0].clientes_no_periodo) : 0;

  const clientes = linhas.map((x, i) => {
    const dias = x.dias_sem_compra === null ? null : Number(x.dias_sem_compra);
    return {
      posicao: posicaoDe(x, i),
      cliente_id: x.cliente_id,
      cliente: String(x.cliente ?? "(sem nome)"),
      cnpj: x.cnpj ?? "",
      uf: x.uf ?? "",
      valor: Number(x.valor),
      quantidade: Number(x.quantidade),
      pedidos: Number(x.pedidos),
      ultima_compra: dataISO(x.ultima_compra),
      dias_sem_compra: dias,
      /* Status pronto — a IRIS não deriva cor de número. Ver statusCliente.ts */
      ...statusCompleto(dias),
      pct:
        totalValor > 0
          ? Number(((Number(x.valor) / totalValor) * 100).toFixed(1))
          : 0,
    };
  });

  const somaMostrada = clientes.reduce((s, c) => s + c.valor, 0);

  const somaDosListados =
    !porCarteira && todas.length > 0
      ? Number(todas[0].total_dos_listados)
      : null;
  const temSoma = somaDosListados !== null && Number.isFinite(somaDosListados);

  return {
    periodo: { de: ini, ate: fim },
    por,
    industria: industria || null,
    /* O universo REAL do período, contra o pedaço mostrado. Sem isso o REP lê
       o topo como se fosse a carteira. */
    total: {
      valor: totalValor,
      pecas: totalPecas,
      clientes: noPeriodo,
      o_que_e:
        "total da empresa no período (todos os clientes), não o dos listados",
    },
    ...(temSoma
      ? {
          total_dos_listados: somaDosListados,
          leitura_dos_totais: leituraDosListados({
            quantos: clientes.length,
            soma: somaDosListados!,
            total: totalValor,
            filtrado: !!industria,
          }),
        }
      : {
          leitura_dos_totais:
            "O `total` é da empresa no período, não a soma dos clientes listados: não o atribua a eles.",
        }),
    ...marcaDoRecorte(ctx),
    mostrando: clientes.length,
    truncado: porCarteira
      ? numeradas.filter((x) => carteiraIds.has(Number(x.cliente_id))).length >
        clientes.length
      : noPeriodo > clientes.length,
    cobertura_pct:
      totalValor > 0
        ? Number(((somaMostrada / totalValor) * 100).toFixed(1))
        : 0,
    legenda_status: legendaStatus(),
    clientes,
  };
}

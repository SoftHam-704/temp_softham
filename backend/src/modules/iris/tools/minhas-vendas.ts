/**
 * minhas_vendas — tool NOMEADA (F4, ver F2-spec-conversa.md §4). SQL FIXA e
 * PARAMETRIZADA sobre `v_iris_vendas_industria` (item de venda) — soma/agrupa por
 * período, com um agrupamento opcional.
 *
 * `agrupar_por` é um ENUM fechado ('industria'|'produto'|'cliente'|'uf'|'mes')
 * mapeado por `switch` pra uma das 6 strings SQL ESTÁTICAS abaixo — o valor do
 * usuário NUNCA vira `GROUP BY ${input}` nem qualquer outra interpolação; se
 * não bater com nenhuma chave do switch, a tool recusa ANTES de montar SQL
 * (prova anti-injeção: `agrupar_por: "cliente; DROP ..."` cai no `default` e é
 * rejeitado, nunca chega a virar texto de SQL).
 *
 * As 6 SQLs finais (auditar aqui):
 *
 * [sem agrupar_por] totais do período:
 *   SELECT SUM(valor)::numeric AS total_valor, SUM(quantidade)::numeric AS total_quantidade,
 *          COUNT(*)::int AS qtd_itens, COUNT(DISTINCT pedido)::int AS qtd_pedidos
 *   FROM v_iris_vendas_industria WHERE data BETWEEN $1 AND $2
 *
 * [industria]:
 *   SELECT industria_id, industria, SUM(valor)::numeric AS total_valor,
 *          SUM(quantidade)::numeric AS total_quantidade, COUNT(*)::int AS qtd_itens
 *   FROM v_iris_vendas_industria WHERE data BETWEEN $1 AND $2
 *   GROUP BY industria_id, industria ORDER BY total_valor DESC
 *
 * [produto]:
 *   SELECT produto_codigo, produto_nome, SUM(valor)::numeric AS total_valor,
 *          SUM(quantidade)::numeric AS total_quantidade, COUNT(*)::int AS qtd_itens
 *   FROM v_iris_vendas_industria WHERE data BETWEEN $1 AND $2
 *   GROUP BY produto_codigo, produto_nome ORDER BY total_valor DESC
 *
 * [cliente]:
 *   SELECT cliente_id, cliente, SUM(valor)::numeric AS total_valor,
 *          SUM(quantidade)::numeric AS total_quantidade, COUNT(*)::int AS qtd_itens
 *   FROM v_iris_vendas_industria WHERE data BETWEEN $1 AND $2
 *   GROUP BY cliente_id, cliente ORDER BY total_valor DESC
 *
 * [uf]:
 *   SELECT uf, SUM(valor)::numeric AS total_valor, SUM(quantidade)::numeric AS total_quantidade,
 *          COUNT(*)::int AS qtd_itens
 *   FROM v_iris_vendas_industria WHERE data BETWEEN $1 AND $2
 *   GROUP BY uf ORDER BY total_valor DESC
 *
 * [mes]:
 *   SELECT to_char(data, 'YYYY-MM') AS mes, SUM(valor)::numeric AS total_valor,
 *          SUM(quantidade)::numeric AS total_quantidade, COUNT(*)::int AS qtd_itens,
 *          COUNT(DISTINCT pedido)::int AS qtd_pedidos (+ totais do período por janela)
 *   FROM v_iris_vendas_industria WHERE data BETWEEN $1 AND $2
 *   GROUP BY 1 ORDER BY 1
 *
 * `$1`/`$2` (data_inicio/data_fim) são os ÚNICOS valores do usuário que entram
 * na query, sempre por bind.
 *
 * D-08 (teto de linhas pro MODELO, ver `_limite-linhas.ts`): nenhuma das 6
 * SQLs acima tem LIMIT (é agregação — o total de grupos costuma ser pequeno,
 * mas "produto"/"cliente" podem crescer). Não mexemos no SQL (fora do escopo
 * desta missão); sem `COUNT(*) OVER ()`, o total REAL vira `linhas.length`
 * pré-corte (honesto: é tudo que o agrupamento devolveu do banco) — só o que
 * vai pro payload de resposta é recortado pro teto do modelo.
 */
import { runScopedQuery } from "../../../shared/iris-sql-runner";
import { checkContext, ToolContext } from "./ctx";
import { recortarPraModelo } from "./_limite-linhas";
import {
  marcaDoRecorte,
  naCarteiraSQL,
  recorteDeCarteira,
} from "./_carteira-propria";
import {
  AVISO_DOS_CALCULOS,
  calculosDaSerieMensal,
  CalculosDaSerie,
} from "./_calculos-da-serie";
import {
  DestaquesDaSerie,
  destaquesDaSerieMensal,
} from "./_destaques-da-serie";

const AGRUPAMENTOS = ["industria", "produto", "cliente", "uf", "mes"] as const;
type Agrupamento = (typeof AGRUPAMENTOS)[number];

export const MINHAS_VENDAS_TOOL = {
  name: "minhas_vendas",
  description:
    'Soma/agrupa as vendas (itens) do REP logado num período. Use pra "quanto vendi em ' +
    'julho", "minhas vendas por indústria este mês", "ranking de clientes", "vendas por UF". ' +
    AVISO_DOS_CALCULOS,
  input_schema: {
    type: "object",
    properties: {
      data_inicio: {
        type: "string",
        description: "Data inicial do período, formato YYYY-MM-DD.",
      },
      data_fim: {
        type: "string",
        description: "Data final do período, formato YYYY-MM-DD.",
      },
      agrupar_por: {
        type: "string",
        enum: [...AGRUPAMENTOS],
        description:
          "Como agrupar o total. Sem informar, devolve só o total geral do período.",
      },
    },
    required: ["data_inicio", "data_fim"],
  },
} as const;

export interface MinhasVendasInput {
  data_inicio?: unknown;
  data_fim?: unknown;
  agrupar_por?: unknown;
}

export type MinhasVendasResult =
  | {
      colunas: string[];
      linhas: any[];
      total_linhas: number;
      mostrando: number;
      truncado: boolean;
      /* ── A FICHA, quando o eixo é MÊS (CC-E-16, 2026-09-12) ──────────────
         Mesmo shape que `consultar_vendas_periodo` emite, para que
         `fichaDeVendas` desenhe a manchete também por este caminho. Só
         aparece no eixo mês — nos outros a lista já resolve, e forçar um
         gráfico de categorias fingindo tendência é o que a ficha recusa.

         Os números vêm do MESMO resultado da query (janela `SUM() OVER ()`),
         não de soma sobre `linhas`. É a diferença entre número medido e
         número fabricado pela apresentação. */
      periodo?: { de: string; ate: string };
      total?: { valor: number; pedidos: number };
      agrupado_por?: "mês";
      grupos?: Array<{ rotulo: string; valor: number; pedidos: number }>;
      calculos?: CalculosDaSerie;
      destaques?: DestaquesDaSerie;
      /* Total do período nos eixos indústria/produto/UF: medido pelo banco (janela), nunca soma de linhas. */
      total_do_periodo?: { valor: number };
    }
  | { erro: string; mensagem: string; dica: string };

const DICA =
  "Use datas YYYY-MM-DD e agrupar_por apenas industria/produto/cliente/uf/mes.";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function buildSql(
  agrupamento: Agrupamento | null,
  porCarteira = false,
): string {
  switch (agrupamento) {
    case "industria":
      return `
        SELECT industria_id, industria, SUM(valor)::numeric AS total_valor,
               SUM(quantidade)::numeric AS total_quantidade, COUNT(*)::int AS qtd_itens,
               SUM(SUM(valor)) OVER ()::numeric AS periodo_valor
        FROM v_iris_vendas_industria WHERE data BETWEEN $1 AND $2
        GROUP BY industria_id, industria ORDER BY total_valor DESC
      `;
    case "produto":
      return `
        SELECT produto_codigo, produto_nome, SUM(valor)::numeric AS total_valor,
               SUM(quantidade)::numeric AS total_quantidade, COUNT(*)::int AS qtd_itens,
               SUM(SUM(valor)) OVER ()::numeric AS periodo_valor
        FROM v_iris_vendas_industria WHERE data BETWEEN $1 AND $2
        GROUP BY produto_codigo, produto_nome ORDER BY total_valor DESC
      `;
    case "cliente":
      return `
        SELECT cliente_id, cliente, SUM(valor)::numeric AS total_valor,
               SUM(quantidade)::numeric AS total_quantidade, COUNT(*)::int AS qtd_itens
        FROM v_iris_vendas_industria WHERE data BETWEEN $1 AND $2${porCarteira ? ` AND ${naCarteiraSQL()}` : ""}
        GROUP BY cliente_id, cliente ORDER BY total_valor DESC
      `;
    case "uf":
      return `
        SELECT uf, SUM(valor)::numeric AS total_valor,
               SUM(quantidade)::numeric AS total_quantidade, COUNT(*)::int AS qtd_itens,
               SUM(SUM(valor)) OVER ()::numeric AS periodo_valor
        FROM v_iris_vendas_industria WHERE data BETWEEN $1 AND $2
        GROUP BY uf ORDER BY total_valor DESC
      `;
    case "mes":
      /* 🔴 O TOTAL DO PERÍODO VEM DO BANCO (CC-E-16, 2026-09-12).
         `SUM() OVER ()` soma as linhas do agrupamento DENTRO do Postgres — é
         o mesmo recorte, medido pela mesma query. Não é soma em JavaScript.

         A diferença importa e foi o motivo de a casca recusar resolver isto
         do lado dela: somar a coluna da tabela para produzir a manchete seria
         a APRESENTAÇÃO inventando um número. Aqui o número nasce da consulta,
         com origem rastreável — que é o que `IAS-CONTRATOS-02 §9.4` exige.

         Sem isto, "quanto eu vendi em agosto?" caía no piso genérico: tabela
         sem indicador, sem manchete. A mesma pergunta dava número ou tabela
         conforme a tool que o modelo escolhesse. */
      return `
        SELECT to_char(data, 'YYYY-MM') AS mes, SUM(valor)::numeric AS total_valor,
               SUM(quantidade)::numeric AS total_quantidade, COUNT(*)::int AS qtd_itens,
               COUNT(DISTINCT pedido)::int AS qtd_pedidos,
               SUM(SUM(valor))   OVER ()::numeric AS periodo_valor,
               /* um pedido tem uma data só: somar os distintos de cada mês não conta duas vezes */
               SUM(COUNT(DISTINCT pedido)) OVER ()::int AS periodo_pedidos
        FROM v_iris_vendas_industria WHERE data BETWEEN $1 AND $2
        GROUP BY 1 ORDER BY 1
      `;
    case null:
      return `
        SELECT SUM(valor)::numeric AS total_valor, SUM(quantidade)::numeric AS total_quantidade,
               COUNT(*)::int AS qtd_itens, COUNT(DISTINCT pedido)::int AS qtd_pedidos
        FROM v_iris_vendas_industria WHERE data BETWEEN $1 AND $2
      `;
    default: {
      // Exaustividade: se um novo valor entrar no enum sem ganhar um `case`, o
      // TypeScript recusa o build (never) — não existe caminho "esqueci de tratar".
      const _exhaustive: never = agrupamento;
      throw new Error(`agrupar_por sem SQL mapeada: ${_exhaustive}`);
    }
  }
}

/** O total da EMPRESA no período, ao lado da lista da carteira (a lista por cliente deixa de somar a empresa). */
async function totalDaEmpresa(
  ctx: ToolContext,
  dataInicio: string,
  dataFim: string,
): Promise<
  | { valor: number; pedidos: number; valor_da_carteira: number }
  | { erro: string; mensagem: string; dica: string }
> {
  const r = await runScopedQuery({
    sql: `
      SELECT COALESCE(SUM(valor), 0)::float8 AS valor, COUNT(DISTINCT pedido)::int AS pedidos,
             COALESCE(SUM(valor) FILTER (WHERE ${naCarteiraSQL()}), 0)::float8 AS valor_da_carteira
      FROM v_iris_vendas_industria WHERE data BETWEEN $1 AND $2
    `,
    params: [dataInicio, dataFim],
    tenantSchema: ctx.tenantSchema,
    vendedorId: ctx.vendedorId,
  });
  if (r.ok === false) return { erro: r.reason, mensagem: r.detail, dica: DICA };
  const l = (r.rows[0] ?? {}) as Record<string, unknown>;
  return {
    valor: Number(l.valor ?? 0),
    pedidos: Number(l.pedidos ?? 0),
    valor_da_carteira: Number(l.valor_da_carteira ?? 0),
  };
}

export async function minhasVendas(
  input: MinhasVendasInput,
  ctx: ToolContext,
): Promise<MinhasVendasResult> {
  const ctxErr = checkContext(ctx, DICA);
  if (ctxErr) return ctxErr;

  const dataInicio =
    typeof input?.data_inicio === "string" ? input.data_inicio.trim() : "";
  const dataFim =
    typeof input?.data_fim === "string" ? input.data_fim.trim() : "";
  if (!DATE_RE.test(dataInicio) || !DATE_RE.test(dataFim)) {
    return {
      erro: "parametro_invalido",
      mensagem: "data_inicio e data_fim precisam estar no formato YYYY-MM-DD.",
      dica: DICA,
    };
  }

  let agrupamento: Agrupamento | null = null;
  if (
    input?.agrupar_por !== undefined &&
    input.agrupar_por !== null &&
    input.agrupar_por !== ""
  ) {
    const raw = String(input.agrupar_por);
    if (!(AGRUPAMENTOS as readonly string[]).includes(raw)) {
      // ── prova anti-injeção: qualquer valor fora da whitelist (ex.: "cliente; DROP
      // TABLE x") é recusado AQUI — nunca chega a compor uma string SQL. ──
      return {
        erro: "parametro_invalido",
        mensagem: `agrupar_por inválido: "${raw}". Use industria, produto, cliente, uf ou mes.`,
        dica: DICA,
      };
    }
    agrupamento = raw as Agrupamento;
  }

  /* D-16/D-34 (F2.2): por CLIENTE, quem não é gestor recebe só a carteira dele; o total da empresa vai ao lado. */
  const porCarteira = recorteDeCarteira(ctx) && agrupamento === "cliente";
  const sql = buildSql(agrupamento, porCarteira);
  const params = [dataInicio, dataFim];

  const resultado = await runScopedQuery({
    sql,
    params,
    tenantSchema: ctx.tenantSchema,
    vendedorId: ctx.vendedorId,
  });

  if (resultado.ok === false) {
    return { erro: resultado.reason, mensagem: resultado.detail, dica: DICA };
  }

  // D-08: recorta pro teto do MODELO — sem total real conhecido (agregação
  // sem LIMIT), o total é o que o agrupamento devolveu do banco.
  /* Eixos indústria/produto/UF: o total do período vem da janela do banco (1ª linha, antes do corte);
     a coluna `periodo_valor` não vai ao modelo. */
  const comTotalDoBanco =
    agrupamento === "industria" ||
    agrupamento === "produto" ||
    agrupamento === "uf";
  const totalDoBanco =
    comTotalDoBanco && resultado.rows.length > 0
      ? Number((resultado.rows[0] as Record<string, unknown>).periodo_valor)
      : null;
  const linhasDoBanco = comTotalDoBanco
    ? resultado.rows.map((l) => {
        const { periodo_valor: _p, ...resto } = l as Record<string, unknown>;
        return resto;
      })
    : resultado.rows;
  const recorte = recortarPraModelo(linhasDoBanco);

  const totalEmpresa = porCarteira
    ? await totalDaEmpresa(ctx, dataInicio, dataFim)
    : null;
  if (totalEmpresa && "erro" in totalEmpresa) return totalEmpresa;

  const base = {
    colunas: recorte.linhas.length > 0 ? Object.keys(recorte.linhas[0]) : [],
    linhas: recorte.linhas,
    total_linhas: recorte.total,
    mostrando: recorte.mostrando,
    truncado: recorte.truncado,
    ...(totalDoBanco !== null && Number.isFinite(totalDoBanco)
      ? /* Centavos: a soma do banco chega como 6715049.72999999 (medido em 08/12/2026, coluna em ponto flutuante). */
        { total_do_periodo: { valor: Math.round(totalDoBanco * 100) / 100 } }
      : {}),
    ...(totalEmpresa
      ? { ...marcaDoRecorte(ctx), total_empresa: totalEmpresa }
      : {}),
  };

  /* 🔴 NO EIXO MÊS, TAMBÉM A FICHA (CC-E-16).
     Sem isto, "quanto eu vendi em agosto?" dependia de QUAL tool o modelo
     escolhesse: com `consultar_vendas_periodo` vinha manchete; com esta,
     tabela crua. As duas perguntas são a mesma para o REP — o gesto que
     Hamilton pediu não pode ser loteria.

     `periodo_valor` e `periodo_pedidos` vêm da janela no SQL: o total é do
     BANCO, medido no mesmo recorte. Nada é somado aqui. */
  if (agrupamento === "mes" && recorte.linhas.length > 0) {
    const primeira = recorte.linhas[0] as Record<string, unknown>;
    const totalValor = Number(primeira.periodo_valor ?? 0);
    const totalPedidos = Number(primeira.periodo_pedidos ?? 0);

    const periodo = { de: dataInicio, ate: dataFim };
    const grupos = (recorte.linhas as Array<Record<string, unknown>>).map(
      (l) => ({
        rotulo: String(l.mes ?? ""),
        valor: Number(l.total_valor ?? 0),
        pedidos: Number(l.qtd_pedidos ?? 0),
      }),
    );

    return {
      ...base,
      periodo,
      agrupado_por: "mês" as const,
      total: { valor: totalValor, pedidos: totalPedidos },
      grupos,
      /* Série cortada não tem média nem variação confiáveis. */
      ...(recorte.truncado
        ? {}
        : {
            calculos: calculosDaSerieMensal(grupos, totalValor, periodo),
            ...(ctx.destaquesDaSerie
              ? { destaques: destaquesDaSerieMensal(grupos, periodo) }
              : {}),
          }),
    };
  }

  /* 🔴 SEM AGRUPAMENTO: o total já veio do `SUM(valor)` da query (CC-E-16).
     É o caminho de "quanto eu vendi em agosto?" — medido: a IRIS chama esta
     tool sem `agrupar_por`, o que está certo (um mês só não tem série). O
     `total` sobe como manchete; não há grupos, e não se inventa série. */
  if (agrupamento === null && recorte.linhas.length > 0) {
    const l = recorte.linhas[0] as Record<string, unknown>;
    return {
      ...base,
      periodo: { de: dataInicio, ate: dataFim },
      total: {
        valor: Number(l.total_valor ?? 0),
        pedidos: Number(l.qtd_pedidos ?? 0),
      },
    };
  }

  return base;
}

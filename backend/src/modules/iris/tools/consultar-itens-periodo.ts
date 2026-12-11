/**
 * consultar_itens_periodo — quantas PEÇAS, e de quê.
 *
 * ── Portada do V1 (2026-08-28) ────────────────────────────────────────────
 * Origem: `RepOne/backend/src/modules/iris/tools/consultar-itens-periodo.ts`.
 *
 * A diferença para `consultar_vendas_periodo` é o que se conta: lá é DINHEIRO,
 * aqui é VOLUME. São perguntas diferentes e o REP faz as duas — "quanto
 * faturei" e "quantas peças girei". Item barato de alto giro some numa e
 * aparece na outra.
 *
 * ── O que só existe aqui ──────────────────────────────────────────────────
 * · filtro por **código de produto**, normalizado (MB-4106 = mb 4106 = MB4106);
 * · filtro por **segmento/linha** (leve, pesada, agrícola, 4x4…), que junta no
 *   catálogo por `EXISTS` — sem multiplicar linha, e com o nome da coluna vindo
 *   do whitelist de `shared/segmentoProduto.ts`, nunca da entrada do usuário.
 *
 * ── 🔴 Ajuste do Rito: o total do V1 é a soma da PÁGINA ───────────────────
 * Lá `totalPecas` sai de `r.rows.reduce(...)` depois de um `LIMIT 100`. Com 300
 * produtos, o "total de peças do mês" seria o das 100 primeiras — e a IRIS
 * afirmaria esse número. Aqui o total vem de consulta própria.
 */
import { runScopedQuery } from "../../../shared/iris-sql-runner";
import {
  SEGMENTOS_VALIDOS,
  segmentoParaColuna,
} from "../../../shared/segmentoProduto";
import { checkContext, ToolContext } from "./ctx";
import {
  marcaDoRecorte,
  naCarteiraSQL,
  TOTAL_DA_CARTEIRA,
  recorteDeCarteira,
} from "./_carteira-propria";

export const CONSULTAR_ITENS_PERIODO_TOOL = {
  name: "consultar_itens_periodo",
  description:
    "QUANTIDADE de peças vendidas num período (e o valor delas), com quebra por produto, " +
    "cliente, indústria ou mês. Use para 'quantas peças vendi', 'giro de produto', 'qual item " +
    "mais saiu', 'quantas unidades do código X'. Para faturamento use consultar_vendas_periodo " +
    `— esta conta VOLUME. Aceita filtro por linha do produto (${SEGMENTOS_VALIDOS.join(", ")}).`,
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
      agrupar_por: {
        type: "string",
        enum: ["produto", "cliente", "industria", "mes", "nenhum"],
        description: "Eixo da quebra. Padrão: produto.",
      },
      codigo: {
        type: "string",
        description: "Código do produto (com ou sem traço/espaço).",
      },
      cliente: { type: "string", description: "Nome do cliente (parcial)." },
      industria: {
        type: "string",
        description: "Nome da indústria (parcial).",
      },
      segmento: {
        type: "string",
        description: `Linha do produto: ${SEGMENTOS_VALIDOS.join(", ")} (aceita '4x4', 'pickup', 'motos').`,
      },
      limite: {
        type: "number",
        description: "Quantos grupos (1 a 200; padrão 50).",
      },
    },
    required: ["data_inicio", "data_fim"],
  },
} as const;

const DICA =
  "Informe o período (YYYY-MM-DD) e, se quiser, o eixo em agrupar_por.";
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/* Whitelist do eixo — o valor que entra na SQL sai daqui, nunca do input. */
const EIXOS = {
  produto: { col: "v.produto_codigo", rotulo: "produto" },
  cliente: { col: "v.cliente", rotulo: "cliente" },
  industria: { col: "v.industria", rotulo: "indústria" },
  mes: { col: `TO_CHAR(v.data, 'YYYY-MM')`, rotulo: "mês" },
} as const;

type Eixo = keyof typeof EIXOS;

export async function consultarItensPeriodo(
  input: {
    data_inicio?: unknown;
    data_fim?: unknown;
    agrupar_por?: unknown;
    codigo?: unknown;
    cliente?: unknown;
    industria?: unknown;
    segmento?: unknown;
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
      mensagem: "De qual período você quer o volume de peças?",
      dica: DICA,
    };
  }

  const pedido = String(input?.agrupar_por ?? "produto");
  const semQuebra = pedido === "nenhum";
  const eixo: Eixo = (Object.keys(EIXOS) as Eixo[]).includes(pedido as Eixo)
    ? (pedido as Eixo)
    : "produto";
  const limite = Math.max(1, Math.min(200, Number(input?.limite) || 50));

  const porCarteira = recorteDeCarteira(ctx);
  const conds = ["v.data BETWEEN $1::date AND $2::date"];
  const params: unknown[] = [ini, fim];

  const codigo = String(input?.codigo ?? "").trim();
  if (codigo) {
    params.push(codigo);
    conds.push(
      `regexp_replace(upper(trim(v.produto_codigo)), '[^A-Z0-9]', '', 'g') =
       regexp_replace(upper(trim($${params.length})), '[^A-Z0-9]', '', 'g')`,
    );
  }
  const cliente = String(input?.cliente ?? "").trim();
  if (cliente) {
    params.push(`%${cliente.replace(/[%_]/g, "\\$&")}%`);
    conds.push(`v.cliente ILIKE $${params.length}`);
    /* D-16/D-34: o filtro por NOME de cliente é consulta a cliente: só a carteira (por código, não por nome). */
    if (porCarteira) conds.push(naCarteiraSQL("v.cliente_id"));
  }
  const industria = String(input?.industria ?? "").trim();
  if (industria) {
    params.push(`%${industria.replace(/[%_]/g, "\\$&")}%`);
    conds.push(`v.industria ILIKE $${params.length}`);
  }

  /* Segmento: a coluna vem do whitelist; se não reconhecer, a tool DIZ que
     ignorou em vez de devolver a lista toda como se o filtro tivesse valido. */
  const segmentoPedido = String(input?.segmento ?? "").trim();
  const colunaSegmento = segmentoParaColuna(segmentoPedido);
  if (colunaSegmento) {
    /* EXISTS não multiplica linha — um item que casa em duas linhas do catálogo
       continuaria contando uma vez. Com JOIN, a peça seria contada em dobro. */
    conds.push(`EXISTS (
      SELECT 1 FROM v_iris_produtos p
       WHERE p.industria_id = v.industria_id
         AND regexp_replace(upper(trim(p.codigo)),          '[^A-Z0-9]', '', 'g')
           = regexp_replace(upper(trim(v.produto_codigo)),  '[^A-Z0-9]', '', 'g')
         AND p.${colunaSegmento} IS TRUE)`);
  }

  const where = conds.join(" AND ");
  /* O recorte mexe no resultado só quando há cliente na jogada: eixo cliente ou filtro por cliente. */
  const afetado = porCarteira && (cliente !== "" || (!semQuebra && eixo === "cliente"));

  /* O TOTAL por consulta própria — não a soma da página. É o defeito do V1. */
  const totalQ = await runScopedQuery({
    sql: `
      SELECT COALESCE(SUM(v.quantidade), 0)::float8 AS pecas,
             COALESCE(SUM(v.valor), 0)::float8      AS valor,
             COUNT(DISTINCT v.produto_codigo)::int  AS produtos,
             COUNT(DISTINCT v.pedido)::int          AS pedidos${
               porCarteira
                 ? `,
             COALESCE(SUM(v.valor) FILTER (WHERE ${naCarteiraSQL("v.cliente_id")}), 0)::float8 AS valor_da_carteira,
             COALESCE(SUM(v.quantidade) FILTER (WHERE ${naCarteiraSQL("v.cliente_id")}), 0)::float8 AS pecas_da_carteira`
                 : ""
             }
        FROM v_iris_vendas_industria v
       WHERE ${where}
    `,
    params,
    tenantSchema: ctx.tenantSchema,
    vendedorId: ctx.vendedorId,
  });
  if (totalQ.ok === false) {
    return { erro: totalQ.reason, mensagem: totalQ.detail, dica: DICA };
  }
  const t = (totalQ.rows[0] ?? {}) as Record<string, number>;
  const total = {
    pecas: Number(t.pecas ?? 0),
    valor: Number(Number(t.valor ?? 0).toFixed(2)),
    produtos: Number(t.produtos ?? 0),
    pedidos: Number(t.pedidos ?? 0),
  };

  const cabecalho = {
    periodo: { de: ini, ate: fim },
    filtros: {
      codigo: codigo || null,
      cliente: cliente || null,
      industria: industria || null,
      segmento: colunaSegmento ? segmentoPedido : null,
      /* Filtro pedido e NÃO aplicado é dito em voz alta: sem isto a IRIS
         responderia a carteira inteira como se fosse só aquela linha. */
      segmento_ignorado:
        segmentoPedido && !colunaSegmento
          ? `Não reconheci a linha "${segmentoPedido}" — o resultado NÃO está filtrado por segmento. ` +
            `Linhas disponíveis: ${SEGMENTOS_VALIDOS.join(", ")}.`
          : null,
    },
    total,
    ...(afetado ? marcaDoRecorte(ctx) : {}),
    ...(afetado && !cliente
      ? {
          total_da_carteira: {
            pecas: Number(t.pecas_da_carteira ?? 0),
            valor: Number(Number(t.valor_da_carteira ?? 0).toFixed(2)),
          },
        }
      : {}),
    ...(afetado && cliente
      ? {
          ...TOTAL_DA_CARTEIRA,
          aviso_filtro_cliente:
            "O filtro por nome de cliente só enxerga a carteira de quem pergunta: total zero não prova que o " +
            "cliente não existe nem que não comprou. Não afirme isso.",
        }
      : {}),
  };

  if (semQuebra) return { ...cabecalho, agrupado_por: null, grupos: null };

  const col = EIXOS[eixo].col;
  const ordem = eixo === "mes" ? "rotulo ASC" : "pecas DESC";
  const nome = eixo === "produto" ? ", MAX(v.produto_nome) AS nome" : "";

  const gruposQ = await runScopedQuery({
    sql: `
      SELECT ${col}                                  AS rotulo${nome},
             COALESCE(SUM(v.quantidade), 0)::float8  AS pecas,
             COALESCE(SUM(v.valor), 0)::float8       AS valor,
             COUNT(DISTINCT v.pedido)::int           AS pedidos,
             COUNT(*) OVER ()::int                   AS total_real
        FROM v_iris_vendas_industria v
       WHERE ${where}${porCarteira && eixo === "cliente" ? ` AND ${naCarteiraSQL("v.cliente_id")}` : ""}
       GROUP BY ${col}
       ORDER BY ${ordem}
       LIMIT ${limite}
    `,
    params,
    tenantSchema: ctx.tenantSchema,
    vendedorId: ctx.vendedorId,
  });
  if (gruposQ.ok === false) {
    return { erro: gruposQ.reason, mensagem: gruposQ.detail, dica: DICA };
  }

  const linhas = gruposQ.rows as Array<Record<string, unknown>>;
  const totalGrupos = linhas.length > 0 ? Number(linhas[0].total_real) : 0;

  return {
    ...cabecalho,
    agrupado_por: EIXOS[eixo].rotulo,
    grupos_no_total: totalGrupos,
    mostrando: linhas.length,
    truncado: totalGrupos > linhas.length,
    grupos: linhas.map((x) => ({
      rotulo: String(x.rotulo ?? "(sem nome)"),
      ...(x.nome ? { nome: x.nome } : {}),
      pecas: Number(x.pecas),
      valor: Number(Number(x.valor).toFixed(2)),
      pedidos: Number(x.pedidos),
      /* Percentual sobre o total REAL de peças, não sobre a página. */
      pct:
        total.pecas > 0
          ? Number(((Number(x.pecas) / total.pecas) * 100).toFixed(1))
          : 0,
    })),
  };
}

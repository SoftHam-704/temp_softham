/**
 * consultar_pedidos_por_item — em QUAL pedido esse item foi comprado.
 *
 * ── Portada do V1 (2026-08-28) ────────────────────────────────────────────
 * Origem: `RepOne/backend/src/modules/iris/tools/consultar-pedidos-por-item.ts`.
 *
 * Responde "em qual pedido o cliente X comprou o item Y?" — que as tools de
 * agregação não respondem, porque elas somam e perdem o número do pedido.
 * É a consulta de conferência: o cliente liga dizendo que o item veio errado, e
 * o REP precisa achar o pedido.
 *
 * ── A normalização do código, que é o coração da tool ─────────────────────
 * O SKU vem digitado de todo jeito: `MB-4106`, `mb4106`, `MB 4106`. A
 * comparação tira tudo que não é letra ou dígito dos dois lados, então as três
 * formas achem o mesmo item. Sem isso a tool devolveria "não encontrei" para um
 * item que está lá — e a IRIS diria ao REP que o cliente nunca comprou aquilo.
 *
 * ── Ajuste do Rito: cliente vira OPCIONAL ─────────────────────────────────
 * O V1 exige cliente e produto. Mas "quem comprou o MB4106 este ano?" é
 * pergunta corrente de REP — é assim que se acha para quem oferecer o item de
 * novo. Sem cliente, a tool responde a lista de quem comprou; com cliente,
 * afunila. O produto continua obrigatório: é ele que define a consulta.
 */
import { runScopedQuery } from "../../../shared/iris-sql-runner";
import { dataISO } from "../../../shared/dataISO";
import { checkContext, ToolContext } from "./ctx";
import {
  marcaDoRecorte,
  naCarteiraSQL,
  TOTAL_DA_CARTEIRA,
  recorteDeCarteira,
} from "./_carteira-propria";

export const CONSULTAR_PEDIDOS_POR_ITEM_TOOL = {
  name: "consultar_pedidos_por_item",
  description:
    "Em quais pedidos um produto (SKU) foi comprado — com número do pedido, data, cliente, " +
    "quantidade e valor. Use para 'em que pedido o cliente X comprou o item Y', 'quem comprou " +
    "o AB1234', 'quando vendi esse código'. O código pode vir com ou sem traço/espaço. " +
    "O cliente é opcional: sem ele, lista todos que compraram o item.",
  input_schema: {
    type: "object",
    properties: {
      produto: {
        type: "string",
        description: "Código do produto (SKU). Obrigatório.",
      },
      cliente: {
        type: "string",
        description: "Nome do cliente (parcial). Opcional.",
      },
      data_inicio: {
        type: "string",
        description: "Início do período (YYYY-MM-DD). Opcional.",
      },
      data_fim: {
        type: "string",
        description: "Fim do período (YYYY-MM-DD). Opcional.",
      },
      limite: {
        type: "number",
        description: "Quantas linhas (1 a 200; padrão 50).",
      },
    },
    required: ["produto"],
  },
} as const;

const DICA = "Informe o código do produto; cliente e período são opcionais.";
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export async function consultarPedidosPorItem(
  input: {
    produto?: unknown;
    cliente?: unknown;
    data_inicio?: unknown;
    data_fim?: unknown;
    limite?: unknown;
  },
  ctx: ToolContext,
) {
  const erroCtx = checkContext(ctx, DICA);
  if (erroCtx) return erroCtx;

  const produto = String(input?.produto ?? "").trim();
  const cliente = String(input?.cliente ?? "").trim();
  const limite = Math.max(1, Math.min(200, Number(input?.limite) || 50));

  if (!produto) {
    return {
      erro: "produto_obrigatorio",
      mensagem: "Qual o código do produto?",
      dica: DICA,
    };
  }

  const params: unknown[] = [produto];
  const conds = [
    /* Normaliza os DOIS lados: MB-4106, mb 4106 e MB4106 são o mesmo item. */
    `regexp_replace(upper(trim(v.produto_codigo)), '[^A-Z0-9]', '', 'g') =
     regexp_replace(upper(trim($1)),               '[^A-Z0-9]', '', 'g')`,
  ];

  const porCarteira = recorteDeCarteira(ctx);
  if (cliente) {
    params.push(`%${cliente.replace(/[%_]/g, "\\$&")}%`);
    conds.push(`v.cliente ILIKE $${params.length}`);
    /* D-16/D-34: o filtro por NOME de cliente é consulta a cliente: só a carteira (por código, não por nome). */
    if (porCarteira) conds.push(naCarteiraSQL("v.cliente_id"));
  }
  const ini = String(input?.data_inicio ?? "");
  const fim = String(input?.data_fim ?? "");
  if (DATE_RE.test(ini)) {
    params.push(ini);
    conds.push(`v.data >= $${params.length}::date`);
  }
  if (DATE_RE.test(fim)) {
    params.push(fim);
    conds.push(`v.data <= $${params.length}::date`);
  }

  /* `COUNT(DISTINCT …) OVER ()` NÃO existe no Postgres ("DISTINCT is not
     implemented for window functions" — medido em 2026-08-28). Por isso a CTE
     `achados` materializa o conjunto uma vez e os agregados saem dela por
     sub-select, em vez de janela. Mesmo resultado, e o total continua sendo o
     total real, não a contagem da página. */
  const filtro = conds.join(" AND ");
  const sql = `
    WITH achados AS (
      SELECT v.pedido,
             v.data,
             v.situacao,
             v.cliente,
             v.cliente_id,
             v.cnpj,
             v.industria,
             v.oc,
             TRIM(v.produto_codigo)            AS codigo,
             v.produto_nome                    AS descricao,
             COALESCE(v.quantidade, 0)::float8 AS quantidade,
             COALESCE(v.valor, 0)::float8      AS valor
        FROM v_iris_vendas_industria v
       WHERE ${filtro}
    )
    ${
      porCarteira
        ? `, lista AS (
      SELECT a.* FROM achados a
       WHERE ${naCarteiraSQL("a.cliente_id")}
       ORDER BY a.data DESC, a.pedido DESC
       LIMIT ${limite}
    )
    SELECT l.*,
           (SELECT COUNT(*)                  FROM achados)::int    AS total_real,
           (SELECT COALESCE(SUM(quantidade),0) FROM achados)::float8 AS pecas_total,
           (SELECT COALESCE(SUM(valor),0)      FROM achados)::float8 AS valor_total,
           (SELECT COUNT(DISTINCT cliente_id) FROM achados)::int    AS clientes_total,
           (SELECT MAX(descricao)             FROM achados)         AS descricao_do_item,
           (SELECT COUNT(*)                  FROM achados WHERE ${naCarteiraSQL("achados.cliente_id")})::int AS total_real_carteira
      FROM (SELECT 1) um LEFT JOIN lista l ON true
     ORDER BY l.data DESC NULLS LAST, l.pedido DESC NULLS LAST`
        : `
    SELECT a.*,
           (SELECT COUNT(*)                  FROM achados)::int    AS total_real,
           (SELECT COALESCE(SUM(quantidade),0) FROM achados)::float8 AS pecas_total,
           (SELECT COALESCE(SUM(valor),0)      FROM achados)::float8 AS valor_total,
           (SELECT COUNT(DISTINCT cliente_id) FROM achados)::int    AS clientes_total
      FROM achados a
     ORDER BY a.data DESC, a.pedido DESC
     LIMIT ${limite}`
    }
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

  /* Com o recorte a consulta SEMPRE devolve uma linha (os totais da empresa); sem pedido da carteira ela vem com
     `pedido` nulo. Os totais saem dela; a lista, só das que têm pedido. */
  const todas = r.rows as Array<Record<string, unknown>>;
  const linhas = porCarteira ? todas.filter((x) => x.pedido != null) : todas;
  const nenhumaVenda = porCarteira
    ? Number(todas[0]?.total_real ?? 0) === 0
    : linhas.length === 0;

  if (nenhumaVenda) {
    return {
      erro: "sem_dados",
      mensagem:
        `Não encontrei venda do item "${produto}"` +
        (cliente ? ` para o cliente "${cliente}"` : "") +
        (DATE_RE.test(ini) || DATE_RE.test(fim)
          ? " no período informado"
          : "") +
        `. O código foi comparado ignorando traço, espaço e maiúsculas — se ainda ` +
        `assim não veio, vale conferir se o SKU é de outra indústria ou está escrito diferente.` +
        (porCarteira && cliente
          ? ` O filtro por nome de cliente só enxerga a SUA carteira: o cliente pode existir em outra carteira. ` +
            `Não afirme que ele não existe nem que não comprou.`
          : ""),
      filtros: { produto, cliente: cliente || null },
    };
  }

  const p0 = porCarteira ? todas[0] : linhas[0];
  const compradorUnicoDeFora =
    porCarteira &&
    Number(p0.total_real_carteira) === 0 &&
    Number(p0.clientes_total) === 1;

  return {
    filtros: {
      produto,
      cliente: cliente || null,
      periodo: {
        de: DATE_RE.test(ini) ? ini : null,
        ate: DATE_RE.test(fim) ? fim : null,
      },
    },
    /* O resumo do item no recorte — é o que responde "vale a pena oferecer de
       novo": quantos clientes, quantas peças, quanto dinheiro. */
    resumo: {
      linhas: Number(p0.total_real),
      clientes: Number(p0.clientes_total),
      /* Célula de UM comprador só, e ele NÃO é da carteira: o total do item seria o valor desse cliente de outro
         vendedor. Peças e valor saem `null` (a contagem e o resto seguem). Com mais de um comprador, ou com um da
         carteira, o total da empresa segue como sempre. */
      pecas: compradorUnicoDeFora ? null : Number(p0.pecas_total),
      valor: compradorUnicoDeFora
        ? null
        : Number(Number(p0.valor_total).toFixed(2)),
      descricao: (porCarteira ? p0.descricao_do_item : p0.descricao) ?? "",
    },
    mostrando: linhas.length,
    truncado:
      (porCarteira ? Number(p0.total_real_carteira) : Number(p0.total_real)) >
      linhas.length,
    ...(porCarteira
      ? {
          ...marcaDoRecorte(ctx),
          na_carteira: { linhas: Number(p0.total_real_carteira) },
          ...(cliente
            ? {
                ...TOTAL_DA_CARTEIRA,
                aviso_filtro_cliente:
                  "O filtro por nome de cliente só enxerga a carteira de quem pergunta: os totais acima são os dos " +
                  "clientes dela que casam o nome, não os da empresa.",
              }
            : {}),
          ...(compradorUnicoDeFora
            ? {
                resumo_omitido:
                  "Só um cliente comprou este item e ele não é da sua carteira: peças e valor ficam de fora porque " +
                  "seriam os números dele. Não estime nem deduza.",
              }
            : {}),
        }
      : {}),
    pedidos: linhas.map((x) => ({
      pedido: x.pedido,
      data: dataISO(x.data),
      situacao: x.situacao,
      cliente: x.cliente,
      cnpj: x.cnpj ?? "",
      industria: x.industria ?? "—",
      oc: x.oc ?? "—",
      codigo: x.codigo,
      descricao: x.descricao ?? "",
      quantidade: Number(x.quantidade),
      valor: Number(x.valor),
    })),
  };
}

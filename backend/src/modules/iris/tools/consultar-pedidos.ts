/**
 * consultar_pedidos — o DETALHE pedido a pedido, com CNPJ e OC.
 *
 * ── Portada do V1 (2026-08-28) ────────────────────────────────────────────
 * Origem: `RepOne/backend/src/modules/iris/tools/consultar-pedidos.ts` (110 l.).
 *
 * Cobre duas lacunas registradas no Radar do V1:
 *  · "histórico de pedidos de um cliente filtrado por indústria";
 *  · "relatório de vendas da [indústria] em [mês] com cliente, CNPJ e OC".
 *
 * As tools de vendas AGREGAM (`consultar_vendas_periodo`, `curva_abc`); esta
 * entrega a LINHA — número do pedido, data, status, CNPJ, OC. É o que o REP
 * abre quando a indústria liga perguntando de um pedido específico, e é a única
 * que traz a **OC** (ordem de compra do cliente), o número pelo qual o lojista
 * chama o pedido dele.
 *
 * ── O que o V1 já faz certo, preservado aqui ──────────────────────────────
 * 1. **Exige pelo menos um recorte** (cliente, CNPJ ou indústria). Sem isso a
 *    tool despejaria a base inteira, e o modelo pediria "todos os pedidos"
 *    sempre que a pergunta fosse vaga.
 * 2. **CNPJ é exato**, comparado só por dígitos — identifica a loja certa numa
 *    rede onde cinco filiais dividem o mesmo nome.
 * 3. **Erro com nome do alvo**: "não encontrei pedidos para o cliente X" em vez
 *    de lista vazia, para a IRIS não afirmar que o cliente não comprou quando o
 *    que houve foi filtro errado.
 */
import { runScopedQuery } from "../../../shared/iris-sql-runner";
import { dataISO } from "../../../shared/dataISO";
import { checkContext, ToolContext } from "./ctx";

export const CONSULTAR_PEDIDOS_TOOL = {
  name: "consultar_pedidos",
  description:
    "Lista os pedidos um a um — número, data, situação, cliente, CNPJ, OC (ordem de compra " +
    "do cliente) e valor. Use para 'histórico de pedidos do cliente X', 'pedidos da indústria " +
    "Y em julho', 'qual a OC desse pedido', 'quanto foi o pedido tal'. Exige pelo menos um " +
    "filtro: cliente, CNPJ ou indústria. Para totais e rankings use as tools de vendas.",
  input_schema: {
    type: "object",
    properties: {
      cliente: {
        type: "string",
        description: "Nome do cliente (busca parcial).",
      },
      cnpj: {
        type: "string",
        description: "CNPJ do cliente (busca EXATA; com ou sem máscara).",
      },
      industria: {
        type: "string",
        description: "Nome da indústria (busca parcial).",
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
        description: "Quantos pedidos (1 a 300; padrão 100).",
      },
    },
    required: [],
  },
} as const;

const DICA =
  "Informe ao menos o cliente (nome ou CNPJ) ou a indústria; o período é opcional.";
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export async function consultarPedidos(
  input: {
    cliente?: unknown;
    cnpj?: unknown;
    industria?: unknown;
    data_inicio?: unknown;
    data_fim?: unknown;
    limite?: unknown;
  },
  ctx: ToolContext,
) {
  const erroCtx = checkContext(ctx, DICA);
  if (erroCtx) return erroCtx;

  const cliente = String(input?.cliente ?? "").trim();
  const industria = String(input?.industria ?? "").trim();
  const cnpj = String(input?.cnpj ?? "").replace(/\D/g, "");
  const limite = Math.max(1, Math.min(300, Number(input?.limite) || 100));

  /* Sem recorte a tool viraria "despeje a carteira". O modelo tende a chamar
     tools sem argumento quando a pergunta é vaga — a recusa aqui o obriga a
     perguntar ao REP de quem se trata. */
  if (!cliente && !industria && !cnpj) {
    return {
      erro: "filtro_obrigatorio",
      mensagem:
        "De qual cliente ou indústria? Preciso de pelo menos um: nome do cliente, " +
        "CNPJ ou indústria.",
      dica: DICA,
    };
  }

  const conds: string[] = [];
  const params: unknown[] = [];

  if (cnpj) {
    params.push(cnpj);
    conds.push(
      `regexp_replace(COALESCE(v.cnpj, ''), '[^0-9]', '', 'g') = $${params.length}`,
    );
  }
  if (cliente) {
    /* `%` e `_` do usuário escapados — senão um nome com "%" viraria curinga. */
    params.push(`%${cliente.replace(/[%_]/g, "\\$&")}%`);
    conds.push(`v.cliente ILIKE $${params.length}`);
  }
  if (industria) {
    params.push(`%${industria.replace(/[%_]/g, "\\$&")}%`);
    conds.push(`v.industria ILIKE $${params.length}`);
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

  /* `total_real`/`soma_real` saem da view `v_iris_pedidos`, que só traz P/F COM itens (F7, 06/11/2026): pedido
     vazio não entra nem no total nem na soma — a decisão "pedido sem itens não conta para nada" vale na IRIS. */
  const sql = `
    SELECT v.pedido,
           v.data,
           v.situacao,
           v.situacao_codigo,
           v.oc,
           v.cliente,
           v.cnpj,
           v.industria,
           COALESCE(v.valor, 0)::float8       AS valor,
           COALESCE(v.valor_bruto, 0)::float8 AS valor_bruto,
           COUNT(*)     OVER ()::int          AS total_real,
           SUM(COALESCE(v.valor, 0)) OVER ()::float8 AS soma_real
      FROM v_iris_pedidos v
     WHERE ${conds.join(" AND ")}
     ORDER BY v.data DESC, v.pedido DESC
     LIMIT ${limite}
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

  const linhas = r.rows as Array<Record<string, unknown>>;

  if (linhas.length === 0) {
    /* Diz PARA QUEM não achou. "Nenhum pedido" sem o alvo faz a IRIS concluir
       que o cliente não compra — quando pode ter sido o nome digitado errado. */
    const alvo = [
      cnpj && `CNPJ ${input?.cnpj}`,
      cliente && `cliente "${cliente}"`,
      industria && `indústria "${industria}"`,
    ]
      .filter(Boolean)
      .join(" / ");
    const janela =
      DATE_RE.test(ini) || DATE_RE.test(fim)
        ? ` no período informado (${ini || "início"} a ${fim || "hoje"})`
        : "";
    return {
      erro: "sem_dados",
      mensagem:
        `Não encontrei pedidos de ${alvo}${janela}. ` +
        `Pode ser filtro sem correspondência (nome escrito diferente do cadastro) ` +
        `ou período sem movimento — vale conferir antes de concluir que não houve compra.`,
      filtros: {
        cliente: cliente || null,
        cnpj: cnpj || null,
        industria: industria || null,
      },
    };
  }

  const totalReal = Number(linhas[0].total_real);
  const somaReal = Number(linhas[0].soma_real);

  return {
    filtros: {
      cliente: cliente || null,
      cnpj: cnpj || null,
      industria: industria || null,
      periodo: {
        de: DATE_RE.test(ini) ? ini : null,
        ate: DATE_RE.test(fim) ? fim : null,
      },
    },
    /* Total e soma vêm da JANELA, não das linhas devolvidas. */
    total_pedidos: totalReal,
    soma_valor: Number(somaReal.toFixed(2)),
    mostrando: linhas.length,
    truncado: totalReal > linhas.length,
    pedidos: linhas.map((x) => ({
      pedido: x.pedido,
      data: dataISO(x.data),
      situacao: x.situacao,
      situacao_codigo: x.situacao_codigo,
      cliente: x.cliente,
      cnpj: x.cnpj ?? "—",
      /* OC = ordem de compra DO CLIENTE. É por este número que o lojista chama
         o pedido dele, e é o que a indústria pede ao telefone. */
      oc: x.oc ?? "—",
      industria: x.industria ?? "—",
      valor: Number(x.valor),
      valor_bruto: Number(x.valor_bruto),
    })),
  };
}

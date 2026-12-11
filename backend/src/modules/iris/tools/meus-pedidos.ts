/**
 * meus_pedidos — tool NOMEADA (F4, ver F2-spec-conversa.md §4). SQL FIXA e
 * PARAMETRIZADA sobre `v_iris_pedidos` (cabeçalho, 1 linha por pedido).
 * A view só traz P/F COM itens (F7, 06/11/2026): pedido vazio não aparece aqui — a IRIS não o lista nem conta.
 *
 * SQL final:
 *   SELECT pedido, data, situacao, cliente_id, cliente, cnpj, industria_id,
 *          industria, oc, valor, valor_bruto
 *   FROM v_iris_pedidos
 *   WHERE ($1::int IS NULL OR cliente_id = $1)
 *     AND ($2::text IS NULL OR situacao = $2)
 *   ORDER BY data DESC
 *   LIMIT 200
 * `situacao` do usuário é validada contra whitelist ANTES de virar bind (só
 * 'Em aberto'/'Faturado' — os mesmos rótulos que a própria view já traduz de
 * ped_situacao); valor fora da lista é recusado sem tocar o banco.
 *
 * D-08 (teto de linhas pro MODELO, ver `_limite-linhas.ts`): o SQL continua
 * com o LIMIT 200 de sempre. Não há `COUNT(*) OVER ()` aqui, então não temos
 * o total REAL além do LIMIT — `total_linhas` vira o nº de linhas que vieram
 * do banco (honesto: "o que veio", já podendo estar limitado pelo LIMIT 200),
 * e o corte pro modelo (`MAX_LINHAS_MODELO`) acontece só no payload.
 */
import { runScopedQuery } from "../../../shared/iris-sql-runner";
import { checkContext, ToolContext } from "./ctx";
import { recortarPraModelo } from "./_limite-linhas";

const SITUACOES = new Set(["Em aberto", "Faturado"]);

export const MEUS_PEDIDOS_TOOL = {
  name: "meus_pedidos",
  description:
    "Lista os pedidos (cabeçalho) do REP logado, com cliente/CNPJ/indústria/OC/valor. " +
    'Use pra "meus pedidos em aberto", "pedidos do cliente X", "pedidos faturados". ' +
    "Pra somar/agrupar por produto/período/UF use minhas_vendas.",
  input_schema: {
    type: "object",
    properties: {
      cliente_id: {
        type: "integer",
        description:
          "Filtra por um cliente específico (cliente_id da carteira).",
      },
      situacao: {
        type: "string",
        enum: ["Em aberto", "Faturado"],
        description: "Filtra por situação do pedido.",
      },
    },
    required: [],
  },
} as const;

export interface MeusPedidosInput {
  cliente_id?: unknown;
  situacao?: unknown;
}

export type MeusPedidosResult =
  | {
      colunas: string[];
      linhas: any[];
      total_linhas: number;
      mostrando: number;
      truncado: boolean;
    }
  | { erro: string; mensagem: string; dica: string };

const DICA =
  'Use situacao apenas "Em aberto" ou "Faturado", e cliente_id como número.';

export async function meusPedidos(
  input: MeusPedidosInput,
  ctx: ToolContext,
): Promise<MeusPedidosResult> {
  const ctxErr = checkContext(ctx, DICA);
  if (ctxErr) return ctxErr;

  let clienteId: number | null = null;
  if (input?.cliente_id !== undefined && input.cliente_id !== null) {
    const n = Number(input.cliente_id);
    if (!Number.isInteger(n) || n <= 0) {
      return {
        erro: "parametro_invalido",
        mensagem: "cliente_id precisa ser um número inteiro positivo.",
        dica: DICA,
      };
    }
    clienteId = n;
  }

  let situacao: string | null = null;
  if (input?.situacao !== undefined && input.situacao !== null) {
    const s = String(input.situacao);
    if (!SITUACOES.has(s)) {
      return {
        erro: "parametro_invalido",
        mensagem: `situacao inválida: "${s}". Use "Em aberto" ou "Faturado".`,
        dica: DICA,
      };
    }
    situacao = s;
  }

  const sql = `
    SELECT pedido, data, situacao, cliente_id, cliente, cnpj, industria_id,
           industria, oc, valor, valor_bruto
    FROM v_iris_pedidos
    WHERE ($1::int IS NULL OR cliente_id = $1)
      AND ($2::text IS NULL OR situacao = $2)
    ORDER BY data DESC
    LIMIT 200
  `;
  const params = [clienteId, situacao];

  const resultado = await runScopedQuery({
    sql,
    params,
    tenantSchema: ctx.tenantSchema,
    vendedorId: ctx.vendedorId,
  });

  if (resultado.ok === false) {
    return { erro: resultado.reason, mensagem: resultado.detail, dica: DICA };
  }

  // D-08: recorta pro teto do MODELO — sem total real conhecido, o total é
  // o que veio do banco (linhas.length pré-corte, já limitado pelo LIMIT 200).
  const recorte = recortarPraModelo(resultado.rows);

  return {
    colunas: recorte.linhas.length > 0 ? Object.keys(recorte.linhas[0]) : [],
    linhas: recorte.linhas,
    total_linhas: recorte.total,
    mostrando: recorte.mostrando,
    truncado: recorte.truncado,
  };
}

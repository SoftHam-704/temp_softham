/**
 * clientes_nunca_compraram — quem está cadastrado na carteira e NUNCA comprou.
 *
 * ── Portada do V1 (2026-08-28) ────────────────────────────────────────────
 * Origem: `RepOne/backend/src/modules/iris/tools/clientes-nunca-compraram.ts`.
 * Nasceu de lacunas registradas por REPs de verdade, com nome e data:
 *   · "quais clientes nunca compraram (cadastrados mas sem nenhum pedido)"
 *     — Fernanda Ludovico, 10/07
 *   · "liste todos com CNPJ, nome reduzido, cidade e telefone"
 *     — Hamilton, 13/07 (duas vezes no mesmo dia: a primeira versão devolvia
 *       só nome e UF, e sem telefone o relatório não serve para ligar)
 *
 * ── Por que não é a `clientes_em_risco` ───────────────────────────────────
 * Aquela mede QUEM PAROU: exige pelo menos um pedido histórico para calcular
 * ritmo e dias de atraso — cliente sem nenhum pedido nunca aparece lá (INNER
 * JOIN). Aqui é o oposto: LEFT JOIN + IS NULL isola quem nunca começou.
 * São duas filas de trabalho diferentes — reconquista × prospecção.
 *
 * ── Ajuste do Rito na entrada ─────────────────────────────────────────────
 * A view ja traz so `P` e `F`, que e a definicao de venda da casa.
 * Hamilton, 2026-08-28: venda = `P` (pedido) ou `F` (faturado), SO. O `L` foi retirado das ~30 consultas onde estava como "sinonimo legado de F": medido no lab, tem ZERO linhas -- era hipotese de migracao nunca conferida contra o banco. Constante unica em `shared/situacaoPedido.ts`.
 */
import { runScopedQuery } from "../../../shared/iris-sql-runner";
import { contaNasEstatisticasView } from "../../../shared/clienteEstatistica";
import { dataISO } from "../../../shared/dataISO";
import { checkContext, ToolContext } from "./ctx";

export const CLIENTES_NUNCA_COMPRARAM_TOOL = {
  name: "clientes_nunca_compraram",
  description:
    "Clientes da carteira que NUNCA compraram — cadastrados, sem nenhum pedido registrado. " +
    "Devolve CNPJ, telefone, cidade, UF e há quantos dias estão cadastrados, para o REP " +
    "prospectar. NÃO confundir com clientes_em_risco (esses já compraram e pararam). " +
    "Filiais de rede e clientes marcados para ignorar ficam de fora — eles não compram por si.",
  input_schema: {
    type: "object",
    properties: {
      limite: {
        type: "number",
        description:
          "Quantos devolver (1 a 500; padrão 50). Ordenados do cadastro mais antigo.",
      },
    },
    required: [],
  },
} as const;

const DICA = "Sem parâmetros ela devolve os 50 mais antigos da carteira.";

export async function clientesNuncaCompraram(
  input: { limite?: unknown },
  ctx: ToolContext,
) {
  const erroCtx = checkContext(ctx, DICA);
  if (erroCtx) return erroCtx;

  const limite = Math.max(1, Math.min(500, Number(input?.limite) || 50));

  /* `v_iris_clientes` já aplica o escopo do vendedor (GUC `app.vendedor_id`),
     então nenhum filtro de carteira aparece aqui — é o que impede uma tool de
     ver a carteira de outro REP por descuido. */
  /* A CTE lê v_iris_pedidos, não a tabela crua: o pool da IRIS é read-only e
     só enxerga as views — medido ao portar esta tool ("permission denied for
     table clientes"). Não é obstáculo, é a trava funcionando. A view já traz
     apenas as situações canônicas de venda (P/F) e SÓ pedido com pelo menos 1
     item (F7, decisão do Hamilton de 06/11/2026: pedido vazio não é compra).
     Atenção: a view é escopada ao vendedor da sessão, então esta tool diz "nunca
     comprou COMIGO"; o cartão `nunca_compraram` do painel diz "nunca comprou de
     ninguém" (divergem em 5 clientes do vendedor 4: decisão de produto pendente). */
  const sql = `
    WITH comprou AS (
      SELECT DISTINCT cliente_id FROM v_iris_pedidos
    )
    SELECT v.cliente_id,
           v.nome_reduzido        AS cliente,
           v.razao_social,
           v.cnpj,
           v.telefone,
           v.cidade,
           v.uf,
           v.data_cadastro,
           (CURRENT_DATE - v.data_cadastro::date)::int AS dias_cadastrado,
           COUNT(*) OVER ()::int                       AS total_real
      FROM v_iris_clientes v
      LEFT JOIN comprou k ON k.cliente_id = v.cliente_id
     WHERE k.cliente_id IS NULL
       AND v.cliente_ativo
       AND ${contaNasEstatisticasView("v")}
     ORDER BY v.data_cadastro ASC NULLS LAST
     LIMIT $1
  `;

  const resultado = await runScopedQuery({
    sql,
    params: [limite],
    tenantSchema: ctx.tenantSchema,
    vendedorId: ctx.vendedorId,
  });

  if (resultado.ok === false) {
    return { erro: resultado.reason, mensagem: resultado.detail, dica: DICA };
  }

  const linhas = resultado.rows as Array<Record<string, unknown>>;
  /* O total REAL vem da janela, não do `length` — é o bug do "200 vs 281" que
     já custou caro: contar as linhas devolvidas depois do LIMIT e chamar isso
     de total faz a IRIS afirmar um número errado com confiança. */
  const total = linhas.length > 0 ? Number(linhas[0].total_real) : 0;

  return {
    total_clientes: total,
    mostrando: linhas.length,
    truncado: total > linhas.length,
    clientes: linhas.map((x) => ({
      cliente_id: x.cliente_id,
      cliente: x.cliente,
      razao_social: x.razao_social,
      cnpj: x.cnpj ?? "",
      telefone: x.telefone ?? "",
      cidade: x.cidade ?? "",
      uf: x.uf ?? "",
      /* `dataISO`, não `String().slice(0,10)`: o pg devolve `Date` e o slice
         entregava "Wed Jan 14" — sem ano. Ver `shared/dataISO.ts`. */
      data_cadastro: dataISO(x.data_cadastro),
      dias_cadastrado: x.dias_cadastrado,
      /* Dito na resposta, não inferido pela IRIS: "nunca comprou" é
         PROSPECÇÃO, não inatividade. Sem esta linha ela lê `dias_cadastrado`
         como tempo parado e pinta de vermelho quem nunca esteve verde. */
      situacao: "nunca_comprou",
    })),
  };
}

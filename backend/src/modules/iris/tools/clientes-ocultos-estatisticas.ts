/**
 * clientes_ocultos_estatisticas — quem está marcado de um jeito que SOME dos
 * relatórios, e por quê.
 *
 * ── Portada do V1 (2026-08-28) ────────────────────────────────────────────
 * Origem: `RepOne/backend/src/modules/iris/tools/clientes-ocultos-estatisticas.ts`.
 * Lacuna registrada: *"mande a relação de todos os clientes ocultos das
 * estatísticas (filiais de rede e ignora estatística)"* — Fernanda Ludovico,
 * 25/08.
 *
 * ── O caso real que a originou ────────────────────────────────────────────
 * Na RO CONSULT, o REP procurou "AUTO PEÇAS LANA ITABIRA" em Últimas Compras.
 * A compra existia no banco (R$ 4.701,20, IGUAÇU, 30/07/2026, situação P) e a
 * tela respondeu **"Nenhuma compra encontrada no período"**.
 *
 * A compra estava lá. O que a escondia era o CADASTRO: `cli_atuacao='FILIAL'`.
 * Toda rotina de estatística aplica a regra de exclusão — e o cliente cai fora
 * **sem nenhuma mensagem dizendo por quê**.
 *
 * A exclusão está certa no mérito (filial de rede seria contada duas vezes: na
 * loja e no grupo). O problema é que ela é SILENCIOSA, e ninguém tinha como
 * perguntar "quem está marcado assim?". Esta tool é essa pergunta.
 *
 * ── 🔴 A ARMADILHA, que o próprio V1 já caiu ──────────────────────────────
 * Esta é a ÚNICA tool de cliente que NÃO aplica `contaNasEstatisticasView()`.
 * Aplicá-la aqui devolveria zero linhas sempre, e a tool responderia "não há
 * ninguém oculto" justamente porque escondeu todo mundo. O V1 registra que foi
 * esse o defeito encontrado em `listar_filiais_rede`.
 *
 * ── O que ela NÃO é ───────────────────────────────────────────────────────
 * Não é sobre REDE DE LOJAS (`rede_lojas`, o grupo comercial) — isso a
 * `minha_carteira` já filtra. Esta é sobre a MARCAÇÃO DE CADASTRO que decide
 * se o cliente entra nas estatísticas. Um cliente pode ter rede e não ser
 * filial, e vice-versa.
 */
import { runScopedQuery } from "../../../shared/iris-sql-runner";
import { checkContext, ToolContext } from "./ctx";

export const CLIENTES_OCULTOS_TOOL = {
  name: "clientes_ocultos_estatisticas",
  description:
    "Clientes que estão FORA das estatísticas por marcação de cadastro — filial de rede " +
    "(atuacao='FILIAL') ou marcados para ignorar. Use quando o REP disser que um cliente " +
    "'sumiu' dos relatórios, que uma compra existe mas não aparece, ou pedir a relação dos " +
    "ocultos. Devolve o MOTIVO de cada um. Não confundir com rede de lojas: aqui é a " +
    "marcação que esconde, não o grupo comercial.",
  input_schema: {
    type: "object",
    properties: {
      motivo: {
        type: "string",
        enum: ["todos", "filial", "ignora_estatistica"],
        description: "Filtra por motivo da ocultação. Padrão: todos.",
      },
      limite: {
        type: "number",
        description: "Quantos devolver (1 a 1000; padrão 300).",
      },
    },
    required: [],
  },
} as const;

const DICA =
  "Aceita motivo='filial' ou 'ignora_estatistica' para separar as duas causas.";

export async function clientesOcultosEstatisticas(
  input: { motivo?: unknown; limite?: unknown },
  ctx: ToolContext,
) {
  const erroCtx = checkContext(ctx, DICA);
  if (erroCtx) return erroCtx;

  const limite = Math.max(1, Math.min(1000, Number(input?.limite) || 300));
  const motivo = String(input?.motivo ?? "todos")
    .trim()
    .toLowerCase();

  /* Sem `contaNasEstatisticasView` de propósito — ver a nota do cabeçalho.
     O filtro é o INVERSO da regra: mostra exatamente quem ela esconde. */
  const filtro =
    motivo === "filial"
      ? `v.atuacao = 'FILIAL'`
      : motivo === "ignora_estatistica"
        ? `COALESCE(v.ignora_estatistica, false) = true`
        : `(v.atuacao = 'FILIAL' OR COALESCE(v.ignora_estatistica, false) = true)`;

  const sql = `
    SELECT v.cliente_id,
           v.nome_reduzido AS cliente,
           v.razao_social,
           v.cnpj,
           v.telefone,
           v.cidade,
           v.uf,
           v.rede_lojas,
           v.atuacao,
           COALESCE(v.ignora_estatistica, false) AS ignora_estatistica,
           COUNT(*) OVER ()::int                 AS total_real
      FROM v_iris_clientes v
     WHERE ${filtro}
     ORDER BY v.razao_social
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
  const total = linhas.length > 0 ? Number(linhas[0].total_real) : 0;

  return {
    filtro: { motivo },
    total_clientes: total,
    mostrando: linhas.length,
    truncado: total > linhas.length,
    clientes: linhas.map((x) => {
      const ehFilial = x.atuacao === "FILIAL";
      const ignora = x.ignora_estatistica === true;
      return {
        cliente_id: x.cliente_id,
        cliente: x.cliente,
        razao_social: x.razao_social,
        cnpj: x.cnpj ?? "",
        telefone: x.telefone ?? "",
        cidade: x.cidade ?? "",
        uf: x.uf ?? "",
        rede_lojas: x.rede_lojas ?? "",
        /* O MOTIVO vem pronto e em português. É o ponto da tool: o REP
           precisa entender por que o cliente sumiu, não receber duas flags
           para interpretar sozinho. */
        motivo:
          ehFilial && ignora
            ? "filial de rede E marcado para ignorar"
            : ehFilial
              ? "filial de rede — quem compra é o CD do grupo"
              : "marcado para ignorar nas estatísticas",
      };
    }),
  };
}

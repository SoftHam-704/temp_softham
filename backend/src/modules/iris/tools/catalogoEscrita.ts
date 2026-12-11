/**
 * Peças comuns das tools que mexem no CATÁLOGO de produtos.
 *
 * ── Trazido do V1 (2026-08-28) ────────────────────────────────────────────
 * Origem: `RepOne/backend/src/modules/iris/tools/catalogo-shared.ts`. Aqui só
 * o que `mesclar_itens` e `remover_itens` precisam — resolver a indústria pelo
 * nome e saber se um produto tem movimento.
 *
 * ── Por que "tem movimento" é a pergunta central ──────────────────────────
 * Item que já saiu em pedido não é lixo de cadastro: é histórico. Excluí-lo
 * quebra o passado — o pedido fica apontando para um produto que não existe
 * mais, e o relatório de um ano atrás deixa de fechar. Por isso as duas tools
 * separam SEMPRE "com movimento" de "sem movimento" na prévia, e é a linha que
 * decide se o REP escolhe inativar em vez de excluir.
 */
import { db } from "../../../shared/db";
import { movimentoDosItens } from "../previas/removerItens";
import { ToolContext } from "./ctx";

/** `MB-4106` = `mb 4106` = `MB4106`. O código é comparado normalizado. */
export const normCod = (c: unknown) =>
  String(c ?? "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");

export interface IndustriaResolvida {
  for_codigo: number;
  nome: string;
}

export type ResolucaoIndustria =
  | { ok: true; industria: IndustriaResolvida }
  | { ok: false; resposta: Record<string, unknown> };

/**
 * Acha a indústria pelo NOME — o REP fala "MTE", "UNIFAP", não o código.
 * Ambiguidade volta como pergunta, nunca vira escolha da tool: mexer no
 * catálogo da indústria errada é estrago que ninguém percebe até o pedido sair.
 */
export async function resolverIndustria(
  nome: unknown,
  ctx: ToolContext,
): Promise<ResolucaoIndustria> {
  const busca = String(nome ?? "").trim();
  if (!busca) {
    return {
      ok: false,
      resposta: {
        precisa: "industria",
        mensagem: "De qual indústria é o catálogo? Me diz o nome.",
      },
    };
  }

  const conexao = db(ctx.request as never);
  const r = await conexao.query<{ for_codigo: number; nome: string }>(
    `SELECT for_codigo,
            COALESCE(NULLIF(TRIM(for_nomered), ''), for_nome) AS nome
       FROM fornecedores
      WHERE (UPPER(COALESCE(for_nomered, '')) LIKE UPPER($1)
          OR UPPER(COALESCE(for_nome, ''))    LIKE UPPER($1))
        AND COALESCE(for_tipo2, 'A') <> 'I'
      ORDER BY length(COALESCE(for_nomered, for_nome))
      LIMIT 6`,
    [`%${busca}%`] as never[],
  );

  if (r.rows.length === 0) {
    return {
      ok: false,
      resposta: {
        erro: "industria_nao_encontrada",
        procurado: busca,
        mensagem: `Não achei indústria ativa com "${busca}".`,
      },
    };
  }

  const exato = r.rows.find(
    (x) => x.nome.trim().toUpperCase() === busca.toUpperCase(),
  );
  if (r.rows.length > 1 && !exato) {
    return {
      ok: false,
      resposta: {
        erro: "industria_ambigua",
        procurado: busca,
        candidatos: r.rows.map((x) => ({ codigo: x.for_codigo, nome: x.nome })),
        mensagem: `"${busca}" casa com ${r.rows.length} indústrias. Qual delas?`,
      },
    };
  }

  const escolhida = exato ?? r.rows[0];
  return {
    ok: true,
    industria: { for_codigo: escolhida.for_codigo, nome: escolhida.nome },
  };
}

/**
 * Quantos itens de pedido cada produto tem — em UMA consulta, não uma por
 * produto. É o número que separa "lixo de cadastro" de "histórico".
 */
export async function contarMovimento(
  proIds: number[],
  ctx: ToolContext,
): Promise<Map<number, number>> {
  return movimentoDosItens(db(ctx.request as never) as never, proIds);
}

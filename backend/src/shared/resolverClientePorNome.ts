/**
 * "Você quer dizer qual cliente?" — resolução de IDENTIDADE, não de carteira.
 *
 * ── A distinção que este arquivo existe para marcar (2026-08-28) ──────────
 * Esta função varre `v_iris_clientes` E `v_iris_vendas`, que usam critérios de
 * escopo diferentes: a primeira filtra por `cli_vendedor` (o titular do
 * cadastro), a segunda por `ped_vendedor` (quem fez a venda).
 *
 * **Isso NÃO é uma definição alternativa de carteira.** É desambiguação de
 * nome: o REP digitou "Fortbras" e a pergunta é qual das quatro lojas. A
 * função não conta, não lista, não monta fila de trabalho — ela troca um texto
 * por um id. Varrer as duas views aqui é seguro porque nenhum número sai daqui.
 *
 * ── Por que a distinção importa, e não é preciosismo ──────────────────────
 * A tentação, ao descobrir que as views divergem, é "unificar" o escopo. Isso
 * seria errado, e a lei da casa já diz por quê:
 *
 *   BACKLOG-APRENDIZADOS-V1.md:830-834 —
 *     "Quanto foi vendido? / Quem fez essa venda?"      → `ped_vendedor`
 *     "Quem é dono desse cliente hoje?" / churn, listagem → `cli_vendedor`
 *
 * Essa tabela nasceu de Hamilton reverter 6 handlers em 30/05/2026, depois de
 * 3 sessões perdidas generalizando o critério errado. A lição junto:
 * **escopo da queixa = escopo da mudança**.
 *
 * E o dado confirma que unificar seria pior: medido no lab, 771 de 852 clientes
 * (90%) têm `cli_datacad = 2026-01-14` — carga de migração nunca curada. O
 * vendedor 6 tem 131 cadastros nessa data e **123 deles nunca geraram pedido de
 * vendedor nenhum**. Somar os dois conjuntos não reconcilia nada: enche a
 * carteira de fantasma e manda o REP prospectar quem não é dele.
 *
 * Curar `cli_vendedor` é trabalho do `dba` e decisão de Hamilton. Até lá, cada
 * pergunta usa a coluna que a lei manda — e a desambiguação de nome, que não é
 * nenhuma das duas, mora aqui.
 */
import { runScopedQuery } from "./iris-sql-runner";

/** Colapsa espaço múltiplo e sobe para maiúsculas — os dois lados da busca. */
export const normalizarNome = (v: string) =>
  v.trim().replace(/\s+/g, " ").toUpperCase();

/** A mesma normalização, em SQL. */
const NORM_SQL = (col: string) =>
  `UPPER(regexp_replace(COALESCE(${col}, ''), '\\s+', ' ', 'g'))`;

export type ClienteResolvido =
  | { ok: true; id: number; nome: string }
  | { ok: false; erro: Record<string, unknown> };

/**
 * Acha UM cliente pelo nome, ou devolve os candidatos.
 *
 * ⚠️ Ambiguidade NUNCA vira chute. "Fortbras" casa com quatro filiais; escolher
 * uma daria o número de outra loja ao REP, com cara de resposta certa. O V1
 * pagou esse aprendizado — ver `curva_abc_cruzada`.
 *
 * A busca tolera espaço duplo porque o cadastro da frota tem
 * "LWM  ATACADO  LOJA 3" e ninguém digita assim.
 */
export async function resolverClientePorNome(
  busca: string,
  ctx: { tenantSchema: string; vendedorId: number },
  /**
   * `soCarteira` (D-16/D-34, F2.2): só os clientes da carteira (`v_iris_clientes`). Sem a segunda perna (a venda
   * feita pelo vendedor a cliente de OUTRA carteira), que devolveria um cliente do colega pelo nome. Padrão: falso =
   * o de sempre (as duas pernas).
   */
  opts: { soCarteira?: boolean } = {},
): Promise<ClienteResolvido> {
  const alvo = normalizarNome(busca);

  const pernaDasVendas = opts.soCarteira
    ? ""
    : `
        UNION
        SELECT DISTINCT v.cliente_id AS id, v.cliente AS nome
          FROM v_iris_vendas v
         WHERE ${NORM_SQL("v.cliente")} LIKE $1`;

  const r = await runScopedQuery({
    sql: `
      SELECT id, nome FROM (
        SELECT v.cliente_id AS id,
               COALESCE(NULLIF(TRIM(v.nome_reduzido), ''), v.razao_social) AS nome
          FROM v_iris_clientes v
         WHERE ${NORM_SQL("v.nome_reduzido")} LIKE $1
            OR ${NORM_SQL("v.razao_social")} LIKE $1${pernaDasVendas}
      ) u
      ORDER BY nome
      LIMIT 6
    `,
    params: [`%${alvo}%`],
    tenantSchema: ctx.tenantSchema,
    vendedorId: ctx.vendedorId,
  });

  if (r.ok === false) {
    return { ok: false, erro: { erro: r.reason, mensagem: r.detail } };
  }

  const linhas = r.rows as Array<{ id: number; nome: string }>;
  if (linhas.length === 0) {
    return {
      ok: false,
      erro: {
        erro: "cliente_nao_encontrado",
        mensagem:
          `Não achei cliente com "${busca}". A busca ignora maiúsculas e espaço ` +
          `duplo, então vale conferir a grafia.`,
        procurado: busca,
      },
    };
  }

  const exato = linhas.find((x) => normalizarNome(String(x.nome)) === alvo);
  if (linhas.length > 1 && !exato) {
    return {
      ok: false,
      erro: {
        erro: "cliente_ambiguo",
        mensagem: `"${busca}" casa com ${linhas.length} clientes. Qual deles?`,
        procurado: busca,
        candidatos: linhas.map((x) => ({
          id: x.id,
          nome: String(x.nome).trim(),
        })),
      },
    };
  }

  const escolhido = exato ?? linhas[0];
  return {
    ok: true,
    id: Number(escolhido.id),
    nome: String(escolhido.nome).trim(),
  };
}

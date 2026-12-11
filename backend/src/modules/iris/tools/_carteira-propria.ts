/**
 * CARTEIRA PRÓPRIA na saída das tools de venda (F2.2; D-16 (a), D-33 (a), D-34 (a), 07/12/2026).
 *
 * A regra: quem NÃO é gestor vê os TOTAIS da empresa, mas LISTA com identificação de cliente (nome, razão, CNPJ, código)
 * e valor por cliente SÓ da própria carteira. «Própria carteira» = `cli_vendedor` (clientes atribuídos a ele), NÃO
 * `ped_vendedor`: o recorte é `cliente_id IN (SELECT cliente_id FROM v_iris_clientes)`, e essa view já filtra pelo
 * `app.vendedor_id` que o `runScopedQuery` grava. Nenhuma tool decide o vendedor sozinha.
 *
 * Atrás do interruptor `IRIS_CARTEIRA_PROPRIA` (só `"true"` liga; lido a cada chamada, mesmo idioma de
 * `ferramentasLigadas`). DESLIGADO (padrão) ou gestor: todo helper devolve vazio/falso e a tool segue EXATAMENTE como
 * antes (mesmo SQL, mesmo resultado serializado).
 *
 * D-33 (a): com «carteira por vendedor» DESLIGADA na empresa (`emp_carteira_por_vendedor = false`, «todos atendem todos»),
 * todos ficam livres e a D-16 não restringe nada, como hoje. SÓ `ctx.carteiraPorVendedor === false` explícito libera;
 * ausente (leitura falhou) ou `true` = recorta (falha fechada).
 *
 * Quem decide «é vendedor»: `ctx.ehGestor` (calculado do JWT ORIGINAL pelo chamador). Ausente conta como NÃO gestor
 * (falha fechada para a privacidade do colega, mesma leitura de `ctx.ts`).
 *
 * Este é o ÚNICO lugar com o SQL do recorte e o texto do aviso: as tools importam daqui.
 */
import type { Request } from "express";
import { runScopedQuery } from "../../../shared/iris-sql-runner";
import { db } from "../../../shared/db";
import { carteiraPorVendedorAtiva, type LeitorSql } from "../../../shared/scope";
import type { ToolContext } from "./ctx";

/** `IRIS_CARTEIRA_PROPRIA=true` liga. Qualquer outro valor (inclusive vazio/ausente) = desligado. */
export function carteiraPropriaLigada(): boolean {
  return process.env.IRIS_CARTEIRA_PROPRIA === "true";
}

/**
 * O mínimo que a decisão de recorte precisa saber. Alargado na F6b (conversas guardadas): as rotas de `/iris/conversas`
 * calculam o `Quem` sem ter um `ToolContext` inteiro (sem `request`, sem `turnoId`), e a alternativa era copiar a regra
 * — duas cópias da mesma conta são duas chances de vazar. Nenhum chamador antigo muda.
 */
export type ContextoDeRecorte = Pick<
  ToolContext,
  "ehGestor" | "semCarteira" | "carteiraPorVendedor"
>;

/** Este turno restringe as linhas por cliente à carteira? (interruptor ligado E quem pergunta não é gestor.) */
export function recorteDeCarteira(ctx: ContextoDeRecorte): boolean {
  return (
    carteiraPropriaLigada() &&
    ctx.ehGestor !== true &&
    !ctx.semCarteira &&
    ctx.carteiraPorVendedor !== false
  );
}

/**
 * O interruptor «carteira por vendedor» da empresa para este turno (D-33 (a)), lido pelo leitor do app (`db(req)`) a
 * partir do request ORIGINAL — nunca pelo `iris_ro`. `undefined` se a leitura falhar (o contexto fica sem o campo e o
 * recorte vale). `carteiraPorVendedorAtiva` engole o erro e devolve `true`; o leitor embrulhado abaixo é quem o vê.
 */
export async function carteiraPorVendedorDoTurno(req: Request): Promise<boolean | undefined> {
  /* Interruptor desligado: nem lê (desligado = idêntico a hoje, sem consulta a mais por turno). Ausente aqui não
     recorta nada, porque `recorteDeCarteira` exige o interruptor ligado antes de olhar este campo. */
  if (!carteiraPropriaLigada()) return undefined;
  try {
    let falhou = false;
    const base = db(req);
    const leitor: LeitorSql = {
      query: async (sql, params) => {
        try {
          return await base.query(sql, params);
        } catch (e) {
          falhou = true;
          throw e;
        }
      },
    };
    const ativa = await carteiraPorVendedorAtiva(leitor);
    return falhou ? undefined : ativa;
  } catch {
    return undefined; // qualquer falha na leitura: o campo fica ausente e o recorte vale
  }
}

/** Condição SQL: o cliente da linha está na carteira de quem pergunta. `col` = coluna do código do cliente. */
export const naCarteiraSQL = (col = "cliente_id") =>
  `${col} IN (SELECT cliente_id FROM v_iris_clientes)`;

/** `AND <cond>` quando há recorte; vazio quando não (o SQL do interruptor desligado fica byte a byte o de antes). */
export const andNaCarteira = (ctx: ToolContext, col = "cliente_id") =>
  recorteDeCarteira(ctx) ? `AND ${naCarteiraSQL(col)}` : "";

/** O texto que o modelo lê para narrar certo (a D-34 vale para a tabela E para o texto). */
export const AVISO_RECORTE =
  "Totais, posições e classes são da EMPRESA inteira; as linhas por cliente trazem SÓ a carteira de quem pergunta. " +
  "Não cite, não estime nem deduza cliente ou valor de cliente de outro vendedor.";

/** Campos que sinalizam o recorte no resultado. Sem recorte = objeto vazio (nada muda na serialização). */
export function marcaDoRecorte(
  ctx: ToolContext,
): { recorte?: "carteira_propria"; aviso_recorte?: string } {
  return recorteDeCarteira(ctx)
    ? { recorte: "carteira_propria", aviso_recorte: AVISO_RECORTE }
    : {};
}

/**
 * I4 (F2.2b): quando o filtro por NOME de cliente acompanha o recorte, o próprio TOTAL do resultado já é só da carteira
 * (a consulta o restringe). Este campo diz isso, e a fonte do resultado sai `propria` inteira (não `totais`=empresa).
 */
export const TOTAL_DA_CARTEIRA = { escopo_do_total: "carteira" } as const;

/**
 * Os códigos de cliente da carteira (para as tools que classificam a EMPRESA inteira e só depois cortam a lista).
 * `null` = a leitura falhou; quem chama responde o erro, nunca devolve a lista inteira.
 */
export async function idsDaCarteira(
  ctx: ToolContext,
): Promise<{ ok: true; ids: Set<number> } | { ok: false; erro: string; mensagem: string }> {
  const r = await runScopedQuery({
    sql: "SELECT cliente_id FROM v_iris_clientes",
    tenantSchema: ctx.tenantSchema,
    vendedorId: ctx.vendedorId,
  });
  if (r.ok === false) return { ok: false, erro: r.reason, mensagem: r.detail };
  return {
    ok: true,
    ids: new Set((r.rows as Array<{ cliente_id: unknown }>).map((x) => Number(x.cliente_id))),
  };
}

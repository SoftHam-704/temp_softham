import { Request } from "express";
import { escopoDoRequest } from "./carteira";
import { opcoesDeEscopo } from "./scope";

/**
 * Escopo de PEDIDOS por indústria — porta a dupla `getLinkedSellerId` +
 * `buildIndustryFilterClause` do V1 (`RepOne/backend/src/shared/permissions.ts:10-33,89-101`),
 * mas construída SOBRE o `resolveVendedorScope` que já existe no V2 (Fase
 * CRM/BI, `shared/scope.ts`) em vez de duplicar a resolução de "é master?" —
 * o V1 lia `user_nomes.master`/`gerencia` direto no banco; o V2 já resolve
 * isso a partir do `role` que o JWT carrega.
 *
 * Regra (idêntica ao V1): master/gerência (isMaster) OU vendedor sem vínculo
 * (venId null) → SEM filtro (clause vazia, carteira/tenant inteiro). REP com
 * venId → filtra pelas indústrias que ele atende (`vendedor_ind`).
 *
 * 🔴 Corrige o vazamento do V1 (RITO, ver `orders.controller.ts:703-755`): lá
 * só a LISTAGEM (`GET /orders`) aplicava esse filtro — `/orders/stats` e
 * `/orders/count-whatsapp` respondiam o TENANT INTEIRO pra qualquer REP. No
 * V2 os três endpoints chamam `buildIndustryScope` (ver `orders.controller.ts`
 * desta fase).
 */
export async function buildIndustryScope(
  req: Request,
  coluna: string,
  params: unknown[],
  /** `administrativo: true` = segunda trava EXPLÍCITA de quem escreve em área administrativa (além do roteador). */
  opts: { administrativo?: boolean } = {},
): Promise<{ clause: string; params: unknown[] }> {
  /* Decisão única (`escopoDeCarteira`): master/gerência ou interruptor da empresa desligado
     ("todos atendem todos", Hamilton 03/11/2026) = sem filtro; operador SEM vínculo de vendedor =
     cláusula que não devolve NADA (falha fechado — antes `venId null` caía em "sem filtro"). */
  const carteira = await escopoDoRequest(req, opts);
  if (carteira.modo === "livre") return { clause: "", params };
  if (carteira.modo === "vazio" || carteira.venId === null)
    return { clause: " AND FALSE", params };
  const venId = carteira.venId;

  params.push(venId);
  const p = params.length;
  /* 🔴 O `OR NOT EXISTS` não é frouxidão — é o que impede o filtro de ZERAR
     tudo quando o vendedor não tem nenhuma indústria declarada.
     Medido em 2026-08-28: `vendedor_ind` tem **0 linhas** no lab. Um
     `IN (SELECT … FROM vendedor_ind WHERE vin_codigo = X)` sobre conjunto
     vazio é sempre falso, então o REP veria ZERO pedidos — e o churn, que
     depende desse histórico, classificaria a carteira inteira dele como
     "nunca compraram". Foi exatamente o que apareceu ao ligar o filtro de
     roster no churn: 44 clientes com histórico viraram 0.
     Até então isso estava escondido porque todo mundo no lab loga como master
     e caía no ramo sem filtro (o `isMaster` acima).
     Semântica adotada: vínculo DECLARADO restringe; ausência de vínculo não
     significa "não atende nada" — significa que ninguém disse ainda. Popular
     `vendedor_ind` é trabalho do `dba`; até lá, a ausência não pode apagar o
     trabalho do REP. */
  /* ESCRITA administrativa (PUT/DELETE de indústria, produtos, tabelas): o `OR NOT EXISTS` vale só para LEITURA —
     vendedor_ind vazio NÃO abre escrita; exige indústria DECLARADA. */
  if (opcoesDeEscopo(req).escrita === true) {
    return {
      clause: ` AND ${coluna} IN (SELECT vin_industria FROM vendedor_ind WHERE vin_codigo = $${p})`,
      params,
    };
  }
  return {
    clause:
      ` AND (${coluna} IN (SELECT vin_industria FROM vendedor_ind WHERE vin_codigo = $${p})` +
      ` OR NOT EXISTS (SELECT 1 FROM vendedor_ind WHERE vin_codigo = $${p}))`,
    params,
  };
}

import { query } from "../config/db";

/**
 * Escopo por vendedor — compartilhado entre módulos do backend V2-nativo (CRM, BI, e o
 * que vier depois). Extraído do `crm.controller.ts` (2026-07-06, missão do backend do
 * Radar de Vendas — 2ª ocorrência da mesma função, regra da casa é não duplicar).
 */

// Roles que veem a carteira INTEIRA (espelha a lógica isMaster do V1: user_nomes.master/
// gerencia — no V2 o token já vem com o role resolvido pelo auth V1: superadmin/admin/
// manager(=gerencia)/user). Aceita também os literais master/gerencia por robustez.
export const ADMIN_ROLES = new Set([
  "superadmin",
  "admin",
  "manager",
  "master",
  "gerencia",
]);

export interface VendedorScope {
  venId: number | null;
  isMaster: boolean;
}

/**
 * Resolve o escopo de vendedor do usuário logado.
 * master/gerencia/admin/superadmin → { venId: null, isMaster: true } (carteira toda).
 * REP comum → mapeia userId → vendedores.ven_codusu; sem vínculo → venId null (carteira
 * vazia, NÃO erro — quem chama decide o que fazer com isso).
 */
export async function resolveVendedorScope(
  userId?: number,
  role?: string,
): Promise<VendedorScope> {
  if (role && ADMIN_ROLES.has(role)) return { venId: null, isMaster: true };
  if (!userId) return { venId: null, isMaster: false };

  const r = await query<{ ven_codigo: number }>(
    "SELECT ven_codigo FROM vendedores WHERE ven_codusu = $1",
    [userId],
  );
  return { venId: r.rows[0]?.ven_codigo ?? null, isMaster: false };
}

/**
 * Escopo PESSOAL de vendedor — para o AUTO-ATENDIMENTO da IRIS-chat (D-11). A IRIS
 * responde sobre a carteira DO PRÓPRIO usuário (o vendedor vinculado ao user via
 * `vendedores.ven_codusu`), IGNORANDO o role de propósito: um gerente que TAMBÉM é
 * vendedor (ex.: Hamilton = user 6 → ven 6) vê a SUA carteira quando pergunta
 * "quantos clientes EU tenho". A visão AGREGADA de gerência (isMaster / carteira
 * inteira, usada por CRM/BI via `resolveVendedorScope`) é OUTRO recurso — o seletor
 * de vendedor pra gerência é faixa futura. Sem vínculo → null (o chat dá recusa
 * honesta). Continua 100% do JWT (userId), escopo só da própria carteira — sem
 * cross-scope.
 */
export async function resolvePersonalVendedor(
  userId?: number,
): Promise<number | null> {
  if (!userId) return null;
  const r = await query<{ ven_codigo: number }>(
    "SELECT ven_codigo FROM vendedores WHERE ven_codusu = $1",
    [userId],
  );
  return r.rows[0]?.ven_codigo ?? null;
}

/**
 * SQL ÚNICO de "a indústria está na carteira do vendedor?" ($1 = ven_codigo, $2 = indústria). Mesma semântica de
 * `buildIndustryScope`: vendedor SEM nenhuma indústria declarada em `vendedor_ind` = SEM restrição por indústria
 * (ausência de vínculo declarado não significa "não atende nada"); vínculo DECLARADO restringe. Medido em
 * 03/11/2026: `vendedor_ind` tem 0 linhas no lab — sem esta regra o operador tomava 403 no PRÓPRIO cliente.
 */
export const SQL_INDUSTRIA_LEITURA = `SELECT 1 WHERE NOT EXISTS (SELECT 1 FROM vendedor_ind WHERE vin_codigo = $1)
      OR EXISTS (SELECT 1 FROM vendedor_ind WHERE vin_codigo = $1 AND vin_industria = $2)`;

/** ESCRITA administrativa: precisa de indústria DECLARADA em `vendedor_ind` — vazio NÃO abre escrita. */
export const SQL_INDUSTRIA_ESCRITA = `SELECT 1 FROM vendedor_ind WHERE vin_codigo = $1 AND vin_industria = $2`;
/**
 * Escolhe o SQL pelo CRITÉRIO de escrita já resolvido: `escrita = true` só quando a rota administrativa declarou
 * (`marcarEscopoAdministrativo`) E o método é de escrita (ver `opcoesDeEscopo`) — o verbo sozinho nunca decide.
 */
export function sqlIndustriaNaCarteira(escrita: boolean): string {
  return escrita ? SQL_INDUSTRIA_ESCRITA : SQL_INDUSTRIA_LEITURA;
}

/**
 * `temAcessoIndustria` — REP tem a indústria na carteira (`vendedor_ind`)?
 * Decide por `escopoDeCarteira`: master/gerência (ou interruptor da empresa desligado, SÓ em
 * leitura) → true; operador SEM vínculo de vendedor → false (falha fechado); com vendedor → confere `vendedor_ind`
 * (sem nenhuma indústria declarada = sem restrição; declarada = só as declaradas).
 * Passe `req` para o método do request valer: em escrita o interruptor não concede acesso.
 *
 * Extraído pra cá (2026-08-05, missão `price-tables`) — era a mesma checagem
 * inline (resolveVendedorScope + `SELECT 1 FROM vendedor_ind`) repetida 2x em
 * `products.controller.ts` (`getPriceTablesHandler`, `getPricesForOrderHandler`)
 * e volta a se repetir em quase toda rota GET de `price-tables`. 2ª ocorrência
 * = correção obrigatória ("código duplicado: helper em shared/ na 1ª
 * ocorrência", CLAUDE.md) — `products.controller.ts` foi atualizado pra
 * chamar esta função em vez de reescrever a query.
 */
export async function temAcessoIndustria(
  userId: number | undefined,
  role: string | undefined,
  industriaId: number,
  req?: RequestDeEscopo,
  /** F5 (pedido): a MESMA conexão/transação do chamador. Omitido = o pool global, como sempre foi. */
  leitor?: LeitorSql,
): Promise<boolean> {
  const opcoes = req ? opcoesDeEscopo(req) : {};
  const cx: LeitorSql = leitor ?? { query };
  const escopo = await escopoDeCarteira(userId, role, cx, opcoes);
  if (escopo.modo === "livre") return true;
  if (escopo.modo === "vazio") return false; // sem vínculo: falha fechado

  // LEITURA: vendedor_ind vazio = sem restrição. ESCRITA: exige indústria DECLARADA.
  const r = await cx.query(sqlIndustriaNaCarteira(opcoes.escrita === true), [
    escopo.venId,
    industriaId,
  ]);
  return r.rows.length > 0;
}

// ─── Escopo de CARTEIRA (quem vê quais clientes e quais pedidos) ─────────────
/**
 * Ponto ÚNICO de decisão da carteira (Hamilton, 2026-11-03; porta `getCarteiraAtiva` +
 * `getLinkedSellerId` do V1, `RepOne/backend/src/shared/permissions.ts`).
 *
 *   livre    → master/gerência OU interruptor da empresa desligado ("todos atendem todos").
 *   restrito → operador comum COM vínculo (`venId`): só a carteira e os pedidos dele.
 *   vazio    → operador comum SEM vínculo: carteira vazia (FALHA FECHADO — mudança aprovada
 *              em relação ao V1, que devolvia "sem filtro" e deixava o operador ver tudo).
 *
 * ⚠️ É só LEITURA. `resolveVendedorScope`/`isMaster` seguem sendo o que o `writeGuard` usa
 * para PERMITIR escrita: o interruptor da empresa nunca concede escrita (livre ≠ master).
 * `ven_cumpremetas='N'` (promotor) NÃO entra aqui de propósito.
 */
export type ModoCarteira = "livre" | "restrito" | "vazio";

export interface EscopoCarteira {
  modo: ModoCarteira;
  venId: number | null;
}

/** O mínimo que o escopo precisa de uma conexão — `db(req)` e o `query` do pool servem. */
export interface LeitorSql {
  query: (
    sql: string,
    params?: unknown[],
  ) => Promise<{ rows: Record<string, unknown>[] }>;
}

/**
 * `empresa_status.emp_carteira_por_vendedor` (emp_id = 1). SÓ `false` explícito desliga;
 * null/ausente/erro de leitura = ligado (comportamento legado, o mais restritivo).
 */
export async function carteiraPorVendedorAtiva(
  leitor: LeitorSql,
): Promise<boolean> {
  try {
    const r = await leitor.query(
      "SELECT emp_carteira_por_vendedor AS c FROM empresa_status WHERE emp_id = 1 LIMIT 1",
    );
    return r.rows[0]?.c !== false;
  } catch (e) {
    console.error(
      "❌ [scope] leitura do interruptor de carteira falhou (assume LIGADO):",
      e instanceof Error ? e.message : e,
    );
    return true;
  }
}

/**
 * Modificadores do escopo:
 *  - `pessoal` (D-11, IRIS "meus clientes"): a carteira é SEMPRE a do vendedor ligado ao próprio
 *    usuário — ignora o role E o interruptor da empresa. Sem vínculo = vazio.
 *  - `escrita`: o interruptor "todos atendem todos" vale só para LEITURA e nunca concede escrita;
 *    em escrita só master/gerência (ADMIN_ROLES) são livres, operador comum fica preso ao vínculo.
 */
export interface OpcoesEscopo {
  pessoal?: boolean;
  escrita?: boolean;
}

/** O que o escopo lê de um request (estrutural, para não importar o express aqui). */
export interface RequestDeEscopo {
  method?: string;
  escopoPessoal?: boolean;
  /** POST que só LÊ (ex.: prévia de PDF): o interruptor continua valendo. */
  escopoSomenteLeitura?: boolean;
  /**
   * ÚNICA forma de uma request ser "escrita administrativa": a rota/handler ADMINISTRATIVO a marca EXPLICITAMENTE
   * (`marcarEscopoAdministrativo`). O verbo HTTP sozinho NUNCA decide: POST de leitura (chat da IRIS, buscas,
   * relatórios) e request pessoal seguem a regra de LEITURA.
   */
  escopoAdministrativo?: boolean;
}

/** Marca a request como rota ADMINISTRATIVA de escrita (indústria, regiões em massa, produtos, tabelas de preço). */
export function marcarEscopoAdministrativo(req: object): void {
  (req as { escopoAdministrativo?: boolean }).escopoAdministrativo = true;
}

export function opcoesDeEscopo(req: RequestDeEscopo): OpcoesEscopo {
  const m = req.method?.toUpperCase();
  const metodoDeEscrita =
    m !== undefined && !["GET", "HEAD", "OPTIONS"].includes(m);
  return {
    pessoal: req.escopoPessoal === true,
    escrita:
      req.escopoAdministrativo === true &&
      req.escopoPessoal !== true &&
      metodoDeEscrita &&
      req.escopoSomenteLeitura !== true,
  };
}

export async function escopoDeCarteira(
  userId: number | undefined,
  role: string | undefined,
  leitor: LeitorSql = { query },
  opcoes: OpcoesEscopo = {},
): Promise<EscopoCarteira> {
  if (!opcoes.pessoal) {
    if (role && ADMIN_ROLES.has(role)) return { modo: "livre", venId: null };
    if (!opcoes.escrita && !(await carteiraPorVendedorAtiva(leitor))) {
      return { modo: "livre", venId: null };
    }
  }
  if (!userId) return { modo: "vazio", venId: null };

  const r = await leitor.query(
    "SELECT ven_codigo FROM vendedores WHERE ven_codusu = $1",
    [userId],
  );
  const venId = r.rows[0]?.ven_codigo;
  return typeof venId === "number" && Number.isFinite(venId)
    ? { modo: "restrito", venId }
    : { modo: "vazio", venId: null };
}

/**
 * Quem o escopo «livre» é, para fins de CACHE: `*` só para gestor (PAPEL do token), `*op` para o operador que ficou
 * livre porque o interruptor «todos atendem todos» está desligado. Mesma carteira, conteúdo diferente (meta, equipe —
 * `escopoDeTela().isMaster` é verdadeiro nos dois): chave compartilhada serviria a visão do gestor ao operador
 * (war game níveis-de-usuário F1-2, R1 #2). O aquecimento roda como `admin`, ou seja, na chave do gestor.
 */
export function quemDoEscopoNoCache(
  e: { modo: ModoCarteira; venId: number | null },
  role: string | undefined,
): string {
  if (e.modo === "livre") return role && ADMIN_ROLES.has(role) ? "*" : "*op";
  return e.modo === "restrito" ? String(e.venId) : "sem-vendedor";
}

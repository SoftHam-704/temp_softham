import type { NextFunction, Request, Response } from "express";
import { db } from "./db";
import {
  escopoDeCarteira,
  marcarEscopoAdministrativo,
  opcoesDeEscopo,
  type EscopoCarteira,
  type LeitorSql,
} from "./scope";

/**
 * Carteira no nível do REQUEST (clientes e pedidos). A decisão vive em
 * `escopoDeCarteira` (`shared/scope.ts`); aqui só moram os adaptadores que as rotas
 * reaproveitam, para não repetir a mesma checagem em cada handler.
 */

/**
 * Escopo de carteira do usuário do request, na conexão/tenant do request.
 *
 * Por padrão é ATENDIMENTO (clientes, pedidos, de-para): o interruptor "todos atendem todos" vale em
 * TODOS os métodos — com ele desligado qualquer operador lê e edita qualquer cliente (Hamilton). Só em
 * área ADMINISTRATIVA (`administrativo: true`: dados da indústria, regiões em massa, produtos/tabelas)
 * o interruptor nunca concede ESCRITA: POST/PUT/PATCH/DELETE ficam presos ao vínculo (master livre).
 */
export function escopoDoRequest(
  req: Request,
  opts: { administrativo?: boolean } = {},
): Promise<EscopoCarteira> {
  /* `administrativo: true` = este ponto de chamada É uma rota administrativa e a declara (marca a request).
     Sem isso o verbo não decide nada: POST de leitura e request pessoal usam a regra de LEITURA. */
  /* ⚠️ EFEITO COLATERAL DOCUMENTADO: `administrativo: true` MUTA o `req` (põe `escopoAdministrativo`), de propósito — a marca
     precisa valer para as chamadas seguintes da MESMA request (ex.: `sqlIndustriaNaCarteira(opcoesDeEscopo(req)…)` no porteiro).
     A marca só existe em rotas administrativas e morre com a request; não vaza entre requests. */
  if (opts.administrativo === true) marcarEscopoAdministrativo(req);
  const o = opcoesDeEscopo(req);
  return escopoDeCarteira(
    req.user?.userId,
    req.user?.role,
    db(req) as unknown as LeitorSql,
    o,
  );
}

/**
 * Escopo no formato que as telas de BI/CRM já consomem (`{ venId, isMaster }`), mas decidido pelo PONTO ÚNICO
 * (`escopoDoRequest`, que respeita o interruptor da empresa): livre → `isMaster` (inclusive operador com o
 * interruptor desligado); restrito → `venId`; vazio → `venId null` e não-master (o portão "sem vendedor" das telas).
 */
export async function escopoDeTela(
  req: Request,
): Promise<{ venId: number | null; isMaster: boolean }> {
  const e = await escopoDoRequest(req);
  return {
    venId: e.modo === "restrito" ? e.venId : null,
    isMaster: e.modo === "livre",
  };
}

/** O cliente existe E está na carteira de quem pede? (`vazio` nunca vê nada, sem tocar o banco.) */
export async function clienteNaCarteira(
  req: Request,
  cliId: number,
  escopo?: EscopoCarteira,
  /** F5 (pedido): a MESMA conexão/transação do chamador. Omitido = `db(req)`, como sempre foi. */
  leitor?: LeitorSql,
): Promise<boolean> {
  const e = escopo ?? (await escopoDoRequest(req));
  if (e.modo === "vazio") return false;
  const cx = leitor ?? (db(req) as unknown as LeitorSql);
  const r =
    e.modo === "livre"
      ? await cx.query(`SELECT 1 FROM clientes WHERE cli_codigo = $1`, [cliId])
      : await cx.query(
          `SELECT 1 FROM clientes WHERE cli_codigo = $1 AND cli_vendedor = $2`,
          [cliId, e.venId],
        );
  return r.rows.length > 0;
}

/**
 * `router.param("id", ...)` das rotas `/clients/:id/*`: fora da carteira OU inexistente =
 * 404 IDÊNTICO (não vaza existência). Id que não é inteiro = 400, igual para todos.
 */
export async function exigirClienteNaCarteira(
  req: Request,
  res: Response,
  next: NextFunction,
  id: string,
): Promise<void> {
  if (!/^\d+$/.test(id) || !Number.isSafeInteger(Number(id))) {
    res.status(400).json({ success: false, message: "Cliente inválido." });
    return;
  }
  try {
    if (!(await clienteNaCarteira(req, Number(id)))) {
      res
        .status(404)
        .json({ success: false, message: "Cliente não encontrado." });
      return;
    }
    next();
  } catch (error) {
    console.error(
      "❌ [carteira] checagem do cliente:",
      error instanceof Error ? error.message : error,
    );
    res
      .status(500)
      .json({ success: false, message: "Erro ao validar a carteira." });
  }
}

// `pedidos.ped_origem` não existe em todo tenant. Cache por schema: não paga o information_schema por request.
const pedOrigemCache = new Map<string, boolean>();

async function tenantTemPedOrigem(
  leitor: LeitorSql,
  schema?: string,
): Promise<boolean> {
  if (schema && pedOrigemCache.has(schema)) return pedOrigemCache.get(schema)!;
  try {
    const r = await leitor.query(
      `SELECT EXISTS (SELECT 1 FROM information_schema.columns
                       WHERE table_schema = current_schema()
                         AND table_name  = 'pedidos'
                         AND column_name = 'ped_origem') AS tem`,
    );
    const tem = r.rows[0]?.tem === true;
    if (schema) pedOrigemCache.set(schema, tem);
    return tem;
  } catch (e) {
    // Sem a coluna conhecida → regra base (ped_vendedor = ven_codigo): a mais estreita. Não cacheia o erro.
    console.error(
      "❌ [carteira] checagem de ped_origem falhou (usa a regra base):",
      e instanceof Error ? e.message : e,
    );
    return false;
  }
}

/** Só para teste: zera o cache de `ped_origem`. */
export function limparCachePedOrigem(): void {
  pedOrigemCache.clear();
}

/**
 * Cláusula (começa com ` AND `) que limita pedidos à AUTORIA do operador. Porta de
 * `pedidoAutoriaFilterSQL` do V1, PARAMETRIZADA (empurra em `params`).
 *   livre → ''   · vazio → ` AND FALSE` (nenhum pedido)   · restrito → autoria.
 *
 * ⚠️ `ped_vendedor` guarda o **ven_codigo** (norma da casa; é o que o pedido nativo
 * `ped_origem='WEB'` grava). MAS o histórico importado do SuasVendas gravou **ven_codusu**, e
 * os dois espaços de código COLIDEM (na RBO, ven_codigo 5 ≠ ven_codusu 5 — pessoas diferentes).
 * Por isso o resgate do histórico é amarrado a `ped_origem <> 'WEB'` e a norma, a `WEB`: aceitar
 * o codusu solto vazaria pedido do colega (medido na RBO: 2.662 pedidos de um vazando para outra).
 * Quando o campo for normalizado, o segundo termo sai. `ven_codusu` do operador = o `userId`
 * do token (o vínculo é justamente `vendedores.ven_codusu = userId`).
 */
export async function pedidoAutoriaClause(
  req: Request,
  params: unknown[],
  alias = "p",
  /** F5 (pedido): escopo já resolvido e a MESMA conexão/transação do chamador. Omitidos = como sempre foi. */
  na?: { escopo?: EscopoCarteira; leitor?: LeitorSql },
): Promise<string> {
  const escopo = na?.escopo ?? (await escopoDoRequest(req));
  if (escopo.modo === "livre") return "";
  if (escopo.modo === "vazio" || escopo.venId === null) return " AND FALSE";

  const col = alias ? `${alias}.` : "";
  const cod = escopo.venId;
  const usu = req.user?.userId;
  params.push(cod);
  const pCod = params.length;

  if (
    usu === undefined ||
    usu === cod ||
    !(await tenantTemPedOrigem(
      na?.leitor ?? (db(req) as unknown as LeitorSql),
      req.user?.schema,
    ))
  ) {
    return ` AND ${col}ped_vendedor = $${pCod}`;
  }
  params.push(usu);
  const pUsu = params.length;
  return (
    ` AND ((${col}ped_origem = 'WEB' AND ${col}ped_vendedor = $${pCod})` +
    ` OR (COALESCE(${col}ped_origem, '') <> 'WEB' AND ${col}ped_vendedor = $${pUsu}))`
  );
}

/** Versão de rota (depois do auth) da guarda de cliente, para param com outro nome (ex.: `:cli_codigo`). */
export function exigirClienteDoParam(nome: string) {
  return (req: Request, res: Response, next: NextFunction): Promise<void> =>
    exigirClienteNaCarteira(req, res, next, String(req.params[nome]));
}

/**
 * Cláusula (começa com ` AND `) que limita uma query à CARTEIRA de clientes do operador, sobre a
 * coluna `cli_vendedor` (`col`, ex.: `c.cli_vendedor`). livre → ''; vazio → ` AND FALSE`;
 * restrito → ` AND col = $n` (parametrizado). Usada por churn, sell-out, portfólio e vincular-regiões.
 */
export async function carteiraClienteClause(
  req: Request,
  params: unknown[],
  col: string,
  opts: { administrativo?: boolean } = {},
): Promise<string> {
  const escopo = await escopoDoRequest(req, opts);
  if (escopo.modo === "livre") return "";
  if (escopo.modo === "vazio" || escopo.venId === null) return " AND FALSE";
  params.push(escopo.venId);
  return ` AND ${col} = $${params.length}`;
}

/** `cli_vendedor` que nunca existe: roster de quem está SEM vínculo (smallint positivo na prática). */
export const ROSTER_SEM_VINCULO = -1;

/**
 * Roster como PARÂMETRO (`$n::int IS NULL OR cli_vendedor = $n`): livre → null (todos);
 * restrito → venId; vazio → `ROSTER_SEM_VINCULO` (casa com ninguém — resposta vazia, não erro).
 */
export function rosterDoEscopo(escopo: EscopoCarteira): number | null {
  if (escopo.modo === "livre") return null;
  return escopo.venId ?? ROSTER_SEM_VINCULO;
}

/**
 * Middleware de ROTEADOR administrativo (suppliers, price-tables, products): declara que as escritas daqui são
 * administrativas, para o interruptor "todos atendem todos" não abrir escrita. Leitura (GET) não é afetada.
 */
export function marcarRotaAdministrativa(
  req: Request,
  _res: Response,
  next: NextFunction,
): void {
  marcarEscopoAdministrativo(req);
  next();
}

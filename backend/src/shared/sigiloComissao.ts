import { NextFunction, Request, Response } from "express";
import { LEVEL, levelOf } from "./roles";

/**
 * SIGILO DA COMISSÃO (Hamilton, 2026-11-24, P4-d) — o % de comissão (`for_percom`,
 * `vin_percom`, `gru_percomiss`, `gru_usa_percomiss`, `ven_comissao`…) é do MASTER.
 * Para os demais (gerência, operador/REP) o campo NÃO EXISTE: não vai nulo, não vai 0 —
 * a chave some da resposta; e, se vier num POST/PUT, é IGNORADA (a chave sai do body antes
 * do handler, então o `montarSet` nunca a vê: «em branco preserva», nada é apagado).
 *
 * Por que MASTER (nível 3: admin/superadmin) e não `isMaster` do `scope.ts`: aquele
 * `isMaster` é «carteira inteira» e INCLUI a gerência (`manager`). A decisão diz MASTER —
 * a gerência não vê. (Se um dia a gerência entrar, é UMA linha aqui.)
 *
 * É um middleware de ROUTER (montado no topo, como o `writeGuard`): rota nova penduradas
 * no router nasce coberta, inclusive `SELECT *`. Defesa em profundidade: o front também
 * esconde o campo, mas o que vale é o servidor.
 */

/** Chave de objeto que carrega comissão (`*percom*`, `*comiss*`). */
export const CHAVE_COMISSAO = /percom|comiss/i;

/** Só o master vê/grava comissão. Lê o papel do JWT (sem ida ao banco). */
export function podeVerComissao(req: Request): boolean {
  const role = req.user?.role;
  return role === "master" || levelOf(role) >= LEVEL.MASTER;
}

function ehObjetoPuro(v: unknown): v is Record<string, unknown> {
  if (!v || typeof v !== "object") return false;
  const proto = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
}

/** Cópia profunda sem as chaves de comissão (objetos e listas). Não muta a entrada. */
export function semComissao<T>(valor: T): T {
  if (Array.isArray(valor)) return valor.map(semComissao) as unknown as T;
  if (ehObjetoPuro(valor)) {
    const saida: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(valor as Record<string, unknown>)) {
      if (CHAVE_COMISSAO.test(k)) continue;
      saida[k] = semComissao(v);
    }
    return saida as T;
  }
  return valor;
}

export function sigiloComissao(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  if (podeVerComissao(req)) {
    next();
    return;
  }

  // Entrada: chave de comissão no body é descartada (não apaga nada: o handler nem a vê).
  if (ehObjetoPuro(req.body)) req.body = semComissao(req.body);

  // Saída: toda resposta JSON deste router passa pelo filtro.
  const jsonOriginal = res.json.bind(res);
  res.json = ((corpo?: unknown) =>
    jsonOriginal(semComissao(corpo))) as typeof res.json;
  next();
}

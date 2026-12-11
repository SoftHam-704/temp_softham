/**
 * Peças comuns dos controllers do painel do BI (F2): schema do tenant, cache de 60 s com divisão de consultas em voo,
 * resposta de erro em linguagem de produto e o contrato `{ dadosReais, ok, ... }` herdado das server functions do repone-bi.
 * REGRA: o schema vem SEMPRE de `schemaAtual()`, a empresa do contexto (e o token tem de ser dela); nunca de corpo, query ou cabeçalho.
 */
import type { Request, Response } from "express";

import { schemaAtual } from "../../../config/tenant";
import { ErroDeConsulta, MSG_BI_INDISPONIVEL, SCHEMA_VALIDO, fonteConfigurada } from "./acesso";

export const MSG_SEM_FONTE = "A fonte de dados não está configurada neste servidor.";
export const MSG_INDISPONIVEL = "Não consegui consultar os dados agora. Tente de novo em instantes.";
export const MSG_DEGRADADA = "Alguns números não carregaram. Tente de novo em instantes.";
export const MSG_MUITOS = "Muitas consultas em pouco tempo. Espere um instante e tente de novo.";

export type Falha = { dadosReais: true; ok: false; erro: string };

/** O schema do tenant deste processo, ou `null` se a configuração/token não o autoriza (a rota responde 403). */
export function schemaDaRequisicao(req: Request): string | null {
  const s = schemaAtual();
  if (typeof s !== "string" || !SCHEMA_VALIDO.test(s)) return null;
  if (req.user?.schema !== s) return null;
  return s;
}

/** Identidade para limites de taxa: empresa + usuário (do token; nunca do pedido). */
export const quemE = (req: Request): { emp: string; sub: string } => ({
  emp: String(req.user?.cnpj ?? req.user?.empresaId ?? "0"),
  sub: String(req.user?.userId ?? "0"),
});

export const mensagemDe = (e: unknown): string =>
  e instanceof ErroDeConsulta && e.motivo !== "banco" && e.motivo !== "schema"
    ? e.message
    : MSG_INDISPONIVEL;

/** Erros que pedem status HTTP próprio: acesso recusado/sem configuração e fila cheia → 503. */
export function statusDoErro(e: unknown): number {
  return e instanceof ErroDeConsulta && (e.motivo === "config" || e.motivo === "limite") ? 503 : 200;
}

export function responderFalha(res: Response, e: unknown): void {
  const status = statusDoErro(e);
  const erro =
    e instanceof ErroDeConsulta && e.motivo === "config" ? MSG_BI_INDISPONIVEL : mensagemDe(e);
  res.status(status).json({ dadosReais: true, ok: false, erro } satisfies Falha);
}

/** Pré-condição de todo handler: tenant válido e fonte configurada. Devolve o schema ou já respondeu. */
export function prepararHandler(req: Request, res: Response): string | null {
  const schema = schemaDaRequisicao(req);
  if (!schema) {
    res.status(403).json({
      code: "TENANT_NAO_AUTORIZADO",
      message: "Este servidor atende uma única empresa; o seu acesso é de outra.",
    });
    return null;
  }
  if (!fonteConfigurada()) {
    res
      .status(503)
      .json({ dadosReais: true, ok: false, erro: MSG_BI_INDISPONIVEL } satisfies Falha);
    return null;
  }
  return schema;
}

// ---- cache de 60 s por (rota, schema, filtro) ----
const CACHE_MS = 60_000;
const TETO_DO_CACHE = 300;
const cache = new Map<string, { ate: number; valor: unknown }>();
const emVoo = new Map<string, Promise<unknown>>();

export const lerDoCache = <T>(chave: string): T | undefined => {
  const hit = cache.get(chave);
  return hit && hit.ate > Date.now() ? (hit.valor as T) : undefined;
};

/**
 * 60 s por chave; chamadas simultâneas iguais dividem a mesma consulta. O cache tem teto de entradas (RSS).
 * `guardar` (opcional): devolve falso para um resultado que NÃO deve ficar no cache (ex.: saiu incompleto por falha passageira).
 */
export async function lembrar<T>(
  chave: string,
  obter: () => Promise<T>,
  guardar: (valor: T) => boolean = () => true,
): Promise<T> {
  const hit = lerDoCache<T>(chave);
  if (hit !== undefined) return hit;
  let voo = emVoo.get(chave) as Promise<T> | undefined;
  if (!voo) {
    voo = obter().finally(() => emVoo.delete(chave));
    emVoo.set(chave, voo);
  }
  const valor = await voo;
  if (!guardar(valor)) return valor;
  if (cache.size >= TETO_DO_CACHE) cache.delete(cache.keys().next().value as string);
  cache.set(chave, { ate: Date.now() + CACHE_MS, valor });
  return valor;
}

/** Só para teste. */
export const zerarCacheDoPainel = (): void => {
  cache.clear();
  emVoo.clear();
};

/** Valida o corpo com o leitor do motor (que LANÇA no pedido malformado): erro vira 400 em linguagem de produto. */
export function lerPedido<T>(res: Response, ler: () => T): T | undefined {
  try {
    return ler();
  } catch {
    res.status(400).json({ dadosReais: true, ok: false, erro: "Pedido inválido." } satisfies Falha);
    return undefined;
  }
}

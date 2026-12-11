/**
 * Utilidades da API de integração `/api/v1` (RepOne V2 → outros sistemas, o primeiro é o Customers/PartsCRM).
 *
 * CONTRATO (decidido com o gerente do PartsCRM, 20/10/2026):
 *   · o CONSUMIDOR PUXA (pull); paginação por CURSOR opaco, ordem estável pela chave do registro — nunca offset;
 *   · cada registro leva `versao` (md5 do conteúdo exposto): NENHUMA tabela do RepOne tem data de alteração confiável
 *     (medido: só datas de cadastro; `cli_dataalt` é uma data, sem hora, e parou em 14/01/2026), então "o que mudou" se
 *     descobre comparando `versao`, não por `atualizado_desde`;
 *   · exclusão FÍSICA não deixa rastro numa lista: por isso existe a reconciliação (contagem + hash por mês) em /pedidos;
 *   · nada de senha, comissão, cotação ou dado financeiro sai por aqui.
 *   · SÓ o V2 é fonte: o V1 será descontinuado em 31/12/2026 e fica fora desta API (decisão do Hamilton, 20/10).
 */
import { Request, Response, NextFunction } from "express";
import { createHash, timingSafeEqual } from "node:crypto";

export const CONTRATO = "repone-api-v1";
export const LIMITE_PADRAO = 500;
export const LIMITE_MAXIMO = 1000;

/** Erro de contrato (4xx) com um `code` estável que o consumidor pode tratar. */
export class ErroDeApi extends Error {
  constructor(
    message: string,
    public status = 400,
    public code = "PEDIDO_INVALIDO",
  ) {
    super(message);
  }
}

/* ── autenticação por chave de serviço ─────────────────────────────────────────
   `INTEGRACAO_CHAVES` = JSON {"<nome do consumidor>": "<sha256 hex da chave>"}. Só o HASH fica no ambiente: quem lê o .env não
   consegue usar a chave. Sem a variável, a API está DESLIGADA (503) — nunca aberta por esquecimento. */
export interface Consumidor {
  nome: string;
}
declare global {
  namespace Express {
    interface Request {
      consumidor?: Consumidor;
    }
  }
}

export const sha256 = (s: string): string =>
  createHash("sha256").update(s).digest("hex");

function chavesConfiguradas(): Array<{ nome: string; hash: Buffer }> {
  const bruto = process.env.INTEGRACAO_CHAVES;
  if (!bruto) return [];
  try {
    const j = JSON.parse(bruto) as Record<string, unknown>;
    return Object.entries(j)
      .filter(
        ([, h]) => typeof h === "string" && /^[0-9a-f]{64}$/i.test(h as string),
      )
      .map(([nome, h]) => ({ nome, hash: Buffer.from(h as string, "hex") }));
  } catch {
    return [];
  }
}

export function autenticarConsumidor(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  const chaves = chavesConfiguradas();
  if (chaves.length === 0) {
    res.status(503).json({
      success: false,
      code: "INTEGRACAO_DESLIGADA",
      message: "A API de integração não está configurada.",
    });
    return;
  }
  const m = /^Bearer\s+(.+)$/i.exec(req.headers.authorization ?? "");
  if (m) {
    const dado = Buffer.from(sha256(m[1].trim()), "hex");
    for (const c of chaves) {
      if (dado.length === c.hash.length && timingSafeEqual(dado, c.hash)) {
        req.consumidor = { nome: c.nome };
        next();
        return;
      }
    }
  }
  res.status(401).json({
    success: false,
    code: "CHAVE_INVALIDA",
    message: "Chave de integração ausente ou inválida.",
  });
}

/* ── cursor opaco ──────────────────────────────────────────────────────────── */
export function codificarCursor(chave: unknown[]): string {
  return Buffer.from(JSON.stringify(chave), "utf8").toString("base64url");
}

export function decodificarCursor(
  c: unknown,
  tamanho: number,
): Array<string | number> | null {
  if (c === undefined || c === null || c === "") return null;
  try {
    const j = JSON.parse(Buffer.from(String(c), "base64url").toString("utf8"));
    if (
      Array.isArray(j) &&
      j.length === tamanho &&
      j.every((x) => typeof x === "string" || typeof x === "number")
    )
      return j;
  } catch {
    /* cai no erro abaixo */
  }
  throw new ErroDeApi(
    "Cursor inválido. Use o `proximo_cursor` devolvido pela resposta anterior.",
    400,
    "CURSOR_INVALIDO",
  );
}

export function lerLimite(v: unknown): number {
  if (v === undefined || v === "") return LIMITE_PADRAO;
  const n = Number(v);
  if (!Number.isInteger(n) || n < 1)
    throw new ErroDeApi("`limit` deve ser um inteiro positivo.");
  return Math.min(n, LIMITE_MAXIMO);
}

export function lerInteiro(v: unknown, nome: string): number | null {
  if (v === undefined || v === "") return null;
  const n = Number(v);
  if (!Number.isSafeInteger(n) || n < 0)
    throw new ErroDeApi(`\`${nome}\` deve ser um inteiro.`);
  return n;
}

export function lerData(v: unknown, nome: string): string | null {
  if (v === undefined || v === "") return null;
  const s = String(v);
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(s) ||
    new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) !== s
  )
    throw new ErroDeApi(`\`${nome}\` deve ser uma data AAAA-MM-DD.`);
  return s;
}

/** O envelope de toda lista paginada. Pede-se `limit + 1` ao banco para saber se há mais sem um COUNT. */
export function envelope<T>(
  linhas: T[],
  limit: number,
  chaveDe: (l: T) => unknown[],
): {
  data: T[];
  proximo_cursor: string | null;
  tem_mais: boolean;
  gerado_em: string;
  contrato: string;
} {
  const tem = linhas.length > limit;
  const pagina = tem ? linhas.slice(0, limit) : linhas;
  return {
    data: pagina,
    proximo_cursor:
      tem && pagina.length > 0
        ? codificarCursor(chaveDe(pagina[pagina.length - 1]))
        : null,
    tem_mais: tem,
    gerado_em: new Date().toISOString(),
    contrato: CONTRATO,
  };
}

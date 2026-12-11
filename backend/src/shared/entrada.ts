/**
 * Validação CENTRAL de parâmetro de query/rota que vira bind no Postgres (E2E de 03/11/2026: `?limit=-1`, `?page=-5`,
 * `?industria=abc`, `?dataInicio=abc`, `?cli_codigo=<numero enorme>` davam 500 com erro cru do banco).
 * Quem valida é a aplicação, em PT-BR, devolvendo 400 — o banco é a última linha, não a primeira.
 * Entrada VÁLIDA nunca muda de comportamento.
 */

/** Erro de entrada do cliente: o handler responde 400 com `message`. */
export class ErroDeEntrada extends Error {
  readonly status = 400;
}

const INT4_MAX = 2_147_483_647;

/** Inteiro decimal puro (sem sinal, ponto, expoente) que cabe num `integer` do Postgres; senão ErroDeEntrada. */
export function inteiroPositivo(valor: unknown, nome: string): number {
  const s = typeof valor === "string" ? valor.trim() : String(valor);
  if (!/^\d{1,10}$/.test(s) || Number(s) > INT4_MAX)
    throw new ErroDeEntrada(`"${nome}" deve ser um número inteiro positivo.`);
  return Number(s);
}

/** Como `inteiroPositivo`, com mínimo e máximo; `padrao` quando ausente/vazio. */
export function inteiroEntre(
  valor: unknown,
  nome: string,
  min: number,
  max: number,
  padrao: number,
): number {
  if (valor === undefined || valor === null || valor === "") return padrao;
  const n = inteiroPositivo(valor, nome);
  if (n < min || n > max)
    throw new ErroDeEntrada(`"${nome}" deve estar entre ${min} e ${max}.`);
  return n;
}

/** Data `AAAA-MM-DD` existente de verdade (rejeita 2026-02-31); ausente/vazia = undefined. */
export function dataOpcional(valor: unknown, nome: string): string | undefined {
  if (valor === undefined || valor === null || valor === "") return undefined;
  const s = String(valor);
  /* F7: `2026-13-45` faz `toISOString()` LANÇAR RangeError (virava 500); data impossível é entrada inválida (400). */
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(s) ||
    Number.isNaN(new Date(`${s}T00:00:00Z`).getTime()) ||
    new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) !== s
  )
    throw new ErroDeEntrada(
      `"${nome}" deve ser uma data no formato AAAA-MM-DD.`,
    );
  return s;
}

/** Responde 400 (PT-BR) se `e` é ErroDeEntrada; devolve true quando tratou. */
export function responderErroDeEntrada(
  res: { status(c: number): { json(b: unknown): unknown } },
  e: unknown,
): boolean {
  if (!(e instanceof ErroDeEntrada)) return false;
  res.status(400).json({ success: false, message: e.message });
  return true;
}

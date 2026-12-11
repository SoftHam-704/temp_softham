/**
 * Auxiliares de validação compartilhados pelos validadores da fronteira IRIS.
 *
 * Nasceram privados em `index.ts` (o validador do protocolo antigo) e foram
 * movidos para cá quando o `blocos_v1` passou a precisar das mesmas regras: duas
 * cópias da regra de texto seguro divergiriam com o tempo, e é justamente essa
 * regra que barra markup executável. Nada aqui registra payload — todas as
 * funções devolvem booleano ou o próprio valor estreitado.
 */

/** Objeto simples: não nulo, não array. */
export function isRecord(input: unknown): input is Record<string, unknown> {
  return typeof input === "object" && input !== null && !Array.isArray(input);
}

/** Objeto com exatamente estas chaves — nem uma a mais, nem uma a menos. */
export function isExactRecord(input: unknown, keys: readonly string[]): input is Record<string, unknown> {
  return isRecord(input) && Object.keys(input).length === keys.length && hasOnlyKeys(input, keys);
}

/** Nenhuma chave fora da lista. Não exige que todas estejam presentes. */
export function hasOnlyKeys(input: Record<string, unknown>, keys: readonly string[]): boolean {
  return Object.keys(input).every((key) => keys.includes(key));
}

export function isDefined<T>(value: T | undefined): value is T {
  return value !== undefined;
}

export function isStringIn<T extends string>(value: unknown, values: ReadonlySet<T>): value is T {
  return typeof value === "string" && values.has(value as T);
}

/** Texto não vazio, de tamanho limitado e sem markup executável. */
export function isSafeText(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= 4_096 && !containsExecutableMarkup(value);
}

export function isSafeContentText(value: unknown): value is string {
  return isSafeText(value);
}

export function isOptionalSafeText(value: unknown): boolean {
  return value === undefined || isSafeText(value);
}

export function isOptionalSafeContentText(value: unknown): boolean {
  return value === undefined || isSafeContentText(value);
}

export function isPositiveInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

/** ISO-8601 em UTC (`...Z`), com segundos e fração opcional de até 3 dígitos. */
export function isIsoDate(value: unknown): value is string {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(value) && !Number.isNaN(Date.parse(value));
}

export function isOptionalIsoDate(value: unknown): boolean {
  return value === undefined || isIsoDate(value);
}

/** Data civil `AAAA-MM-DD`, sem hora e sem fuso. */
export function isCalendarDate(value: unknown): value is string {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value));
}

export function isRisk(value: unknown): value is "low" | "medium" | "high" {
  return value === "low" || value === "medium" || value === "high";
}

export function isNoticeTone(value: unknown): value is "info" | "success" | "warning" | "danger" {
  return value === "info" || value === "success" || value === "warning" || value === "danger";
}

export function isConfidence(value: unknown): value is "low" | "medium" | "high" {
  return isRisk(value);
}

export function isSafeExternalUrl(value: unknown): value is string {
  if (!isSafeText(value)) return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:";
  } catch {
    return false;
  }
}

// Crase tripla NAO entra aqui: cerca de codigo e formatacao, nao markup executavel, e a IRIS
// explica consulta -- as vezes mostrando SQL ou JSON. Bloquea-la reprovava a resposta inteira.
// Achado do Curador do Corpus em 2026-08-07 ao ler o pacote para registrar PADRAO-validacao-de-fronteira.
// A protecao real continua: tag HTML e esquema de URI executavel.
export function containsExecutableMarkup(value: string): boolean {
  return /<\/?[a-z][^>]*>|<\/?[A-Z][^>]*>|\b(?:javascript|vbscript|data)\s*:/i.test(value);
}

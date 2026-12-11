/**
 * O carimbo "atualizado em" dos resumos — PURO, sem I/O. O `scripts/refresh-resumos-bi.mjs` grava no COMMENT de cada
 * tabela de resumo `bi_refresh=<ISO-8601 UTC>;linhas=<n>`. Aqui só se lê esse texto, com formato ESTRITO: o que não bater
 * é "sem carimbo" (nunca se inventa horário). A leitura no banco está em `carimbo.server.ts`.
 */
import { SCHEMA_VALIDO } from "./sql";

/** Resumos que o script carimba, na ordem do refresh. Lista branca: o nome entra no SQL como literal. */
export const RESUMOS_CARIMBADOS = ["mv_vendas_pedido", "mv_vendas_pedido_grupo"] as const;
export type ResumoCarimbado = (typeof RESUMOS_CARIMBADOS)[number];

/**
 * Quando o resumo passa deste tempo sem refresh, o cabeçalho avisa em âmbar. PROVISÓRIO: 60 min é o dobro de uma
 * cadência horária de refresh (o agendamento ainda não está ligado, DEPLOY-BI.md 6.3); revisar quando a cadência real
 * existir e houver medida de quanto o refresh demora.
 */
export const LIMITE_DE_ATRASO_MIN = 60;

export interface Carimbo {
  /** ISO-8601 UTC normalizado (`2026-10-26T14:35:00.000Z`). */
  quando: string;
  linhas: number;
}

/** Lê `bi_refresh=<ISO UTC>;linhas=<n>`. Formato inválido, data que não existe ou texto ausente = `null`. */
export function lerCarimbo(comentario: unknown): Carimbo | null {
  if (typeof comentario !== "string") return null;
  const m = /^bi_refresh=(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z);linhas=(\d{1,12})$/.exec(
    comentario,
  );
  if (!m) return null;
  const t = new Date(m[1]!);
  // `new Date` aceita 2026-02-31 rolando para março: só vale se o ISO volta idêntico
  if (Number.isNaN(t.getTime()) || t.toISOString().replace(".000Z", "Z") !== m[1]) return null;
  return { quando: t.toISOString(), linhas: Number(m[2]) };
}

/**
 * O carimbo do tenant a partir dos comentários dos resumos (o que o script gravou em cada um). Vale o MAIS ANTIGO dos
 * válidos: os números só refletem o momento em que TODOS os resumos usados estavam prontos. Nenhum válido = `null`.
 */
export function carimboDoTenant(comentarios: unknown[]): Carimbo | null {
  const validos = comentarios.map(lerCarimbo).filter((c): c is Carimbo => c !== null);
  if (validos.length === 0) return null;
  return validos.reduce((a, b) => (Date.parse(b.quando) < Date.parse(a.quando) ? b : a));
}

/** Minutos inteiros desde o carimbo (não negativo: relógio adiantado não vira idade negativa). */
export function idadeEmMin(quandoIso: string, agoraMs: number): number {
  return Math.max(0, Math.floor((agoraMs - Date.parse(quandoIso)) / 60_000));
}

export const estaAtrasado = (idadeMin: number | undefined): boolean =>
  idadeMin !== undefined && idadeMin > LIMITE_DE_ATRASO_MIN;

/** SQL do comentário de UM resumo. O schema só passa pela lista branca; o nome do resumo é literal da lista fixa. */
export function consultaCarimbo(schema: string, resumo: ResumoCarimbado): { sql: string } {
  if (typeof schema !== "string" || !SCHEMA_VALIDO.test(schema)) throw new Error("schema inválido");
  if (!RESUMOS_CARIMBADOS.includes(resumo)) throw new Error("resumo desconhecido");
  return {
    sql: `select obj_description(to_regclass('"${schema}".${resumo}'), 'pg_class') as c`,
  };
}

const dois = (n: number) => String(n).padStart(2, "0");

/** Textos do cabeçalho, no horário LOCAL de quem chama (o navegador). */
export function textosDoCarimbo(
  atualizadoEm: string,
  idadeMin: number | undefined,
): { data: string; hora: string; completo: string; atraso: string | null } | null {
  const t = new Date(atualizadoEm);
  if (Number.isNaN(t.getTime())) return null;
  const data = `${dois(t.getDate())}/${dois(t.getMonth() + 1)}`;
  const hora = `${dois(t.getHours())}:${dois(t.getMinutes())}`;
  const atraso = estaAtrasado(idadeMin)
    ? idadeMin! < 72 * 60
      ? `há ${Math.floor(idadeMin! / 60)} h`
      : `há ${Math.floor(idadeMin! / 1440)} d`
    : null;
  return { data, hora, completo: `${data}/${t.getFullYear()} ${hora}`, atraso };
}

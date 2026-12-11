/**
 * PORTA SOMBRA — Fase 1: a VARREDURA que bloqueia o envio.
 *
 * Roda sobre o corpo FINAL — o JSON que sairia — depois do mascarador. Se
 * sobrar qualquer coisa com cara de documento ou contato, o resultado é
 * "sujo" e o chamador NÃO envia (`bloqueado_doc`, zero envio).
 *
 * ── POR QUE ESTE ARQUIVO NÃO USA OS PADRÕES DO MASCARADOR ────────────────────
 * O modo de falha que o plano nomeia: uma varredura que reutiliza o padrão do
 * mascarador NUNCA discorda dele — e o que ela "confere" é o próprio
 * espelho. Aqui o algoritmo é OUTRO, de propósito:
 *   · mascarador: alternância de padrões por TIPO (CNPJ, CPF, telefone…);
 *   · varredura : acha CORRIDAS de caracteres de número e CONTA DÍGITOS.
 * Uma corrida com 7 ou mais dígitos é suspeita, seja qual for o formato —
 * inclusive formatos que ninguém previu. Só o que a regra de negócio usa
 * escapa: data, par de anos, milhar com ponto ("1.234.567") — mesma lista de
 * "o que fica" do mascarador, escrita aqui à parte.
 *
 * Um teste estático trava a independência: este arquivo não importa o
 * mascarador.
 *
 * ── O QUE A VARREDURA DEVOLVE ────────────────────────────────────────────────
 * Contagens por tipo, NUNCA o trecho achado: o resultado vai a log e a
 * relatório, e um log com o documento que era para ser barrado é o vazamento
 * que esta peça existe para impedir.
 */

export type TipoDeAchado = "digitos" | "email";

export interface ResultadoDaVarredura {
  readonly limpo: boolean;
  readonly achados: Readonly<Record<TipoDeAchado, number>>;
}

/** Uma corrida começa em dígito; um espaço só continua a corrida se o que
 *  vem depois ainda é número — "11 98765-4321" é UMA corrida, "pedido 12 e 34"
 *  são duas. */
const CORRIDA = /\d(?:[\d.\-–—\/()+]| (?=[\d(+]))*/g;

const LIMITE_DE_DIGITOS = 7;

/** Datas que o REP escreve e que a regra de negócio usa — tiradas de DENTRO da corrida antes
 *  de contar dígitos ("12/03/2026 1234" são uma data e um número de pedido, não 12 dígitos). */
const DATAS = /\d{1,2}[/.\-]\d{1,2}[/.\-]\d{2}(?:\d{2})?|\d{4}-\d{2}-\d{2}|\d{1,2}[/.\-]\d{1,2} (?:19|20)\d{2}/g;

function soDigitos(s: string): number {
  return s.replace(/\D/g, "").length;
}

/** As corridas que a regra de negócio usa e que, portanto, não são documento. */
function ehPermitida(corrida: string): boolean {
  const c = corrida.replace(/[.\-\/( +]+$/, "");
  // data dd/mm/aaaa, dd.mm.aa, dd-mm-aaaa
  if (/^\d{1,2}[/.\-]\d{1,2}[/.\-]\d{2}(?:\d{2})?$/.test(c)) return true;
  // data ISO aaaa-mm-dd
  if (/^\d{4}-\d{2}-\d{2}$/.test(c)) return true;
  // milhar com ponto: valor em reais escrito por extenso ("1.234.567")
  if (/^\d{1,3}(?:\.\d{3})+$/.test(c)) return true;
  // só anos, separados por espaço, hífen ou barra ("2025-2026", "2024 2025")
  const grupos = c.split(/[\s\-–/]+/).filter(Boolean);
  return grupos.length > 0 && grupos.every((g) => /^(?:19|20)\d{2}$/.test(g));
}

export function varrerDocumento(corpo: string): ResultadoDaVarredura {
  let digitos = 0;
  for (const m of corpo.matchAll(CORRIDA)) {
    if (soDigitos(m[0]) < LIMITE_DE_DIGITOS || ehPermitida(m[0])) continue;
    const resto = m[0].replace(DATAS, " ");
    if (soDigitos(resto) >= LIMITE_DE_DIGITOS && !ehPermitida(resto.trim())) digitos++;
  }
  // e-mail: um "@" com algo colado dos dois lados e um ponto depois
  const email = (corpo.match(/\S+@\S+\.\S+/g) ?? []).length;
  return {
    limpo: digitos === 0 && email === 0,
    achados: { digitos, email },
  };
}

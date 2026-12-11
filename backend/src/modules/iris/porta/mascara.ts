/**
 * PORTA SOMBRA — Fase 1: o mascarador de DOCUMENTOS e CONTATOS.
 * (`T:\IRIS Global\estudos\war-game-jev-porta-da-iris\`, WAR-GAME.md §8, Fase 1.)
 *
 * Decisão D-01 (Hamilton, 2026-09-29): a pergunta do REP vai ao Jev COM os
 * nomes. O que NÃO sai de casa é documento e contato — CNPJ, CPF, telefone,
 * e-mail, CEP, chave de NF-e e qualquer sequência longa de dígitos.
 *
 * Puro: sem banco, sem rede, sem I/O. Nomes de cliente, indústria e pessoa
 * PASSAM (é a decisão; o resíduo aceito está no ledger).
 *
 * ── COMO É FEITO, e por que assim ────────────────────────────────────────────
 * UMA passada, uma alternância de padrões, e a ordem da alternância é a
 * prioridade. Em sequência (um `replace` por tipo) o marcador de um tipo
 * viraria insumo do seguinte, e a data "12/03/2026" seria comida pelo padrão
 * de telefone antes de alguém decidir que ela FICA.
 *
 * O que FICA (a regra de negócio usa): data, par de anos ("2025-2026"), e
 * qualquer número de 1 a 6 dígitos (pedido, SKU, quantidade, valor). Os
 * "guardados" entram PRIMEIRO na alternância e devolvem o texto como estava.
 *
 * Os limites de dígito são `(?<!\d)` / `(?!\d)`, NÃO `\b`: a grafia "colada ao
 * texto" ("cnpj12345678000190", "tel11987654321") não tem `\b` entre a letra e
 * o dígito, e um `\b` aqui deixaria o documento passar justamente quando o REP
 * digita sem espaço.
 *
 * ⚠️ QUEM CONFERE ESTE ARQUIVO É OUTRO: `varreDocumento.ts`, com um algoritmo
 * INDEPENDENTE (conta dígitos por corrida, não usa estes padrões). Se os dois
 * usassem a mesma regra, a varredura nunca discordaria — e uma varredura que
 * nunca discorda não confere nada.
 */

export type TipoDeMascara = "DOC" | "TEL" | "EMAIL" | "NUM";

export interface ResultadoDaMascara {
  readonly texto: string;
  readonly n_mascaras: number;
  /** Tipos que apareceram, sem repetição, em ordem alfabética. */
  readonly tipos: readonly TipoDeMascara[];
}

const ANO = "(?:19|20)\\d{2}";

/** Cada padrão é um grupo NOMEADO; `guardado` devolve o trecho intocado. */
const PADROES: readonly { grupo: string; fonte: string; tipo?: TipoDeMascara; minDigitos?: number }[] = [
  /* ── o que FICA (primeiro: ganha a disputa na mesma posição) ── */
  { grupo: "guardaData", fonte: "(?<!\\d)\\d{1,2}[/.\\-]\\d{1,2}[/.\\-](?:19|20)?\\d{2}(?!\\d)" },
  { grupo: "guardaIso", fonte: `(?<!\\d)${ANO}-\\d{2}-\\d{2}(?!\\d)` },
  /* "10/09 2026": dia/mês e o ano separado por espaço (o REP escreve assim). */
  { grupo: "guardaDiaMesAno", fonte: `(?<!\\d)\\d{1,2}[/.\\-]\\d{1,2}\\s+${ANO}(?!\\d)` },
  { grupo: "guardaAnos", fonte: `(?<!\\d)${ANO}(?:\\s*[-–/]\\s*|\\s+)${ANO}(?!\\d)` },

  /* ── o que SAI ── */
  { grupo: "email", tipo: "EMAIL", fonte: "[A-Za-z0-9._%+\\-]+@[A-Za-z0-9\\-]+(?:\\.[A-Za-z0-9\\-]+)+" },
  /* chave de NF-e: 44 dígitos, contíguos ou em 11 grupos de 4 */
  { grupo: "nfe", tipo: "DOC", fonte: "(?<!\\d)(?:\\d{4}\\s?){10}\\d{4}(?!\\d)" },
  /* CNPJ e CPF, com e sem pontuação (a forma sem pontuação são 14 e 11 dígitos) */
  { grupo: "cnpj", tipo: "DOC", fonte: "(?<!\\d)\\d{2}[.\\s]?\\d{3}[.\\s]?\\d{3}[/\\s]?\\d{4}[-\\s]?\\d{2}(?!\\d)" },
  { grupo: "cpf", tipo: "DOC", fonte: "(?<!\\d)\\d{3}[.\\s]?\\d{3}[.\\s]?\\d{3}[-\\s]?\\d{2}(?!\\d)" },
  /* telefone: com +55; com DDD entre parênteses; com DDD separado; sem DDD */
  { grupo: "tel55", tipo: "TEL", fonte: "(?<!\\d)\\+55[\\s.\\-–—]?\\(?\\d{2}\\)?[\\s.\\-–—]?9?\\d{4}[\\s.\\-–—]?\\d{4}(?!\\d)" },
  { grupo: "telParen", tipo: "TEL", fonte: "(?<!\\d)\\(\\d{2}\\)\\s?9?\\d{4}[\\s.\\-–—]?\\d{4}(?!\\d)" },
  { grupo: "telDdd", tipo: "TEL", fonte: "(?<!\\d)\\d{2}[\\s.\\-–—]9?\\d{4}[\\s.\\-–—]?\\d{4}(?!\\d)" },
  { grupo: "telLocal", tipo: "TEL", fonte: "(?<!\\d)9?\\d{4}[\\s\\-–—]\\d{4}(?!\\d)" },
  /* 0800/0300/0500/0900 — número de serviço, também é contato */
  { grupo: "tel0800", tipo: "TEL", fonte: "(?<!\\d)0[3589]00[\\s.\\-–—]?\\d{3}[\\s.\\-–—]?\\d{4}(?!\\d)" },
  /* CEP com hífen, com ou sem o ponto do milhar ("01310-100", "01.310-100") */
  { grupo: "cep", tipo: "NUM", fonte: "(?<!\\d)(?:\\d{5}|\\d{2}\\.\\d{3})-\\d{3}(?!\\d)" },
  /* o resto: qualquer corrida de 7 ou mais dígitos */
  { grupo: "longo", tipo: "NUM", fonte: "(?<!\\d)\\d{7,}(?!\\d)" },
  /* Grupos de dígitos separados por espaço ou hífen ("123 456 789", "12-34-56-78"):
     UMA corrida só se o TOTAL chega a 7 dígitos. Fica por último — CNPJ, CPF, telefone
     e as datas já tiveram a vez. Antes disto a varredura bloqueava a pergunta INTEIRA
     sem o mascarador ter tocado em nada (auditoria da F5, achado 3). */
  { grupo: "agrupado", tipo: "NUM", minDigitos: 7, fonte: "(?<!\\d)\\d+(?:[ \\-]\\d+){2,}(?!\\d)" },
];

const REGEX = new RegExp(
  PADROES.map((p) => `(?<${p.grupo}>${p.fonte})`).join("|"),
  "g",
);

const TIPO_POR_GRUPO = new Map(
  PADROES.filter((p) => p.tipo).map((p) => [p.grupo, p.tipo as TipoDeMascara]),
);
const MIN_DIGITOS = new Map(PADROES.filter((p) => p.minDigitos).map((p) => [p.grupo, p.minDigitos as number]));

export function mascararDocumentos(entrada: string): ResultadoDaMascara {
  let n = 0;
  const tipos = new Set<TipoDeMascara>();
  const texto = entrada.replace(REGEX, (achado, ...resto) => {
    const grupos = resto[resto.length - 1] as Record<string, string | undefined>;
    for (const [grupo, tipo] of TIPO_POR_GRUPO) {
      if (grupos[grupo] !== undefined) {
        const min = MIN_DIGITOS.get(grupo);
        if (min !== undefined && achado.replace(/\D/g, "").length < min) return achado; // poucos dígitos: não é documento
        n++;
        tipos.add(tipo);
        return `<${tipo}>`;
      }
    }
    return achado; // um "guardado": data, ISO, par de anos
  });
  return { texto, n_mascaras: n, tipos: [...tipos].sort() };
}

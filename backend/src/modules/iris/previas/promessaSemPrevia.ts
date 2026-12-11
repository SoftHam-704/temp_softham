/**
 * GUARDA DA PROMESSA SEM PRÉVIA (06/12/2026, achada no primeiro uso real do botão em produção).
 *
 * O modelo pode escrever «confira o cartão e clique no botão de confirmação» SEM ter chamado a ferramenta que cria a
 * prévia (`toolCalls: 0` no log). O texto promete um cartão que não existe: o REP procura o botão e não acha, ou pior,
 * confia em dados que o modelo só repetiu da conversa anterior. O servidor sabe a verdade (quantas prévias o turno
 * criou), então ele desmente a promessa em vez de calar.
 *
 * Só vale quando o cartão está ATIVO no turno (interruptor ligado e cliente que desenha o cartão). Sem cartão, a
 * confirmação por texto segue como sempre. Frases de INSTRUÇÃO sobre o cartão/botão (imperativo, ou «preparei a prévia»);
 * falar de «prévia» em geral não dispara, para não acusar quem só perguntou o que é.
 */

const PROMESSAS: readonly RegExp[] = [
  /\b(clique|clicar|clica|toque|use|usar|aperte)\b[^.\n]{0,25}\bbot[aã]o\b/i,
  /\bbot[aã]o\s+de\s+confirma[cç][aã]o\b/i,
  /\bconfirm[ea]\b[^.\n]{0,30}\b(cart[aã]o|bot[aã]o)\b/i,
  /\b(veja|vej[ao]|confira|conferir|verifique|verificar|revise)\b[^.\n]{0,40}\bcart[aã]o\b/i,
  /\b(preparei|montei|gerei|criei)\b[^.\n]{0,40}\bpr[eé]via\b/i,
  /\bpr[eé]via\b[^.\n]{0,30}\b(preparada|pronta|montada|gerada|criada)\b/i,
];

export const AVISO_PROMESSA_SEM_PREVIA =
  "\n\n⚠️ Atenção: não consegui preparar a prévia desta alteração, então não há cartão nem botão para confirmar e nada foi gravado. Os dados acima não vieram de uma consulta nova. Peça de novo informando o código do item e a indústria.";

/** `true` quando o texto promete cartão/botão e o turno não criou nenhuma prévia. */
export function promessaSemPrevia(
  texto: string,
  previasCriadas: number,
): boolean {
  if (previasCriadas > 0) return false;
  return PROMESSAS.some((r) => r.test(texto));
}

/**
 * Telefone do cliente para os botões "Ligar" e "WhatsApp" — PURO, sem I/O.
 *  - Ligar usa `cli_fone1`; WhatsApp usa `cli_fone3` (decisão de Hamilton, 27/10/2026), SEM fallback de um para o outro.
 *  - Só o que passa na validação vira link: 10 a 13 dígitos; 10/11 recebem o prefixo 55; 12/13 só valem se já começam com 55.
 *  - O número normalizado (só dígitos, com 55) é a ÚNICA forma que sai do servidor para a linha; o texto do cartão nunca o mostra.
 */

/** O que a lista leva por cliente: o número normalizado (dígitos com 55) ou null = sem número válido. */
export interface ContatoDoCliente {
  ligar: string | null;
  whats: string | null;
}

/** Resultado da leitura em lote: os contatos por id de cliente, ou "indisponível" (tenant sem a view / sem acesso / falha). */
export type LeituraDeContato =
  { estado: "ok"; porId: Record<number, ContatoDoCliente> } | { estado: "indisponivel" };

/** Mensagem pré-preenchida do WhatsApp: curta, neutra, sem valor e sem a palavra proibida (a casa fala em VENDAS). */
export const MENSAGEM_WHATSAPP =
  "Olá! Faz um tempo que não nos falamos. Posso ajudar com algum pedido?";

const MIN_DIGITOS = 10;
const MAX_DIGITOS = 13;

/**
 * Normaliza um telefone digitado em qualquer formato para "55" + DDD + número, ou null se não serve.
 * Aceita texto com máscara (`(35) 99999999`) ou as colunas `*_digitos` do banco. DDD começando em 0 é recusado (não se adivinha).
 */
export function normalizarTelefone(bruto: unknown): string | null {
  if (typeof bruto !== "string" && typeof bruto !== "number") return null;
  const d = String(bruto).replace(/\D/g, "");
  if (d.length < MIN_DIGITOS || d.length > MAX_DIGITOS) return null;
  let nacional: string;
  if (d.length <= 11) nacional = d;
  else if (d.startsWith("55")) nacional = d.slice(2);
  else return null;
  if (nacional.length < 10 || nacional.length > 11) return null;
  if (nacional.startsWith("0")) return null;
  return `55${nacional}`;
}

/** Contato de um cliente a partir das duas colunas de dígitos da view (cada botão olha só o seu campo). */
export function contatoDe(fone1Digitos: unknown, fone3Digitos: unknown): ContatoDoCliente {
  return { ligar: normalizarTelefone(fone1Digitos), whats: normalizarTelefone(fone3Digitos) };
}

/** `tel:+55…`; null se não há número. */
export const linkLigar = (n: string | null): string | null => (n ? `tel:+${n}` : null);

/** `https://wa.me/55…?text=…` com a mensagem neutra; null se não há número. */
export const linkWhatsApp = (n: string | null, texto = MENSAGEM_WHATSAPP): string | null =>
  n ? `https://wa.me/${n}?text=${encodeURIComponent(texto)}` : null;

/** "+55 (35) 99999-9999" — só para o tooltip (title) no hover; nunca vai ao texto da linha. */
export function formatarParaTooltip(n: string): string {
  const nac = n.slice(2);
  const ddd = nac.slice(0, 2);
  const resto = nac.slice(2);
  const corte = resto.length - 4;
  return `+55 (${ddd}) ${resto.slice(0, corte)}-${resto.slice(corte)}`;
}

/**
 * Máscara de CEP e telefone nas fichas SEM mexer no que está guardado (Raspa R2, 30/11/2026 — regra 7 do CLAUDE.md).
 *
 * Por que isto existe: o banco guarda estes campos em formatos MISTOS (medido em 30/11/2026 no ensaio e no lab: 698 de 786
 * `cli_fone1` com pontuação; `cli_cep` 741 só dígitos × 92 com hífen/ponto; `for_cep` "09.400-430"; telefones com `55(31)…`,
 * `(011) …`, `(1127585807) `, DDD solto). Mostrar mascarado é só da tela; o que NÃO pode acontecer é abrir a ficha e salvar
 * sem mexer e o banco mudar de formato («em branco preserva / não mexido não é tocado», regra 6).
 *
 * Contrato:
 *  - `exibir(raw, máscara)` (no `fromApi`): devolve o valor MASCARADO só quando a máscara preserva TODOS os dígitos
 *    (DDI `55…`, `0` na frente ou dígito a mais NÃO são perdidos disfarçados: ficam como estão). Idempotente.
 *  - `lidos(raw…)`: o valor ORIGINAL do banco, guardado ao lado do rascunho (`lidos` na linha, `lido__<campo>` no filho).
 *  - `gravar(atual, lido)` (no `toApi`): se os dígitos do que está na tela são os do que foi lido → devolve o ORIGINAL
 *    intacto (não mexido não é tocado); se o REP alterou → grava SÓ OS DÍGITOS (decisão da coordenação, 30/11/2026).
 *    Campo vazio continua vazio (apagar é decisão do REP, como já era).
 */
import { maskCEP, maskPhoneBR, onlyDigits } from "@/lib/br-format";

export type Mascara = (v: string) => string;

/** `raw` do banco → texto da tela. Só mascara quando a máscara não come dígito nenhum. */
export function exibir(raw: unknown, mascara: Mascara): string {
  if (raw == null) return "";
  const s = String(raw);
  const m = mascara(s);
  return onlyDigits(m) === onlyDigits(s) ? m : s;
}

export const exibirCEP = (raw: unknown) => exibir(raw, maskCEP);

/** telefone: só mascara o que tem cara de telefone BR de 10/11 dígitos sem zero de tronco/DDI. */
export function exibirFone(raw: unknown): string {
  if (raw == null) return "";
  const s = String(raw);
  const d = onlyDigits(s);
  if (d.startsWith("0") || (d.length !== 10 && d.length !== 11)) return s;
  return exibir(s, maskPhoneBR);
}

/** O que gravar: o original se os dígitos não mudaram; senão só os dígitos. */
export function gravar(atual: string, lido: string | undefined): string {
  const dig = onlyDigits(atual);
  if (lido !== undefined && dig === onlyDigits(lido)) return lido;
  return dig;
}

/** Original do banco como texto ("" quando nulo) — para o mapa `lidos`. */
export function lido(raw: unknown): string {
  return raw == null ? "" : String(raw);
}

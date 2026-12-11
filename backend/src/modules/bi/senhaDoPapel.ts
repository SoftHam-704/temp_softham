/**
 * SENHA DERIVADA do login de leitura do BI de cada empresa (`repone_bi_<schema>`), para não configurar uma variável por empresa.
 *
 * ALGORITMO (o script do DBA que cria/atualiza o login DEVE produzir exatamente o mesmo texto):
 *   senha = base64url( HMAC-SHA256( chave = BI_ROLE_SECRET (texto UTF-8), mensagem = "bi:" + schema (texto UTF-8) ) ).slice(0, 32)
 *   - base64url = alfabeto A-Z a-z 0-9 - _ , SEM preenchimento "="; o resumo tem 32 bytes = 43 caracteres; fica nos 32 primeiros.
 *   - Node: crypto.createHmac("sha256", secret).update("bi:" + schema).digest("base64url").slice(0, 32)
 *   - `BI_ROLE_SECRET` precisa de 32+ caracteres; menor que isso (ou ausente) = não deriva (o BI da empresa fica fechado).
 *
 * VETOR DE TESTE: secret = "x" repetido 32 vezes, schema = "softhamrep"
 *   => "sKpQkl8jMDI-Vv_qrAZgozoVF-dtsGfq"
 */
import { createHmac } from "node:crypto";

export const TAMANHO_MINIMO_DO_SEGREDO = 32;
export const TAMANHO_DA_SENHA = 32;

/** Senha derivada do papel de leitura da empresa; `null` se o segredo falta ou é curto demais (falha fechado). */
export function derivarSenhaDoPapelBi(
  secret: string | undefined,
  schema: string,
): string | null {
  if (typeof secret !== "string" || secret.length < TAMANHO_MINIMO_DO_SEGREDO)
    return null;
  return createHmac("sha256", secret)
    .update(`bi:${schema}`)
    .digest("base64url")
    .slice(0, TAMANHO_DA_SENHA);
}

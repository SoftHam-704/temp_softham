/** Lê variável de ambiente do processo (sem `.trim()` vazio). Diferente do repone-bi, NUNCA lê arquivo `.env` do disco. */
export function lerEnv(nome: string): string | undefined {
  const v = process.env[nome]?.trim();
  return v || undefined;
}

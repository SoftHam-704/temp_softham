/**
 * «Este erro é de conexão, não de regra de negócio?» — arquivo SEM dependência de `config/env.ts`, de propósito.
 *
 * Nasceu em `config/db.ts`, que importa o env estrito. A F6 do harness-iris (`modules/iris/conversas/`) recebe o
 * pool por parâmetro e não pode importar `config/db` (os testes rodam sem `.env`), mas precisa da mesma resposta
 * para decidir se descarta a conexão. `config/db.ts` reexporta daqui: nenhum chamador antigo mudou.
 */

/** Erro que indica sessão/conexão morta (não regra de negócio): XX000 do pgpool, 08xxx, 57P01 ou queda de socket. */
export function erroDeConexao(e: unknown): boolean {
  const x = e as { code?: string; message?: string } | null;
  const code = x?.code ?? "";
  const msg = x?.message ?? "";
  return (
    code === "XX000" ||
    code === "57P01" ||
    code.startsWith("08") ||
    /Connection terminated|failed to read kind|ECONNRESET|EPIPE/i.test(msg)
  );
}

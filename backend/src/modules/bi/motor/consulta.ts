/** Pedaço do contrato de leitura do banco que os módulos puros do motor precisam (tipo da linha e o erro que pode ir ao usuário).
 *  Veio de `lib/dados/pg.server.ts` do repone-bi; o acesso em si (pool, papel, timeout) é da F2. */
export type Linha = Record<string, unknown>;

/** Erro que pode ir ao usuário: a mensagem já é genérica. */
export class ErroDeConsulta extends Error {
  constructor(
    mensagem: string,
    readonly motivo: "config" | "schema" | "banco" | "limite",
    /** Código SQLSTATE do banco (só para decisões internas, como o fallback do resumo; nunca vai ao usuário). */
    readonly codigoPg?: string,
  ) {
    super(mensagem);
    this.name = "ErroDeConsulta";
  }
}

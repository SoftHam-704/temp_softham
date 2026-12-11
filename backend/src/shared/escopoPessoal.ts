/**
 * Marca o request como PESSOAL (D-11, IRIS "meus clientes"): o escopo de carteira passa a ser SEMPRE o
 * vendedor ligado ao próprio usuário, ignorando o role E o interruptor da empresa (ver `OpcoesEscopo` em
 * `scope.ts`). O papel original fica intacto. Arquivo sem dependências de propósito: quem o importa
 * (chat da IRIS) não puxa banco nem o resto do escopo.
 */
export function comoPessoal<T extends object>(req: T): T {
  return Object.create(req, {
    escopoPessoal: { value: true, enumerable: true },
  }) as T;
}

/* Corrida de respostas (R-33 da F8): cada pedido de cálculo recebe um número; só a resposta do ÚLTIMO número enviado vale.
   A resposta velha (que chega depois da nova) é descartada em vez de sobrescrever a tela. */
export interface Sequencia {
  /** abre uma nova requisição e invalida todas as anteriores */
  nova(): number;
  /** a resposta de `n` ainda é a mais recente? */
  vale(n: number): boolean;
  /** invalida o que estiver em voo (ex.: janela fechando) sem abrir requisição nova */
  invalidar(): void;
}

export function criarSequencia(): Sequencia {
  let ultima = 0;
  return {
    nova: () => ++ultima,
    vale: (n) => n === ultima,
    invalidar: () => {
      ultima++;
    },
  };
}

/** Uma coluna (ou medida de uma coluna) do cartão e o que ela quer dizer. */
export interface ColunaDoDicionario {
  nome: string;
  significado: string;
}

/**
 * Uma entrada do dicionário dos cartões (o texto do ⓘ). Os números dos textos vêm como `{NOME}` e são preenchidos, na hora,
 * pela constante real do código (`constantes.ts`): o texto nunca guarda o valor.
 */
export interface EntradaDoDicionario {
  id: string;
  aba: string;
  tipo: string;
  titulo: string;
  oQueMostra: string;
  comoLer: string[];
  colunas: ColunaDoDicionario[];
  medidas: string[];
  cuidados: string[];
  /** Arquivo:linha de onde o texto foi conferido. INTERNO: nunca aparece ao usuário. */
  origem: string[];
  /** Dúvidas abertas ([CONFIRMAR]). INTERNO: nunca aparece ao usuário. */
  pendencias: string[];
  tambemEm?: string[];
}

/** O que o ⓘ mostra: a entrada com os `{NOME}` já preenchidos e sem os campos internos. */
export type TextoDoDicionario = Omit<EntradaDoDicionario, "origem" | "pendencias" | "tambemEm">;

/**
 * Linha de produto — a LISTA BRANCA do filtro global `linha`. Cada chave aponta para UMA coluna booleana fixa de
 * `vw_vendas`; o nome da coluna nasce AQUI, no código, e nunca de texto do usuário. Uma linha NÃO é medida aditiva entre
 * linhas: um mesmo produto pode estar em mais de uma, então somar o faturamento por linha pode passar do total.
 */
export const LINHAS = [
  { chave: "leve", rotulo: "Leve", coluna: "linha_leve" },
  { chave: "pesada", rotulo: "Pesada", coluna: "linha_pesada" },
  { chave: "agricola", rotulo: "Agrícola", coluna: "linha_agricola" },
  { chave: "utilitarios", rotulo: "Utilitários", coluna: "linha_utilitarios" },
  { chave: "offroad", rotulo: "Off-road", coluna: "linha_offroad" },
  { chave: "motocicletas", rotulo: "Motocicletas", coluna: "linha_motocicletas" },
  { chave: "amarela", rotulo: "Amarela", coluna: "linha_amarela" },
  { chave: "sem_linha", rotulo: "Sem linha", coluna: "produto_sem_linha" },
] as const;

const COLUNAS_DE_LINHA = LINHAS.filter((l) => l.chave !== "sem_linha").map((l) => l.coluna);

/**
 * Expressão SQL (só nomes fixos desta lista) de cada chave. 'Sem linha' = marcado como sem linha OU em nenhuma das
 * linhas: medido em 23/10/2026, 7.118 itens (R$ 3,36 mi) não estavam em linha alguma e não eram `produto_sem_linha`.
 */
export const expressaoDaLinha = (chave: string): string | null => {
  const l = LINHAS.find((x) => x.chave === chave);
  if (!l) return null;
  return l.chave === "sem_linha"
    ? `(produto_sem_linha or not (${COLUNAS_DE_LINHA.join(" or ")}))`
    : l.coluna;
};

export type ChaveDeLinha = (typeof LINHAS)[number]["chave"];
export const CHAVES_DE_LINHA: readonly string[] = LINHAS.map((l) => l.chave);

/** Rótulo humano da chave (chave desconhecida volta como veio: o chamador já validou). */
export const rotuloDaLinha = (chave: string): string =>
  LINHAS.find((l) => l.chave === chave)?.rotulo ?? chave;

/** O aviso que acompanha o filtro e o slicer: a linha não é partição. */
export const AVISO_DA_LINHA = "Um item pode estar em mais de uma linha.";

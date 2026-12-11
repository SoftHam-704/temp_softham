/**
 * O filtro global do BI: um tipo só, por ID (multi-seleção). Forma CANÔNICA = listas ordenadas, sem duplicados e sem
 * lista vazia (campo ausente = sem filtro) — é a chave de cache e o que vai na URL. Validação de entrada: `entrada.ts`.
 */
export interface FiltroGlobal {
  /** Anos-calendário (0..2). Com 2, o MAIOR é o principal e o menor a base (regra do V1). */
  anos?: number[];
  /** Meses 1..12, não necessariamente contíguos. */
  meses?: number[];
  industria?: number[];
  cliente?: number[];
  /** Vendedor da autoria (`vendedor_autoria_id`). */
  vendedor?: number[];
  /** Sigla de 2 letras maiúsculas. */
  uf?: string[];
  rede?: string[];
  /** Linha de produto (chaves de `linhas.ts`). OU entre as escolhidas; um item pode estar em mais de uma linha. */
  linha?: string[];
}

export const CHAVES_DO_FILTRO = [
  "anos",
  "meses",
  "industria",
  "cliente",
  "vendedor",
  "uf",
  "rede",
  "linha",
] as const satisfies ReadonlyArray<keyof FiltroGlobal>;

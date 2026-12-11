/** Só o CONTRATO das opções de filtro (tipo). O hook `useFonteDeDados`/`resolverFonte` (frontend, F3) NÃO veio. */
export interface OpcoesDeFiltro {
  industrias: string[];
  ufs: string[];
  clientes: Array<{ cod: number; nome: string }>;
}

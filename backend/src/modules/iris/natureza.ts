/**
 * A ORIGEM de cada bloco da IRIS: o campo `natureza` do selo «Dado»/«Inferência» da casca (iris-ui alpha.58;
 * recado do gerente da casca, 05/12/2026). O `kind` diz a forma do bloco, não de onde veio o número; quem emite sabe.
 *
 * Regra do Hamilton: nenhum bloco sai com «Dado» sem ser. Bloco misto declara a parte mais fraca, e bloco que não
 * está nesta tabela sai como `inferencia` (o teste `natureza.test.ts` reprova bloco novo sem classificação).
 */
export type NaturezaDoBloco =
  "dado" | "calculo" | "referencia" | "projecao" | "estimativa" | "inferencia";

export const NATUREZA_POR_ID: Readonly<Record<string, NaturezaDoBloco>> = {
  /* lido ou agregado do banco */
  "vendas-total": "dado",
  "vendas-tabela": "dado",
  "vendas-grafico": "dado",
  "comparativo-tabela": "dado",
  "comparativo-grafico": "dado",
  "comparativo-anual": "dado",
  "itens-ineditos": "dado",
  "curva-sobreposta": "dado",
  total: "dado",
  evolucao: "dado",
  industrias: "dado",
  clientes: "dado",
  "antecipacao-comparacao": "dado",
  "antecipacao-top-clientes": "dado",
  "antecipacao-industrias": "dado",
  "total-da-lista": "dado",
  "tabela-generica": "dado",
  carteira: "dado",
  "nunca-compraram": "dado",
  maiores: "dado",
  /* conta determinística sobre o que foi lido, inclusive quem entra por régua fixa (D-07) */
  "vendas-ticket": "calculo",
  "meta-velocimetro": "calculo",
  "meta-do-ano": "calculo",
  esfriaram: "calculo",
  "risco-industria": "calculo",
  escondidos: "calculo",
  "lista-risco-industria": "calculo",
  "lojas-das-redes": "calculo",
  paradas: "calculo",
  risco: "calculo",
  melhores: "calculo",
  "risco-total": "calculo",
  "salvar-primeiro": "calculo",
  /* o valor «parado» é a venda da REFERÊNCIA, não do cliente do bloco */
  "gap-catalogo": "referencia",
  /* texto ou número escrito pelo modelo, aviso, conselho, leitura */
  "tabela-do-texto": "inferencia",
  "resposta-chat": "inferencia",
  achado: "inferencia",
  leitura: "inferencia",
  "nao-sei": "inferencia",
  conselho: "inferencia",
  "aviso-sem-risco": "inferencia",
  "aviso-sem-industria": "inferencia",
  "por-onde-comecar": "inferencia",
  "como-medi": "inferencia",
};

const LOTE_DE_GAP = /^gap-lote-\d+$/;

export function naturezaDoBloco(id: string): NaturezaDoBloco {
  if (LOTE_DE_GAP.test(id)) return "referencia";
  return Object.hasOwn(NATUREZA_POR_ID, id)
    ? NATUREZA_POR_ID[id]
    : "inferencia";
}

/** Carimba cada bloco na SAÍDA do ambiente. Natureza já declarada por quem montou o bloco é mantida. */
export function marcarNatureza<T>(ambiente: T): T {
  const objetos = (ambiente as { objects?: unknown } | null)?.objects;
  if (!Array.isArray(objetos)) return ambiente;
  return {
    ...ambiente,
    objects: objetos.map((o: { id?: unknown; natureza?: unknown }) => ({
      ...o,
      natureza: o.natureza ?? naturezaDoBloco(String(o.id ?? "")),
    })),
  };
}

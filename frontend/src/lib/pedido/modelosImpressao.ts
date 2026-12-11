/* ============================================================
   MODELOS DE IMPRESSÃO do pedido (raspa R2, item 4). O V1 numerava os layouts sem nome (`RepOne/src/modules/pedidos/
   layoutModelos.ts:25-33`; estranheza C.4 da raspa): o V2 mostra NOME claro e guarda o número do V1 só como referência
   (é o que `par_pedidopadrao` grava — medido na R.O: 13 em 7 de 8 usuários, 1 no outro). Ordem = uso medido.
   Modelo que o V2 ainda não desenha NÃO aparece aqui (a tela nunca oferece o que não imprime).
   ============================================================ */

export interface ModeloImpressao {
  /** número do layout no V1 (o valor de `par_pedidopadrao`) */
  numero: number;
  nome: string;
  /** uma linha: o que o modelo mostra */
  descricao: string;
  orientacao: "paisagem" | "retrato";
}

export const MODELOS_IMPRESSAO: readonly ModeloImpressao[] = [
  {
    numero: 13,
    nome: "Paisagem completo",
    descricao:
      "Paisagem: bruto, líquido, com impostos, IPI e ST por item; dados do cliente e transportadora.",
    orientacao: "paisagem",
  },
  {
    numero: 1,
    nome: "Retrato com IPI",
    descricao:
      "Retrato: bruto, líquido, total líquido e IPI por item; cobrança, transportadora e observações.",
    orientacao: "retrato",
  },
];

/** O modelo do número (do V1) ou, se o V2 ainda não o desenha, o primeiro da lista (o mais usado). */
export function modeloPorNumero(n: number | null | undefined): ModeloImpressao {
  return MODELOS_IMPRESSAO.find((m) => m.numero === n) ?? MODELOS_IMPRESSAO[0]!;
}

/** Ordenação dos itens na impressão (V1 `PrintOrderDialog.tsx:126-130`; o servidor ordena). */
export const ORDENS_IMPRESSAO = [
  { valor: "digitacao", rotulo: "Digitação" },
  { valor: "codigo", rotulo: "Código" },
  { valor: "alfabetica", rotulo: "Alfabética" },
] as const;
export type OrdemImpressao = (typeof ORDENS_IMPRESSAO)[number]["valor"];

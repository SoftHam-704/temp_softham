import { baixarExcel } from "@/components/mdi/fin/finExcel";
import type { PlanilhaXlsx } from "@/components/mdi/fin/finPlanilhas";
import type { ItemForaDoMultiplo } from "@/lib/pedido/apiProdutividade";

/* ============================================================
   «Excel embalagem» do editor do pedido (raspa R2, item 7) — o «P · Excel Embal.» do V1 (`ConferenciaSection.tsx:1082-1119`):
   aba «Fora Embalagem», arquivo `itens_fora_embalagem_ped{pedido}.xlsx`, colunas Seq · Código · Descrição · Quantidade ·
   Embalagem · Diferença · Correção. Não ajusta nada. Os números (diferença, correção) vêm PRONTOS do servidor
   (`POST /orders/multiplos`, `numeros`): aqui só viram célula.
   ============================================================ */

export function planilhaEmbalagem(
  itens: ItemForaDoMultiplo[],
  seqDe: (indice: number) => number,
): PlanilhaXlsx {
  return {
    aba: "Fora Embalagem",
    topo: [],
    colunas: [
      { titulo: "Seq", tipo: "inteiro", largura: 6 },
      { titulo: "Código", tipo: "texto", largura: 16 },
      { titulo: "Descrição", tipo: "texto", largura: 40 },
      { titulo: "Quantidade", tipo: "inteiro", largura: 12 },
      { titulo: "Embalagem", tipo: "inteiro", largura: 11 },
      { titulo: "Diferença", tipo: "inteiro", largura: 11 },
      { titulo: "Correção", tipo: "inteiro", largura: 11 },
    ],
    linhas: itens.map((i) => ({
      celulas: [
        seqDe(i.indice),
        i.produto,
        i.nome ?? "",
        i.numeros.quantidade,
        i.numeros.embalagem,
        i.numeros.diferenca,
        i.numeros.correcao,
      ],
    })),
  };
}

export const nomeDoExcelEmbalagem = (pedido: string | null | undefined): string =>
  `itens_fora_embalagem_ped${pedido ?? "novo"}.xlsx`;

export const baixarExcelEmbalagem = (arquivo: string, p: PlanilhaXlsx): Promise<void> =>
  baixarExcel(arquivo, p);

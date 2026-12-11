import { baixarExcel } from "@/components/mdi/fin/finExcel";
import type { PlanilhaXlsx } from "@/components/mdi/fin/finPlanilhas";
import type { ItemRecomprar } from "@/lib/pedido/iris";
import type { SugestaoDeMix } from "@/lib/pedido/api";
import { celulaNumerica } from "./pedidoExcel";

/* ============================================================
   «Exportar Excel» do painel IRIS do pedido (raspa R2, item 13), com as colunas do V1 (`IrisPanel.tsx:597-608` Recomprar e
   :619-626 Expandir Mix). «Preço Tabela» do V1 vira «Preço» = o preço do MOTOR para este cliente (o V1 exportava o bruto cru
   da tabela). Valores = os do servidor; aqui só viram célula (sem conta).
   ============================================================ */

export function planilhaRecomprar(itens: ItemRecomprar[], topo: string[]): PlanilhaXlsx {
  return {
    aba: "Recomprar",
    topo,
    colunas: [
      { titulo: "Código", tipo: "texto", largura: 16 },
      { titulo: "Produto", tipo: "texto", largura: 40 },
      { titulo: "Embalagem", tipo: "texto", largura: 11 },
      { titulo: "Frequência", tipo: "inteiro", largura: 11 },
      { titulo: "Última Compra", tipo: "texto", largura: 14 },
      { titulo: "Dias Sem Compra", tipo: "inteiro", largura: 15 },
      { titulo: "Qtd Média", tipo: "texto", largura: 11 },
      { titulo: "Qtd Últ. Pedido", tipo: "texto", largura: 14 },
      { titulo: "Preço", tipo: "moeda", largura: 14 },
      { titulo: "Urgência", tipo: "texto", largura: 16 },
    ],
    linhas: itens.map((i) => ({
      celulas: [
        i.codigo,
        i.nome ?? "",
        i.embalagem ?? "",
        i.frequencia,
        i.ultima_compra,
        i.dias_sem_compra,
        i.media,
        i.quantidade_ultima,
        celulaNumerica(i.preco),
        i.selo,
      ],
    })),
  };
}

export function planilhaMix(itens: SugestaoDeMix[], topo: string[]): PlanilhaXlsx {
  return {
    aba: "Expandir Mix",
    topo,
    colunas: [
      { titulo: "Código", tipo: "texto", largura: 16 },
      { titulo: "Produto", tipo: "texto", largura: 40 },
      { titulo: "Preço", tipo: "moeda", largura: 14 },
      { titulo: "Clientes", tipo: "inteiro", largura: 10 },
      { titulo: "Carteira", tipo: "texto", largura: 18 },
      { titulo: "Selo", tipo: "texto", largura: 12 },
    ],
    linhas: itens.map((i) => ({
      celulas: [i.codigo, i.nome ?? "", celulaNumerica(i.preco), i.clientes, i.resumo, i.selo],
    })),
  };
}

export const baixarPlanilhaDoPainel = (arquivo: string, p: PlanilhaXlsx): Promise<void> =>
  baixarExcel(arquivo, p);

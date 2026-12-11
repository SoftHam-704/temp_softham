import type { PlanilhaXlsx } from "@/components/mdi/fin/finPlanilhas";
import type { LinhaCasada } from "@/lib/pedido/importar";
import type { LinhaDoArquivo } from "@/lib/pedido/importarArquivo";

/* ============================================================
   «Baixar não encontrados» do funil Importar para o pedido (Onda R4 B2): a FILA DE IDENTIFICAÇÃO sai da tela para o REP
   tratar fora (o V1 baixava os erros, `ImportModals.tsx:424`). Linha do arquivo, o que o arquivo dizia (código, descrição,
   quantidade como veio) e o MOTIVO do servidor. Nada é calculado: só vira célula.
   ============================================================ */

export function planilhaNaoEncontrados(
  fora: readonly LinhaCasada[],
  enviadas: readonly LinhaDoArquivo[],
  topo: string[],
): PlanilhaXlsx {
  return {
    aba: "Não encontrados",
    topo,
    colunas: [
      { titulo: "Linha do arquivo", tipo: "inteiro", largura: 10 },
      { titulo: "Código no arquivo", tipo: "texto", largura: 22 },
      { titulo: "Descrição no arquivo", tipo: "texto", largura: 40 },
      { titulo: "Quantidade no arquivo", tipo: "texto", largura: 14 },
      { titulo: "Motivo", tipo: "texto", largura: 60 },
    ],
    linhas: fora.map((l) => {
      const o = enviadas[l.linha - 1];
      const qtd = o?.quantidade;
      return {
        celulas: [
          o?.origem ?? l.linha,
          l.codigo ?? o?.codigo ?? "",
          l.descricao ?? o?.descricao ?? "",
          l.quantidade_txt ?? (qtd === null || qtd === undefined ? "" : String(qtd)),
          l.motivo ?? "",
        ],
      };
    }),
  };
}

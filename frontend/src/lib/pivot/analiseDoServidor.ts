/**
 * A ANÁLISE do Mapa de Vendas como o servidor a entrega (E3b, 21/11/2026): colunas derivadas (Curva ABC, Δ) e as frases da
 * "Leitura do quadro", prontas. A tela só as CONVERTE para o formato que a grade e o Excel já usam (`ColunaExtra`) e mostra:
 * nenhuma conta mora aqui. A chave de cada texto é o id do cabeçalho da linha (caminho dos membros), o MESMO que o `pivotize`
 * espelhado do servidor montou.
 */
import type { ColunaExtra } from "./tipos";

export interface ColunaDaAnalise {
  id: string;
  rotulo: string;
  largura: number;
  valores: Record<string, string>;
  tom?: Record<string, "bom" | "ruim" | "forte" | "fraco">;
}

export interface AnaliseDoServidor {
  medida: "valor" | "qtd" | "pedidos";
  colunas: ColunaDaAnalise[];
  leitura: string[];
}

export function paraColunasExtra(a: AnaliseDoServidor | null | undefined): ColunaExtra[] {
  return (a?.colunas ?? []).map((c) => ({
    id: c.id,
    rotulo: c.rotulo,
    largura: c.largura,
    valores: new Map(Object.entries(c.valores)),
    ...(c.tom ? { tom: new Map(Object.entries(c.tom)) } : {}),
  }));
}

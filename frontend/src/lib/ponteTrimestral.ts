/**
 * PONTE TRIMESTRAL — de onde veio e para onde foi o dinheiro de um trimestre para o seguinte.
 * (O "Vendas × Churn Trimestral" do V1, refeito como uma ponte que FECHA.)
 *
 * 🔴 A TELA NUNCA CALCULA (E2 dos Mapas, 21/11/2026): a decomposição (Entraram, Cresceram, Diminuíram, Saíram, Ajustes),
 * a frase de abertura, a ajuda de cada barra e a cascata vêm PRONTAS do servidor (`POST /estatisticas/vendas/ponte-trimestral`,
 * regra em `backend/src/modules/estatisticas/ponteTrimestral.derivados.ts`). Aqui ficam só os tipos da resposta e os textos
 * fixos de ajuda (sem número).
 */

export type Categoria = "entraram" | "cresceram" | "diminuiram" | "sairam" | "ajustes";
export const CATEGORIAS: Categoria[] = ["entraram", "cresceram", "diminuiram", "sairam", "ajustes"];

export interface ClienteNaPonte {
  cliente: string | number;
  nome: string;
  antes: number;
  depois: number;
  delta: number;
}

export interface Transicao {
  de: string;
  para: string;
  rotuloDe: string;
  rotuloPara: string;
  valorDe: number;
  valorPara: number;
  delta: number;
  /** Soma de R$ e nº de clientes por categoria. */
  partes: Record<Categoria, { valor: number; n: number }>;
  /** Clientes por categoria, do maior |delta| para o menor (para o drill). */
  clientes: Record<Categoria, ClienteNaPonte[]>;
  /** `true` se a soma das categorias bate com a variação total (tolerância de 1 centavo). */
  fecha: boolean;
  /** O trimestre-alvo ainda não terminou: a variação mede um trimestre incompleto (ver `ate`). */
  parcial: { ate: string } | null;
  /** A frase de abertura desta transição (pronta do servidor). */
  leitura: string;
  /** A cascata pronta: trimestre anterior, cada parte (acumulado em R$) e trimestre atual, com a ajuda de cada barra. */
  barras: BarraDaCascata[];
}

export interface BarraDaCascata {
  rotulo: string;
  de: number;
  ate: number;
  tipo: "total" | Categoria;
  dica: string;
}

/** A ponte de UMA métrica (Peças ou Pedidos): mesma forma da de Valores, números na unidade da métrica. */
export interface PonteDaMetrica {
  transicoes: Transicao[];
  descartadas: number;
  /** O que a métrica significa nesta janela (e o que NÃO tem), em uma frase pronta do servidor. */
  nota: string;
}

/** A resposta de `POST /estatisticas/vendas/ponte-trimestral`. Os campos do topo estão em Valores (R$). */
export interface PonteDoServidor {
  transicoes: Transicao[];
  /** Células descartadas por trimestre inválido (data fora do mundo). */
  descartadas: number;
  /** Última venda presente nos dados (ISO). */
  ultima_venda: string | null;
  /** Início da série (corte por data fixa, decisão do Hamilton de 22/10/2026). */
  inicio_serie: string;
  /** A mesma ponte em Peças e em Pedidos (E3a): o seletor Métricas escolhe qual mostrar. */
  metricas: { pecas: PonteDaMetrica; pedidos: PonteDaMetrica };
}

/** O que significa cada categoria, sem números (cabeçalhos da tabela e abas). */
export const SIGNIFICADO: Record<Categoria, string> = {
  entraram:
    "Clientes que NÃO compraram no trimestre anterior e compraram neste. Podem ser novos ou clientes que voltaram.",
  cresceram: "Clientes que compraram nos dois trimestres e compraram MAIS neste.",
  diminuiram: "Clientes que compraram nos dois trimestres e compraram MENOS neste.",
  sairam: "Clientes que compravam no trimestre anterior e neste não compraram nada.",
  ajustes:
    "Clientes sem compra nos dois trimestres, mas com o saldo alterado (devolução ou estorno).",
};

export const NOME_CATEGORIA: Record<Categoria, string> = {
  entraram: "Entraram",
  cresceram: "Cresceram",
  diminuiram: "Diminuíram",
  sairam: "Saíram",
  ajustes: "Ajustes",
};

/** O passo a passo curto do botão "Como ler". */
export const COMO_LER: string[] = [
  "A primeira barra cinza é quanto vendeu no trimestre anterior.",
  "As barras do meio mostram o que mudou: verde é o que aumentou, vermelho é o que diminuiu.",
  "A última barra cinza é o trimestre atual: é a primeira barra mais as barras do meio, somadas.",
  "Clique numa linha da tabela para ver outro trimestre, e num grupo à direita (Saíram, Entraram…) para ver quais clientes são.",
];

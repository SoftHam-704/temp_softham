import { api } from "@/lib/api";

/* ============================================================
   Cliente HTTP das AÇÕES DE PRODUTIVIDADE do editor (raspa R2, item 7). Só LEITURA no servidor (`pedido.produtividade.ts`):
   o servidor diz o último preço, a quantidade corrigida para o múltiplo e o texto do complemento; a tela só os APLICA ao
   item (que a prévia/gravação normais recalculam). Nada aqui calcula.
   ============================================================ */

const unwrap = <T>(r: { data: { data: T } }): T => r.data.data;

export interface UltimoPreco {
  codigo: string;
  /** decimal canônico («87.63»): o que vira o «Preço-base» do item */
  preco: string;
  preco_txt: string;
  pedido: string;
  data: string;
}
export interface UltimosPrecos {
  itens: UltimoPreco[];
  sem_historico: number;
}

/** `POST /orders/ultimo-preco`: o `ite_puni` da compra mais recente do cliente nesta indústria, por produto (V1 `batch-last-prices`). */
export async function ultimosPrecosDoCliente(corpo: {
  cliente: number;
  industria: number;
  produtos: string[];
  /** o pedido que se edita (fica de fora da busca) */
  pedido?: string;
}): Promise<UltimosPrecos> {
  return unwrap(await api.post("/orders/ultimo-preco", corpo));
}

export interface ItemForaDoMultiplo {
  /** posição do item na lista enviada (0 = primeiro) */
  indice: number;
  produto: string;
  nome: string | null;
  embalagem: number;
  quantidade: string;
  diferenca: string;
  correcao: string;
  /** os mesmos valores como NÚMERO, prontos para célula de Excel (o servidor converte; a tela só repassa) */
  numeros: { quantidade: number; embalagem: number; diferenca: number; correcao: number };
}
export interface ForaDosMultiplos {
  itens: ItemForaDoMultiplo[];
  conferidos: number;
}

/** `POST /orders/multiplos`: dos itens enviados, os que estão fora do múltiplo da embalagem, com a sobra e a quantidade corrigida. */
export async function itensForaDoMultiplo(corpo: {
  cliente: number;
  industria: number;
  itens: { produto: string; quantidade: string }[];
}): Promise<ForaDosMultiplos> {
  return unwrap(await api.post("/orders/multiplos", corpo));
}

export type TipoComplemento = "conversao" | "original";
export interface ComplementoDoProduto {
  codigo: string;
  valor: string;
}

/** `POST /orders/complementos`: o texto de conversão (cortado em 15) ou o código original do cadastro, por produto. */
export async function complementosDosProdutos(corpo: {
  cliente: number;
  industria: number;
  tipo: TipoComplemento;
  produtos: string[];
}): Promise<{ itens: ComplementoDoProduto[] }> {
  return unwrap(await api.post("/orders/complementos", corpo));
}

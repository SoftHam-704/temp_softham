import { api } from "@/lib/api";
import type { Rascunho } from "./api";

/* ============================================================
   PAINEL IRIS DO PEDIDO (raspa R2, item 13) — contrato HTTP das abas Recomprar e IRIS Analisa e da faixa de Briefing
   (`backend/src/modules/orders/pedido.recomprar.ts`, `pedido.irisPainel.ts`). V1 = modelo (`RepOne/src/modules/pedidos/
   pages/IrisPanel.tsx`). Recomprar segue a REGRA DO PAINEL DO V1 (parados há 30+ dias, urgência, média) — decisão da R2,
   reversível. Tudo vem pronto do servidor; a IRIS só fala do que os detectores medem. Nenhuma conta aqui.
   ============================================================ */

export type Urgencia = "critica" | "alta" | "atencao";

export interface MesDoHistorico {
  mes: string;
  rotulo: string;
  quantidade: string;
  /** 0 a 100 (o servidor mede; a tela só desenha a barra) */
  altura: number;
}

export interface ItemRecomprar {
  codigo: string;
  nome: string | null;
  embalagem: string | null;
  frequencia: number;
  ultima_compra: string;
  dias_sem_compra: number;
  urgencia: Urgencia;
  selo: string;
  quantidade_ultima: string;
  media: string;
  frequencia_txt: string;
  quantidade: string;
  historico: MesDoHistorico[];
  preco: string;
  preco_txt: string;
  camada: string | null;
  motivo_do_preco: string;
  preselecionado: boolean;
}

export interface PainelRecomprar {
  tabela: string;
  industria: string;
  total_pedidos: number;
  itens: ItemRecomprar[];
  contagens: { criticos: number; altas: number; atencao: number; produtos: number };
  em_risco: string;
  em_risco_txt: string;
  truncado: boolean;
  limite: number;
  fora_da_tabela: number;
  avisos: string[];
  vazio: string;
  limiares: { atencao: number; alta: number; critica: number };
}

export type MotivoSemTexto = "sem_ia" | "sem_chave" | "indisponivel" | "texto_recusado";

export interface BriefingDaIris {
  ia: boolean;
  texto: string | null;
  motivo: MotivoSemTexto | null;
  mensagem: string | null;
  numeros: {
    criticos: number;
    em_risco: string;
    produtos_parados: number;
    pedidos_com_a_industria: number;
    produto_prioritario: { codigo: string; nome: string | null; dias_sem_compra: number } | null;
  };
  do_cache: boolean;
}

export interface AnaliseDaIris {
  raio_x: string;
  oportunidade_principal: string;
  alertas: string[];
  argumentos: string[];
  frase_abertura: string;
}

export interface FatosDaAnalise {
  cliente_nome_curto: string;
  cliente: string;
  industria: string;
  faturamento_12m: string;
  faturamento_12m_anterior: string;
  variacao_12m: string | null;
  pedidos_12m: number;
  primeiro_pedido: string | null;
  ultimo_pedido: string | null;
  dias_desde_o_ultimo_pedido: number | null;
  ultimos_pedidos: { pedido: string; data: string; total: string; itens: number }[];
  categorias_12m: { nome: string; total: string; produtos: number }[];
  produtos_parados: number;
  dias_para_critico: number;
  dias_para_parado: number;
  criticos: number;
  em_risco: string;
  produtos_nunca_comprados: number;
}

export interface AnaliseDoPainel {
  ia: boolean;
  analise: AnaliseDaIris | null;
  motivo: MotivoSemTexto | null;
  mensagem: string | null;
  numeros: FatosDaAnalise;
  produtos_identificados: ItemRecomprar[];
  do_cache: boolean;
}

export interface ChaveDoPainel {
  cliente: number;
  industria: number;
  /** a tabela do pedido; ausente = a do cliente × indústria (o servidor resolve) */
  tabela?: string;
}

const params = (k: ChaveDoPainel) => ({
  cliente: k.cliente,
  industria: k.industria,
  ...(k.tabela ? { tabela: k.tabela } : {}),
});
const dados = <T>(r: { data: { data: T } }): T => r.data.data;

export async function lerRecomprar(
  k: ChaveDoPainel,
  signal?: AbortSignal,
): Promise<PainelRecomprar> {
  return dados(await api.get("/orders/iris-painel/recomprar", { params: params(k), signal }));
}

export async function lerBriefing(k: ChaveDoPainel, signal?: AbortSignal): Promise<BriefingDaIris> {
  return dados(await api.get("/orders/iris-painel/briefing", { params: params(k), signal }));
}

export async function lerAnalise(k: ChaveDoPainel, signal?: AbortSignal): Promise<AnaliseDoPainel> {
  return dados(await api.get("/orders/iris-painel/analisa", { params: params(k), signal }));
}

/** «Criar pedido com N produtos»: um RASCUNHO do REP (o `id` torna o clique idempotente). */
export async function criarRascunhoDoPainel(
  k: Required<ChaveDoPainel>,
  itens: { produto: string; quantidade: string }[],
  id: string,
): Promise<Rascunho> {
  return dados(
    await api.post("/orders/iris-painel/rascunho", {
      cliente: k.cliente,
      industria: k.industria,
      tabela: k.tabela,
      itens,
      id,
    }),
  );
}

/** Mensagem do servidor (`mensagem`), ou a genérica. */
export function mensagemDoPainel(e: unknown, generica: string): string {
  const m = (e as { response?: { data?: { mensagem?: unknown } } })?.response?.data?.mensagem;
  return typeof m === "string" && m ? m : generica;
}

/** Os itens marcados, na ordem da lista, com a quantidade que o REP deixou (texto). Puro. */
export function itensMarcados(
  itens: readonly { codigo: string; quantidade: string }[],
  marcados: ReadonlySet<string>,
  quantidades: Readonly<Record<string, string>>,
): { produto: string; quantidade: string }[] {
  return itens
    .filter((i) => marcados.has(i.codigo))
    .map((i) => ({
      produto: i.codigo,
      quantidade: (quantidades[i.codigo] ?? i.quantidade).trim(),
    }));
}

import { api } from "@/lib/api";

/* ============================================================
   Conta-corrente das representadas (P4) — contrato HTTP de `/financeiro/conta-corrente/*`. SÓ MASTER (o servidor barra com 403;
   o menu só mostra a janela ao administrador). Todo número chega PRONTO do servidor (texto); a tela não calcula dinheiro.
   ============================================================ */

export interface LinhaDaConta {
  chave: string;
  industria: number;
  industria_nome: string;
  competencia: string;
  competencia_txt: string;
  fechada: boolean;
  notas: number;
  na_fila: number;
  pendentes: number;
  a_fechar: number;
  base: string;
  base_txt: string;
  apurado: string;
  apurado_txt: string;
  faturado: string;
  faturado_txt: string;
  recebido: string;
  recebido_txt: string;
  a_faturar: string;
  a_faturar_txt: string;
  a_receber: string;
  a_receber_txt: string;
  pendente_valor_txt: string;
  situacao: string;
  pode_fechar: boolean;
  pode_reabrir: boolean;
}

export interface ContaCorrente {
  de: string;
  ate: string;
  periodo_txt: string;
  linhas: LinhaDaConta[];
  total: {
    base_txt: string;
    apurado_txt: string;
    faturado_txt: string;
    recebido_txt: string;
    a_faturar_txt: string;
    a_receber_txt: string;
    na_fila: number;
    notas: number;
  };
  escrita: { disponivel: boolean; motivo: string | null };
  vazio: string;
  aviso: string;
}

export interface NotaDaApuracao {
  chave: string;
  pedido: string;
  lancto: number;
  nf: string;
  data: string;
  cliente: string;
  base_txt: string;
  percentual_txt: string;
  valor_txt: string;
  classe: string;
  classe_txt: string;
  na_fila: boolean;
}

export interface NotasDaCompetencia {
  industria: number;
  competencia: string;
  competencia_txt: string;
  notas: NotaDaApuracao[];
  vazio: string;
}

export interface NotaDaFila {
  chave: string;
  industria_nome: string;
  competencia_txt: string;
  pedido: string;
  nf: string;
  data: string;
  cliente: string;
  base_txt: string;
  motivo: string;
}

export interface FilaSemPercentual {
  de: string;
  ate: string;
  truncado: boolean;
  notas: NotaDaFila[];
  vazio: string;
  aviso: string;
}

export interface PreviaDoFechamento {
  industria: number;
  competencia: string;
  notas: number;
  valor: string;
  valor_txt: string;
  esperado: { notas: number; valor: string };
  pode_fechar: boolean;
  motivo: string | null;
  texto: string;
}

export interface ResultadoDoFechamento {
  industria: number;
  competencia: string;
  notas: number;
  mensagem: string;
}

const unwrap = <T>(r: { data: { data: T } }): T => r.data.data;
const BASE = "/financeiro/conta-corrente";

export async function lerContaCorrente(de: string, ate: string): Promise<ContaCorrente> {
  return unwrap(await api.get(BASE, { params: { de: de || undefined, ate: ate || undefined } }));
}

export async function lerNotas(
  industria: number,
  competencia: string,
): Promise<NotasDaCompetencia> {
  return unwrap(await api.get(`${BASE}/notas`, { params: { industria, competencia } }));
}

export async function lerFila(de: string, ate: string): Promise<FilaSemPercentual> {
  return unwrap(
    await api.get(`${BASE}/fila`, { params: { de: de || undefined, ate: ate || undefined } }),
  );
}

export async function previaDoFechamento(
  industria: number,
  competencia: string,
): Promise<PreviaDoFechamento> {
  return unwrap(await api.get(`${BASE}/fechamento`, { params: { industria, competencia } }));
}

export async function fecharCompetencia(p: PreviaDoFechamento): Promise<ResultadoDoFechamento> {
  return unwrap(
    await api.post(`${BASE}/fechar`, {
      industria: p.industria,
      competencia: p.competencia,
      esperado: p.esperado,
    }),
  );
}

export async function reabrirCompetencia(
  industria: number,
  competencia: string,
  motivo: string,
): Promise<ResultadoDoFechamento> {
  return unwrap(await api.post(`${BASE}/reabrir`, { industria, competencia, motivo }));
}

/** A frase do servidor num erro (403/409/422), ou uma frase honesta quando não há. */
export function mensagemDoErroDaConta(e: unknown): string {
  const r = (e as { response?: { data?: { message?: unknown } } })?.response;
  const m = r?.data?.message;
  if (typeof m === "string" && m.trim()) return m;
  return "Não foi possível concluir agora. Tente de novo em instantes.";
}

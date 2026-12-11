import { api } from "@/lib/api";
import { mensagemDoErro, normalizarErro, type Rascunho } from "./api";
import type { LinhaDoArquivo } from "./importarArquivo";

/* ============================================================
   Cliente HTTP do funil «Importar para o pedido» (Onda R4 B2) — contrato do servidor em
   `backend/src/modules/orders/importar/importar.service.ts` (B1). A tela só MOSTRA: estado, motivo, regra, preço do motor,
   divergência e contadores vêm prontos do servidor. Aqui não há conta: só o corpo e a leitura da resposta.
   ============================================================ */

export type EstadoDaLinha = "casado" | "aproximado" | "nao_encontrado" | "invalida";

export interface LinhaCasada {
  /** posição na importação (1 = primeira linha ENVIADA) */
  linha: number;
  codigo: string | null;
  descricao: string | null;
  quantidade: string | null;
  quantidade_txt: string | null;
  estado: EstadoDaLinha;
  regra: string | null;
  regra_txt: string | null;
  /** produto SEMPRE com código */
  produto: { codigo: string; nome: string | null } | null;
  motivo: string | null;
  preco: string | null;
  preco_txt: string | null;
  preco_arquivo: string | null;
  preco_arquivo_txt: string | null;
  preco_diverge: boolean;
  aceito: boolean;
  repetido: boolean;
}

export interface ItemDaImportacao {
  produto: string;
  nome: string | null;
  quantidade: string;
  quantidade_txt: string;
  linhas: number[];
  quantidades_txt: string[];
  repetido: boolean;
  preco: string | null;
  preco_txt: string | null;
}

export interface ResumoDaImportacao {
  linhas: number;
  casados: number;
  aproximados: number;
  aceitos: number;
  nao_encontrados: number;
  invalidas: number;
  repetidos: number;
  itens: number;
}

export interface ResultadoDoCasar {
  tabela: string;
  regra_do_repetido: string;
  linhas: LinhaCasada[];
  itens: ItemDaImportacao[];
  resumo: ResumoDaImportacao;
}

export interface ResultadoDoRascunho {
  rascunho: Rascunho;
  fora: LinhaCasada[];
  itens: ItemDaImportacao[];
  resumo: ResumoDaImportacao;
}

export interface ChaveDoImportar {
  cliente: number;
  industria: number;
  tabela: string;
}

/** Linhas lidas → corpo do servidor (quantidade e preço como vieram: texto ou o número da planilha). */
export function corpoDasLinhas(linhas: readonly LinhaDoArquivo[]): Record<string, unknown>[] {
  return linhas.map((l) => ({
    codigo: l.codigo,
    quantidade: l.quantidade,
    ...(l.descricao ? { descricao: l.descricao } : {}),
    ...(l.preco !== undefined && l.preco !== null ? { preco: l.preco } : {}),
  }));
}

const dados = <T>(r: { data: { data: T } }): T => r.data.data;

export async function conferirImportacao(
  k: ChaveDoImportar,
  linhas: readonly LinhaDoArquivo[],
  aceitos: readonly number[],
  signal?: AbortSignal,
): Promise<ResultadoDoCasar> {
  return dados(
    await api.post(
      "/orders/importar/casar",
      { ...k, linhas: corpoDasLinhas(linhas), aceitos: [...aceitos] },
      { signal },
    ),
  );
}

/** Cria o rascunho (origem `importacao`). `id` = uuid gerado UMA vez por conferência: repetir devolve o mesmo rascunho. */
export async function criarRascunhoDaImportacao(
  k: ChaveDoImportar,
  linhas: readonly LinhaDoArquivo[],
  aceitos: readonly number[],
  id: string,
): Promise<ResultadoDoRascunho> {
  return dados(
    await api.post(
      "/orders/importar/rascunho",
      { ...k, linhas: corpoDasLinhas(linhas), aceitos: [...aceitos], id },
      { headers: { "Idempotency-Key": id } },
    ),
  );
}

/* ---- apresentação (sem conta) ---- */

export const ROTULO_DO_ESTADO: Record<EstadoDaLinha, string> = {
  casado: "Casado",
  aproximado: "Aproximado",
  nao_encontrado: "Não encontrado",
  invalida: "Inválida",
};

export type FiltroDaPrevia = "todas" | EstadoDaLinha;

export function filtrarPrevia(linhas: LinhaCasada[], f: FiltroDaPrevia): LinhaCasada[] {
  return f === "todas" ? linhas : linhas.filter((l) => l.estado === f);
}

/**
 * Texto do repetido para a linha (regra + linhas de origem do arquivo + quantidades), do item consolidado que o servidor
 * devolveu. `origemDe` traduz a posição na importação para a linha do arquivo.
 */
export function textoDoRepetido(
  l: LinhaCasada,
  itens: readonly ItemDaImportacao[],
  regra: string,
  origemDe: (linha: number) => number,
): string {
  if (!l.repetido || !l.produto) return "";
  const it = itens.find((i) => i.produto.trim().toUpperCase() === l.produto!.codigo.toUpperCase());
  if (!it) return regra;
  const ls = it.linhas.map(origemDe).join(", ");
  const qs = it.quantidades_txt.length > 0 ? ` (${it.quantidades_txt.join(" · ")})` : "";
  return `${regra} — linhas ${ls}${qs}; entra ${it.quantidade_txt}`;
}

/** Por que «Criar rascunho» está bloqueado (texto para a tela), ou `null` quando pode. */
export function bloqueioDoRascunho(
  r: ResultadoDoCasar | null,
  origemDe: (linha: number) => number,
): string | null {
  if (!r) return "Confira o arquivo primeiro.";
  const inv = r.linhas.find((l) => l.estado === "invalida");
  if (inv)
    return `${r.resumo.invalidas} linha(s) inválida(s) bloqueiam o rascunho — ex.: linha ${origemDe(inv.linha)} do arquivo: ${inv.motivo ?? "inválida"}. Corrija no arquivo ou exclua a linha.`;
  if (r.resumo.itens === 0)
    return r.resumo.aproximados > 0
      ? "Nenhum produto casado: marque «aceitar» nos aproximados que conferem."
      : "Nenhum produto do arquivo foi encontrado nesta indústria.";
  return null;
}

/** Mensagem para a tela: a do servidor, em frase de REP onde a casa já traduz (trava de escrita 403, sem rede). */
export function mensagemDoImportar(e: unknown): string {
  return mensagemDoErro(normalizarErro(e));
}

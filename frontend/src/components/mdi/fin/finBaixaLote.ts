/* ============================================================
   finBaixaLote — lógica PURA da BAIXA EM LOTE (FIN item 3, 03/11/2026). Funcionalidade NOVA do V2 (o V1 não tem).
   Regras (conservadoras — a validar pelo Hamilton):
   - só QUITAÇÃO TOTAL de parcela ABERTA, pelo saldo em aberto do servidor (sem baixa parcial, sem juros, sem desconto:
     quem precisa disso baixa a parcela individualmente);
   - mesma data, mesma conta de caixa/banco e mesma observação para todas as parcelas do lote;
   - seleção na lista de contas (checkbox por linha + "selecionar visíveis"); a gaveta mostra as parcelas ABERTAS das
     contas marcadas e deixa marcadas por padrão só as que vencem no período filtrado na lista;
   - o valor de cada parcela e o total vêm da PRÉVIA do servidor (simular=1); o que o usuário confirma é o que o
     servidor recalcula e confere na gravação (`total_esperado`).
   Tudo em CENTAVOS inteiros.
   ============================================================ */
import { saldoAbertoDaConta } from "./finLogica";

/** Limites espelhados do servidor (baixa-lote.ts) */
export const BAIXA_LOTE_MAX_PARCELAS = 200;
/** quantas contas marcadas a gaveta consegue abrir de uma vez (uma consulta de detalhe por conta) */
export const BAIXA_LOTE_MAX_CONTAS = 100;

type Linha = Record<string, unknown>;

/** A conta da lista pode entrar numa baixa em lote? (não cancelada, não quitada, com saldo em aberto) */
export function contaElegivel(
  conta: Linha,
  statusQuitado: string,
  campoAcumulado: string,
): boolean {
  const st = String(conta.status ?? "");
  if (st === "CANCELADO" || st === statusQuitado) return false;
  return Math.round(saldoAbertoDaConta(conta, campoAcumulado) * 100) > 0;
}

export type ParcelaDaConta = {
  parcelaId: number;
  contaId: number;
  contaDescricao: string;
  favorecido: string;
  numero: number;
  vencimento: string; // AAAA-MM-DD
  valorCentavos: number;
  quitadoCentavos: number;
};

/** Parcelas ABERTAS (ABERTO, VENCIDO ou sem status) de uma conta carregada de GET /contas-*\/:id. */
export function parcelasAbertasDaConta(
  detalhe: Linha,
  campoQuitado: string,
  favorecido: string,
): ParcelaDaConta[] {
  if (String(detalhe.status ?? "") === "CANCELADO") return [];
  const lista = Array.isArray(detalhe.parcelas) ? (detalhe.parcelas as Linha[]) : [];
  const out: ParcelaDaConta[] = [];
  for (const p of lista) {
    const st = String(p.status ?? "ABERTO") || "ABERTO";
    if (st !== "ABERTO" && st !== "VENCIDO") continue;
    const valor = Math.round(Number(p.valor) * 100);
    const quit = Math.round((Number(p[campoQuitado]) || 0) * 100);
    if (!(valor - quit > 0)) continue;
    out.push({
      parcelaId: Number(p.id),
      contaId: Number(detalhe.id),
      contaDescricao: String(detalhe.descricao ?? ""),
      favorecido,
      numero: Number(p.numero_parcela),
      vencimento: String(p.data_vencimento ?? "").slice(0, 10),
      valorCentavos: valor,
      quitadoCentavos: quit,
    });
  }
  return out.sort((a, b) =>
    a.vencimento < b.vencimento ? -1 : a.vencimento > b.vencimento ? 1 : a.numero - b.numero,
  );
}

/** Parcelas marcadas por padrão: as que vencem dentro do período filtrado na lista (inclusive nas pontas). */
export function marcadasPorPadrao(
  parcelas: ParcelaDaConta[],
  de: string,
  ate: string,
): Set<number> {
  const ids = parcelas
    .filter((p) => p.vencimento >= de && p.vencimento <= ate)
    .map((p) => p.parcelaId);
  return new Set(ids.slice(0, BAIXA_LOTE_MAX_PARCELAS));
}

/* ————————————————— seleção na lista ————————————————— */

export type EstadoMarca = "nenhum" | "alguns" | "todos";

/** Estado do "selecionar visíveis": só as linhas ELEGÍVEIS visíveis contam. */
export function estadoDosVisiveis(
  selecionadas: ReadonlySet<number>,
  visiveisElegiveis: readonly number[],
): EstadoMarca {
  if (visiveisElegiveis.length === 0) return "nenhum";
  const n = visiveisElegiveis.filter((id) => selecionadas.has(id)).length;
  return n === 0 ? "nenhum" : n === visiveisElegiveis.length ? "todos" : "alguns";
}

/** Clique no "selecionar visíveis": se todas as visíveis já estão marcadas, desmarca-as; senão marca todas.
 *  Nunca mexe nas marcadas que não estão visíveis (ficaram de uma busca anterior). Respeita o limite de contas. */
export function alternarVisiveis(
  selecionadas: ReadonlySet<number>,
  visiveisElegiveis: readonly number[],
  limite = BAIXA_LOTE_MAX_CONTAS,
): Set<number> {
  const novo = new Set(selecionadas);
  if (estadoDosVisiveis(selecionadas, visiveisElegiveis) === "todos") {
    for (const id of visiveisElegiveis) novo.delete(id);
    return novo;
  }
  for (const id of visiveisElegiveis) {
    if (novo.size >= limite) break;
    novo.add(id);
  }
  return novo;
}

/** Marca/desmarca UMA linha (respeita o limite de contas). */
export function alternarUma(
  selecionadas: ReadonlySet<number>,
  id: number,
  limite = BAIXA_LOTE_MAX_CONTAS,
): Set<number> {
  const novo = new Set(selecionadas);
  if (novo.has(id)) novo.delete(id);
  else if (novo.size < limite) novo.add(id);
  return novo;
}

/** Só as marcadas que ainda existem e continuam elegíveis na lista atual (a lista recarrega e muda). */
export function manterElegiveis(
  selecionadas: ReadonlySet<number>,
  elegiveisAgora: readonly number[],
): Set<number> {
  const ok = new Set(elegiveisAgora);
  return new Set([...selecionadas].filter((id) => ok.has(id)));
}

/* ————————————————— prévia ————————————————— */

export type ParcelaPrevia = {
  id_parcela: number;
  ok: boolean;
  erro: string | null;
  saldo_centavos: number;
};
export type PreviaServidor = {
  simulacao: boolean;
  total_parcelas: number;
  parcelas_com_erro: number;
  total_centavos: number;
  pode_gravar: boolean;
  caixa: { id: number; nome: string; saldo_atual_centavos: number; saldo_apos_centavos: number };
  parcelas: ParcelaPrevia[];
};

/** Assinatura do que seria enviado: mudou, a prévia e a chave de envio não valem mais. */
export const assinaturaBaixa = (ids: readonly number[], data: string, caixa: string, obs: string) =>
  JSON.stringify([[...ids].sort((a, b) => a - b), data, caixa, obs.trim()]);

/** A prévia está de acordo com o que está na tela agora? */
export function previaVale(
  previa: { sig: string; dados: PreviaServidor } | null,
  sigAtual: string,
): previa is { sig: string; dados: PreviaServidor } {
  return previa != null && previa.sig === sigAtual;
}

/** Aviso (não bloqueia) quando uma baixa de PAGAMENTO deixaria o caixa negativo. */
export function avisoCaixaNegativo(
  modo: "pagar" | "receber",
  p: PreviaServidor | null,
): string | null {
  if (!p || modo !== "pagar") return null;
  return p.caixa.saldo_apos_centavos < 0
    ? "Atenção: depois desta baixa o saldo da conta de caixa/banco fica negativo."
    : null;
}

import type { TransmissaoDoPedido } from "./api";

/* ============================================================
   Troca de cliente e lista de rascunhos (Onda 1 B2) — só TEXTO e regra de habilitação; nenhuma conta de dinheiro:
   a diferença, os totais e o preço de cada item vêm prontos do servidor.
   ============================================================ */

const norm = (s: string | null | undefined) => (s ?? "").trim().toUpperCase();

/** Situações que não trocam de cliente (faturado, legado, excluído). Conveniência de tela: o servidor repete a conferência. */
const SEM_TROCA = ["F", "L", "E", "X"];

/**
 * Habilita «Trocar cliente» (pedido GRAVADO): enquanto o pedido puder ser editado. Transmitido pede Reabrir antes (RN-103).
 * Faturado/legado/excluído não troca: o caminho é «Duplicar para outro cliente».
 */
export function habilitacaoDaTroca(
  situacao: string,
  transmissao?: TransmissaoDoPedido | null,
): { ok: boolean; motivo?: string } {
  const s = norm(situacao);
  if (SEM_TROCA.includes(s))
    return {
      ok: false,
      motivo:
        "Pedido faturado ou excluído não troca de cliente. Use «Duplicar para outro cliente».",
    };
  if (!transmissao) return { ok: false, motivo: "Conferindo o registro de envio…" };
  if (transmissao.estado === "transmitido")
    return {
      ok: false,
      motivo: "O pedido já foi enviado à indústria. Reabra a transmissão para trocar o cliente.",
    };
  return { ok: true };
}

/** «Duplicar para outro cliente» cria um RASCUNHO: vale para qualquer pedido que ainda existe. */
export function habilitacaoDaDuplicacao(situacao: string): { ok: boolean; motivo?: string } {
  return SEM_TROCA.slice(2).includes(norm(situacao))
    ? { ok: false, motivo: "Um pedido excluído não se duplica: restaure-o antes." }
    : { ok: true };
}

/** O sinal da diferença que o servidor mandou, para a palavra e a cor (negativo = mais barato). Só olha o texto. */
export function sentidoDaDiferenca(dif: string | null | undefined): "menor" | "maior" | "igual" {
  const t = (dif ?? "").trim();
  if (t === "" || /^-?0+(\.0+)?$/.test(t)) return "igual";
  return t.startsWith("-") ? "menor" : "maior";
}

const ORIGENS: Record<string, string> = {
  janela: "Digitado na janela",
  duplicacao: "Duplicado de outro pedido",
  importacao: "Importação",
  iris: "Preparado pela IRIS",
};

/** Como a lista de rascunhos fala da origem de cada um (os 4 valores do banco; outro valor aparece como veio). */
export const rotuloDaOrigem = (origem: string | null | undefined): string =>
  ORIGENS[origem ?? ""] ?? (origem || "—");

import { toast } from "sonner";
import { api } from "@/lib/api";

/**
 * F10e-1: o «Imprimir» pode abrir o PDF gerado NO SERVIDOR (`GET /orders/:p/:i/documento.pdf`, o pedido GRAVADO).
 * Interruptor DESLIGADO por padrão: só liga com `VITE_PEDIDO_PDF_SERVIDOR=1` no build (o Hamilton aprova o PDF primeiro;
 * depois disso a folha da tela `PedidoImpressao` é aposentada). O PDF vem com o cabeçalho de autenticação (blob), nunca com
 * token na URL. A tela não monta texto nem formata dinheiro do documento.
 */
export const PDF_SERVIDOR_LIGADO: boolean = import.meta.env["VITE_PEDIDO_PDF_SERVIDOR"] === "1";

export const MSG_JANELA_BLOQUEADA =
  "O navegador bloqueou a janela do PDF. Permita pop-ups para este site ou clique em «Abrir PDF».";

/** O blob do PDF vive este tempo; o aviso do botão «Abrir PDF» dura MENOS, para o botão nunca apontar para URL revogada. */
export const VIDA_DO_BLOB_MS = 10 * 60_000;
export const VIDA_DO_AVISO_MS = 8 * 60_000;
export const MSG_PDF_FALHOU = "Não foi possível gerar o PDF do pedido agora.";

/** Janela bloqueada nas duas tentativas: o REP é AVISADO e ganha um botão (o clique é um gesto, então abre). */
function avisarJanelaBloqueada(url: string): void {
  toast.error(MSG_JANELA_BLOQUEADA, {
    duration: VIDA_DO_AVISO_MS,
    action: { label: "Abrir PDF", onClick: () => window.open(url, "_blank") },
  });
}

/**
 * Texto de erro do SERVIDOR (mensagem de REP, p.ex. 503 `DOCUMENTO_OCUPADO`). Com `responseType: "blob"` o corpo do erro
 * também chega como Blob: lê o texto e o JSON. Sem mensagem do servidor, a genérica (a do PDF, ou a que o chamador der: o
 * arquivo do portal da indústria usa a mesma leitura).
 */
export async function mensagemDoErroDoPdf(
  e: unknown,
  generica: string = MSG_PDF_FALHOU,
): Promise<string> {
  try {
    const dados = (e as { response?: { data?: unknown } })?.response?.data;
    const bruto = typeof Blob !== "undefined" && dados instanceof Blob ? await dados.text() : dados;
    const o = typeof bruto === "string" ? JSON.parse(bruto) : bruto;
    const m = (o as { mensagem?: unknown; message?: unknown } | null)?.mensagem;
    if (typeof m === "string" && m.trim() !== "") return m;
  } catch {
    /* corpo ilegível: cai na genérica */
  }
  return generica;
}

export async function abrirPdfDoPedido(
  pedido: string,
  industria: number | string,
  formato?: string,
): Promise<void> {
  // 1ª tentativa DENTRO do gesto do clique (antes de qualquer await); chamada fora de clique pode vir null
  const aba = window.open("", "_blank");
  try {
    const r = await api.get<Blob>(
      `/orders/${encodeURIComponent(pedido)}/${encodeURIComponent(String(industria))}/documento.pdf`,
      { responseType: "blob", params: formato ? { formato } : undefined },
    );
    const url = URL.createObjectURL(new Blob([r.data], { type: "application/pdf" }));
    setTimeout(() => URL.revokeObjectURL(url), VIDA_DO_BLOB_MS);
    if (aba) {
      aba.location.href = url;
      return;
    }
    // 2ª tentativa; se também falhar, avisa (nunca fica em silêncio)
    if (!window.open(url, "_blank")) avisarJanelaBloqueada(url);
  } catch (e) {
    aba?.close();
    toast.error(await mensagemDoErroDoPdf(e));
  }
}

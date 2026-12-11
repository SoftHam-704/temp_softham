import * as React from "react";
import { baixarPdfDoPedido, normalizarErro, ErroDoPdf } from "@/lib/pedido/api";

/* ============================================================
   PedidoPdfWindow (F10e-4) — o PDF do pedido GRAVADO, gerado no servidor, numa janela MDI (visualizador do navegador
   embutido; imprimir sai de lá). O blob é buscado com o cabeçalho de autenticação: NUNCA token na URL. Só leitura.
   Janela singleton: quem a abre põe um carimbo `abrirEm` no `ctx`; reabrir o MESMO pedido depois de editá-lo busca o PDF de
   novo (o carimbo entra nas dependências do efeito). O nº do pedido fica visível dentro da janela; sem `ctx` o estado é honesto.
   ============================================================ */

interface CtxPdf {
  pedido: string;
  industria: number;
  /** muda a cada pedido de abertura (força nova busca do PDF) */
  abrirEm?: number;
}

export function PedidoPdfWindow({ ctx }: { ctx?: unknown }) {
  const c = ctx as CtxPdf | undefined;
  const [url, setUrl] = React.useState<string | null>(null);
  const [erro, setErro] = React.useState("");

  React.useEffect(() => {
    if (!c?.pedido) return;
    let vivo = true;
    let criada: string | null = null;
    setUrl(null);
    setErro("");
    baixarPdfDoPedido(c.pedido, c.industria)
      .then((pdf) => {
        if (!vivo) return;
        criada = URL.createObjectURL(pdf.blob);
        setUrl(criada);
      })
      .catch(
        (e) => vivo && setErro(e instanceof ErroDoPdf ? e.message : normalizarErro(e).mensagem),
      );
    return () => {
      vivo = false;
      if (criada) URL.revokeObjectURL(criada);
    };
  }, [c?.pedido, c?.industria, c?.abrirEm]);

  if (!c?.pedido)
    return (
      <p style={{ padding: 16 }} data-testid="pedido-pdf-sem-ctx">
        Nenhum pedido foi indicado para abrir o PDF. Abra-o pela lista de pedidos ou pelo diálogo de
        envio.
      </p>
    );
  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%" }}>
      <div
        data-testid="pedido-pdf-titulo"
        style={{ padding: "6px 12px", fontSize: 13, fontWeight: 700 }}
      >
        PDF do pedido {c.pedido}
      </div>
      {erro ? (
        <p role="alert" data-testid="pedido-pdf-erro" style={{ padding: 16 }}>
          {erro}
        </p>
      ) : !url ? (
        <p style={{ padding: 16 }} data-testid="pedido-pdf-carregando">
          Gerando o PDF do pedido gravado…
        </p>
      ) : (
        <iframe
          title={`Pedido ${c.pedido}`}
          src={url}
          data-testid="pedido-pdf-frame"
          style={{ width: "100%", flex: 1, border: 0 }}
        />
      )}
    </div>
  );
}

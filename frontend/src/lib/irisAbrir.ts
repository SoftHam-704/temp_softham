/**
 * Abre o modal da IRIS (montado no chrome — `components/IrisChrome.tsx`) a partir de qualquer botão.
 * A IRIS NÃO é janela MDI desde 2026-08-25 (modal exclusivo): `openWindow("iris-chat")` não faz nada e era o
 * motivo de o botão do cabeçalho só funcionar pelo Ctrl+K.
 */
export const EVENTO_ABRIR_IRIS = "repone:abrir-iris";

export function abrirIris(): void {
  window.dispatchEvent(new Event(EVENTO_ABRIR_IRIS));
}

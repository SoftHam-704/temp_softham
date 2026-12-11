import { useEffect, type RefObject } from "react";

/**
 * Fecha um painel flutuante (dropdown, popover) ao clicar FORA dele e com Esc.
 * `ref` é o contêiner que envolve o botão E o painel — clicar no botão não conta como "fora".
 * Só escuta enquanto `aberto` (nenhum listener global parado quando fechado).
 */
export function useDismiss(
  ref: RefObject<HTMLElement | null>,
  aberto: boolean,
  fechar: () => void,
) {
  useEffect(() => {
    if (!aberto) return;
    const fora = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) fechar();
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") fechar();
    };
    document.addEventListener("mousedown", fora);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", fora);
      document.removeEventListener("keydown", esc);
    };
  }, [ref, aberto, fechar]);
}

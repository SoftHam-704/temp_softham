import * as React from "react";
import { reservaSobOChip } from "@/lib/mdiGeometria";

/**
 * F9c (29/11/2026): quanto o fundo de uma caixa (o conteúdo de uma janela MDI) precisa RESERVAR para o chip flutuante da
 * barra de tarefas (`MdiTaskbar`, marcado com `data-mdi-taskbar`) não cobrir nada. Mede os dois retângulos reais
 * (`reservaSobOChip`) e remede quando a caixa ou o chip mudam de tamanho, a tela muda, a janela é arrastada ou
 * maximizada (o estilo da janela MDI muda) ou um arraste termina. A medida é da caixa de BORDA (que o padding não muda):
 * sem laço de realimentação.
 *
 * Devolve o `ref` de callback (a caixa pode trocar — carregando → documento — e a medida acompanha) e os px a reservar
 * (0 = o chip não alcança a caixa). Quem usa põe os px como padding inferior.
 */
export function useReservaDoChip(): [(el: HTMLElement | null) => void, number] {
  const [el, setEl] = React.useState<HTMLElement | null>(null);
  const [px, setPx] = React.useState(0);
  React.useLayoutEffect(() => {
    if (!el) return;
    let quadro = 0;
    const medir = () => {
      const chip = document.querySelector("[data-mdi-taskbar]");
      const r = el.isConnected
        ? reservaSobOChip(el.getBoundingClientRect(), chip?.getBoundingClientRect() ?? null)
        : 0;
      setPx((antes) => (antes === r ? antes : r));
    };
    const agendar = () => {
      cancelAnimationFrame(quadro);
      quadro = requestAnimationFrame(medir);
    };
    medir();
    const ro = new ResizeObserver(agendar);
    ro.observe(el);
    const chip = document.querySelector("[data-mdi-taskbar]");
    if (chip) ro.observe(chip);
    const janela = el.closest("[data-mdi-window]");
    const mo = new MutationObserver(agendar);
    if (janela) mo.observe(janela, { attributes: true, attributeFilter: ["style", "class"] });
    window.addEventListener("resize", agendar);
    document.addEventListener("pointerup", agendar);
    return () => {
      cancelAnimationFrame(quadro);
      ro.disconnect();
      mo.disconnect();
      window.removeEventListener("resize", agendar);
      document.removeEventListener("pointerup", agendar);
    };
  }, [el]);
  return [setEl, px];
}

import * as React from "react";

/* ============================================================
   useElementSize — o tamanho medido (px reais) de um elemento, acompanhando
   o redimensionamento (ResizeObserver). Base do viewBox "1 unidade = 1px" dos
   gráficos de linha do BI (ver o comentário de `idxFromClientX` em
   homeVitaisShared.tsx).

   O ref devolvido é de CALLBACK (o elemento vira estado), nunca `useRef` +
   efeito de deps `[]`. Bug de produção de 30/11/2026 (card 02 da home do
   Rodrigo, gráfico da corrida em branco): o CorridaMesChart chama este hook e
   ANTES de montar o <div ref> devolve o esqueleto de «carregando». Com
   `useRef`, o efeito rodava uma vez só, no 1º render — ref ainda nulo —, e
   nunca mais: quando a série chegava e o <div> montava, ninguém o media,
   W/H ficavam 0 e o <svg> nunca nascia (o título, a legenda e a frase, fora
   do svg, apareciam). Dependia de quem chegava primeiro: série já em cache =
   gráfico; série atrasada = buraco. Com o ref de callback, cada elemento que
   monta (inclusive o novo, depois de trocar o mês) dispara a medida.
   Prova: useElementSize.test.ts.
   ============================================================ */
export function useElementSize<T extends HTMLElement = HTMLDivElement>() {
  const [el, setEl] = React.useState<T | null>(null);
  const [size, setSize] = React.useState({ w: 0, h: 0 });
  const ref = React.useCallback((node: T | null) => setEl(node), []);
  React.useLayoutEffect(() => {
    if (!el) return;
    const measure = () => {
      const r = el.getBoundingClientRect();
      setSize({ w: r.width, h: r.height });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [el]);
  return [ref, size] as const;
}

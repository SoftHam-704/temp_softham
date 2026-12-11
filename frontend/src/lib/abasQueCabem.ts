import * as React from "react";

/* ============================================================
   ABAS QUE CABEM (F10, 29/11/2026) — numa barra de abas que a janela pode estreitar, quais abas ficam na barra e quais
   vão para o menu «Mais». Geometria de TELA (nenhum número de negócio): a lógica é pura e testada; o gancho só mede.
   Primeiro uso: a barra de seções do «Fechamento do mês» (`fech/FechKit.tsx`, FechAbas).
   ============================================================ */

/**
 * Quais abas cabem na barra. `larguras` = a largura de cada aba, na ordem; `mais` = a do botão «Mais» (com o vão);
 * `livre` = a largura útil da barra; `aberta` = o índice da aba aberta (-1 = nenhuma). Tudo cabe → todas. Senão, as
 * primeiras que cabem com o «Mais» ao lado — e a aba ABERTA sempre na barra (ela toma o lugar da última que caberia).
 * Devolve os índices visíveis, em ordem; nunca uma lista vazia se houver aba aberta.
 */
export function abasQueCabem(
  larguras: number[],
  mais: number,
  livre: number,
  aberta: number,
): number[] {
  const todas = larguras.map((_, i) => i);
  const soma = (ix: number[]) => ix.reduce((t, i) => t + larguras[i], 0);
  if (soma(todas) <= livre) return todas;
  for (let k = larguras.length - 1; k >= 1; k--) {
    let vis = todas.slice(0, k);
    if (aberta >= 0 && !vis.includes(aberta)) vis = [...todas.slice(0, k - 1), aberta];
    if (soma(vis) + mais <= livre) return vis;
  }
  return aberta >= 0 ? [aberta] : todas.slice(0, 1);
}

/**
 * Mede e decide: `faixa` = a barra (largura útil = clientWidth menos o padding horizontal); `medida` = um recipiente com
 * UMA cópia invisível de cada aba, na ordem, e por último a cópia do botão «Mais». Remede quando a barra muda de tamanho
 * (a janela foi redimensionada), quando as cópias mudam (a fonte carregou) e quando a aba aberta ou a lista mudam. `vao` = o espaço entre a última aba e o «Mais».
 */
export function useAbasQueCabem(
  faixa: React.RefObject<HTMLElement | null>,
  medida: React.RefObject<HTMLElement | null>,
  quantas: number,
  aberta: number,
  vao = 6,
): number[] {
  const [visiveis, setVisiveis] = React.useState<number[]>(() =>
    Array.from({ length: quantas }, (_, i) => i),
  );
  React.useLayoutEffect(() => {
    const f = faixa.current;
    const m = medida.current;
    if (!f || !m) return;
    const calcular = () => {
      const copias = [...m.children] as HTMLElement[];
      const larguras = copias.slice(0, quantas).map((c) => c.getBoundingClientRect().width);
      const mais = copias[quantas]?.getBoundingClientRect().width ?? 0;
      const cs = getComputedStyle(f);
      const livre = f.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
      const vis = abasQueCabem(larguras, mais + vao, livre, aberta);
      setVisiveis((antes) => (antes.join(",") === vis.join(",") ? antes : vis));
    };
    calcular();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(calcular);
    ro.observe(f);
    ro.observe(m); // as cópias mudam de largura quando a fonte termina de carregar

    return () => ro.disconnect();
  }, [faixa, medida, quantas, aberta, vao]);
  return visiveis;
}

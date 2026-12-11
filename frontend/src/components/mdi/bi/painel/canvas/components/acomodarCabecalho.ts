/**
 * Cabeçalho do cartão com título que conclui: o título tem de caber INTEIRO. Ordem de cessão, por medida real do
 * cabeçalho (sem limiar em pixels), cada passo provado por tentativa síncrona no DOM:
 *   1) o selo de métrica vira ícone (`data-selo-compacto`);
 *   2) o seletor Gráfico|Tabela vira ícones (`data-seletor-compacto`);
 *   3) só então o título quebra em até 2 linhas (`data-duas-linhas`; D-BI-05).
 * Se nem assim couber, o cabeçalho leva `data-titulo-nao-cabe` (a medição de tela acusa).
 * "Corta" = uma linha com reticências (largura) OU várias linhas com line-clamp (altura).
 */
export function cortaTitulo(h3: HTMLElement): boolean {
  return h3.scrollWidth > h3.clientWidth + 1 || h3.scrollHeight > h3.clientHeight + 1;
}

const MARCAS = [
  "data-selo-compacto",
  "data-seletor-compacto",
  "data-duas-linhas",
  "data-titulo-nao-cabe",
];

export function acomodarCabecalho(cab: HTMLElement): () => void {
  const acomodar = () => {
    const h3 = cab.querySelector<HTMLElement>("h3[data-titulo-conclui], h3[data-titulo-cartao]");
    if (!h3) return;
    for (const m of MARCAS) cab.removeAttribute(m);
    const passos = [
      cab.querySelector("[data-selo-metrica]") ? "data-selo-compacto" : null,
      cab.querySelector("[data-seletor-visao]") ? "data-seletor-compacto" : null,
      "data-duas-linhas",
    ];
    let coube = !cortaTitulo(h3);
    for (const marca of passos) {
      if (coube) break;
      if (!marca) continue;
      cab.setAttribute(marca, "");
      coube = !cortaTitulo(h3);
    }
    if (!coube) cab.setAttribute("data-titulo-nao-cabe", "");
    // a forma do selo (para teste e medição): quem manda é o cabeçalho
    for (const s of cab.querySelectorAll("[data-selo-metrica]"))
      s.setAttribute("data-selo-forma", cab.hasAttribute("data-selo-compacto") ? "icone" : "texto");
  };
  acomodar();
  const ro = new ResizeObserver(acomodar);
  ro.observe(cab);
  // controles que entram/saem depois (seletor com as visões carregadas, selo, texto do título): refaz
  const mo = new MutationObserver(acomodar);
  mo.observe(cab, { childList: true, subtree: true, characterData: true });
  void document.fonts?.ready.then(acomodar);
  return () => {
    ro.disconnect();
    mo.disconnect();
  };
}

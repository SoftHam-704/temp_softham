import React, { useLayoutEffect, useRef, useState } from "react";
import { Info } from "lucide-react";
import { T } from "../tokens";
import { dicaDoSelo, textoDoSelo, type MotivoDaMetrica } from "../metricaDosCartoes";

/**
 * O selo vira só o ícone quando o título do cartão não caberia inteiro com o texto do selo. Conta pura (testável): o
 * título natural (largura que ele ocupa sem cortar) contra o espaço que ele TEM com o selo em texto. Não há limiar fixo em
 * pixels: o espaço sai do cabeçalho real, medido, e vale nos dois modos (não oscila).
 */
export function precisaCompactar(tituloNatural: number, espacoDoTitulo: number): boolean {
  return tituloNatural > espacoDoTitulo + 0.5;
}

/**
 * Selo de métrica (D-BI-09): o cartão não segue a chave do topo e o diz, com o motivo. É INFORMAÇÃO, não alerta: tom
 * neutro (texto de rótulo e borda do próprio cartão, que trocam junto com a superfície), 12px, sem fundo próprio, então o
 * contraste é o do rótulo da superfície (provado em `biSuperficies.test.ts`). Aparece no foco (tabIndex 0) e no mouse.
 * Em cartão estreito (o título truncaria) mostra só o ícone; o texto completo fica no title/aria e o título fica inteiro.
 * `soIcone` força a forma curta (teste).
 */
export const SeloDeMetrica: React.FC<{
  selo: MotivoDaMetrica | null | undefined;
  soIcone?: boolean;
  /**
   * Fora de um cabeçalho de cartão (as janelas Briefing e Evolução, J2): vira ícone quando o selo em texto não cabe na
   * largura do elemento que o contém. Sem esta opção o comportamento é o de sempre (só o título do cartão decide).
   */
  ajustarAoPai?: boolean;
}> = ({ selo, soIcone, ajustarAoPai }) => {
  const ref = useRef<HTMLSpanElement>(null);
  const gemeo = useRef<HTMLSpanElement>(null);
  const [curto, setCurto] = useState(false);
  const curtoRef = useRef(false);

  useLayoutEffect(() => {
    const el = ref.current;
    if (el && ajustarAoPai) {
      const pai = el.parentElement;
      if (!pai) return;
      const medirPai = () => {
        const cheia = gemeo.current?.getBoundingClientRect().width ?? 0;
        const precisa = cheia > pai.clientWidth + 0.5;
        curtoRef.current = precisa;
        setCurto(precisa);
      };
      medirPai();
      const ro = new ResizeObserver(medirPai);
      ro.observe(pai);
      return () => ro.disconnect();
    }
    const cab = el?.closest("header");
    const h3 = cab?.querySelector("h3");
    if (!el || !cab || !h3) return;
    // cabeçalho que se acomoda sozinho (acomodarCabecalho): ele manda na forma do selo, por CSS
    if (cab.classList.contains("group/cab")) return;
    // só título de uma linha (truncado com reticências) pode perder letras; o de duas linhas quebra, não corta
    if (getComputedStyle(h3).textOverflow !== "ellipsis") return;
    const medir = () => {
      const cheia = gemeo.current?.getBoundingClientRect().width ?? 0;
      const atual = el.getBoundingClientRect().width;
      // espaço do título com o selo em TEXTO = o que ele tem hoje + o que o selo devolve se estiver curto
      const espaco = h3.clientWidth + (curtoRef.current ? Math.max(0, cheia - atual) : 0);
      const precisa = precisaCompactar(h3.scrollWidth, espaco);
      curtoRef.current = precisa;
      setCurto(precisa);
    };
    medir();
    const ro = new ResizeObserver(medir);
    ro.observe(cab);
    return () => ro.disconnect();
  }, [selo, ajustarAoPai]);
  if (!selo) return null;
  const texto = selo.texto ?? textoDoSelo(selo.metrica);
  const dica = dicaDoSelo(selo);
  const icone = soIcone || curto;
  return (
    <>
      <span
        ref={ref}
        role="note"
        tabIndex={0}
        title={dica}
        aria-label={dica}
        data-selo-metrica={selo.metrica}
        data-selo-forma={icone ? "icone" : "texto"}
        className="mt-0.5 inline-flex h-5 shrink-0 cursor-help items-center gap-1 rounded border px-1.5 text-[12px] leading-5 whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--bi-cyan)]"
        style={{ borderColor: T.borda, color: T.textoFraco }}
      >
        <Info size={12} aria-hidden />
        {!icone && <span className="group-data-[selo-compacto]/cab:hidden">{texto}</span>}
      </span>
      {/* gêmeo invisível: a largura do selo em texto, para saber quanto espaço ele devolve ao título quando vira ícone */}
      <span
        ref={gemeo}
        aria-hidden
        className="pointer-events-none invisible absolute inline-flex h-5 items-center gap-1 px-1.5 text-[12px] whitespace-nowrap"
      >
        <Info size={12} />
        {texto}
      </span>
    </>
  );
};

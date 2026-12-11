import { createContext, useContext } from "react";
import type { DimFiltravel, Interativo } from "../../engine/types";
import type { FiltroGlobal } from "../../filtros/tipos";
import { selecionadosDe, type ChaveDeItem } from "../filtros/interativo";

/** Quem escuta o clique do gráfico: a casca troca o filtro global. Sem provedor (construtor, testes) o gráfico só desenha. */
export interface FiltroInterativo {
  filtro: FiltroGlobal;
  aoFiltrar: (dim: DimFiltravel, chave: ChaveDeItem, soma: boolean) => void;
}
export const FiltroInterativoContext = createContext<FiltroInterativo | null>(null);

/** Foco visível do item clicável (mesmo contorno dos slicers). */
export const CLASSE_DO_ITEM =
  "cursor-pointer outline-none focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--bi-cyan)]";
/** Os demais itens, quando algum está filtrado. */
export const OPACIDADE_ESMAECIDO = 0.38;

export interface ItemInterativo {
  clicavel: boolean;
  selecionado: boolean;
  /** Algum item DESTE gráfico está filtrado: os demais esmaecem. */
  esmaecido: boolean;
  dica: string;
  /** Atributos de acessibilidade + mouse + teclado (Enter/Espaço) para o elemento do item. */
  atributos: Record<string, unknown>;
  /** Só o clique, para elementos que não aceitam atributos de botão (fatias e barras do Recharts). */
  ativar: (soma: boolean) => void;
}

/** Estado interativo de um gráfico: `null` quando o gráfico não filtra (sem `interativo` ou sem provedor). */
export function useInterativo(
  inter: Interativo | undefined,
): ((i: number, rotulo: string) => ItemInterativo) | null {
  const ctx = useContext(FiltroInterativoContext);
  if (!inter || !ctx) return null;
  const sel = selecionadosDe(ctx.filtro, inter.filtraPor);
  const algum = inter.chaves.some((c) => c != null && sel.includes(c));
  return (i, rotulo) => {
    const chave = inter.chaves[i] ?? null;
    if (chave == null) {
      const dica = inter.semChave?.[i] ?? "Este item não filtra.";
      return {
        clicavel: false,
        selecionado: false,
        esmaecido: algum,
        dica: `${rotulo}: ${dica}`,
        atributos: { title: `${rotulo}: ${dica}`, "aria-disabled": true },
        ativar: () => {},
      };
    }
    const selecionado = sel.includes(chave);
    const dica = selecionado
      ? `${rotulo}: filtrado. Clique para tirar o filtro; Ctrl+clique tira só este.`
      : `${rotulo}: clique para filtrar; Ctrl+clique soma ao filtro.`;
    const ativar = (soma: boolean) => ctx.aoFiltrar(inter.filtraPor, chave, soma);
    return {
      clicavel: true,
      selecionado,
      esmaecido: algum && !selecionado,
      dica,
      ativar,
      atributos: {
        role: "button",
        tabIndex: 0,
        "aria-pressed": selecionado,
        title: dica,
        onClick: (e: { ctrlKey: boolean; metaKey: boolean }) => ativar(e.ctrlKey || e.metaKey),
        onKeyDown: (e: {
          key: string;
          ctrlKey: boolean;
          metaKey: boolean;
          preventDefault: () => void;
        }) => {
          if (e.key !== "Enter" && e.key !== " ") return;
          e.preventDefault();
          ativar(e.ctrlKey || e.metaKey);
        },
      },
    };
  };
}

import { createContext, useContext } from "react";
import type { Superficie } from "./superficies";

/**
 * As superfícies da aba aberta, por id do cartão (F3 do BI no padrão da IRIS). Quem decide é `superficiesDosCartoes`
 * (função pura); os cartões só LEEM. Fora de um provedor (Montar gráfico, Meus gráficos), todo cartão é a base escura.
 */
export const SuperficiesDaAba = createContext<ReadonlyMap<string, Superficie>>(new Map());

export function useSuperficie(id: string | undefined): Superficie {
  const mapa = useContext(SuperficiesDaAba);
  return (id && mapa.get(id)) || "escura";
}

/** Fundo do cartão: o degradê da superfície (`--bi-sup-bg`, posto pelo CSS em `[data-superficie]`) ou o cartão de sempre. */
export const FUNDO_DO_CARTAO = "var(--bi-sup-bg, var(--bi-card))";

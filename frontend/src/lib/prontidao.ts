import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import type { WindowKey } from "@/lib/mdi";

/**
 * Check-list dos cadastros (Utilitários, 04/12/2026) — o espelho do `GET /prontidao` (backend
 * `modules/prontidao/prontidao.service.ts`, a FONTE ÚNICA, a mesma da tool `prontidao_dos_cadastros` da IRIS).
 * Cada item é uma condição do sistema em agregado, nunca uma lista de registros (Hamilton: «nada individual»).
 */
export type NivelDaProntidao = "essencial" | "plenitude";
export type EstadoDaProntidao = "completo" | "parcial" | "vazio" | "sem_base";

export interface ItemDaProntidao {
  id: string;
  nivel: NivelDaProntidao;
  titulo: string;
  unidade: string;
  base: number;
  ok: number;
  falta: number;
  estado: EstadoDaProntidao;
  destrava: string;
  usadoEm: string[];
  comoResolver: string;
  janela: WindowKey;
  nota?: string;
}

export interface Prontidao {
  escopo: "empresa" | "carteira";
  geradoEm: string;
  itens: ItemDaProntidao[];
  resumo: Record<NivelDaProntidao, { completos: number; total: number }>;
}

export function useProntidao() {
  return useQuery({
    queryKey: ["prontidao"],
    queryFn: async (): Promise<Prontidao> => (await api.get("/prontidao")).data.data as Prontidao,
    staleTime: 60_000,
  });
}

/** Percentual inteiro, sem arredondar para 100 o que ainda falta (99,6% mostra 99%). */
export function pctDaProntidao(ok: number, base: number): number {
  if (base <= 0) return 0;
  return ok >= base ? 100 : Math.floor((ok / base) * 100);
}

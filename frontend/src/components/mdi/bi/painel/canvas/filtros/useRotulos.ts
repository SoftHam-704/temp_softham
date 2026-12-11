import { useCallback, useEffect, useRef, useState } from "react";
import type { FiltroGlobal } from "../../filtros/tipos";
import type { Servicos } from "../servicos";

export type DimComNome = "industria" | "cliente" | "vendedor";
type Nomes = Record<DimComNome, Record<string, string>>;
const VAZIO: Nomes = { industria: {}, cliente: {}, vendedor: {} };
const DIMS: DimComNome[] = ["industria", "cliente", "vendedor"];

/**
 * Nomes dos ids do filtro. O que o usuário escolheu num slicer já é conhecido (`registrar`); o que vem da URL é
 * buscado em UM pedido só (`rotulosDoFiltro`) e só para os ids que faltam. Falha não repete em laço.
 */
export function useRotulos(servicos: Servicos, filtro: FiltroGlobal) {
  const [nomes, setNomes] = useState<Nomes>(VAZIO);
  const tentados = useRef(new Set<string>());
  const vivo = useRef(true);
  useEffect(() => {
    vivo.current = true;
    return () => {
      vivo.current = false;
    };
  }, []);

  const faltam: Partial<Record<DimComNome, number[]>> = {};
  for (const d of DIMS)
    for (const id of filtro[d] ?? [])
      if (nomes[d][String(id)] === undefined && !tentados.current.has(`${d}:${id}`))
        (faltam[d] ??= []).push(id);
  const pedido = JSON.stringify(faltam);

  useEffect(() => {
    const ids = JSON.parse(pedido) as Partial<Record<DimComNome, number[]>>;
    if (!Object.keys(ids).length) return;
    for (const d of DIMS) for (const id of ids[d] ?? []) tentados.current.add(`${d}:${id}`);
    void servicos
      .rotulos(ids)
      .then((r) => {
        if (!vivo.current || !r.dadosReais || !r.ok) return;
        setNomes((p) => ({
          industria: { ...p.industria, ...r.rotulos.industria },
          cliente: { ...p.cliente, ...r.rotulos.cliente },
          vendedor: { ...p.vendedor, ...r.rotulos.vendedor },
        }));
      })
      .catch(() => {});
  }, [pedido, servicos]);

  const registrar = useCallback((dim: DimComNome, rotulos: Record<string, string>) => {
    setNomes((p) => ({ ...p, [dim]: { ...p[dim], ...rotulos } }));
  }, []);
  const rotuloDe = useCallback((dim: DimComNome, id: number) => nomes[dim][String(id)], [nomes]);

  return { rotuloDe, registrar };
}

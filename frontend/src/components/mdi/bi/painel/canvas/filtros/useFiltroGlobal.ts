import { useCallback, useMemo, useRef, useState } from "react";
import { chaveDoFiltro } from "../../rotinas/entrada";
import type { FiltroGlobal } from "../../filtros/tipos";
import { canonico } from "./url";

/** De onde o filtro vem e para onde vai: a URL na aplicação; memória nos testes e onde não há roteador. */
export interface OrigemDoFiltro {
  filtro: FiltroGlobal;
  definir: (f: FiltroGlobal) => void;
}

/** Quantos filtros estão ativos: cada dimensão conta 1; o período (anos e/ou meses) conta 1. */
export function contarAtivos(f: FiltroGlobal): number {
  let n = f.anos?.length || f.meses?.length ? 1 : 0;
  for (const k of ["industria", "cliente", "vendedor", "uf", "rede", "linha"] as const)
    if (f[k]?.length) n++;
  return n;
}

/**
 * O estado do filtro global. Sempre em forma canônica; `chave` identifica o filtro (cache e recarga). Sem `origem`
 * guarda em memória (nada persiste em localStorage, em nenhum caso).
 */
export function useFiltroGlobal(origem?: OrigemDoFiltro) {
  const [local, setLocal] = useState<FiltroGlobal>({});
  const bruto = origem ? origem.filtro : local;
  const filtro = useMemo(() => canonico(bruto), [bruto]);
  const chave = chaveDoFiltro(filtro);
  const atual = useRef(filtro);
  atual.current = filtro;
  const gravar = origem ? origem.definir : setLocal;

  const definir = useCallback(
    (parcial: FiltroGlobal) => gravar(canonico({ ...atual.current, ...parcial })),
    [gravar],
  );
  const limpar = useCallback(() => gravar({}), [gravar]);

  return { filtro, chave, ativos: contarAtivos(filtro), definir, limpar };
}

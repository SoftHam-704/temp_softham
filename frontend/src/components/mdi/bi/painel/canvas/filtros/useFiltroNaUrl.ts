import { useNavigate, useSearch } from "@tanstack/react-router";
import { useCallback, useMemo } from "react";
import type { FiltroGlobal } from "../../filtros/tipos";
import type { OrigemDoFiltro } from "./useFiltroGlobal";
import { buscaDoFiltro, filtroDaBusca } from "./url";

/** O filtro global na URL da rota `/`: troca de filtro SUBSTITUI a entrada do histórico (`replace`). */
export function useFiltroNaUrl(): OrigemDoFiltro {
  const busca = useSearch({ strict: false }) as Record<string, unknown>;
  const navigate = useNavigate();
  const texto = JSON.stringify(busca);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const filtro = useMemo(() => filtroDaBusca(busca), [texto]);
  const definir = useCallback(
    (f: FiltroGlobal) => {
      void navigate({
        to: "/",
        search: ((prev: Record<string, unknown>) => {
          const resto = { ...prev };
          for (const k of ["a", "m", "ind", "cli", "ven", "uf", "rede", "lin"]) delete resto[k];
          return { ...resto, ...buscaDoFiltro(f) };
        }) as never,
        replace: true,
      });
    },
    [navigate],
  );
  return { filtro, definir };
}

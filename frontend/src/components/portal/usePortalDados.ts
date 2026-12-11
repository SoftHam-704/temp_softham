import { useEffect, useState } from "react";
import { ErroDoPortal, chamarPortal } from "./portalApi";

export interface EstadoDeDados<T> {
  dados: T | null;
  carregando: boolean;
  erro: ErroDoPortal | null;
}

/**
 * Leitura (GET) do portal. `caminho` nulo = nada a buscar (ex.: ainda sem indústria). Trocou o caminho, a busca anterior é
 * cancelada e o resultado velho some (nunca mostra dado de outra indústria). `aoErro` deixa a página reagir ao link vencido.
 */
export function usePortalDados<T>(
  token: string | null,
  caminho: string | null,
  aoErro?: (e: ErroDoPortal) => void,
  /** muda = busca de novo o MESMO caminho (ex.: depois de enviar um pedido) */
  recarga = 0,
): EstadoDeDados<T> {
  const [estado, setEstado] = useState<EstadoDeDados<T>>({
    dados: null,
    carregando: caminho !== null,
    erro: null,
  });

  useEffect(() => {
    if (!token || caminho === null) {
      setEstado({ dados: null, carregando: false, erro: null });
      return;
    }
    const ctl = new AbortController();
    setEstado({ dados: null, carregando: true, erro: null });
    chamarPortal<T>(token, "GET", caminho, { sinal: ctl.signal })
      .then((r) => setEstado({ dados: r.dados, carregando: false, erro: null }))
      .catch((e: unknown) => {
        if (e instanceof DOMException && e.name === "AbortError") return;
        const erro =
          e instanceof ErroDoPortal
            ? e
            : new ErroDoPortal("outro", "Não foi possível concluir agora. Tente de novo.");
        setEstado({ dados: null, carregando: false, erro });
        aoErro?.(erro);
      });
    return () => ctl.abort();
    // `aoErro` é estável na página (useCallback); refazer só quando muda o link ou o caminho
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, caminho, recarga]);

  return estado;
}

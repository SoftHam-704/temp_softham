import { useEffect, useRef, useState } from "react";

export type Resultado<T> = { ok: true; dado: T } | { ok: false; erro: string };

/** `chave` = a consulta (filtro canônico + cliente) para a qual o dado foi calculado; outra que a atual = ainda velho. */
export type EstadoDaCarga<T> =
  | { estado: "carregando" }
  | { estado: "erro"; erro: string }
  | { estado: "pronto"; dado: T; chave: string };

const MSG_FALHA = "Não consegui falar com a fonte de dados agora.";

/**
 * Carga assíncrona de UM cartão, independente das outras: refaz quando a `chave` muda, descarta a resposta de uma chave que
 * já não é a atual (sem corrida) e mantém o dado anterior (esmaecido, pela `chave`) até o novo chegar. `chave` nula = parado.
 */
export function useCarga<T>(chave: string | null, buscar: () => Promise<Resultado<T>>) {
  const [estado, setEstado] = useState<EstadoDaCarga<T>>({ estado: "carregando" });
  const [tentativa, setTentativa] = useState(0);
  const buscarRef = useRef(buscar);
  buscarRef.current = buscar;

  useEffect(() => {
    if (chave === null) return;
    let vale = true;
    setEstado((p) => (p.estado === "pronto" ? p : { estado: "carregando" }));
    buscarRef
      .current()
      .then((r) => {
        if (!vale) return;
        setEstado(
          r.ok ? { estado: "pronto", dado: r.dado, chave } : { estado: "erro", erro: r.erro },
        );
      })
      .catch(() => {
        if (vale) setEstado({ estado: "erro", erro: MSG_FALHA });
      });
    return () => {
      vale = false;
    };
  }, [chave, tentativa]);

  return { estado, tentarDeNovo: () => setTentativa((n) => n + 1) };
}

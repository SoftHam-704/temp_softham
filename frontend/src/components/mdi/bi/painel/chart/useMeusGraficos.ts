import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useAuthStore } from "@/stores/useAuthStore";
import {
  alternarFixado,
  gravarSalvos,
  lerSalvos,
  ordenar,
  remover,
  renomear,
  salvar,
  type GraficoSalvo,
} from "./salvos";
import {
  armazemDoUsuario,
  chaveDosMeusGraficos,
  donoConhecido,
  localStorageSeguro,
} from "./meusGraficosArmazem";

export { chaveDosMeusGraficos } from "./meusGraficosArmazem";

/** D-07: "Meus gráficos" no navegador, POR USUÁRIO E EMPRESA (`bi:meus-graficos:<empresa>:<usuário>`). */
export function useMeusGraficos() {
  const usuarioId = useAuthStore((s) => s.user?.id);
  const schema = useAuthStore((s) => s.tenantConfig?.schema);
  const chave = chaveDosMeusGraficos(schema, usuarioId);
  const dono = donoConhecido(schema, usuarioId);
  const [lista, setLista] = useState<GraficoSalvo[]>([]);
  const [persistiu, setPersistiu] = useState(dono);
  const atual = useRef<GraficoSalvo[]>([]);

  const armazem = useCallback(
    () => (dono ? armazemDoUsuario(chave, localStorageSeguro) : null),
    [chave, dono],
  );

  useEffect(() => {
    // Troca de usuário ou de empresa: a lista do outro NUNCA fica na tela.
    const lida = lerSalvos(armazem());
    atual.current = lida;
    setLista(lida);
    setPersistiu(dono);
  }, [armazem, dono]);

  const aplicar = useCallback(
    (nova: GraficoSalvo[]) => {
      atual.current = nova;
      setLista(nova);
      setPersistiu(gravarSalvos(armazem(), nova));
    },
    [armazem],
  );

  return useMemo(
    () => ({
      lista: ordenar(lista),
      /** `false` = o navegador não aceitou guardar: o gráfico vale só até fechar a página. */
      persistiu,
      /** Devolve o nome do gráfico antigo descartado para abrir espaço, se houve. */
      salvar: (novo: GraficoSalvo): string | undefined => {
        const r = salvar(atual.current, novo);
        aplicar(r.lista);
        return r.descartado?.nome;
      },
      alternarFixado: (id: string) => aplicar(alternarFixado(atual.current, id)),
      renomear: (id: string, nome: string) => aplicar(renomear(atual.current, id, nome)),
      remover: (id: string) => aplicar(remover(atual.current, id)),
    }),
    [lista, persistiu, aplicar],
  );
}

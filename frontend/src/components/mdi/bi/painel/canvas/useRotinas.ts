import { useCallback, useEffect, useRef, useState } from "react";
import type { FiltroGlobal } from "../filtros/tipos";
import { chaveDoFiltro } from "../rotinas/entrada";
import type { Metrica, Rotina, RotinaId } from "../rotinas/tipos";
import { abasDoResumo, type AbaView } from "./mapeamento";
import type { Servicos } from "./servicos";

/**
 * `chave` = o filtro (canônico) + a métrica para os quais o conteúdo foi calculado; diferente da atual = ainda velho
 * (esmaecido). A chave do topo (Valores · Peças · Pedidos) entra aqui: trocar a métrica é trocar o pedido, e o conteúdo
 * da outra métrica fica guardado por baixo do esmaecimento, sem piscar o painel inteiro.
 */
export type EstadoDoResumo =
  | { estado: "carregando" }
  | { estado: "erro"; erro: string }
  | { estado: "pronto"; abas: AbaView[]; chave: string };

export type EstadoDaAba =
  | { estado: "carregando" }
  | { estado: "erro"; erro: string }
  | { estado: "pronto"; rotina: Rotina; chave: string };

const MSG_FALHA = "Não consegui falar com a fonte de dados agora.";

/**
 * As abas (resumo vivo) e o conteúdo de cada uma (carregado sob demanda e guardado POR FILTRO). Trocou o filtro: o
 * conteúdo anterior continua na tela, esmaecido, até o novo chegar (skeleton só na primeira carga). Resposta de um
 * filtro que já não é o atual é descartada (sem corrida). Não existe modo exemplo: sem fonte de dados, o servidor
 * responde com erro e a tela mostra a saída em linguagem de produto.
 * Estado manual (não react-query): a casca é testada sem provedor e o ciclo "exemplo/erro/tentar de novo" é próprio dela.
 */
export function useRotinas(
  servicosReais: Servicos,
  filtro: FiltroGlobal,
  metrica: Metrica = "valores",
) {
  const chave = `${chaveDoFiltro(filtro)}|${metrica}`;
  const [resumo, setResumo] = useState<EstadoDoResumo>({ estado: "carregando" });
  const [porAba, setPorAba] = useState<Partial<Record<RotinaId, EstadoDaAba>>>({});
  const ativos = useRef<Servicos>(servicosReais);
  const noAr = useRef<Partial<Record<RotinaId, string>>>({});
  const vivo = useRef(true);
  const atual = useRef({ chave, filtro, metrica });
  atual.current = { chave, filtro, metrica };

  useEffect(() => {
    vivo.current = true;
    return () => {
      vivo.current = false;
    };
  }, []);

  const carregarResumo = useCallback(async (zerar = false) => {
    const { chave: k, filtro: f, metrica: m } = atual.current;
    // Com conteúdo antigo na tela, ele fica (esmaecido); só a primeira carga (ou "tentar de novo") mostra o esqueleto.
    setResumo((p) => (p.estado === "pronto" && !zerar ? p : { estado: "carregando" }));
    try {
      const r = await ativos.current.resumo(f, m);
      if (!vivo.current || atual.current.chave !== k) return;
      if (!r.dadosReais)
        return setResumo({
          estado: "erro",
          erro: "A fonte de dados não está configurada neste servidor.",
        });
      if (!r.ok) return setResumo({ estado: "erro", erro: r.erro });
      setResumo({ estado: "pronto", abas: abasDoResumo(r.abas), chave: k });
    } catch {
      if (vivo.current && atual.current.chave === k) setResumo({ estado: "erro", erro: MSG_FALHA });
    }
  }, []);

  // Roda na primeira carga e a cada troca de filtro.
  useEffect(() => {
    void carregarResumo();
  }, [carregarResumo, chave]);

  const carregarAba = useCallback(async (id: RotinaId) => {
    const { chave: k, filtro: f, metrica: m } = atual.current;
    if (noAr.current[id] === k) return;
    noAr.current[id] = k;
    setPorAba((p) => (p[id]?.estado === "pronto" ? p : { ...p, [id]: { estado: "carregando" } }));
    let novo: EstadoDaAba;
    try {
      const r = await ativos.current.rotina(id, f, m);
      novo = !r.dadosReais
        ? { estado: "erro", erro: "A fonte de dados não está configurada neste servidor." }
        : !r.ok
          ? { estado: "erro", erro: r.erro }
          : { estado: "pronto", rotina: r.rotina, chave: k };
    } catch {
      novo = { estado: "erro", erro: MSG_FALHA };
    }
    if (noAr.current[id] === k) delete noAr.current[id];
    if (vivo.current && atual.current.chave === k) setPorAba((p) => ({ ...p, [id]: novo }));
  }, []);

  /** Abre a aba: consulta na primeira vez, depois de erro, ou quando o que está guardado é de outro filtro. */
  const abrir = useCallback(
    (id: RotinaId, atuais: Partial<Record<RotinaId, EstadoDaAba>>) => {
      const a = atuais[id];
      if (!a || a.estado === "erro" || (a.estado === "pronto" && a.chave !== atual.current.chave))
        void carregarAba(id);
    },
    [carregarAba],
  );

  return {
    servicos: servicosReais,
    resumo,
    porAba,
    chave,
    abrir,
    carregarAba,
    tentarResumoDeNovo: () => carregarResumo(true),
  };
}

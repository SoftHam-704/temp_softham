import { useCallback, useRef, useState } from "react";
import type { Resposta } from "../engine/types";
import type { FonteDeDados } from "../chart/fonte";
import type { Sugestao } from "../chart/sugestoes";
import type { ChartSpec } from "../chart/spec";
import type { FiltroGlobal } from "../filtros/tipos";
import {
  concluir,
  falhar,
  MOTIVOS_DE_FALHA,
  recarregar,
  registrar,
  type Entrada,
} from "./mapeamento";
import type { Servicos } from "./servicos";

const MSG_FALHA = "Não consegui responder agora. Tente de novo em instantes.";

/**
 * As perguntas da sessão. Cada uma guarda a SUA resposta (reabrir não consulta de novo); uma resposta em voo nunca é
 * perdida ao trocar de tela. Recusa por limite de dado é resposta (tela de recusa); falha do Jev/da consulta é erro.
 * Cada pergunta herda o filtro global em vigor QUANDO é feita e guarda esse filtro na entrada ("tentar de novo" o repete).
 */
export function useConversa(servicos: Servicos, fonte: FonteDeDados, filtro: FiltroGlobal = {}) {
  const [entradas, setEntradas] = useState<Entrada[]>([]);
  const [ativaId, setAtivaId] = useState<number | null>(null);
  const contador = useRef(0);
  const mostradas = useRef<string[]>([]);
  const emVoo = useRef(0);
  const [ocupado, setOcupado] = useState(false);

  const lembrar = (r: Resposta) => {
    if (r.descobertas?.length)
      mostradas.current = [...mostradas.current, ...r.descobertas.map((x) => x.id)];
  };

  const rodar = useCallback(
    async (id: number, pergunta: string, filtroDaPergunta: FiltroGlobal, origem?: ChartSpec) => {
      emVoo.current += 1;
      setOcupado(true);
      const contexto = { fonte, jaMostradas: mostradas.current, filtro: filtroDaPergunta };
      try {
        if (origem) {
          const r = await servicos.responderSpec(origem, contexto);
          lembrar(r);
          setEntradas((l) => concluir(l, id, r));
        } else {
          const saida = await servicos.responder(pergunta, contexto);
          if (saida.tipo === "recusa" && MOTIVOS_DE_FALHA.has(saida.motivo)) {
            setEntradas((l) => falhar(l, id, saida.resposta.texto));
          } else {
            lembrar(saida.resposta);
            setEntradas((l) => concluir(l, id, saida.resposta));
          }
        }
      } catch (e) {
        setEntradas((l) => falhar(l, id, e instanceof Error && e.message ? e.message : MSG_FALHA));
      } finally {
        emVoo.current -= 1;
        if (emVoo.current === 0) setOcupado(false);
      }
    },
    [servicos, fonte],
  );

  const iniciar = useCallback(
    (pergunta: string, origem?: ChartSpec) => {
      const id = ++contador.current;
      setEntradas((l) =>
        registrar(l, {
          id,
          pergunta,
          filtro,
          estado: "carregando",
          ...(origem ? { origem } : {}),
        }),
      );
      setAtivaId(id);
      void rodar(id, pergunta, filtro, origem);
    },
    [rodar, filtro],
  );

  const perguntar = useCallback((texto: string) => iniciar(texto.trim()), [iniciar]);
  const perguntarSugestao = useCallback((s: Sugestao) => iniciar(s.rotulo, s.spec), [iniciar]);
  const perguntarSpec = useCallback(
    (rotulo: string, spec: ChartSpec) => iniciar(rotulo, spec),
    [iniciar],
  );

  /** "Tentar de novo": roda a mesma pergunta na mesma entrada. */
  const tentarDeNovo = useCallback(
    (id: number) => {
      const e = entradas.find((x) => x.id === id);
      if (!e) return;
      setEntradas((l) => recarregar(l, id));
      void rodar(id, e.pergunta, e.filtro ?? {}, e.origem);
    },
    [entradas, rodar],
  );

  /** Resposta que não veio de uma pergunta (o gráfico montado no construtor): entra no histórico já pronta. */
  const adicionarPronta = useCallback((pergunta: string, resposta: Resposta) => {
    const id = ++contador.current;
    setEntradas((l) => registrar(l, { id, pergunta, estado: "pronto", resposta }));
    setAtivaId(id);
  }, []);

  const atualizar = useCallback((fn: (l: Entrada[]) => Entrada[]) => setEntradas(fn), []);
  const ativa = entradas.find((e) => e.id === ativaId);

  return {
    entradas,
    ativa,
    ativaId,
    ocupado,
    perguntar,
    perguntarSugestao,
    perguntarSpec,
    tentarDeNovo,
    adicionarPronta,
    reabrir: setAtivaId,
    atualizar,
  };
}

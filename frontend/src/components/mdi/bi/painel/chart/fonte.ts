/**
 * De onde vêm os números do gráfico livre: SEMPRE do servidor (`/bi/painel/*`). O espelho do RepOne não tem modo
 * "planilha de exemplo": ou há fonte de dados, ou há um erro explícito em linguagem de produto.
 *
 * `executar(spec)` devolve uma promessa de `ChartResult`; o servidor valida a spec e nunca recebe SQL.
 */
import { useEffect, useMemo, useState } from "react";

import type { OpcoesDeExecucao } from "../filtros/pergunta";
import { postar } from "../api/cliente";
import type { RespostaContexto, RespostaGrafico, RespostaOpcoes } from "../api/tipos";
import type { ContextoDoDado } from "./interpretar";
import type { ChartResult } from "./run";
import { comMemoria } from "./memoria";
import type { ChartSpec } from "./spec";

export interface OpcoesDeFiltro {
  industrias: string[];
  ufs: string[];
  clientes: Array<{ cod: number; nome: string }>;
}
export interface FonteDeDados {
  /** `real` = base de dados da empresa. */
  estado: "carregando" | "real" | "erro";
  erro?: string;
  ctx: ContextoDoDado | null;
  opcoes: OpcoesDeFiltro | null;
  /** `opc` = filtro global da pergunta livre (o servidor o aplica). */
  executar: (spec: ChartSpec, opc?: OpcoesDeExecucao) => Promise<ChartResult>;
}

type Estado = Pick<FonteDeDados, "estado" | "erro" | "ctx" | "opcoes">;

/** O que a resolução da fonte precisa de fora: as duas leituras do servidor. Injetável para teste. */
export interface DependenciasDaFonte {
  contexto: () => Promise<RespostaContexto>;
  opcoes: () => Promise<RespostaOpcoes>;
}

const dependenciasReais: DependenciasDaFonte = {
  contexto: () => postar<RespostaContexto>("/contexto", {}),
  opcoes: () => postar<RespostaOpcoes>("/opcoes-grafico", {}),
};

const SEM_FONTE = (erro: string): Estado => ({ estado: "erro", erro, ctx: null, opcoes: null });

/** Decide a fonte: o contexto de datas e os nomes (indústrias, clientes) vêm do servidor. */
export async function resolverFonte(
  deps: DependenciasDaFonte = dependenciasReais,
): Promise<{ estado: Estado }> {
  try {
    const c = await deps.contexto();
    if (!c.dadosReais) return { estado: SEM_FONTE("A fonte de dados não está configurada.") };
    if (!c.ok) return { estado: SEM_FONTE(c.erro) };
    const o = await deps.opcoes();
    if (!o.dadosReais || !o.ok)
      return {
        estado: SEM_FONTE(o.dadosReais ? o.erro : "A fonte de dados não respondeu."),
      };
    return {
      estado: {
        estado: "real",
        ctx: {
          min: c.min,
          max: c.max,
          ...(c.ultimoDia ? { ultimoDia: c.ultimoDia } : {}),
          ...(c.futuros ? { futuros: c.futuros } : {}),
          ...(c.fonteDosDados ? { fonteDosDados: c.fonteDosDados } : {}),
          ...(c.atualizadoEm ? { atualizadoEm: c.atualizadoEm, idadeMin: c.idadeMin ?? 0 } : {}),
        },
        opcoes: { industrias: o.industrias, ufs: o.ufs, clientes: o.clientes },
      },
    };
  } catch {
    return { estado: SEM_FONTE("Não consegui falar com a fonte de dados agora.") };
  }
}

export function useFonteDeDados(deps: DependenciasDaFonte = dependenciasReais): FonteDeDados {
  const [e, setE] = useState<Estado>({ estado: "carregando", ctx: null, opcoes: null });

  useEffect(() => {
    let vivo = true;
    void resolverFonte(deps).then((r) => {
      if (vivo) setE(r.estado);
    });
    return () => {
      vivo = false;
    };
  }, [deps]);

  const executar = useMemo(() => {
    if (e.estado === "real")
      return comMemoria(async (spec, opc) => {
        const r = await postar<RespostaGrafico>("/grafico", {
          spec,
          ...(opc?.filtro ? { filtro: opc.filtro } : {}),
          ...(opc?.periodo ? { periodo: opc.periodo } : {}),
        });
        if (!r.dadosReais) throw new Error("A fonte de dados não respondeu.");
        if (!r.ok) throw new Error(r.erro);
        return r.resultado;
      });
    return () => Promise.reject(new Error(e.erro ?? "A fonte de dados ainda não está pronta."));
  }, [e.estado, e.erro]);

  return useMemo(() => ({ ...e, executar }), [e, executar]);
}

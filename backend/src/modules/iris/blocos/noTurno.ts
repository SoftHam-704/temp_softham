/**
 * O caminho do `blocos_v1` DENTRO DO TURNO do chat (F2.5; contrato §2.2, §2.3.2, §2.5, §2.7): captura por chamada,
 * escolha do construtor por tool e montagem do envelope validado. O `chat.controller.ts` só liga estas funções (e só
 * quando `caminhoDeBlocosAtivo`); nada aqui escreve no socket nem lê request: quem emite o evento é o chat, na ordem
 * certa (depois do último `delta`/`tool_result`, antes do `done`).
 *
 * Regras que este arquivo faz valer (os testes provam):
 *  - CAPTURA POR CHAMADA: chave `ferramenta:callId`. Nunca «a última por vaga» (aceite 5: duas chamadas da mesma tool
 *    dão blocos e fontes distintos).
 *  - `medido_em` = a hora do `onToolResult` (ISO UTC com `Z`); o fechamento troca pelo `geradoEm` dele (em `montarFontes`).
 *  - ESCOLHA DO CONSTRUTOR por um MAPA DECLARADO tool → construtor(es) (a escolha do ambiente mora dentro de
 *    `finalizarObjetosDaPonte`, que mistura request, antecipação e texto do modelo: não é pura, não se reaproveita).
 *    Tool com fonte e sem construtor próprio cai no piso `tabelaGenerica`; tool sem fonte diz «sem bloco».
 *  - O envelope passa pelo validador OFICIAL vendorizado. Inválido ou sem bloco: `{ ok: false }` e o evento NÃO sai.
 *  - Nada do resultado cru sai daqui além dos blocos; o motivo de recusa é só forma (sem dado de cliente).
 */
import { parseIrisBlocosV1 } from "../vendor/sdk/iris-protocol/src/blocos-v1";
import type { Bloco } from "../vendor/sdk/iris-contracts/src/index";
import {
  montarFontes,
  REMISSAO_AOS_TOTAIS,
  type ContextoDaFonte,
} from "../fontes/montar";
import { REGISTRO_DE_FONTES } from "../fontes/registro";
import {
  limitarPrincipal,
  projetar,
  type ConstrutorProjetavel,
  type RecusaDeProjecao,
} from "./projetar";
import {
  aplicarPedidoDeFormato,
  type PedidoDeFormato,
} from "./pedidoDeFormato";

/* ------------------------------------------------------------------ o mapa tool → construtor */

/** `todos`: cada construtor da lista contribui; `primeiro`: vale o primeiro que render bloco (o último é o piso). */
export interface ConstrutoresDaTool {
  usar: "todos" | "primeiro";
  lista: readonly ConstrutorProjetavel[];
}

/**
 * Tools com construtor PRÓPRIO (o que o `ambienteViaChat` já fazia por captura: ficha, série comparativa, gaps…).
 * Qualquer outra tool que gere fonte cai no piso (`tabelaGenerica`); tool sem fonte (registro `gera: false`) não gera
 * bloco. `consultar_vendas_cruzado` só tem curva no modo `serie_mensal`: o construtor recusa os outros modos e o piso
 * assume.
 */
export const CONSTRUTORES_POR_FERRAMENTA: Readonly<
  Record<string, ConstrutoresDaTool>
> = {
  minhas_vendas: {
    usar: "primeiro",
    lista: ["fichaDeVendas", "vendasAgrupadas", "tabelaGenerica"],
  },
  consultar_vendas_periodo: {
    usar: "primeiro",
    lista: ["fichaDeVendas", "vendasAgrupadas", "tabelaGenerica"],
  },
  comparar_anos: {
    usar: "todos",
    lista: ["serieComparativa", "comparativoAnual"],
  },
  curva_abc: { usar: "primeiro", lista: ["curvaAbc"] },
  curva_abc_cruzada: { usar: "todos", lista: ["gapDeCruzada", "gapsDeLote"] },
  meta_da_industria: { usar: "primeiro", lista: ["velocimetroDaMeta"] },
  itens_ineditos: { usar: "primeiro", lista: ["itensIneditosComRessalva"] },
  consultar_vendas_cruzado: {
    usar: "primeiro",
    lista: ["curvaSobreposta", "tabelaGenerica"],
  },
  panorama_vendas: { usar: "primeiro", lista: ["ambientePanorama"] },
};

const PISO: ConstrutoresDaTool = {
  usar: "primeiro",
  lista: ["tabelaGenerica"],
};

/** Os construtores da tool, ou `null` = «sem bloco» (sem fonte no registro, ou tool desconhecida). */
export function construtoresDaFerramenta(
  ferramenta: string,
): ConstrutoresDaTool | null {
  const entrada = REGISTRO_DE_FONTES[ferramenta];
  if (!entrada || !entrada.gera) return null;
  return CONSTRUTORES_POR_FERRAMENTA[ferramenta] ?? PISO;
}

/** O turno precisa do «último dia com venda» só se alguma chamada capturada lê vendas. */
export function precisaDeDadosAte(capturas: readonly Captura[]): boolean {
  return capturas.some((c) => {
    const e = REGISTRO_DE_FONTES[c.ferramenta];
    return !!e && e.gera && e.usaVendas;
  });
}

/* ------------------------------------------------------------------ a captura por chamada */

export interface Captura {
  /** `ferramenta:callId` — a chave única da chamada no turno. */
  chave: string;
  callId: string;
  ferramenta: string;
  /** O que o modelo pediu (`onToolCall`); só vira período quando é data válida (`montarFontes`). */
  args: unknown;
  /** O resultado CRU da tool: fica no servidor, nunca vai ao navegador. */
  dados: unknown;
  /** A hora do `onToolResult`. */
  medidoEm: Date;
}

export interface CapturaDeBlocos {
  registrarChamada(callId: string, ferramenta: string, args: unknown): void;
  registrarResultado(
    r: { id: string; name: string; ok: boolean; dados?: unknown },
    agora?: Date,
  ): void;
  /** As chamadas que responderam com sucesso, na ordem em que chegaram. */
  capturas(): readonly Captura[];
}

export function criarCapturaDeBlocos(): CapturaDeBlocos {
  const argsPorChamada = new Map<string, unknown>();
  const capturadas = new Map<string, Captura>();
  return {
    registrarChamada: (callId, ferramenta, args) => {
      argsPorChamada.set(`${ferramenta}:${callId}`, args);
    },
    registrarResultado: (r, agora = new Date()) => {
      if (!r.ok) return; // falha de tool não tem número a afirmar
      const chave = `${r.name}:${r.id}`;
      capturadas.set(chave, {
        chave,
        callId: r.id,
        ferramenta: r.name,
        args: argsPorChamada.get(chave),
        dados: r.dados,
        medidoEm: agora,
      });
    },
    capturas: () => [...capturadas.values()],
  };
}

/* ------------------------------------------------------------------ o envelope do turno */

export interface EntradaDoEnvelope {
  capturas: readonly Captura[];
  ctx: ContextoDaFonte;
  /** O último dia com venda da base, lido UMA vez pelo chat (`dadosAteDoTurno`). */
  dadosAte: string | null;
  /** Segredo do servidor para a `ref` das fontes. */
  segredo: string;
  /** O que o REP pediu sobre forma e ordem, lido da pergunta do turno. */
  pedido?: PedidoDeFormato;
}

export type MotivoDoTurno = "sem_captura" | "sem_bloco" | "envelope_invalido";

export interface ResumoDoEnvelope {
  capturas: number;
  blocos: number;
  fontes: number;
  /** Só forma (`construtor:motivo`), nunca valor. */
  recusas: string[];
}

export type EnvelopeDoTurno =
  | {
      ok: true;
      envelope: {
        versao: 1;
        blocos: readonly Bloco[];
        fontes: readonly unknown[];
      };
      resumo: ResumoDoEnvelope;
    }
  | {
      ok: false;
      motivo: MotivoDoTurno;
      codigo?: string;
      resumo: ResumoDoEnvelope;
    };

export function montarEnvelopeDoTurno(e: EntradaDoEnvelope): EnvelopeDoTurno {
  const recusas: RecusaDeProjecao[] = [];
  const blocos: Bloco[] = [];
  const fontes = new Map<string, unknown>();
  const semBloco: string[] = [];

  /* O modelo repete a mesma consulta no mesmo turno (ensaio de 11/12): resultado idêntico não desenha duas vezes. */
  const jaDesenhadas = new Set<string>();
  for (const c of e.capturas) {
    const igual = JSON.stringify([c.ferramenta, c.args, c.dados]);
    if (jaDesenhadas.has(igual)) continue;
    jaDesenhadas.add(igual);
    const alvo = construtoresDaFerramenta(c.ferramenta);
    if (!alvo) {
      semBloco.push(`${c.ferramenta}:sem_bloco`);
      continue;
    }
    const fontesDaChamada = montarFontes({
      ferramenta: c.ferramenta,
      args: c.args,
      resultado: c.dados,
      ctx: e.ctx,
      medidoEm: c.medidoEm,
      dadosAte: e.dadosAte,
      segredo: e.segredo,
      id: c.callId,
    });
    if (fontesDaChamada.length === 0) {
      semBloco.push(`${c.ferramenta}:sem_fonte`);
      continue;
    }
    for (const construtor of alvo.lista) {
      const p = projetar({
        construtor,
        dados: c.dados,
        callId: c.callId,
        fontes: fontesDaChamada,
        ferramenta: c.ferramenta,
        graficoPedido: null,
      });
      recusas.push(...p.recusas);
      if (p.blocos.length === 0) continue;
      blocos.push(...p.blocos);
      for (const f of p.fontes) fontes.set(f.id, f);
      if (alvo.usar === "primeiro") break;
    }
  }

  const resumo = (envelope?: {
    blocos: unknown[];
    fontes: unknown[];
  }): ResumoDoEnvelope => ({
    capturas: e.capturas.length,
    blocos: envelope?.blocos.length ?? 0,
    fontes: envelope?.fontes.length ?? 0,
    recusas: [
      ...semBloco,
      ...recusas.map((r) => `${r.construtor}:${r.motivo}`),
    ],
  });

  if (e.capturas.length === 0)
    return { ok: false, motivo: "sem_captura", resumo: resumo() };
  if (blocos.length === 0)
    return { ok: false, motivo: "sem_bloco", resumo: resumo() };

  /* F-1 (F2.2b): a fonte das linhas da carteira (`<id>:propria`) remete aos totais «em outra fonte desta consulta».
     Se a fonte dos totais (`<id>:empresa`) não foi emitida (nenhum bloco a usou), a promessa sai do texto. */
  for (const [id, f] of fontes) {
    const fonte = f as { limitacao?: string };
    if (
      !id.endsWith(":propria") ||
      !fonte.limitacao?.includes(REMISSAO_AOS_TOTAIS)
    )
      continue;
    if (fontes.has(`${id.slice(0, -":propria".length)}:empresa`)) continue;
    const limitacao = fonte.limitacao
      .replace(` ${REMISSAO_AOS_TOTAIS}`, "")
      .trim();
    fontes.set(id, { ...fonte, limitacao });
  }

  /* Rodada 2, S2: com a montagem «gráfico + tabela», métricas primeiro, depois os gráficos, depois as tabelas
     (ordenação estável: A antes de B). Turno sem ela mantém a ordem de sempre. */
  const ordem = (b: Bloco) =>
    b.tipo === "metrica" ? 0 : b.tipo === "grafico" ? 1 : 2;
  const emOrdem = blocos.some((b) => b.id.startsWith("vendas-por-"))
    ? [...blocos].sort((a, b) => ordem(a) - ordem(b))
    : blocos;

  /* UM principal por turno, também ENTRE as chamadas (o adaptador só garante por chamada). */
  const bruto = {
    versao: 1,
    blocos: limitarPrincipal(aplicarPedidoDeFormato(emOrdem, e.pedido)),
    fontes: [...fontes.values()],
  };
  const lido = parseIrisBlocosV1(bruto);
  if (!lido.ok)
    return {
      ok: false,
      motivo: "envelope_invalido",
      codigo: lido.error.code,
      resumo: resumo(bruto),
    };
  return {
    ok: true,
    envelope: {
      versao: 1,
      blocos: lido.value.blocos,
      fontes: lido.value.fontes,
    },
    resumo: resumo(bruto),
  };
}

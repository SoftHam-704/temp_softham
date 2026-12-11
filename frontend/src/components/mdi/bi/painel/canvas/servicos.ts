/**
 * Os serviços que a casca consome, atrás de uma interface — a casca não conhece rede nem banco.
 * Aqui estão os REAIS (REST `/bi/painel/*`, pelo cliente HTTP do RepOne); os testes injetam dublês. Não há modo exemplo.
 */
import type { Resposta } from "../engine/types";
import type { FonteDeDados } from "../chart/fonte";
import type { ChartSpec } from "../chart/spec";
import {
  respostaDeRecusa,
  responderEmPortugues,
  type ResultadoDaPergunta,
  type SaidaDaConversa,
} from "../chart/conversa";
import { respostaDoGrafico } from "../chart/resposta";
import { paraWidgets } from "../chart/toWidget";
import { postar } from "../api/cliente";
import type {
  RespostaOpcoesDoFiltro,
  RespostaResumo,
  RespostaRotina,
  RespostaRotulos,
  SaidaDasDescobertas,
} from "../api/tipos";
import type { RespostaNaoCompra, RespostaPenetracao } from "../rotinas/penetracao.tipos";
import type { RespostaCurvaSku } from "../rotinas/curva-sku";
import type { Metrica, RotinaId } from "../rotinas/tipos";
import type { PedidoDeOpcoes } from "../filtros/consultas";
import {
  comAplicacao,
  DICA_DO_VAZIO,
  filtroAtivo,
  vazioPorFiltro,
  type OpcoesDeExecucao,
} from "../filtros/pergunta";
import type { FiltroGlobal } from "../filtros/tipos";

export interface ContextoDaPergunta {
  fonte: FonteDeDados;
  /** Ids de descobertas já exibidas nesta sessão (o motor rebaixa o que se repete). */
  jaMostradas: string[];
  /** Filtro global em vigor: a pergunta o herda (conversa e descobertas). Nunca vai ao Jev. */
  filtro?: FiltroGlobal;
}

export interface Servicos {
  /** `metrica` = a chave do topo do painel (Valores · Peças · Pedidos); ausente = valores (o corpo de sempre + `metrica`). */
  resumo: (filtro: FiltroGlobal, metrica?: Metrica) => Promise<RespostaResumo>;
  rotina: (id: RotinaId, filtro: FiltroGlobal, metrica?: Metrica) => Promise<RespostaRotina>;
  /** Penetração cliente × curva ABC (aba Curva ABC): carga PRÓPRIA, fora da rotina. Ausente = sem os cartões. */
  penetracao?: (filtro: FiltroGlobal) => Promise<RespostaPenetracao>;
  /** Itens A/B que um cliente não leva (mesma carga própria). */
  naoCompra?: (filtro: FiltroGlobal, clienteId: number) => Promise<RespostaNaoCompra>;
  /** Todos os SKUs da curva ABC de produtos, com valor e quantidade (grid da aba Curva ABC): carga PRÓPRIA. Ausente = sem grid. */
  curvaSku?: (filtro: FiltroGlobal) => Promise<RespostaCurvaSku>;
  /** Opções de um slicer (cascata: o servidor já exclui a própria dimensão do filtro). */
  opcoes: (pedido: PedidoDeOpcoes) => Promise<RespostaOpcoesDoFiltro>;
  /** Nomes dos ids do filtro, num pedido só. */
  rotulos: (
    ids: Pick<FiltroGlobal, "industria" | "cliente" | "vendedor">,
  ) => Promise<RespostaRotulos>;
  /** Pergunta em português: interpretador → especificação → consulta (+ descobertas). Nunca lança por limite de dado: devolve recusa. */
  responder: (texto: string, c: ContextoDaPergunta) => Promise<SaidaDaConversa>;
  /** Especificação direta (ação sugerida / ação de descoberta): consulta + descobertas, sem o interpretador. Lança se a consulta falhar. */
  responderSpec: (spec: ChartSpec, c: ContextoDaPergunta) => Promise<Resposta>;
}

const descobrirDe = () => (spec: ChartSpec, jaMostradas: string[], opc?: OpcoesDeExecucao) =>
  postar<SaidaDasDescobertas>("/descobertas", {
    spec,
    jaMostradas,
    ...(opc?.filtro ? { filtro: opc.filtro } : {}),
    ...(opc?.periodo ? { periodo: opc.periodo } : {}),
  });

/**
 * "Peça em português": GANCHO da F4. O servidor só responde quando `BI_PECA_EM_PORTUGUES=1`; desligado, devolve
 * `sem_chave` e a casca segue pelos seletores (a conversa mostra a saída honesta). Nada de provedor de IA no navegador.
 */
const perguntarAoInterpretador = (frase: string): Promise<ResultadoDaPergunta> =>
  postar<ResultadoDaPergunta>("/conversa/pergunta", { frase });

/** Os corpos dos pedidos de rotina: a métrica da chave do topo SEMPRE vai (o servidor chaveia o cache por ela). */
export const corpoDoResumo = (filtro: FiltroGlobal, metrica: Metrica = "valores") => ({
  filtro,
  metrica,
});
export const corpoDaRotina = (
  id: RotinaId,
  filtro: FiltroGlobal,
  metrica: Metrica = "valores",
) => ({
  id,
  filtro,
  metrica,
});

export const servicosReais: Servicos = {
  resumo: (filtro, metrica) =>
    postar<RespostaResumo>("/rotinas/resumo", corpoDoResumo(filtro, metrica)),
  rotina: (id, filtro, metrica) =>
    postar<RespostaRotina>("/rotinas/rotina", corpoDaRotina(id, filtro, metrica)),
  penetracao: (filtro) => postar<RespostaPenetracao>("/penetracao", { filtro }),
  naoCompra: (filtro, clienteId) =>
    postar<RespostaNaoCompra>("/penetracao/nao-compra", { filtro, clienteId }),
  curvaSku: (filtro) => postar<RespostaCurvaSku>("/curva-sku", { filtro }),
  opcoes: (pedido) => postar<RespostaOpcoesDoFiltro>("/filtros/opcoes", pedido),
  rotulos: (ids) => postar<RespostaRotulos>("/filtros/rotulos", ids),
  responder: (texto, { fonte, jaMostradas, filtro }) => {
    if (!fonte.ctx || !fonte.opcoes) throw new Error("A fonte de dados ainda não está pronta.");
    return responderEmPortugues(texto, {
      perguntar: perguntarAoInterpretador,
      executar: fonte.executar,
      opcoes: fonte.opcoes,
      ctx: fonte.ctx,
      descobrir: descobrirDe(),
      jaMostradas,
      ...(filtro ? { filtro } : {}),
      resumoDasAbas: async () => {
        const r = await postar<RespostaResumo>("/rotinas/resumo", {});
        return r.dadosReais && r.ok ? r.abas : [];
      },
    });
  },
  responderSpec: async (spec, { fonte, jaMostradas, filtro }) => {
    // Ação sugerida/de descoberta: a spec traz o período dela (vale como "falado"); as dimensões do filtro entram por E.
    const ativo = filtroAtivo(filtro) ? filtro : null;
    const opc: OpcoesDeExecucao | undefined = ativo
      ? { filtro: ativo, periodo: "falado" }
      : undefined;
    const res = await (opc ? fonte.executar(spec, opc) : fonte.executar(spec));
    const zerou = ativo ? vazioPorFiltro(res, "esse pedido") : null;
    if (zerou) return respostaDeRecusa(zerou, [DICA_DO_VAZIO]);
    const base0 = respostaDoGrafico(res, paraWidgets(res));
    const base = ativo ? comAplicacao(base0, res, ativo) : base0;
    let descobertas: Resposta["descobertas"] = [];
    let explorar: Resposta["explorar"] = [];
    try {
      const out = await (opc
        ? descobrirDe()(spec, jaMostradas, opc)
        : descobrirDe()(spec, jaMostradas));
      descobertas = out.descobertas.slice(0, 3);
      explorar = out.explorar ?? [];
    } catch {
      descobertas = [];
      explorar = [];
    }
    return {
      ...base,
      spec,
      ...(descobertas?.length ? { descobertas } : {}),
      ...(explorar?.length ? { explorar } : {}),
    };
  },
};

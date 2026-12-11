/**
 * `GET /fechamento` — o Fechamento do mês (F1, 25/11/2026; D-PF-01..06). Retrato + manchete + fila "de sempre que faltou"
 * + "quanto vale", prontos: a tela (F2) e a IRIS (F5) só mostram e narram. As contas moram em `fechamento.derivados.ts`;
 * as leituras, em `fechamento.consultas.ts`.
 *
 * ── Escopo (o do churn: `escopoDoRequest`, que respeita o interruptor da empresa) ──
 *   · livre (gestor/master ou "todos atendem todos") → a carteira inteira, com a META do mês e o vendedor de cada linha;
 *   · restrito (REP) → só a carteira dele (`cli_vendedor`) e as indústrias dele (`vendedor_ind`); SEM META (D-PF-03);
 *   · vazio (operador sem vínculo de vendedor) → resposta vazia coerente, sem erro.
 * As cláusulas são as da casa (`carteiraClienteClause`, `buildIndustryScope`), montadas ANTES de abrir a conexão de
 * leitura: a resolução do escopo não disputa conexão com ela.
 *
 * ── Banco (pool de 5) ──
 * UMA conexão, transação READ ONLY com `statement_timeout`, leituras EM SEQUÊNCIA (nunca `Promise.all`).
 *
 * ── Cache em memória (molde do panorama, sem tabela) ──
 * Chave = tenant + escopo + dia do relógio; TTL de 10 min; uma geração por chave de cada vez (single-flight). Perder o
 * cache num reinício custa uma leitura de < 0,5 s; por isso não há DDL.
 */
import { Request, RequestHandler, Response } from "express";
import { carteiraClienteClause, escopoDoRequest } from "../../shared/carteira";
import { db } from "../../shared/db";
import { buildIndustryScope } from "../../shared/orderScope";
import { escopoDoChurn, JANELA_PADRAO_DIAS } from "../churn/churn.service";
import { podeVerMeta } from "../../shared/meta";
import { quemDoEscopoNoCache, type LeitorSql } from "../../shared/scope";
import {
  lerDadosDoFechamento,
  lerMixDoAmpliar,
  type EscopoDaLeitura,
} from "./fechamento.consultas";
import {
  derivadosDoFechamento,
  sinalDoFechamento,
  type EntradaDoFechamento,
  type FechamentoPronto,
} from "./fechamento.derivados";
import { alvosDoAmpliar, planilhaDoFechamento } from "./fechamento.plano";
import {
  fechadoSugerido,
  interpretarMes,
  marcarMesFechado,
  mesAnteriorDe,
  mesFechadoDe,
  sinalDoMesFechado,
  type MesFechado,
} from "./fechamento.mes";

export const TTL_MS = 10 * 60_000;

/** F11: `?mes=` inválido (formato, mês corrente ou futuro, mais de 12 meses): vira 400 em português. */
class ErroDeMes extends Error {}
/** Teto de cada leitura (as oito juntas levam < 1 s no lab). */
const STATEMENT_TIMEOUT = "15s";

export interface EntradaDoCache {
  data: FechamentoPronto;
  /** F11: o mês FECHADO que esta entrada mostra (null = o mês corrente). */
  mes?: MesFechado | null;
  geradoEm: number;
  tempoMs: number;
  fonteDoHistorico: "resumo" | "view";
}

export interface DepsFechamento {
  /** Monta o escopo da leitura a partir do request (as cláusulas da casa) e a chave do cache. */
  escopo: (
    req: Request,
  ) => Promise<{ chave: string; leitura: EscopoDaLeitura }>;
  /** Abre a conexão de leitura e roda `fn` nela. */
  comLeitor: <T>(req: Request, fn: (l: LeitorSql) => Promise<T>) => Promise<T>;
  agora: () => number;
}

/** Dia do relógio de São Paulo (UTC−3, sem horário de verão desde 2019): a virada do dia troca a chave do cache. */
const diaDeSaoPaulo = (ms: number) =>
  new Date(ms - 3 * 3600_000).toISOString().slice(0, 10);

export async function escopoDoFechamento(
  req: Request,
): Promise<{ chave: string; leitura: EscopoDaLeitura }> {
  const e = await escopoDoRequest(req);
  const carteira = { sql: "", params: [] as unknown[] };
  carteira.sql = await carteiraClienteClause(
    req,
    carteira.params,
    "c.cli_vendedor",
  );
  const industria = { sql: "", params: [] as unknown[] };
  industria.sql = (
    await buildIndustryScope(req, "f.for_codigo", industria.params)
  ).clause;
  /* F3: o recorte da Carteira em Risco para ler o ritmo (recompra vencendo) — a MESMA função de `analisarChurn`. */
  const churn = await escopoDoChurn(req, JANELA_PADRAO_DIAS);
  /* a chave leva o PAPEL: operador «livre» pelo interruptor não divide entrada com o gestor (F1-2) */
  const quem = quemDoEscopoNoCache(e, req.user?.role);
  return {
    chave: `${req.user?.schema ?? "-"}:${quem}`,
    leitura: {
      gestor: e.modo === "livre",
      veMeta: await podeVerMeta(req),
      semCarteira: e.modo === "vazio",
      carteira,
      industria,
      churn,
    },
  };
}

/**
 * F9a — a leitura inteira numa conexão já aberta: as leituras de sempre, a 1ª montagem (só para escolher os alvos do
 * «Ampliar», que saem das prioridades do plano) e, se houver alvo, a 10ª leitura (os produtos do Mix) — tudo EM SEQUÊNCIA.
 * Devolve a entrada completa: a montagem final (`derivadosDoFechamento`) é pura sobre ela.
 */
export async function lerFechamentoCompleto(
  l: LeitorSql,
  leitura: EscopoDaLeitura,
  opcoes: { hoje?: string } = {},
): Promise<EntradaDoFechamento & { fonteDoHistorico: "resumo" | "view" }> {
  const entrada = await lerDadosDoFechamento(l, leitura, opcoes);
  const primeira = derivadosDoFechamento(entrada);
  const vendedor = new Map(entrada.clientes.map((c) => [c.id, c.vendedorId]));
  const alvos = alvosDoAmpliar(primeira, (id) => vendedor.get(id) ?? null);
  if (alvos.length && entrada.dadosAte)
    entrada.mix = await lerMixDoAmpliar(l, alvos, entrada.dadosAte);
  return entrada;
}

const DEPS_REAIS: DepsFechamento = {
  escopo: escopoDoFechamento,
  comLeitor: (req, fn) =>
    db(req).transaction(async (client) => {
      await client.query("SET TRANSACTION READ ONLY");
      await client.query(
        `SET LOCAL statement_timeout = '${STATEMENT_TIMEOUT}'`,
      );
      return fn(client as unknown as LeitorSql);
    }),
  agora: Date.now,
};

export function criarFechamentoHandler(deps: DepsFechamento = DEPS_REAIS) {
  const cache = new Map<string, EntradaDoCache>();
  const emVoo = new Map<string, Promise<EntradaDoCache>>();

  function gerar(
    chave: string,
    req: Request,
    leitura: EscopoDaLeitura,
    mes: MesFechado | null = null,
  ): Promise<EntradaDoCache> {
    let voo = emVoo.get(chave);
    if (!voo) {
      const t0 = deps.agora();
      voo = deps
        .comLeitor(req, (l) =>
          /* F11: um mês FECHADO é calculado com «hoje» = o último dia dele (a leitura já sabe) */
          lerFechamentoCompleto(l, leitura, mes ? { hoje: mes.ultimoDia } : {}),
        )
        .then((entrada) => {
          if (mes) entrada.mesFechado = true;
          const derivado = derivadosDoFechamento(entrada);
          const e: EntradaDoCache = {
            data: mes ? marcarMesFechado(derivado, mes) : derivado,
            mes,
            geradoEm: deps.agora(),
            tempoMs: deps.agora() - t0,
            fonteDoHistorico: entrada.fonteDoHistorico,
          };
          cache.set(chave, e);
          return e;
        })
        .finally(() => emVoo.delete(chave));
      emVoo.set(chave, voo);
    }
    return voo;
  }

  /**
   * O fechamento de quem pede, do MESMO cache (F5: a rota, o sinal da home e a tool `fechamento_do_mes` da IRIS leem por
   * aqui — o número que a IRIS cita é o da janela). O escopo é o de `GET /fechamento` (`deps.escopo`).
   */
  async function obter(
    req: Request,
    mesPedido?: unknown,
  ): Promise<{ entrada: EntradaDoCache; hit: boolean; hoje: string }> {
    const { chave: base, leitura } = await deps.escopo(req);
    const hoje = diaDeSaoPaulo(deps.agora());
    const pedido = interpretarMes(mesPedido, hoje);
    if (pedido.tipo === "invalido") throw new ErroDeMes(pedido.mensagem);
    const mes = pedido.tipo === "fechado" ? pedido.mes : null;
    /* o mês entra na chave: o corrente e os fechados não se misturam (F11) */
    const chave = `${base}:${hoje}${mes ? `:${mes.chave}` : ""}`;
    const atual = cache.get(chave);
    const hit = !!atual && deps.agora() - atual.geradoEm < TTL_MS;
    const entrada = hit ? atual! : await gerar(chave, req, leitura, mes);
    return { entrada, hit, hoje };
  }

  /** F11: o que a janela precisa para o seletor de mês (sempre o mês anterior; o padrão nos 5 primeiros dias úteis). */
  function infoDoMes(e: EntradaDoCache, hoje: string) {
    const sug = fechadoSugerido(hoje);
    return {
      /** o mês que esta resposta mostra */
      atual: e.mes
        ? { chave: e.mes.chave, rotulo: e.mes.rotulo, fechado: true }
        : { chave: hoje.slice(0, 7), rotulo: null, fechado: false },
      /** o mês corrente, com o rótulo para o seletor («dezembro/2026») */
      corrente: (({ chave, rotulo }) => ({ chave, rotulo }))(
        mesFechadoDe(Number(hoje.slice(0, 4)), Number(hoje.slice(5, 7))),
      ),
      /** o mês anterior, SEMPRE disponível para consulta */
      anterior: (({ chave, rotulo }) => ({ chave, rotulo }))(
        mesAnteriorDe(hoje),
      ),
      /** nos 5 primeiros dias úteis a janela abre neste (null = abre no corrente) */
      fechadoSugerido: sug ? { chave: sug.chave, rotulo: sug.rotulo } : null,
    };
  }

  /** Erro do banco → a mesma resposta nas duas rotas (504 no tempo esgotado; 500 no resto). */
  function responderErro(res: Response, error: any, onde: string): void {
    if (error instanceof ErroDeMes) {
      res.status(400).json({
        success: false,
        code: "MES_INVALIDO",
        message: error.message,
      });
      return;
    }
    if (error?.code === "57014") {
      res.status(504).json({
        success: false,
        code: "FECHAMENTO_LENTO",
        message: "A consulta demorou demais. Tente novamente em instantes.",
      });
      return;
    }
    console.error(`❌ [FECHAMENTO${onde}]:`, error?.message ?? error);
    res.status(500).json({
      success: false,
      message: "Não foi possível montar o fechamento do mês agora.",
    });
  }

  const handler: RequestHandler = async (req: Request, res: Response) => {
    try {
      const { entrada: e, hit, hoje } = await obter(req, req.query?.["mes"]);
      res.setHeader("Cache-Control", "private, no-store");
      res.json({
        success: true,
        data: e.data,
        meta: {
          geradoEm: new Date(e.geradoEm).toISOString(),
          origem: hit ? "cache" : "banco",
          tempoMs: e.tempoMs,
          fonteDoHistorico: e.fonteDoHistorico,
          mes: infoDoMes(e, hoje),
        },
      });
    } catch (error: any) {
      responderErro(res, error, "");
    }
  };

  /**
   * `GET /fechamento/sinal` (F5) — só a linha da home: o sinal do Fechamento a partir do dia 15, quando há fato forte
   * (`sinalDoFechamento`); `data: null` fora disso. Leve para a home (não carrega a fila), do MESMO cache da janela.
   */
  const sinalHandler: RequestHandler = async (req: Request, res: Response) => {
    try {
      const hojeSP = diaDeSaoPaulo(deps.agora());
      const sug = fechadoSugerido(hojeSP);
      /* F11: do dia 1 ao 5º dia útil a linha da home é o BALANÇO do mês que acabou (o sinal do corrente só vale do dia 15) */
      const {
        entrada: e,
        hit,
        hoje,
      } = await obter(req, sug ? sug.chave : undefined);
      res.setHeader("Cache-Control", "private, no-store");
      res.json({
        success: true,
        data:
          sug && e.mes
            ? sinalDoMesFechado(e.data, e.mes)
            : sinalDoFechamento(e.data, hoje),
        meta: {
          geradoEm: new Date(e.geradoEm).toISOString(),
          origem: hit ? "cache" : "banco",
        },
      });
    } catch (error: any) {
      responderErro(res, error, "/sinal");
    }
  };

  /**
   * `GET /fechamento/planilha` (F9a) — as abas da planilha do plano (uma por lista, as colunas do plano de 24/11), do
   * MESMO cache da janela: o download é montado na tela (F9b) a partir disto, sem conta nenhuma. `data: null` antes do
   * dia 15 (sem plano).
   */
  const planilhaHandler: RequestHandler = async (
    req: Request,
    res: Response,
  ) => {
    try {
      const { entrada: e, hit } = await obter(req, req.query?.["mes"]);
      res.setHeader("Cache-Control", "private, no-store");
      res.json({
        success: true,
        data: planilhaDoFechamento(e.data),
        meta: {
          geradoEm: new Date(e.geradoEm).toISOString(),
          origem: hit ? "cache" : "banco",
        },
      });
    } catch (error: any) {
      responderErro(res, error, "/planilha");
    }
  };

  return {
    handler,
    sinalHandler,
    planilhaHandler,
    obter,
    limparCache: () => cache.clear(),
  };
}

const instancia = criarFechamentoHandler();
export const fechamentoHandler = instancia.handler;
export const sinalDoFechamentoHandler = instancia.sinalHandler;
export const planilhaDoFechamentoHandler = instancia.planilhaHandler;
/** O fechamento de quem pede, do mesmo cache da rota — a tool `fechamento_do_mes` da IRIS lê por aqui (F5). */
export const obterFechamento = instancia.obter;

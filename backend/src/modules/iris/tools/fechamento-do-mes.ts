/**
 * fechamento_do_mes — capability tipada para o «Fechamento do mês» (F5 do war game `war-games/plano-fechamento/`,
 * 25/11/2026; Hamilton: «sigo suas recomendações, pode seguir»).
 *
 * A IRIS NÃO calcula nada aqui. A tool lê o MESMO retorno de `GET /fechamento` (o mesmo cache, `obterFechamento`): o
 * retrato do mês, a manchete do detector, as primeiras linhas da fila "Onde buscar" e o "quanto vale" — o número que a
 * IRIS cita é o número da janela. O modelo só escolhe o que contar e NARRA, com as palavras dele (princípio da casa: a
 * IRIS decide e narra; o detector determinístico alimenta).
 *
 * ── Escopo e porta (os da rota) ──
 *   · a porta da tela (`portaDoFechamento`: Estatísticos, `ver`) — quem não vê a janela não recebe o fechamento pela
 *     conversa;
 *   · o escopo é o de `GET /fechamento` (`escopoDoRequest`): gestor = carteira inteira com a META do mês; REP = só a
 *     carteira dele e NENHUMA meta (D-PF-03 — e, por cima, esta tool só repassa `meta` quando o escopo é de gestor).
 *   · F6 (28/11/2026): o motivo «indústria abaixo da meta», o dono de cada linha e o retrato POR VENDEDOR também só
 *     vão quando o escopo é de gestor (o servidor já não os monta para o REP; aqui é a segunda camada).
 * Sem telefone (o fechamento não carrega contato) e sem a lista completa de lojas de cada rede (vai a contagem).
 * Leitura pura: nenhum interruptor de pedido V2, nenhuma escrita.
 */
import type { Request, RequestHandler, Response } from "express";
import {
  obterFechamento,
  type EntradaDoCache,
} from "../../fechamento/fechamento.controller";
import type {
  FechamentoPronto,
  GrupoRef,
  LinhaDaFila,
} from "../../fechamento/fechamento.derivados";
import {
  MOTIVO,
  MOTIVOS_SO_DO_GESTOR,
} from "../../fechamento/fechamento.derivados";
import { fraseDaAcao } from "../../fechamento/fechamento.plano";
import { portaDoFechamento } from "../../fechamento/fechamento.routes";
import { checkContext, ToolContext } from "./ctx";

/** Quantas linhas da fila vão ao modelo (as primeiras, na ordem do servidor: maior em jogo primeiro). */
export const LINHAS_PARA_O_MODELO = 8;

export const FECHAMENTO_DO_MES_TOOL = {
  name: "fechamento_do_mes",
  description:
    "O FECHAMENTO DO MÊS corrente da carteira, pronto no servidor (o mesmo da janela «Fechamento do mês»). " +
    "Use quando a pergunta for sobre o MÊS em andamento: 'como está o mês', 'vou fechar bem o mês?', " +
    "'o que falta para fechar o mês', 'onde está a queda do mês', 'quem eu procuro até o fim do mês', " +
    "'quem ainda não comprou este mês', 'o que fazer para fechar o mês'. " +
    "Devolve: o retrato (vendido no mês, comparação com o mês anterior e com o mesmo mês do ano anterior no " +
    "mesmo ponto em dias úteis, projeção do BI); a manchete (o fato que mais explica o mês: a queda concentrada " +
    "num cliente ou rede × indústria, ou a maior falta de quem compra todo mês); as primeiras linhas da fila " +
    "'Onde buscar' (cliente ou rede, motivos — pedido do portal, cotação, de sempre que faltou, recompra " +
    "vencendo, fiel sem compra e, só para o papel de gerente/administrador (D-17), indústria abaixo da meta —, em jogo de cada linha); " +
    "o 'quanto vale' com a base; e, só no escopo 'gestor', o retrato por vendedor (vendido, em jogo e linhas de " +
    "cada um; 'sem dono' junta quem não tem vendedor e a carteira de quem não cumpre metas). " +
    "E 'oQueFazer': o título do momento ('O que fazer amanhã cedo' / 'agora'), o parágrafo do retrato e as ações " +
    "em ordem, já escritas pelo servidor (use quando perguntarem 'o que eu faço agora', 'por onde começo amanhã'), " +
    "com o 'quanto costuma virar' (a chance medida nos meses anteriores, estimativa, nunca promessa). " +
    "Narre a manchete com as suas palavras, citando SÓ os números devolvidos; não recalcule, não some " +
    "'em jogo' nem o 'quanto costuma virar' com a projeção, não fale em 'esperado'. No escopo 'rep' o fechamento é só a carteira de quem " +
    "pergunta; a meta do mês só vem para o papel de gerente/administrador (D-17), nunca por enxergar a carteira inteira. " +
    "Antes do dia 15 o fechamento é simples (sem fila e sem manchete). " +
    "Para risco pelo ritmo de compra sem foco no mês, use clientes_em_risco; para meta de uma indústria, " +
    "meta_da_industria.",
  input_schema: {
    type: "object",
    properties: {},
    required: [],
    additionalProperties: false,
  },
} as const;

/** Um grupo (rede ou cliente) sem a lista de lojas: nome, tipo e quantas lojas. */
const grupo = (g: GrupoRef) => ({
  tipo: g.tipo,
  nome: g.nome,
  lojas: g.lojas.length,
});

function linhaParaModelo(l: LinhaDaFila, gestor: boolean) {
  return {
    tipo: l.tipo,
    nome: l.nome,
    textoDasLojas: l.textoDasLojas,
    motivos: l.motivos.map((m) => MOTIVO[m].rotulo),
    emJogo: l.emJogo,
    motivoDoEmJogo: MOTIVO[l.motivoDoEmJogo].rotulo,
    textoDoEmJogo: l.textoDoEmJogo,
    detalhes: l.detalhes.map((d) => ({
      motivo: d.rotulo,
      valor: d.valor,
      texto: d.texto,
    })),
    /* produto e indústria sempre com código: o id vai junto do nome */
    industriasQueFaltaram: l.industrias.map((i) => ({
      id: i.id,
      nome: i.nome,
      emJogo: i.emJogo,
      mesesComCompra: i.mesesComCompra,
      lojasCompradoras: i.lojasCompradoras,
      ultimaCompra: i.ultimaCompra,
    })),
    ...(gestor && l.vendedores ? { vendedores: l.vendedores } : {}),
    /* F6: o motivo de meta e o vendedor da linha, SÓ no escopo de gestor (defesa em profundidade: o servidor já não os
       monta para o REP) */
    ...(gestor && l.abaixoDaMeta
      ? {
          industriasAbaixoDaMeta: l.abaixoDaMeta.map((i) => ({
            id: i.id,
            nome: i.nome,
            emJogo: i.emJogo,
            vezes: i.vezes,
            meses: i.meses,
            metaForaDaCurva: i.metaForaDaCurva,
          })),
        }
      : {}),
    ...(gestor && l.vendedorDaLinha
      ? { vendedorDaLinha: l.vendedorDaLinha.nome }
      : {}),
  };
}

/** O retorno da rota, recortado para o modelo — só campos que o servidor já calculou; nenhum número novo. */
export function paraOModelo(p: FechamentoPronto, geradoEm: number) {
  const gestor = p.escopo === "gestor";
  const r = p.retrato;
  const m = p.manchete;
  const f = p.fila;
  const linhas = f?.montada ? f.linhas : [];
  return {
    regra: "fechamento_do_mes_v1" as const,
    escopo: p.escopo,
    modo: p.modo,
    referencia: {
      geradoEm: new Date(geradoEm).toISOString(),
      dadosAte: r?.dadosAte ?? null,
      mes: r ? `${r.ano}-${String(r.mes).padStart(2, "0")}` : null,
      /* Diz em voz alta que NÃO é mês fechado: o modelo chamou o mês corrente de «último mês fechado». */
      situacao: "mes_em_andamento" as const,
      aviso:
        "Este é o mês EM ANDAMENTO, parcial até a data dos dados. Não é mês fechado: " +
        "nunca o compare com a média do ano nem o chame de «último mês fechado».",
    },
    retrato: r
      ? {
          vendido: r.vendido,
          dadosAte: r.dadosAte,
          diaEmAndamento: r.diaEmAndamento,
          regua: r.regua,
          diasUteis: r.diasUteis,
          comparacao: r.pontoDaComparacao.texto,
          vendidoNoPonto: r.pontoDaComparacao.vendido,
          mesAnterior: r.mesAnterior,
          anoAnterior: r.anoAnterior,
          projecao: r.projecao,
          /* 🔴 D-PF-03: a meta da empresa SÓ para quem vê a carteira inteira — nunca para o REP, nem por acidente */
          ...(gestor && "meta" in r ? { meta: r.meta ?? null } : {}),
        }
      : null,
    manchete: m
      ? {
          tipo: m.tipo,
          frase: m.frase,
          base: m.base,
          principal: m.principal
            ? {
                grupo: grupo(m.principal.grupo),
                industria: m.principal.industria,
                atual: m.principal.atual,
                anterior: m.principal.anterior,
                variacao: m.principal.variacao,
                parcelaDaVariacao: m.principal.parcelaDaVariacao,
                semEle: m.principal.semEle,
              }
            : null,
          falta: m.falta
            ? {
                grupo: grupo(m.falta.grupo),
                industria: m.falta.industria,
                emJogo: m.falta.emJogo,
                mesesComCompra: m.falta.mesesComCompra,
                meses: m.falta.meses,
                lojasCompradoras: m.falta.lojasCompradoras,
                lojas: m.falta.lojas,
                frase: m.falta.frase,
              }
            : null,
          seguintes: m.seguintes.map((x) => ({
            grupo: grupo(x.grupo),
            industria: x.industria,
            atual: x.atual,
            anterior: x.anterior,
            variacao: x.variacao,
          })),
        }
      : null,
    fila: f
      ? {
          montada: f.montada,
          motivoOculta: f.motivoOculta,
          texto: f.texto,
          totais: f.totais,
          motivos: f.motivos
            .filter((x) => gestor || !MOTIVOS_SO_DO_GESTOR.has(x.id))
            .map((x) => ({
              motivo: x.rotulo,
              linhas: x.linhas,
              itens: x.itens,
              valor: x.valor,
              emJogoDasLinhas: x.emJogoDasLinhas,
              ...(x.afericao ? { quantoVale: x.afericao.frase } : {}),
            })),
          cotacoesJaCompradas: f.cotacoesJaCompradas,
          /* F6: a cotação comprada em parte (o saldo que a regra deixa de fora ou mantém, conforme a decisão) */
          cotacoesCompradasEmParte: {
            regra: f.cotacoesCompradasEmParte.regra,
            quantidade: f.cotacoesCompradasEmParte.quantidade,
            valorCotado: f.cotacoesCompradasEmParte.valorCotado,
            comprado: f.cotacoesCompradasEmParte.comprado,
            saldo: f.cotacoesCompradasEmParte.saldo,
          },
          /* D-08: o total REAL é `total_linhas`; o modelo recebe as primeiras `mostrando` (a ordem é a do servidor) */
          total_linhas: linhas.length,
          mostrando: Math.min(linhas.length, LINHAS_PARA_O_MODELO),
          truncado: linhas.length > LINHAS_PARA_O_MODELO,
          linhas: linhas
            .slice(0, LINHAS_PARA_O_MODELO)
            .map((l) => linhaParaModelo(l, gestor)),
        }
      : null,
    valor: p.valor
      ? {
          emJogo: p.valor.emJogo,
          frase: p.valor.frase,
          afericao: p.valor.afericao
            ? {
                base: p.valor.afericao.base,
                compraram: p.valor.afericao.compraram,
                proporcao: p.valor.afericao.proporcao,
              }
            : null,
        }
      : null,
    /* F6: o retrato por vendedor, SÓ para o gestor */
    ...(gestor && p.porVendedor
      ? {
          porVendedor: {
            texto: p.porVendedor.texto,
            totais: p.porVendedor.totais,
            vendedores: p.porVendedor.linhas.map((x) => ({
              nome: x.nome,
              semDono: x.semDono,
              vendido: x.vendido,
              emJogo: x.emJogo,
              linhas: x.linhas,
            })),
          },
        }
      : {}),
    /* F9a (28/11/2026): do PLANO de fechamento, só o que se NARRA — o momento («o que fazer amanhã cedo»), o parágrafo do
       retrato e as ações em ordem (frases do servidor, com nomes e valores), mais o «quanto costuma virar» com a leitura
       honesta. Sem telefone, sem listas (a janela e a planilha têm). Para o REP as frases já nascem sem meta. */
    oQueFazer: p.plano
      ? {
          titulo: p.plano.momento.titulo,
          momento: p.plano.momento.rotulo,
          retratoDiz: p.plano.retrato.diz,
          /* F9c: a ação tem o título (o negrito) separado; a IRIS lê a frase inteira */
          acoes: p.plano.acoes.map(fraseDaAcao),
          quantoCostumaVirar: p.plano.quantoVale.costumaVirar,
          leitura: p.plano.quantoVale.leitura,
        }
      : null,
    notas: p.notas,
  };
}

export type FechamentoDoMesResult =
  | ReturnType<typeof paraOModelo>
  | { erro: string; mensagem: string; dica: string };

const DICA =
  "Use fechamento_do_mes para o mês corrente; o retrato, a manchete e a fila são calculados pelo servidor.";

export interface DepsFechamentoDoMes {
  obter: (req: Request) => Promise<{ entrada: EntradaDoCache }>;
  porta: RequestHandler;
}

/** Passa o request pela MESMA porta da rota: `true` = liberado; `false` = a porta respondeu (403/503). */
function passaNaPorta(porta: RequestHandler, req: Request): Promise<boolean> {
  return new Promise((resolve, reject) => {
    const res = {
      status: () => res,
      json: () => {
        resolve(false);
        return res;
      },
    } as unknown as Response;
    Promise.resolve(
      porta(req, res, (err?: unknown) => (err ? reject(err) : resolve(true))),
    ).catch(reject);
  });
}

export function criarFechamentoDoMes(
  deps: DepsFechamentoDoMes = {
    obter: obterFechamento,
    porta: portaDoFechamento,
  },
) {
  return async function fechamentoDoMes(
    _input: unknown,
    ctx: ToolContext,
  ): Promise<FechamentoDoMesResult> {
    const ctxErr = checkContext(ctx, DICA);
    if (ctxErr) return ctxErr;
    if (!ctx.request) {
      return {
        erro: "sem_request_autenticada",
        mensagem: "O fechamento do mês exige a sessão autenticada do REP.",
        dica: DICA,
      };
    }
    if (!(await passaNaPorta(deps.porta, ctx.request))) {
      return {
        erro: "sem_permissao",
        mensagem:
          "O grupo deste usuário não tem acesso à tela de Estatísticos, onde mora o Fechamento do mês.",
        dica: "Diga ao REP que o fechamento do mês não está liberado para o grupo dele; não monte o fechamento com outras ferramentas.",
      };
    }
    const { entrada } = await deps.obter(ctx.request);
    return paraOModelo(entrada.data, entrada.geradoEm);
  };
}

export const fechamentoDoMes = criarFechamentoDoMes();

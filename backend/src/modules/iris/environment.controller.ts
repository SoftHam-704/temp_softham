import {
  pedidoTemItensSQL,
  ultimaDataDeVendaSQL,
} from "../../shared/pedidoComItens";
import { guardaLigada, LINHA_SEM_RISCO } from "./guarda/medicao";
import { Request, Response } from "express";
import { db } from "../../shared/db";
import { carteiraClienteClause } from "../../shared/carteira";
import { calcularRoteiros, lerOpcoes } from "../roteiros/roteiros.service";
import {
  responderPorChat,
  ambienteDeTexto,
  primeiraFrase,
  nomeParaSaudacao,
  semMarkdown,
  requestPessoal,
} from "./ambienteViaChat";
import {
  SITUACAO,
  ambienteRiscoDaIndustria,
  ehGestor,
  industriaAoAlcance,
} from "./ambienteRiscoIndustria";
import { assuntoDaPergunta } from "./guarda/assuntos";
import { ambientePanorama, type Panorama } from "./ambientePanorama";
import {
  objetosDaAntecipacao,
  fontesDaAntecipacao,
  toolsDaAntecipacao,
} from "./antecipacao";
import {
  objetosDoProtocolo03,
  type ObjetoVivo,
  type FonteDoTurno,
} from "./ambienteGap";
import {
  ehLeituraDeVerdade,
  falaDosDados,
  semListaEnumerada,
  semRotuloOrfao,
} from "./narrativaSemLista";
import { configuredProvider, providerApiKey } from "./chat.controller";
import { ehPerguntaDeMeta, MODEL_HAIKU } from "./router";
import { brlCurto, inteiro } from "../../shared/formatoBR";
import {
  focoDaCarteira,
  ordenarPorFoco,
  type FocoDaCarteira,
} from "./focoDaCarteira";
import { iniciarSombra } from "./porta/sombra";
import { formaGraficoDoAmbiente } from "./formaGrafico";
import {
  pedeGraficoOuCruzamento,
  pedeSerieNoTempo,
  tipoDeGraficoPedido,
} from "./pedidoDeSerie";
import { marcarNatureza } from "./natureza";
import { planejarVisual } from "./planoVisualAtivo";
import { aplicarGuardaDaSerie } from "./guardaDaSerie";
import {
  avisarSemRecorte,
  lerIndustriasCitadas,
  respostaSemRecorte,
} from "./industriaCitada";

/**
 * `GET /iris/environment?q=` — a primeira ponte entre o BACKEND REAL e a CASCA
 * (o protótipo `aurora`, em **`T:\aurora`** — mudou de drive em 2026-08-05;
 * era `E:\Sistemas_ia\aurora`).
 *
 * ── O QUE ISTO É ──────────────────────────────────────────────────────────
 * A casca da IRIS não consome texto: consome um **Environment** — uma
 * composição de objetos vivos que reorganiza a superfície inteira. O tipo é
 * o de `aurora/src/core/types.ts`, e ele é **agnóstico de produto** (nada de
 * RepOne dentro): `LivingObject` de tipo metrica/lista/fluxo/alerta/narrativa,
 * `Insight`, `TimeEvent`, `SuggestedAction`.
 *
 * Isto é o embrião do que o Corpus chama de plataforma (`architecture/
 * contratos-da-plataforma.md`, IAS-CONTRATOS-01, normativo): os 5 Ports
 * cobrem o CÉREBRO (Chat/Retrieval/Corpus/Tool/Identity) e nenhum cobre a
 * APRESENTAÇÃO. Este handler é a Fase 1 in-process desse contrato que falta.
 *
 * ── A LEI QUE GOVERNA ESTE ARQUIVO ────────────────────────────────────────
 * 🔴 **Nenhum número aqui pode ser inventado.** Todo valor sai de `SELECT` no
 * banco do próprio tenant. O protótipo da casca tem 95 objetos escritos à mão
 * (ele mesmo se declara "camada simulada"); este endpoint existe justamente
 * pra provar que ela funciona com dado que se sustenta.
 *
 * 🔴 **E quando não souber, dizer que não sabe.** Intenção fora do que este
 * endpoint cobre hoje devolve um ambiente HONESTO ("ainda não sei responder
 * isso"), nunca um ambiente bonito com número plausível. Uma casca que afirma
 * com confiança é linda quando o dado está certo e perigosa quando não está.
 */

/* 🔴 As três vinham daqui, e duas tinham defeito medido:

   · o `brlCurto` escrevia `mi` MINÚSCULO, enquanto `ambientePanorama` escrevia
     `Mi` — o mesmo valor em duas grafias, dependendo do caminho;
   · e tinha a fronteira do milhão quebrada, como quatro das seis cópias.

   Hamilton autorizou a unificação em 15/09, ciente de que o sufixo muda de
   caixa na tela. Ver `shared/formatoBR.ts`. */

/** Ambiente honesto pra intenção que este endpoint ainda não cobre. */
function ambienteNaoSei(pergunta: string) {
  return {
    cognition: "presente",
    focusStatement: "Ainda não sei responder isso com dado real.",
    objects: [
      {
        id: "nao-sei",
        kind: "narrativa",
        title: "O que eu consigo hoje",
        icon: "sparkles",
        weight: 1,
        accent: "aureole",
        payload: {
          kind: "narrativa",
          text:
            `Você perguntou "${pergunta}". Esta ponte entre o sistema e a minha ` +
            `superfície está no começo: por enquanto eu monto a análise da ` +
            `CARTEIRA DE CLIENTES e a proposta de ROTEIRO DE VIAGEM a partir ` +
            `do banco de verdade. ` +
            `Prefiro dizer isso a te mostrar um número bonito que eu não medi.`,
          emphasis: "Pergunte pela carteira, ou por onde viajar",
        },
      },
    ],
    insights: [],
    timeline: [],
    suggestions: [
      { id: "s1", phrase: "Mostre minha carteira de clientes" },
      { id: "s2", phrase: "Quem nunca comprou?" },
      { id: "s3", phrase: "Por onde eu devo viajar?" },
    ],
  };
}

/**
 * A CARTEIRA — tudo medido no banco do tenant.
 *
 * ⚠️ Escopo: as consultas usam a allowlist `IN ('P','F')` pra "comprou"
 * (a lei de `shared/situacaoPedido.ts` — venda é P ou F, só), e
 * `cli_tipopes='A'` pra "ativo" — a lei do filtro de ativos vale onde a
 * pergunta é "agir agora"; o histórico de dinheiro nunca filtra.
 */
/**
 * O insight de CONCENTRAÇÃO do faturamento. O título era um julgamento FIXO ("muito concentrado") escrito quando
 * os 4 maiores pareciam 34,9% do total; com a verdade do valor (pelos itens) o percentual mudou e o texto
 * continuaria dizendo "muito". Agora o texto SEGUE o número — e abaixo de 25% não há o que dizer, então não há insight.
 * Limiares (padrão editorial, ajustáveis): ≥ 50% "muito concentrado" · ≥ 25% "concentrado".
 */
export function insightDeConcentracao(
  totaisDosMaiores: number[],
  faturamento: number,
): {
  id: string;
  tone: string;
  title: string;
  body: string;
  action: string;
} | null {
  if (!(faturamento > 0) || totaisDosMaiores.length === 0) return null;
  const soma = totaisDosMaiores.reduce((s, n) => s + n, 0);
  const pct = soma / faturamento;
  if (pct < 0.25) return null;
  const muito = pct >= 0.5;
  return {
    id: "i2",
    tone: muito ? "atencao" : "descoberta",
    title: muito
      ? "O faturamento está muito concentrado"
      : "O faturamento é concentrado",
    body:
      `Os ${totaisDosMaiores.length} maiores respondem por ${brlCurto(soma)} ` +
      `(${Math.round(pct * 100)}%) de um total de ${brlCurto(faturamento)}. Concentração é receita ` +
      `garantida e risco na mesma frase.`,
    action: "Ver concentração",
  };
}

/**
 * Vendas (P/F) com a verdade do valor, para as cifras em DINHEIRO do painel da carteira:
 *   · valor = SUM dos ITENS (`ite_totliquido`), nunca `ped_totliq` — decisão firmada em 02/10/2026 (o cabeçalho
 *     diverge dos itens em 122 pedidos e o V1 inflava 16×–256× somando o cabeçalho depois de juntar itens);
 *   · NÃO há tratamento especial de "carga histórica" (Hamilton, 22/10/2026): os pedidos lançados em 31/12 pelo
 *     Rodrigo são pedidos comuns, lançados para constar no histórico do cliente — venda é todo P/F.
 */
export const VENDA_POR_PEDIDO_SQL = `pv AS (
  SELECT p.ped_pedido, p.ped_industria, p.ped_cliente, p.ped_data,
         COALESCE((SELECT SUM(i.ite_totliquido)::numeric FROM itens_ped i
                    WHERE i.ite_pedido = p.ped_pedido AND i.ite_industria = p.ped_industria), 0) AS valor
    FROM pedidos p
   WHERE p.ped_situacao IN ('P','F')
     AND ${pedidoTemItensSQL("p")}
)`;

/**
 * @param foco o que a pergunta pediu (`focoDaCarteira`). Com foco, o bloco pedido vem primeiro e com destaque, e
 *   "maiores clientes" traz 10 nomes em vez de 4. Sem foco (panorama do dia, pergunta genérica), o painel de sempre.
 */
export async function ambienteCarteira(
  req: Request,
  foco: FocoDaCarteira | null = null,
) {
  const pool = db(req);
  /* 🔒 Carteira (atendimento): o painel mostra só os clientes do operador restrito (nomes, totais, últimas compras);
     sem vínculo = tudo zerado; master/gerência/interruptor desligado = a empresa. A referência de tempo
     ("último pedido") segue tenant-wide de propósito: é data da base, não dado de cliente. */
  const paramsCart: unknown[] = [];
  const clausulaCart = await carteiraClienteClause(
    req,
    paramsCart,
    "cc.cli_vendedor",
  );
  const naCarteira = (col: string): string =>
    clausulaCart
      ? `AND ${col} IN (SELECT cc.cli_codigo FROM clientes cc WHERE TRUE${clausulaCart})`
      : "";
  const bind = paramsCart.length ? paramsCart : undefined;

  const [resumo, topClientes, esfriados, recentes] = await Promise.all([
    pool.query(
      `
      WITH ${VENDA_POR_PEDIDO_SQL}
      SELECT
        (SELECT COUNT(*) FROM clientes c WHERE TRUE ${naCarteira("c.cli_codigo")})::int AS total,
        (SELECT COUNT(*) FROM clientes c WHERE cli_tipopes = 'A' ${naCarteira("c.cli_codigo")})::int AS ativos,
        (SELECT COUNT(DISTINCT ped_cliente) FROM pedidos
          WHERE ped_situacao IN ('P','F') AND ${pedidoTemItensSQL("pedidos")} ${naCarteira("ped_cliente")})::int  AS compraram,
        (SELECT COUNT(*) FROM clientes c
          WHERE c.cli_tipopes = 'A' ${naCarteira("c.cli_codigo")}
            AND NOT EXISTS (SELECT 1 FROM pedidos p
                             WHERE p.ped_cliente = c.cli_codigo
                               AND p.ped_situacao IN ('P','F')
                               AND ${pedidoTemItensSQL("p")}))::int           AS nunca_compraram,
        (SELECT COALESCE(SUM(valor), 0) FROM pv WHERE TRUE ${naCarteira("pv.ped_cliente")}) AS faturamento,
        ${ultimaDataDeVendaSQL("p.ped_situacao IN ('P','F') AND p.ped_data >= DATE '1990-01-01' AND p.ped_data <= CURRENT_DATE")} AS ultimo_pedido
    `,
      bind,
    ),
    pool.query(
      `
      WITH ${VENDA_POR_PEDIDO_SQL}
      SELECT c.cli_nomred, c.cli_cidade, c.cli_uf,
             COUNT(*)::int AS pedidos,
             SUM(p.valor) AS total,
             MAX(p.ped_data)::date AS ultima
        FROM pv p
        JOIN clientes c ON c.cli_codigo = p.ped_cliente
       WHERE TRUE ${naCarteira("p.ped_cliente")}
       -- por CÓDIGO do cliente (não pelo nome): o V1 agrupava por nome e fundia homônimos
       GROUP BY c.cli_codigo, c.cli_nomred, c.cli_cidade, c.cli_uf
       ORDER BY SUM(p.valor) DESC
       LIMIT ${foco === "maiores" ? 10 : 4}
    `,
      bind,
    ),
    pool.query(
      `
      /* SÓ CLIENTES ATIVOS (cli_tipopes = 'A'): este cartão alimenta a ação "ligar para quem
         esfriou", e a lei do filtro de ativos vale onde a pergunta é "agir agora". Antes a CTE
         contava todo cliente que já comprou — 309, contra os 291 ATIVOS do texto ao lado: 16
         inativos e 2 pedidos de cliente que nem existe mais no cadastro. Medido em 02/10/2026:
         esfriaram 114 de 309 (errado) → 98 de 291 (certo). O histórico de DINHEIRO continua sem filtro. */
      WITH ult AS (
        SELECT p.ped_cliente AS cli, MAX(p.ped_data) AS ultima
          FROM pedidos p
          JOIN clientes c ON c.cli_codigo = p.ped_cliente AND c.cli_tipopes = 'A'
         WHERE p.ped_situacao IN ('P','F') AND ${pedidoTemItensSQL("p")} ${naCarteira("p.ped_cliente")}
         GROUP BY 1
      ), ref AS (
        -- a referência é o último pedido de VENDA (P/F), nunca depois de hoje (F5 P-7)
        SELECT ${ultimaDataDeVendaSQL("p.ped_situacao IN ('P','F') AND p.ped_data >= DATE '1990-01-01' AND p.ped_data <= CURRENT_DATE")} AS base
      )
      SELECT COUNT(*)::int AS total,
             COUNT(*) FILTER (WHERE u.ultima < r.base - INTERVAL '90 days')::int AS esfriaram
        FROM ult u CROSS JOIN ref r
    `,
      bind,
    ),
    pool.query(
      `
      WITH ${VENDA_POR_PEDIDO_SQL}
      SELECT c.cli_nomred, p.ped_data::date AS quando, p.valor AS valor
        FROM pv p
        JOIN clientes c ON c.cli_codigo = p.ped_cliente
       WHERE TRUE ${naCarteira("p.ped_cliente")}
       ORDER BY p.ped_data DESC, p.valor DESC
       LIMIT 5
    `,
      bind,
    ),
  ]);

  const r = resumo.rows[0];
  const e = esfriados.rows[0];
  const totalAtivos = Number(r.ativos);
  const nunca = Number(r.nunca_compraram);
  const pctNunca = totalAtivos ? Math.round((nunca / totalAtivos) * 100) : 0;
  const ativosQueCompraram = totalAtivos - nunca;

  const objetos: unknown[] = [
    {
      id: "carteira",
      kind: "metrica",
      title: "Carteira",
      subtitle: "Cadastro ativo",
      icon: "users",
      weight: 1,
      accent: "lumina",
      /* O ⓘ da carteira (F5 P-6): 593 é o CADASTRO, não um número de compra. */
      qualification: {
        scope: "cadastro, comprando ou não",
        caveat:
          "Cadastro ativo = situação 'ativo' na ficha do cliente, tenham comprado ou não. " +
          "Não é o mesmo que 'clientes ativos' do BI e da home, que são os que compraram nos últimos 180 dias " +
          "(entre quem comprou nos últimos 12 meses).",
      },
      payload: {
        kind: "metrica",
        value: inteiro(totalAtivos),
        delta: `de ${inteiro(Number(r.total))} cadastrados`,
        deltaPositive: true,
      },
    },
    {
      id: "nunca-compraram",
      kind: "metrica",
      title: "Nunca compraram",
      subtitle: "Cadastro ativo, sem um pedido sequer",
      icon: "alert",
      // peso alto DE PROPÓSITO: é o número que pede ação, não o que dá orgulho
      weight: 0.95,
      accent: "ember",
      payload: {
        kind: "metrica",
        value: inteiro(nunca),
        delta: `${pctNunca}% do cadastro ativo`,
        deltaPositive: false,
      },
    },
    {
      id: "leitura",
      kind: "narrativa",
      title: "Leitura da IRIS",
      icon: "sparkles",
      weight: 0.9,
      accent: "aureole",
      payload: {
        kind: "narrativa",
        text:
          `Você tem ${inteiro(totalAtivos)} clientes com cadastro ativo, mas só ` +
          `${inteiro(ativosQueCompraram)} deles já fecharam um pedido. ` +
          `Os outros ${inteiro(nunca)} estão cadastrados e nunca compraram — ` +
          `são ${pctNunca}% do cadastro ativo parado. ` +
          `Entre quem já comprou, ${inteiro(Number(e.esfriaram))} de ` +
          `${inteiro(Number(e.total))} não voltam há mais de 90 dias.`,
        emphasis: `${inteiro(nunca)} nunca compraram`,
      },
    },
    {
      id: "maiores",
      kind: "lista",
      title: "Maiores clientes",
      subtitle: "Por faturamento acumulado",
      icon: "chart",
      weight: 0.85,
      accent: "lumina",
      payload: {
        kind: "lista",
        // ⚠️ `detail` é UMA LINHA na casca — o protótipo dela foi desenhado com
        // textos curtos ("+R$ 212 mil · +38%"). A 1ª versão mandava
        // "R$ 25,5 mi · 58 pedidos · BELO HORIZONTE/MG" e quebrava em 3 linhas,
        // estourando o card. Quem tem que caber no contrato é o dado, não o
        // contrário: valor · pedidos, e só. E 4 itens, não 8 — o card tem
        // altura fixa e o 5º já ficava cortado pela metade.
        items: topClientes.rows.map((c: Record<string, unknown>) => ({
          name: String(c.cli_nomred ?? "").trim(),
          detail: `${brlCurto(Number(c.total))} · ${c.pedidos} ped.`,
          severity: "calma",
        })),
      },
    },
    {
      id: "esfriaram",
      kind: "metrica",
      title: "Esfriaram",
      subtitle: "Sem comprar há mais de 90 dias",
      icon: "clock",
      weight: 0.6,
      accent: "violeta",
      /* O ⓘ: a régua desta contagem (a do BI e da home é outra base). */
      qualification: {
        scope: "mais de 90 dias, histórico inteiro",
        caveat:
          "Cadastro ativo que já comprou alguma vez e está há mais de 90 dias sem pedido, contados do último " +
          "pedido da base. Vale o histórico inteiro; a atenção da home e do BI (90 dias ou mais) olha só " +
          "quem comprou nos últimos 12 meses, por isso o número daqui é maior.",
      },
      payload: {
        kind: "metrica",
        value: inteiro(Number(e.esfriaram)),
        delta: `de ${inteiro(Number(e.total))} que já compraram`,
        deltaPositive: false,
      },
    },
  ];

  const insights = [
    {
      id: "i1",
      tone: "atencao",
      title: "A maior parte da carteira nunca comprou",
      body:
        `${inteiro(nunca)} clientes com cadastro ativo (${pctNunca}%) nunca fecharam um pedido. ` +
        `É o maior estoque de oportunidade que existe aqui — e ele não aparece em ` +
        `nenhum relatório de faturamento, porque não tem faturamento.`,
      action: "Ver quem nunca comprou",
    },
    insightDeConcentracao(
      topClientes.rows.map((c: Record<string, unknown>) => Number(c.total)),
      Number(r.faturamento),
    ),
  ].filter((i): i is NonNullable<typeof i> => i !== null);

  /* A frase de abertura responde ao FOCO da pergunta (11/11/2026); sem foco, a de sempre. */
  const somaDosMaiores = topClientes.rows.reduce(
    (s: number, c: Record<string, unknown>) => s + Number(c.total),
    0,
  );
  const faturamentoTotal = Number(r.faturamento);
  const focusStatement =
    foco === "maiores" && topClientes.rows.length > 0 && faturamentoTotal > 0
      ? `Seus ${topClientes.rows.length} maiores clientes somam ${brlCurto(somaDosMaiores)} — ` +
        `${Math.round((somaDosMaiores / faturamentoTotal) * 100)}% de tudo que a carteira já comprou.`
      : foco === "esfriaram"
        ? `${inteiro(Number(e.esfriaram))} de ${inteiro(Number(e.total))} clientes que já compraram ` +
          `não voltam há mais de 90 dias.`
        : `Seu cadastro ativo tem ${inteiro(totalAtivos)} clientes — e ` +
          `${inteiro(nunca)} deles nunca compraram.`;

  return {
    cognition: "revelando",
    focusStatement,
    objects: ordenarPorFoco(
      objetos as Array<{ id: string; weight?: number }>,
      foco,
    ),
    insights,
    timeline: recentes.rows.map((p: Record<string, unknown>, i: number) => ({
      id: `t${i}`,
      label: String(p.cli_nomred ?? "").trim(),
      when: `${brlCurto(Number(p.valor))} · ${new Date(String(p.quando)).toLocaleDateString("pt-BR")}`,
      accent: "lumina",
    })),
    actions: [
      { id: "a1", label: "Listar os que nunca compraram" },
      { id: "a2", label: "Ver quem esfriou há mais de 90 dias" },
    ],
    suggestions: [
      { id: "s1", phrase: "Quem nunca comprou?" },
      { id: "s2", phrase: "Quem esfriou?" },
      { id: "s3", phrase: "Maiores clientes" },
    ],
    // Procedência — a casca ainda não tem campo pra isso (o briefing dela pede
    // 4 modos: FATO/ESPECIALISTA/BATEDOR/ESCALA). Vai aqui pra não se perder.
    _fonte: {
      modo: "FATO",
      origem: "consulta somente-leitura ao banco do próprio tenant",
      medido_em: new Date().toISOString(),
      ultimo_pedido_da_base: r.ultimo_pedido,
    } satisfies FonteDoTurno,
  };
}

/**
 * A ROTA — a IRIS como ESPECIALISTA EM ROTEIRO.
 *
 * Hamilton, 2026-08-05: *"A IRIS precisa se tornar especialista nisso também
 * viu, ela tem que ajudar o representante a montar a rota da melhor forma
 * possível."*
 *
 * ── O QUE "AJUDAR" SIGNIFICA AQUI ─────────────────────────────────────────
 * NÃO é recalcular a rota por fora — ela lê o MESMO `roteiros.service.ts` que
 * a tela desenha (duas fontes do mesmo número sempre viram duas verdades; foi
 * assim que o "espelho" do resolver de preço do V1 mentiu por anos).
 *
 * O que ela acrescenta é o que um humano experiente acrescentaria: **dizer por
 * onde COMEÇAR e por quê.** O REP sabe dirigir; ele não sabe, olhando 51
 * roteiros de uma vez, qual deles paga a gasolina. A IRIS sabe porque tem os
 * quatro números na mão: quantos clientes, quantos estão parados, quanto vale,
 * e quantos km custa.
 *
 * ── O CRITÉRIO, EXPLÍCITO (nunca um score secreto) ────────────────────────
 * **Clientes por 100 km.** É a única razão honesta entre o que se ganha
 * (gente pra visitar) e o que se paga (estrada). A IRIS mostra a conta em
 * texto, então o REP pode discordar dela com argumento — que é exatamente o
 * que se espera de um conselho e nunca de um ranking mágico.
 *
 * Roteiro de uma cidade só (0 km) não entra nesse ranking: dividir por zero
 * daria "eficiência infinita" e a IRIS recomendaria sempre ficar em casa.
 */
async function ambienteRota(
  req: Request,
  /** Rota por indústria (F2, 04/12/2026): a pergunta citou UMA indústria ao alcance de quem pergunta. */
  industria?: { id: number; nome: string },
) {
  // 🔴 A IRIS SEMPRE pede o churn e SEMPRE ordena por risco, mesmo que a tela
  // esteja mostrando por gente. Não é inconsistência — é a divisão de trabalho:
  // a tela mostra o território, ela dá o CONSELHO. E conselho de rota que
  // ignora quem está indo embora não é conselho, é lista de endereços.
  // (Hamilton, 2026-08-05: *"sugerir visitas baseado em CHURN"*.)
  const opcoes = lerOpcoes(req.query as Record<string, unknown>);
  const { roteiros, raioKm, diasParaEsfriar, pracas, foraDoMapa } =
    await calcularRoteiros(req, {
      ...opcoes,
      comChurn: true,
      ordem: "risco",
      ...(industria ? { industriaId: industria.id } : {}),
    });
  /* Com indústria, cada frase diz de qual: «em risco» passa a ser nas compras DELA. */
  const naIndustria = industria ? ` na ${industria.nome}` : "";

  if (!roteiros.length) {
    return {
      ...ambienteNaoSei("por onde viajar"),
      focusStatement:
        "Não achei nenhuma cidade com cliente ativo e coordenada conhecida.",
    };
  }

  // Com `ordem: "risco"`, o primeiro é o que tem mais DINHEIRO ESCORRENDO.
  const maior = roteiros[0];
  const riscoTotal = roteiros.reduce(
    (s, r) => s + (r.risco?.valorEmRisco ?? 0),
    0,
  );
  // O maior em GENTE — para a IRIS conseguir contrastar os dois critérios
  // quando eles discordam, que é justamente quando o conselho vale alguma
  // coisa. Medido no laboratório: IBATIBA (6 clientes) carrega 4× mais risco
  // que TRIÂNGULO MINEIRO (74 clientes) — 12ª posição por gente, 3ª por risco.
  const maisGente = [...roteiros].sort((a, b) => b.clientes - a.clientes)[0];
  // A parada com mais dinheiro em risco DENTRO do roteiro recomendado, e o
  // cliente que mais pesa lá. É o "onde exatamente" que fecha o conselho.
  const paradaCritica = [...maior.paradas].sort(
    (a, b) => (b.risco?.valorEmRisco ?? 0) - (a.risco?.valorEmRisco ?? 0),
  )[0];
  const clienteCritico = paradaCritica?.risco?.principais?.[0] ?? null;
  const sangrandoTotal = roteiros.reduce(
    (s, r) => s + (r.risco?.sangrando ?? 0),
    0,
  );
  const clientesEmRisco = roteiros.reduce(
    (s, r) => s + (r.risco?.clientes ?? 0),
    0,
  );

  // O mais EFICIENTE entre os que exigem estrada. Ver a nota sobre 0 km acima.
  const comEstrada = roteiros.filter((r) => r.kmEntreCidades > 0);
  const eficiencia = (r: (typeof roteiros)[number]) =>
    (r.clientes / r.kmEntreCidades) * 100;
  const melhorViagem = comEstrada.length
    ? [...comEstrada].sort((a, b) => eficiencia(b) - eficiencia(a))[0]
    : null;

  // Onde está o dinheiro DORMINDO: parados (nunca + esfriaram) em peso.
  const maisAdormecido = [...roteiros].sort(
    (a, b) => b.nuncaCompraram + b.esfriaram - (a.nuncaCompraram + a.esfriaram),
  )[0];

  const objetos: unknown[] = [
    {
      id: "conselho",
      kind: "narrativa",
      title: `Por onde eu começaria${naIndustria}`,
      icon: "sparkles",
      weight: 1,
      accent: "aureole",
      payload: {
        kind: "narrativa",
        text:
          `Montei ${inteiro(roteiros.length)} roteiros a partir de ` +
          `${inteiro(pracas)} cidades onde você tem cliente ativo — sem você ` +
          `cadastrar nada. Mas não ordenei por tamanho: ordenei por ` +
          `DINHEIRO ESCORRENDO${industria ? ` nas compras da ${industria.nome}` : ""}. ` +
          `Eu iria a ${maior.nome} primeiro, onde tem ` +
          `${brlCurto(maior.risco?.valorEmRisco ?? 0)} em risco ` +
          ((maior.risco?.clientes ?? 0) === 1
            ? `num cliente só`
            : `entre ${inteiro(maior.risco?.clientes ?? 0)} clientes`) +
          (clienteCritico
            ? ` — e a parada é ${paradaCritica.cidade}, por causa do ` +
              `${clienteCritico.nome}: ${brlCurto(clienteCritico.valorEmRisco)} ` +
              `a menos que no semestre passado. `
            : `. `) +
          // Só contrasta os critérios quando eles DISCORDAM. Se o maior em
          // gente já é o maior em risco, repetir isso é enrolação.
          (maisGente.id !== maior.id
            ? `Se você olhasse só por número de clientes, iria pra ` +
              `${maisGente.nome} (${inteiro(maisGente.clientes)} clientes) — mas ` +
              `lá só tem ${brlCurto(maisGente.risco?.valorEmRisco ?? 0)} em risco.`
            : melhorViagem && melhorViagem.id !== maior.id
              ? `Se a ideia for pegar a estrada, a viagem que mais rende em ` +
                `visita é ${melhorViagem.nome}: ` +
                `${eficiencia(melhorViagem).toFixed(0)} clientes a cada 100 km.`
              : ``),
        emphasis: maior.nome,
      },
    },
    {
      id: "paradas",
      kind: "fluxo",
      // O `fluxo` mostra **R$ em risco por parada**, não contagem de cliente.
      // Contagem já está na tela; o que a IRIS acrescenta é o peso.
      title: `Onde parar — ${maior.nome}`,
      // Uma cidade só não tem trajeto: "0 km" soava como erro.
      subtitle:
        maior.kmEntreCidades > 0
          ? `${maior.kmEntreCidades} km · na ordem do trajeto`
          : `Uma cidade só · sem estrada entre paradas`,
      icon: "route",
      weight: 0.95,
      accent: "lumina",
      payload: {
        kind: "fluxo",
        // `fluxo` é barra horizontal: rótulo + valor. Cabem ~6 sem apertar.
        // Filtra as paradas SEM risco: barra de valor zero não informa nada e
        // ainda rouba o lugar de uma que informa.
        nodes: maior.paradas
          .filter((p) => (p.risco?.valorEmRisco ?? 0) > 0)
          .slice(0, 6)
          .map((p) => ({
            label: `${p.ordem}. ${p.cidade}`,
            value: p.risco?.valorEmRisco ?? 0,
          })),
      },
    },
    {
      id: "risco",
      kind: "metrica",
      title: "Em risco nas rotas",
      subtitle: "A menos que no semestre anterior",
      icon: "clock",
      weight: 0.85,
      accent: "violeta",
      payload: {
        kind: "metrica",
        value: brlCurto(riscoTotal),
        // 🔴 O delta conta SÓ quem está em risco de churn. A primeira versão
        // somava `nuncaCompraram + esfriaram` e dizia "557 de 750 parados" —
        // misturando 486 clientes que NUNCA compraram (aquisição, problema
        // diferente) com quem está indo embora. Número inflado é número
        // mentiroso, mesmo quando cada parcela é verdadeira.
        delta: `${inteiro(clientesEmRisco)} clientes indo embora ou encolhendo`,
        deltaPositive: false,
      },
    },
    {
      id: "melhores",
      kind: "lista",
      title: "Roteiros por dinheiro em risco",
      subtitle: "Valor · clientes em risco",
      icon: "chart",
      weight: 0.7,
      accent: "lumina",
      payload: {
        kind: "lista",
        // 4 itens e `detail` de UMA LINHA — o card tem altura fixa (lição
        // aprendida quando "R$ 25,5 mi · 58 pedidos · BELO HORIZONTE/MG"
        // quebrou em três linhas e estourou o objeto).
        items: roteiros.slice(0, 4).map((r) => ({
          name: r.nome,
          detail: `${brlCurto(r.risco?.valorEmRisco ?? 0)} · ${inteiro(r.risco?.clientes ?? 0)} cli`,
          severity: (r.risco?.sangrando ?? 0) > 0 ? "risco" : "atencao",
        })),
      },
    },
  ];

  const insights = [
    {
      id: "i1",
      tone: "descoberta",
      title: "Você não precisa cadastrar rota nenhuma",
      body:
        `Estes ${inteiro(roteiros.length)} roteiros saíram do que já estava no ` +
        `sistema: onde seus clientes ficam, quando compraram e quanto renderam. ` +
        `Nenhum clique de cadastro. O que você fizer daqui pra frente é AJUSTE, ` +
        `não construção.`,
      action: "Ver todos os roteiros",
    },
    // 🔴 O INSIGHT QUE JUSTIFICA O MÓDULO INTEIRO: quantos clientes estão
    // encolhendo SEM atrasar. Nenhum "sem comprar há 90 dias" alcança esses.
    ...(sangrandoTotal > 0
      ? [
          {
            id: "i2",
            tone: "atencao",
            title: `${inteiro(sangrandoTotal)} clientes estão encolhendo sem sumir`,
            body:
              `Eles compram na data certa, no ritmo de sempre — só que muito ` +
              `menos. Como não estão atrasados, nenhum alerta de "cliente ` +
              `parado" pega eles. É o tipo de perda que só aparece quando ` +
              `alguém compara semestre com semestre. Estão espalhados pelas ` +
              `rotas e somam parte dos ${brlCurto(riscoTotal)} em risco.`,
            action: "Ver quem está encolhendo",
          },
        ]
      : []),
    {
      id: "i2b",
      tone: "atencao",
      title: `${maisAdormecido.nome} é onde tem mais gente parada`,
      body:
        `${inteiro(maisAdormecido.nuncaCompraram)} nunca compraram e ` +
        `${inteiro(maisAdormecido.esfriaram)} esfriaram, num roteiro de ` +
        `${maisAdormecido.cidades} ${maisAdormecido.cidades === 1 ? "cidade" : "cidades"}. ` +
        `Uma visita ali mexe com mais carteira parada do que em qualquer outro.`,
      action: `Abrir ${maisAdormecido.nome}`,
    },
    {
      id: "i3",
      tone: "positivo",
      title: "Suas regiões foram respeitadas",
      body:
        `${inteiro(roteiros.filter((r) => r.derivadoDeRegiao).length)} dos ` +
        `roteiros vieram das regiões que você já tinha desenhado — eu não parti ` +
        `nenhuma delas pra encurtar estrada. Os outros ` +
        `${inteiro(roteiros.filter((r) => !r.derivadoDeRegiao).length)} eu agrupei ` +
        `por proximidade (raio de ${raioKm} km).`,
      /* 🔴 04/12/2026: aqui ela prometia «você pode salvar qualquer um deles COMO uma região nova», com a ação
         «Salvar como região». Isso não existe em tela nenhuma. A IRIS só oferece o que o RepOne faz. */
    },
    // 🔴 A IRIS AVISA QUANDO A SOMA NÃO FECHA. Este insight só existe se
    // alguém ficou de fora — e nesse caso ela diz quantos e por quê, em vez de
    // deixar o REP achar que os roteiros cobrem a carteira inteira. Medido no
    // laboratório: 9 clientes ativos sem cidade nenhuma no cadastro.
    ...(foraDoMapa.semCidade + foraDoMapa.cidadeSemCoordenada > 0
      ? [
          {
            id: "i4",
            tone: "atencao",
            title: "Nem todo mundo entrou nos roteiros",
            body:
              (foraDoMapa.semCidade > 0
                ? `${inteiro(foraDoMapa.semCidade)} clientes ativos estão sem cidade ` +
                  `na ficha, então eu não sei onde eles ficam. `
                : ``) +
              (foraDoMapa.cidadeSemCoordenada > 0
                ? `${inteiro(foraDoMapa.cidadeSemCoordenada)} estão numa cidade que ` +
                  `eu não consigo localizar no mapa. `
                : ``) +
              `Preferi te contar a fingir que os roteiros cobrem a carteira toda.`,
            action: "Ver quem está sem cidade",
          },
        ]
      : []),
  ];

  return {
    cognition: "revelando",
    focusStatement:
      `${brlCurto(riscoTotal)} escorrendo pelas suas rotas${naIndustria} — comece por ` +
      `${maior.nome}, ${brlCurto(maior.risco?.valorEmRisco ?? 0)} em risco.`,
    objects: objetos,
    insights,
    /* A timeline é a lista de QUEM visitar na viagem recomendada (F2, 04/12/2026: o REP visita clientes, não
       cidades). Os maiores de cada parada, com a situação e quanto compraram a menos. A lista inteira, com telefone,
       está na janela Itinerários de Visita. */
    timeline: maior.paradas
      .flatMap((p) =>
        (p.risco?.principais ?? []).map((c) => ({ ...c, cidade: p.cidade })),
      )
      .sort((a, b) => b.valorEmRisco - a.valorEmRisco)
      .slice(0, 5)
      .map((c, i) => ({
        id: `t${i}`,
        label: `${c.nome} — ${c.cidade}`,
        when:
          `${SITUACAO[c.estado] ?? c.estado}` +
          (c.valorEmRisco > 0 ? ` · ${brlCurto(c.valorEmRisco)} a menos` : ""),
        accent: "lumina",
      })),
    actions: [
      { id: "a1", label: `Abrir ${maior.nome}` },
      { id: "a2", label: "Ver quem está encolhendo" },
    ],
    suggestions: [
      { id: "s1", phrase: "Quem está encolhendo sem eu perceber?" },
      { id: "s2", phrase: "Qual viagem rende mais por quilômetro?" },
      { id: "s3", phrase: "Mostre minha carteira de clientes" },
    ],
    _fonte: {
      modo: "ESPECIALISTA",
      /* A Casca mostra isto ao REP como «Fonte: …». Era «roteiros.service.ts — mesma fonte de /roteiros/sugeridos»:
         nome de arquivo não é fonte para quem vende (04/12/2026). O detalhe técnico fica no critério, abaixo. */
      origem:
        "sua carteira e suas vendas; distâncias em linha reta entre as cidades",
      criterio_do_conselho:
        "ordem por VALOR EM RISCO (churn.service.ts: queda de volume 6m x 6m + " +
        "atraso relativo ao ritmo mediano do próprio cliente); " +
        "eficiência = clientes por 100 km (roteiros de 0 km fora)",
      parametros: { raioKm, diasParaEsfriar },
      limitacao:
        "parada = centroide do município; ordem DENTRO da cidade não é calculada",
      medido_em: new Date().toISOString(),
    } satisfies FonteDoTurno,
  };
}

/** Roteia a intenção. Hoje: roteiro de viagem, carteira de clientes,
 *  ou a verdade de que não sei. */
/**
 * A pergunta cruza DOIS períodos, ou pede um recorte que o painel não faz?
 *
 * O painel de carteira responde ESTADO no presente. Estas formas pedem
 * COMPARAÇÃO entre momentos — e o painel responderia outra coisa, com cara de
 * resposta certa.
 *
 * Conservador de propósito: só desvia com sinal FORTE (dois anos citados, ou
 * verbo de perda junto de um período). "Minha carteira", "quem nunca comprou"
 * e "meus maiores clientes" continuam no painel, que é onde devem ficar.
 */
export function temRecorteDeTempoCruzado(alvo: string): boolean {
  /* Dois anos de 4 dígitos na mesma frase: "2025 e 2026", "de 2024 a 2026".
     ⚠️ Os `\b` aqui já custaram uma hora de investigação: o script que gerou
     este trecho interpretou `\b` como o CARACTERE de backspace (0x08) e
     gravou um byte de controle INVISÍVEL dentro do regex. Ficou
     `/‹BS›20\d{2}‹BS›/`, que nunca casa — e o código parecia certo em toda
     leitura, no editor e no `String(fn)`. Só o `od -c` mostrou.
     Lição: gerar código com escapes por script é armadilha; para regex,
     escrever à mão. */
  const anos = alvo.match(/\b20\d{2}\b/g) ?? [];
  if (new Set(anos).size >= 2) return true;

  /* Verbo de PERDA + um período qualquer: "sumiram em 2026", "pararam de
   comprar este ano", "deixaram de comprar desde junho". */
  const perda =
    /sum(iu|iram)|parou|pararam|deixou|deixaram|abandon|nao (voltou|voltaram)|não (voltou|voltaram)|perdi|perdemos/;
  const periodo =
    /\b20\d{2}\b|este ano|ano passado|semestre|trimestre|desde|jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez/;
  return perda.test(alvo) && periodo.test(alvo);
}

/**
 * A pergunta é sobre a CARTEIRA (o painel de estado)?
 *
 * Extraída do handler em 2026-08-29, no fim de um dia em que este predicado
 * derrubou três correções feitas no lugar errado. Hamilton perguntou:
 *
 *     "Como está a IMA em relação à meta?"
 *
 * e recebeu o painel da carteira — 582 ativos, 298 que nunca compraram —
 * duas vezes, IDÊNTICO byte a byte. A repetição exata era a pista: modelo
 * nenhum repete texto palavra por palavra; construtor determinístico, sim.
 * Enquanto isso, três correções foram feitas em quem nem via a pergunta:
 * o mapa de tools do systemPrompt, o roteador Haiku/Sonnet (de um provedor
 * que não estava ativo) e o upgrade de modelo no ramo OpenAI DO CHAT — e a
 * tela do REP não chama o chat, chama ESTE endpoint.
 *
 * O culpado era uma palavra dentro da allowlist: `relacao|relação`. Posta
 * para casar "relação de clientes" (relação = lista, no português comercial),
 * ela também casava "em RELAÇÃO à meta" — e a pergunta de meta morria no
 * painel de carteira antes de alcançar a ponte e as tools.
 *
 * Duas mudanças, e o porquê de cada uma:
 *
 * 1. `relacao|relação` SAIU do padrão. "Relação DE CLIENTES" continua
 *    entrando — a palavra "clientes" ao lado já casa com `client`. O que o
 *    termo adicionava sozinho era exatamente a classe de falso positivo
 *    "em relação a/à" — locução que aparece grudada em QUALQUER assunto
 *    (meta, preço, ano passado), nunca só em carteira.
 *
 * 2. Pergunta de META nunca é carteira (`ehPerguntaDeMeta`, o detector
 *    determinístico do router). É a terceira exceção esculpida neste
 *    predicado — indústria-sem-cliente (2026-08-28) e recorte de tempo
 *    cruzado (2026-08-29 de manhã) são as outras duas, pelo MESMO motivo:
 *    o painel responde estado presente da carteira, e pergunta de outro
 *    assunto respondida com cara de resposta certa é o pior erro possível —
 *    o REP não tem como desconfiar.
 */
/**
 * 🔴 A PERGUNTA DE JULGAMENTO — o eixo que faltava (2026-08-31).
 *
 * Achado do Curador do Corpus, e a crítica dele é justa. Hamilton perguntou:
 *
 *   "Tenho um cliente que comprava todo mês e parou há 60 dias. Vale a pena
 *    eu ligar, ou é melhor investir esse tempo em prospectar? Me explica seu
 *    raciocínio."
 *
 * A IRIS respondeu com o panorama da carteira — 582 ativos, 298 que nunca
 * compraram — e carimbou FATO. Os mesmos 582 e 298 do caso de 29/08.
 *
 * O log do turno provou a causa e REFUTOU a hipótese mais elaborada (a de que
 * o corpus teria sido cortado): `rota: carteira`. A pergunta nunca chegou ao
 * chat. Não houve seleção de contexto, não houve Haiku, não houve ofício — o
 * construtor determinístico respondeu direto, porque a frase tinha a palavra
 * `cliente`.
 *
 * ── A lição, e ela é sobre COMO eu consertei ──────────────────────────────
 * Em 29/08 fiz `ehPerguntaDeMeta` e chamei de resolvido. O Curador nomeou o
 * que ficou:
 *
 *   > "A carteira é a rota gorda. Tapar a entrada 'meta' não fecha a porta —
 *      só fecha AQUELA porta."
 *
 * Cada exceção nova (indústria, tempo cruzado, meta) tapava uma entrada e
 * deixava o dreno aberto. A correção não é a quarta exceção: é inverter a
 * pergunta. O painel deixa de perguntar "tem a palavra cliente?" e passa a
 * exigir sinal POSITIVO de que se quer ESTADO — quantos, quem, listar.
 *
 * Pergunta que não pede estado não é da carteira, mesmo falando de cliente.
 */
const PEDE_JULGAMENTO: RegExp[] = [
  /\bvale a pena\b/,
  /\bdevo\b|\bdeveria\b/,
  /o que (voc[êe] )?(acha|sugere|recomenda)/,
  /\bmelhor\s+(op[çc][ãa]o|caminho|investir|focar)/,
  /me explica|explique|seu racioc[íi]nio|por que voc[êe]/,
  /\bcomo (eu )?(fa[çc]o|abordo|reconquisto|recupero)\b/,
  /\bo que fa(z|ria) voc[êe]\b/,
];

/** A pergunta pede uma DECISÃO ou um critério — não um número. */
export function ehPerguntaDeJulgamento(pergunta: string): boolean {
  const alvo = pergunta.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const original = pergunta.toLowerCase();
  return PEDE_JULGAMENTO.some((p) => p.test(alvo) || p.test(original));
}

/**
 * O painel de carteira responde ESTADO: quantos clientes existem, quem nunca
 * comprou, quem esfriou. É uma fotografia, não um conselho.
 *
 * A allowlist agora tem DUAS partes, e as duas precisam casar:
 *   1. o ASSUNTO é a carteira (cliente, comprou, esfriou…);
 *   2. e a pergunta PEDE ESTADO — contagem, lista, situação.
 *
 * Sem a segunda, "tenho um cliente que parou, vale a pena ligar?" entrava
 * pelo assunto e recebia a fotografia inteira no lugar do conselho.
 */
const PEDE_ESTADO: RegExp[] = [
  /\bquant[oa]s?\b/,
  /* `me d[aeêá]` cobre "me dá", "me dê" e "me de" — o REP escreve dos três
     jeitos, e a 1ª versão só tinha "dê/de". Um teste antigo pegou: "me dá a
     relação de clientes" saía do painel, que é onde ela sempre esteve.
     `relaç|relac` porque "relação de clientes" é como se pede uma LISTA no
     português comercial — o pedido de estado mais comum da casa. */
  /\b(mostr|list|me d[aeêá]|traz|exib|rela[çc])/,
  /\bquem\b/,
  /\bminha carteira\b|\bda carteira\b/,
  /\bmaiores\b|\btop\b|\branking\b/,
  /\bnunca compr/,
  /\bativos?\b|\binativos?\b/,
  /\bem risco\b|\besfri/,
];

/**
 * Pede a LISTA de quem esfriou, ou o estado da carteira — o que, com uma indústria citada, a régua responde sem modelo.
 * Pergunta sobre um cliente, pedido de conselho, meta ou recorte de tempo continuam com a ponte.
 */
export function ehListaDeRiscoNaIndustria(pergunta: string): boolean {
  const n = pergunta
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
  if (ehPerguntaDeJulgamento(pergunta) || ehPerguntaDeMeta(pergunta))
    return false;
  if (/\b(20\d\d|ano|mes|meses|trimestre|semestre|semana|desde)\b/.test(n))
    return false;
  if (/\bcomo\s+(esta|anda|vai)\b.*\bcarteira\b/.test(n)) return true;
  return (
    assuntoDaPergunta(pergunta) === "risco" &&
    /\b(quem|quais|clientes)\b/.test(n)
  );
}

export function ehPerguntaDaCarteira(pergunta: string): boolean {
  const alvo = pergunta.toLowerCase();

  /* 🔴 O DRENO, fechado primeiro. Pergunta de julgamento NUNCA é painel —
     nem quando fala de cliente, nem quando fala de carteira. Ela é o caso
     que o ofício da IRIS chama de trabalho dela: decidir e explicar. */
  if (ehPerguntaDeJulgamento(pergunta)) return false;

  /* Guarda de medição (I5): "quais clientes estão em risco?" é o atalho que a
     própria IRIS oferece quando não consegue medir — e ele caía AQUI, no
     painel estático (fotografia de >90 dias), sem nunca chegar a
     `clientes_em_risco`. Risco/churn é medido pela régua oficial, via ponte. */
  if (guardaLigada() && /\bem risco\b|\bchurn\b/.test(alvo)) return false;

  /* Sinal POSITIVO de que se quer estado. Antes era só o assunto, e "cliente"
     — a palavra mais genérica do vocabulário — bastava. */
  if (!PEDE_ESTADO.some((p) => p.test(alvo))) return false;

  return (
    /client|carteira|comprou|compraram|esfri|maiores/.test(alvo) &&
    /* Pergunta sobre INDÚSTRIA/MARCA sem mencionar cliente → ponte (a tool
       `minhas_vendas` agrupa por indústria; o painel responderia cadastro). */
    !(
      /ind[uú]stri|marca|fornecedor|fabricante|f[aá]brica/.test(alvo) &&
      !/client/.test(alvo)
    ) &&
    /* Recorte de tempo cruzado ("compraram em 2025 e sumiram em 2026") →
       ponte. O painel responde presente; cruzamento é trabalho de tool. */
    !temRecorteDeTempoCruzado(alvo) &&
    /* SÉRIE NO TEMPO ("evolução do faturamento mensal", "mês a mês") → ponte. O painel responde
       o PRESENTE; uma série é trabalho de tool. Medido em 02/10/2026: "Mostre a evolução do
       faturamento mensal da minha carteira nos últimos seis meses" recebia o painel de estado
       (589 ativos, 298 nunca compraram), que não responde nada do que foi perguntado. */
    !pedeSerieNoTempo(alvo) &&
    /* GRÁFICO, CURVA ou CRUZAMENTO ("curva sobreposta… cruzado com…") nunca é fotografia da carteira
       (10/11/2026: recebeu 593 ativos e 299 que nunca compraram no lugar da curva pedida). */
    !pedeGraficoOuCruzamento(alvo) &&
    /* META nunca é carteira — nem quando a frase diz "em relação à meta". */
    !ehPerguntaDeMeta(pergunta)
  );
}
type PonteOk = Extract<
  Awaited<ReturnType<typeof responderPorChat>>,
  { ok: true }
>;

/**
 * A ferramenta que ASSINA o turno (selo de fato). Quando a guarda de medição
 * tirou o selo (`semSelo`), ninguém assina: sem `_fonte`, sem carimbo.
 */
export function ferramentaQueRespondeu(viaChat: PonteOk): string | undefined {
  return viaChat.semSelo
    ? undefined
    : (viaChat.ultimaTool ?? viaChat.generico?.nome);
}

/**
 * O ambiente de TEXTO da ponte. O carimbo "Consultei o banco" depende do
 * selo; quando a IRIS não mediu, o atalho vira o primeiro chip (o texto curto
 * some no card, < 40 caracteres).
 */
export function ambienteDoTextoDaPonte(
  pergunta: string,
  viaChat: PonteOk,
  nomeDoRep: string,
) {
  let ambiente = ambienteDeTexto(
    pergunta,
    viaChat.texto,
    nomeDoRep,
    /* 🔴 O SINAL de que houve consulta (2026-09-01). `undefined` = nenhum carimbo. */
    viaChat.semSelo ? undefined : viaChat.ultimaTool,
  );
  if (viaChat.sugestao) {
    ambiente = {
      ...ambiente,
      suggestions: [
        { id: "s1", phrase: viaChat.sugestao },
        ...(ambiente.suggestions ?? []).slice(1),
      ],
    };
  }
  return ambiente;
}

/**
 * O filtro de cortesia (narrativa que não fala dos dados some) e, DEPOIS dele,
 * o aviso da guarda: com `semSelo` por falta da análise de risco, entra um
 * card próprio — o filtro não pode engoli-lo.
 */
export function finalizarObjetosDaPonte(
  objetos: ObjetoVivo[],
  viaChat: PonteOk,
): ObjetoVivo[] {
  const filtrados = objetos.filter(
    (o) =>
      o.kind !== "narrativa" ||
      falaDosDados(String((o.payload as { text?: string })?.text ?? "")),
  );
  if (!viaChat.semSelo || viaChat.sugestao) return filtrados;
  return [
    ...filtrados,
    {
      id: "aviso-sem-risco",
      kind: "narrativa",
      title: "Sobre esta resposta",
      icon: "info",
      weight: 0.3,
      accent: "lumina",
      payload: { kind: "narrativa", text: LINHA_SEM_RISCO },
    },
  ];
}

export async function environmentHandler(
  req: Request,
  res: Response,
): Promise<void> {
  // Negociação aditiva: clientes antigos continuam recebendo o mesmo JSON.
  // Só códigos de progresso fixos; nenhum SQL, argumento ou dado de cliente.
  const streaming = (req.get("accept") ?? "")
    .split(",")
    .some((part) => part.trim() === "text/event-stream");
  let disconnected = false;
  const onClose = () => {
    // F3 — só é desconexão se a resposta NÃO foi finalizada por nós: num fluxo
    // normal o `res.end()` marca `writableEnded=true` e o `close` é o fim
    // legítimo. `req.on('close')` NÃO serve (dispara em POST concluído).
    if (!res.writableEnded) disconnected = true;
  };
  res.on("close", onClose);
  const send = (event: string, data: unknown) => {
    if (!disconnected && !res.writableEnded)
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };

  const progress = (phase: string) => {
    if (streaming) send("progress", { phase });
  };
  if (streaming) {
    res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("X-Accel-Buffering", "no");
    res.flushHeaders();
    progress("recebida");
  }
  try {
    const pergunta = String(req.query.q ?? "").trim();
    const alvo = pergunta.toLowerCase();

    // Allowlist de intenção — nunca "diferente de" (lição do domínio fechado).
    // O predicado vive em `ehPerguntaDaCarteira` (exportado, testável): três
    // exceções esculpidas em três dias — indústria-sem-cliente, recorte de
    // tempo cruzado, e META — todas pela mesma lei: o painel responde estado
    // presente da carteira; assunto alheio respondido com cara de resposta
    // certa é o erro que o REP não tem como desconfiar. Histórico completo no
    // comentário da função.
    const ehRota =
      /rota|roteiro|viag|visit|itiner|kilom|quil[oô]m|deslocar|dirigir|estrada|onde ir|por onde/.test(
        alvo,
      );
    /* Antes de qualquer leitura: o REP vê o progresso enquanto o banco trabalha. */
    if (ehRota) progress("calculando_roteiros");

    /* Citou uma indústria pelo nome? O painel de carteira não recebe indústria: vai para a ponte
       (F0-03, 04/12/2026). */
    const leituraDasIndustrias = lerIndustriasCitadas(
      /* `db(req)` só dentro da leitura: falha de banco aqui não derruba a pergunta. */
      { query: async (sql, params) => db(req).query(sql, params) },
      pergunta,
    );
    /* O roteiro não depende disto para começar: a leitura corre ao lado e só decide o aviso no fim. */
    const industrias = ehRota ? [] : await leituraDasIndustrias;
    const ehCarteira =
      industrias.length === 0 && ehPerguntaDaCarteira(pergunta);

    // Rota primeiro: "quais CLIENTES eu visito na rota?" casa com os dois
    // padrões, e a intenção real ali é a ROTA.
    if (disconnected) return;
    /* Telemetria de DECISÃO — proposta nº 1 do relatório do Caso da Meta
       (2026-08-29). Neste dia, três correções foram feitas em endpoints que a
       pergunta nunca percorria; a linha equivalente do chat (🧭) foi o que
       denunciou o caminho, pela AUSÊNCIA. Esta imprime a rota escolhida em
       TODA requisição: o próximo "consertei e não mudou" morre num grep.
       Só a decisão e a pergunta — nenhum dado de cliente, nenhum SQL. */
    /* UMA indústria e pedido de lista/estado: a régua responde só pelas compras dela (F0-04). */
    const riscoNaIndustria =
      !ehRota && industrias.length === 1 && ehListaDeRiscoNaIndustria(pergunta);
    const rota = ehRota
      ? "rota"
      : riscoNaIndustria
        ? "risco-industria"
        : ehCarteira
          ? "carteira"
          : "ponte";
    console.log(
      `🧭 [iris/environment] rota: ${rota} · "${pergunta.slice(0, 80)}"`,
    );

    if (ehCarteira || riscoNaIndustria) progress("consultando_carteira");
    /* 🔴 AQUI CAIU A MORDAÇA (Hamilton, 2026-08-28).

       Até agora, intenção fora das duas cobertas devolvia `ambienteNaoSei` —
       e o REP ouvia "ainda não sei responder isso com dado real" para
       perguntas que a IRIS SABE responder: faturamento, vendas, pedidos,
       meta, preço. As 9 tools existiam; faltava a ponte até elas.

       Agora a superfície tenta o CHAT antes de desistir. Só quando ele também
       não resolve é que o "não sei" volta — e aí ele é verdade, não um limite
       de encanamento. Ver `ambienteViaChat.ts`. */
    const doRisco = riscoNaIndustria
      ? await ambienteRiscoDaIndustria(
          ehGestor(req) ? req : requestPessoal(req),
          industrias[0]!,
          ehGestor(req) ? "empresa toda" : "sua carteira",
        )
      : null;
    let ambiente;
    if (doRisco) {
      ambiente = doRisco;
    } else if (ehRota) {
      /* UMA indústria citada e ao alcance de quem pergunta: a rota é DELA (F2, 04/12/2026). Mais de uma, ou fora do
         alcance: rota da carteira inteira, com o aviso de que não filtrou. */
      const citadas = await leituraDasIndustrias;
      const industria =
        citadas.length === 1
          ? await industriaAoAlcance(req, citadas[0]!)
          : null;
      ambiente = await ambienteRota(req, industria ?? undefined);
      if (citadas.length && !industria)
        ambiente = avisarSemRecorte(ambiente, citadas, "roteiro");
    } else if (ehCarteira) {
      ambiente = await ambienteCarteira(req, focoDaCarteira(pergunta));
    } else {
      progress("consultando_dados");
      const provider = configuredProvider();
      const apiKey = providerApiKey(provider);
      /* A ponte escolhe o próprio modelo — o roteamento do chat.controller NÃO
         passa por aqui (descoberto em 2026-08-29, depois de um upgrade de
         modelo feito lá e que esta tela nunca viu). META sobe para o modelo
         forte pelo mesmo detector e pelo mesmo motivo do chat: é o número que
         o REP confere contra o painel na mesma tela — errar ali não vira
         dúvida, vira desconfiança no sistema inteiro. */
      const metaSobeDeModelo = ehPerguntaDeMeta(pergunta);
      const model =
        provider === "openai"
          ? metaSobeDeModelo
            ? process.env.IRIS_OPENAI_MODEL_FORTE || "gpt-4o"
            : process.env.IRIS_OPENAI_MODEL || "gpt-4o-mini"
          : provider === "gemini"
            ? process.env.IRIS_GEMINI_MODEL || "gemini-2.5-flash"
            : metaSobeDeModelo
              ? "claude-sonnet-5"
              : MODEL_HAIKU;

      /* Sem chave a ponte nem tenta — e o REP vê o "não sei" de sempre, que
         continua honesto. Falha de configuração não vira erro na tela. */
      /* F3 — a desconexão que este handler já observa (`res.on('close')` acima)
         desce para a ponte como sinal de cancelamento: se o cliente caiu no meio
         do turno, o laço para de despachar tool e de repassar resultado tardio. */
      const viaChat = apiKey
        ? await responderPorChat(req, pergunta, apiKey, model, {
            sinal: { aborted: () => disconnected },
          })
        : ({ ok: false, motivo: "provedor sem chave" } as const);

      if (viaChat.ok) {
        /* PAINEL quando ela consultou o panorama; texto quando não.
           É a diferença entre o V2 e o V1 na tela: mesma pergunta, mas a
           resposta vem como métrica + gráfico + listas em vez de parágrafo
           (Hamilton, 2026-08-28: "a Iris analista deve marcar presença de
           agora pra frente e agir como especialista de fato"). */
        ambiente = viaChat.panorama
          ? ambientePanorama(
              viaChat.panorama as Panorama,
              primeiraFrase(
                semMarkdown(viaChat.texto),
                nomeParaSaudacao((req.user?.name ?? "").trim().split(/\s+/)[0]),
              ),
              tipoDeGraficoPedido(pergunta),
            )
          : ambienteDoTextoDaPonte(
              pergunta,
              viaChat,
              /* O nome do REP para a manchete, quando ela não escreve texto
                 próprio — ver `generico()` em `ambienteViaChat.ts`. */
              nomeParaSaudacao((req.user?.name ?? "").trim().split(/\s+/)[0]),
            );

        /* A resposta que veio de uma tool de leitura também precisa carregar
           sua procedência até a casca. Antes, o conteúdo estava correto, mas
           o rodapé só conseguia dizer "Resposta recebida do backend" — um
           rótulo de transporte, não uma fonte auditável. Não inventamos fonte
           para texto puro; só afirmamos o que o evento de tool realmente
           registra. */
        /* `_fonte` é campo de CONTRATO, não detalhe interno — tipar em vez de
           `as any`. O `any` aqui silenciaria justamente o erro que importa:
           renomear o campo e a proveniência sumir sem ninguém perceber. */
        const jaTemFonte = (ambiente as { _fonte?: unknown })._fonte != null;
        const toolQueRespondeu = ferramentaQueRespondeu(viaChat);
        if (toolQueRespondeu && !jaTemFonte) {
          /* 🔴 AS COMPANHEIRAS TAMBÉM ASSINAM (recado da casca, 2026-09-12).
             A antecipação chama mais três tools por conta própria e mostra os
             blocos delas na tela — mas o rodapé declarava só a tool primária.
             O REP via ranking de clientes e concentração por indústria com uma
             proveniência que não os mencionava: verdade pela METADE, que é o
             que a casa proíbe desde o carimbo falso de 01/09.

             `fontesDaAntecipacao([])` devolve string vazia — sem antecipação,
             o `filter(Boolean)` a descarta e a origem fica IDÊNTICA à de antes. */
          /* 🔴 O RÓTULO E O IDENTIFICADOR SE SEPARAM (15/09/2026).
             Até aqui a `origem` carregava as duas coisas: a frase para o olho
             E os nomes das tools concatenados. Era tolerável enquanto vivia
             num rodapé discreto — deixou de ser quando a casca (alpha.37)
             promoveu a proveniência a um painel com título.

             Hamilton viu na primeira tela: o REP lendo **"minhas_vendas +
             antecipação: consultar_vendas_periodo + ranking_clientes"** dentro
             de "Camadas de Proveniência". `minhas_vendas` não é vocabulário
             dele, e a lei da casa é não trocar o vocabulário do REP por
             iniciativa nossa.

             `_fonte.ferramentas` existe para isto — o gerente da casca criou
             em 14/09 justamente para separar identificador de rótulo, e nós
             continuávamos misturando. A `origem` fica com a frase humana; os
             nomes vão na lista, para quem MEDE (a suíte de conformidade lê
             dali, e é o que destrava C-03 e C-10).

             ⚠️ A `origem` ainda cita a ANTECIPAÇÃO em português, porque ela
             muda o que o REP está vendo: são blocos que ele não pediu. O que
             sai é só o nome técnico das tools. */
          const houveAntecipacao = fontesDaAntecipacao(
            viaChat.companheiras ?? [],
          );
          const ferramentas = [
            toolQueRespondeu,
            ...toolsDaAntecipacao(viaChat.companheiras ?? []),
          ].filter((t): t is string => typeof t === "string" && t.length > 0);
          ambiente = {
            ...ambiente,
            _fonte: {
              modo: "FATO",
              origem:
                "consulta somente-leitura ao banco do próprio tenant" +
                (houveAntecipacao ? " · com antecipação" : ""),
              ferramentas,
              medido_em: new Date().toISOString(),
            } satisfies FonteDoTurno,
          };
        }

        /* ── PROTOCOLO 0.3 (2026-08-28) ────────────────────────────────────
           Os blocos que o 0.2 não carregava: `gap` (o que NÃO aconteceu),
           `qualification` (recorte e ressalva) e `status` (classificação
           pronta da tool). Entram DEPOIS do painel base e vêm PRIMEIRO na
           lista — o gap é a única saída acionável do catálogo, e enterrá-lo
           embaixo de seis métricas seria repetir o problema que o 0.3 veio
           resolver.

           ⚠️ Aditivo por desenho: sem essas tools na pergunta, `objetosDo
           Protocolo03` devolve lista vazia e a tela fica idêntica à de
           antes. É o que permite publicar a casca 0.3 sem risco. */
        const blocos03 = objetosDoProtocolo03(viaChat);
        if (blocos03.length > 0) {
          /* A tabela existe: então a narrativa perde a enumeração que ela já
             cobre. Três tentativas de resolver isso pelo prompt falharam —
             ver `narrativaSemLista.ts`. */
          const temTabela = blocos03.some((o) => o.kind === "relacao");
          const objetos = ((ambiente.objects ?? []) as ObjetoVivo[]).flatMap(
            (o): ObjetoVivo[] => {
              /* 🔴 A TABELA NÃO PODE APARECER DUAS VEZES (visto na tela em
                 2026-08-28, nos prints do Hamilton).

                 `ambienteDeTexto` roda ANTES daqui e não sabe que um
                 construtor específico virá depois. Quando a IRIS tabula no
                 texto E a tool tem construtor, saíam DUAS tabelas com a mesma
                 informação: "2026 CONTRA 2025, MÊS A MÊS" (do
                 `serieComparativa`, com o dado da tool) e "O QUE O NÚMERO
                 MOSTRA" (da rede do markdown, com o dado que o MODELO
                 digitou).

                 E elas DIVERGIAM: R$ 6.210,15 contra R$ 6.210,00; +18,8%
                 contra +18.8. A segunda é pior por natureza — passou pelo
                 arredondamento do modelo e perdeu o formato brasileiro.

                 Regra: onde há tabela da TOOL, a tabela do TEXTO sai. A rede
                 do markdown existe para quando NÃO há construtor; quando há,
                 ela é ruído que contradiz o dado bom. */
              if (temTabela && o.id === "tabela-do-texto") return [];
              if (!temTabela || o.kind !== "narrativa") return [o];
              const p = o.payload as { text?: string };
              /* Duas limpezas, em ordem: tira a enumeração que a tabela já
                 mostra, depois o rótulo órfão que sobra colado na frase
                 ("Última Compra: 16/09/2025 Ao todo, você teve..."). */
              const enxuto = semRotuloOrfao(
                semListaEnumerada(String(p?.text ?? "")),
              );
              /* Sobrou só a abertura (ou nada)? O card some: o dado está na
               tabela, e um card que só repete a manchete é ruído. */
              /* Sobrou só a abertura, uma legenda de célula ("Pedidos: 5"),
                 ou nada? O card some: o dado está na tabela, e card que só
                 repete número é ruído com cara de resposta. */
              if (!ehLeituraDeVerdade(enxuto)) return [];
              return [{ ...o, payload: { ...p, text: enxuto } }];
            },
          );

          ambiente = {
            ...ambiente,
            objects: [...blocos03, ...objetos],
          };
        }

        /* ── ANTECIPAÇÃO (rota A do gate CC-D-06) ──────────────────────────
           Depois de tudo montado, entram os blocos que o REP NÃO pediu: o
           período anterior, o top 10 e a concentração por indústria.

           Entram no FIM de propósito: a resposta à pergunta vem primeiro, e
           o resto é contexto para decidir — não substitui o que foi pedido.

           Aditivo e fail-soft: sem companheiras (tool inelegível, período sem
           data, consulta que falhou) `objetosDaAntecipacao` devolve lista
           vazia e a tela fica idêntica à de antes. */
        /* 🔴 O CARD QUE NÃO LÊ NADA (14/09/2026, achado do gerente da casca).
           "Leitura da IRIS", peso 0,9, carimbo "Consultei o banco para
           responder" — e o texto inteiro era *"Se precisar de mais detalhes
           sobre essas vendas, é só me avisar!"*. Uma afirmação sobre o
           PROCESSO ocupando o lugar da análise, com selo de procedência
           embaixo: o card promete origem no banco para uma frase que não diz
           fato nenhum.

           Aqui e não dentro do `if (temTabela)` acima porque foi ali que ele
           escapou: `temTabela` olha só `blocos03`, e neste turno a tabela é a
           `antecipacao-top-clientes`, que entra LOGO ABAIXO. O filtro passava
           ao largo. Cortesia é ruído com ou sem tabela ao lado — este corte
           não depende de haver tabela. */
        ambiente = {
          ...ambiente,
          objects: finalizarObjetosDaPonte(
            (ambiente.objects ?? []) as ObjetoVivo[],
            viaChat,
          ),
        };

        /* CURVA SOBREPOSTA (10/11/2026): a narrativa não afirma número fora do payload da tool.
           Ver `guardaDaSerie.ts`. Sem `serieCruzada` não faz nada. */
        if (viaChat.serieCruzada !== undefined) {
          const g = aplicarGuardaDaSerie(
            (ambiente.objects ?? []) as ObjetoVivo[],
            (ambiente as unknown as { focusStatement?: string }).focusStatement,
            viaChat.serieCruzada,
            viaChat.outrosPayloads ?? [],
          );
          if (g.trocou) {
            console.log(
              "🛡️ [iris/guarda-serie] narrativa com número fora do payload (ou tabela digitada): trocada pela leitura do payload",
            );
          }
          ambiente = {
            ...ambiente,
            objects: g.objetos,
            ...(g.focusStatement !== undefined
              ? { focusStatement: g.focusStatement }
              : {}),
          };
        }

        const antecipados = objetosDaAntecipacao(
          viaChat.atual,
          viaChat.companheiras ?? [],
        );
        if (antecipados.length > 0) {
          ambiente = {
            ...ambiente,
            objects: [
              ...((ambiente.objects ?? []) as ObjetoVivo[]),
              ...antecipados,
            ],
          };
        }
        if (respostaSemRecorte(viaChat.recortes ?? [], industrias)) {
          ambiente = avisarSemRecorte(ambiente, industrias, "resposta");
        }
      } else {
        /* O motivo vai pro LOG, nunca pra tela: o REP não tem o que fazer com
           "timeout de 25000ms". Ele vê a mensagem honesta de sempre. */
        console.log(
          `🤖 [iris/environment] ponte não resolveu (${viaChat.motivo}) · caindo no "não sei"`,
        );
        ambiente = ambienteNaoSei(pergunta || "(vazio)");
      }
    }

    /* PLANO VISUAL (alpha.39, 02/10/2026): com TODOS os objetos montados e ANTES de responder, o Jev
       escolhe como cada bloco é desenhado (uma chamada, 1,5 s no máximo). Pedido explícito do REP >
       Jev com confiança >= 0,70 > chartKind da tool. Nunca lança: falha ou timeout devolve o
       `ambiente` como estava. Só atua para tenant da allowlist, em respostas com gráfico, e com
       IRIS_PLANO_VISUAL != off. Ver `planoVisualAtivo.ts`. */
    const visual = disconnected
      ? { ambiente, registro: null }
      : await planejarVisual({
          ambiente,
          pergunta,
          tenant: req.user?.schema,
          userId: req.user?.userId,
        });
    /* Selo «Dado»/«Inferência»: cada bloco sai com a origem declarada (`natureza.ts`). */
    ambiente = marcarNatureza(visual.ambiente);

    /* PORTA SOMBRA (aditivo autorizado em 2026-10-01): dispara depois da composição para conhecer a
       FORMA do gráfico e levar o registro do plano visual ao banco. Sem await; a decisão da sombra
       nunca altera `ambiente`. */
    iniciarSombra({
      superficie: "environment",
      pergunta,
      tenant: req.user?.schema,
      empresaId: req.user?.empresaId,
      userId: req.user?.userId,
      temHistorico: false,
      rotaEnv: ehRota ? "rota" : ehCarteira || doRisco ? "carteira" : "ponte",
      grafico: formaGraficoDoAmbiente(ambiente),
      planoVisual: visual.registro ?? undefined,
    });

    if (disconnected) return;
    if (streaming) {
      progress("preparando_resposta");
      send("environment", { success: true, data: ambiente });
      res.end();
    } else res.json({ success: true, data: ambiente });
  } catch (error: any) {
    console.error("❌ [IRIS/environment]: ENVIRONMENT_UNAVAILABLE");
    if (disconnected) return;
    if (streaming) {
      send("error", { code: "ENVIRONMENT_UNAVAILABLE" });
      res.end();
    } else
      res
        .status(500)
        .json({ success: false, message: "Consulta indisponível." });
  } finally {
    // Desconectar interrompe a entrega; não promete cancelar SQL já em execução.
    res.off("close", onClose);
  }
}

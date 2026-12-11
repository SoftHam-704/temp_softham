import React, { useRef } from "react";
import type { Cartao } from "../../rotinas/tipos";
import { formatar, pct } from "../formato";
import { MONO, T } from "../tokens";
import { NOME_DA_METRICA } from "../../rotinas/metrica";
import { RotuloProduto } from "../widgets/RotuloProduto";
import { larguraDoCodigo } from "../../chart/rotulo";
import { CelulaKpi } from "./CelulaKpi";
import {
  CartaoDoPainel,
  CartaoExtra,
  explicacaoDe,
  EsqueletoDoPainel,
  FaixaDoPainel,
  GAP,
  ALTURA_DA_DOBRA,
  degrausDasLinhas,
  degrauAtingido,
  useAlturaUtil,
  type Degrau,
  type LinhaExtra,
  type PropsDoPainel,
} from "./PainelBase";
import { SecaoDeSkus } from "../curva/GridDeSkus";
import { PainelVisaoGeral, IDS_NA_DOBRA as IDS_VISAO_GERAL } from "./PainelVisaoGeral";

/* ───────────────────────────────────────────────────────────────────────────
 * Painéis de UMA tela das abas Hoje, Indústrias e Clientes: o mesmo padrão da Visão Geral (dobra que cabe em 1366×768 sem
 * rolagem, cartões que a rotina já devolve, leitura no ⓘ, títulos que concluem, cartões extras por degrau de altura útil,
 * o cartão promovido some da grade de baixo). Só reorganiza: nenhuma consulta, métrica ou número novo.
 * ─────────────────────────────────────────────────────────────────────────── */

type Base = PropsDoPainel;

const achar = (cartoes: Cartao[], id: string) => cartoes.find((c) => c.id === id);
const comWidget = (c: Cartao | undefined): c is Cartao => !!c && c.widgets.length > 0;

/** Filtra as linhas extras para os cartões que existem (sem consulta, sem cartão); linha vazia nem entra. */
function linhasEfetivas<L extends { ids: string[] }>(cartoes: Cartao[], defs: L[]): L[] {
  return defs
    .map((l) => ({ ...l, ids: l.ids.filter((id) => comWidget(achar(cartoes, id))) }))
    .filter((l) => l.ids.length > 0);
}

/* ═══════════════════════════════════ HOJE ═══════════════════════════════════ */

const H = {
  kpis: ["hoje.kpi_meta", "hoje.kpi_vendas", "hoje.kpi_cobertura", "hoje.kpi_ticket"],
  manchete: "hoje.manchete",
  corrida: "hoje.corrida_meta",
  parou: "hoje.quem_parou_de_comprar",
} as const;
const IDS_HOJE: string[] = [...H.kpis, H.manchete, H.corrida, H.parou];

/**
 * A manchete repete o que os KPIs e a lista já dizem (vendas e meta do mês, clientes sem comprar): na dobra ela vira o
 * texto de apoio do ⓘ da corrida, sem número escrito duas vezes na tela.
 */
function apoioDaManchete(m: Cartao | undefined): string[] {
  const w = m?.widgets[0];
  if (w?.kind !== "summary") return [];
  return [...(w.lines ?? []).map((l) => `${l.label}: ${l.value}`), ...w.bullets];
}

const PainelHoje: React.FC<Base> = ({ cartoes, narrativas, filtro, ...acoes }) => {
  const raiz = useRef<HTMLDivElement>(null);
  const alturaUtil = useAlturaUtil(raiz);
  const base = { todos: cartoes, filtro, ...acoes };
  const kpis = H.kpis
    .map((id) => achar(cartoes, id))
    .filter((c): c is Cartao => !!c && c.widgets[0]?.kind === "kpi");
  const corrida = achar(cartoes, H.corrida);
  const parou = achar(cartoes, H.parou);
  const duas = comWidget(corrida) && comWidget(parou);
  return (
    <EsqueletoDoPainel
      aba="hoje"
      painel="hoje"
      degraus={[]}
      alturaUtil={alturaUtil}
      raiz={raiz}
      linhas={[]}
      dobra={
        <>
          <FaixaDoPainel narrativas={narrativas} filtro={filtro} />
          {kpis.length > 0 && (
            <div
              className="grid shrink-0 gap-3"
              style={{ gridTemplateColumns: `repeat(${kpis.length}, minmax(0, 1fr))` }}
            >
              {kpis.map((c) => (
                <CelulaKpi
                  key={c.id}
                  c={c}
                  filtro={filtro}
                  todos={cartoes}
                  onPedirVariacao={acoes.onPedirVariacao}
                  onAbrirConstrutor={acoes.onAbrirConstrutor}
                />
              ))}
            </div>
          )}
          {(comWidget(corrida) || comWidget(parou)) && (
            <div
              className="grid min-h-0 flex-1 gap-3"
              style={{
                gridTemplateRows: "minmax(0, 1fr)",
                gridTemplateColumns: duas ? "minmax(0, 1fr) minmax(0, 1.15fr)" : "minmax(0, 1fr)",
              }}
            >
              {comWidget(corrida) && (
                <CartaoExtra
                  c={corrida}
                  id={corrida.id}
                  apoio={apoioDaManchete(achar(cartoes, H.manchete))}
                  className="min-h-0"
                  {...base}
                />
              )}
              {comWidget(parou) && (
                <CartaoExtra
                  c={parou}
                  id={parou.id}
                  apoio={[
                    "Clientes ativos que compraram nos últimos 12 meses e estão há 90 dias ou mais sem compras.",
                  ]}
                  className="min-h-0"
                  {...base}
                />
              )}
            </div>
          )}
        </>
      }
    />
  );
};

/* ═══════════════════════════════ INDÚSTRIAS ═══════════════════════════════ */

const I = {
  tabela: "industrias.tabela",
  ponte: "industrias.ponte",
  positivacao: "industrias.positivacao",
  evolucao: "industrias.evolucao_mensal",
  ticket: "industrias.ticket_medio",
  concentracao: "industrias.concentracao",
  heatmap: "industrias.heatmap",
} as const;
const IDS_INDUSTRIAS: string[] = [I.tabela, I.ponte, I.positivacao];

/** Linhas extras, por valor: a evolução das maiores, ticket × concentração, e por último o mapa de calor. */
const LINHAS_INDUSTRIAS = [
  { nome: "evolucao", ids: [I.evolucao], min: 300, max: 460, cols: "minmax(0, 1fr)" },
  {
    nome: "ticket-concentracao",
    ids: [I.ticket, I.concentracao],
    min: 340,
    max: 480,
    cols: "minmax(0, 1fr) minmax(0, 1fr)",
  },
  { nome: "mapa", ids: [I.heatmap], min: 330, max: 460, cols: "minmax(0, 1fr)" },
];

const PainelIndustrias: React.FC<Base> = ({ cartoes, narrativas, filtro, ...acoes }) => {
  const raiz = useRef<HTMLDivElement>(null);
  const alturaUtil = useAlturaUtil(raiz);
  const base = { todos: cartoes, filtro, ...acoes };
  const tabela = achar(cartoes, I.tabela);
  const ponte = achar(cartoes, I.ponte);
  const positivacao = achar(cartoes, I.positivacao);
  const efetivas = linhasEfetivas(cartoes, LINHAS_INDUSTRIAS);
  const degraus = degrausDasLinhas(efetivas as LinhaExtra[]);
  const direita = [ponte, positivacao].filter(comWidget);
  const comEsq = comWidget(tabela);
  return (
    <EsqueletoDoPainel
      aba="industrias"
      painel="industrias"
      degraus={degraus}
      alturaUtil={alturaUtil}
      raiz={raiz}
      dobra={
        <>
          <FaixaDoPainel narrativas={narrativas} filtro={filtro} />
          <div
            className="grid min-h-0 flex-1 gap-3"
            style={{
              gridTemplateRows: "minmax(0, 1fr)",
              gridTemplateColumns:
                comEsq && direita.length > 0 ? "minmax(0, 1.5fr) minmax(0, 1fr)" : "minmax(0, 1fr)",
            }}
          >
            {comWidget(tabela) && (
              <CartaoExtra c={tabela} id={tabela.id} className="min-h-0" {...base} />
            )}
            {direita.length > 0 && (
              <div className="flex min-h-0 min-w-0 flex-col gap-3">
                {direita.map((c) => (
                  <CartaoExtra
                    key={c.id}
                    c={c}
                    id={c.id}
                    className="min-h-0"
                    {...base}
                    {...(c.id === I.ponte
                      ? { corpo: "hidden" as const, tituloEmDuasLinhas: true }
                      : {})}
                  />
                ))}
              </div>
            )}
          </div>
        </>
      }
      linhas={efetivas.map((l) => ({
        nome: l.nome,
        min: l.min,
        max: l.max,
        cols: l.ids.length > 1 ? l.cols : "minmax(0, 1fr)",
        conteudo: l.ids.map((id) => (
          <CartaoExtra key={id} c={achar(cartoes, id)!} className="min-h-0" {...base} />
        )),
      }))}
    />
  );
};

/* ════════════════════════════════ CLIENTES ════════════════════════════════ */

const C = {
  ranking: "clientes.ranking",
  pareto: "clientes.pareto",
  uf: "clientes.por_uf",
  encolhendo: "clientes.encolhendo_em_silencio",
  fila: "clientes.relogio_de_recompra",
} as const;
const IDS_CLIENTES: string[] = [C.ranking, C.pareto, C.encolhendo, C.fila];

/**
 * Sobrando altura, os clientes por UF entram na coluna das tabelas, e o Pareto da esquerda cresce.
 * O mínimo é o da dobra mais um cartão de 10 linhas.
 */
const MIN_UF = 270;
const DEGRAU_UF: Degrau = { min: ALTURA_DA_DOBRA + GAP + MIN_UF, ids: [C.uf] };

const PainelClientes: React.FC<Base> = ({ cartoes, narrativas, filtro, ...acoes }) => {
  const raiz = useRef<HTMLDivElement>(null);
  const alturaUtil = useAlturaUtil(raiz);
  const base = { todos: cartoes, filtro, ...acoes };
  const ranking = achar(cartoes, C.ranking);
  const pareto = achar(cartoes, C.pareto);
  const encolhendo = achar(cartoes, C.encolhendo);
  const fila = achar(cartoes, C.fila);
  const uf = achar(cartoes, C.uf);
  const degraus = comWidget(uf) ? [DEGRAU_UF] : [];
  const comUf = degrauAtingido(alturaUtil, degraus) > 0 && comWidget(uf);
  const esquerda = [ranking, pareto].filter(comWidget);
  const direita = [fila, encolhendo].filter(comWidget);
  return (
    <EsqueletoDoPainel
      aba="clientes"
      painel="clientes"
      degraus={degraus}
      alturaUtil={alturaUtil}
      raiz={raiz}
      linhas={[]}
      elastica
      dobra={
        <>
          <FaixaDoPainel narrativas={narrativas} filtro={filtro} />
          <div
            className="grid min-h-0 flex-1 gap-3"
            style={{
              gridTemplateRows: "minmax(0, 1fr)",
              gridTemplateColumns:
                esquerda.length > 0 && direita.length > 0
                  ? "minmax(0, 1fr) minmax(0, 1.6fr)"
                  : "minmax(0, 1fr)",
            }}
          >
            {esquerda.length > 0 && (
              <div className="flex min-h-0 min-w-0 flex-col gap-3">
                {esquerda.map((c) => (
                  <CartaoExtra
                    key={c.id}
                    c={c}
                    id={c.id}
                    className={c.id === C.ranking ? "shrink-0" : "min-h-0 flex-1"}
                    tituloEmDuasLinhas
                    {...base}
                    {...(c.id === C.pareto ? { corpo: "hidden" as const } : {})}
                  />
                ))}
              </div>
            )}
            {(direita.length > 0 || comUf) && (
              <div className="flex min-h-0 min-w-0 flex-col gap-3">
                {direita.map((c) => (
                  <CartaoExtra key={c.id} c={c} id={c.id} className="shrink-0" {...base} />
                ))}
                {comUf && uf && <CartaoExtra c={uf} className="shrink-0" {...base} />}
              </div>
            )}
          </div>
        </>
      }
    />
  );
};

/* ═══════════════════════════════ CURVA ABC ═══════════════════════════════ */

const A = {
  cliente: "curva_abc.cliente",
  produto: "curva_abc.produto",
  industria: "curva_abc.industria",
} as const;
const IDS_CURVA: string[] = [A.cliente, A.produto, A.industria];

/**
 * Os maiores SKUs da curva, em lista com CÓDIGO ao lado (o gráfico de colunas só mostra o rótulo no tooltip). Lê os
 * mesmos itens que o Pareto de produtos já devolve: nenhuma consulta nova.
 */
const ListaDeSkus: React.FC<
  { c: Cartao; todos: Cartao[] } & Pick<Base, "filtro" | "onPedirVariacao">
> = ({ c, todos, filtro, onPedirVariacao }) => {
  const w = c.widgets.find((x) => x.kind === "pareto");
  if (w?.kind !== "pareto" || w.data.length === 0) return null;
  const fmt = w.fmt ?? "brl";
  const larg = larguraDoCodigo(w.data.map((d) => d.name));
  return (
    <CartaoDoPainel
      titulo="Maiores SKUs da curva"
      subtitulo={`Código · nome · indústria, ${NOME_DA_METRICA[c.metrica ?? "valores"].toLowerCase()} e % acumulado`}
      tituloDoInfo="Maiores SKUs da curva"
      explicacao={{
        ...explicacaoDe(c, todos, filtro, [
          "Os mesmos itens do gráfico de produtos, em ordem, com o código de cada SKU.",
        ]),
        // lista própria: o dicionário do Pareto de produtos fala de classes, não desta lista
        dicionarioId: null,
      }}
      menu={{ onPedirVariacao: () => onPedirVariacao("Maiores SKUs da curva") }}
      className="min-h-0"
    >
      <div data-lista-skus className="flex h-full min-h-0 flex-col gap-[3px] overflow-y-auto">
        {w.data.map((d, i) => (
          <div key={`${i}-${d.name}`} className="flex min-w-0 items-center gap-2">
            <span
              className="w-[22px] shrink-0 text-right text-[13px] tabular-nums"
              style={{ fontFamily: MONO, color: i === 0 ? T.terracottaClaro : T.textoFraco }}
            >
              {i + 1}
            </span>
            <RotuloProduto rotulo={d.name} largura={larg} className="flex-1" />
            <span
              className="w-[88px] shrink-0 text-right text-[13px] font-semibold whitespace-nowrap tabular-nums"
              style={{ fontFamily: MONO, color: T.branco }}
            >
              {formatar(d.value, fmt, true)}
            </span>
            <span
              className="w-[52px] shrink-0 text-right text-[13px] whitespace-nowrap tabular-nums"
              style={{ fontFamily: MONO, color: T.textoFraco }}
              title="% acumulado"
            >
              {pct(d.cum)}
            </span>
          </div>
        ))}
      </div>
    </CartaoDoPainel>
  );
};

/**
 * Dois Paretos em cima (clientes, indústrias); embaixo o de produtos e o GRID com todos os SKUs, a classe de cada um e a
 * chave Valor/Quantidade (`SecaoDeSkus`). Sem o serviço do grid (modo exemplo), volta ao Pareto da rotina e à lista dos maiores.
 */
const PainelCurva: React.FC<Base> = ({ cartoes, narrativas, filtro, servicos, ...acoes }) => {
  const raiz = useRef<HTMLDivElement>(null);
  const alturaUtil = useAlturaUtil(raiz);
  const base = { todos: cartoes, filtro, ...acoes };
  const cima = [achar(cartoes, A.cliente), achar(cartoes, A.industria)].filter(comWidget);
  const prod = achar(cartoes, A.produto);
  const comGrid = !!servicos?.curvaSku;
  const lista = !comGrid && comWidget(prod) && prod.widgets.some((x) => x.kind === "pareto");
  const linha = (cs: Cartao[], extra?: React.ReactNode) => (
    <div
      className="grid min-h-0 flex-1 gap-3"
      style={{
        gridTemplateRows: "minmax(0, 1fr)",
        gridTemplateColumns: `repeat(${cs.length + (extra ? 1 : 0)}, minmax(0, 1fr))`,
      }}
    >
      {cs.map((c) => (
        <CartaoExtra key={c.id} c={c} id={c.id} className="min-h-0" corpo="hidden" {...base} />
      ))}
      {extra}
    </div>
  );
  return (
    <EsqueletoDoPainel
      aba="curva_abc"
      painel="curva_abc"
      degraus={[]}
      alturaUtil={alturaUtil}
      raiz={raiz}
      linhas={[]}
      dobra={
        <>
          <FaixaDoPainel narrativas={narrativas} filtro={filtro} />
          {cima.length > 0 && linha(cima)}
          {comGrid ? (
            <SecaoDeSkus
              servicos={servicos!}
              filtro={filtro}
              idDoGrafico={A.produto}
              onPedirVariacao={acoes.onPedirVariacao}
              {...(prod?.evidencia ? { evidencia: prod.evidencia } : {})}
              graficoDaRotina={
                comWidget(prod) ? (
                  <CartaoExtra c={prod} id={prod.id} className="min-h-0" corpo="hidden" {...base} />
                ) : null
              }
            />
          ) : (
            comWidget(prod) &&
            linha(
              [prod],
              lista ? (
                <ListaDeSkus
                  c={prod}
                  todos={cartoes}
                  filtro={filtro}
                  onPedirVariacao={acoes.onPedirVariacao}
                />
              ) : null,
            )
          )}
        </>
      }
    />
  );
};

/* ═══════════════════════════════ PRODUTOS ═══════════════════════════════ */

const P = {
  top: "produtos.top_skus",
  grupo: "produtos.por_grupo",
  meses: "produtos.skus_por_mes",
  tabela: "produtos.tabela_top_20",
} as const;
/**
 * A dobra é a tabela dos 20 maiores SKUs (à esquerda) e, ao lado, o grupo de produto e os SKUs por mês. O ranking dos 10
 * maiores (`produtos.top_skus`) repete o começo da tabela: não aparece na tela (sem número duplicado).
 */
const IDS_PRODUTOS: string[] = Object.values(P);

const PainelProdutos: React.FC<Base> = ({ cartoes, narrativas, filtro, ...acoes }) => {
  const raiz = useRef<HTMLDivElement>(null);
  const alturaUtil = useAlturaUtil(raiz);
  const base = { todos: cartoes, filtro, ...acoes };
  const tabela = achar(cartoes, P.tabela);
  const direita = [achar(cartoes, P.grupo), achar(cartoes, P.meses)].filter(comWidget);
  return (
    <EsqueletoDoPainel
      aba="produtos"
      painel="produtos"
      degraus={[]}
      alturaUtil={alturaUtil}
      raiz={raiz}
      linhas={[]}
      elastica
      dobra={
        <>
          <FaixaDoPainel narrativas={narrativas} filtro={filtro} />
          <div
            className="grid min-h-0 flex-1 gap-3"
            style={{
              gridTemplateRows: "minmax(0, 1fr)",
              gridTemplateColumns:
                comWidget(tabela) && direita.length > 0
                  ? "minmax(0, 1.7fr) minmax(0, 1fr)"
                  : "minmax(0, 1fr)",
            }}
          >
            {comWidget(tabela) && (
              <CartaoExtra c={tabela} id={tabela.id} className="min-h-0" {...base} />
            )}
            {direita.length > 0 && (
              <div className="flex min-h-0 min-w-0 flex-col gap-3">
                {direita.map((c) => (
                  <CartaoExtra
                    key={c.id}
                    c={c}
                    id={c.id}
                    className="min-h-0 flex-1"
                    corpo="hidden"
                    {...base}
                  />
                ))}
              </div>
            )}
          </div>
        </>
      }
    />
  );
};

/* ═══════════════════════════════ METAS ═══════════════════════════════ */

const M = {
  mes: "metas.por_mes",
  acumulado: "metas.acumulado",
  projecao: "metas.projecao",
  industria: "metas.por_industria",
  semMeta: "metas.sem_meta",
} as const;
const IDS_METAS: string[] = [M.mes, M.acumulado, M.projecao, M.industria];

/** Sobrando altura, "Vendido sem meta" entra na coluna da esquerda da linha de baixo, sob a projeção. */
const MIN_SEM_META = 250;
const DEGRAU_SEM_META: Degrau = { min: ALTURA_DA_DOBRA + GAP + MIN_SEM_META, ids: [M.semMeta] };

/**
 * Em cima, a meta por mês e o acumulado do ano; embaixo, a projeção (largura de leitura) e a tabela por indústria
 * (largura de tabela, sem coluna cortada).
 */
const PainelMetas: React.FC<Base> = ({ cartoes, narrativas, filtro, ...acoes }) => {
  const raiz = useRef<HTMLDivElement>(null);
  const alturaUtil = useAlturaUtil(raiz);
  const base = { todos: cartoes, filtro, ...acoes };
  const semMeta = achar(cartoes, M.semMeta);
  const degraus = comWidget(semMeta) ? [DEGRAU_SEM_META] : [];
  const comSem = degrauAtingido(alturaUtil, degraus) > 0 && comWidget(semMeta);
  const cima = [achar(cartoes, M.mes), achar(cartoes, M.acumulado)].filter(comWidget);
  const projecao = achar(cartoes, M.projecao);
  const industria = achar(cartoes, M.industria);
  const baixo = comWidget(projecao) || comWidget(industria);
  return (
    <EsqueletoDoPainel
      aba="metas"
      painel="metas"
      degraus={degraus}
      alturaUtil={alturaUtil}
      raiz={raiz}
      linhas={[]}
      elastica
      dobra={
        <>
          <FaixaDoPainel narrativas={narrativas} filtro={filtro} />
          {cima.length > 0 && (
            <div
              className="grid min-h-0 flex-[1_1_0] gap-3"
              style={{
                gridTemplateRows: "minmax(0, 1fr)",
                gridTemplateColumns:
                  cima.length > 1 ? "minmax(0, 1.2fr) minmax(0, 1fr)" : "minmax(0, 1fr)",
              }}
            >
              {cima.map((c) => (
                <CartaoExtra
                  key={c.id}
                  c={c}
                  id={c.id}
                  className="min-h-0"
                  corpo="hidden"
                  {...base}
                />
              ))}
            </div>
          )}
          {baixo && (
            <div
              className="grid min-h-0 flex-[1.15_1_0] gap-3"
              style={{
                gridTemplateRows: "minmax(0, 1fr)",
                gridTemplateColumns:
                  comWidget(projecao) && comWidget(industria)
                    ? "minmax(0, 1fr) minmax(0, 2.1fr)"
                    : "minmax(0, 1fr)",
              }}
            >
              {(comWidget(projecao) || comSem) && (
                <div className="flex min-h-0 min-w-0 flex-col gap-3">
                  {comWidget(projecao) && (
                    <CartaoExtra
                      c={projecao}
                      id={projecao.id}
                      className={comSem ? "shrink-0" : "min-h-0 flex-1"}
                      {...base}
                    />
                  )}
                  {comSem && semMeta && (
                    <CartaoExtra c={semMeta} className="min-h-0 flex-1" {...base} />
                  )}
                </div>
              )}
              {comWidget(industria) && (
                <CartaoExtra c={industria} id={industria.id} className="min-h-0" {...base} />
              )}
            </div>
          )}
        </>
      }
    />
  );
};

/* ═══════════════════════════════ EQUIPE ═══════════════════════════════ */

const E = {
  kpi: "equipe.pct_inativos",
  carteira: "equipe.carteira",
  ranking: "equipe.vendas_por_vendedor",
  meta: "equipe.meta_por_colaborador",
  visita: "equipe.ultima_visita",
} as const;
const IDS_EQUIPE: string[] = Object.values(E);

/** O KPI de inativos (180 dias) fica como está, em cima; carteira × vendas lado a lado; os cartões desligados em faixa fina. */
const PainelEquipe: React.FC<Base> = ({ cartoes, narrativas, filtro, ...acoes }) => {
  const raiz = useRef<HTMLDivElement>(null);
  const alturaUtil = useAlturaUtil(raiz);
  const base = { todos: cartoes, filtro, ...acoes };
  const kpi = achar(cartoes, E.kpi);
  const meio = [achar(cartoes, E.carteira), achar(cartoes, E.ranking)].filter(comWidget);
  const desligados = [achar(cartoes, E.meta), achar(cartoes, E.visita)].filter(comWidget);
  return (
    <EsqueletoDoPainel
      aba="equipe"
      painel="equipe"
      degraus={[]}
      alturaUtil={alturaUtil}
      raiz={raiz}
      linhas={[]}
      dobra={
        <>
          <FaixaDoPainel narrativas={narrativas} filtro={filtro} />
          {kpi && kpi.widgets[0]?.kind === "kpi" && (
            <div className="shrink-0">
              <CelulaKpi
                c={kpi}
                filtro={filtro}
                todos={cartoes}
                onPedirVariacao={acoes.onPedirVariacao}
                onAbrirConstrutor={acoes.onAbrirConstrutor}
              />
            </div>
          )}
          {meio.length > 0 && (
            <div
              className="grid min-h-0 flex-[1_1_0] gap-3"
              style={{
                gridTemplateRows: "minmax(0, 1fr)",
                gridTemplateColumns: `repeat(${meio.length}, minmax(0, 1fr))`,
                maxHeight: 520,
              }}
            >
              {meio.map((c) => (
                <CartaoExtra
                  key={c.id}
                  c={c}
                  id={c.id}
                  className="min-h-0"
                  tituloEmDuasLinhas
                  {...base}
                />
              ))}
            </div>
          )}
          {desligados.length > 0 && (
            <div
              className="grid shrink-0 gap-3"
              style={{ gridTemplateColumns: `repeat(${desligados.length}, minmax(0, 1fr))` }}
            >
              {desligados.map((c) => (
                <CartaoExtra key={c.id} c={c} id={c.id} {...base} />
              ))}
            </div>
          )}
        </>
      }
    />
  );
};

/* ═══════════════════════════════ Registro das abas ═══════════════════════════════ */

/** As abas que abrem num painel de UMA tela: o componente e os ids que a dobra já mostra (saem da grade de baixo). */
export const PAINEIS: Record<string, { Painel: React.FC<Base>; idsNaDobra: string[] }> = {
  visao_geral: { Painel: PainelVisaoGeral, idsNaDobra: IDS_VISAO_GERAL },
  hoje: { Painel: PainelHoje, idsNaDobra: IDS_HOJE },
  industrias: { Painel: PainelIndustrias, idsNaDobra: IDS_INDUSTRIAS },
  clientes: { Painel: PainelClientes, idsNaDobra: IDS_CLIENTES },
  curva_abc: { Painel: PainelCurva, idsNaDobra: IDS_CURVA },
  produtos: { Painel: PainelProdutos, idsNaDobra: IDS_PRODUTOS },
  metas: { Painel: PainelMetas, idsNaDobra: IDS_METAS },
  equipe: { Painel: PainelEquipe, idsNaDobra: IDS_EQUIPE },
};

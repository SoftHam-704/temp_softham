import React, { useRef, useState } from "react";
import { ArrowRight } from "lucide-react";
import type { Widget } from "../../engine/types";
import type { FiltroGlobal } from "../../filtros/tipos";
import type { Cartao, Narrativa } from "../../rotinas/tipos";
import { detalhesDe } from "../../chart/detalhar";
import { formatar, pct } from "../formato";
import { seloDaAplicacao } from "../filtros/selo";
import { rotuloDaVisao } from "../mapeamento";
import { DISPLAY, MONO, T, TONE, mix } from "../tokens";
import { CLASSE_DO_ITEM, OPACIDADE_ESMAECIDO, useInterativo } from "../widgets/FiltroInterativo";
import { WidgetView } from "../widgets/WidgetView";
import { motivoDoCartao } from "../metricaDosCartoes";
import { DO_DA_METRICA } from "../../rotinas/metrica";
import { CelulaKpi } from "./CelulaKpi";
import { SeletorDeVisao } from "./CartaoDeDados";
import { Destaque, IconeDaNarrativa } from "./FaixaDeNarrativas";
import {
  ALTURA_DA_DOBRA,
  CartaoDoPainel,
  CartaoExtra,
  GAP,
  explicacaoDe,
  useAlturaUtil,
  type AcoesDoPainel,
  type PropsDoPainel,
} from "./PainelBase";

const ID = {
  fat12: "visao_geral.faturamento_12m",
  fat28: "visao_geral.faturamento_28_dias",
  clientes: "visao_geral.clientes_12m",
  meta: "visao_geral.meta_do_ano",
  pedidos: "visao_geral.pedidos_ticket",
  top: "visao_geral.clientes_top",
  industrias: "visao_geral.industrias_participacao",
} as const;

/** Os cartões que a dobra principal da Visão Geral já mostra (o resto da aba segue na grade, abaixo). */
export const IDS_NA_DOBRA: string[] = Object.values(ID);

/* ───────────── Degraus de altura: o que entra quando sobra tela ─────────────
 * A dobra tem altura PRÓPRIA (a do piso 1366×768, medida: 651px de canvas). Sobrando altura útil no contêiner (o `main`,
 * medido em px de conteúdo, o mesmo que `100cqh`), entram cartões que a rotina já devolve e que antes ficavam abaixo da
 * dobra. Os cartões promovidos saem da grade de baixo no mesmo degrau (regra CSS com a MESMA constante), sem número repetido. */
/** Degrau 1: a linha mensal (faturamento 12 meses contra o ano anterior) cabe ao lado da dobra com este mínimo. */
const MIN_LINHA = 250;
const DEGRAU_LINHA = ALTURA_DA_DOBRA + GAP + MIN_LINHA; // 913
/** Degrau 2: a linha vira faixa de 290 e entram, lado a lado, Faturamento por UF e Produtos mais vendidos (10 linhas cada). */
const LINHA_COM_PAR = 290;
const MIN_PAR = 360;
const DEGRAU_PAR = ALTURA_DA_DOBRA + GAP + LINHA_COM_PAR + GAP + MIN_PAR; // 1325

const ID_LINHA = "visao_geral.linha_mensal";
const ID_UF = "visao_geral.uf";
const ID_PRODUTOS = "visao_geral.produtos_top";

/** Esconde, na grade de baixo, o gêmeo do cartão que já subiu para o painel (mesmos degraus do JS). */
const CSS_GEMEOS = `
@container (min-height: ${DEGRAU_LINHA}px) { [data-aba="visao_geral"] [id="${ID_LINHA}"] { display: none; } }
@container (min-height: ${DEGRAU_PAR}px) { [data-aba="visao_geral"] [id="${ID_UF}"], [data-aba="visao_geral"] [id="${ID_PRODUTOS}"] { display: none; } }
`;

/* ─────────────────────────── Maiores clientes ─────────────────────────── */

/** "Top 10 clientes somam 31% do faturamento": só o que a consulta devolveu (soma dos itens ÷ total do recorte). */
function conclusaoDoRanking(c: Cartao, w: Extract<Widget, { kind: "bar" }>): string {
  if (c.conclusao) return c.conclusao;
  const serie = w.series[0];
  if (!serie || !w.total || w.total <= 0 || w.aditiva === false || w.data.length < 2)
    return c.titulo;
  const soma = w.data.reduce((t, d) => t + (Number(d[serie.key]) || 0), 0);
  // "do faturamento" / "das peças" / "dos pedidos": a preposição concorda com a métrica do cartão (o servidor diz qual).
  return `Top ${w.data.length} ${w.itens ?? "itens"} somam ${pct((soma / w.total) * 100, 0)} ${DO_DA_METRICA[c.metrica ?? "valores"]}`;
}

const CartaoMaioresClientes: React.FC<
  { c: Cartao; todos: Cartao[]; filtro: FiltroGlobal } & AcoesDoPainel
> = ({ c, todos, filtro, onPedirVariacao, onAbrirConstrutor, onDetalhar, onAbrirAba }) => {
  const [visao, setVisao] = useState(0);
  const atual = c.widgets[Math.min(visao, c.widgets.length - 1)];
  const ranking = c.widgets[0]?.kind === "bar" ? c.widgets[0] : null;
  return (
    <CartaoDoPainel
      id={c.id}
      tipo={atual?.kind}
      titulo={ranking ? conclusaoDoRanking(c, ranking) : c.titulo}
      subtitulo={c.titulo}
      tituloDoInfo={c.titulo}
      explicacao={explicacaoDe(c, todos, filtro)}
      extra={
        <SeletorDeVisao
          rotulos={c.widgets.map((w) => rotuloDaVisao(w))}
          atual={visao}
          onTrocar={setVisao}
        />
      }
      menu={{
        onPedirVariacao: () => onPedirVariacao(c.titulo),
        ...(c.spec ? { onAbrirConstrutor: () => onAbrirConstrutor(c.spec!) } : {}),
        detalhes: c.spec
          ? detalhesDe(c.spec).map((d) => ({ rotulo: d.rotulo, onClick: () => onDetalhar(d) }))
          : [],
      }}
      className="min-h-0 flex-1"
      rodape={
        <button
          type="button"
          onClick={() => onAbrirAba("clientes")}
          className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-md text-[13px] font-semibold hover:underline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--bi-cyan)]"
          style={{ color: T.terracottaClaro }}
        >
          Ver todos os clientes na aba Clientes
          <ArrowRight size={13} aria-hidden />
        </button>
      }
    >
      <div className="h-full overflow-y-auto">{atual && <WidgetView w={atual} />}</div>
    </CartaoDoPainel>
  );
};

/* ──────────────────────── Participação por indústria ──────────────────── */

const CORES_FATIA = [
  T.terracotta,
  mix(T.terracotta, 62),
  T.azulClaro,
  mix(T.azulClaro, 60),
  T.violeta,
  mix(T.violeta, 60),
  T.serieAnterior,
  mix(T.serieAnterior, 70),
];
const ROTULO_OUTROS = "Outros";

const BarraDeParticipacao: React.FC<{ w: Extract<Widget, { kind: "donut" }> }> = ({ w }) => {
  const interativo = useInterativo(w.interativo);
  const total = w.data.reduce((s, f) => s + f.value, 0);
  const fmt = w.fmt ?? "brl";
  if (total <= 0) return null;
  return (
    <div
      role="img"
      aria-label={w.data.map((f) => `${f.name} ${pct((f.value / total) * 100, 1)}`).join(", ")}
      className="flex h-3.5 w-full overflow-hidden rounded-full"
      style={{ background: T.canvasBase }}
    >
      {w.data.map((f, i) => {
        const it = interativo?.(i, f.name);
        const cor =
          f.name === ROTULO_OUTROS ? mix(T.serieAnterior, 70) : CORES_FATIA[i % CORES_FATIA.length];
        const dica = `${f.name}: ${formatar(f.value, fmt, true)} (${pct((f.value / total) * 100, 1)})`;
        return (
          <span
            key={`${i}-${f.name}`}
            title={it?.clicavel ? `${dica}\n${it.dica}` : dica}
            className={`block h-full ${it?.clicavel ? CLASSE_DO_ITEM : ""}`}
            style={{
              width: `${(f.value / total) * 100}%`,
              background: cor,
              opacity: it?.esmaecido ? OPACIDADE_ESMAECIDO : 1,
              outline: it?.selecionado ? `2px solid ${T.terracotta}` : undefined,
            }}
            {...it?.atributos}
          />
        );
      })}
    </div>
  );
};

/** A legenda de TODAS as fatias (nome, % e valor), na cor da fatia: a mesma conta da barra, só escrita. */
const LegendaDaParticipacao: React.FC<{ w: Extract<Widget, { kind: "donut" }> }> = ({ w }) => {
  const total = w.data.reduce((s, f) => s + f.value, 0);
  const fmt = w.fmt ?? "brl";
  if (total <= 0) return null;
  return (
    <ul className="grid min-h-0 grid-cols-2 gap-x-4 gap-y-1 overflow-y-auto">
      {w.data.map((f, i) => (
        <li key={`${i}-${f.name}`} className="flex min-w-0 items-center gap-1.5 text-[13px]">
          <span
            aria-hidden
            className="h-2.5 w-2.5 shrink-0 rounded-full"
            style={{
              background:
                f.name === ROTULO_OUTROS
                  ? mix(T.serieAnterior, 70)
                  : CORES_FATIA[i % CORES_FATIA.length],
            }}
          />
          <span className="min-w-0 flex-1 truncate" style={{ color: T.texto }} title={f.name}>
            {f.name}
          </span>
          <span className="shrink-0 tabular-nums" style={{ fontFamily: MONO, color: T.branco }}>
            {pct((f.value / total) * 100, 1)}
          </span>
          <span
            className="hidden shrink-0 tabular-nums @min-[1500px]:inline"
            style={{ fontFamily: MONO, color: T.textoFraco }}
          >
            {formatar(f.value, fmt, true)}
          </span>
        </li>
      ))}
    </ul>
  );
};

const CartaoIndustrias: React.FC<
  { c: Cartao; todos: Cartao[]; filtro: FiltroGlobal } & AcoesDoPainel
> = ({ c, todos, filtro, onPedirVariacao, onAbrirConstrutor }) => {
  const [visao, setVisao] = useState(0);
  const w = c.widgets[0];
  const rosca = w?.kind === "donut" ? w : null;
  const atual = c.widgets[Math.min(visao, c.widgets.length - 1)];
  const total = rosca ? rosca.data.reduce((s, f) => s + f.value, 0) : 0;
  const nomeadas = rosca ? rosca.data.filter((f) => f.name !== ROTULO_OUTROS) : [];
  const lideres = nomeadas.slice(0, 3);
  const somaLideres = lideres.reduce((s, f) => s + f.value, 0);
  const comConclusao = !!rosca && total > 0 && lideres.length >= 2;
  const titulo = c.conclusao
    ? c.conclusao
    : comConclusao
      ? `${lideres.length} indústrias = ${pct((somaLideres / total) * 100, 0)} ${DO_DA_METRICA[c.metrica ?? "valores"]}`
      : c.titulo;
  return (
    <CartaoDoPainel
      id={c.id}
      tipo={atual?.kind}
      titulo={titulo}
      subtitulo={
        comConclusao
          ? lideres.map((f) => `${f.name} ${pct((f.value / total) * 100, 1)}`).join(" · ")
          : c.titulo
      }
      tituloDoInfo={c.titulo}
      explicacao={explicacaoDe(c, todos, filtro)}
      extra={
        <SeletorDeVisao
          rotulos={c.widgets.map((x) => rotuloDaVisao(x))}
          atual={visao}
          onTrocar={setVisao}
        />
      }
      menu={{
        onPedirVariacao: () => onPedirVariacao(c.titulo),
        ...(c.spec ? { onAbrirConstrutor: () => onAbrirConstrutor(c.spec!) } : {}),
      }}
      className="min-h-0 flex-1"
    >
      {atual?.kind === "donut" ? (
        <div className="flex h-full flex-col gap-2.5 pt-1">
          <BarraDeParticipacao w={atual} />
          <LegendaDaParticipacao w={atual} />
        </div>
      ) : (
        <div className="max-h-[140px] overflow-y-auto">{atual && <WidgetView w={atual} />}</div>
      )}
    </CartaoDoPainel>
  );
};

/* ───────────────────────────── Pedidos e ticket ───────────────────────── */

/** "+120,6% vs. mesmos dias do ano anterior (4.447 × 2.016)": o sinal sai à vista, o resto vai para o ⓘ. */
const VARIACAO_NA_FRENTE = /^([+−-]\d[\d.,]*%)\s+(.*)$/;

const CartaoPedidos: React.FC<
  { c: Cartao; todos: Cartao[]; filtro: FiltroGlobal } & AcoesDoPainel
> = ({ c, todos, filtro, onPedirVariacao }) => {
  const w = c.widgets[0];
  const itens = w?.kind === "kpis" ? w.items : [];
  const partes = itens.map((i) => {
    const m = i.sub ? VARIACAO_NA_FRENTE.exec(i.sub) : null;
    return { ...i, delta: m?.[1] ?? null, resto: m ? m[2]! : (i.sub ?? "") };
  });
  return (
    <CartaoDoPainel
      id={c.id}
      tipo="kpis"
      titulo={c.titulo}
      tituloDoInfo={c.titulo}
      explicacao={explicacaoDe(
        c,
        todos,
        filtro,
        partes.map((p) => `${p.label}: ${[p.delta, p.resto].filter(Boolean).join(" ")}`),
      )}
      menu={{ onPedirVariacao: () => onPedirVariacao(c.titulo) }}
    >
      <div className="grid grid-cols-2 gap-3">
        {partes.map((p) => (
          <div key={p.label} className="min-w-0">
            <div className="truncate text-[13px]" style={{ color: T.textoFraco }}>
              {p.label}
            </div>
            <div className="flex min-w-0 flex-wrap items-baseline gap-x-2">
              <span
                className="text-[26px] leading-tight tabular-nums"
                style={{ fontFamily: DISPLAY, fontWeight: 400, color: TONE[p.tone] }}
              >
                {p.value}
              </span>
              {p.delta && (
                <span
                  className="text-[13.5px] font-bold tabular-nums"
                  style={{ fontFamily: MONO, color: TONE[p.tone] }}
                >
                  {p.delta}
                </span>
              )}
            </div>
          </div>
        ))}
      </div>
    </CartaoDoPainel>
  );
};

/* ─────────────────────────────── Pedem ação ───────────────────────────── */

const CartaoPedemAcao: React.FC<{ narrativas: Narrativa[]; filtro: FiltroGlobal }> = ({
  narrativas,
  filtro,
}) => {
  const atencao = narrativas.some((n) => n.gravidade === "atencao");
  const titulo = atencao ? "Pedem ação" : "Para observar";
  return (
    <CartaoDoPainel
      tipo="narrativas"
      titulo={titulo}
      seloDaMetrica={motivoDoCartao(narrativas.find((n) => n.metricaMotivo) ?? {})}
      tituloDoInfo="O que você talvez não esteja vendo"
      explicacao={{
        dicionarioId: "visao_geral.pedem_acao",
        extras: narrativas.flatMap((n) => {
          const selo = seloDaAplicacao(n.aplicacao, filtro);
          return [
            n.origem,
            `${n.aplicacao.rotuloPeriodo ? `${n.aplicacao.periodo === "janela fixa" ? "Janela" : "Recorte"}: ${n.aplicacao.rotuloPeriodo}` : "Sem período"} · ${selo ? selo.texto : "Sem filtros ativos"}`,
          ];
        }),
      }}
      regiao="O que você talvez não esteja vendo"
      className="shrink-0"
    >
      <ul data-area="narrativas" className="max-h-[210px] space-y-2 overflow-y-auto">
        {narrativas.map((n) => (
          <li
            key={n.id}
            data-gravidade={n.gravidade}
            title={n.texto}
            className="flex items-start gap-2.5 rounded-lg border px-3 py-2 text-[14px] leading-snug"
            style={{
              color: T.branco,
              background: n.gravidade === "atencao" ? mix(T.ambarClaro, 9) : T.painel,
              borderColor: n.gravidade === "atencao" ? mix(T.ambarClaro, 35) : T.borda,
            }}
          >
            <span className="mt-[3px]">
              <IconeDaNarrativa gravidade={n.gravidade} />
            </span>
            <span className="line-clamp-3 min-w-0">
              <Destaque texto={n.texto} />
            </span>
          </li>
        ))}
      </ul>
    </CartaoDoPainel>
  );
};

/* ────────────────────────────────── Painel ────────────────────────────── */

/**
 * A dobra principal da Visão Geral em UMA tela (1366×768, sem rolagem): quatro indicadores, os maiores clientes, o que pede
 * ação e a concentração por indústria. Só reorganiza os cartões que a rotina já devolve — nenhum número novo.
 */
export const PainelVisaoGeral: React.FC<PropsDoPainel> = ({
  cartoes,
  narrativas,
  filtro,
  ...acoes
}) => {
  const raiz = useRef<HTMLDivElement>(null);
  const alturaUtil = useAlturaUtil(raiz);
  const por = (id: string) => cartoes.find((c) => c.id === id);
  const kpis = [ID.fat12, ID.fat28, ID.clientes, ID.meta]
    .map(por)
    .filter((c): c is Cartao => !!c && c.widgets[0]?.kind === "kpi");
  const top = por(ID.top);
  const industrias = por(ID.industrias);
  const pedidos = por(ID.pedidos);
  const linha = por(ID_LINHA);
  const uf = por(ID_UF);
  const produtos = por(ID_PRODUTOS);
  const comEsquerda = !!top || !!pedidos;
  const comDireita = narrativas.length > 0 || !!industrias;
  const base = { todos: cartoes, filtro, ...acoes };
  // Degraus (mesmas constantes do CSS que esconde o gêmeo na grade): um cartão só sobe se existe e tem widget.
  const comLinha = alturaUtil >= DEGRAU_LINHA && !!linha && linha.widgets.length > 0;
  const comPar =
    comLinha &&
    alturaUtil >= DEGRAU_PAR &&
    !!uf &&
    !!produtos &&
    uf.widgets.length > 0 &&
    produtos.widgets.length > 0;
  const sobe = comLinha || comPar;

  return (
    <div
      ref={raiz}
      data-painel="visao-geral"
      data-degrau={comPar ? 2 : comLinha ? 1 : 0}
      className="flex flex-col gap-3"
      style={{ minHeight: "100cqh", gridColumn: "span 12 / span 12" }}
    >
      <style>{CSS_GEMEOS}</style>
      <div
        data-dobra
        className="flex min-h-0 flex-col gap-3"
        style={
          sobe ? { flex: "0 0 auto", height: ALTURA_DA_DOBRA } : { flex: "1 1 auto", minHeight: 0 }
        }
      >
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

        {(comEsquerda || comDireita) && (
          <div
            className="grid min-h-0 flex-1 gap-3"
            style={{
              gridTemplateColumns:
                comEsquerda && comDireita ? "minmax(0, 1.5fr) minmax(0, 1fr)" : "minmax(0, 1fr)",
            }}
          >
            {(top || pedidos) && (
              <div className="flex min-h-0 min-w-0 flex-col gap-3">
                {top && <CartaoMaioresClientes c={top} {...base} />}
                {pedidos && <CartaoPedidos c={pedidos} {...base} />}
              </div>
            )}
            {comDireita && (
              <div className="flex min-h-0 min-w-0 flex-col gap-3">
                {narrativas.length > 0 && (
                  <CartaoPedemAcao narrativas={narrativas} filtro={filtro} />
                )}
                {industrias && <CartaoIndustrias c={industrias} {...base} />}
              </div>
            )}
          </div>
        )}
      </div>

      {comLinha && linha && (
        <div
          data-extra="linha-mensal"
          className="flex min-h-0 flex-col"
          style={{
            flex: `1 1 ${comPar ? LINHA_COM_PAR : MIN_LINHA}px`,
            minHeight: comPar ? LINHA_COM_PAR : MIN_LINHA,
            maxHeight: comPar ? 380 : 460,
          }}
        >
          <CartaoExtra c={linha} className="min-h-0 flex-1" {...base} />
        </div>
      )}
      {comPar && uf && produtos && (
        <div
          data-extra="uf-produtos"
          className="grid min-h-0 gap-3"
          style={{
            gridTemplateColumns: "minmax(0, 1fr) minmax(0, 1fr)",
            flex: `1 1 ${MIN_PAR}px`,
            minHeight: MIN_PAR,
            maxHeight: 520,
          }}
        >
          <CartaoExtra c={uf} className="min-h-0" {...base} />
          <CartaoExtra c={produtos} className="min-h-0" {...base} />
        </div>
      )}
    </div>
  );
};

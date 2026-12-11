import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { FiltroGlobal } from "../../filtros/tipos";
import type { Cartao, Narrativa } from "../../rotinas/tipos";
import { detalhesDe, type Detalhe } from "../../chart/detalhar";
import type { ChartSpec } from "../../chart/spec";
import { idDoDicionarioDoCartao } from "../../glossario";
import { LENTE_NOME } from "../apresentacao";
import { seloDaAplicacao } from "../filtros/selo";
import { avisosExclusivosDoCartao, rotuloDaVisao } from "../mapeamento";
import { DISPLAY, T, mix } from "../tokens";
import { WidgetView, apoioDoWidget, resumoDaLinha } from "../widgets/WidgetView";
import { acomodarCabecalho } from "./acomodarCabecalho";
import { SeletorDeVisao } from "./CartaoDeDados";
import { FaixaDeNarrativas } from "./FaixaDeNarrativas";
import { InfoCartao, type ExplicacaoDoCartao } from "./InfoCartao";
import { MenuAcoes } from "./MenuAcoes";
import { SeloDeMetrica } from "./SeloDeMetrica";
import { motivoDoCartao, useMotivoDaMetrica, type MotivoDaMetrica } from "../metricaDosCartoes";
import type { Servicos } from "../servicos";
import { FUNDO_DO_CARTAO, useSuperficie } from "../superficieContexto";

/* ───────────── Peças comuns dos painéis de UMA tela (Visão Geral, Hoje, Indústrias, Clientes) ─────────────
 * A dobra tem altura PRÓPRIA (a do piso 1366×768, medida: 651px de canvas). Sobrando altura útil no contêiner (o `main`,
 * medido em px de conteúdo, o mesmo que `100cqh`), entram cartões que a rotina já devolve e que antes ficavam abaixo da
 * dobra; o gêmeo deles some da grade de baixo no mesmo degrau (regra CSS com a MESMA constante), sem número repetido. */
export const ALTURA_DA_DOBRA = 651;
export const GAP = 12;

/** Um degrau: a partir desta altura útil os cartões `ids` sobem para o painel (e somem da grade de baixo). */
export interface Degrau {
  min: number;
  ids: string[];
}

/** Uma linha extra do painel: altura mínima que ela pede e os cartões que traz (`ids`). */
export interface LinhaExtra {
  ids: string[];
  /** Altura mínima da linha, em px. */
  min: number;
}

/** Degraus das linhas, em ordem: cada uma entra quando a dobra + as linhas anteriores + ela cabem. */
export function degrausDasLinhas(linhas: LinhaExtra[]): Degrau[] {
  let acumulado = ALTURA_DA_DOBRA;
  return linhas.map((l) => {
    acumulado += GAP + l.min;
    return { min: acumulado, ids: l.ids };
  });
}

/** Esconde, na grade de baixo, o gêmeo de cada cartão que já subiu (mesmos degraus do JS). */
export const cssGemeos = (aba: string, degraus: Degrau[]): string =>
  degraus
    .filter((d) => d.ids.length > 0)
    .map(
      (d) =>
        `@container (min-height: ${d.min}px) { ${d.ids
          .map((id) => `[data-aba="${aba}"] [id="${id}"]`)
          .join(", ")} { display: none; } }`,
    )
    .join("\n");

/** Quantos degraus a altura útil já alcançou (0 = só a dobra). */
export const degrauAtingido = (alturaUtil: number, degraus: Degrau[]): number =>
  degraus.filter((d) => alturaUtil >= d.min).length;

/** Altura útil do contêiner de tamanho mais próximo (o `main` do canvas), em px de conteúdo. 0 até medir. */
export function useAlturaUtil(ref: React.RefObject<HTMLElement | null>): number {
  const [alt, setAlt] = useState(0);
  useEffect(() => {
    const alvo = ref.current?.closest("main");
    if (!alvo) return;
    const ler = () => {
      const cs = getComputedStyle(alvo);
      setAlt(
        Math.round(
          alvo.clientHeight -
            parseFloat(cs.paddingTop || "0") -
            parseFloat(cs.paddingBottom || "0"),
        ),
      );
    };
    ler();
    const ro = new ResizeObserver(ler);
    ro.observe(alvo);
    return () => ro.disconnect();
  }, [ref]);
  return alt;
}

export interface AcoesDoPainel {
  onPedirVariacao: (assunto: string) => void;
  onAbrirConstrutor: (spec: ChartSpec) => void;
  onDetalhar: (d: Detalhe) => void;
  onAbrirAba: (id: string) => void;
  /** Botão de ação de um cartão que nasce de uma descoberta ("Ver o faturamento mensal de …"). */
  onAcaoDaDescoberta?: (rotulo: string, spec: ChartSpec) => void;
}

/** O que cada painel recebe da casca: os cartões da rotina, as narrativas e o filtro global. */
export interface PropsDoPainel extends AcoesDoPainel {
  cartoes: Cartao[];
  narrativas: Narrativa[];
  filtro: FiltroGlobal;
  /** Serviços de carga PRÓPRIA de um painel (hoje: o grid da Curva ABC). Ausentes no modo exemplo: o painel usa só os cartões. */
  servicos?: Servicos;
}

/** Cartão do painel: título que conclui, subtítulo descritivo, menu e ⓘ. Sem legenda cortada e sem rolagem de trilho. */
export const CartaoDoPainel: React.FC<{
  id?: string;
  tipo?: string;
  titulo: string;
  subtitulo?: string;
  explicacao: ExplicacaoDoCartao;
  tituloDoInfo: string;
  extra?: React.ReactNode;
  menu?: {
    onPedirVariacao: () => void;
    onAbrirConstrutor?: () => void;
    detalhes?: Array<{ rotulo: string; onClick: () => void }>;
  };
  className?: string;
  /** Nome da região (leitor de tela): só onde o cartão é uma região própria. */
  regiao?: string;
  rodape?: React.ReactNode;
  /** Título em até 2 linhas (o padrão é 1, cortado com reticências e o texto inteiro no hover). */
  tituloEmDuasLinhas?: boolean;
  /** O selo de métrica deste cartão (o servidor diz); sem ele, vale o do provedor da aba pelo `id`. */
  seloDaMetrica?: MotivoDaMetrica | null;
  children: React.ReactNode;
}> = ({
  id,
  tipo,
  titulo,
  subtitulo,
  explicacao,
  tituloDoInfo,
  extra,
  menu,
  className,
  regiao,
  rodape,
  tituloEmDuasLinhas,
  seloDaMetrica,
  children,
}) => {
  const superficie = useSuperficie(id);
  const seloDoProvedor = useMotivoDaMetrica(id);
  const cabecalho = useRef<HTMLElement>(null);
  // O título cabe INTEIRO: selo vira ícone, depois o seletor Gráfico|Tabela, por fim 2 linhas (acomodarCabecalho).
  useLayoutEffect(() => {
    const el = cabecalho.current;
    return el ? acomodarCabecalho(el) : undefined;
  }, [titulo]);
  return (
    <section
      id={id}
      data-superficie={superficie}
      {...(regiao ? { "aria-label": regiao } : {})}
      data-widget={tipo}
      className={`group relative flex min-h-0 min-w-0 flex-col rounded-xl border ${className ?? ""}`}
      style={{ background: FUNDO_DO_CARTAO, borderColor: T.borda }}
    >
      <header
        ref={cabecalho}
        className="group/cab flex shrink-0 items-start gap-2 px-3.5 pt-2.5 pb-1.5"
      >
        <div className="min-w-0 flex-1">
          <h3
            data-titulo-conclui
            className={`${tituloEmDuasLinhas ? "line-clamp-2" : "truncate group-data-[duas-linhas]/cab:line-clamp-2 group-data-[duas-linhas]/cab:whitespace-normal"} text-[18px] leading-snug`}
            style={{ color: T.branco, fontFamily: DISPLAY, fontWeight: 400 }}
            title={titulo}
          >
            {titulo}
          </h3>
          {subtitulo && (
            <p
              className="mt-0.5 truncate text-[13px]"
              style={{ color: T.textoFraco }}
              title={subtitulo}
            >
              {subtitulo}
            </p>
          )}
        </div>
        {extra}
        <SeloDeMetrica selo={seloDaMetrica ?? seloDoProvedor} />
        <div className="flex shrink-0 items-center gap-0.5">
          {menu && (
            <MenuAcoes
              discreto
              onPedirVariacao={menu.onPedirVariacao}
              {...(menu.onAbrirConstrutor ? { onAbrirConstrutor: menu.onAbrirConstrutor } : {})}
              {...(menu.detalhes?.length ? { detalhes: menu.detalhes } : {})}
            />
          )}
          <InfoCartao titulo={tituloDoInfo} explicacao={explicacao} />
        </div>
      </header>
      <div className="min-h-0 flex-1 px-3.5 pb-2.5">{children}</div>
      {rodape && <footer className="shrink-0 px-3.5 pb-2.5">{rodape}</footer>}
    </section>
  );
};

export const explicacaoDe = (
  c: Cartao,
  todos: Cartao[],
  filtro: FiltroGlobal,
  apoio: string[] = [],
): ExplicacaoDoCartao => ({
  apoio,
  ...(c.leitura?.length ? { leitura: c.leitura } : {}),
  evidencia: c.evidencia,
  selo: seloDaAplicacao(c.aplicacao, filtro),
  avisos: avisosExclusivosDoCartao(todos, c),
  dicionarioId: idDoDicionarioDoCartao(c) ?? null,
});

/**
 * Cartão genérico do painel: o widget que a rotina devolve, com título que conclui, seletor Gráfico/Tabela quando há duas
 * visões, selo "Conferir" se a conferência falhou e o botão da descoberta no rodapé. A leitura vai para o ⓘ.
 * `id`: só nos cartões da dobra (os que sobem por degrau não levam id: o gêmeo da grade segue com o dele, escondido).
 */
export const CartaoExtra: React.FC<
  {
    c: Cartao;
    todos: Cartao[];
    filtro: FiltroGlobal;
    className?: string;
    id?: string;
    /** Frases de apoio que o cartão deixou de mostrar (vão para o ⓘ). */
    apoio?: string[];
    /** Rodapé próprio (some se a conferência falhou: a lista do aviso ocupa o lugar). */
    rodape?: React.ReactNode;
    /** Overflow do corpo: `auto` (padrão) ou `hidden` (gráfico que já se ajusta ao cartão). */
    corpo?: "auto" | "hidden";
    tituloEmDuasLinhas?: boolean;
  } & AcoesDoPainel
> = ({
  c,
  todos,
  filtro,
  className,
  id,
  apoio,
  rodape,
  corpo,
  tituloEmDuasLinhas,
  onPedirVariacao,
  onAbrirConstrutor,
  onDetalhar,
  onAcaoDaDescoberta,
}) => {
  const [visao, setVisao] = useState(0);
  const atual = c.widgets[Math.min(visao, c.widgets.length - 1)];
  const falhou = c.conferencia && !c.conferencia.ok ? c.conferencia.falhas : null;
  const d = c.descoberta;
  const botaoDaDescoberta =
    d?.acao && onAcaoDaDescoberta ? (
      <button
        type="button"
        onClick={() => onAcaoDaDescoberta(d.acao!.rotulo, d.acao!.spec)}
        className="-mb-1 h-6 cursor-pointer rounded-md border px-2.5 text-[13px] font-semibold transition-colors hover:bg-[var(--bi-card-active)]"
        style={{ borderColor: mix(T.terracotta, 47), color: T.terracottaClaro }}
      >
        {d.acao.rotulo}
      </button>
    ) : null;
  const rodapeFinal = falhou ? (
    <ul data-aviso-conferencia className="space-y-0.5">
      {falhou.map((f) => (
        <li key={f} className="text-[13px] leading-snug" style={{ color: T.ambarClaro }}>
          {f}
        </li>
      ))}
    </ul>
  ) : (
    (rodape ?? botaoDaDescoberta)
  );
  return (
    <CartaoDoPainel
      {...(id ? { id } : {})}
      tipo={atual?.kind}
      titulo={c.conclusao ?? c.titulo}
      {...(c.conclusao ? { subtitulo: c.titulo } : {})}
      tituloDoInfo={c.titulo}
      seloDaMetrica={motivoDoCartao(c)}
      explicacao={explicacaoDe(c, todos, filtro, [
        ...(d ? [`Descoberta relacionada · ${LENTE_NOME[d.lente]}.`] : []),
        ...(apoio ?? []),
        ...(atual ? apoioDoWidget(atual) : []),
        ...(atual?.kind === "line" ? resumoDaLinha(atual) : []),
      ])}
      extra={
        <>
          {falhou && (
            <span
              data-selo-conferencia
              title={falhou.join(" · ")}
              className="mt-0.5 h-5 shrink-0 rounded px-1.5 text-[12px] leading-5 font-semibold"
              style={{ background: mix(T.ambarClaro, 18), color: T.ambarClaro }}
            >
              Conferir
            </span>
          )}
          {c.widgets.length > 1 && (
            <SeletorDeVisao
              rotulos={c.widgets.map((w) => rotuloDaVisao(w))}
              atual={visao}
              onTrocar={setVisao}
            />
          )}
        </>
      }
      menu={{
        onPedirVariacao: () => onPedirVariacao(d ? LENTE_NOME[d.lente] : c.titulo),
        ...(c.spec ? { onAbrirConstrutor: () => onAbrirConstrutor(c.spec!) } : {}),
        detalhes: c.spec
          ? detalhesDe(c.spec).map((x) => ({ rotulo: x.rotulo, onClick: () => onDetalhar(x) }))
          : [],
      }}
      className={className ?? ""}
      {...(tituloEmDuasLinhas ? { tituloEmDuasLinhas } : {})}
      {...(rodapeFinal ? { rodape: rodapeFinal } : {})}
    >
      <div className={`h-full ${corpo === "hidden" ? "overflow-hidden" : "overflow-y-auto"}`}>
        {atual && <WidgetView w={atual} resumoNoInfo compacto />}
      </div>
    </CartaoDoPainel>
  );
};

/** Faixa de UMA frase no topo da dobra (a mesma de sempre, sem inventar texto). Nada se não há narrativa. */
export const FaixaDoPainel: React.FC<{ narrativas: Narrativa[]; filtro: FiltroGlobal }> = ({
  narrativas,
  filtro,
}) =>
  narrativas.length > 0 ? (
    <div className="shrink-0">
      <FaixaDeNarrativas narrativas={narrativas} filtro={filtro} visiveis={1} />
    </div>
  ) : null;

/**
 * Esqueleto de dobra + linhas extras: a dobra tem a altura do piso quando alguma linha sobe; senão preenche o contêiner.
 * Cada linha extra recebe `flex: 1 1 min` com teto, e só existe quando a altura útil a comporta.
 */
export const EsqueletoDoPainel: React.FC<{
  aba: string;
  painel: string;
  degraus: Degrau[];
  alturaUtil: number;
  raiz: React.RefObject<HTMLDivElement | null>;
  dobra: React.ReactNode;
  /** A dobra sempre acompanha a altura do contêiner (os degraus mexem DENTRO dela, não em linhas abaixo). */
  elastica?: boolean;
  /** Uma entrada por linha extra (mesma ordem de `degraus`): o conteúdo e a faixa de altura. */
  linhas: Array<{
    nome: string;
    min: number;
    max: number;
    cols?: string;
    conteudo: React.ReactNode;
  }>;
}> = ({ aba, painel, degraus, alturaUtil, raiz, dobra, elastica, linhas }) => {
  const n = degrauAtingido(alturaUtil, degraus);
  return (
    <div
      ref={raiz}
      data-painel={painel}
      data-degrau={n}
      className="flex flex-col gap-3"
      style={{
        gridColumn: "span 12 / span 12",
        ...(n > 0 && !elastica ? { minHeight: "100cqh" } : { height: "100cqh" }),
      }}
    >
      <style>{cssGemeos(aba, degraus)}</style>
      <div
        data-dobra
        className="flex min-h-0 flex-col gap-3"
        style={
          n > 0 && !elastica
            ? { flex: "0 0 auto", height: ALTURA_DA_DOBRA }
            : { flex: "1 1 auto", minHeight: 0 }
        }
      >
        {dobra}
      </div>
      {(elastica ? [] : linhas.slice(0, n)).map((l) => (
        <div
          key={l.nome}
          data-extra={l.nome}
          className="grid min-h-0 gap-3"
          style={{
            gridTemplateRows: "minmax(0, 1fr)",
            gridTemplateColumns: l.cols ?? "minmax(0, 1fr)",
            flex: `1 1 ${l.min}px`,
            minHeight: l.min,
            maxHeight: l.max,
          }}
        >
          {l.conteudo}
        </div>
      ))}
    </div>
  );
};

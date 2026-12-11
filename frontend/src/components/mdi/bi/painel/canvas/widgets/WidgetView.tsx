import React from "react";
import {
  Area,
  Bar,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  Pie,
  PieChart,
  PolarAngleAxis,
  PolarGrid,
  Radar,
  RadarChart,
  ReferenceLine,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
  ZAxis,
} from "recharts";
import type { FaixaDoKpi, Series, Tone, Widget } from "../../engine/types";
import { ArrowDown, ArrowUp, Minus } from "lucide-react";
import {
  COR_DA_FAIXA,
  COR_DO_MOVIMENTO,
  MONO,
  SANS,
  T,
  TONE,
  corVariacao,
  mix,
  tinta,
  DISPLAY,
} from "../tokens";
import { brl, brlCurto, eixoDe, formatar, num, pct, variacao } from "../formato";
import { pontos } from "../../rotinas/movimento";
import { brl as brlExato, signedBrl } from "../../engine/format";
import { curtoComSinalNaMetrica, curtoNaMetrica, numeroNaMetrica } from "../../rotinas/metrica";
import { CLASSE_DO_ITEM, OPACIDADE_ESMAECIDO, useInterativo } from "./FiltroInterativo";
import { ClientesSemComprarView } from "./ClientesSemComprarView";
import { TextoComNumeros } from "../components/blocos";
import { RotuloProduto } from "./RotuloProduto";
import { larguraDoCodigo } from "../../chart/rotulo";
import { planoDoEixoX, truncarRotulo } from "../rotuloEixo";

/* ─────────────────────────────── Helpers ──────────────────────────────── */

type Linha = Record<string, number | string | null>;

/** A chave do eixo X é a primeira chave de `data` que não é série. */
const chaveEixo = (data: Linha[], series: Series[]) => {
  const chaves = new Set(series.map((s) => s.key));
  return Object.keys(data[0] ?? {}).find((k) => !chaves.has(k)) ?? "";
};

const numero = (v: number | string | null | undefined) =>
  typeof v === "number" ? v : Number(v) || 0;

/** Série de meta (azul céu, tracejada): referência a bater, nunca barra. */
const ehMeta = (s: Series) => /^meta/i.test(s.key) || /^meta/i.test(s.name);

/**
 * Cor de uma série. Com 1–2 séries o tom do motor manda (principal no acento do tema, comparativo em ardósia). Com 3 ou mais é
 * uma divisão por categoria, sem sentido de alta/queda/aviso: usa a paleta categórica (âmbar, verde e vermelho ficam
 * reservados ao que eles significam).
 */
const corDaSerie = (s: Series, todas: Series[]) =>
  todas.length >= 3
    ? CORES_ROSCA[Math.max(0, todas.indexOf(s)) % CORES_ROSCA.length]
    : ehMeta(s)
      ? T.azulClaro
      : (TONE[s.tone] ?? T.terracottaClaro);

/** Rótulo de categoria no eixo: o nome inteiro está no tooltip; o eixo mostra o começo (nome longo não cabe angulado). */
const rotuloDeEixo = (v: string | number, max = 16) => {
  const t = String(v);
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
};

/** Largura e altura (px) da caixa de um elemento, acompanhando o redimensionamento da janela; 0 até a primeira medida. */
function useTamanho<E extends HTMLElement>(): [
  React.RefObject<E | null>,
  { largura: number; altura: number },
] {
  const ref = React.useRef<E | null>(null);
  const [tam, setTam] = React.useState({ largura: 0, altura: 0 });
  React.useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    setTam({ largura: r.width, altura: r.height });
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(
      ([e]) => e && setTam({ largura: e.contentRect.width, altura: e.contentRect.height }),
    );
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, tam];
}

/** Largura (px) da caixa de um elemento, acompanhando o redimensionamento da janela; 0 até a primeira medida. */
function useLargura<E extends HTMLElement>(): [React.RefObject<E | null>, number] {
  const [ref, tam] = useTamanho<E>();
  return [ref, tam.largura];
}

/**
 * Curva ABC: os rótulos "80%" e "95%" das linhas de corte só aparecem quando há altura para os dois sem encavalar
 * (a distância entre as linhas é 15% da altura do plano). Abaixo disso a legenda "Cortes 80% e 95%" já diz o que são.
 * `alturaDoPlano` = área do gráfico − margem de cima − eixo X.
 */
const ROTULO_DE_CORTE_PX = 13;
function cabemRotulosDeCorte(alturaDoPlano: number): boolean {
  return alturaDoPlano * 0.15 >= ROTULO_DE_CORTE_PX + 4;
}

/** Rótulo de categoria no eixo X: texto truncado ao que cabe; o nome inteiro no `title` (passando o mouse). */
const RotuloDeEixoX: React.FC<{
  x?: number;
  y?: number;
  payload?: { value?: string | number };
  max: number;
}> = ({ x = 0, y = 0, payload, max }) => {
  const nome = String(payload?.value ?? "");
  return (
    <g transform={`translate(${x},${y})`}>
      <title>{nome}</title>
      <text
        x={0}
        y={0}
        dy={14}
        textAnchor="middle"
        fill={T.textoFraco}
        fontSize={13}
        fontFamily={SANS}
      >
        {truncarRotulo(nome, max)}
      </text>
    </g>
  );
};

/** Eixo de números: mono. Eixo de categoria (nomes, meses): sans. */
const eixoProps = {
  tick: { fill: T.textoFraco, fontSize: 13, fontFamily: MONO },
  axisLine: false as const,
  tickLine: false as const,
};
const eixoTexto = { ...eixoProps, tick: { ...eixoProps.tick, fontFamily: SANS } };

/* ─────────────────────────────── Legenda ──────────────────────────────── */

interface ItemLegenda {
  cor: string;
  label: string;
  /** "linha" = traço (sólido ou tracejado); padrão = quadrado de barra. */
  linha?: boolean;
  tracejado?: boolean;
}

/** Legenda em UMA linha, acima do gráfico: amostra do traço/barra + nome em texto (a cor não é o único código). */
const Legenda: React.FC<{ itens: ItemLegenda[] }> = ({ itens }) => (
  <div
    className="shrink-0 flex flex-wrap items-center gap-x-4 gap-y-0.5 px-1 pb-1"
    style={{ fontFamily: SANS, fontSize: 13, color: T.texto }}
  >
    {itens.map((i) => (
      <span key={i.label} className="inline-flex items-center gap-1.5 min-w-0">
        {i.linha ? (
          <svg width="20" height="6" aria-hidden className="shrink-0">
            <line
              x1="0"
              y1="3"
              x2="20"
              y2="3"
              stroke={i.cor}
              strokeWidth="2.4"
              strokeDasharray={i.tracejado ? "5 3" : undefined}
            />
          </svg>
        ) : (
          <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ background: i.cor }} />
        )}
        <span className="truncate">{i.label}</span>
      </span>
    ))}
  </div>
);

const legendaDeSeries = (series: Series[], barras: boolean): ItemLegenda[] =>
  series.map((s) => ({
    cor: corDaSerie(s, series),
    label: s.name,
    linha: !barras || ehMeta(s),
    tracejado: Boolean(s.dashed) || ehMeta(s),
  }));

/* ─────────────────────────────── Tooltip ──────────────────────────────── */

const Caixa: React.FC<{
  titulo: string;
  linhas: { cor?: string; label: string; valor: string }[];
}> = ({ titulo, linhas }) => (
  <div
    className="rounded-lg border px-3 py-2 shadow-xl"
    style={{ background: T.cardAtivo, borderColor: T.borda, fontFamily: SANS }}
  >
    <div className="text-[13px] font-semibold mb-1" style={{ color: T.branco, fontFamily: SANS }}>
      {titulo}
    </div>
    {linhas.map((l) => (
      <div key={l.label} className="flex items-center gap-2 text-[13px] tabular-nums">
        {l.cor && <span className="w-2 h-2 rounded-sm shrink-0" style={{ background: l.cor }} />}
        <span style={{ color: T.textoFraco }}>{l.label}</span>
        <span className="ml-auto pl-3 font-semibold" style={{ color: T.branco, fontFamily: MONO }}>
          {l.valor}
        </span>
      </div>
    ))}
  </div>
);

/* ──────────────────────────────── KPI ─────────────────────────────────── */

/**
 * O número do KPI é o maior texto da tela: em 1024px ele não cabe em 32px.
 * O tamanho acompanha a largura da janela e o comprimento do número.
 */
const tamanhoKpi = (texto: string, grande?: boolean) => {
  const base = 32;
  const n = texto.length;
  const fator = n <= 9 ? 1 : n <= 11 ? 0.94 : n <= 13 ? 0.85 : 0.76;
  return `calc(clamp(22px, 2.8vw, ${base}px) * ${fator})`;
};

/** Texto de apoio do KPI: prosa legível (Inter), 13px no piso. */
const TAMANHO_APOIO = "13px";

const SetaVariacao: React.FC<{ delta: number }> = ({ delta }) =>
  delta === 0 ? (
    <Minus size={14} aria-hidden className="shrink-0 self-center" />
  ) : delta < 0 ? (
    <ArrowDown size={14} aria-hidden className="shrink-0 self-center" />
  ) : (
    <ArrowUp size={14} aria-hidden className="shrink-0 self-center" />
  );

const NOME_DA_COR = {
  verde: "verde",
  ambar: "âmbar",
  vermelho: "vermelha",
  neutro: "neutra",
} as const;

/** A bolinha da faixa: a cor não é o único código (o nome vai para leitor de tela e para o tooltip). */
const PontoDaFaixa: React.FC<{ cor: FaixaDoKpi["cor"]; detalhe: string }> = ({ cor, detalhe }) => (
  <span
    role="img"
    aria-label={`Faixa ${NOME_DA_COR[cor]}`}
    data-faixa-ponto={cor}
    title={detalhe}
    className="inline-block h-2.5 w-2.5 shrink-0 self-center rounded-full"
    style={{ background: COR_DA_FAIXA[cor] }}
  />
);

/**
 * Cartão KPI: título discreto (caixa alta, esmaecido), o número como único destaque, variação com seta e no máximo
 * DUAS linhas de apoio; o que passar disso fica no tooltip (title) do bloco, sem poluir o cartão.
 */
/**
 * Cartão KPI COMPACTO (painel de uma tela): título, o número em mono e UMA linha de variação. A explicação (base, período,
 * "contra R$ …", fórmula, faixa e seus cortes) mora no ⓘ do cartão (`InfoCartao`), não em texto cortado embaixo.
 * Sem variação, a linha de baixo é a frase de ritmo (`refRotulo`) ou, na falta dela, a primeira frase de apoio.
 */
const KpiCompacto: React.FC<{ w: Extract<Widget, { kind: "kpi" }> }> = ({ w }) => {
  const faixa = w.faixa;
  const corFaixa = faixa ? COR_DA_FAIXA[faixa.cor] : undefined;
  const comDelta = w.delta !== undefined && w.delta !== null;
  const faixaNaVariacao = !!faixa && comDelta;
  const faixaNoNumero = !!faixa && !comDelta;
  const linhaDeApoio = w.refRotulo ?? w.sub;
  const n = w.value.length;
  const fator = n <= 9 ? 1 : n <= 11 ? 0.94 : n <= 13 ? 0.85 : 0.76;
  return (
    <div className="flex min-w-0 flex-col justify-center pr-6">
      <div
        className="line-clamp-2 text-[13px] leading-tight font-semibold tracking-[0.02em] uppercase"
        style={{ color: T.textoFraco, fontFamily: SANS }}
        title={w.title}
      >
        {w.title}
      </div>
      <div className="mt-0.5 flex min-w-0 items-center gap-2">
        <div
          data-faixa-cor={faixaNoNumero ? faixa?.cor : undefined}
          className="shrink-0 leading-[1.1] tracking-[-0.005em] tabular-nums"
          style={{
            fontFamily: DISPLAY,
            fontWeight: 400,
            color: faixaNoNumero ? corFaixa : T.branco,
            fontSize: `calc(clamp(26px, 2.5vw, 32px) * ${fator})`,
          }}
          title={w.value}
        >
          {w.value}
        </div>
        {faixaNoNumero && faixa && <PontoDaFaixa cor={faixa.cor} detalhe={faixa.detalhe} />}
      </div>
      {comDelta ? (
        <div className="mt-0.5 flex min-w-0 flex-wrap items-baseline gap-x-1.5">
          <span
            data-faixa-cor={faixaNaVariacao ? faixa?.cor : undefined}
            className="inline-flex shrink-0 items-baseline gap-0.5 text-[13.5px] font-bold tabular-nums"
            style={{
              fontFamily: MONO,
              color: faixaNaVariacao ? corFaixa : corVariacao(w.delta),
            }}
          >
            <SetaVariacao delta={w.delta!} />
            {variacao(w.delta!)}
          </span>
          {faixaNaVariacao && faixa && <PontoDaFaixa cor={faixa.cor} detalhe={faixa.detalhe} />}
          {w.deltaLabel && (
            <span
              className="line-clamp-2 min-w-0"
              style={{ color: T.textoFraco, fontSize: TAMANHO_APOIO, fontFamily: SANS }}
              title={w.deltaLabel}
            >
              {w.deltaLabel}
            </span>
          )}
        </div>
      ) : (
        linhaDeApoio && (
          <div
            className="mt-0.5 line-clamp-2 leading-snug"
            style={{ color: T.textoFraco, fontSize: TAMANHO_APOIO, fontFamily: SANS }}
            title={linhaDeApoio}
          >
            {linhaDeApoio}
          </div>
        )
      )}
    </div>
  );
};

const KpiView: React.FC<{
  w: Extract<Widget, { kind: "kpi" }>;
  grande?: boolean;
  compacto?: boolean;
}> = ({ w, grande, compacto }) => {
  if (compacto) return <KpiCompacto w={w} />;

  const apoio = [w.sub, w.refRotulo, w.formula].filter((t): t is string => Boolean(t));
  const faixa = w.faixa;
  const corFaixa = faixa ? COR_DA_FAIXA[faixa.cor] : undefined;
  // Com variação, a faixa julga a VARIAÇÃO (o R$ do faturamento não tem bom nem ruim); sem ela, julga o próprio número.
  const faixaNaVariacao = !!faixa && w.delta !== undefined && w.delta !== null;
  const faixaNoNumero = !!faixa && !faixaNaVariacao;
  return (
    <div className="h-full flex flex-col justify-center px-1 min-w-0">
      <div
        className="shrink-0 line-clamp-2 text-[13px] leading-tight font-semibold uppercase tracking-[0.06em]"
        style={{ color: T.textoFraco, fontFamily: SANS }}
        title={w.title}
      >
        {w.title}
      </div>
      <div className="mt-1 flex min-w-0 items-center gap-2">
        <div
          data-faixa-cor={faixaNoNumero ? faixa?.cor : undefined}
          className="shrink-0 tabular-nums tracking-[-0.005em] leading-[1.05]"
          style={{
            fontFamily: DISPLAY,
            fontWeight: 400,
            color: faixaNoNumero ? corFaixa : T.branco,
            fontSize: tamanhoKpi(w.value, grande),
          }}
          title={w.value}
        >
          {w.value}
        </div>
        {faixaNoNumero && faixa && <PontoDaFaixa cor={faixa.cor} detalhe={faixa.detalhe} />}
      </div>
      {w.delta !== undefined && w.delta !== null && (
        <div className="shrink-0 flex flex-wrap items-baseline gap-x-1.5 mt-1.5 min-w-0">
          <span
            data-faixa-cor={faixaNaVariacao ? faixa?.cor : undefined}
            className="inline-flex items-baseline gap-0.5 tabular-nums font-bold text-[13.5px] shrink-0"
            style={{ fontFamily: MONO, color: faixaNaVariacao ? corFaixa : corVariacao(w.delta) }}
          >
            <SetaVariacao delta={w.delta} />
            {variacao(w.delta)}
          </span>
          {faixaNaVariacao && faixa && <PontoDaFaixa cor={faixa.cor} detalhe={faixa.detalhe} />}
          {w.deltaLabel && (
            <span
              className="truncate"
              style={{ color: T.textoFraco, fontSize: TAMANHO_APOIO, fontFamily: SANS }}
              title={w.deltaLabel}
            >
              {w.deltaLabel}
            </span>
          )}
        </div>
      )}
      {faixa && (
        <div
          data-faixa={faixa.cor}
          className="mt-1 flex min-w-0 flex-wrap items-baseline gap-x-2 leading-snug"
          style={{ color: T.textoFraco, fontSize: TAMANHO_APOIO, fontFamily: SANS }}
          title={faixa.detalhe}
        >
          <span className="line-clamp-2 min-w-0">{faixa.texto}</span>
          {faixa.provisoria && (
            <span
              className="shrink-0 rounded border px-1.5 font-semibold"
              style={{ borderColor: T.borda, color: T.ambarClaro }}
              title="Cortes ainda não confirmados: histórico curto ou corte provisório"
            >
              provisória
            </span>
          )}
        </div>
      )}
      {apoio.length > 0 && (
        <div className="mt-1 min-w-0" title={apoio.join(" · ")}>
          {apoio.slice(0, 2).map((t) => (
            <div
              key={t}
              className="line-clamp-2 leading-snug break-words whitespace-pre-line"
              style={{ color: T.textoFraco, fontSize: TAMANHO_APOIO, fontFamily: SANS }}
            >
              {t}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

/* ──────────────────────────── KPIs (vários) ───────────────────────────── */

const KpisView: React.FC<{ w: Extract<Widget, { kind: "kpis" }> }> = ({ w }) => (
  <div className="h-full flex flex-col justify-center gap-2.5 min-w-0">
    {w.items.map((i, n) => (
      <div key={`${n}-${i.label}`} className="min-w-0">
        <div className="flex flex-wrap items-baseline justify-between gap-x-2">
          <span className="text-[13px] uppercase tracking-[0.04em]" style={{ color: T.textoFraco }}>
            {i.label}
          </span>
          <span
            className="text-[20px] font-bold tabular-nums whitespace-nowrap"
            style={{ fontFamily: MONO, color: TONE[i.tone] }}
          >
            {i.value}
          </span>
        </div>
        {i.sub && (
          <div className="text-[13px] leading-tight" style={{ color: T.textoFraco }}>
            {i.sub}
          </div>
        )}
      </div>
    ))}
  </div>
);

/* ───────────────────────────── Série temporal ─────────────────────────── */

/** Piso, teto, amplitude, total e média da série: as mesmas contas do rodapé do gráfico (que o ⓘ do cartão também mostra). */
export function resumoDaLinha(w: Extract<Widget, { kind: "line" }>): string[] {
  if (!w.passo) return [];
  const valores = w.data.flatMap((d) => w.series.map((s) => numero(d[s.key])));
  if (valores.length === 0) return [];
  const min = Math.min(...valores);
  const max = Math.max(...valores);
  const out = [
    `Piso ${formatar(min, w.fmt, true)} · Teto ${formatar(max, w.fmt, true)} · Amplitude ${formatar(max - min, w.fmt, true)}`,
  ];
  if (w.aditiva && w.totalRecorte !== undefined) {
    const media = w.data.length > 0 ? w.totalRecorte / w.data.length : undefined;
    out.push(
      `Total do recorte ${formatar(w.totalRecorte, w.fmt, true)}${media !== undefined ? ` · Média ${formatar(media, w.fmt, true)}` : ""}`,
    );
  }
  return out;
}

/** O texto explicativo que o widget escreve embaixo (nota da tabela, legenda da ponte e do movimento): no painel vai para o ⓘ. */
export function apoioDoWidget(w: Widget): string[] {
  if (w.kind === "table") return w.footnote ? [w.footnote] : [];
  if (w.kind === "waterfall" || w.kind === "movimento") return w.legenda ? [w.legenda] : [];
  return [];
}

const LinhaView: React.FC<{
  w: Extract<Widget, { kind: "line" }>;
  /** O cartão que envolve o gráfico já mostra esse resumo no ⓘ: o rodapé não se repete. */
  resumoNoInfo?: boolean;
}> = ({ w, resumoNoInfo }) => {
  const x = chaveEixo(w.data, w.series);
  const principal = w.series[0];
  const valores = w.data.flatMap((d) => w.series.map((s) => numero(d[s.key])));
  const min = Math.min(...valores);
  const max = Math.max(...valores);
  /** Contagem e percentual com pouca amplitude ficam achatados se o eixo começar em zero. */
  const justo = w.fmt !== "brl" && max > 0 && (max - min) / max < 0.35;
  const dominio: [number, number] | [number, "auto"] = justo
    ? [
        Math.floor(min - Math.max(1, (max - min) * 0.25)),
        Math.ceil(max + Math.max(1, (max - min) * 0.25)),
      ]
    : [0, "auto"];

  const media =
    w.aditiva && w.totalRecorte !== undefined && w.data.length > 0
      ? w.totalRecorte / w.data.length
      : undefined;

  return (
    <div className="h-full flex flex-col min-h-0">
      {w.series.length >= 2 && <Legenda itens={legendaDeSeries(w.series, false)} />}
      <div className="flex-1 min-h-0">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={w.data} margin={{ top: 8, right: 52, left: 0, bottom: 0 }}>
            <defs>
              <linearGradient id={`g-${w.title.replace(/\W/g, "")}`} x1="0" y1="0" x2="0" y2="1">
                <stop
                  offset="0%"
                  stopColor={principal ? corDaSerie(principal, w.series) : T.terracotta}
                  stopOpacity={0.3}
                />
                <stop
                  offset="100%"
                  stopColor={principal ? corDaSerie(principal, w.series) : T.terracotta}
                  stopOpacity={0.02}
                />
              </linearGradient>
            </defs>
            <CartesianGrid stroke={T.borda} vertical={false} />
            <XAxis dataKey={x} {...eixoTexto} minTickGap={26} />
            <YAxis
              {...eixoProps}
              width={66}
              domain={dominio}
              tickFormatter={(v: number) => eixoDe(v, w.fmt)}
            />
            <Tooltip
              cursor={{ stroke: T.borda, strokeWidth: 1 }}
              content={({ active, payload }) => {
                if (!active || !payload?.length) return null;
                const p = payload[0]?.payload as Linha;
                return (
                  <Caixa
                    titulo={String(p[x])}
                    linhas={w.series.map((s) => ({
                      cor: corDaSerie(s, w.series),
                      label: s.name,
                      valor: formatar(numero(p[s.key]), w.fmt),
                    }))}
                  />
                );
              }}
            />
            {w.refY !== undefined && (
              <ReferenceLine
                y={w.refY}
                stroke={T.ambarClaro}
                strokeDasharray="4 4"
                strokeWidth={1.4}
              />
            )}
            {w.series.map((s) =>
              s === principal && w.area ? (
                <Area
                  key={s.key}
                  type="monotone"
                  animationDuration={450}
                  dataKey={s.key}
                  stroke={corDaSerie(s, w.series)}
                  strokeWidth={2.4}
                  fill={`url(#g-${w.title.replace(/\W/g, "")})`}
                  dot={{ r: 2.5, fill: T.branco, stroke: corDaSerie(s, w.series), strokeWidth: 2 }}
                  activeDot={{
                    r: 4.5,
                    fill: T.branco,
                    stroke: corDaSerie(s, w.series),
                    strokeWidth: 2,
                  }}
                />
              ) : (
                <Line
                  key={s.key}
                  type={ehMeta(s) ? "linear" : "monotone"}
                  animationDuration={450}
                  dataKey={s.key}
                  stroke={corDaSerie(s, w.series)}
                  strokeWidth={s === principal ? 2.4 : 1.8}
                  strokeDasharray={s.dashed || ehMeta(s) ? "5 4" : undefined}
                  dot={
                    s === principal
                      ? { r: 2.5, fill: T.branco, stroke: corDaSerie(s, w.series), strokeWidth: 2 }
                      : false
                  }
                />
              ),
            )}
          </ComposedChart>
        </ResponsiveContainer>
      </div>

      {w.passo && !resumoNoInfo && (
        <div
          className="shrink-0 flex items-center gap-x-3 gap-y-0.5 px-1 pt-1 tabular-nums flex-wrap"
          style={{ color: T.textoFraco, fontFamily: MONO, fontSize: TAMANHO_APOIO }}
        >
          {/* dois grupos: o degrau do eixo e os totais do recorte. Quebram linha inteiros. */}
          <span className="flex items-center gap-1.5">
            <span>Piso {formatar(min, w.fmt, true)}</span>
            <span aria-hidden>·</span>
            <span>Teto {formatar(max, w.fmt, true)}</span>
            <span aria-hidden>·</span>
            <span>Amplitude {formatar(max - min, w.fmt, true)}</span>
          </span>
          {w.aditiva && w.totalRecorte !== undefined && (
            <span className="flex items-center gap-1.5">
              <span>Total do recorte {formatar(w.totalRecorte, w.fmt, true)}</span>
              {media !== undefined && (
                <>
                  <span aria-hidden>·</span>
                  <span>Média {formatar(media, w.fmt, true)}</span>
                </>
              )}
            </span>
          )}
        </div>
      )}
    </div>
  );
};

/* ──────────────────────────────── Barras ──────────────────────────────── */

/**
 * Ranking horizontal em HTML. Em altura de janela real (690px) o eixo de
 * categoria do Recharts sobrepõe os rótulos; aqui cada item tem sua linha.
 */
const RankingH: React.FC<{ w: Extract<Widget, { kind: "bar" }> }> = ({ w }) => {
  const x = chaveEixo(w.data, w.series);
  const serie = w.series[0];
  const itens = w.data.map((d) => ({ label: String(d[x]), valor: numero(d[serie.key]) }));
  const max = Math.max(...itens.map((i) => i.valor), 1);
  /** % do total do recorte (inclui o que foi cortado do ranking); sem total, soma dos itens mostrados. */
  const base = w.total && w.total > 0 ? w.total : itens.reduce((a, i) => a + i.valor, 0);
  const comPct = w.aditiva !== false && !w.signed && base > 0 && itens.every((i) => i.valor >= 0);
  const interativo = useInterativo(w.interativo);
  /** Ranking de produtos: o rótulo vira partes (código mono sem truncar, nome com reticências, indústria em etiqueta). */
  const deProdutos = w.itens === "produtos";
  const larguraCod = deProdutos ? larguraDoCodigo(itens.map((i) => i.label)) : undefined;

  return (
    <div className="h-full flex flex-col gap-[5px] overflow-auto pr-1">
      {itens.map((item, i) => {
        const it = interativo?.(i, item.label);
        const algumFiltrado = interativo != null && (it?.selecionado || it?.esmaecido);
        return (
          <div
            key={`${i}-${item.label}`}
            className={`flex items-center gap-2 min-w-0 rounded-[3px] ${it?.clicavel ? CLASSE_DO_ITEM : ""}`}
            style={it?.esmaecido ? { opacity: OPACIDADE_ESMAECIDO } : undefined}
            data-item-filtrado={it?.selecionado ? "sim" : undefined}
            {...it?.atributos}
          >
            <span
              className="w-[20px] shrink-0 text-right text-[13px] tabular-nums"
              style={{ fontFamily: MONO, color: i === 0 ? T.terracottaClaro : T.textoFraco }}
            >
              {i + 1}
            </span>
            {deProdutos ? (
              <RotuloProduto
                rotulo={item.label}
                largura={larguraCod!}
                className="w-[286px] min-w-[190px] shrink"
              />
            ) : (
              <span
                className="w-[212px] min-w-[104px] shrink text-[13px] leading-tight break-words"
                style={{ color: T.texto, fontFamily: SANS }}
                title={item.label}
              >
                {item.label}
              </span>
            )}
            <div
              className="flex-1 min-w-[24px] h-[12px] rounded-[2px]"
              style={{ background: T.canvasBase }}
            >
              <div
                className="h-full rounded-[2px]"
                style={{
                  width: `${Math.max(2, (item.valor / max) * 100)}%`,
                  background: (algumFiltrado ? it?.selecionado : i === 0)
                    ? `linear-gradient(90deg, ${T.terracotta}, ${T.terracottaClaro})`
                    : T.serieAnterior,
                }}
              />
            </div>
            <span
              className="w-[92px] shrink-0 whitespace-nowrap text-right text-[13px] tabular-nums font-semibold"
              style={{ fontFamily: MONO, color: T.branco }}
            >
              {formatar(item.valor, w.fmt, true)}
            </span>
            {comPct && (
              <span
                className="w-[52px] shrink-0 whitespace-nowrap text-right text-[13px] tabular-nums"
                style={{ fontFamily: MONO, color: T.textoFraco }}
                title="% do total"
              >
                {pct((item.valor / base) * 100, 1)}
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
};

const BarraView: React.FC<{ w: Extract<Widget, { kind: "bar" }> }> = ({ w }) => {
  const x = chaveEixo(w.data, w.series);
  const horizontal = w.horizontal ?? false;
  const interativo = useInterativo(w.interativo);

  if (horizontal && w.series.length === 1) return <RankingH w={w} />;

  /** Meta vira linha tracejada rotulada sobre as barras de realizado (nunca uma barra ao lado). */
  const barras = w.series.filter((s) => horizontal || w.stacked || !ehMeta(s));
  const metas = horizontal || w.stacked ? [] : w.series.filter(ehMeta);
  const longos = w.data.some((d) => String(d[x]).length > 7);
  const base = w.total && w.total > 0 ? w.total : 0;
  const comPct = w.aditiva !== false && base > 0 && w.series.length === 1 && !w.signed;

  return (
    <div className="h-full min-h-[130px] flex flex-col">
      {w.series.length >= 2 && <Legenda itens={legendaDeSeries(w.series, true)} />}
      <div className="flex-1 min-h-0">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart
            data={w.data}
            layout={horizontal ? "vertical" : "horizontal"}
            margin={{ top: 8, right: metas.length ? 44 : 16, left: 0, bottom: 0 }}
            barGap={2}
          >
            <CartesianGrid stroke={T.borda} vertical={horizontal} horizontal={!horizontal} />
            {/* Sem Fragment: o Recharts só enxerga eixos que são filhos diretos do gráfico. */}
            {horizontal && (
              <XAxis type="number" {...eixoProps} tickFormatter={(v: number) => eixoDe(v, w.fmt)} />
            )}
            {horizontal && (
              <YAxis
                type="category"
                dataKey={x}
                {...eixoTexto}
                width={w.stacked ? 184 : 140}
                interval={0}
              />
            )}
            {!horizontal && (
              <XAxis
                dataKey={x}
                {...eixoTexto}
                interval={0}
                angle={longos ? -28 : 0}
                textAnchor={longos ? "end" : "middle"}
                height={longos ? 66 : 28}
                tickFormatter={(v: string | number) => rotuloDeEixo(v)}
              />
            )}
            {!horizontal && (
              <YAxis {...eixoProps} width={66} tickFormatter={(v: number) => eixoDe(v, w.fmt)} />
            )}
            <Tooltip
              cursor={{ fill: mix(T.branco, 4) }}
              content={({ active, payload }) => {
                if (!active || !payload?.length) return null;
                const p = payload[0]?.payload as Linha;
                const linhas = w.series.map((s) => ({
                  cor: corDaSerie(s, w.series),
                  label: s.name,
                  valor: formatar(numero(p[s.key]), w.fmt),
                }));
                if (comPct)
                  linhas.push({
                    cor: "",
                    label: "% do total",
                    valor: pct((numero(p[w.series[0].key]) / base) * 100, 1),
                  });
                return <Caixa titulo={String(p[x])} linhas={linhas} />;
              }}
            />
            {barras.map((s) => (
              <Bar
                key={s.key}
                dataKey={s.key}
                stackId={w.stacked ? "pilha" : undefined}
                animationDuration={450}
                fill={corDaSerie(s, w.series)}
                radius={w.stacked ? [0, 0, 0, 0] : horizontal ? [0, 3, 3, 0] : [3, 3, 0, 0]}
                maxBarSize={horizontal ? 18 : 26}
              >
                {w.signed &&
                  !interativo &&
                  w.data.map((d, i) => {
                    const v = numero(d[s.key]);
                    return <Cell key={i} fill={v < 0 ? T.vermelhoClaro : T.verdeClaro} />;
                  })}
                {/* Barra neutra (ex.: "Sem carteira"): cinza nas duas camadas, o ativo mais claro que o inativo. */}
                {!interativo &&
                  !w.signed &&
                  !!w.neutros?.length &&
                  w.data.map((d, i) => (
                    <Cell
                      key={i}
                      fill={
                        w.neutros!.includes(String(d[x]))
                          ? mix(T.branco, s.key === w.series[0]?.key ? 38 : 22)
                          : corDaSerie(s, w.series)
                      }
                    />
                  ))}
                {interativo &&
                  w.data.map((d, i) => {
                    const it = interativo(i, String(d[x]));
                    const v = numero(d[s.key]);
                    return (
                      <Cell
                        key={i}
                        fill={
                          it.selecionado
                            ? T.terracotta
                            : w.signed
                              ? v < 0
                                ? T.vermelhoClaro
                                : T.verdeClaro
                              : corDaSerie(s, w.series)
                        }
                        fillOpacity={it.esmaecido ? OPACIDADE_ESMAECIDO : 1}
                        stroke={it.selecionado ? T.branco : "none"}
                        strokeWidth={it.selecionado ? 1.5 : 0}
                        cursor={it.clicavel ? "pointer" : "default"}
                        onClick={(e: { ctrlKey?: boolean; metaKey?: boolean }) =>
                          it.ativar(!!(e.ctrlKey || e.metaKey))
                        }
                      />
                    );
                  })}
              </Bar>
            ))}
            {metas.map((s) => (
              <Line
                key={s.key}
                type="linear"
                animationDuration={450}
                dataKey={s.key}
                stroke={corDaSerie(s, w.series)}
                strokeWidth={2}
                strokeDasharray="6 4"
                dot={false}
                label={(p: { x?: number; y?: number; index?: number }) =>
                  p.index === w.data.length - 1 && p.x !== undefined && p.y !== undefined ? (
                    <text
                      key="rotulo-meta"
                      x={p.x + 6}
                      y={p.y + 4}
                      fill={corDaSerie(s, w.series)}
                      fontSize={13}
                      fontWeight={600}
                      fontFamily={SANS}
                    >
                      {s.name.length > 8 ? "Meta" : s.name}
                    </text>
                  ) : (
                    <g key={`m-${p.index}`} />
                  )
                }
              />
            ))}
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
};

/* ─────────────────────────────── Rosca ────────────────────────────────── */

/** Categorias sem significado de alta/queda: terracota, azul céu, violeta e ardósia, cada uma em dois tons (âmbar fica só para aviso). */
const CORES_ROSCA = [
  T.terracotta,
  mix(T.terracotta, 65),
  T.azulClaro,
  mix(T.azulClaro, 60),
  T.violeta,
  mix(T.violeta, 60),
  T.serieAnterior,
  mix(T.serieAnterior, 70),
  T.textoFraco,
];

const RoscaView: React.FC<{ w: Extract<Widget, { kind: "donut" }> }> = ({ w }) => {
  const total = w.data.reduce((s, f) => s + f.value, 0);
  const fmt = w.fmt ?? "brl";
  const interativo = useInterativo(w.interativo);

  return (
    <div className="h-full flex items-center gap-3 min-w-0">
      <div className="relative h-full w-[40%] min-w-[104px] shrink-0">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={w.data}
              dataKey="value"
              nameKey="name"
              animationDuration={450}
              innerRadius="60%"
              outerRadius="98%"
              paddingAngle={1.4}
              stroke="none"
            >
              {w.data.map((f, i) => {
                const it = interativo?.(i, f.name);
                return (
                  <Cell
                    key={f.name}
                    fill={CORES_ROSCA[i % CORES_ROSCA.length]}
                    fillOpacity={it?.esmaecido ? OPACIDADE_ESMAECIDO : 1}
                    stroke={it?.selecionado ? T.terracotta : "none"}
                    strokeWidth={it?.selecionado ? 3 : 0}
                    cursor={it?.clicavel ? "pointer" : "default"}
                    onClick={(e: { ctrlKey?: boolean; metaKey?: boolean }) =>
                      it?.ativar(!!(e.ctrlKey || e.metaKey))
                    }
                  />
                );
              })}
            </Pie>
            <Tooltip
              content={({ active, payload }) => {
                if (!active || !payload?.length) return null;
                const f = payload[0]?.payload as { name: string; value: number };
                return (
                  <Caixa
                    titulo={f.name}
                    linhas={[
                      {
                        cor: T.terracottaClaro,
                        label: fmt === "brl" ? "Valor" : "Quantidade",
                        valor: formatar(f.value, fmt),
                      },
                      { label: "Participação", valor: pct((f.value / total) * 100) },
                    ]}
                  />
                );
              }}
            />
          </PieChart>
        </ResponsiveContainer>
        <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
          <span className="text-[13px] truncate max-w-full px-1" style={{ color: T.textoFraco }}>
            {w.itens ?? "total"}
          </span>
          <span
            className="text-[14px] font-bold tabular-nums"
            style={{ fontFamily: MONO, color: T.branco }}
          >
            {formatar(total, fmt, true)}
          </span>
        </div>
      </div>

      <div className="flex-1 min-w-0 flex flex-col justify-center gap-[2px]">
        {w.data.map((f, i) => {
          const it = interativo?.(i, f.name);
          return (
            <div
              key={f.name}
              className={`flex items-center gap-2 min-w-0 rounded-[3px] ${it?.clicavel ? CLASSE_DO_ITEM : ""}`}
              style={{
                ...(it?.esmaecido ? { opacity: OPACIDADE_ESMAECIDO } : {}),
                ...(it?.selecionado ? { background: mix(T.terracotta, 18) } : {}),
              }}
              data-item-filtrado={it?.selecionado ? "sim" : undefined}
              {...it?.atributos}
            >
              <span
                className="w-2.5 h-2.5 rounded-sm shrink-0"
                style={{ background: CORES_ROSCA[i % CORES_ROSCA.length] }}
              />
              {w.itens === "produtos" ? (
                <RotuloProduto
                  rotulo={f.name}
                  largura={larguraDoCodigo(w.data.map((d) => d.name))}
                  className="flex-1"
                />
              ) : (
                <span
                  className="truncate text-[13px] flex-1 min-w-0"
                  style={{ color: it?.selecionado ? T.branco : T.texto, fontFamily: SANS }}
                  title={it ? undefined : f.name}
                >
                  {f.name}
                </span>
              )}
              <span
                className="w-[44px] text-right text-[13px] tabular-nums shrink-0"
                style={{ fontFamily: MONO, color: T.branco }}
              >
                {pct((f.value / total) * 100, 1)}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
};

/* ─────────────────────────────── Pareto ───────────────────────────────── */

/** Classe ABC: A terracota (o que carrega o total), B azul céu, C ardósia. */
const corDaClasse = (cls: string) =>
  cls === "C" ? T.serieAnterior : cls === "B" ? T.azulClaro : T.terracotta;

const ParetoView: React.FC<{ w: Extract<Widget, { kind: "pareto" }> }> = ({ w }) => {
  const poucas = w.data.length <= 6;
  // O eixo X só mostra o nome quando ele cabe na fatia da categoria (truncado com reticências; o nome inteiro vai no title
  // do rótulo e no tooltip). Sem espaço para ler 4 letras, mostra a posição.
  const [areaRef, area] = useTamanho<HTMLDivElement>();
  const larguraArea = area.largura;
  // largura útil = área − eixo esquerdo (66) − eixo direito (44) − margens
  const plano = planoDoEixoX(w.data.length, larguraArea - 66 - 44 - 2);
  const porNome = poucas && plano.modo === "nome";
  const alturaDoEixoX = porNome ? 30 : 26;
  // altura útil = área − margem de cima (8) − eixo X
  const comRotuloDeCorte = cabemRotulosDeCorte(area.altura - 8 - alturaDoEixoX);
  const fmt = w.fmt ?? "brl";
  const base = w.total && w.total > 0 ? w.total : w.data.reduce((a, d) => a + d.value, 0);
  /** Muitas barras: o eixo mostra a posição (1, 2, 3…) e o nome inteiro vai para o tooltip; nada rotacionado nem cortado. */
  const dados = w.data.map((d, i) => ({ ...d, pos: i + 1 }));
  const classes = ["A", "B", "C"].filter((c) => w.data.some((d) => d.cls === c));
  const interativo = useInterativo(w.interativo);

  return (
    <div className="h-full flex flex-col min-h-0">
      <Legenda
        itens={[
          ...classes.map((c) => ({ cor: corDaClasse(c), label: `Classe ${c}` })),
          { cor: T.branco, label: "Acumulado", linha: true },
          { cor: T.textoFraco, label: "Cortes 80% e 95%", linha: true, tracejado: true },
        ]}
      />
      <div className="flex-1 min-h-0" ref={areaRef}>
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={dados} margin={{ top: 8, right: 2, left: 0, bottom: 0 }}>
            <CartesianGrid stroke={T.borda} vertical={false} />
            <XAxis
              dataKey={porNome ? "name" : "pos"}
              {...(porNome ? eixoTexto : eixoProps)}
              interval={porNome ? 0 : "preserveStartEnd"}
              minTickGap={14}
              height={alturaDoEixoX}
              {...(porNome
                ? {
                    tick: (t: {
                      x?: number;
                      y?: number;
                      payload?: { value?: string | number };
                    }) => <RotuloDeEixoX {...t} max={plano.max} />,
                  }
                : {})}
            />
            <YAxis
              yAxisId="esq"
              {...eixoProps}
              width={66}
              tickFormatter={(v: number) => eixoDe(v, fmt)}
            />
            <YAxis
              yAxisId="dir"
              orientation="right"
              domain={[0, 100]}
              // 80 e 95 não entram no eixo: quem diz os cortes são as linhas tracejadas (e a legenda) — no eixo eles
              // encavalavam com o 100% e com os rótulos das linhas em gráfico baixo.
              ticks={[0, 50, 100]}
              {...eixoProps}
              width={44}
              tickFormatter={(v: number) => `${v}%`}
            />
            <Tooltip
              cursor={{ fill: mix(T.branco, 4) }}
              content={({ active, payload }) => {
                if (!active || !payload?.length) return null;
                const p = payload[0]?.payload as {
                  name: string;
                  value: number;
                  cum: number;
                  cls: string;
                  pos: number;
                };
                return (
                  <Caixa
                    titulo={`${p.pos}. ${p.name}`}
                    linhas={[
                      {
                        cor: corDaClasse(p.cls),
                        label: `Classe ${p.cls}`,
                        valor: formatar(p.value, fmt),
                      },
                      ...(base > 0
                        ? [{ label: "% do total", valor: pct((p.value / base) * 100, 1) }]
                        : []),
                      { cor: T.branco, label: "Acumulado", valor: pct(p.cum) },
                    ]}
                  />
                );
              }}
            />
            <Bar
              yAxisId="esq"
              animationDuration={450}
              dataKey="value"
              radius={[3, 3, 0, 0]}
              maxBarSize={poucas ? 72 : 34}
            >
              {dados.map((d, i) => {
                const it = interativo?.(i, d.name);
                return (
                  <Cell
                    key={`${i}-${d.name}`}
                    fill={it?.selecionado ? T.terracotta : corDaClasse(d.cls)}
                    fillOpacity={it?.esmaecido ? OPACIDADE_ESMAECIDO : 1}
                    stroke={it?.selecionado ? T.branco : "none"}
                    strokeWidth={it?.selecionado ? 1.5 : 0}
                    cursor={it?.clicavel ? "pointer" : "default"}
                    onClick={(e: { ctrlKey?: boolean; metaKey?: boolean }) =>
                      it?.ativar(!!(e.ctrlKey || e.metaKey))
                    }
                  />
                );
              })}
            </Bar>
            <Line
              animationDuration={450}
              yAxisId="dir"
              type="monotone"
              dataKey="cum"
              stroke={T.branco}
              strokeWidth={2}
              dot={{ r: 2.5, fill: T.branco, stroke: T.branco, strokeWidth: 1 }}
            />
            {[80, 95].map((corte) => (
              <ReferenceLine
                key={corte}
                yAxisId="dir"
                y={corte}
                stroke={T.textoFraco}
                strokeDasharray="4 4"
                strokeWidth={1.4}
                {...(comRotuloDeCorte
                  ? {
                      label: {
                        value: `${corte}%`,
                        position: "insideBottomRight" as const,
                        fill: T.texto,
                        fontSize: ROTULO_DE_CORTE_PX,
                        fontFamily: MONO,
                      },
                    }
                  : {})}
              />
            ))}
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
};

/* ─────────────────────────────── Tabela ───────────────────────────────── */

const Celula: React.FC<{
  valor: string | { v: string; tone?: Tone };
  num?: boolean;
  /** Tabela de produto: "codigo" nunca corta; "nome" cabe em UMA linha com reticências (o texto inteiro vai no title). */
  papel?: "codigo" | "nome";
  /** Linha mais baixa (tabela de produto: 20 linhas + total cabem na dobra). */
  compacta?: boolean;
}> = ({ valor, num: alinhaNum, papel, compacta }) => {
  const texto = typeof valor === "string" ? valor : valor.v;
  const tom = typeof valor === "string" ? undefined : valor.tone;
  const negativo = /^[−-]/.test(texto.trim());
  const positivo = /^\+/.test(texto.trim());
  const cor = tom
    ? TONE[tom]
    : negativo
      ? T.vermelhoClaro
      : positivo
        ? T.verdeClaro
        : alinhaNum
          ? T.branco
          : T.texto;

  return (
    <td
      className={`px-1.5 ${compacta ? "py-[2px]" : "py-[4px]"} text-[12.5px] ${
        alinhaNum
          ? "text-right whitespace-nowrap tabular-nums font-semibold"
          : papel === "nome"
            ? "w-full max-w-0 truncate text-left"
            : papel === "codigo"
              ? "text-left font-semibold whitespace-nowrap"
              : "text-left leading-snug break-words"
      }`}
      style={{
        fontFamily: alinhaNum || papel === "codigo" ? MONO : undefined,
        color: cor,
        borderBottom: `1px solid ${T.borda}`,
      }}
      title={texto}
    >
      {texto}
    </td>
  );
};

const TabelaView: React.FC<{
  w: Extract<Widget, { kind: "table" }>;
  resumoNoInfo?: boolean;
}> = ({ w, resumoNoInfo }) => {
  /** Tabela de produto (Código · Produto · …): código fixo e nome em uma linha. */
  const deProduto = w.cols[0]?.label === "Código" && w.cols[1]?.label === "Produto";
  /**
   * As colunas de número recebem largura em pixels calculada pelo conteúdo —
   * número nunca encurta. O que sobra vai para a coluna de texto, que encurta.
   */
  return (
    <div className="h-full flex flex-col min-h-0">
      <div className="flex-1 min-h-0 overflow-auto">
        <table className="w-full border-collapse">
          <thead className="sticky top-0 z-10" style={{ background: T.card }}>
            <tr>
              {w.cols.map((c) => (
                <th
                  key={c.label}
                  className={`px-1.5 py-1 align-bottom text-[12.5px] leading-tight font-semibold ${
                    c.num ? "text-right" : "text-left"
                  }`}
                  style={{ color: T.textoFraco, borderBottom: `1px solid ${T.borda}` }}
                >
                  {c.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {w.rows.map((linha, i) => (
              <tr key={i} style={{ background: i % 2 === 1 ? T.painel : undefined }}>
                {linha.map((valor, j) => (
                  <Celula
                    key={j}
                    valor={valor}
                    num={w.cols[j]?.num}
                    compacta={deProduto}
                    {...(deProduto && j === 0
                      ? { papel: "codigo" as const }
                      : deProduto && j === 1
                        ? { papel: "nome" as const }
                        : {})}
                  />
                ))}
              </tr>
            ))}
          </tbody>
          {w.total && (
            <tfoot className="sticky bottom-0" style={{ background: T.cardAtivo }}>
              <tr>
                {w.total.map((valor, j) => (
                  <td
                    key={j}
                    className={`px-2 py-[6px] text-[12.5px] font-bold ${
                      w.cols[j]?.num
                        ? "text-right whitespace-nowrap tabular-nums"
                        : "text-left leading-snug break-words"
                    }`}
                    style={{
                      fontFamily: w.cols[j]?.num ? MONO : undefined,
                      color: T.branco,
                      borderTop: `1px solid ${T.borda}`,
                    }}
                    title={valor}
                  >
                    {valor}
                  </td>
                ))}
              </tr>
            </tfoot>
          )}
        </table>
      </div>
      {w.footnote && !resumoNoInfo && (
        <div className="shrink-0 px-2 pt-1 text-[13px]" style={{ color: T.textoFraco }}>
          {w.footnote}
        </div>
      )}
    </div>
  );
};

/* ─────────────────────────────── Scatter ──────────────────────────────── */

const ScatterView: React.FC<{ w: Extract<Widget, { kind: "scatter" }> }> = ({ w }) => (
  <ResponsiveContainer width="100%" height="100%">
    <ScatterChart margin={{ top: 10, right: 16, left: 0, bottom: 20 }}>
      <CartesianGrid stroke={T.borda} />
      <XAxis
        type="number"
        dataKey="x"
        name={w.xLabel}
        {...eixoProps}
        label={{
          value: w.xLabel,
          position: "insideBottom",
          offset: -14,
          fill: T.textoFraco,
          fontSize: 13,
        }}
      />
      <YAxis
        type="number"
        dataKey="y"
        name={w.yLabel}
        {...eixoProps}
        width={58}
        label={{
          value: w.yLabel,
          angle: -90,
          position: "insideLeft",
          fill: T.textoFraco,
          fontSize: 13,
        }}
      />
      <ZAxis range={[46, 46]} />
      <Tooltip
        cursor={{ strokeDasharray: "3 3", stroke: T.borda }}
        content={({ active, payload }) => {
          if (!active || !payload?.length) return null;
          const p = payload[0]?.payload as { name: string; x: number; y: number };
          return (
            <Caixa
              titulo={p.name}
              linhas={[
                { cor: T.terracottaClaro, label: w.xLabel, valor: num(p.x) },
                { cor: T.azulClaro, label: w.yLabel, valor: num(p.y) },
              ]}
            />
          );
        }}
      />
      <Scatter data={w.data} fill={T.terracottaClaro} fillOpacity={0.72} animationDuration={450} />
    </ScatterChart>
  </ResponsiveContainer>
);

/* ─────────────────────────────── Heatmap ──────────────────────────────── */

const HeatmapView: React.FC<{ w: Extract<Widget, { kind: "heatmap" }> }> = ({ w }) => {
  const planos = w.values.flat();
  const max = Math.max(...planos.map(Math.abs), 1);
  // Escala por linha: cada linha é relativa ao PRÓPRIO maior valor (mostra a sazonalidade, não o tamanho da linha).
  const maxDaLinha = w.values.map((l) => Math.max(...l.map(Math.abs), 1));
  const soCor = w.valorNaCelula === false;

  return (
    <div className="h-full flex flex-col min-h-0">
      <div className="flex-1 min-h-0 overflow-auto">
        <div
          className="grid gap-[2px] text-[13px]"
          style={{
            gridTemplateColumns: `minmax(${soCor ? 120 : 84}px, 1.1fr) repeat(${w.cols.length}, minmax(0, 1fr))`,
          }}
        >
          <div />
          {w.cols.map((c) => (
            <div
              key={c}
              className="text-center pb-1 truncate"
              style={{ color: T.textoFraco }}
              title={c}
            >
              {c}
            </div>
          ))}

          {w.rows.map((r, i) => (
            <React.Fragment key={r}>
              <div className="pr-1 flex items-center truncate" style={{ color: T.texto }} title={r}>
                {r}
              </div>
              {w.cols.map((c, j) => {
                const v = w.values[i]?.[j] ?? 0;
                const intensidade = Math.abs(v) / (w.escala === "linha" ? maxDaLinha[i]! : max);
                const valor = formatar(v, w.fmt ?? "num");
                return (
                  <div
                    key={c}
                    className={`rounded-[3px] flex items-center justify-center tabular-nums ${soCor ? "h-[20px]" : "h-[24px]"}`}
                    style={{
                      fontFamily: MONO,
                      background: mix(
                        "var(--bi-primary)",
                        Math.round((0.08 + intensidade * 0.72) * 100),
                      ),
                      color: intensidade > 0.55 ? T.branco : T.texto,
                    }}
                    title={`${r} · ${c}: ${valor}`}
                    aria-label={soCor ? `${r} · ${c}: ${valor}` : undefined}
                    data-intensidade={Math.round((0.08 + intensidade * 0.72) * 100)}
                  >
                    {soCor ? null : num(v)}
                  </div>
                );
              })}
            </React.Fragment>
          ))}
        </div>
      </div>
      {w.legenda && (
        <p
          className="shrink-0 pt-1.5 text-[13px] leading-snug"
          style={{ color: T.textoFraco }}
          data-heatmap-legenda
        >
          {w.legenda}
        </p>
      )}
    </div>
  );
};

/* ───────────────────────────── Movimento (F8a) ────────────────────────── */

/**
 * Ranking de variação por indústria: barra DIVERGENTE (alta para a direita, queda para a esquerda do eixo), participação
 * atual × base e a diferença em p.p. Verde alta, vermelho queda ≥ 10%, cinza o resto; terracota nunca é "ruim". O mix soma
 * zero entre as indústrias: aparece em texto neutro, sem cor de bom/ruim. Sem base = texto "sem base de comparação".
 */
const MovimentoView: React.FC<{
  w: Extract<Widget, { kind: "movimento" }>;
  resumoNoInfo?: boolean;
}> = ({ w, resumoNoInfo }) => {
  const teto = Math.max(...w.linhas.map((l) => Math.abs(l.variacao ?? 0)), 1);
  const cab = { color: T.textoFraco, fontFamily: SANS };
  return (
    <div className="h-full flex flex-col min-h-0 gap-[5px]">
      <div className="flex-1 min-h-0 overflow-auto pr-1 flex flex-col gap-[5px]">
        <div className="flex items-center gap-2 text-[13px]" style={cab}>
          <span className="w-[170px] shrink-0">Indústria</span>
          <span className="flex-1 min-w-[80px]">Variação</span>
          <span className="w-[70px] shrink-0" />
          <span className="w-[132px] shrink-0 text-right">Participação: atual × base</span>
          <span className="w-[84px] shrink-0 text-right">Diferença</span>
        </div>
        {w.linhas.map((l, i) => {
          const cor = COR_DO_MOVIMENTO[l.tom] ?? T.serieAnterior;
          const corTexto = COR_DO_MOVIMENTO[l.tom] ?? T.texto;
          const largura = l.variacao == null ? 0 : (Math.abs(l.variacao) / teto) * 50;
          return (
            <div
              key={`${i}-${l.nome}`}
              className="flex items-center gap-2 min-w-0"
              data-movimento-linha
            >
              <span
                className="w-[170px] shrink-0 text-[13px] leading-tight break-words"
                style={{ color: T.texto, fontFamily: SANS }}
                title={l.nome}
              >
                {l.nome}
              </span>
              {l.variacao == null ? (
                <span
                  className="flex-1 min-w-[80px] text-[13px] italic"
                  style={{ color: T.textoFraco, fontFamily: SANS }}
                >
                  sem base de comparação
                </span>
              ) : (
                <div
                  className="relative flex-1 min-w-[80px] h-[12px] rounded-[2px]"
                  style={{ background: T.canvasBase }}
                  role="img"
                  aria-label={`${l.nome}: ${variacao(l.variacao)}`}
                >
                  <div
                    className="absolute top-0 bottom-0 w-px"
                    style={{ left: "50%", background: T.borda }}
                  />
                  <div
                    className="absolute top-0 bottom-0 rounded-[2px]"
                    data-tom={l.tom}
                    style={{
                      background: cor,
                      width: `${Math.max(largura, 1)}%`,
                      ...(l.variacao >= 0 ? { left: "50%" } : { right: "50%" }),
                    }}
                  />
                </div>
              )}
              <span
                className="w-[70px] shrink-0 text-right text-[13px] tabular-nums font-semibold"
                style={{ fontFamily: MONO, color: corTexto }}
              >
                {l.variacao == null ? "" : variacao(l.variacao)}
              </span>
              <span
                className="w-[132px] shrink-0 whitespace-nowrap text-right text-[13px] tabular-nums"
                style={{ fontFamily: MONO, color: T.texto }}
                title="Participação no total: atual × base"
              >
                {l.participacaoBase == null
                  ? pct(l.participacao)
                  : `${pct(l.participacao)} × ${pct(l.participacaoBase)}`}
              </span>
              <span
                className="w-[84px] shrink-0 whitespace-nowrap text-right text-[13px] tabular-nums"
                style={{ fontFamily: MONO, color: T.texto }}
                title="Diferença de participação, em pontos percentuais"
              >
                {l.mix == null ? "—" : pontos(l.mix)}
              </span>
            </div>
          );
        })}
      </div>
      {!resumoNoInfo && (
        <p className="shrink-0 text-[13px] leading-snug" style={{ color: T.textoFraco }}>
          {w.legenda}
        </p>
      )}
    </div>
  );
};

/* ───────────────────────────── Ponte (waterfall) ──────────────────────── */

/**
 * Ponte em cascata da variação por indústria, em LINHAS (nomes inteiros e legíveis, sem rotação): a barra inicial (base) e a
 * final (atual) saem do zero em azul-ardósia; cada indústria é uma barra FLUTUANTE entre o acumulado antes e depois dela.
 * Verde alta, vermelho queda ≥ 10% da base da indústria, cinza o resto; terracota nunca é "ruim". O clique filtra pela
 * indústria (as barras de total e "Outras" não filtram e o tooltip diz por quê). Só desenha: o cálculo é de `rotinas/ponte.ts`.
 */
const COR_DO_DELTA: Record<string, string> = {
  ok: T.verdeClaro,
  danger: T.vermelhoClaro,
};

const PonteView: React.FC<{
  w: Extract<Widget, { kind: "waterfall" }>;
  resumoNoInfo?: boolean;
}> = ({ w, resumoNoInfo }) => {
  const interativo = useInterativo(w.interativo);
  // A unidade vem do servidor (`fmt`): ausente = R$; "num" = peças ou pedidos (inteiro, sem moeda).
  const m = w.fmt === "num" ? "pecas" : "valores";
  const exato = (v: number, total: boolean) => {
    if (m === "valores") return total ? brlExato(v) : signedBrl(v);
    return `${!total && v > 0 ? "+" : v < 0 ? "−" : ""}${numeroNaMetrica(m, Math.abs(v))}`;
  };
  // Acumulado: cada barra de indústria flutua entre o acumulado antes e depois dela; os totais saem do zero.
  let corrente = w.passos.find((p) => p.tipo === "base")?.valor ?? 0;
  const faixas = w.passos.map((p) => {
    if (p.tipo !== "delta") return { de: Math.min(0, p.valor), ate: Math.max(0, p.valor) };
    const de = corrente;
    corrente += p.valor;
    return { de: Math.min(de, corrente), ate: Math.max(de, corrente) };
  });
  const piso = Math.min(0, ...faixas.map((f) => f.de));
  const teto = Math.max(1, ...faixas.map((f) => f.ate));
  const pos = (v: number) => ((v - piso) / (teto - piso)) * 100;
  const base = w.passos.find((p) => p.tipo === "base")?.valor;

  return (
    <div className="h-full flex flex-col min-h-0 gap-1.5">
      {/* Três colunas (nome, barra, valor): a do valor é `max-content` (cresce até caber o maior número; nunca corta
          dígito) e todas as linhas a compartilham por subgrade, então os números ficam alinhados. */}
      <div
        className="flex-1 min-h-0 overflow-auto pr-1 grid content-start gap-x-2 gap-y-[3px] [grid-template-columns:200px_minmax(80px,1fr)_max-content]"
        data-ponte
      >
        {w.passos.map((p, i) => {
          const total = p.tipo !== "delta";
          const detalhe = [
            `${p.rotulo}: ${exato(p.valor, total)}`,
            ...(p.pctDoDelta != null ? [`${variacao(p.pctDoDelta)} do delta total`] : []),
            ...(p.partBase != null && !total ? [`${pct(p.partBase)} da base`] : []),
            ...(p.nota ? [p.nota] : []),
          ].join(" · ");
          const it = interativo?.(i, p.rotulo);
          const algumFiltrado = interativo != null && (it?.selecionado || it?.esmaecido);
          const cor = total ? T.serieAnterior : (COR_DO_DELTA[p.tom] ?? T.textoFraco);
          const corTexto = total ? T.branco : (COR_DO_DELTA[p.tom] ?? T.texto);
          const f = faixas[i]!;
          return (
            <div
              key={`${i}-${p.rotulo}`}
              className={`grid grid-cols-subgrid col-span-3 items-center min-w-0 h-[24px] rounded-[3px] ${it?.clicavel ? CLASSE_DO_ITEM : ""}`}
              style={it?.esmaecido ? { opacity: OPACIDADE_ESMAECIDO } : undefined}
              data-ponte-passo={p.tipo}
              data-item-filtrado={it?.selecionado ? "sim" : undefined}
              {...it?.atributos}
              title={it ? `${detalhe}. ${it.dica.slice(p.rotulo.length + 2)}` : detalhe}
            >
              <span
                className="min-w-0 truncate text-[13px] leading-tight"
                style={{
                  color: total ? T.branco : T.texto,
                  fontFamily: SANS,
                  fontWeight: total ? 600 : 400,
                }}
              >
                {p.rotulo}
                {p.nota && (
                  <span className="italic" style={{ color: T.textoFraco }}>
                    {" "}
                    · nova
                  </span>
                )}
              </span>
              <div
                className="relative min-w-0 h-[14px] rounded-[2px]"
                style={{ background: T.canvasBase }}
                role="img"
                aria-label={detalhe}
              >
                {base != null && (
                  <div
                    className="absolute top-0 bottom-0 w-px"
                    style={{ left: `${pos(base)}%`, background: T.borda }}
                  />
                )}
                <div
                  className="absolute top-0 bottom-0 rounded-[2px]"
                  data-tom={total ? "total" : p.tom}
                  style={{
                    left: `${pos(f.de)}%`,
                    width: `${pos(f.ate) - pos(f.de)}%`,
                    minWidth: 3,
                    background: cor,
                    outline: algumFiltrado && it?.selecionado ? `1.5px solid ${T.branco}` : "none",
                  }}
                />
              </div>
              <span
                className="min-w-[88px] whitespace-nowrap text-right text-[13px] tabular-nums font-semibold"
                style={{ fontFamily: SANS, color: corTexto }}
              >
                {total ? curtoNaMetrica(m, p.valor) : curtoComSinalNaMetrica(m, p.valor)}
              </span>
            </div>
          );
        })}
      </div>
      {!resumoNoInfo && (
        <p className="shrink-0 text-[13px] leading-snug" style={{ color: T.textoFraco }}>
          {w.legenda}
        </p>
      )}
    </div>
  );
};

/* ─────────────────────────────── Gauges ───────────────────────────────── */

const GaugesView: React.FC<{ w: Extract<Widget, { kind: "gauges" }> }> = ({ w }) => (
  <div
    className="h-full grid items-center gap-2"
    style={{ gridTemplateColumns: `repeat(${Math.min(w.items.length, 3)}, minmax(0, 1fr))` }}
  >
    {w.items.map((g) => {
      const raio = 34;
      const volta = Math.PI * raio;
      const preenchido = Math.max(0, Math.min(100, g.pct)) / 100;
      const cor = g.pct >= 100 ? T.verdeClaro : g.pct >= 80 ? T.ambarClaro : T.vermelhoClaro;
      return (
        <div key={g.label} className="flex flex-col items-center min-w-0">
          <svg viewBox="0 0 90 52" className="w-full max-w-[112px]">
            <path
              d={`M 11 46 A ${raio} ${raio} 0 0 1 79 46`}
              fill="none"
              stroke={T.borda}
              strokeWidth="7"
              strokeLinecap="round"
            />
            <path
              d={`M 11 46 A ${raio} ${raio} 0 0 1 79 46`}
              fill="none"
              stroke={cor}
              strokeWidth="7"
              strokeLinecap="round"
              strokeDasharray={`${volta * preenchido} ${volta}`}
            />
            <text
              x="45"
              y="42"
              textAnchor="middle"
              fontSize="15"
              fontWeight="700"
              fill={T.branco}
              fontFamily={MONO}
            >
              {pct(g.pct, 0)}
            </text>
          </svg>
          <div
            className="text-[13px] font-semibold truncate max-w-full text-center"
            style={{ color: T.texto }}
            title={g.label}
          >
            {g.label}
          </div>
          <div
            className="text-[13px] truncate max-w-full text-center"
            style={{ color: T.textoFraco }}
            title={g.sub}
          >
            {g.sub}
          </div>
        </div>
      );
    })}
  </div>
);

/* ──────────────────────────────── Radar ───────────────────────────────── */

const RadarView: React.FC<{ w: Extract<Widget, { kind: "radar" }> }> = ({ w }) => {
  const valores = w.data.map((d) => d.value);
  const min = Math.floor(Math.min(...valores, 100) * 0.9);
  const max = Math.ceil(Math.max(...valores, 100) * 1.05);

  return (
    <ResponsiveContainer width="100%" height="100%">
      <RadarChart data={w.data} outerRadius="74%">
        <PolarGrid stroke={T.borda} />
        <PolarAngleAxis dataKey="label" tick={{ fill: T.textoFraco, fontSize: 13 }} />
        <Radar
          dataKey="value"
          stroke={T.terracottaClaro}
          fill={T.terracotta}
          fillOpacity={0.28}
          animationDuration={450}
        />
        <YAxis domain={[min, max]} hide />
      </RadarChart>
    </ResponsiveContainer>
  );
};

/* ──────────────────────────────── Lista ───────────────────────────────── */

const ListView: React.FC<{ w: Extract<Widget, { kind: "list" }> }> = ({ w }) => (
  <div className="h-full flex flex-col min-h-0">
    {w.badge && (
      <div className="shrink-0 mb-1.5">
        <span
          className="inline-flex items-center h-6 px-2 rounded-md text-[13px] font-semibold border"
          style={{
            borderColor: mix(T.ambarClaro, 33),
            color: T.ambarClaro,
            background: tinta(T.ambarClaro),
          }}
        >
          {w.badge}
        </span>
      </div>
    )}
    <div className="flex-1 min-h-0 overflow-auto space-y-1.5">
      {w.items.map((i, n) => (
        <div key={`${n}-${i.title}`} className="flex items-center gap-2 min-w-0">
          <span
            className="w-1.5 h-1.5 rounded-full shrink-0"
            style={{ background: TONE[i.tone] }}
          />
          <div className="min-w-0 flex-1">
            <div className="text-[13.5px] truncate" style={{ color: T.texto }} title={i.title}>
              {i.title}
            </div>
            <div
              className="text-[13px] leading-tight"
              style={{ color: T.textoFraco }}
              title={i.sub}
            >
              {i.sub}
            </div>
          </div>
          {i.right && (
            <span
              className="text-[13px] tabular-nums font-semibold shrink-0"
              style={{ fontFamily: MONO, color: TONE[i.tone] }}
            >
              {i.right}
            </span>
          )}
        </div>
      ))}
    </div>
  </div>
);

/* ─────────────────────────────── Decisão ──────────────────────────────── */

const DecisionView: React.FC<{ w: Extract<Widget, { kind: "decision" }> }> = ({ w }) => (
  <div className="h-full flex flex-col gap-2 min-h-0">
    <p className="text-[13.5px] leading-snug shrink-0" style={{ color: T.texto }}>
      {w.text}
    </p>
    <div
      className="flex-1 min-h-0 grid gap-2"
      style={{ gridTemplateColumns: `repeat(${Math.min(w.items.length, 3)}, minmax(0, 1fr))` }}
    >
      {w.items.map((i) => (
        <div
          key={i.label}
          className="rounded-lg border px-2.5 py-2 min-w-0"
          style={{ background: T.painel, borderColor: T.borda }}
        >
          <div className="text-[13px] truncate" style={{ color: T.textoFraco }} title={i.label}>
            {i.label}
          </div>
          <div
            className="text-[15px] font-bold tabular-nums truncate"
            style={{ fontFamily: MONO, color: T.branco }}
            title={i.value}
          >
            {i.value}
          </div>
          {i.sub && (
            <div
              className="text-[13px] leading-tight"
              style={{ color: T.textoFraco }}
              title={i.sub}
            >
              {i.sub}
            </div>
          )}
        </div>
      ))}
    </div>
    <button
      className="shrink-0 self-start h-8 px-3 rounded-md border text-[13.5px] font-semibold cursor-pointer transition-colors hover:bg-[color:var(--bi-card-active)]"
      style={{ borderColor: mix(T.terracotta, 47), color: T.terracottaClaro }}
    >
      {w.button}
    </button>
  </div>
);

/* ─────────────────────────────── Regra ────────────────────────────────── */

const RuleView: React.FC<{ w: Extract<Widget, { kind: "rule" }> }> = ({ w }) => (
  <div className="h-full flex flex-col gap-1.5 justify-center min-w-0">
    <div
      className="text-[13px] uppercase tracking-[0.06em] font-semibold truncate"
      style={{ color: T.textoFraco }}
      title={w.title}
    >
      {w.title}
    </div>
    <code
      className="text-[13px] tabular-nums truncate"
      style={{ fontFamily: MONO, color: T.azulClaro }}
      title={w.id}
    >
      {w.id}
    </code>
    <p className="text-[13.5px] leading-snug" style={{ color: T.texto }}>
      {w.text}
    </p>
  </div>
);

/* ────────────────────────────── Resumo ────────────────────────────────── */

const SummaryView: React.FC<{ w: Extract<Widget, { kind: "summary" }> }> = ({ w }) => (
  <div className="h-full flex flex-col gap-2 min-h-0 overflow-auto">
    {w.lines && w.lines.length > 0 && (
      <div
        className="grid gap-2 shrink-0"
        style={{ gridTemplateColumns: `repeat(${Math.min(w.lines.length, 4)}, minmax(0, 1fr))` }}
      >
        {w.lines.map((l) => (
          <div key={l.label} className="min-w-0">
            <div
              className="text-[12px] truncate"
              style={{ color: T.textoFraco, fontFamily: SANS }}
              title={l.label}
            >
              {l.label}
            </div>
            <div
              className="text-[14px] font-bold tabular-nums truncate"
              style={{ fontFamily: MONO, color: T.branco }}
              title={l.value}
            >
              {l.value}
            </div>
          </div>
        ))}
      </div>
    )}
    <ul className="space-y-1.5">
      {w.bullets.map((b, idx) => {
        const ehAcao = idx === 0 && (b.includes("sem comprar") || b.includes("clientes ativos"));
        if (ehAcao) {
          return (
            <li
              key={b}
              className="flex items-center justify-between gap-2 rounded-lg border px-3 py-1.5 text-[13px] leading-snug transition-colors"
              style={{
                background: mix(T.terracotta, 9),
                borderColor: mix(T.terracotta, 28),
                color: T.branco,
                fontFamily: SANS,
              }}
            >
              <div className="flex items-center gap-2 min-w-0 flex-1">
                <span
                  className="h-2 w-2 rounded-full shrink-0"
                  style={{ background: T.terracottaClaro }}
                />
                <span className="truncate min-w-0">
                  <TextoComNumeros texto={b} />
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  const el = document.getElementById("hoje.quem_parou_de_comprar");
                  if (el) el.scrollIntoView({ behavior: "smooth" });
                }}
                className="shrink-0 cursor-pointer text-[12px] font-semibold underline underline-offset-2 hover:opacity-80"
                style={{ color: T.terracottaClaro }}
              >
                Ver lista ↓
              </button>
            </li>
          );
        }
        return (
          <li
            key={b}
            className="flex gap-2 text-[13px] leading-snug"
            style={{ color: T.texto, fontFamily: SANS }}
          >
            <span
              className="mt-[6px] w-1.5 h-1.5 rounded-full shrink-0"
              style={{ background: T.textoFraco }}
            />
            <span>
              <TextoComNumeros texto={b} />
            </span>
          </li>
        );
      })}
    </ul>
  </div>
);

/* ────────────────────────────── Despacho ──────────────────────────────── */

export const WidgetView: React.FC<{
  w: Widget;
  grande?: boolean;
  compacto?: boolean;
  resumoNoInfo?: boolean;
}> = ({ w, grande, compacto, resumoNoInfo }) => {
  switch (w.kind) {
    case "kpi":
      return <KpiView w={w} grande={grande} compacto={compacto} />;
    case "kpis":
      return <KpisView w={w} />;
    case "line":
      return <LinhaView w={w} resumoNoInfo={resumoNoInfo} />;
    case "bar":
      return <BarraView w={w} />;
    case "donut":
      return <RoscaView w={w} />;
    case "pareto":
      return <ParetoView w={w} />;
    case "table":
      return <TabelaView w={w} resumoNoInfo={resumoNoInfo} />;
    case "scatter":
      return <ScatterView w={w} />;
    case "heatmap":
      return <HeatmapView w={w} />;
    case "movimento":
      return <MovimentoView w={w} resumoNoInfo={resumoNoInfo} />;
    case "waterfall":
      return <PonteView w={w} resumoNoInfo={resumoNoInfo} />;
    case "gauges":
      return <GaugesView w={w} />;
    case "radar":
      return <RadarView w={w} />;
    case "list":
      return <ListView w={w} />;
    case "decision":
      return <DecisionView w={w} />;
    case "rule":
      return <RuleView w={w} />;
    case "summary":
      return <SummaryView w={w} />;
    case "clientes_sem_comprar":
      return <ClientesSemComprarView w={w} compacto={compacto ?? false} />;
    default:
      return null;
  }
};

export { brl, brlCurto };

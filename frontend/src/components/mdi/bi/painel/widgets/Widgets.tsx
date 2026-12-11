import { memo, useEffect, useMemo, useState } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Legend,
  Line,
  LineChart,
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
import {
  ArrowDownRight,
  ArrowUpRight,
  BadgeCheck,
  CircleDollarSign,
  FileText,
  Globe2,
  Hash,
  Scale,
  ShieldAlert,
  TrendingUp,
} from "lucide-react";
import type { Fmt, Tone, Widget } from "../engine/types";
import { brl, brlShort, int, nomeCurto, pct } from "../engine/format";

const TONES: Tone[] = ["cyan", "teal", "amber", "ok", "violet", "orange", "danger", "muted"];
type Palette = Record<Tone | "fg" | "grid" | "sky" | "steel", string>;
function usePalette(): Palette {
  const [p, setP] = useState<Palette>(
    () =>
      Object.fromEntries(
        [...TONES, "fg", "grid", "sky", "steel"].map((t) => [t, "oklch(0.785 0.133 181)"]),
      ) as Palette,
  );
  useEffect(() => {
    const ler = () => {
      // Os tokens do BI vivem na raiz escopada (`.bi-raiz`, prefixo `--bi-`), nunca no <html> do RepOne.
      const raiz = document.querySelector<HTMLElement>(".bi-raiz:not(.bi-portal)");
      const cs = getComputedStyle(raiz ?? document.documentElement);
      const g = (v: string) => cs.getPropertyValue(v.replace(/^--/, "--bi-")).trim();
      setP({
        ...(Object.fromEntries(
          TONES.map((t) => [t, g(t === "muted" ? "--muted-foreground" : `--${t}`)]),
        ) as Record<Tone, string>),
        fg: g("--soft-foreground"),
        grid: g("--border-hover"),
        sky: g("--sky"),
        steel: g("--steel"),
      });
    };
    ler();
    // o tema projetor troca as variáveis em runtime (atributo na raiz do BI): relê quando ele muda
    const obs = new MutationObserver(ler);
    for (const el of document.querySelectorAll(".bi-raiz"))
      obs.observe(el, { attributes: true, attributeFilter: ["data-tema"] });
    return () => obs.disconnect();
  }, []);
  return p;
}
// Paleta do BI no tema base IRIS: o teal (série principal) lidera; depois azul céu, âmbar, teal profundo, violeta e aço.
// `ok` (teal) é SINAL, não categoria: fica fora da lista para a 3ª barra não repetir a cor da 1ª.
const barColors = (p: Palette) => [p.cyan, p.sky, p.amber, p.teal, p.violet, p.steel];
// Cor da série: "muted" (ano anterior/meta) = ardósia aço; tracejada = meta/média em azul céu
const serieColor = (p: Palette, tone: Tone, dashed?: boolean) =>
  tone === "muted" ? p.steel : dashed ? p.sky : p[tone];
const fmtV = (f: Fmt, v: number) =>
  f === "brl"
    ? brl(v)
    : f === "pct"
      ? pct(v)
      : f === "idx"
        ? v.toFixed(1).replace(".", ",")
        : int(v);
const fmtAxis = (f: Fmt, v: number) =>
  f === "brl"
    ? brlShort(v).replace("R$ ", "")
    : f === "pct"
      ? `${Math.round(v)}%`
      : String(Math.round(v));
const ttStyle = {
  background: "var(--bi-card-active)",
  border: "1px solid var(--bi-border-hover)",
  borderRadius: 10,
  fontSize: 12,
  color: "var(--bi-foreground)",
};
const axis = (p: Palette) => ({
  stroke: p.grid,
  tick: { fill: p.fg, fontSize: 12, fontFamily: "var(--bi-font-sans)" },
  tickLine: false,
});

function Shell({
  title,
  children,
  wide,
  badge,
  delay,
}: {
  title: string;
  children: React.ReactNode;
  wide?: boolean;
  badge?: React.ReactNode;
  delay: number;
}) {
  return (
    <section
      className={`glass-card rise rounded-2xl p-4 ${wide ? "col-span-full" : ""}`}
      style={{ animationDelay: `${delay}ms`, background: "var(--bi-panel)" }}
      aria-label={title}
    >
      <div className="mb-3 flex items-start justify-between gap-2">
        <h4 className="text-[13px] font-semibold leading-snug text-[color:var(--bi-foreground)]">
          {title}
        </h4>
        {badge}
      </div>
      {children}
    </section>
  );
}

const sinal = (f: Fmt, v: number) => `${v > 0 ? "+" : v < 0 ? "−" : ""}${fmtV(f, Math.abs(v))}`;
const ROTULO_MEDIA = {
  mês: "Média mensal",
  trimestre: "Média trimestral",
  ano: "Média anual",
} as const;

type LinhaW = Extract<Widget, { kind: "line" }>;
type KpiW = Extract<Widget, { kind: "kpi" }>;
type DonutW = Extract<Widget, { kind: "donut" }>;

/** Gráfico de linha. Com `passo`: total/média do período (se a medida soma) no canto e Piso/Teto/Amplitude embaixo. */
function LinhaCard({ w, p, delay, H = 210 }: { w: LinhaW; p: Palette; delay: number; H?: number }) {
  const Chart = w.area ? AreaChart : LineChart;
  const resumo = useMemo(() => {
    const s0 = w.series[0];
    if (!w.passo || !s0 || (w.fmt !== "brl" && w.fmt !== "num")) return null;
    const pts = w.data.flatMap((d) => {
      const v = d[s0.key];
      return typeof v === "number" && Number.isFinite(v) ? [{ rotulo: String(d["label"]), v }] : [];
    });
    if (!pts.length) return null;
    const total = w.totalRecorte ?? Math.round(pts.reduce((t, x) => t + x.v, 0) * 100) / 100;
    const piso = pts.reduce((m, x) => (x.v < m.v ? x : m), pts[0]!);
    const teto = pts.reduce((m, x) => (x.v > m.v ? x : m), pts[0]!);
    return {
      total: w.aditiva ? total : null,
      media: w.aditiva ? total / pts.length : null,
      piso,
      teto,
      n: pts.length,
    };
  }, [w]);
  const ponto = (s: LinhaW["series"][number]) => ({
    r: 3,
    strokeWidth: 2,
    stroke: serieColor(p, s.tone, s.dashed),
    fill: "#FFFFFF",
  });
  return (
    <Shell
      title={w.title}
      wide={w.series.length > 1 && w.data.length > 14}
      delay={delay}
      badge={
        resumo?.total != null && resumo.media != null && w.passo ? (
          <div className="flex shrink-0 items-start gap-4 text-right">
            <div>
              <span className="num block text-[12px] font-bold uppercase tracking-wider text-[color:var(--bi-soft-foreground)]">
                Total do período
              </span>
              <span className="num text-[13px] font-extrabold text-[color:var(--bi-cyan)]">
                {fmtV(w.fmt, resumo.total)}
              </span>
            </div>
            <div>
              <span className="num block text-[12px] font-bold uppercase tracking-wider text-[color:var(--bi-soft-foreground)]">
                {ROTULO_MEDIA[w.passo]}
              </span>
              <span className="num text-[13px] font-bold text-white">
                {fmtV(w.fmt, resumo.media)}
              </span>
            </div>
          </div>
        ) : undefined
      }
    >
      <ResponsiveContainer width="100%" height={H}>
        <Chart data={w.data} margin={{ top: 6, right: 18, left: -6, bottom: 0 }}>
          <defs>
            {w.series.map((s) => (
              <linearGradient key={s.key} id={`g-${s.key}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={serieColor(p, s.tone, s.dashed)} stopOpacity={0.32} />
                <stop offset="100%" stopColor={serieColor(p, s.tone, s.dashed)} stopOpacity={0} />
              </linearGradient>
            ))}
          </defs>
          <CartesianGrid
            stroke={p.grid}
            strokeDasharray="2 4"
            strokeOpacity={0.6}
            vertical={false}
          />
          <XAxis dataKey="label" minTickGap={16} {...axis(p)} />
          <YAxis
            {...axis(p)}
            width={62}
            tickFormatter={(v) => fmtAxis(w.fmt, v)}
            domain={w.fmt === "idx" ? ["auto", "auto"] : [0, "auto"]}
          />
          <Tooltip contentStyle={ttStyle} formatter={(v: number) => fmtV(w.fmt, v)} />
          {w.series.length > 1 && (
            <Legend
              iconType="circle"
              wrapperStyle={{ fontSize: 12.5, paddingTop: 6, color: p.fg }}
            />
          )}
          {w.refY != null && <ReferenceLine y={w.refY} stroke={p.sky} strokeDasharray="3 3" />}
          {w.refY == null && resumo?.media != null && (
            <ReferenceLine
              y={resumo.media}
              stroke={p.sky}
              strokeDasharray="4 4"
              strokeOpacity={0.8}
            />
          )}
          {w.series.map((s) =>
            w.area ? (
              <Area
                key={s.key}
                type="monotone"
                dataKey={s.key}
                name={s.name}
                stroke={serieColor(p, s.tone, s.dashed)}
                strokeWidth={2.4}
                fill={`url(#g-${s.key})`}
                activeDot={{ ...ponto(s), r: 5 }}
                strokeDasharray={s.dashed ? "5 4" : undefined}
                dot={w.data.length > 14 ? false : ponto(s)}
              />
            ) : (
              <Line
                key={s.key}
                type="monotone"
                dataKey={s.key}
                name={s.name}
                stroke={serieColor(p, s.tone, s.dashed)}
                strokeWidth={2.4}
                strokeLinecap="round"
                strokeDasharray={s.dashed ? "5 4" : undefined}
                dot={w.data.length > 14 ? false : ponto(s)}
                activeDot={{ ...ponto(s), r: 5 }}
                animationDuration={900}
              />
            ),
          )}
        </Chart>
      </ResponsiveContainer>
      {resumo && resumo.n >= 2 && resumo.teto.v !== resumo.piso.v && (
        <div className="mt-2 grid grid-cols-3 gap-3 border-t border-[color:var(--bi-line)] pt-2.5">
          {(
            [
              ["Piso", resumo.piso.v, "text-white", resumo.piso.rotulo],
              ["Teto", resumo.teto.v, "text-[color:var(--bi-ok)]", resumo.teto.rotulo],
              ["Amplitude", resumo.teto.v - resumo.piso.v, "text-[color:var(--bi-cyan)]", null],
            ] as const
          ).map(([rot, v, cor, mes]) => (
            <div key={rot} className="min-w-0">
              <span className="num block text-[12px] font-bold uppercase tracking-wider text-[color:var(--bi-soft-foreground)]">
                {rot}
                {mes && <span className="ml-1 font-medium normal-case">· {mes}</span>}
              </span>
              <span className={`num text-[12.5px] font-bold ${cor}`}>{fmtV(w.fmt, v)}</span>
            </div>
          ))}
        </div>
      )}
    </Shell>
  );
}

/** Cartão de indicador: rótulo em caixa alta, valor grande, pílula de variação e mini-cartões da base de comparação. */
function KpiCard({ w, delay }: { w: KpiW; delay: number }) {
  const up = (w.delta ?? 0) >= 0;
  const Icone = w.fmt === "brl" ? CircleDollarSign : w.fmt ? Hash : TrendingUp;
  const base =
    w.anterior != null && w.valorNum != null && w.fmt != null
      ? { fmt: w.fmt, anterior: w.anterior, dif: Math.round((w.valorNum - w.anterior) * 100) / 100 }
      : null;
  return (
    <section
      className="glass-card rise flex flex-col justify-between rounded-2xl p-4"
      style={{ animationDelay: `${delay}ms`, background: "var(--bi-panel)" }}
      aria-label={w.title}
    >
      <div>
        <h4 className="num flex items-center gap-1.5 text-[12px] font-bold uppercase tracking-wider text-[color:var(--bi-soft-foreground)]">
          <Icone className="size-4 text-[color:var(--bi-cyan)]" aria-hidden />
          {w.title}
        </h4>
        <div className="num mt-3 text-4xl font-extrabold tracking-tight text-white">{w.value}</div>
        {w.formula ? (
          <p className="mt-1 text-xs text-[color:var(--bi-soft-foreground)]">{w.formula}</p>
        ) : (
          !base &&
          w.sub && <p className="mt-1 text-xs text-[color:var(--bi-soft-foreground)]">{w.sub}</p>
        )}
        {w.delta != null && (
          <div
            className={`mt-3 inline-flex max-w-full flex-wrap items-center gap-x-2 gap-y-0.5 rounded-xl border px-3 py-1.5 text-xs font-semibold ${up ? "border-[color:color-mix(in_oklab,var(--bi-ok)_30%,transparent)] bg-[color:color-mix(in_oklab,var(--bi-ok)_10%,transparent)] text-[color:var(--bi-ok)]" : "border-[color:color-mix(in_oklab,var(--bi-danger)_30%,transparent)] bg-[color:color-mix(in_oklab,var(--bi-danger)_10%,transparent)] text-[color:var(--bi-danger)]"}`}
          >
            {up ? (
              <ArrowUpRight className="size-4 shrink-0" aria-hidden />
            ) : (
              <ArrowDownRight className="size-4 shrink-0" aria-hidden />
            )}
            <span className="num text-sm font-extrabold">{pct(w.delta)}</span>
            {w.deltaLabel && <span className="font-medium opacity-90">{w.deltaLabel}</span>}
          </div>
        )}
      </div>
      {base && (
        <div className="mt-4 grid grid-cols-2 gap-2 border-t border-[color:var(--bi-line)] pt-3">
          <div className="rounded-lg border border-[color:var(--bi-line)] bg-[color:color-mix(in_oklab,var(--bi-background)_50%,transparent)] p-2.5">
            <span className="block text-[12px] font-medium text-[color:var(--bi-soft-foreground)]">
              Média anterior
            </span>
            <span className="num text-[13px] font-bold text-white">
              {fmtV(base.fmt, base.anterior)}
            </span>
          </div>
          <div className="rounded-lg border border-[color:var(--bi-line)] bg-[color:color-mix(in_oklab,var(--bi-background)_50%,transparent)] p-2.5">
            <span className="block text-[12px] font-medium text-[color:var(--bi-soft-foreground)]">
              {base.fmt === "brl" ? "Variação em R$" : "Variação"}
            </span>
            <span
              className={`num text-[13px] font-bold ${base.dif >= 0 ? "text-[color:var(--bi-ok)]" : "text-[color:var(--bi-danger)]"}`}
            >
              {sinal(base.fmt, base.dif)}
            </span>
          </div>
        </div>
      )}
    </section>
  );
}

/** Rosca com o líder no miolo e as barras proporcionais ao lado. */
function DonutCard({ w, p, delay }: { w: DonutW; p: Palette; delay: number }) {
  const [ativo, setAtivo] = useState<number | null>(null);
  const cols = [p.cyan, p.sky, p.steel, p.ok, p.amber, p.teal, p.violet, p.muted];
  const fmt = w.fmt ?? "brl";
  const total = w.data.reduce((t, x) => t + x.value, 0);
  const lider = w.data[0];
  const parte = (v: number) => (total ? (v / total) * 100 : 0);
  return (
    <Shell
      title={w.title}
      wide
      delay={delay}
      badge={
        <div className="shrink-0 text-right">
          <span className="num block text-[12px] font-bold uppercase tracking-wider text-[color:var(--bi-soft-foreground)]">
            Total
          </span>
          <span className="num text-[13px] font-extrabold text-[color:var(--bi-cyan)]">
            {fmtV(fmt, total)}
          </span>
        </div>
      }
    >
      <div className="grid grid-cols-1 items-center gap-4 @min-[760px]:grid-cols-[210px_minmax(0,1fr)]">
        <div className="relative mx-auto h-[200px] w-full max-w-[220px]">
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie
                data={w.data}
                dataKey="value"
                nameKey="name"
                innerRadius={58}
                outerRadius={86}
                paddingAngle={2}
                stroke="none"
                onMouseEnter={(_, i) => setAtivo(i)}
                onMouseLeave={() => setAtivo(null)}
              >
                {w.data.map((_, i) => (
                  <Cell
                    key={i}
                    fill={cols[i % cols.length]}
                    fillOpacity={ativo == null || ativo === i ? 1 : 0.45}
                  />
                ))}
              </Pie>
              <Tooltip contentStyle={ttStyle} formatter={(v: number) => fmtV(fmt, v)} />
            </PieChart>
          </ResponsiveContainer>
          {lider && (
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
              <span className="num text-[12px] font-bold uppercase tracking-wider text-[color:var(--bi-soft-foreground)]">
                Líder
              </span>
              <span
                className="max-w-[96px] px-1 text-center text-[12px] font-extrabold leading-tight text-white"
                title={lider.name}
              >
                {nomeCurto(lider.name)}
              </span>
              <span className="num text-[15px] font-extrabold text-[color:var(--bi-cyan)]">
                {pct(parte(lider.value), false)}
              </span>
            </div>
          )}
        </div>
        <ul className="grid gap-1.5">
          {w.data.map((x, i) => (
            <li
              key={x.name}
              onMouseEnter={() => setAtivo(i)}
              onMouseLeave={() => setAtivo(null)}
              className={`rounded-lg border px-2.5 py-1.5 transition-colors ${ativo === i ? "border-[color:color-mix(in_oklab,var(--bi-primary)_50%,transparent)] bg-[color:var(--bi-card-active)]" : "border-transparent bg-[color:color-mix(in_oklab,var(--bi-background)_40%,transparent)]"}`}
            >
              <div className="flex items-center justify-between gap-3 text-xs">
                <span className="flex min-w-0 items-center gap-2">
                  <span
                    className="size-2.5 shrink-0 rounded-full"
                    style={{ background: cols[i % cols.length] }}
                  />
                  <span className="truncate font-semibold" title={x.name}>
                    {x.name}
                  </span>
                </span>
                <span className="flex shrink-0 items-center gap-3">
                  <span className="num text-[12px] text-[color:var(--bi-muted-foreground)]">
                    {fmtV(fmt, x.value)}
                  </span>
                  <span className="num w-[52px] text-right font-extrabold text-white">
                    {pct(parte(x.value), false)}
                  </span>
                </span>
              </div>
              <div className="mt-1 h-1 overflow-hidden rounded-full bg-[color:var(--bi-muted)]">
                <div
                  className="h-full rounded-full"
                  style={{ width: `${parte(x.value)}%`, background: cols[i % cols.length] }}
                />
              </div>
            </li>
          ))}
        </ul>
      </div>
    </Shell>
  );
}

const W = memo(function W({
  w,
  p,
  delay,
  auditado,
  auditoriaTitulo,
}: {
  w: Widget;
  p: Palette;
  delay: number;
  auditado?: boolean;
  auditoriaTitulo?: string;
}) {
  const H = 210;
  switch (w.kind) {
    case "table":
      return (
        <Shell title={w.title} wide delay={delay}>
          <div className="overflow-x-auto rounded-xl border border-[color:var(--bi-line)]">
            <table className="w-full text-[12.5px]">
              <thead>
                <tr className="num border-b border-[color:var(--bi-line)] bg-[color:color-mix(in_oklab,var(--bi-card-active)_60%,transparent)] text-left text-[12px] font-bold uppercase tracking-wider text-[color:var(--bi-soft-foreground)]">
                  {w.cols.map((c) => (
                    <th key={c.label} className={`px-3 py-2 ${c.num ? "text-right" : ""}`}>
                      {c.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {w.rows.map((r, i) => (
                  <tr
                    key={i}
                    className="border-b border-[color:color-mix(in_oklab,var(--bi-line)_60%,transparent)] transition-colors hover:bg-[color:color-mix(in_oklab,var(--bi-card-active)_40%,transparent)]"
                  >
                    {r.map((cell, j) => {
                      const v = typeof cell === "string" ? cell : cell.v;
                      const tone = typeof cell === "string" ? undefined : cell.tone;
                      return (
                        <td
                          key={j}
                          className={`px-3 py-1.5 ${w.cols[j]?.num ? "num text-right font-semibold" : "font-medium"} ${tone === "danger" ? "text-[color:var(--bi-danger)]" : tone === "ok" ? "text-[color:var(--bi-ok)]" : ""}`}
                        >
                          {v}
                        </td>
                      );
                    })}
                  </tr>
                ))}
                {w.total && (
                  <tr className="border-t-2 border-[color:color-mix(in_oklab,var(--bi-primary)_40%,transparent)] bg-[color:color-mix(in_oklab,var(--bi-primary)_10%,transparent)] font-bold">
                    {w.total.map((v, j) => (
                      <td
                        key={j}
                        className={`px-3 py-2 ${w.cols[j]?.num ? "num text-right text-[color:var(--bi-cyan)]" : "text-white"}`}
                      >
                        {v}
                      </td>
                    ))}
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          {(w.footnote || auditado) && (
            <div className="mt-2 flex items-start justify-between gap-3 text-[12px] text-[color:var(--bi-soft-foreground)]">
              <span>{w.footnote}</span>
              {auditado && (
                <span
                  className="inline-flex shrink-0 items-center gap-1 font-bold text-[color:var(--bi-ok)]"
                  title={auditoriaTitulo}
                >
                  <BadgeCheck className="size-3.5" aria-hidden />
                  Auditado
                </span>
              )}
            </div>
          )}
        </Shell>
      );
    case "line":
      return <LinhaCard w={w} p={p} delay={delay} H={w.passo ? 190 : H} />;
    case "bar": {
      const h = w.horizontal ? Math.max(H, w.data.length * 24 + 20) : H;
      return (
        <Shell title={w.title} wide={w.wide} delay={delay}>
          <ResponsiveContainer width="100%" height={h}>
            <BarChart
              data={w.data}
              layout={w.horizontal ? "vertical" : "horizontal"}
              margin={{ top: 4, right: 10, left: w.horizontal ? 4 : -6, bottom: 0 }}
            >
              <defs>
                {barColors(p).map((c, i) => (
                  <linearGradient
                    key={i}
                    id={`bg${w.horizontal ? "h" : "v"}-${i}`}
                    x1="0"
                    y1="0"
                    x2={w.horizontal ? "1" : "0"}
                    y2={w.horizontal ? "0" : "1"}
                  >
                    <stop offset="0%" stopColor={c} stopOpacity={w.horizontal ? 0.55 : 1} />
                    <stop offset="100%" stopColor={c} stopOpacity={w.horizontal ? 1 : 0.55} />
                  </linearGradient>
                ))}
                {(["ok", "danger"] as const).map((t) => (
                  <linearGradient
                    key={t}
                    id={`bs${w.horizontal ? "h" : "v"}-${t}`}
                    x1="0"
                    y1="0"
                    x2={w.horizontal ? "1" : "0"}
                    y2={w.horizontal ? "0" : "1"}
                  >
                    <stop offset="0%" stopColor={p[t]} stopOpacity={0.95} />
                    <stop offset="100%" stopColor={p[t]} stopOpacity={0.6} />
                  </linearGradient>
                ))}
              </defs>
              <CartesianGrid
                stroke={p.grid}
                strokeDasharray="2 4"
                strokeOpacity={0.6}
                horizontal={!w.horizontal}
                vertical={!!w.horizontal}
              />
              {w.horizontal && (
                <XAxis type="number" {...axis(p)} tickFormatter={(v) => fmtAxis(w.fmt, v)} />
              )}
              {w.horizontal && (
                <YAxis
                  type="category"
                  dataKey="label"
                  {...axis(p)}
                  width={120}
                  tick={{ fill: p.fg, fontSize: 12 }}
                  tickFormatter={(v: string) => (v.length > 19 ? `${v.slice(0, 18)}…` : v)}
                />
              )}
              {!w.horizontal && <XAxis dataKey="label" minTickGap={16} {...axis(p)} />}
              {!w.horizontal && (
                <YAxis {...axis(p)} width={62} tickFormatter={(v) => fmtAxis(w.fmt, v)} />
              )}
              <Tooltip
                contentStyle={ttStyle}
                cursor={{ fill: "oklch(1 0 0 / .04)" }}
                formatter={(v: number) => fmtV(w.fmt, v)}
              />
              {w.series.length > 1 && (
                <Legend
                  iconType="circle"
                  wrapperStyle={{ fontSize: 12.5, paddingTop: 6, color: p.fg }}
                />
              )}
              {w.signed && (
                <ReferenceLine {...(w.horizontal ? { x: 0 } : { y: 0 })} stroke={p.fg} />
              )}
              {w.series.map((s, si) => (
                <Bar
                  key={s.key}
                  dataKey={s.key}
                  name={s.name}
                  stackId={w.stacked ? "pilha" : undefined}
                  fill={serieColor(p, s.tone, s.dashed)}
                  radius={w.stacked ? 0 : w.horizontal ? [0, 6, 6, 0] : [6, 6, 0, 0]}
                  maxBarSize={28}
                  stroke="oklch(1 0 0 / .08)"
                  strokeWidth={1}
                  animationDuration={800}
                >
                  {w.signed
                    ? w.data.map((d, i) => (
                        <Cell
                          key={i}
                          fill={
                            (d[s.key] as number) < 0
                              ? `url(#bs${w.horizontal ? "h" : "v"}-danger)`
                              : `url(#bs${w.horizontal ? "h" : "v"}-ok)`
                          }
                        />
                      ))
                    : w.series.length === 1 &&
                      w.data.map((_, i) => (
                        <Cell
                          key={i}
                          // Ranking: o 1º lugar em terracota; o pódio restante em azul céu; o resto em ardósia.
                          fill={`url(#bg${w.horizontal ? "h" : "v"}-${w.horizontal ? (i === 0 ? 0 : i < 3 ? 1 : 5) : (si + i) % 6})`}
                        />
                      ))}
                </Bar>
              ))}
            </BarChart>
          </ResponsiveContainer>
        </Shell>
      );
    }
    case "kpi":
      return <KpiCard w={w} delay={delay} />;
    case "kpis":
      return (
        <Shell title={w.title} delay={delay}>
          <div className="grid gap-2">
            {w.items.map((it) => (
              <div key={it.label} className="rounded-xl border border-[color:var(--bi-line)] p-3">
                <div className="text-[12px] uppercase tracking-wider" style={{ color: p[it.tone] }}>
                  {it.label}
                </div>
                <div className="num text-lg font-bold text-white">{it.value}</div>
                {it.sub && (
                  <div className="text-xs text-[color:var(--bi-muted-foreground)]">{it.sub}</div>
                )}
              </div>
            ))}
          </div>
        </Shell>
      );
    case "donut":
      return <DonutCard w={w} p={p} delay={delay} />;
    case "pareto":
      return (
        <Shell title={w.title} wide delay={delay}>
          <ResponsiveContainer width="100%" height={220}>
            <ComposedChart data={w.data} margin={{ top: 6, right: 4, left: -6, bottom: 0 }}>
              <CartesianGrid stroke={p.grid} vertical={false} />
              <XAxis dataKey="name" {...axis(p)} tick={false} />
              <YAxis
                yAxisId="l"
                {...axis(p)}
                width={62}
                tickFormatter={(v) => fmtAxis(w.fmt ?? "brl", v)}
              />
              <YAxis
                yAxisId="r"
                orientation="right"
                {...axis(p)}
                width={36}
                domain={[0, 100]}
                tickFormatter={(v) => `${v}%`}
              />
              <Tooltip
                contentStyle={ttStyle}
                formatter={(v: number, n: string) =>
                  n === "Acumulado" ? `${v.toFixed(1).replace(".", ",")}%` : fmtV(w.fmt ?? "brl", v)
                }
              />
              <ReferenceLine yAxisId="r" y={80} stroke={p.amber} strokeDasharray="4 4" />
              <Bar yAxisId="l" dataKey="value" name="Valor" radius={3}>
                {w.data.map((d, i) => (
                  <Cell
                    key={i}
                    fill={i === 0 ? p.cyan : d.cls === "A" ? p.sky : p.steel}
                    fillOpacity={i === 0 || d.cls === "A" ? 1 : d.cls === "B" ? 0.8 : 0.55}
                  />
                ))}
              </Bar>
              <Line
                yAxisId="r"
                dataKey="cum"
                name="Acumulado"
                stroke={p.teal}
                strokeWidth={2}
                dot={false}
              />
            </ComposedChart>
          </ResponsiveContainer>
        </Shell>
      );
    case "scatter":
      return (
        <Shell title={w.title} wide delay={delay}>
          <ResponsiveContainer width="100%" height={210}>
            <ScatterChart margin={{ top: 6, right: 10, left: -6, bottom: 0 }}>
              <CartesianGrid stroke={p.grid} />
              <XAxis
                type="number"
                dataKey="x"
                name={w.xLabel}
                {...axis(p)}
                tickFormatter={(v) => fmtAxis("brl", v)}
              />
              <YAxis
                type="number"
                dataKey="y"
                name={w.yLabel}
                {...axis(p)}
                width={44}
                tickFormatter={(v) => `${v}%`}
              />
              <ZAxis range={[40, 40]} />
              <ReferenceLine y={0} stroke={p.fg} />
              <ReferenceLine y={-10} stroke={p.danger} strokeDasharray="4 4" />
              <Tooltip
                contentStyle={ttStyle}
                content={({ payload }) =>
                  payload?.[0] ? (
                    <div style={ttStyle} className="px-2 py-1">
                      <b>{(payload[0].payload as { name: string }).name}</b>
                      <br />
                      {brl(payload[0].payload.x)} • {pct(payload[0].payload.y)}
                    </div>
                  ) : null
                }
              />
              <Scatter data={w.data}>
                {w.data.map((d, i) => (
                  <Cell key={i} fill={d.y < -10 ? p.danger : p.cyan} />
                ))}
              </Scatter>
            </ScatterChart>
          </ResponsiveContainer>
        </Shell>
      );
    case "heatmap": {
      const max = Math.max(...w.values.flat(), 1);
      return (
        <Shell title={w.title} wide delay={delay}>
          <div className="overflow-x-auto">
            <table className="w-full border-separate border-spacing-[3px] text-[12px]">
              <thead>
                <tr>
                  <th />
                  {w.cols.map((c) => (
                    <th key={c} className="num font-normal text-[color:var(--bi-muted-foreground)]">
                      {c}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {w.rows.map((r, i) => (
                  <tr key={r}>
                    <th className="max-w-[150px] truncate pr-2 text-left font-normal text-[color:var(--bi-muted-foreground)]">
                      {r}
                    </th>
                    {w.values[i].map((v, j) => (
                      <td
                        key={j}
                        title={`${r} • ${w.cols[j]}: ${brl(v)}`}
                        className="h-6 rounded-[4px]"
                        style={{
                          background: v
                            ? `color-mix(in oklab, var(--bi-cyan) ${Math.round(12 + (v / max) * 88)}%, transparent)`
                            : "var(--bi-glass)",
                        }}
                      />
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Shell>
      );
    }
    case "gauges":
      return (
        <Shell title={w.title} delay={delay}>
          <ul className="grid gap-2.5">
            {w.items.map((g) => (
              <li key={g.label}>
                <div className="flex justify-between text-xs">
                  <span>{g.label}</span>
                  <span
                    className={`num ${g.pct >= 100 ? "text-[color:var(--bi-ok)]" : g.pct >= 85 ? "text-[color:var(--bi-amber)]" : "text-[color:var(--bi-danger)]"}`}
                  >
                    {pct(g.pct, false)}
                  </span>
                </div>
                <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-[color:var(--bi-muted)]">
                  <div
                    className={`h-full rounded-full ${g.pct >= 100 ? "bg-[color:var(--bi-ok)]" : g.pct >= 85 ? "bg-[color:var(--bi-amber)]" : "bg-[color:var(--bi-danger)]"}`}
                    style={{ width: `${Math.min(100, g.pct)}%` }}
                  />
                </div>
                <div className="num mt-0.5 text-[12px] text-[color:var(--bi-muted-foreground)]">
                  {g.sub}
                </div>
              </li>
            ))}
          </ul>
        </Shell>
      );
    case "radar":
      return (
        <Shell title={w.title} delay={delay}>
          <ResponsiveContainer width="100%" height={H + 20}>
            <RadarChart data={w.data} outerRadius={78}>
              <PolarGrid stroke={p.grid} />
              <PolarAngleAxis dataKey="label" tick={{ fill: p.fg, fontSize: 12 }} />
              <Tooltip contentStyle={ttStyle} formatter={(v: number) => brl(v)} />
              <Radar
                dataKey="value"
                name="Média"
                stroke={p.teal}
                fill={p.teal}
                fillOpacity={0.25}
              />
            </RadarChart>
          </ResponsiveContainer>
        </Shell>
      );
    case "list":
      return (
        <Shell
          title={w.title}
          delay={delay}
          badge={
            w.badge && (
              <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[color:color-mix(in_oklab,var(--bi-orange)_40%,transparent)] bg-[color:color-mix(in_oklab,var(--bi-orange)_10%,transparent)] px-2 py-0.5 text-[12px] font-semibold uppercase tracking-wide text-[color:var(--bi-orange)]">
                <Globe2 className="size-3" />
                {w.badge}
              </span>
            )
          }
        >
          <ul className="grid gap-2">
            {w.items.map((it) => (
              <li
                key={it.title}
                className="flex items-start gap-3 rounded-xl border border-[color:var(--bi-line)] p-2.5"
              >
                <span
                  className="mt-1.5 size-2 shrink-0 rounded-full"
                  style={{ background: p[it.tone] }}
                />
                <div className="min-w-0 flex-1">
                  <div className="text-[12.5px] font-medium">{it.title}</div>
                  <div className="text-[12px] text-[color:var(--bi-muted-foreground)]">
                    {it.sub}
                  </div>
                </div>
                {it.right && (
                  <span className="num shrink-0 text-xs" style={{ color: p[it.tone] }}>
                    {it.right}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </Shell>
      );
    case "movimento":
      // O desenho do ranking de variação é da casca Canvas; este painel antigo mostra só a lista em texto.
      return (
        <Shell title={w.title} delay={delay}>
          <ul className="grid gap-1.5 text-[12.5px]">
            {w.linhas.map((l) => (
              <li key={l.nome} className="flex justify-between gap-3">
                <span>{l.nome}</span>
                <span className="num" style={{ color: p[l.tom] }}>
                  {l.variacao == null ? "sem base de comparação" : pct(l.variacao)}
                </span>
              </li>
            ))}
          </ul>
        </Shell>
      );
    case "waterfall":
      // O desenho da ponte é da casca Canvas; este painel antigo mostra só a lista em texto.
      return (
        <Shell title={w.title} delay={delay}>
          <ul className="grid gap-1.5 text-[12.5px]">
            {w.passos.map((x) => (
              <li key={x.rotulo} className="flex justify-between gap-3">
                <span>{x.rotulo}</span>
                <span className="num" style={{ color: p[x.tom] }}>
                  {brlShort(x.valor)}
                </span>
              </li>
            ))}
          </ul>
        </Shell>
      );
    case "decision":
      return (
        <Shell
          title={w.title}
          wide
          delay={delay}
          badge={<Scale className="size-4 text-[color:var(--bi-amber)]" aria-hidden />}
        >
          <p className="mb-3 text-[13px] text-[color:var(--bi-muted-foreground)]">{w.text}</p>
          <div className="grid grid-cols-3 gap-2">
            {w.items.map((it) => (
              <div
                key={it.label}
                className="rounded-xl border border-[color:color-mix(in_oklab,var(--bi-amber)_25%,transparent)] bg-[color:color-mix(in_oklab,var(--bi-amber)_5%,transparent)] p-3"
              >
                <div className="text-[12px] uppercase tracking-wider text-[color:var(--bi-amber)]">
                  {it.label}
                </div>
                <div className="num mt-1 text-lg font-semibold">{it.value}</div>
                {it.sub && (
                  <div className="mt-1 text-[12px] text-[color:var(--bi-muted-foreground)]">
                    {it.sub}
                  </div>
                )}
              </div>
            ))}
          </div>
          <button
            data-ask={w.button}
            className="mt-4 inline-flex items-center gap-2 rounded-xl bg-[color:color-mix(in_oklab,var(--bi-amber)_15%,transparent)] px-4 py-2 text-sm font-semibold text-[color:var(--bi-amber)] transition-transform hover:-translate-y-px"
          >
            <FileText className="size-4" />
            {w.button}
          </button>
        </Shell>
      );
    case "rule":
      return (
        <Shell
          title={`Regra ${w.id} — ${w.title}`}
          delay={delay}
          badge={<ShieldAlert className="size-4 text-[color:var(--bi-cyan)]" aria-hidden />}
        >
          <p className="text-[13px] leading-relaxed text-[color:var(--bi-muted-foreground)]">
            {w.text}
          </p>
        </Shell>
      );
    case "summary":
      return (
        <Shell title={w.title} wide delay={delay}>
          <dl className="grid grid-cols-3 gap-2">
            {w.lines.map((l) => (
              <div key={l.label} className="rounded-xl border border-[color:var(--bi-line)] p-2.5">
                <dt className="text-[12px] text-[color:var(--bi-muted-foreground)]">{l.label}</dt>
                <dd className="num font-semibold">{l.value}</dd>
              </div>
            ))}
          </dl>
          <ul className="mt-3 list-disc space-y-1 pl-5 text-[12.5px] text-[color:var(--bi-muted-foreground)]">
            {w.bullets.map((b) => (
              <li key={b}>{b}</li>
            ))}
          </ul>
        </Shell>
      );
    case "clientes_sem_comprar":
      return null;
  }
});

export default function WidgetGrid({
  widgets,
  auditado,
  auditoriaTitulo,
}: {
  widgets: Widget[];
  /** Conferência real aprovada para esta resposta (calculada fora; nunca fixa). */
  auditado?: boolean;
  auditoriaTitulo?: string;
}) {
  const p = usePalette();
  if (!widgets.length) return null;
  // Série no tempo + indicador: lado a lado (o indicador logo depois do gráfico).
  const li = widgets.findIndex((w) => w.kind === "line" && !!w.passo);
  const ki = widgets.findIndex((w) => w.kind === "kpi");
  const ordem =
    li >= 0 && ki >= 0
      ? widgets.flatMap((w, i) => (i === ki ? [] : i === li ? [w, widgets[ki]!] : [w]))
      : widgets;
  return (
    <div className="grid items-stretch gap-3 [grid-template-columns:repeat(auto-fit,minmax(min(100%,420px),1fr))]">
      {ordem.map((w, i) => (
        <W
          key={i}
          w={w}
          p={p}
          delay={i * 90}
          {...(auditado ? { auditado, auditoriaTitulo } : {})}
        />
      ))}
    </div>
  );
}

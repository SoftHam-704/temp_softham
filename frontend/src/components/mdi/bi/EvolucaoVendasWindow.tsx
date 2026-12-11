import * as React from "react";
import { Boxes, DollarSign, FileText, Wallet, Target } from "lucide-react";
import { useAuthStore, podeUsarBi } from "@/stores/useAuthStore";
import { num, money } from "../CrmWindow";
import { moneyCompact } from "./radarVendasShared";
import {
  useDesempenhoHome,
  useEvolucaoVendasHome,
  useEvolucaoDiariaHome,
  PeriodoHomeProvider,
  PeriodoFilter,
  usePeriodoHome,
  CorridaMesChart,
  BiLockedCard,
  useElementSize,
  idxFromClientX,
  mesLabel,
  mesNomeCompleto,
  fmtDeltaPct,
  type EvolucaoVendasHome,
} from "./homeVitaisShared";
import { BiRaiz } from "./BiRaiz";
import { ChaveDeMetrica } from "./painel/canvas/components/ChaveDeMetrica";
import { SeloDeMetrica } from "./painel/canvas/components/SeloDeMetrica";
import { useMetrica } from "./painel/canvas/metrica";
import type { Metrica } from "./painel/rotinas/tipos";
import {
  FORMATO_DA_METRICA,
  colunasDoMes,
  segundoCartao,
  selosDaEvolucao,
  vendasDoPeriodo,
  type SeloDaJanela,
} from "./metricaDasJanelas";
import { superficiesDaEvolucao } from "./superficiesJanelas";
import { FUNDO_DO_CARTAO } from "./painel/canvas/superficieContexto";
import type { Superficie } from "./painel/canvas/superficies";

/* ============================================================
   EvolucaoVendasWindow — a janela "Evolução das vendas" NO NÍVEL DO APP
   (Hamilton, 2026-07-06, 2ª rodada: "o botão Ver evolução abre um gráfico
   muito básico, não está no nível do nosso app"). Substitui o mock
   `ComissaoWindow` (windows.tsx, dados 100% fabricados) — a key MDI
   registrada continua "comissao" (legado; ver comentário no MdiHost.tsx),
   o título já era "Evolução das vendas".

   Estrutura: seletor de período PRÓPRIO da janela (pílulas ano+mês,
   independente da home — ver nota abaixo), faixa de 3-4 KPIs do período
   (useDesempenhoHome), o gráfico mensal GRANDE (12 meses × ano anterior) e,
   embaixo, a MESMA Corrida do Mês/Ano do card 02 do home (CorridaMesChart,
   reusada — regra da casa, 2ª ocorrência não duplica). Dado 100% real
   (mesmos endpoints /bi/home/*); gate podeUsarBi; "vendas", nunca
   "comissão" em qualquer texto.

   PERÍODO INDEPENDENTE DA HOME (reuso sem quebrar nada): `PeriodoHomeProvider`
   é só um React Context comum — pode ser instanciado de novo aqui, criando
   um 2º contexto isolado (estado local desta janela) sem tocar no Provider
   que already envolve o Cockpit. As queries de dado (React Query) continuam
   com cache GLOBAL por chave (["bi","home",...]) — trocar o período aqui não
   refaz fetch se a home já tiver o mesmo ano/mês em cache, e vice-versa;
   troca a SELEÇÃO (pílula marcada) é 100% local de cada instância.
   ============================================================ */

export function EvolucaoVendasWindow() {
  const user = useAuthStore((s) => s.user);

  if (!podeUsarBi(user)) {
    return (
      <BiRaiz>
        <div className="flex h-full flex-col bg-bi-frame p-5 text-bi-foreground">
          <WindowEyebrow />
          <div className="mt-4 flex-1">
            <BiLockedCard
              icon={DollarSign}
              title="Evolução das vendas"
              desc="Ritmo mês a mês comparado com o ano passado, mais a corrida do período selecionado dia a dia — tudo numa janela dedicada."
            />
          </div>
        </div>
      </BiRaiz>
    );
  }

  return (
    <PeriodoHomeProvider enabled>
      <BiRaiz>
        <EvolucaoVendasWindowReal />
      </BiRaiz>
    </PeriodoHomeProvider>
  );
}

function WindowEyebrow() {
  return (
    <div className="flex items-center gap-1.5 font-mono text-[12px] font-semibold uppercase tracking-[0.18em] text-bi-muted">
      <span className="h-1 w-1 rounded-full bg-sh-red" aria-hidden />
      BI
    </div>
  );
}

function EvolucaoVendasWindowReal() {
  const { ano, mes } = usePeriodoHome();
  const { metrica } = useMetrica();
  const formato = FORMATO_DA_METRICA[metrica];
  const selos = selosDaEvolucao(metrica);
  const ehAno = mes == null;

  const desempenho = useDesempenhoHome(true);
  const anual = useEvolucaoVendasHome(true);
  const diaria = useEvolucaoDiariaHome(true);

  const data = desempenho.data;
  const unidade = data?.periodo?.tipo === "ano" ? "ano" : "mês";

  // A corrida vem PRONTA do servidor (série e frase, por métrica — 20/11/2026: "a tela nunca calcula"): o grão
  // diário quando um mês está selecionado (evolucao-diaria), o mensal em "Ano todo" (evolucao-vendas — o endpoint
  // diário nunca aceita "ano todo"). A tela só escolhe a métrica que o seletor marcou.
  const corrida = ehAno ? anual.data?.corrida[metrica] : diaria.data?.corrida[metrica];
  const serieCorrida = corrida?.serie ?? null;
  const serieLoading = ehAno ? anual.isLoading : diaria.isLoading;
  const insight = corrida?.insight ?? null;
  // "Vendas" na métrica escolhida; o delta é o do servidor (mesma coluna). Ticket e Meta seguem só em R$ (selo).
  const vendas = data ? vendasDoPeriodo(data, metrica) : null;
  const segundo = data ? segundoCartao(data, metrica) : null;

  // Hairline da meta MENSAL MÉDIA no gráfico anual — só honesta quando "Ano todo" está selecionado; o servidor já manda
  // a meta do ano ÷ 12 (`meta_media_mensal`). Com um mês selecionado não há linha uniforme (seria inventar sazonalidade).
  const metaMensalMedia =
    ehAno && metrica === "valores" ? (anual.data?.meta_media_mensal ?? null) : null;

  /* Superfície de cada cartão, pelo sinal que a própria janela já decide (deltas do servidor; tom da meta). */
  const sup = React.useMemo(
    () =>
      superficiesDaEvolucao({
        deltaVendas: vendas ? vendas.delta : null,
        deltaPedidos: segundo ? segundo.delta : null,
        deltaTicket: data ? num(data.ticket_medio.delta_pct) : null,
        metaPct: data?.meta ? num(data.meta.pct) : null,
      }),
    [data, vendas?.delta, segundo?.delta],
  );

  return (
    <div className="relative flex h-full min-h-0 flex-col bg-bi-frame text-bi-foreground">
      <div className="shrink-0 border-b border-bi-border bg-bi-panel px-5 pb-4 pt-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <WindowEyebrow />
            <h1 className="text-display mt-0.5 text-[25px] leading-tight text-bi-foreground">
              Evolução das vendas
            </h1>
            <p className="mt-0.5 text-[12.5px] text-bi-muted">
              Mês a mês contra o ano passado — e a corrida do período selecionado, dia a dia.
            </p>
          </div>
          <div className="flex items-start gap-3">
            <ChaveDeMetrica />
            <PeriodoFilter />
          </div>
        </div>

        {/* Faixa de KPIs — teto de 4, cada um do período selecionado
            (useDesempenhoHome, mesma fonte da Greeting/card 02 do home). */}
        <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          {!data || desempenho.isLoading ? (
            <>
              <KpiSkeleton />
              <KpiSkeleton />
              <KpiSkeleton />
              <KpiSkeleton />
            </>
          ) : (
            <>
              <KpiTile
                icon={metrica === "valores" ? DollarSign : metrica === "pecas" ? Boxes : FileText}
                tone="iris"
                superficie={sup.vendas}
                label={
                  metrica === "valores"
                    ? `Vendas no ${unidade}`
                    : `${metrica === "pecas" ? "Peças" : "Pedidos"} no ${unidade}`
                }
                value={
                  metrica === "valores"
                    ? moneyCompact(vendas!.valor)
                    : formato.completo(vendas!.valor)
                }
                delta={fmtDeltaPct(vendas!.delta)}
                up={vendas!.delta >= 0}
              />
              <KpiTile
                icon={segundo!.metrica === "valores" ? DollarSign : FileText}
                tone="iris"
                superficie={sup.pedidos}
                label={
                  segundo!.metrica === "valores" ? `Vendas no ${unidade}` : `Pedidos no ${unidade}`
                }
                value={
                  segundo!.metrica === "valores"
                    ? moneyCompact(segundo!.valor)
                    : formato.completo(segundo!.valor)
                }
                delta={fmtDeltaPct(segundo!.delta)}
                up={segundo!.delta >= 0}
                selo={selos.pedidos}
              />
              <KpiTile
                icon={Wallet}
                tone="iris"
                superficie={sup.ticket}
                label="Ticket médio"
                value={money(num(data.ticket_medio.valor))}
                delta={fmtDeltaPct(data.ticket_medio.delta_pct)}
                up={data.ticket_medio.delta_pct >= 0}
                selo={selos.ticket}
              />
              {data.meta && (
                <KpiTile
                  icon={Target}
                  tone={data.meta.pct >= 100 ? "iris" : "attention"}
                  superficie={sup.meta}
                  label={`Meta do ${unidade}`}
                  value={`${Math.round(data.meta.pct)}%`}
                  sub={`${moneyCompact(data.meta.realizado)} de ${moneyCompact(data.meta.alvo)}`}
                  selo={selos.meta}
                />
              )}
            </>
          )}
        </div>
      </div>

      <div className="no-scrollbar min-h-0 flex-1 space-y-5 overflow-y-auto px-5 py-5">
        <section
          data-superficie={sup["evolucao-mensal"]}
          style={{ background: FUNDO_DO_CARTAO }}
          className="rounded-lg border border-bi-border p-4"
        >
          <SectionTitle
            title="Evolução mensal"
            hint={`${ano} × ${ano - 1} · ${formato.unidade}`}
            selo={selos["evolucao-mensal"]}
          />
          <EvolucaoAnualChart
            meses={anual.data?.meses ?? []}
            loading={anual.isLoading}
            ano={ano}
            mesSelecionado={mes}
            metaMensalMedia={metaMensalMedia}
            metrica={metrica}
          />
        </section>

        <section
          data-superficie={sup.corrida}
          style={{ background: FUNDO_DO_CARTAO }}
          className="rounded-lg border border-bi-border p-4"
        >
          <SectionTitle
            title={ehAno ? "Corrida do ano" : "Corrida do mês"}
            hint={
              serieCorrida
                ? `${serieCorrida.labelAtual} × ${serieCorrida.labelAnterior}`
                : undefined
            }
            selo={selos.corrida}
          />
          <CorridaMesChart
            serie={serieCorrida}
            insight={insight}
            loading={serieLoading}
            formato={formato}
          />
        </section>
      </div>
    </div>
  );
}

/* ============================================================
   EvolucaoAnualChart — o gráfico GRANDE dos 12 meses do ano × ano anterior,
   o dobro de refinamento do mini gráfico "Evolução das vendas" do home
   (routes/index.tsx ChartCardReal): eixo Y com 4 gridlines rotuladas
   (moneyCompact), eixo X com os 12 meses (o selecionado em destaque, mesma
   convenção do ChartCardReal), hover/tooltip por mês (mesma geometria de
   `useElementSize`/`idxFromClientX` da Corrida do Mês — 2ª ocorrência,
   mora aqui em vez de duplicar a lógica dentro do componente). Hairline da
   meta MENSAL MÉDIA só quando `metaMensalMedia` vier honesta (ver comentário no
   chamador). Eixo sempre no zero (veto da planta).
   ============================================================ */
function EvolucaoAnualChart({
  meses,
  loading,
  ano,
  mesSelecionado,
  metaMensalMedia,
  metrica = "valores",
}: {
  meses: EvolucaoVendasHome["meses"];
  loading: boolean;
  ano: number;
  mesSelecionado: number | null;
  /** A meta média mensal (meta do ano ÷ 12), pronta do servidor; `null` = sem linha. */
  metaMensalMedia: number | null;
  /** A coluna que o seletor Métricas escolheu (J2); o padrão é R$ e fica como sempre foi. */
  metrica?: Metrica;
}) {
  const formato = FORMATO_DA_METRICA[metrica];
  const [wrapRef, { w: W, h: H }] = useElementSize<HTMLDivElement>();
  const [hoverIdx, setHoverIdx] = React.useState<number | null>(null);

  if (loading) {
    return <div className="mt-3 h-64 animate-pulse rounded-md bg-bi-glass" aria-hidden />;
  }
  if (meses.length === 0) {
    return (
      <div className="mt-3 flex h-64 items-center justify-center rounded-md border border-bi-line bg-bi-glass text-[12px] text-bi-muted">
        Sem histórico suficiente ainda.
      </div>
    );
  }

  const ready = W > 0 && H > 0;
  const padL = 74,
    padR = 16,
    padT = 18,
    padB = 28;

  // Mesmo cuidado do ChartCardReal (routes/index.tsx): meses FUTUROS do ano
  // em curso vêm zerados — corta o "atual" no último com dado real pra não
  // sugerir queda no que ainda não aconteceu.
  let ultimoComDado = -1;
  for (let i = meses.length - 1; i >= 0; i--) {
    if (colunasDoMes(meses[i], metrica).atual > 0) {
      ultimoComDado = i;
      break;
    }
  }
  if (ultimoComDado < 0) ultimoComDado = meses.length - 1;
  const destaqueIdx =
    mesSelecionado != null && mesSelecionado - 1 <= ultimoComDado
      ? mesSelecionado - 1
      : ultimoComDado;

  const maxVal = Math.max(
    ...meses.map((m) => colunasDoMes(m, metrica).atual),
    ...meses.map((m) => colunasDoMes(m, metrica).anterior),
    metaMensalMedia ?? 0,
    1,
  );
  // scaleX recebe o NÚMERO DO MÊS (1-based, igual ao restante do BI) —
  // mesma convenção do CorridaMesChart, evita off-by-one entre o hover
  // (idxFromClientX devolve 1-based) e o plot.
  const scaleX = (mesNum: number) =>
    padL + ((mesNum - 1) / Math.max(1, meses.length - 1)) * (Math.max(1, W) - padL - padR);
  const scaleY = (v: number) =>
    Math.max(1, H) - padB - (v / maxVal) * (Math.max(1, H) - padT - padB);

  const ptsAtual = meses
    .slice(0, ultimoComDado + 1)
    .map((m, i) => [scaleX(i + 1), scaleY(colunasDoMes(m, metrica).atual)] as const);
  const ptsAnterior = meses.map(
    (m, i) => [scaleX(i + 1), scaleY(colunasDoMes(m, metrica).anterior)] as const,
  );
  const pathOf = (pts: readonly (readonly [number, number])[]) =>
    pts.map((p, i) => (i === 0 ? `M ${p[0]},${p[1]}` : `L ${p[0]},${p[1]}`)).join(" ");
  const pathAtual = pathOf(ptsAtual);
  const pathAnterior = pathOf(ptsAnterior);
  const areaAtual = ptsAtual.length
    ? `${pathAtual} L ${ptsAtual.at(-1)![0]},${H - padB} L ${ptsAtual[0][0]},${H - padB} Z`
    : "";

  const yTicks = [0, 1 / 3, 2 / 3, 1].map((f) => ({ v: maxVal * f, y: scaleY(maxVal * f) }));
  const metaMensalY = metaMensalMedia ? scaleY(metaMensalMedia) : null;

  function handleMove(e: React.MouseEvent<HTMLDivElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    setHoverIdx(idxFromClientX(e.clientX, rect.left, padL, padR, W, meses.length));
  }
  function handleLeave() {
    setHoverIdx(null);
  }

  const hoverMes = hoverIdx != null ? meses[hoverIdx - 1] : undefined;
  const hoverTexto = hoverMes
    ? `${mesNomeCompleto(hoverMes.mes) || mesLabel(hoverMes.mes)} · ${formato.comUnidade(colunasDoMes(hoverMes, metrica).atual)} · ${ano - 1}: ${formato.comUnidade(colunasDoMes(hoverMes, metrica).anterior)}`
    : null;
  const hoverLeftPx = hoverIdx != null ? Math.min(W - 90, Math.max(90, scaleX(hoverIdx))) : null;

  return (
    <>
      <div
        ref={wrapRef}
        className="relative mt-3 h-64"
        onMouseMove={ready ? handleMove : undefined}
        onMouseLeave={handleLeave}
        onTouchStart={handleLeave}
      >
        {ready && (
          <svg viewBox={`0 0 ${W} ${H}`} className="h-full w-full" aria-hidden>
            <defs>
              <linearGradient id="evoAnualArea" x1="0" x2="0" y1="0" y2="1">
                <stop offset="0%" stopColor="var(--bi-cyan)" stopOpacity="0.3" />
                <stop offset="100%" stopColor="var(--bi-cyan)" stopOpacity="0" />
              </linearGradient>
            </defs>

            {/* eixo Y — 4 gridlines rotuladas (moneyCompact) */}
            {yTicks.map(({ v, y }, i) => (
              <React.Fragment key={i}>
                <line
                  x1={padL}
                  x2={W - padR}
                  y1={y}
                  y2={y}
                  stroke="var(--bi-foreground)"
                  strokeOpacity={i === 0 ? 0.14 : 0.06}
                  strokeDasharray={i === 0 ? undefined : "2 6"}
                />
                <text
                  x={padL - 8}
                  y={y + 4}
                  textAnchor="end"
                  fontSize="12"
                  fill="var(--bi-soft-foreground)"
                >
                  {v > 0 ? formato.compacto(v) : formato.zero}
                </text>
              </React.Fragment>
            ))}

            {/* eixo X — os 12 meses, o selecionado em destaque */}
            {meses.map((m, i) => (
              <text
                key={`${m.mes}-${i}`}
                x={scaleX(i + 1)}
                y={H - 8}
                textAnchor={i === 0 ? "start" : i === meses.length - 1 ? "end" : "middle"}
                fontSize="12"
                fontWeight={i === destaqueIdx ? 700 : 400}
                fill={i === destaqueIdx ? "var(--bi-cyan)" : "var(--bi-soft-foreground)"}
              >
                {mesLabel(m.mes)}
              </text>
            ))}

            {metaMensalY != null && (
              <>
                <line
                  x1={padL}
                  x2={W - padR}
                  y1={metaMensalY}
                  y2={metaMensalY}
                  stroke="var(--bi-orange)"
                  strokeOpacity="0.6"
                  strokeWidth="1"
                  strokeDasharray="3 3"
                />
                <text
                  x={W - padR}
                  y={metaMensalY - 6}
                  textAnchor="end"
                  fontSize="12"
                  fill="var(--bi-orange)"
                >
                  Meta média mensal {formato.compacto(metaMensalMedia!)}
                </text>
              </>
            )}

            <path d={areaAtual} fill="url(#evoAnualArea)" className="anim-chart-fade" />
            <path
              d={pathAnterior}
              fill="none"
              stroke="var(--bi-muted-foreground)"
              strokeWidth="1.6"
              strokeDasharray="5 4"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="anim-chart-fade"
            />
            <path
              d={pathAtual}
              fill="none"
              stroke="var(--bi-cyan)"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="anim-chart-draw"
            />
            {ptsAtual.length > 0 && (
              <circle
                cx={ptsAtual.at(-1)![0]}
                cy={ptsAtual.at(-1)![1]}
                r="4"
                fill="var(--bi-cyan)"
                stroke="var(--bi-background)"
                strokeWidth="2"
                className="anim-chart-fade"
              />
            )}

            {/* crosshair — só aparece com o mouse sobre o plot */}
            {hoverIdx != null && (
              <line
                x1={scaleX(hoverIdx)}
                x2={scaleX(hoverIdx)}
                y1={padT}
                y2={H - padB}
                stroke="var(--bi-foreground)"
                strokeOpacity="0.22"
                strokeDasharray="2 4"
              />
            )}
            {hoverMes && (
              <>
                <circle
                  cx={scaleX(hoverIdx!)}
                  cy={scaleY(colunasDoMes(hoverMes, metrica).atual)}
                  r="4"
                  fill="var(--bi-cyan)"
                  stroke="var(--bi-foreground)"
                  strokeWidth="1.6"
                />
                <circle
                  cx={scaleX(hoverIdx!)}
                  cy={scaleY(colunasDoMes(hoverMes, metrica).anterior)}
                  r="3.2"
                  fill="var(--bi-background)"
                  stroke="var(--bi-muted-foreground)"
                  strokeWidth="1.4"
                />
              </>
            )}
          </svg>
        )}

        {hoverTexto && hoverLeftPx != null && (
          <div
            style={{ left: hoverLeftPx }}
            className="pointer-events-none absolute top-1 z-10 -translate-x-1/2 whitespace-nowrap rounded-md border border-bi-border-hover bg-bi-popover px-2.5 py-1.5 text-[12px] font-medium text-bi-foreground shadow-lg"
          >
            {hoverTexto}
          </div>
        )}
      </div>

      <div className="mt-1.5 flex items-center gap-4 text-[12px] text-bi-muted">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-0.5 w-4 rounded-full bg-bi-ok" aria-hidden /> {ano}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <svg width="16" height="6" aria-hidden>
            <line
              x1="0"
              y1="3"
              x2="16"
              y2="3"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeDasharray="3 3"
            />
          </svg>
          {ano - 1}
        </span>
      </div>
    </>
  );
}

/* ── KPI tile — faixa fina, nunca hero-métrica (mesmo espírito do KpiTile
   da BiRadarVendasWindow) ── */
function KpiTile({
  icon: Icon,
  tone,
  superficie,
  label,
  value,
  delta,
  up,
  sub,
  selo,
}: {
  icon: React.ElementType;
  tone: "iris" | "attention" | "risk";
  superficie?: Superficie | undefined;
  label: string;
  value: string;
  delta?: string;
  up?: boolean;
  sub?: string;
  /** O cartão não segue o seletor Métricas: o selo diz o que o número é (J2). */
  selo?: SeloDaJanela | undefined;
}) {
  const toneClass =
    tone === "risk" ? "text-bi-danger" : tone === "attention" ? "text-bi-amber" : "text-bi-ok";
  return (
    <div
      data-superficie={superficie}
      style={{ background: FUNDO_DO_CARTAO }}
      className="relative flex items-center gap-2.5 rounded-md border border-bi-border px-3 py-2.5"
    >
      <div className={`rounded-md bg-bi-glass p-1.5 ${toneClass}`}>
        <Icon className="h-4 w-4" aria-hidden />
      </div>
      <div className="min-w-0 flex-1">
        <div className="font-mono text-[12px] font-semibold uppercase tracking-[0.14em] text-bi-soft">
          {label}
        </div>
        <div className="font-mono text-[16px] font-bold tabular-nums text-bi-foreground">
          {value}
        </div>
        {delta ? (
          <div
            className={`truncate text-[12px] font-medium ${up ? "text-bi-ok" : "text-bi-danger"}`}
          >
            {delta}
          </div>
        ) : sub ? (
          <div className="truncate text-[12px] text-bi-soft">{sub}</div>
        ) : null}
        {selo && (
          <div className="min-w-0">
            <SeloDeMetrica selo={selo} ajustarAoPai />
          </div>
        )}
      </div>
    </div>
  );
}

function KpiSkeleton() {
  return (
    <div className="flex animate-pulse items-center gap-2.5 rounded-md border border-bi-border bg-bi-glass px-3 py-2.5">
      <div className="h-7 w-7 rounded-md bg-bi-active" />
      <div className="min-w-0 flex-1 space-y-1.5">
        <div className="h-2 w-16 rounded bg-bi-active" />
        <div className="h-3.5 w-20 rounded bg-bi-active" />
      </div>
    </div>
  );
}

function SectionTitle({
  title,
  hint,
  selo,
}: {
  title: string;
  hint?: string | undefined;
  selo?: SeloDaJanela | undefined;
}) {
  return (
    <div className="relative flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
      <h2 className="text-[13.5px] font-semibold text-bi-foreground">{title}</h2>
      <span className="flex flex-wrap items-baseline justify-end gap-x-2 gap-y-1 text-[12px] text-bi-soft">
        {selo && <SeloDeMetrica selo={selo} />}
        {hint}
      </span>
    </div>
  );
}

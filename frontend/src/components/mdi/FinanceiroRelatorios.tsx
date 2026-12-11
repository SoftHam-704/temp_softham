import * as React from "react";
import {
  ArrowDownCircle,
  ArrowUpCircle,
  TrendingUp,
  TrendingDown,
  Scale,
  FileText,
  Wallet,
  Download,
  FileSpreadsheet,
  Loader2,
  Printer,
  Activity,
  Layers,
} from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { chaveGrade } from "@/lib/dbGridCore";
import { brl, fmtDate, todayISO, firstOfMonthISO, inputCls, labelCls } from "./finUi";
import { DbGrid, type DbGridCol } from "./DbGrid";
import {
  FinRaiz,
  FinHero,
  FinTitulo,
  FinCard,
  FinPill,
  FinRotulo,
  FinCruz,
  FinVazio,
} from "./fin/FinKit";
import { FinImpressao, useImpressao } from "./fin/FinImpressao";
import { downloadCsv } from "./fin/baixarCsv";
import { topoPlanilha } from "./fin/finCabecalho";
import { planilhaDre, planilhaFluxo, planilhaPagamentos } from "./fin/finPlanilhas";
import { brlCurto, rotuloIntervalo, totaisFluxo } from "./fin/finLogica";

/* ============================================================
   FinanceiroRelatorios — os 3 relatórios internos do financeiro (V1 100% fiel nos cálculos e no conteúdo):
   DRE gerencial, Fluxo de Caixa e Pagamentos Consolidado (+ o Dashboard/hub, que mora em ./fin). Todos READ-ONLY
   (GET + export CSV client-side). Grounding: DREPage, FluxoCaixaPage, PagamentosConsolidadoPage (V1).
   Endpoints: /financeiro/relatorios/dre, /financeiro/relatorios/fluxo-caixa, /financeiro/centro-custo,
   /financeiro/pagamentos/consolidado.

   Identidade própria (fase 4, 03/11/2026; docs/TEMA-FINANCEIRO.md): `FinRaiz`, cabeçalho compacto, filtros em
   `FinPill`/campos `--fin-in-*`, KPIs em `FinCard`. Tela = escura; IMPRESSÃO/PDF = modo papel (`FinImpressao`, mesmos
   dados e cálculos, tokens `.fin-papel`). Os três são "documentos": cada um oferece "Imprimir / PDF".
   ============================================================ */

/* ————————————————— helpers ————————————————— */

/** Respostas do backend podem vir como {data: T} ou T direto. */
function unwrap<T>(raw: unknown): T {
  const obj = raw as { data?: T } | null;
  if (obj && typeof obj === "object" && "data" in obj) return (obj as { data: T }).data;
  return raw as T;
}

function firstOfYearISO() {
  return `${new Date().getFullYear()}-01-01`;
}

type Tone = "iris" | "risk" | "attention" | "neutral";
/** Mesma semântica de antes (entrada/positivo = ok, saída/negativo = risco, atenção = aviso), agora nos sinais do tema fin. */
const toneClass: Record<Tone, string> = {
  iris: "fin-ok",
  risk: "fin-risco",
  attention: "fin-aviso",
  neutral: "fin-neutro",
};

/** Cabeçalho compacto de relatório: ícone, título em caixa alta com a palavra-chave em névoa, ações à direita. */
function RelCabecalho({
  icon: Icon,
  titulo,
  subtitulo,
  acoes,
}: {
  icon: React.ComponentType<{ className?: string }>;
  titulo: string;
  subtitulo: string;
  acoes?: React.ReactNode;
}) {
  return (
    <FinHero compacto>
      <div className="flex items-center justify-between gap-3 px-5 py-2.5">
        <div className="flex min-w-0 items-center gap-3">
          <span className="fin-icone">
            <Icon className="h-4 w-4" aria-hidden />
          </span>
          <div className="min-w-0">
            <FinTitulo as="h1" teal texto={titulo} className="text-[22px]" />
            <p className="fin-t2 mt-0.5 flex items-center gap-2 text-[12px]">
              <FinCruz tipo="traco" /> <span className="truncate">{subtitulo}</span>
            </p>
          </div>
        </div>
        {acoes && <div className="flex shrink-0 items-center gap-2">{acoes}</div>}
      </div>
    </FinHero>
  );
}

function Kpi({
  icon: Icon,
  label,
  value,
  sub,
  tone,
  papel,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  value: string;
  sub?: string;
  tone: Tone;
  /** cartão branco de contraste (o número que fecha o relatório) */
  papel?: boolean;
}) {
  return (
    <FinCard papel={papel} className="fin-kpi fin-kpi--rel">
      <div className="flex items-center justify-between gap-2">
        <FinRotulo>{label}</FinRotulo>
        <Icon className={`h-3.5 w-3.5 shrink-0 ${toneClass[tone]}`} aria-hidden />
      </div>
      <div className={`fin-kpi__v ${toneClass[tone]}`}>{value}</div>
      {sub && <div className="fin-muted mt-0.5 truncate text-[12px]">{sub}</div>}
    </FinCard>
  );
}

/** Botões "CSV", "Excel" e "Imprimir / PDF" do cabeçalho. */
function AcoesDocumento({
  onCsv,
  onExcel,
  onImprimir,
  desabilitado,
  csvRotulo = "Exportar CSV",
}: {
  onCsv: () => void;
  onExcel: () => void;
  onImprimir: () => void;
  desabilitado: boolean;
  csvRotulo?: string;
}) {
  return (
    <>
      <button type="button" onClick={onCsv} disabled={desabilitado} className="fin-btn">
        <Download className="h-3.5 w-3.5" aria-hidden /> {csvRotulo}
      </button>
      <button type="button" onClick={onExcel} disabled={desabilitado} className="fin-btn">
        <FileSpreadsheet className="h-3.5 w-3.5" aria-hidden /> Exportar Excel
      </button>
      <button type="button" onClick={onImprimir} disabled={desabilitado} className="fin-btn">
        <Printer className="h-3.5 w-3.5" aria-hidden /> Imprimir / PDF
      </button>
    </>
  );
}

/* O Dashboard Hub (FinDashboardWindow) mora em ./fin/FinDashboardHub.tsx — identidade própria do Financeiro (fases 1 e 2, 03/11/2026). */
export { FinDashboardWindow } from "./fin/FinDashboardHub";

/* ============================================================
   2) DREWindow — Demonstração de Resultado (regime de Caixa ou de Competência)
   ============================================================ */

type DreItem = { codigo: string; descricao: string; valor: number };
type DreData = {
  receitas: DreItem[];
  despesas: DreItem[];
  totais: { receitas: number; despesas: number; resultado: number };
  regime?: Regime;
};

/** Caixa (padrão): pela data do recebimento/pagamento. Competência: pelo mês do vencimento da parcela (V1, 30/11/2026). */
type Regime = "caixa" | "competencia";
const ROTULO_REGIME: Record<Regime, string> = {
  caixa: "Caixa (recebido/pago)",
  competencia: "Competência (vencimento)",
};

const MESES_EXTENSO = [
  "Janeiro",
  "Fevereiro",
  "Março",
  "Abril",
  "Maio",
  "Junho",
  "Julho",
  "Agosto",
  "Setembro",
  "Outubro",
  "Novembro",
  "Dezembro",
];

/** O demonstrativo (mesma tabela na tela escura e na folha de papel; as cores vêm dos tokens da raiz que a envolve). */
function DreTabela({ data, pct }: { data: DreData; pct: (v: number) => string }) {
  const resultado = data.totais.resultado;
  const tomRes = resultado >= 0 ? "fin-ok" : "fin-risco";
  return (
    <div className="fin-rel-caixa">
      <table className="fin-rel">
        <thead>
          <tr>
            <th className="text-left">Código</th>
            <th className="text-left">Descrição</th>
            <th className="text-right">Valor</th>
            <th className="text-right">% Receita</th>
          </tr>
        </thead>
        <tbody>
          <tr className="fin-rel__sec fin-rel__sec--ok">
            <td colSpan={4}>RECEITAS</td>
          </tr>
          {data.receitas.map((r, i) => (
            <tr key={`r${i}`}>
              <td className="fin-num fin-muted">{r.codigo}</td>
              <td>{r.descricao}</td>
              <td className="fin-num fin-ok text-right font-semibold">{brl(r.valor)}</td>
              <td className="fin-num fin-t2 text-right">{pct(Number(r.valor))}</td>
            </tr>
          ))}
          <tr className="fin-rel__tot fin-rel__tot--ok">
            <td colSpan={2}>Total Receitas</td>
            <td className="fin-num text-right">{brl(data.totais.receitas)}</td>
            <td className="fin-num text-right">100%</td>
          </tr>

          <tr className="fin-rel__sec fin-rel__sec--risco">
            <td colSpan={4}>DESPESAS</td>
          </tr>
          {data.despesas.map((d, i) => (
            <tr key={`d${i}`}>
              <td className="fin-num fin-muted">{d.codigo}</td>
              <td>{d.descricao}</td>
              <td className="fin-num fin-risco text-right font-semibold">{brl(d.valor)}</td>
              <td className="fin-num fin-t2 text-right">{pct(Number(d.valor))}</td>
            </tr>
          ))}
          <tr className="fin-rel__tot fin-rel__tot--risco">
            <td colSpan={2}>Total Despesas</td>
            <td className="fin-num text-right">{brl(data.totais.despesas)}</td>
            <td className="fin-num text-right">{pct(data.totais.despesas)}</td>
          </tr>

          <tr className={`fin-rel__res ${tomRes}`}>
            <td colSpan={2}>RESULTADO LÍQUIDO</td>
            <td className="fin-num text-right">{brl(resultado)}</td>
            <td className="fin-num text-right">{pct(resultado)}</td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}

export function DREWindow() {
  const now = new Date();
  const [mes, setMes] = React.useState(String(now.getMonth() + 1));
  const [ano, setAno] = React.useState(String(now.getFullYear()));
  const [regime, setRegime] = React.useState<Regime>("caixa");
  const [submitted, setSubmitted] = React.useState<{
    mes: string;
    ano: string;
    regime: Regime;
  } | null>(null);
  const { imprimindo, imprimir, empresa } = useImpressao();

  const { data, isLoading, isError } = useQuery({
    queryKey: ["dre", submitted?.mes, submitted?.ano, submitted?.regime],
    enabled: submitted != null,
    queryFn: async (): Promise<DreData> => {
      const { data } = await api.get("/financeiro/relatorios/dre", {
        params: { mes: submitted?.mes, ano: submitted?.ano, regime: submitted?.regime },
      });
      return unwrap<DreData>(data);
    },
  });

  function gerar() {
    setSubmitted({ mes, ano, regime });
  }

  function exportCsv() {
    if (!data) return;
    const rows = [
      ...data.receitas.map((r) => `RECEITA,${r.codigo},"${r.descricao}",${r.valor}`),
      `RECEITA TOTAL,,,${data.totais.receitas}`,
      ...data.despesas.map((d) => `DESPESA,${d.codigo},"${d.descricao}",${d.valor}`),
      `DESPESA TOTAL,,,${data.totais.despesas}`,
      `RESULTADO,,,${data.totais.resultado}`,
    ];
    downloadCsv(
      `dre-${submitted?.regime ?? regime}-${submitted?.ano ?? ano}-${submitted?.mes ?? mes}.csv`,
      "Tipo,Código,Descrição,Valor",
      rows,
    );
  }

  async function exportExcel() {
    if (!data) return;
    const comp = `${MESES_EXTENSO[Number(submitted?.mes ?? mes) - 1]} / ${submitted?.ano ?? ano}`;
    const { baixarExcel } = await import("./fin/finExcel");
    await baixarExcel(
      `dre-${submitted?.regime ?? regime}-${submitted?.ano ?? ano}-${submitted?.mes ?? mes}.xlsx`,
      planilhaDre(
        data,
        topoPlanilha(
          `DRE Gerencial — regime de ${(submitted?.regime ?? regime) === "competencia" ? "competência" : "caixa"}`,
          empresa,
          [`${ROTULO_REGIME[submitted?.regime ?? regime]}: ${comp}`],
        ),
      ),
    );
  }

  const totalReceitas = data?.totais.receitas ?? 0;
  const resultado = data?.totais.resultado ?? 0;
  const pct = (v: number) => (totalReceitas ? `${((v / totalReceitas) * 100).toFixed(1)}%` : "—");
  const competencia = submitted
    ? `${MESES_EXTENSO[Number(submitted.mes) - 1]} / ${submitted.ano}`
    : "";
  const regimeGerado: Regime = submitted?.regime ?? "caixa";
  const subtituloRegime =
    regimeGerado === "competencia"
      ? "Demonstração do Resultado do Exercício — regime de competência (pelo vencimento da parcela)."
      : "Demonstração do Resultado do Exercício — regime de caixa (pela data do recebimento/pagamento).";

  return (
    <FinRaiz className="fin-janela text-foreground">
      <RelCabecalho
        icon={FileText}
        titulo="DRE *Gerencial*"
        subtitulo={subtituloRegime}
        acoes={
          <AcoesDocumento
            onCsv={exportCsv}
            onExcel={exportExcel}
            onImprimir={imprimir}
            desabilitado={!data}
          />
        }
      />
      <div className="fin-barra flex flex-wrap items-end gap-2">
        <div>
          <span className={labelCls}>Mês</span>
          <select
            value={mes}
            onChange={(e) => setMes(e.target.value)}
            className={`${inputCls} w-40`}
          >
            {MESES_EXTENSO.map((m, i) => (
              <option key={i + 1} value={String(i + 1)}>
                {m}
              </option>
            ))}
          </select>
        </div>
        <div>
          <span className={labelCls}>Ano</span>
          <select
            value={ano}
            onChange={(e) => setAno(e.target.value)}
            className={`${inputCls} w-28`}
          >
            {Array.from({ length: 5 }, (_, i) => now.getFullYear() - i).map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
        </div>
        <div>
          <span className={labelCls}>Regime</span>
          <select
            value={regime}
            onChange={(e) => setRegime(e.target.value as Regime)}
            className={`${inputCls} w-72`}
            data-testid="dre-regime"
          >
            <option value="caixa">Caixa — pela data do recebimento/pagamento</option>
            <option value="competencia">Competência — pelo vencimento da parcela</option>
          </select>
        </div>
        <button
          type="button"
          onClick={gerar}
          disabled={isLoading}
          className="fin-btn fin-btn--cheio"
        >
          {isLoading && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
          {isLoading ? "Gerando…" : "Gerar DRE"}
        </button>
        {data && submitted && (
          <span className="fin-t2 ml-auto text-[12.5px]">
            {regimeGerado === "competencia" ? "Competência (vencimento)" : "Caixa (recebido/pago)"}:{" "}
            <b className="fin-neutro">{competencia}</b>
          </span>
        )}
      </div>

      <div className="fin-corpo">
        {!submitted && (
          <FinVazio
            titulo="Selecione o mês e o ano."
            texto={'Depois clique em "Gerar DRE" para montar o demonstrativo.'}
          />
        )}
        {isError && (
          <div className="fin-erro mb-3" role="alert">
            Erro ao gerar o DRE.
          </div>
        )}
        {data && (
          <>
            <div className="mb-3 grid grid-cols-3 gap-2.5">
              <Kpi
                icon={TrendingUp}
                label="Total Receitas"
                tone="iris"
                value={brl(data.totais.receitas)}
              />
              <Kpi
                icon={TrendingDown}
                label="Total Despesas"
                tone="risk"
                value={brl(data.totais.despesas)}
              />
              <Kpi
                papel
                icon={Scale}
                label="Resultado Líquido"
                tone={resultado >= 0 ? "iris" : "risk"}
                value={brl(resultado)}
              />
            </div>
            <DreTabela data={data} pct={pct} />
          </>
        )}
      </div>

      {imprimindo && data && (
        <FinImpressao
          titulo="DRE *Gerencial*"
          subtitulo={subtituloRegime}
          periodo={`${ROTULO_REGIME[regimeGerado]}: ${competencia}`}
        >
          <div className="fin-doc__kpis">
            <Kpi
              icon={TrendingUp}
              label="Total Receitas"
              tone="iris"
              value={brl(data.totais.receitas)}
            />
            <Kpi
              icon={TrendingDown}
              label="Total Despesas"
              tone="risk"
              value={brl(data.totais.despesas)}
            />
            <Kpi
              icon={Scale}
              label="Resultado Líquido"
              tone={resultado >= 0 ? "iris" : "risk"}
              value={brl(resultado)}
            />
          </div>
          <DreTabela data={data} pct={pct} />
        </FinImpressao>
      )}
    </FinRaiz>
  );
}

/* ============================================================
   3) FluxoCaixaWindow — entradas × saídas por período
   ============================================================ */

type FluxoRow = {
  periodo: string;
  entradas: number;
  saidas: number;
  saldo: number;
  saldo_acumulado: number;
};
type FluxoSeriesKey = "entradas" | "saidas" | "saldo_acumulado";

/* Monta os paths do gráfico SVG inline (sem lib nova): 2 linhas cheias
   (entradas/saídas) + 1 tracejada (saldo acumulado) + área sob entradas,
   escaladas ao viewBox, com referência em y=0. (Fase 4: devolve também max/min e suas posições, para o eixo.) */
function buildFluxoChart(rows: FluxoRow[]) {
  const W = 760;
  const H = 200;
  const padY = 10;
  if (rows.length === 0) {
    return {
      W,
      H,
      yZero: H / 2,
      max: 0,
      min: 0,
      yMax: padY,
      yMin: H - padY,
      line: () => "",
      area: () => "",
    };
  }
  const vals = rows.flatMap((r) => [
    Number(r.entradas),
    Number(r.saidas),
    Number(r.saldo_acumulado),
  ]);
  const max = Math.max(0, ...vals);
  const min = Math.min(0, ...vals);
  const range = max - min || 1;
  const x = (i: number) => (rows.length > 1 ? (i / (rows.length - 1)) * W : W / 2);
  const y = (v: number) => H - padY - ((v - min) / range) * (H - 2 * padY);
  const yZero = y(0);
  const line = (key: FluxoSeriesKey) =>
    rows
      .map(
        (row, i) => `${i === 0 ? "M" : "L"} ${x(i).toFixed(1)} ${y(Number(row[key])).toFixed(1)}`,
      )
      .join(" ");
  const area = (key: FluxoSeriesKey) => {
    const pts = rows
      .map((row, i) => `${x(i).toFixed(1)},${y(Number(row[key])).toFixed(1)}`)
      .join(" L ");
    return `M ${x(0).toFixed(1)},${yZero.toFixed(1)} L ${pts} L ${x(rows.length - 1).toFixed(1)},${yZero.toFixed(1)} Z`;
  };
  return { W, H, yZero, max, min, yMax: y(max), yMin: y(min), line, area };
}

/** Gráfico do fluxo nos sinais do tema fin: entradas = ok (teal), saídas = risco, saldo acumulado = aviso tracejado.
 *  Eixo em HTML (≥12px, o SVG é esticado): máximo, zero e mínimo; primeiro e último período embaixo. */
function FluxoGrafico({
  rows,
  chart,
}: {
  rows: FluxoRow[];
  chart: ReturnType<typeof buildFluxoChart>;
}) {
  const marcas: { v: number; y: number }[] = [{ v: chart.max, y: chart.yMax }];
  if (Math.abs(chart.yZero - chart.yMax) > 14 && Math.abs(chart.yZero - chart.yMin) > 14)
    marcas.push({ v: 0, y: chart.yZero });
  if (chart.yMin - chart.yMax > 14) marcas.push({ v: chart.min, y: chart.yMin });
  return (
    <div className="fin-grafico">
      <div className="fin-grafico__eixo" aria-hidden>
        {marcas.map((m, i) => (
          <span
            key={i}
            className="fin-num"
            style={{ top: `${(m.y / chart.H) * 100}%`, transform: "translateY(-50%)" }}
          >
            {brlCurto(m.v)}
          </span>
        ))}
      </div>
      <svg
        viewBox={`0 0 ${chart.W} ${chart.H}`}
        preserveAspectRatio="none"
        className="fin-grafico__svg"
        role="img"
        aria-label="Evolução do fluxo: entradas, saídas e saldo acumulado por período"
      >
        <line
          x1={0}
          y1={chart.yZero}
          x2={chart.W}
          y2={chart.yZero}
          stroke="var(--fin-fio)"
          strokeWidth={1}
          vectorEffect="non-scaling-stroke"
        />
        <path d={chart.area("entradas")} fill="var(--fin-ok)" fillOpacity={0.12} stroke="none" />
        <path
          d={chart.line("entradas")}
          fill="none"
          stroke="var(--fin-ok)"
          strokeWidth={2}
          vectorEffect="non-scaling-stroke"
        />
        <path
          d={chart.line("saidas")}
          fill="none"
          stroke="var(--fin-risco)"
          strokeWidth={2}
          vectorEffect="non-scaling-stroke"
        />
        <path
          d={chart.line("saldo_acumulado")}
          fill="none"
          stroke="var(--fin-aviso)"
          strokeWidth={2}
          strokeDasharray="6 4"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
      <div className="fin-grafico__x fin-num" aria-hidden>
        <span>{rows[0]?.periodo}</span>
        <span>{rows.length > 1 ? rows[rows.length - 1]?.periodo : ""}</span>
      </div>
    </div>
  );
}

function FluxoLegenda() {
  return (
    <div className="fin-t2 flex flex-wrap gap-4 text-[12px]">
      <span className="inline-flex items-center gap-1.5">
        <span className="fin-leg fin-leg--ok" aria-hidden /> Entradas
      </span>
      <span className="inline-flex items-center gap-1.5">
        <span className="fin-leg fin-leg--risco" aria-hidden /> Saídas
      </span>
      <span className="inline-flex items-center gap-1.5">
        <span className="fin-leg fin-leg--aviso" aria-hidden /> Saldo Acumulado
      </span>
    </div>
  );
}

/** Saldo do período/acumulado: positivo = ok, negativo = risco (a mesma regra de antes). */
const tomSaldo = (v: number, neutroPositivo = false) =>
  v >= 0 ? (neutroPositivo ? "fin-neutro" : "fin-ok") : "fin-risco";

export function FluxoCaixaWindow() {
  const [dataInicio, setDataInicio] = React.useState(firstOfMonthISO());
  const [dataFim, setDataFim] = React.useState(todayISO());
  const [agrupamento, setAgrupamento] = React.useState<"DIARIO" | "SEMANAL" | "MENSAL">("DIARIO");
  const [submitted, setSubmitted] = React.useState({ dataInicio, dataFim, agrupamento });
  const { imprimindo, imprimir, empresa } = useImpressao();

  const { data, isLoading, isError } = useQuery({
    queryKey: ["fluxo-caixa", submitted.dataInicio, submitted.dataFim, submitted.agrupamento],
    queryFn: async (): Promise<FluxoRow[]> => {
      const { data } = await api.get("/financeiro/relatorios/fluxo-caixa", {
        params: {
          dataInicio: submitted.dataInicio,
          dataFim: submitted.dataFim,
          agrupamento: submitted.agrupamento,
        },
      });
      return unwrap<FluxoRow[]>(data) ?? [];
    },
  });

  const rows = React.useMemo(() => data ?? [], [data]);
  const {
    entradas: totalEntradas,
    saidas: totalSaidas,
    saldoPeriodo: saldoPeriodoTotal,
    saldoFinal,
  } = totaisFluxo(rows);
  const chart = React.useMemo(() => buildFluxoChart(rows), [rows]);

  function gerar() {
    setSubmitted({ dataInicio, dataFim, agrupamento });
  }

  function exportCsv() {
    const linhas = rows.map(
      (r) => `${r.periodo},${r.entradas},${r.saidas},${r.saldo},${r.saldo_acumulado}`,
    );
    downloadCsv(
      "fluxo-caixa.csv",
      "Período,Entradas,Saídas,Saldo do Período,Saldo Acumulado",
      linhas,
    );
  }

  async function exportExcel() {
    const { baixarExcel } = await import("./fin/finExcel");
    await baixarExcel(
      "fluxo-caixa.xlsx",
      planilhaFluxo(
        rows,
        {
          entradas: totalEntradas,
          saidas: totalSaidas,
          saldoPeriodo: saldoPeriodoTotal,
          saldoFinal,
        },
        topoPlanilha("Fluxo de Caixa", empresa, [
          `Período: ${rotuloIntervalo(submitted.dataInicio, submitted.dataFim)} · ${submitted.agrupamento.toLowerCase()}`,
        ]),
      ),
    );
  }

  /* Detalhamento na DbGrid (regra 9). NENHUMA coluna ordena: o saldo acumulado depende da ordem cronológica,
     como no Livro Caixa. Larguras redimensionáveis e lembradas. */
  const temLinhas = rows.length > 0;
  const colunas = React.useMemo<DbGridCol<FluxoRow>[]>(
    () => [
      {
        key: "periodo",
        label: "Período",
        w: 150,
        flex: true,
        sortable: false,
        render: (r) => <span className="fin-num fin-neutro font-medium">{r.periodo}</span>,
        footer: temLinhas ? <span className="fin-rel-total__rot">Total</span> : undefined,
      },
      {
        key: "entradas",
        label: "Entradas",
        w: 150,
        align: "right",
        sortable: false,
        render: (r) => <span className="fin-num fin-ok font-semibold">{brl(r.entradas)}</span>,
        footer: temLinhas ? (
          <span className="fin-num fin-ok">{brl(totalEntradas)}</span>
        ) : undefined,
      },
      {
        key: "saidas",
        label: "Saídas",
        w: 150,
        align: "right",
        sortable: false,
        render: (r) => <span className="fin-num fin-risco font-semibold">{brl(r.saidas)}</span>,
        footer: temLinhas ? (
          <span className="fin-num fin-risco">{brl(totalSaidas)}</span>
        ) : undefined,
      },
      {
        key: "saldo",
        label: "Saldo do Período",
        w: 170,
        align: "right",
        sortable: false,
        render: (r) => (
          <span className={`fin-num font-semibold ${tomSaldo(Number(r.saldo))}`}>
            {brl(r.saldo)}
          </span>
        ),
        footer: temLinhas ? (
          <span className={`fin-num ${tomSaldo(saldoPeriodoTotal)}`}>{brl(saldoPeriodoTotal)}</span>
        ) : undefined,
      },
      {
        key: "saldo_acumulado",
        label: "Saldo Acumulado",
        w: 170,
        align: "right",
        sortable: false,
        render: (r) => (
          <span className={`fin-num font-bold ${tomSaldo(Number(r.saldo_acumulado), true)}`}>
            {brl(r.saldo_acumulado)}
          </span>
        ),
        footer: temLinhas ? (
          <span className={`fin-num ${tomSaldo(saldoFinal, true)}`}>{brl(saldoFinal)}</span>
        ) : undefined,
      },
    ],
    [temLinhas, totalEntradas, totalSaidas, saldoPeriodoTotal, saldoFinal],
  );

  const kpis = (
    <>
      <Kpi icon={ArrowDownCircle} label="Total Entradas" tone="iris" value={brl(totalEntradas)} />
      <Kpi icon={ArrowUpCircle} label="Total Saídas" tone="risk" value={brl(totalSaidas)} />
      <Kpi
        papel
        icon={TrendingUp}
        label="Saldo Final"
        tone={saldoFinal >= 0 ? "iris" : "risk"}
        value={brl(saldoFinal)}
      />
    </>
  );

  return (
    <FinRaiz className="fin-janela text-foreground">
      <RelCabecalho
        icon={Activity}
        titulo="Fluxo de *Caixa*"
        subtitulo="Entradas e saídas projetadas por período."
        acoes={
          <AcoesDocumento
            onCsv={exportCsv}
            onExcel={exportExcel}
            onImprimir={imprimir}
            desabilitado={rows.length === 0}
          />
        }
      />
      <div className="fin-barra flex flex-wrap items-end gap-2">
        <div>
          <span className={labelCls}>Data Início</span>
          <input
            type="date"
            value={dataInicio}
            onChange={(e) => setDataInicio(e.target.value)}
            className={inputCls}
          />
        </div>
        <div>
          <span className={labelCls}>Data Fim</span>
          <input
            type="date"
            value={dataFim}
            onChange={(e) => setDataFim(e.target.value)}
            className={inputCls}
          />
        </div>
        <div>
          <span className={labelCls}>Agrupamento</span>
          <div role="group" aria-label="Agrupamento" className="flex h-8 items-center gap-1.5">
            {(
              [
                ["DIARIO", "Diário"],
                ["SEMANAL", "Semanal"],
                ["MENSAL", "Mensal"],
              ] as const
            ).map(([v, l]) => (
              <FinPill key={v} compacta ativa={agrupamento === v} onClick={() => setAgrupamento(v)}>
                {l}
              </FinPill>
            ))}
          </div>
        </div>
        <button
          type="button"
          onClick={gerar}
          disabled={isLoading}
          className="fin-btn fin-btn--cheio"
        >
          {isLoading && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
          {isLoading ? "Carregando…" : "Gerar"}
        </button>
      </div>

      <div className="fin-corpo fin-corpo--coluna">
        {isError && (
          <div className="fin-erro mb-3" role="alert">
            Erro ao carregar dados.
          </div>
        )}
        {rows.length === 0 ? (
          !isLoading && (
            <FinVazio
              titulo="Selecione o período."
              texto={'Depois clique em "Gerar" para visualizar o fluxo de caixa.'}
            />
          )
        ) : (
          <>
            <div className="mb-2.5 grid shrink-0 grid-cols-3 gap-2.5">{kpis}</div>

            {/* Gráfico — SVG inline, sem lib nova */}
            <FinCard className="mb-2.5 shrink-0 px-4 py-2.5">
              <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                <FinTitulo as="h2" texto="Evolução do *fluxo*" className="text-[13px]" />
                <FluxoLegenda />
              </div>
              <FluxoGrafico rows={rows} chart={chart} />
            </FinCard>

            {/* Detalhamento (DbGrid) + total */}
            <div className="fin-grade relative flex min-h-[150px] flex-1 flex-col overflow-hidden rounded-[14px] border border-[color:var(--fin-borda)]">
              <DbGrid<FluxoRow>
                cols={colunas}
                rows={rows}
                rowKey={(r) => r.periodo}
                storageKey={chaveGrade("fluxo-caixa")}
                isLoading={isLoading}
                emptyText=""
                resetKey={`${submitted.dataInicio}|${submitted.dataFim}|${submitted.agrupamento}`}
                rowHeight={34}
                ariaLabel="Detalhamento por período"
                headerClassName="fin-grade__cab"
                footerClassName="fin-grade__rod"
              />
            </div>
          </>
        )}
      </div>

      {imprimindo && rows.length > 0 && (
        <FinImpressao
          titulo="Fluxo de *Caixa*"
          subtitulo="Entradas e saídas projetadas por período."
          periodo={`${rotuloIntervalo(submitted.dataInicio, submitted.dataFim)} · ${
            { DIARIO: "diário", SEMANAL: "semanal", MENSAL: "mensal" }[submitted.agrupamento]
          }`}
        >
          <div className="fin-doc__kpis">{kpis}</div>
          <FinCard className="fin-doc__bloco px-4 py-2.5">
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <FinTitulo as="h2" texto="Evolução do *fluxo*" className="text-[13px]" />
              <FluxoLegenda />
            </div>
            <FluxoGrafico rows={rows} chart={chart} />
          </FinCard>
          <div className="fin-rel-caixa">
            <table className="fin-rel">
              <thead>
                <tr>
                  <th className="text-left">Período</th>
                  <th className="text-right">Entradas</th>
                  <th className="text-right">Saídas</th>
                  <th className="text-right">Saldo do Período</th>
                  <th className="text-right">Saldo Acumulado</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={i}>
                    <td className="fin-num font-medium">{r.periodo}</td>
                    <td className="fin-num fin-ok text-right font-semibold">{brl(r.entradas)}</td>
                    <td className="fin-num fin-risco text-right font-semibold">{brl(r.saidas)}</td>
                    <td className={`fin-num text-right font-semibold ${tomSaldo(Number(r.saldo))}`}>
                      {brl(r.saldo)}
                    </td>
                    <td
                      className={`fin-num text-right font-bold ${tomSaldo(Number(r.saldo_acumulado), true)}`}
                    >
                      {brl(r.saldo_acumulado)}
                    </td>
                  </tr>
                ))}
                <tr className="fin-rel__tot">
                  <td>TOTAL</td>
                  <td className="fin-num fin-ok text-right">{brl(totalEntradas)}</td>
                  <td className="fin-num fin-risco text-right">{brl(totalSaidas)}</td>
                  <td className={`fin-num text-right ${tomSaldo(saldoPeriodoTotal)}`}>
                    {brl(saldoPeriodoTotal)}
                  </td>
                  <td className={`fin-num text-right ${tomSaldo(saldoFinal, true)}`}>
                    {brl(saldoFinal)}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </FinImpressao>
      )}
    </FinRaiz>
  );
}

/* ============================================================
   4) PagamentosConsolidadoWindow — CP + caixa manual, por centro
   ============================================================ */

type LancamentoConsolidado = {
  id: number;
  data: string;
  historico: string;
  documento: string | null;
  origem: "CP" | "MA";
  origem_label: string;
  plano_contas: string | null;
  fornecedor: string | null;
  valor: number;
};
type CentroPagamento = {
  centro_custo: string;
  centro_codigo: string | null;
  total: number;
  via_contas_pagar: number;
  via_caixa_direto: number;
  lancamentos: LancamentoConsolidado[];
};
type RelatorioConsolidado = {
  total_geral: number;
  total_contas_pagar: number;
  total_caixa_direto: number;
  qtd_lancamentos: number;
  centros: CentroPagamento[];
};
type CentroOpt = { id: number; descricao: string };

/** Um bloco por centro de custo (cabeçalho com subtotais + lançamentos); cores pelos tokens da raiz que o envolve. */
function CentrosPagamento({ centros }: { centros: CentroPagamento[] }) {
  return (
    <>
      {centros.map((c) => (
        <div key={c.centro_custo} className="fin-rel-caixa fin-rel-caixa--bloco mb-3">
          <div className="fin-rel-centro">
            <div className="fin-neutro text-[13.5px] font-bold">
              {c.centro_codigo && (
                <span className="fin-muted mr-1 font-semibold">{c.centro_codigo} ·</span>
              )}
              {c.centro_custo}
            </div>
            <div className="fin-t2 flex items-baseline gap-4 text-[12.5px]">
              <span>
                CP: <b className="fin-num fin-aviso">{brl(c.via_contas_pagar)}</b>
              </span>
              <span>
                Manual: <b className="fin-num fin-neutro">{brl(c.via_caixa_direto)}</b>
              </span>
              <span className="fin-num fin-risco text-[14px] font-bold">{brl(c.total)}</span>
            </div>
          </div>
          <table className="fin-rel">
            <thead>
              <tr>
                <th className="text-left">Data</th>
                <th className="text-left">Origem</th>
                <th className="text-left">Histórico / Fornecedor</th>
                <th className="text-left">Plano de contas</th>
                <th className="text-left">Doc</th>
                <th className="text-right">Valor</th>
              </tr>
            </thead>
            <tbody>
              {c.lancamentos.map((l) => (
                <tr key={l.id}>
                  <td className="fin-num whitespace-nowrap">{fmtDate(l.data)}</td>
                  <td>
                    <span className={`fin-selo ${l.origem === "CP" ? "fin-selo--aviso" : ""}`}>
                      {l.origem_label}
                    </span>
                  </td>
                  <td>
                    {l.fornecedor ? (
                      <>
                        <b>{l.fornecedor}</b>
                        {l.historico && <span className="fin-muted"> · {l.historico}</span>}
                      </>
                    ) : (
                      l.historico || "—"
                    )}
                  </td>
                  <td className="fin-t2">{l.plano_contas || "—"}</td>
                  <td className="fin-t2">{l.documento || "—"}</td>
                  <td className="fin-num fin-neutro whitespace-nowrap text-right font-bold">
                    {brl(l.valor)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}
    </>
  );
}

export function PagamentosConsolidadoWindow() {
  const [dataInicio, setDataInicio] = React.useState(firstOfYearISO());
  const [dataFim, setDataFim] = React.useState(todayISO());
  const [idCentroCusto, setIdCentroCusto] = React.useState("");
  const [submitted, setSubmitted] = React.useState({ dataInicio, dataFim, idCentroCusto });
  const { imprimindo, imprimir, empresa } = useImpressao();

  const { data: centros } = useQuery({
    queryKey: ["pagamentos-consolidado", "centros"],
    queryFn: async (): Promise<CentroOpt[]> => {
      const { data } = await api.get("/financeiro/centro-custo");
      return unwrap<CentroOpt[]>(data) ?? [];
    },
  });

  const { data: rel, isLoading } = useQuery({
    queryKey: [
      "pagamentos-consolidado",
      "relatorio",
      submitted.dataInicio,
      submitted.dataFim,
      submitted.idCentroCusto,
    ],
    queryFn: async (): Promise<RelatorioConsolidado> => {
      const { data } = await api.get("/financeiro/pagamentos/consolidado", {
        params: {
          dataInicio: submitted.dataInicio,
          dataFim: submitted.dataFim,
          idCentroCusto: submitted.idCentroCusto || undefined,
        },
      });
      return unwrap<RelatorioConsolidado>(data);
    },
  });

  function aplicar() {
    setSubmitted({ dataInicio, dataFim, idCentroCusto });
  }

  function exportCsv() {
    if (!rel) return;
    const linhas: string[] = [];
    rel.centros.forEach((c) => {
      c.lancamentos.forEach((l) => {
        linhas.push(
          [
            c.centro_custo,
            fmtDate(l.data),
            l.origem_label,
            l.historico || "",
            l.fornecedor || "",
            l.plano_contas || "",
            l.documento || "",
            String(l.valor).replace(".", ","),
          ]
            .map((x) => `"${String(x).replace(/"/g, '""')}"`)
            .join(";"),
        );
      });
    });
    downloadCsv(
      `pagamentos-consolidado_${submitted.dataInicio}_a_${submitted.dataFim}.csv`,
      "Centro de Custo;Data;Origem;Histórico;Fornecedor;Plano de Contas;Documento;Valor",
      linhas,
    );
  }

  async function exportExcel() {
    if (!rel) return;
    const { baixarExcel } = await import("./fin/finExcel");
    await baixarExcel(
      `pagamentos-consolidado_${submitted.dataInicio}_a_${submitted.dataFim}.xlsx`,
      planilhaPagamentos(
        rel.centros,
        rel.total_geral,
        topoPlanilha("Pagamentos Consolidado", empresa, [
          `Período: ${rotuloIntervalo(submitted.dataInicio, submitted.dataFim)}`,
        ]),
      ),
    );
  }

  const temDados = !!rel && rel.qtd_lancamentos > 0;
  const kpis = (
    <>
      <Kpi
        papel
        icon={ArrowUpCircle}
        label="Total pago no período"
        tone="risk"
        value={brl(rel?.total_geral ?? 0)}
        sub={`${rel?.qtd_lancamentos ?? 0} lançamento(s)`}
      />
      <Kpi
        icon={FileText}
        label="Via Contas a Pagar"
        tone="attention"
        value={brl(rel?.total_contas_pagar ?? 0)}
      />
      <Kpi
        icon={Wallet}
        label="Direto no caixa (manual)"
        tone="neutral"
        value={brl(rel?.total_caixa_direto ?? 0)}
      />
    </>
  );

  return (
    <FinRaiz className="fin-janela text-foreground">
      <RelCabecalho
        icon={Layers}
        titulo="Pagamentos · *Consolidado*"
        subtitulo="O que foi pago — Contas a Pagar + lançamentos diretos no caixa, por centro de custo, sem duplicar."
        acoes={
          <AcoesDocumento
            onCsv={exportCsv}
            onExcel={exportExcel}
            onImprimir={imprimir}
            desabilitado={!temDados}
            csvRotulo="CSV"
          />
        }
      />
      <div className="fin-barra flex flex-wrap items-end gap-2">
        <div>
          <span className={labelCls}>De</span>
          <input
            type="date"
            value={dataInicio}
            onChange={(e) => setDataInicio(e.target.value)}
            className={inputCls}
          />
        </div>
        <div>
          <span className={labelCls}>Até</span>
          <input
            type="date"
            value={dataFim}
            onChange={(e) => setDataFim(e.target.value)}
            className={inputCls}
          />
        </div>
        <div>
          <span className={labelCls}>Centro de custo</span>
          <select
            value={idCentroCusto}
            onChange={(e) => setIdCentroCusto(e.target.value)}
            className={`${inputCls} min-w-[200px]`}
          >
            <option value="">Todos</option>
            {(centros ?? []).map((c) => (
              <option key={c.id} value={c.id}>
                {c.descricao}
              </option>
            ))}
          </select>
        </div>
        <button
          type="button"
          onClick={aplicar}
          disabled={isLoading}
          className="fin-btn fin-btn--cheio"
        >
          {isLoading ? "Buscando…" : "Aplicar"}
        </button>
      </div>

      <div className="fin-corpo">
        <div className="mb-3 grid grid-cols-3 gap-2.5">{kpis}</div>

        {!rel || rel.qtd_lancamentos === 0 ? (
          <FinVazio
            titulo={isLoading ? "Carregando…" : "Nenhum pagamento no período/centro selecionado."}
          />
        ) : (
          <>
            <CentrosPagamento centros={rel.centros} />
            <FinCard className="flex items-baseline justify-end gap-3 px-4 py-3">
              <span className="fin-t2 text-[12.5px]">Total pago no período</span>
              <span className="fin-num fin-risco text-[19px] font-bold">
                {brl(rel.total_geral)}
              </span>
            </FinCard>
          </>
        )}
      </div>

      {imprimindo && rel && temDados && (
        <FinImpressao
          titulo="Pagamentos · *Consolidado*"
          subtitulo="O que foi pago — Contas a Pagar + lançamentos diretos no caixa, por centro de custo, sem duplicar."
          periodo={`${rotuloIntervalo(submitted.dataInicio, submitted.dataFim)}${
            submitted.idCentroCusto
              ? ` · ${(centros ?? []).find((c) => String(c.id) === submitted.idCentroCusto)?.descricao ?? ""}`
              : " · todos os centros"
          }`}
        >
          <div className="fin-doc__kpis">{kpis}</div>
          <CentrosPagamento centros={rel.centros} />
          <FinCard className="flex items-baseline justify-end gap-3 px-4 py-3">
            <span className="fin-t2 text-[12.5px]">Total pago no período</span>
            <span className="fin-num fin-risco text-[19px] font-bold">{brl(rel.total_geral)}</span>
          </FinCard>
        </FinImpressao>
      )}
    </FinRaiz>
  );
}

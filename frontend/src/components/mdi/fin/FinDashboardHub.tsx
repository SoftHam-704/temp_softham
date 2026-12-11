import * as React from "react";
import {
  ArrowDownCircle,
  ArrowUpCircle,
  TrendingUp,
  TrendingDown,
  AlertTriangle,
  ChevronRight,
  BookOpen,
  BarChart2,
  PieChart,
  HandCoins,
} from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { useMdi, type WindowKey } from "@/lib/mdi";
import { brl } from "../finUi";
import {
  FinCard,
  FinCruz,
  FinHero,
  FinInfo,
  FinPill,
  FinRaiz,
  FinRotulo,
  FinTitulo,
  FinVazio,
} from "./FinKit";
import {
  DICA_SALDO_EM_ABERTO,
  MESES_ABREV,
  alternarMes,
  calcularCentros,
  centrosAbertos,
  janelaAberta,
  resumoPeriodo,
  saldoPrevistoAberto,
  sinalDeSaldo,
  sinalDeVencimento,
  type JanelaBruta,
  type Sinal,
} from "./finLogica";

/* ============================================================
   FinDashboardHub — hub do financeiro com a IDENTIDADE PRÓPRIA (fase 2, 03/11/2026).
   Dados, contrato de rota (GET /financeiro/dashboard/summary) e ações são os do V1/V2 de sempre;
   só a pele mudou (docs/TEMA-FINANCEIRO.md). Quatro seções que cabem em 1366×768 sem rolagem:
   hero+período · indicadores · centros de custo + vencimentos · ferramentas.
   ============================================================ */

/** Respostas do backend podem vir como {data: T} ou T direto. */
function unwrap<T>(raw: unknown): T {
  const obj = raw as { data?: T } | null;
  if (obj && typeof obj === "object" && "data" in obj) return (obj as { data: T }).data;
  return raw as T;
}

/* Os 4 campos antigos seguem no contrato (valor − pago); o critério CORRETO de saldo em aberto vem em `aberto` e nos
   campos `*_aberto` (aditivos, FIN itens 1-2). `janelaAberta`/`centrosAbertos`/`saldoPrevistoAberto` escolhem o certo. */
type Janela = JanelaBruta;
type DashSummary = {
  receber: Janela;
  pagar: Janela;
  por_centro: Parameters<typeof centrosAbertos>[0];
  saldo_previsto?: number;
  saldo_previsto_aberto?: number;
};

const classeSinal: Record<Sinal, string> = {
  ok: "fin-ok",
  aviso: "fin-aviso",
  risco: "fin-risco",
  neutro: "fin-neutro",
};

const ATALHOS: {
  label: string;
  /** nome completo no tooltip quando o rótulo é curto */
  titulo?: string;
  desc: string;
  icon: React.ComponentType<{ className?: string }>;
  key: WindowKey;
}[] = [
  {
    label: "Livro Caixa",
    desc: "Conta corrente — caixa, bancos e lançamentos",
    icon: BookOpen,
    key: "livro-caixa",
  },
  {
    label: "Contas a Pagar",
    desc: "Compromissos financeiros e fornecedores",
    icon: ArrowUpCircle,
    key: "contas-pagar",
  },
  {
    label: "Contas a Receber",
    desc: "Receitas e clientes",
    icon: ArrowDownCircle,
    key: "contas-receber",
  },
  {
    label: "Pagamentos",
    titulo: "Pagamentos (consolidado)",
    desc: "CP + caixa manual, por centro de custo",
    icon: HandCoins,
    key: "pagamentos-consolidado",
  },
  {
    label: "Fluxo de Caixa",
    desc: "Entradas e saídas projetadas por período",
    icon: BarChart2,
    key: "fluxo-caixa",
  },
  {
    label: "DRE Gerencial",
    desc: "Resultado — receitas, despesas e margem",
    icon: PieChart,
    key: "dre",
  },
];

/* Rosca de um centro de custo — só o valor daquele centro e seu peso. Teal = positivo, vermelho = negativo. */
function Rosca({
  name,
  value,
  pct,
  positive,
}: {
  name: string;
  value: number;
  pct: number;
  positive: boolean;
}) {
  const size = 50;
  const stroke = 6;
  const r = (size - stroke) / 2;
  const circ = 2 * Math.PI * r;
  const frac = Math.max(0, Math.min(1, pct));
  const dash = frac * circ;
  return (
    <div className="flex items-center gap-2.5 rounded-xl border border-[color:var(--fin-borda)] bg-[color:var(--fin-card-2)] px-2.5 py-2">
      <div className="relative shrink-0" style={{ width: size, height: size }}>
        <svg width={size} height={size} style={{ transform: "rotate(-90deg)" }} aria-hidden>
          <circle
            className="fin-trilho"
            cx={size / 2}
            cy={size / 2}
            r={r}
            fill="none"
            strokeWidth={stroke}
          />
          <circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            fill="none"
            stroke={positive ? "var(--fin-ok)" : "var(--fin-risco)"}
            strokeWidth={stroke}
            strokeDasharray={`${dash} ${circ - dash}`}
            strokeLinecap="round"
          />
        </svg>
        <div className="absolute inset-0 flex items-center justify-center">
          <span className="fin-num text-[12px] font-bold leading-none">
            {Math.round(frac * 100)}%
          </span>
        </div>
      </div>
      <div className="min-w-0 flex-1">
        <div className="fin-t2 truncate text-[12px] font-semibold" title={name}>
          {name}
        </div>
        <div
          className={`fin-num mt-0.5 text-[12.5px] font-bold ${positive ? "fin-ok" : "fin-risco"}`}
        >
          {brl(value)}
        </div>
      </div>
    </div>
  );
}

function Indicador({
  icon: Icon,
  rotulo,
  valor,
  classeValor,
  sub,
  classeSub,
  papel,
  atraso,
  dica,
}: {
  icon: React.ComponentType<{ className?: string }>;
  rotulo: string;
  /** frase de produto do número (ⓘ) */
  dica?: string;
  valor: string;
  classeValor: string;
  sub: string;
  classeSub?: string;
  papel?: boolean;
  atraso?: boolean;
}) {
  return (
    <FinCard papel={papel} sobe className="px-4 py-3">
      <div className="flex items-center justify-between gap-2">
        <FinRotulo>
          {rotulo}
          {dica && <FinInfo texto={dica} abre="esq" />}
        </FinRotulo>
        <Icon className={`h-4 w-4 shrink-0 ${atraso ? "fin-aviso" : "fin-muted"}`} aria-hidden />
      </div>
      <div className={`fin-num mt-1.5 text-[23px] font-bold leading-none ${classeValor}`}>
        {valor}
      </div>
      <div className={`fin-num mt-1.5 truncate text-[12px] ${classeSub ?? "fin-muted"}`}>{sub}</div>
    </FinCard>
  );
}

function VencimentoBloco({
  titulo,
  icon: Icon,
  janela,
  onAbrir,
  rotuloAbrir,
}: {
  titulo: string;
  icon: React.ComponentType<{ className?: string }>;
  janela?: Janela;
  onAbrir: () => void;
  rotuloAbrir: string;
}) {
  const j = janelaAberta(janela);
  const linhas: { label: string; v: number; tipo: "vencido" | "hoje" | "prox" }[] = [
    { label: "Vencidas", v: j.vencido, tipo: "vencido" },
    { label: "Vencem hoje", v: j.hoje, tipo: "hoje" },
    { label: "Próx. 7 dias", v: j.prox_7_dias, tipo: "prox" },
  ];
  return (
    <div className="flex min-w-0 flex-col">
      <div className="mb-1 flex items-center gap-1.5 text-[12.5px] font-semibold">
        <Icon className="fin-muted h-4 w-4" aria-hidden /> {titulo}
      </div>
      {linhas.map((l) => (
        <div
          key={l.label}
          className="fin-linha flex items-center justify-between py-1.5 text-[12.5px]"
        >
          <span className="fin-t2">{l.label}</span>
          <span className={`fin-num font-semibold ${classeSinal[sinalDeVencimento(l.tipo, l.v)]}`}>
            {brl(l.v)}
          </span>
        </div>
      ))}
      <FinPill compacta onClick={onAbrir} className="mt-2 self-end">
        {rotuloAbrir} <ChevronRight className="h-3.5 w-3.5" aria-hidden />
      </FinPill>
    </div>
  );
}

export function FinDashboardWindow() {
  const { openWindow } = useMdi();
  const anoAtual = new Date().getFullYear();
  const [ano, setAno] = React.useState(anoAtual);
  const [meses, setMeses] = React.useState<number[]>([]);

  const { data, isLoading, isFetching, isError } = useQuery({
    queryKey: ["fin-dashboard", ano, meses.join(",")],
    queryFn: async (): Promise<DashSummary> => {
      const { data } = await api.get("/financeiro/dashboard/summary", {
        params: { ano, meses: meses.join(",") },
      });
      return unwrap<DashSummary>(data);
    },
  });

  const r = data?.receber;
  const p = data?.pagar;
  const rAberto = janelaAberta(r);
  const pAberto = janelaAberta(p);
  const saldo = saldoPrevistoAberto(data);
  const centros = React.useMemo(
    () => calcularCentros(centrosAbertos(data?.por_centro ?? [])),
    [data],
  );
  const periodo = resumoPeriodo(ano, meses);
  const vencidoReceber = rAberto.vencido;
  const vencidoPagar = pAberto.vencido;
  const sSaldo = sinalDeSaldo(saldo);

  return (
    <FinRaiz className="relative flex h-full min-h-0 flex-col">
      <FinHero>
        <div className="px-5 pb-3 pt-3.5">
          <FinRotulo>
            Painel administrativo <FinCruz />
          </FinRotulo>
          <div className="mt-1.5 flex items-baseline gap-3">
            <FinTitulo as="h1" teal texto="*FINANCEIRO*" className="text-[30px]" />
            <span className="fin-rotulo fin-num" aria-live="polite">
              {periodo}
            </span>
            {isFetching && <span className="fin-t2 text-[12px]">atualizando…</span>}
          </div>
          <p className="fin-t2 mt-1 flex items-center gap-2 text-[12px]">
            <FinCruz tipo="traco" /> KPIs, centros de custo e atalhos
          </p>
          <div className="mt-2.5 flex flex-wrap items-center gap-1.5 pr-[200px]">
            {[anoAtual, anoAtual - 1, anoAtual - 2].map((a) => (
              <FinPill key={a} ativa={ano === a} onClick={() => setAno(a)}>
                <span className="fin-num">{a}</span>
              </FinPill>
            ))}
            <span className="fin-sep-v mx-1" aria-hidden />
            <FinPill compacta ativa={meses.length === 0} onClick={() => setMeses([])}>
              Todos
            </FinPill>
            {MESES_ABREV.map((m, idx) => (
              <FinPill
                key={m}
                compacta
                ativa={meses.includes(idx + 1)}
                onClick={() => setMeses((prev) => alternarMes(prev, idx + 1))}
              >
                {m}
              </FinPill>
            ))}
          </div>
        </div>
      </FinHero>

      <div className="grid min-h-0 flex-1 grid-rows-[auto_minmax(0,1fr)_auto] gap-3 px-5 pb-11 pt-3.5">
        {isLoading && !data ? (
          <FinVazio className="row-span-3" titulo="Carregando dados financeiros…" />
        ) : isError && !data ? (
          <FinVazio
            className="row-span-3"
            titulo="Não foi possível carregar os dados financeiros."
            texto="Nada foi zerado: tente de novo em instantes."
          />
        ) : (
          <>
            {/* 1) indicadores */}
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Indicador
                icon={ArrowDownCircle}
                rotulo="A receber"
                dica={DICA_SALDO_EM_ABERTO}
                valor={brl(rAberto.total_aberto)}
                classeValor="fin-neutro"
                sub={`Vencido: ${brl(vencidoReceber)}`}
                classeSub={vencidoReceber > 0 ? "fin-risco" : undefined}
              />
              <Indicador
                icon={ArrowUpCircle}
                rotulo="A pagar"
                dica={DICA_SALDO_EM_ABERTO}
                valor={brl(pAberto.total_aberto)}
                classeValor="fin-neutro"
                sub={`Vencido: ${brl(vencidoPagar)}`}
                classeSub={vencidoPagar > 0 ? "fin-risco" : undefined}
              />
              <Indicador
                papel
                icon={saldo < 0 ? TrendingDown : TrendingUp}
                rotulo="Saldo previsto"
                valor={brl(saldo)}
                classeValor={classeSinal[sSaldo]}
                sub="Receber − Pagar em aberto"
              />
              <Indicador
                icon={AlertTriangle}
                atraso={vencidoReceber > 0}
                rotulo="Inadimplência"
                valor={brl(vencidoReceber)}
                classeValor={vencidoReceber > 0 ? "fin-aviso" : "fin-neutro"}
                sub="Contas a receber vencidas"
              />
            </div>

            {/* 2) centros de custo + vencimentos */}
            <div className="grid min-h-0 grid-cols-1 gap-3 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
              <FinCard sobe className="flex min-h-0 flex-col p-3.5">
                <FinTitulo texto="Em aberto por *centro de custo*" className="text-[14px]" />
                <div className="fin-muted fin-num mb-2 mt-1 flex items-center gap-2 text-[12px]">
                  <FinCruz tipo="traco" /> Saldo a pagar/receber · {periodo} · por vencimento
                </div>
                {centros.itens.length === 0 ? (
                  <FinVazio
                    className="min-h-0 flex-1"
                    titulo="Sem lançamentos em aberto no período selecionado."
                  />
                ) : (
                  <>
                    <div className="grid min-h-0 flex-1 grid-cols-[repeat(auto-fill,minmax(150px,1fr))] content-start gap-2 overflow-auto">
                      {centros.itens.map((i) => (
                        <Rosca
                          key={i.centro}
                          name={i.centro}
                          value={i.abs}
                          pct={i.pct}
                          positive={i.net >= 0}
                        />
                      ))}
                    </div>
                    <div className="fin-t2 mt-2 flex flex-wrap gap-4 border-t border-[color:var(--fin-borda)] pt-2 text-[12px]">
                      <span className="inline-flex items-center gap-1.5">
                        <span
                          className="h-2.5 w-2.5 rounded-sm bg-[color:var(--fin-risco)]"
                          aria-hidden
                        />
                        Despesas em aberto:{" "}
                        <b className="fin-num fin-risco">{brl(centros.totDesp)}</b>
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span
                          className="h-2.5 w-2.5 rounded-sm bg-[color:var(--fin-ok)]"
                          aria-hidden
                        />
                        Receitas em aberto: <b className="fin-num fin-ok">{brl(centros.totRec)}</b>
                      </span>
                    </div>
                  </>
                )}
              </FinCard>

              <FinCard sobe className="flex min-h-0 flex-col overflow-auto p-3.5">
                <FinTitulo texto="Próximos *vencimentos*" className="mb-2 text-[14px]" />
                <div className="grid gap-x-5 gap-y-3 sm:grid-cols-2">
                  <VencimentoBloco
                    titulo="A Pagar"
                    icon={ArrowUpCircle}
                    janela={p}
                    onAbrir={() => openWindow("contas-pagar")}
                    rotuloAbrir="Abrir Contas a Pagar"
                  />
                  <VencimentoBloco
                    titulo="A Receber"
                    icon={ArrowDownCircle}
                    janela={r}
                    onAbrir={() => openWindow("contas-receber")}
                    rotuloAbrir="Abrir Contas a Receber"
                  />
                </div>
              </FinCard>
            </div>

            {/* 3) ferramentas */}
            <div>
              <FinRotulo className="mb-1.5">
                Ferramentas financeiras <FinCruz />
              </FinRotulo>
              <div className="grid grid-cols-[repeat(auto-fit,minmax(150px,1fr))] gap-2.5">
                {ATALHOS.map((t) => (
                  <FinCard
                    key={t.key}
                    as="button"
                    type="button"
                    title={`${t.titulo ?? t.label} — ${t.desc}`}
                    aria-label={`${t.titulo ?? t.label} — ${t.desc}`}
                    onClick={() => openWindow(t.key)}
                    className="flex items-center gap-2.5 px-3 py-2"
                  >
                    <span className="fin-icone">
                      <t.icon className="h-4 w-4" />
                    </span>
                    <span className="min-w-0 flex-1 truncate text-[12.5px] font-semibold leading-tight">
                      {t.label}
                    </span>
                    <ChevronRight className="fin-muted h-4 w-4 shrink-0" aria-hidden />
                  </FinCard>
                ))}
              </div>
            </div>
          </>
        )}
      </div>
    </FinRaiz>
  );
}

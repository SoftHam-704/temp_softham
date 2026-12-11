/**
 * Metas por Indústria — "Como cada indústria está contra a meta?" (o Mapa por Indústria do V1, refeito; E4 dos Mapas).
 *
 * Fonte: `POST /estatisticas/vendas/meta-por-industria`. O servidor entrega TUDO pronto — meta, vendido nas três métricas,
 * % atingido, quanto falta, quanto por dia útil, o ritmo do mês e a frase de cada linha — com as mesmas contas da aba Metas
 * do BI. A tela nunca calcula: pede, mostra e deixa o REP trocar de mês ou de ano.
 *
 * A meta é sempre em R$: com Peças ou Pedidos no seletor Métricas, só o "Vendido" muda de unidade; a barra, o % e o que falta
 * seguem em valores (o selo "Em valores" avisa).
 */
import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  HelpCircle,
  Loader2,
  Minus,
  TrendingDown,
  TrendingUp,
  TriangleAlert,
} from "lucide-react";
import { api } from "@/lib/api";
import { Dica } from "@/components/ui/dica";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { TooltipProvider } from "@/components/ui/tooltip";
import { chaveGrade } from "@/lib/dbGridCore";
import { inteiro, SELO_EM_VALORES, type Metrica } from "@/lib/metricasDosMapas";
import {
  MESES,
  SINAL,
  type LinhaMeta,
  type MetaPorIndustria,
  type SinalDaMeta,
} from "@/lib/metaPorIndustria";
import { DbGrid, type DbGridCol } from "./DbGrid";
import { useMetrica } from "./bi/painel/canvas/metrica";
import { ChaveDeMetricaMapa, SeloDoMapa } from "./MetricaDosMapas";

const GRADE_METAS = chaveGrade("mapa-metas");

const brl = (n: number) =>
  n.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
const brlCurto = (n: number) =>
  n.toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
    notation: "compact",
    minimumFractionDigits: 0,
    maximumFractionDigits: 1,
  });
const pct1 = (n: number) =>
  `${n.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;
const dataBr = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

/** Cor e ícone de cada sinal: teal = ok, âmbar = alerta, vermelho = risco (sinais, não decoração). */
const VISUAL: Record<SinalDaMeta, { cor: string; barra: string; Icone: typeof CheckCircle2 }> = {
  bateu: { cor: "text-iris", barra: "bg-iris", Icone: CheckCircle2 },
  "no-ritmo": { cor: "text-iris", barra: "bg-iris", Icone: TrendingUp },
  "pode-bater": { cor: "text-attention", barra: "bg-attention", Icone: TriangleAlert },
  abaixo: { cor: "text-risk", barra: "bg-risk", Icone: TrendingDown },
  "nao-bateu": { cor: "text-attention", barra: "bg-attention", Icone: TriangleAlert },
  cedo: { cor: "text-foreground/65", barra: "bg-foreground/45", Icone: Clock },
  "sem-meta": { cor: "text-foreground/55", barra: "bg-foreground/30", Icone: Minus },
};

const FORMATO_VENDIDO: Record<
  Metrica,
  (l: { valores: number; pecas: number; pedidos: number }) => string
> = {
  valores: (v) => brl(v.valores),
  pecas: (v) => inteiro(v.pecas),
  pedidos: (v) => inteiro(v.pedidos),
};
const ROTULO_VENDIDO: Record<Metrica, string> = {
  valores: "Vendido",
  pecas: "Peças",
  pedidos: "Pedidos",
};

function Atingido({ l }: { l: Pick<LinhaMeta, "pct" | "sinal" | "projecao"> }) {
  if (l.pct == null) return <span className="text-foreground/50">—</span>;
  const v = VISUAL[l.sinal];
  const feito = Math.max(0, Math.min(100, l.pct));
  const proj =
    l.projecao?.pctDaMeta != null ? Math.max(0, Math.min(100, l.projecao.pctDaMeta)) : null;
  return (
    <div className="flex w-full items-center gap-2">
      <div
        className="relative h-2 min-w-[56px] flex-1 overflow-hidden rounded-full bg-foreground/10"
        role="img"
        aria-label={`${pct1(l.pct)} da meta`}
      >
        {proj != null && proj > feito ? (
          <div
            className="absolute inset-y-0 left-0 rounded-full bg-foreground/25"
            style={{ width: `${proj}%` }}
          />
        ) : null}
        <div
          className={`absolute inset-y-0 left-0 rounded-full ${v.barra}`}
          style={{ width: `${feito}%` }}
        />
      </div>
      <span className="w-[52px] shrink-0 text-right font-mono tabular-nums">{pct1(l.pct)}</span>
    </div>
  );
}

function Situacao({ sinal, texto }: { sinal: SinalDaMeta; texto: string }) {
  const v = VISUAL[sinal];
  const Icone = v.Icone;
  return (
    <Dica texto={texto || SINAL[sinal].dica} lado="left">
      <span className={`inline-flex cursor-help items-center gap-1.5 ${v.cor}`}>
        <Icone className="h-3.5 w-3.5 shrink-0" aria-hidden />
        {SINAL[sinal].nome}
      </span>
    </Dica>
  );
}

function Ritmo({ l }: { l: Pick<LinhaMeta, "projecao" | "leitura"> }) {
  const p = l.projecao;
  if (!p) return <span className="text-foreground/50">—</span>;
  const faixa =
    p.min != null && p.max != null
      ? ` Faixa do ritmo: de ${brl(p.min)} a ${brl(p.max)} (do menor ao maior dos 12 meses anteriores).`
      : "";
  return (
    <Dica texto={`${l.leitura}${faixa}`} lado="left">
      <span className="cursor-help tabular-nums">
        {brlCurto(p.central)}
        {p.pctDaMeta != null ? (
          <span className="text-foreground/60"> · {pct1(p.pctDaMeta)}</span>
        ) : null}
      </span>
    </Dica>
  );
}

const ANO_ATUAL = new Date().getFullYear();

export function MapaMetasWindow() {
  const { metrica } = useMetrica();
  /* `null` = "o padrão do servidor" (o mês do último dado); depois que o REP escolhe, vale o que ele escolheu. */
  const [sel, setSel] = React.useState<{ ano: number | null; mes: number | null | undefined }>({
    ano: null,
    mes: undefined,
  });

  const { data, isLoading, isError, error } = useQuery<MetaPorIndustria>({
    queryKey: ["estatisticas", "meta-por-industria", sel.ano, sel.mes],
    queryFn: async () => {
      const { data: r } = await api.post("/estatisticas/vendas/meta-por-industria", {
        ...(sel.ano != null ? { ano: sel.ano } : {}),
        ...(sel.mes !== undefined ? { mes: sel.mes ?? 0 } : {}),
      });
      return r.data as MetaPorIndustria;
    },
    staleTime: 60_000,
    /* uma recusa do servidor (403/400) é resposta, não falha de rede: não repetir (a janela mostraria a recusa só depois de ~7 s) */
    retry: false,
    placeholderData: (anterior) => anterior,
  });

  const ayAm = data?.dadosAte
    ? { ay: Number(data.dadosAte.slice(0, 4)), am: Number(data.dadosAte.slice(5, 7)) }
    : null;
  const anoVale = sel.ano ?? data?.ano ?? ANO_ATUAL;
  const mesVale = sel.mes === undefined ? (data?.mes ?? 0) : (sel.mes ?? 0);
  const anos = [
    ...new Set([
      ayAm?.ay ?? ANO_ATUAL,
      (ayAm?.ay ?? ANO_ATUAL) - 1,
      (ayAm?.ay ?? ANO_ATUAL) - 2,
      anoVale,
    ]),
  ].sort((a, b) => b - a);

  const modo = data?.modo ?? "mes";
  const linhas = React.useMemo<LinhaMeta[]>(
    () =>
      data
        ? [...data.linhas, ...data.semMeta].map((l) => ({ ...l, chave: String(l.id ?? l.nome) }))
        : [],
    [data],
  );
  const periodoCurto = data ? data.rotuloDoPeriodo.replace(/ de \d{4}$/, "") : "";
  const total = data?.total ?? null;
  /* mês já fechado: ninguém tem ritmo a mostrar, e a coluna de traços só ocupa lugar */
  const mostraRitmo =
    !!data && [...data.linhas, ...(data.total ? [data.total] : [])].some((l) => l.projecao);
  const mostraPorDia = !!data && data.modo === "mes" && data.parcial;
  const selo =
    metrica !== "valores"
      ? SELO_EM_VALORES(
          "a meta é sempre em R$: o % atingido, o que falta e a projeção ficam em valores; só a coluna do vendido segue o seletor",
        )
      : undefined;

  const cols = React.useMemo<DbGridCol<LinhaMeta>[]>(() => {
    const fv = FORMATO_VENDIDO[metrica];
    const c: DbGridCol<LinhaMeta>[] = [
      {
        key: "nome",
        label: "Indústria",
        w: 180,
        flex: true,
        sortVal: (r) => r.nome,
        render: (r) => (
          <span className="truncate" title={r.nome}>
            {r.nome}
          </span>
        ),
        footer: total
          ? `Total · ${total.industrias} ${total.industrias === 1 ? "indústria" : "indústrias"}`
          : undefined,
      },
      {
        key: "meta",
        label: modo === "mes" ? "Meta do mês" : `Meta ${periodoCurto}`,
        w: 128,
        align: "right",
        firstDir: -1,
        sortVal: (r) => r.meta ?? -1,
        render: (r) =>
          r.meta != null ? brl(r.meta) : <span className="text-foreground/50">—</span>,
        footer: total?.meta != null ? brl(total.meta) : "—",
      },
      {
        key: "vendido",
        label: ROTULO_VENDIDO[metrica],
        w: 112,
        align: "right",
        firstDir: -1,
        sortVal: (r) =>
          metrica === "valores"
            ? r.vendido.valores
            : metrica === "pecas"
              ? r.vendido.pecas
              : r.vendido.pedidos,
        render: (r) => fv(r.vendido),
        footer: total ? fv(total.vendido) : "—",
      },
      {
        key: "pct",
        label: "Atingido",
        w: 176,
        firstDir: -1,
        sortVal: (r) => r.pct ?? -1,
        headerExtra: selo ? <SeloDoMapa selo={selo} soIcone /> : undefined,
        render: (r) => <Atingido l={r} />,
        footer: total ? <Atingido l={total} /> : "—",
      },
      {
        key: "sinal",
        label: "Situação",
        w: 150,
        sortVal: (r) => SINAL[r.sinal].nome,
        render: (r) => <Situacao sinal={r.sinal} texto={r.leitura} />,
        footer: total ? <Situacao sinal={total.sinal} texto={total.leitura} /> : "—",
      },
      {
        key: "falta",
        label: "Falta",
        w: 104,
        align: "right",
        firstDir: -1,
        sortVal: (r) => r.falta ?? -1,
        render: (r) =>
          r.falta == null ? (
            <span className="text-foreground/50">—</span>
          ) : r.falta === 0 ? (
            <span className="text-iris">Bateu</span>
          ) : (
            brl(r.falta)
          ),
        footer: total?.falta != null ? (total.falta === 0 ? "Bateu" : brl(total.falta)) : "—",
      },
    ];
    if (mostraRitmo)
      c.splice(5, 0, {
        key: "ritmo",
        label: modo === "ano" ? "Ritmo do ano" : "Ritmo do mês",
        w: 198,
        align: "right",
        firstDir: -1,
        sortVal: (r) => r.projecao?.central ?? -1,
        render: (r) => <Ritmo l={r} />,
        footer: total ? <Ritmo l={total} /> : "—",
      });
    if (mostraPorDia)
      c.push({
        key: "porDia",
        label: "Por dia útil",
        w: 108,
        align: "right",
        firstDir: -1,
        sortVal: (r) => r.porDiaUtil ?? -1,
        headerExtra: undefined,
        render: (r) =>
          r.porDiaUtil == null ? (
            <span className="text-foreground/50">—</span>
          ) : (
            <Dica
              texto={`Quanto falta dividido pelos ${r.diasUteis} dias úteis que restam no mês (segunda a sexta, descontados os feriados nacionais).`}
              lado="left"
            >
              <span className="cursor-help">{brl(r.porDiaUtil)}</span>
            </Dica>
          ),
        footer: total?.porDiaUtil != null ? brl(total.porDiaUtil) : "—",
      });
    return c;
  }, [metrica, modo, periodoCurto, total, mostraPorDia, mostraRitmo, selo]);

  if (isLoading && !data)
    return (
      <div className="flex h-full items-center justify-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Montando as metas…
      </div>
    );
  if (isError && !data) {
    const resp = (error as { response?: { data?: { message?: string; code?: string } } } | null)
      ?.response?.data;
    /* a meta da empresa é da gerência: para quem só vê a própria carteira isto é a regra, não um defeito (sem ícone de erro) */
    if (resp?.code === "META_SO_CARTEIRA_INTEIRA")
      return (
        <div
          className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center"
          data-estado="meta-so-carteira-inteira"
        >
          <Minus className="h-6 w-6 text-foreground/55" aria-hidden />
          <p className="text-sm font-medium">A meta da empresa fica com a gerência</p>
          <p className="max-w-md text-xs text-muted-foreground">{resp.message}</p>
        </div>
      );
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center">
        <AlertCircle className="h-7 w-7 text-risk" aria-hidden />
        <p className="text-sm font-medium">Não foi possível montar as metas.</p>
        <p className="text-xs text-muted-foreground">
          {resp?.message ??
            (error instanceof Error ? error.message : "Tente novamente em instantes.")}
        </p>
      </div>
    );
  }
  if (!data)
    return (
      <div className="flex h-full items-center justify-center p-6 text-center text-sm text-muted-foreground">
        Sem dados para mostrar.
      </div>
    );

  const erroNaTroca = isError
    ? ((error as { response?: { data?: { message?: string } } } | null)?.response?.data?.message ??
      "Não foi possível trocar o período.")
    : null;

  return (
    <TooltipProvider>
      <div className="flex h-full min-h-0 flex-col overflow-hidden bg-background text-foreground">
        <div className="flex shrink-0 items-start gap-3 border-b border-hair bg-iris/[0.06] px-3 py-2">
          <div className="min-w-0 flex-1">
            <p className="text-[13px] leading-snug">{data.frase}</p>
            {erroNaTroca ? (
              <p role="alert" className="mt-0.5 text-[12px] leading-snug text-risk">
                {erroNaTroca}
              </p>
            ) : null}
          </div>
          <ChaveDeMetricaMapa />
          <Popover>
            <PopoverTrigger asChild>
              <button
                type="button"
                className="inline-flex h-7 shrink-0 items-center gap-1 rounded border border-hair bg-white/[0.04] px-2 text-[12px] text-foreground/85 hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-iris"
              >
                <HelpCircle className="h-3.5 w-3.5" aria-hidden />
                Como ler
              </button>
            </PopoverTrigger>
            <PopoverContent
              align="end"
              className="z-[100000] w-[380px] border-hair bg-[oklch(0.24_0.012_250)] text-foreground"
            >
              <p className="mb-2 text-[13px] font-semibold">Como ler este quadro</p>
              <ul className="space-y-1.5 text-[12.5px] leading-snug">
                <li>
                  A barra é o quanto da meta já foi vendido. A parte mais clara é onde o ritmo do
                  mês deve chegar.
                </li>
                <li>{data.comoLerProjecao}</li>
                <li>
                  No ano, o atingimento conta só os meses já fechados (como na aba Metas do BI); o
                  mês aberto entra na projeção do ano.
                </li>
              </ul>
              <ul className="mt-2 space-y-1 text-[12px] leading-snug text-foreground/70">
                {(Object.keys(SINAL) as SinalDaMeta[]).map((k) => (
                  <li key={k}>
                    <b className="font-semibold text-foreground/85">{SINAL[k].nome}:</b>{" "}
                    {SINAL[k].dica}
                  </li>
                ))}
              </ul>
            </PopoverContent>
          </Popover>
          <label className="flex shrink-0 items-center gap-1.5">
            <span className="text-[12px] font-semibold uppercase tracking-wider text-foreground/50">
              Ano
            </span>
            <select
              className="h-7 w-[84px] rounded border border-hair bg-white/[0.04] px-2 text-[12px] outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-iris"
              value={anoVale}
              onChange={(e) => setSel({ ano: Number(e.target.value), mes: 0 })}
            >
              {anos.map((a) => (
                <option key={a} value={a}>
                  {a}
                </option>
              ))}
            </select>
          </label>
          <label className="flex shrink-0 items-center gap-1.5">
            <span className="text-[12px] font-semibold uppercase tracking-wider text-foreground/50">
              Período
            </span>
            <select
              className="h-7 w-[170px] rounded border border-hair bg-white/[0.04] px-2 text-[12px] outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-iris"
              value={mesVale}
              onChange={(e) => setSel({ ano: anoVale, mes: Number(e.target.value) })}
            >
              <option value={0}>O ano (meses fechados)</option>
              {MESES.map((nome, i) => (
                <option
                  key={nome}
                  value={i + 1}
                  disabled={!!ayAm && anoVale === ayAm.ay && i + 1 > ayAm.am}
                >
                  {nome}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="min-h-0 flex-1">
          <DbGrid<LinhaMeta>
            cols={cols}
            rows={linhas}
            rowKey={(r) => r.chave}
            storageKey={GRADE_METAS}
            resetKey={`${data.ano}-${data.mes ?? 0}`}
            emptyText="Nenhuma indústria ativa tem meta cadastrada neste ano."
            ariaLabel="Metas por indústria"
            headerClassName="text-[12px] uppercase tracking-wider text-foreground/60"
            footerClassName="border-t border-hair bg-iris/[0.06] font-semibold"
            rowClassName={(r) => (r.sinal === "sem-meta" ? "opacity-70" : "")}
          />
        </div>

        <div className="shrink-0 border-t border-hair px-3 pb-8 pt-1 text-[12px] leading-snug text-foreground/55">
          {data.notas.length > 0 ? `${data.notas.join(" ")} ` : ""}
          Venda = pedidos P e F, valor dos itens (a mesma regra do Mapa de Vendas); só indústrias
          ativas
          {data.dadosAte ? ` · dados até ${dataBr(data.dadosAte)}` : ""} · a projeção é o ritmo já
          medido, não uma promessa
        </div>
      </div>
    </TooltipProvider>
  );
}

import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import {
  AlertTriangle,
  TrendingUp,
  PackageX,
  CheckCircle2,
  HelpCircle,
  Search,
} from "lucide-react";
import { api } from "@/lib/api";
import { SELO_EM_VALORES, inteiro } from "@/lib/metricasDosMapas";
import { useMetrica } from "./bi/painel/canvas/metrica";
import { ChaveDeMetricaMapa, SeloDoMapa } from "./MetricaDosMapas";

/* ============================================================
   SelloutWindow — O QUE O CLIENTE FEZ COM O QUE COMPROU.

   O `churn` responde "quem está indo embora". Esta janela responde outra
   pergunta, que nenhuma tela do V1 faz: **o que ele fez com o que levou.**

   ── OS DOIS PROBLEMAS QUE ELA SEPARA ──────────────────────────────────────
   · **GIRANDO SEM REPOR** — o cliente vende, mas não repõe conosco. Está
     comprando do concorrente. É perda ATIVA, e o telefonema resolve hoje.
     Medido no lab: 23 pares, **R$ 19,4 milhões**;
   · **ENCALHOU** — comprou e não revendeu. Enquanto não girar, não compra de
     novo. Problema mais lento: 11 pares, R$ 5,9 milhões.

   O primeiro manda na tela porque é 3× maior E acionável hoje (decisão de
   Hamilton, 2026-08-27).

   ── 🔴 O QUE ESTA TELA SE RECUSA A FAZER ──────────────────────────────────
   **Não chama de "encalhe" o que é ausência de informação.** 47 dos 100 pares
   são `SEM_DADO_DO_CLIENTE`: a indústria manda sell-out, mas não reporta
   AQUELE cliente. Isso quase custou uma acusação falsa de R$ 29 milhões — a
   REDE ANCORA MG apareceria como "estoque parado" sem nenhum dado que
   sustentasse.

   Esses 47 saem da lista e viram uma linha honesta no rodapé: presentes,
   contáveis, mas sem competir por atenção com o que dá para agir.

   ── E CONFESSA A PRÓPRIA COBERTURA ────────────────────────────────────────
   Metade das indústrias não manda sell-out (8 de 16), e 53 pares ficaram
   fora. A tela diz isso — senão o REP acha que está vendo a carteira inteira.

   Backend: `GET /churn/sellout` (`sellout.service.ts`, já provado).
   ============================================================ */

type SinalSellout = "ENCALHOU" | "GIRANDO_SEM_REPOR" | "EQUILIBRADO" | "SEM_DADO_DO_CLIENTE";

type ParSellout = {
  clienteId: number;
  cliente: string;
  industriaId: number;
  industria: string;
  sellIn: number;
  /** O que ele comprou de nós na janela, em peças e em pedidos distintos (E3a). A revenda só existe em R$. */
  sellInPecas: number;
  sellInPedidos: number;
  sellOut: number;
  giro: number | null;
  sinal: SinalSellout;
  mesesDeSellout: number;
  baseCurta: boolean;
  motivo: string;
};

type Resposta = {
  success: boolean;
  pares: ParSellout[];
  resumo: {
    paresAnalisados: number;
    encalhou: number;
    girandoSemRepor: number;
    equilibrado: number;
    semDadoDoCliente: number;
    valorGirandoSemRepor: number;
    valorEncalhado: number;
  };
  cobertura: {
    janelaMeses: number;
    industriasComSellout: number;
    industriasSemSellout: string[];
    paresForaPorFaltaDeSellout: number;
  };
};

/** Ordem de AÇÃO, não alfabética — a mesma lógica da Carteira em Risco.
 *  `SEM_DADO_DO_CLIENTE` não está aqui de propósito: ele não é um estado do
 *  cliente, é um estado do NOSSO conhecimento, e vive no rodapé. */
const SINAIS: {
  chave: Exclude<SinalSellout, "SEM_DADO_DO_CLIENTE">;
  rotulo: string;
  icone: typeof AlertTriangle;
  cor: string;
}[] = [
  {
    chave: "GIRANDO_SEM_REPOR",
    rotulo: "Girando sem repor",
    icone: TrendingUp,
    cor: "text-rose-400",
  },
  { chave: "ENCALHOU", rotulo: "Encalhou", icone: PackageX, cor: "text-amber-400" },
  {
    chave: "EQUILIBRADO",
    rotulo: "Equilibrado",
    icone: CheckCircle2,
    cor: "text-emerald-400",
  },
];

const brl = (v: number) =>
  v.toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
    maximumFractionDigits: 0,
  });

export function SelloutWindow() {
  const { metrica } = useMetrica();
  const [filtro, setFiltro] = React.useState<SinalSellout | "TODOS">("TODOS");
  const [busca, setBusca] = React.useState("");
  const [verSemDado, setVerSemDado] = React.useState(false);

  const { data, isLoading, isError, error } = useQuery<Resposta>({
    queryKey: ["churn", "sellout"],
    queryFn: async () => (await api.get("/churn/sellout")).data,
    /* Cruza sell-in com sell-out de 12 meses; não é dado que muda a cada
       minuto. 5 min evita refazer a cada foco de janela no MDI. */
    staleTime: 5 * 60 * 1000,
  });

  /* Os pares COM informação — os que sustentam uma ação. Separados dos sem
     dado logo aqui, porque essa divisão governa a tela inteira. */
  const comDado = React.useMemo(
    () => (data?.pares ?? []).filter((p) => p.sinal !== "SEM_DADO_DO_CLIENTE"),
    [data],
  );
  const semDado = React.useMemo(
    () => (data?.pares ?? []).filter((p) => p.sinal === "SEM_DADO_DO_CLIENTE"),
    [data],
  );

  const lista = React.useMemo(() => {
    const base = verSemDado ? semDado : comDado;
    const porSinal =
      filtro === "TODOS" || verSemDado ? base : base.filter((p) => p.sinal === filtro);
    const termo = busca.trim().toLowerCase();
    if (!termo) return porSinal;
    return porSinal.filter(
      (p) => p.cliente.toLowerCase().includes(termo) || p.industria.toLowerCase().includes(termo),
    );
  }, [comDado, semDado, verSemDado, filtro, busca]);

  if (isLoading) {
    return (
      <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
        Cruzando o que entrou com o que girou…
      </div>
    );
  }

  if (isError) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center">
        <AlertTriangle className="h-8 w-8 text-rose-400" aria-hidden />
        <p className="text-sm font-medium">Não foi possível cruzar sell-in com sell-out.</p>
        <p className="text-xs text-muted-foreground">
          {error instanceof Error ? error.message : "Tente novamente em instantes."}
        </p>
      </div>
    );
  }

  const r = data!.resumo;
  const c = data!.cobertura;

  return (
    <div className="flex h-full flex-col overflow-hidden">
      {/* ── O TOPO: o dinheiro que está indo para o concorrente ───────────── */}
      <div className="shrink-0 border-b border-border/60 px-4 py-3">
        <div className="flex flex-wrap items-end gap-x-6 gap-y-2">
          <div>
            <div className="text-2xl font-semibold tabular-nums text-rose-400">
              {brl(r.valorGirandoSemRepor)}
            </div>
            <div className="text-xs text-muted-foreground">
              girando sem repor · {r.girandoSemRepor} de {comDado.length} pares com sell-out
            </div>
            <div className="mt-0.5 text-xs font-medium text-amber-300/90">
              o cliente vende — só que não repõe com você
            </div>
          </div>

          {/* O encalhe tem destaque próprio, menor: é problema mais lento. */}
          {r.encalhou > 0 && (
            <div className="shrink-0 rounded-md border border-amber-500/30 bg-amber-500/5 px-3 py-1.5">
              <div className="flex items-center gap-1.5 whitespace-nowrap text-xs font-medium text-amber-300">
                <PackageX className="h-3.5 w-3.5 shrink-0" aria-hidden />
                {brl(r.valorEncalhado)} encalhado
              </div>
              <div className="whitespace-nowrap text-xs text-muted-foreground">
                {r.encalhou} pares · comprou e não revendeu
              </div>
            </div>
          )}
        </div>
      </div>

      {/* ── Filtros + busca ───────────────────────────────────────────────── */}
      <div className="flex shrink-0 flex-wrap items-center gap-x-1.5 gap-y-2 border-b border-border/60 px-4 py-2">
        <button
          type="button"
          onClick={() => {
            setFiltro("TODOS");
            setVerSemDado(false);
          }}
          className={`rounded px-2 py-1 text-xs transition-colors ${
            filtro === "TODOS" && !verSemDado
              ? "bg-foreground/10 font-medium text-foreground"
              : "text-muted-foreground hover:bg-foreground/5"
          }`}
        >
          Todos ({comDado.length})
        </button>
        {SINAIS.map(({ chave, rotulo, icone: Icone, cor }) => {
          const n = comDado.filter((p) => p.sinal === chave).length;
          const ativo = filtro === chave && !verSemDado;
          return (
            <button
              key={chave}
              type="button"
              onClick={() => {
                setFiltro(chave);
                setVerSemDado(false);
              }}
              className={`flex items-center gap-1 rounded px-2 py-1 text-xs transition-colors ${
                ativo
                  ? "bg-foreground/10 font-medium text-foreground"
                  : "text-muted-foreground hover:bg-foreground/5"
              }`}
            >
              <Icone className={`h-3 w-3 ${cor}`} aria-hidden />
              {rotulo} ({n})
            </button>
          );
        })}

        <span className="ml-auto flex items-center gap-2">
          <SeloDoMapa
            selo={
              metrica === "valores"
                ? undefined
                : SELO_EM_VALORES(
                    "o giro compara o que ele comprou com o que revendeu, e a indústria informa a revenda só em R$; a compra aparece na métrica escolhida, o giro e o dinheiro do topo seguem em valores",
                  )
            }
          />
          <ChaveDeMetricaMapa />
        </span>
        <div className="relative min-w-[180px]">
          <Search
            className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground"
            aria-hidden
          />
          <input
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            placeholder="Cliente ou indústria…"
            className="w-full rounded border border-border/60 bg-transparent py-1 pl-7 pr-2 text-xs outline-none placeholder:text-muted-foreground focus:border-foreground/30"
          />
        </div>
      </div>

      {/* ── A LISTA ───────────────────────────────────────────────────────── */}
      <div className="flex-1 overflow-y-auto">
        {lista.length === 0 ? (
          <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
            Nenhum par nesse recorte.
          </div>
        ) : (
          <ul className="divide-y divide-border/40">
            {lista.map((p) => {
              const meta = SINAIS.find((s) => s.chave === p.sinal);
              const Icone = meta?.icone ?? HelpCircle;
              return (
                <li
                  key={`${p.clienteId}-${p.industriaId}`}
                  className="flex items-start gap-3 px-4 py-2.5 hover:bg-foreground/[0.03]"
                >
                  <Icone
                    className={`mt-0.5 h-4 w-4 shrink-0 ${meta?.cor ?? "text-muted-foreground"}`}
                    aria-hidden
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-baseline gap-x-2">
                      <span className="text-sm font-medium text-foreground">{p.cliente}</span>
                      <span className="text-xs text-muted-foreground">× {p.industria}</span>
                      {/* ⚠️ Base curta é indício, não veredito — e a tela diz. */}
                      {p.baseCurta && (
                        <span className="rounded border border-border/60 px-1 py-px text-[12px] uppercase tracking-wide text-muted-foreground">
                          base curta · {p.mesesDeSellout}m
                        </span>
                      )}
                    </div>
                    {/* O motivo vem PRONTO do backend. A tela não recalcula
                        nem reescreve: se a frase mudar, muda no serviço. */}
                    <p className="mt-0.5 text-xs text-muted-foreground">{p.motivo}</p>
                  </div>
                  <div className="shrink-0 text-right">
                    <div className="text-sm tabular-nums text-foreground">
                      {metrica === "valores"
                        ? brl(p.sellIn)
                        : metrica === "pecas"
                          ? `${inteiro(p.sellInPecas)} peças`
                          : `${inteiro(p.sellInPedidos)} ${p.sellInPedidos === 1 ? "pedido" : "pedidos"}`}
                    </div>
                    <div className="text-xs tabular-nums text-muted-foreground">
                      {p.giro === null ? "giro —" : `giro ${p.giro.toFixed(2)}`}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {/* ── 🔴 O RODAPÉ QUE CONFESSA O QUE A TELA NÃO SABE ────────────────── */}
      <div className="shrink-0 space-y-1 border-t border-border/60 px-4 py-2 text-xs text-muted-foreground">
        {semDado.length > 0 && (
          <button
            type="button"
            onClick={() => setVerSemDado((v) => !v)}
            className="flex w-full items-center gap-1.5 text-left hover:text-foreground"
          >
            <HelpCircle className="h-3.5 w-3.5 shrink-0" aria-hidden />
            <span>
              <strong className="font-medium text-foreground">{semDado.length} pares</strong> sem
              sell-out do cliente — a indústria não reporta esses. Não é encalhe.
            </span>
            <span className="ml-auto shrink-0 underline decoration-dotted">
              {verSemDado ? "ocultar" : "ver"}
            </span>
          </button>
        )}
        {/* A cobertura NUNCA é opcional: sem ela o REP acha que está vendo a
            carteira inteira, quando metade das indústrias nem manda sell-out. */}
        {c.industriasSemSellout.length > 0 && (
          <div className="flex items-start gap-1.5" title={c.industriasSemSellout.join(" · ")}>
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400/70" aria-hidden />
            <span>
              {c.industriasSemSellout.length} de{" "}
              {c.industriasComSellout + c.industriasSemSellout.length} indústrias não mandam
              sell-out — {c.paresForaPorFaltaDeSellout} pares ficaram fora desta análise. Janela:{" "}
              {c.janelaMeses} meses.
            </span>
          </div>
        )}
      </div>
    </div>
  );
}

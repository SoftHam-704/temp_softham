/**
 * Comparativo de Clientes — dois lados (clientes ou redes de lojas), UMA indústria, item a item, lado a lado.
 * O do V1, refeito. Mantém o que o REP conhece: Referência × Alvo, escopo Cliente ou Grupo de lojas, os modos GAP e FULL
 * (agora abas), as colunas Qtd/Valor de cada lado e o Δ%, os totais no topo e o Excel. Acrescenta o que o V1 não tinha:
 * a aba "Só o Alvo" (o gap no outro sentido), a sobreposição, o valor da diferença de mix e a LEITURA DA IRIS.
 *
 * Fonte: `GET /comparativo/clientes` (SQL provado contra o cubo de Vendas, 0 centavo, clientes e redes) e
 * `GET /comparativo/leitura`. A tela só pede, mostra e exporta — não recalcula nada.
 */
import { iaLigada, useAuthStore } from "@/stores/useAuthStore";
import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import {
  AlertCircle,
  ArrowLeftRight,
  Copy,
  Download,
  Loader2,
  Minus,
  Search,
  Sparkles,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import axios from "axios";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { Dica } from "@/components/ui/dica";
import { TooltipProvider } from "@/components/ui/tooltip";
import {
  AJUDA_ABA,
  AJUDA_COLUNA,
  agruparPorLinha,
  leituraComparativo,
  matrizComparativo,
  ROTULO_ABA,
  textoParaOAlvo,
  type Aba,
  type ItemComparativo,
  type ResumoComparativo,
} from "@/lib/comparativo";
import {
  SELO_CONTA_ITENS,
  inteiro,
  pecasDoItem,
  type Metrica,
  type SeloDaJanela,
} from "@/lib/metricasDosMapas";
import { useMetrica } from "./bi/painel/canvas/metrica";
import { ChaveDeMetricaMapa, SeloDoMapa } from "./MetricaDosMapas";

interface Resposta {
  resumo: ResumoComparativo;
  itens: ItemComparativo[];
  meta: {
    tempoMs: number;
    periodo: { de: string; ate: string };
    escopo: "cliente" | "rede";
    a: string;
    b: string;
    industria: string;
  };
}
interface Leitura {
  leitura: string | null;
  acao: string | null;
  fallback: boolean;
}

const p2 = (n: number) => String(n).padStart(2, "0");
const iso = (d: Date) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
const hojeIso = () => iso(new Date());
const inicioMes = (meses: number) => {
  const d = new Date();
  return iso(new Date(d.getFullYear(), d.getMonth() - meses, 1));
};
const brl = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const brl0 = (n: number) =>
  n.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
const int = (n: number) => Math.round(n).toLocaleString("pt-BR");

const CAMPO =
  "h-7 rounded border border-hair bg-white/[0.04] px-2 text-[12px] text-foreground outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-iris";
const ROTULO = "text-[12px] font-semibold uppercase tracking-wider text-foreground/50";
const COR_A = "text-sky-400";
const COR_B = "text-violet-400";
const MAX_LINHAS = 300;
const ABAS: Aba[] = ["SO_A", "AMBOS", "SO_B", "TODOS"];

type Atalho = "12m" | "6m" | "ano" | "outro";

/** Um cartão do topo: o nome (só nos cartões dos lados) em cima e a medida embaixo. */
interface Cartao {
  nome?: string;
  medida: string;
  val: string;
  cor: string;
  ajuda: string;
  selo?: SeloDaJanela;
}

function Delta({ i, metrica }: { i: ItemComparativo; metrica: Metrica }) {
  if (i.status === "SO_A")
    return <span className="text-[12px] font-bold text-risk">Não comprou</span>;
  const d =
    metrica === "pecas" ? i.deltaPctPecas : metrica === "pedidos" ? i.deltaPctPedidos : i.deltaPct;
  if (d === null) return <span className="text-foreground/30">—</span>;
  const Icon = d > 0 ? TrendingUp : d < 0 ? TrendingDown : Minus;
  const cor = d > 0 ? "text-iris" : d < 0 ? "text-risk" : "text-foreground/50";
  return (
    <span className={`inline-flex items-center gap-1 text-[12px] font-bold ${cor}`}>
      <Icon className="h-3 w-3" aria-hidden />
      {Math.abs(d * 100).toFixed(1)}%
    </span>
  );
}

export function ComparativoClientesWindow() {
  const comIris = useAuthStore((st) => iaLigada(st.user));
  const { metrica } = useMetrica();
  const [industria, setIndustria] = React.useState("");
  const [escopo, setEscopo] = React.useState<"cliente" | "rede">("cliente");
  const [a, setA] = React.useState("");
  const [b, setB] = React.useState("");
  const [de, setDe] = React.useState(inicioMes(11));
  const [ate, setAte] = React.useState(hojeIso());
  const [aba, setAba] = React.useState<Aba>("SO_A");
  const [porLinha, setPorLinha] = React.useState(false);
  const [busca, setBusca] = React.useState("");
  const [exportando, setExportando] = React.useState(false);

  const atalho: Atalho =
    ate === hojeIso() && de === inicioMes(11)
      ? "12m"
      : ate === hojeIso() && de === inicioMes(5)
        ? "6m"
        : ate === hojeIso() && de === `${hojeIso().slice(0, 4)}-01-01`
          ? "ano"
          : "outro";
  const escolher = (k: Exclude<Atalho, "outro">) => {
    setAte(hojeIso());
    setDe(
      k === "12m" ? inicioMes(11) : k === "6m" ? inicioMes(5) : `${hojeIso().slice(0, 4)}-01-01`,
    );
  };
  const trocarEscopo = (e: "cliente" | "rede") => {
    setEscopo(e);
    setA("");
    setB("");
  };

  const { data: clientes } = useQuery({
    queryKey: ["portfolio", "clientes"],
    queryFn: async (): Promise<Array<{ value: number; label: string }>> =>
      (await api.get("/portfolio/clientes")).data?.data ?? [],
    staleTime: 5 * 60_000,
  });
  const { data: industrias } = useQuery({
    queryKey: ["estatisticas", "industrias"],
    queryFn: async (): Promise<Array<{ value: string; label: string }>> => {
      const { data } = await api.get("/aux/industrias");
      return ((data?.data ?? data ?? []) as Record<string, unknown>[])
        .map((r) => ({
          value: String(r.value ?? r.for_codigo ?? ""),
          label: String(r.label ?? r.for_nomered ?? r.for_nome ?? ""),
        }))
        .filter((o) => o.value !== "");
    },
    staleTime: 5 * 60_000,
  });
  // as redes dependem da indústria (só rede que comprou dela entra: senão a comparação sai vazia sem explicação)
  const { data: redes } = useQuery({
    queryKey: ["comparativo", "redes", industria],
    enabled: escopo === "rede" && industria !== "",
    queryFn: async (): Promise<Array<{ grupo: string; lojas: number }>> =>
      (await api.get("/comparativo/redes", { params: { industria } })).data?.data ?? [],
    staleTime: 5 * 60_000,
  });
  React.useEffect(() => {
    if (escopo === "rede") {
      setA("");
      setB("");
    }
  }, [industria, escopo]);

  const pronto = industria !== "" && a !== "" && b !== "" && a !== b && de <= ate;
  const params = { industria, escopo, a, b, de, ate };
  const { data, isFetching, isError, error } = useQuery<Resposta>({
    queryKey: ["comparativo", "clientes", industria, escopo, a, b, de, ate],
    enabled: pronto,
    queryFn: async () => (await api.get("/comparativo/clientes", { params })).data,
    staleTime: 5 * 60_000,
    retry: false,
  });
  const leitura = useQuery<Leitura>({
    queryKey: ["comparativo", "leitura", industria, escopo, a, b, de, ate],
    enabled: comIris && pronto && !!data,
    queryFn: async () => (await api.get("/comparativo/leitura", { params })).data,
    staleTime: 30 * 60_000,
    retry: false,
  });

  const nomeA = data?.meta.a ?? "Referência";
  const nomeB = data?.meta.b ?? "Alvo";
  const nomeIndustria =
    data?.meta.industria ?? industrias?.find((i) => i.value === industria)?.label ?? "";

  const lista = React.useMemo(() => {
    const base = (data?.itens ?? []).filter((i) => (aba === "TODOS" ? true : i.status === aba));
    const termo = busca.trim().toLowerCase();
    return termo
      ? base.filter(
          (i) =>
            i.cod.toLowerCase().includes(termo) ||
            (i.nome ?? "").toLowerCase().includes(termo) ||
            (i.grupo ?? "").toLowerCase().includes(termo),
        )
      : base;
  }, [data, aba, busca]);
  const visiveis = lista.slice(0, MAX_LINHAS);
  const familias = React.useMemo(
    () => (porLinha ? agruparPorLinha(visiveis) : null),
    [porLinha, visiveis],
  );

  const exportar = async () => {
    if (!data) return;
    setExportando(true);
    try {
      const { exportarExcel } = await import("@/lib/pivot/exportarExcel");
      const nome = (s: string) => s.replace(/[^A-Za-z0-9]+/g, "-");
      await exportarExcel(
        matrizComparativo(lista, nomeA, nomeB),
        `comparativo-${nome(nomeA)}-x-${nome(nomeB)}-${nome(nomeIndustria)}-${de}-${ate}.xlsx`,
      );
    } catch (e) {
      toast.error(
        `Não foi possível gerar o Excel: ${e instanceof Error ? e.message : "erro desconhecido"}`,
      );
    } finally {
      setExportando(false);
    }
  };
  const copiar = async () => {
    const t = textoParaOAlvo(data?.itens ?? [], nomeB, nomeIndustria);
    if (!t) return;
    try {
      await navigator.clipboard.writeText(t);
      toast.success("Lista copiada, sem citar a Referência.");
    } catch {
      toast.error("Não foi possível copiar. Selecione e copie a lista manualmente.");
    }
  };

  const r = data?.resumo;
  const msgErro = axios.isAxiosError(error)
    ? ((error.response?.data as { message?: string } | undefined)?.message ?? error.message)
    : error instanceof Error
      ? error.message
      : "";
  const nAba = (k: Aba) =>
    !r ? 0 : k === "SO_A" ? r.soA : k === "SO_B" ? r.soB : k === "AMBOS" ? r.ambos : r.itensTotal;
  const termo = escopo === "rede" ? "Rede" : "Cliente";

  const opcoes = (excluir: string) =>
    escopo === "rede"
      ? (redes ?? [])
          .filter((g) => g.grupo !== excluir)
          .map((g) => (
            <option key={g.grupo} value={g.grupo}>
              {g.grupo} ({g.lojas} loja{g.lojas === 1 ? "" : "s"})
            </option>
          ))
      : (clientes ?? [])
          .filter((c) => String(c.value) !== excluir)
          .map((c) => (
            <option key={c.value} value={String(c.value)}>
              {c.label}
            </option>
          ));

  /** Os cartões do topo, na métrica escolhida. Valores: os 7 de sempre. Peças e Pedidos: o lado vira UM cartão (a medida
   * escolhida); pedidos não somam entre itens, então o cartão da diferença de mix só conta itens (com selo). */
  const montarCartoes = (r: ResumoComparativo): Cartao[] => {
    const lado = (k: "a" | "b"): Cartao[] => {
      const nome = k === "a" ? nomeA : nomeB;
      const cor = k === "a" ? COR_A : COR_B;
      const v = r[k];
      if (metrica === "valores")
        return [
          {
            nome,
            medida: "Valor",
            val: brl0(v.valor),
            cor,
            ajuda: `O que ${nome} comprou da indústria no período.`,
          },
          {
            nome,
            medida: "Qtd",
            val: `${int(v.qtd)} pç`,
            cor,
            ajuda: `Peças que ${nome} comprou.`,
          },
        ];
      if (metrica === "pecas")
        return [
          {
            nome,
            medida: "Peças",
            val: `${inteiro(v.qtd)} pç`,
            cor,
            ajuda: `Peças que ${nome} comprou.`,
          },
        ];
      return [
        {
          nome,
          medida: "Pedidos",
          val: inteiro(v.pedidos),
          cor,
          ajuda: `Pedidos que ${nome} fez da indústria no período (cada pedido conta uma vez).`,
        },
      ];
    };
    const soA: Cartao =
      metrica === "valores"
        ? {
            medida: "Só a Referência",
            val: `${int(r.soA)} · ${brl0(r.valorSoA)}`,
            cor: "text-attention",
            ajuda:
              "Itens que só a Referência compra e o valor que ela leva deles: o tamanho da diferença de mix.",
          }
        : metrica === "pecas"
          ? {
              medida: "Só a Referência",
              val: `${int(r.soA)} · ${inteiro(r.pecasSoA)} pç`,
              cor: "text-attention",
              ajuda:
                "Itens que só a Referência compra e as peças que ela leva deles: o tamanho da diferença de mix.",
            }
          : {
              medida: "Só a Referência",
              val: int(r.soA),
              cor: "text-attention",
              ajuda:
                "Itens que só a Referência compra. Pedidos não somam entre itens (um pedido tem vários), então aqui só se contam os itens.",
              selo: SELO_CONTA_ITENS,
            };
    return [
      ...lado("a"),
      ...lado("b"),
      {
        medida: "SKUs encontrados",
        val: int(r.itensTotal),
        cor: "text-foreground",
        ajuda: "Itens que qualquer um dos dois comprou.",
        selo: SELO_CONTA_ITENS,
      },
      {
        medida: "Compram o mesmo",
        val: r.sobreposicao === null ? "—" : `${Math.round(r.sobreposicao * 100)}%`,
        cor: "text-iris",
        ajuda: AJUDA_COLUNA.sobreposicao,
        selo: SELO_CONTA_ITENS,
      },
      soA,
    ];
  };

  /** O número do lado na métrica de peças ou pedidos (a coluna que o servidor já mandou). */
  const doLado = (i: ItemComparativo, lado: "A" | "B") =>
    metrica === "pecas" ? (lado === "A" ? i.qtdA : i.qtdB) : lado === "A" ? i.pedA : i.pedB;
  /** Peças na linha do item mostram a fração quando existe; pedidos são sempre inteiros. */
  const fmtDoItem = (n: number) => (metrica === "pecas" ? pecasDoItem(n) : inteiro(n));

  const linha = (i: ItemComparativo) => (
    <tr key={i.cod} className="border-t border-hair hover:bg-white/[0.03]">
      <td className="px-3 py-1.5 font-mono font-semibold">{i.cod}</td>
      <td className="max-w-[300px] truncate px-2 py-1.5" title={i.nome ?? ""}>
        {i.nome ?? <span className="text-foreground/35">(não cadastrado)</span>}
      </td>
      {metrica === "valores" ? (
        <>
          <td
            className={`px-2 py-1.5 text-right font-mono tabular-nums ${i.qtdA > 0 ? COR_A : "text-foreground/30"}`}
          >
            {i.qtdA > 0 ? int(i.qtdA) : "—"}
          </td>
          <td
            className={`px-2 py-1.5 text-right font-mono tabular-nums ${i.valA > 0 ? COR_A : "text-foreground/30"}`}
          >
            {i.valA > 0 ? brl(i.valA) : "—"}
          </td>
          <td
            className={`px-2 py-1.5 text-right font-mono tabular-nums ${i.qtdB > 0 ? COR_B : "text-foreground/30"}`}
          >
            {i.qtdB > 0 ? int(i.qtdB) : "—"}
          </td>
          <td
            className={`px-2 py-1.5 text-right font-mono tabular-nums ${i.valB > 0 ? COR_B : "text-foreground/30"}`}
          >
            {i.valB > 0 ? brl(i.valB) : "—"}
          </td>
        </>
      ) : (
        <>
          <td
            className={`px-2 py-1.5 text-right font-mono tabular-nums ${doLado(i, "A") > 0 ? COR_A : "text-foreground/30"}`}
          >
            {doLado(i, "A") > 0 ? fmtDoItem(doLado(i, "A")) : "—"}
          </td>
          <td
            className={`px-2 py-1.5 text-right font-mono tabular-nums ${doLado(i, "B") > 0 ? COR_B : "text-foreground/30"}`}
          >
            {doLado(i, "B") > 0 ? fmtDoItem(doLado(i, "B")) : "—"}
          </td>
        </>
      )}
      <td className="px-3 py-1.5 text-right">
        <Delta i={i} metrica={metrica} />
      </td>
    </tr>
  );

  return (
    <TooltipProvider>
      <div className="flex h-full min-h-0 flex-col overflow-hidden bg-background text-foreground">
        <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-hair bg-white/[0.02] px-3 py-2">
          <label className="flex items-center gap-1.5">
            <span className={ROTULO}>Indústria</span>
            <select
              className={`${CAMPO} w-[160px]`}
              value={industria}
              onChange={(e) => setIndustria(e.target.value)}
            >
              <option value="">Escolha…</option>
              {(industrias ?? []).map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </label>
          <div className="flex items-center gap-1" role="group" aria-label="Escopo">
            {(
              [
                ["cliente", "Cliente"],
                ["rede", "Grupo de lojas"],
              ] as const
            ).map(([k, rot]) => (
              <button
                key={k}
                type="button"
                aria-pressed={escopo === k}
                onClick={() => trocarEscopo(k)}
                className={`${CAMPO} px-2.5 ${escopo === k ? "border-iris/50 bg-iris/15" : "hover:bg-white/10"}`}
              >
                {rot}
              </button>
            ))}
          </div>
          <label className="flex items-center gap-1.5">
            <span className={`${ROTULO} ${COR_A}`}>{termo} Referência</span>
            <select
              className={`${CAMPO} w-[200px]`}
              value={a}
              onChange={(e) => setA(e.target.value)}
              disabled={escopo === "rede" && !industria}
            >
              <option value="">
                {escopo === "rede" && !industria ? "Escolha a indústria…" : "Escolha…"}
              </option>
              {opcoes(b)}
            </select>
          </label>
          <ArrowLeftRight className="h-4 w-4 text-foreground/40" aria-hidden />
          <label className="flex items-center gap-1.5">
            <span className={`${ROTULO} ${COR_B}`}>{termo} Alvo</span>
            <select
              className={`${CAMPO} w-[200px]`}
              value={b}
              onChange={(e) => setB(e.target.value)}
              disabled={escopo === "rede" && !industria}
            >
              <option value="">
                {escopo === "rede" && !industria ? "Escolha a indústria…" : "Escolha…"}
              </option>
              {opcoes(a)}
            </select>
          </label>
          <div className="flex items-center gap-1" role="group" aria-label="Período">
            {(
              [
                ["12m", "12 meses"],
                ["6m", "6 meses"],
                ["ano", "Este ano"],
              ] as const
            ).map(([k, rot]) => (
              <button
                key={k}
                type="button"
                aria-pressed={atalho === k}
                onClick={() => escolher(k)}
                className={`${CAMPO} px-2.5 ${atalho === k ? "border-iris/50 bg-iris/15" : "hover:bg-white/10"}`}
              >
                {rot}
              </button>
            ))}
            <input
              type="date"
              aria-label="Período: data inicial"
              className={`${CAMPO} w-[116px] [color-scheme:dark]`}
              value={de}
              max={ate}
              onChange={(e) => setDe(e.target.value)}
            />
            <input
              type="date"
              aria-label="Período: data final"
              className={`${CAMPO} w-[116px] [color-scheme:dark]`}
              value={ate}
              min={de}
              onChange={(e) => setAte(e.target.value)}
            />
          </div>
          <span className="ml-auto">
            <ChaveDeMetricaMapa />
          </span>
        </div>

        {!pronto ? (
          <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 p-6 text-center text-[13px] text-foreground/60">
            <ArrowLeftRight className="h-10 w-10 opacity-30" aria-hidden />
            {escopo === "rede"
              ? "Escolha a indústria e dois grupos de lojas diferentes."
              : "Escolha a indústria e dois clientes diferentes."}
          </div>
        ) : isError ? (
          <div
            role="alert"
            className="flex min-h-0 flex-1 flex-col items-center justify-center gap-2 p-6 text-center"
          >
            <AlertCircle className="h-7 w-7 text-risk" aria-hidden />
            <p className="text-sm font-medium">Não foi possível montar o comparativo.</p>
            <p className="max-w-md text-xs text-foreground/60">{msgErro}</p>
          </div>
        ) : !r ? (
          <div className="flex min-h-0 flex-1 items-center justify-center gap-2 text-sm text-foreground/60">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Comparando…
          </div>
        ) : (
          <>
            <div className="shrink-0 space-y-1.5 border-b border-hair bg-iris/[0.05] px-3 py-2">
              <p className="text-[13px] leading-snug">
                {leituraComparativo(r, nomeA, nomeB, nomeIndustria, metrica)}
              </p>
              {leitura.isLoading ? (
                <p className="flex items-center gap-1.5 text-[12px] text-foreground/55">
                  <Sparkles className="h-3.5 w-3.5 animate-pulse text-iris" aria-hidden /> A IRIS
                  está comparando o que um leva e o outro não…
                </p>
              ) : leitura.data?.leitura ? (
                <p className="flex items-start gap-1.5 text-[13px] leading-snug">
                  <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0 text-iris" aria-hidden />
                  <span>
                    <span className="font-semibold text-iris">A IRIS vê: </span>
                    {leitura.data.leitura}
                    {leitura.data.acao ? (
                      <span className="text-foreground/85"> {leitura.data.acao}</span>
                    ) : null}
                  </span>
                </p>
              ) : null}
            </div>

            {/* os 5 do V1 (valor e quantidade de cada lado, SKUs) + os novos. Os cartões dos lados levam o nome em cima e a
                medida embaixo (E3a: com o nome longo a medida sumia na reticência). Fora de Valores, o cartão que não
                segue o seletor Métricas ganha o selo (só o ícone: o cartão é estreito; o texto vai no title). */}
            <div
              className={`grid shrink-0 grid-cols-2 gap-2 border-b border-hair px-3 py-2 sm:grid-cols-4 ${metrica === "valores" ? "xl:grid-cols-7" : "xl:grid-cols-5"}`}
            >
              {montarCartoes(r).map(({ nome, medida, val, cor, ajuda, selo }) => (
                <Dica key={`${nome ?? ""}|${medida}`} texto={ajuda} lado="bottom">
                  <div className="cursor-help rounded border border-hair bg-white/[0.02] px-2.5 py-1.5">
                    <div className="flex items-start justify-between gap-1">
                      <div className="min-w-0">
                        {nome ? (
                          <div className={`${ROTULO} break-words leading-tight`} title={nome}>
                            {nome}
                          </div>
                        ) : null}
                        <div className={`${ROTULO} leading-tight`}>{medida}</div>
                      </div>
                      {metrica !== "valores" ? <SeloDoMapa selo={selo} soIcone /> : null}
                    </div>
                    <div
                      className={`truncate font-mono text-[15px] font-semibold tabular-nums ${cor}`}
                    >
                      {val}
                    </div>
                  </div>
                </Dica>
              ))}
            </div>

            <div className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-hair px-3 py-1.5">
              {ABAS.map((k) => (
                <Dica key={k} texto={AJUDA_ABA[k]}>
                  <button
                    type="button"
                    aria-pressed={aba === k}
                    onClick={() => setAba(k)}
                    className={`rounded border px-2.5 py-1 text-[12px] focus-visible:outline focus-visible:outline-2 focus-visible:outline-iris ${
                      aba === k
                        ? "border-iris/50 bg-iris/15 text-foreground"
                        : "border-hair text-foreground/70 hover:bg-white/[0.06]"
                    }`}
                  >
                    {ROTULO_ABA[k]} ({nAba(k).toLocaleString("pt-BR")})
                  </button>
                </Dica>
              ))}
              <label className="ml-2 flex cursor-pointer items-center gap-1.5 text-[12px] text-foreground/70">
                <input
                  type="checkbox"
                  checked={porLinha}
                  onChange={(e) => setPorLinha(e.target.checked)}
                  className="accent-[oklch(0.73_0.1_155)]"
                />
                Por linha de produto
              </label>
              <div className="relative ml-auto min-w-[10rem]">
                <Search
                  className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-foreground/40"
                  aria-hidden
                />
                <input
                  value={busca}
                  onChange={(e) => setBusca(e.target.value)}
                  placeholder="Código, nome ou linha"
                  className={`${CAMPO} w-full pl-7`}
                />
              </div>
              <Dica texto="Copia os itens que a Referência leva e o Alvo não, por linha, SEM citar a Referência e sem valores — para colar numa mensagem ao Alvo. Um cliente nunca deve saber o que outro compra.">
                <button
                  type="button"
                  onClick={copiar}
                  disabled={r.soA === 0}
                  className={`${CAMPO} inline-flex items-center gap-1 hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-40`}
                >
                  <Copy className="h-3.5 w-3.5" aria-hidden /> Copiar o que falta ao Alvo
                </button>
              </Dica>
              <Dica texto="Leva para o Excel a lista da aba que está aberta, inteira.">
                <button
                  type="button"
                  onClick={exportar}
                  disabled={exportando || lista.length === 0}
                  className={`${CAMPO} inline-flex items-center gap-1 hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-40`}
                >
                  <Download className="h-3.5 w-3.5" aria-hidden /> Excel
                </button>
              </Dica>
            </div>

            <div className={`min-h-0 flex-1 overflow-auto ${isFetching ? "opacity-60" : ""}`}>
              <table className="w-full min-w-[860px] border-collapse text-[12px]">
                <thead className="sticky top-0 z-10 bg-[oklch(0.17_0.02_220)] text-[12px] uppercase tracking-wider text-foreground/60">
                  <tr>
                    <th className="px-3 py-1.5 text-left font-semibold">Código</th>
                    <th className="px-2 py-1.5 text-left font-semibold">Descrição</th>
                    {metrica === "valores" ? (
                      <>
                        <th className={`px-2 py-1.5 text-right font-semibold ${COR_A}`}>
                          Ref. Qtd
                        </th>
                        <th className={`px-2 py-1.5 text-right font-semibold ${COR_A}`}>
                          Ref. Valor
                        </th>
                        <th className={`px-2 py-1.5 text-right font-semibold ${COR_B}`}>
                          Alvo Qtd
                        </th>
                        <th className={`px-2 py-1.5 text-right font-semibold ${COR_B}`}>
                          Alvo Valor
                        </th>
                      </>
                    ) : (
                      <>
                        <Dica
                          texto={
                            metrica === "pedidos"
                              ? AJUDA_COLUNA.pedidos
                              : "Peças que a Referência comprou do item no período."
                          }
                        >
                          <th
                            className={`cursor-help px-2 py-1.5 text-right font-semibold ${COR_A}`}
                          >
                            Ref. {metrica === "pecas" ? "Peças" : "Pedidos"}
                          </th>
                        </Dica>
                        <Dica
                          texto={
                            metrica === "pedidos"
                              ? AJUDA_COLUNA.pedidos
                              : "Peças que o Alvo comprou do item no período."
                          }
                        >
                          <th
                            className={`cursor-help px-2 py-1.5 text-right font-semibold ${COR_B}`}
                          >
                            Alvo {metrica === "pecas" ? "Peças" : "Pedidos"}
                          </th>
                        </Dica>
                      </>
                    )}
                    <Dica
                      texto={
                        metrica === "pecas"
                          ? AJUDA_COLUNA.deltaPecas
                          : metrica === "pedidos"
                            ? AJUDA_COLUNA.deltaPedidos
                            : AJUDA_COLUNA.delta
                      }
                    >
                      <th className="cursor-help px-3 py-1.5 text-right font-semibold">
                        Δ{" "}
                        {metrica === "valores"
                          ? "Valor"
                          : metrica === "pecas"
                            ? "Peças"
                            : "Pedidos"}
                      </th>
                    </Dica>
                  </tr>
                </thead>
                <tbody>
                  {familias
                    ? familias.map((f) => (
                        <React.Fragment key={f.grupo}>
                          <tr className="bg-white/[0.04]">
                            <td
                              colSpan={metrica === "valores" ? 7 : 5}
                              className="px-3 py-1 text-[12px] font-semibold"
                            >
                              {f.grupo}
                              <span className="ml-2 font-normal text-foreground/55">
                                {f.itens.length} {f.itens.length === 1 ? "item" : "itens"}
                                {metrica === "pedidos" ? null : (
                                  <>
                                    {" "}
                                    ·{" "}
                                    <span className={COR_A}>
                                      {metrica === "valores" ? brl0(f.valA) : inteiro(f.qtdA)}
                                    </span>{" "}
                                    ·{" "}
                                    <span className={COR_B}>
                                      {metrica === "valores" ? brl0(f.valB) : inteiro(f.qtdB)}
                                    </span>
                                  </>
                                )}
                              </span>
                            </td>
                          </tr>
                          {f.itens.map(linha)}
                        </React.Fragment>
                      ))
                    : visiveis.map(linha)}
                </tbody>
              </table>
              {lista.length === 0 ? (
                <p className="px-3 py-6 text-center text-[12.5px] text-foreground/50">
                  Nenhum item neste recorte.
                </p>
              ) : null}
              {lista.length > MAX_LINHAS ? (
                <p className="px-3 py-2 text-[12px] text-foreground/50">
                  Mostrando os {MAX_LINHAS} primeiros de {lista.length.toLocaleString("pt-BR")}. O
                  Excel leva a lista inteira desta aba.
                </p>
              ) : null}
            </div>

            <div className="shrink-0 truncate border-t border-hair px-3 py-1 text-[12px] leading-snug text-foreground/50">
              {escopo === "rede"
                ? `Cada lado soma as lojas da rede que são da sua carteira — ${nomeA}: ${r.a.lojas} loja${r.a.lojas === 1 ? "" : "s"} com compra · ${nomeB}: ${r.b.lojas} · `
                : ""}
              venda = P + F, soma dos itens · ordem: o que mais pesa primeiro · {data?.meta.tempoMs}{" "}
              ms
            </div>
          </>
        )}
      </div>
    </TooltipProvider>
  );
}

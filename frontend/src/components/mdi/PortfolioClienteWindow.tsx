/**
 * Portfólio do cliente — o que ele compra, o que comprava e parou, e o que nunca comprou do catálogo de uma indústria.
 * (Substitui, num só lugar, Itens Nunca Comprados, Itens que Deixaram de Ser Comprados, Gap de Catálogo, Cobertura de
 * Portfólio e Mapa de Oportunidades do V1.)
 *
 * Fonte: `GET /portfolio/cliente` — SQL provado pelo dba contra o cubo de Vendas (0 centavo). Um cliente por vez, da
 * carteira do REP (carteira inteira × catálogo dá centenas de milhares de linhas). A tela só pede, mostra e exporta:
 * cobertura, críticos e status vêm prontos do backend; nada é recalculado nem projetado (não há "receita potencial").
 */
import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { AlertCircle, Download, Copy, HelpCircle, Loader2, Search } from "lucide-react";
import axios from "axios";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { Dica } from "@/components/ui/dica";
import { TooltipProvider } from "@/components/ui/tooltip";
import {
  AJUDA_ABA,
  AJUDA_COBERTURA,
  AJUDA_COLUNA,
  leituraPortfolio,
  matrizPortfolio,
  textoCriticos,
  ROTULO_STATUS,
  type ItemPortfolio,
  type ResumoPortfolio,
} from "@/lib/portfolio";
import { ROTULO_COLUNA, inteiro, pecasDoItem, type Metrica } from "@/lib/metricasDosMapas";
import { useMetrica } from "./bi/painel/canvas/metrica";
import { ChaveDeMetricaMapa } from "./MetricaDosMapas";

type Aba = "criticos" | "DEIXOU_DE_COMPRAR" | "NUNCA_COMPROU" | "COMPRA_ATUAL";

interface Resposta {
  resumo: ResumoPortfolio;
  itens: ItemPortfolio[];
  meta: {
    tempoMs: number;
    periodo: { de: string; ate: string; historico: string };
    nuncaOcultos: number;
  };
}

const p2 = (n: number) => String(n).padStart(2, "0");
const hojeIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
};
const brl = (n: number) =>
  n.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
const dataBR = (iso: string | null) => (iso ? iso.split("-").reverse().join("/") : "—");

/** O número do item na métrica escolhida (a coluna que o servidor já mandou); sem compra, o traço de sempre. */
const doItem = (i: ItemPortfolio, m: Metrica): string => {
  const v = m === "pecas" ? i.qtdPeriodo : m === "pedidos" ? i.pedidosPeriodo : i.valorPeriodo;
  if (!(v > 0)) return "—";
  return m === "valores" ? brl(v) : m === "pecas" ? pecasDoItem(v) : inteiro(v);
};

const CAMPO =
  "h-7 rounded border border-hair bg-white/[0.04] px-2 text-[12px] text-foreground outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-iris";
const ROTULO = "text-[12px] font-semibold uppercase tracking-wider text-foreground/50";
const MAX_LINHAS = 200;

export function PortfolioClienteWindow() {
  const { metrica } = useMetrica();
  const hoje = React.useMemo(hojeIso, []);
  const [cliente, setCliente] = React.useState("");
  const [industria, setIndustria] = React.useState("");
  const [de, setDe] = React.useState(`${hoje.slice(0, 4)}-01-01`);
  const [ate, setAte] = React.useState(hoje);
  const [aba, setAba] = React.useState<Aba>("criticos");
  const [busca, setBusca] = React.useState("");
  const [exportando, setExportando] = React.useState(false);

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

  const pronto = cliente !== "" && industria !== "" && de !== "" && ate !== "" && de <= ate;
  const { data, isFetching, isError, error } = useQuery<Resposta>({
    queryKey: ["portfolio", "cliente", cliente, industria, de, ate],
    enabled: pronto,
    queryFn: async () =>
      (await api.get("/portfolio/cliente", { params: { cliente, industria, de, ate } })).data,
    staleTime: 5 * 60_000,
  });

  const nomeCliente = clientes?.find((c) => String(c.value) === cliente)?.label ?? "";
  const nomeIndustria = industrias?.find((i) => i.value === industria)?.label ?? "";

  const lista = React.useMemo(() => {
    const itens = data?.itens ?? [];
    const base =
      aba === "criticos" ? itens.filter((i) => i.critico) : itens.filter((i) => i.status === aba);
    const termo = busca.trim().toLowerCase();
    const filtrado = termo
      ? base.filter(
          (i) =>
            i.cod.toLowerCase().includes(termo) || (i.nome ?? "").toLowerCase().includes(termo),
        )
      : base;
    // ordem de trabalho: o que mais vende no mercado, depois o que o cliente já levou
    const medida = (i: ItemPortfolio) =>
      metrica === "pecas"
        ? i.qtdPeriodo
        : metrica === "pedidos"
          ? i.pedidosPeriodo
          : i.valorPeriodo;
    return [...filtrado].sort(
      (a, b) =>
        b.clientesCompram - a.clientesCompram ||
        medida(b) - medida(a) ||
        a.cod.localeCompare(b.cod),
    );
  }, [data, aba, busca, metrica]);

  const exportar = async () => {
    if (!data) return;
    setExportando(true);
    try {
      const { exportarExcel } = await import("@/lib/pivot/exportarExcel");
      await exportarExcel(
        matrizPortfolio(lista),
        `portfolio_${nomeCliente.replace(/[^A-Za-z0-9]+/g, "-")}_${nomeIndustria.replace(/[^A-Za-z0-9]+/g, "-")}_${de}_a_${ate}.xlsx`,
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
    const t = textoCriticos(data?.itens ?? [], nomeCliente);
    if (!t) return;
    try {
      await navigator.clipboard.writeText(t);
      toast.success("Lista dos itens críticos copiada.");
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

  const ABAS: Array<{ id: Aba; rotulo: string; n: number }> = r
    ? [
        { id: "criticos", rotulo: "Críticos", n: r.criticos },
        { id: "DEIXOU_DE_COMPRAR", rotulo: "Deixou de comprar", n: r.deixouDeComprar },
        { id: "NUNCA_COMPROU", rotulo: "Nunca comprou", n: r.nuncaComprou },
        { id: "COMPRA_ATUAL", rotulo: "Compra", n: r.compraAtual + r.foraDoCatalogo },
      ]
    : [];

  return (
    <TooltipProvider>
      <div className="flex h-full min-h-0 flex-col overflow-hidden bg-background text-foreground">
        {/* filtros */}
        <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-hair bg-white/[0.02] px-3 py-2">
          <label className="flex items-center gap-1.5">
            <span className={ROTULO}>Cliente</span>
            <select
              className={`${CAMPO} w-[230px]`}
              value={cliente}
              onChange={(e) => setCliente(e.target.value)}
            >
              <option value="">Escolha um cliente da sua carteira…</option>
              {(clientes ?? []).map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </select>
          </label>
          <label className="flex items-center gap-1.5">
            <span className={ROTULO}>Indústria</span>
            <select
              className={`${CAMPO} w-[180px]`}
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
          <label className="flex items-center gap-1">
            <span className={ROTULO}>De</span>
            <input
              type="date"
              className={`${CAMPO} w-[118px] [color-scheme:dark]`}
              value={de}
              max={ate}
              onChange={(e) => setDe(e.target.value)}
            />
          </label>
          <label className="flex items-center gap-1">
            <span className={ROTULO}>Até</span>
            <input
              type="date"
              className={`${CAMPO} w-[118px] [color-scheme:dark]`}
              value={ate}
              min={de}
              onChange={(e) => setAte(e.target.value)}
            />
          </label>
          <span className="text-[12px] text-foreground/45">
            “Comprou” = vendeu no período; “deixou de comprar” = comprou desde jan/2025 e não neste
            período.
          </span>
          <span className="ml-auto">
            <ChaveDeMetricaMapa />
          </span>
        </div>

        {!pronto ? (
          <div className="flex min-h-0 flex-1 items-center justify-center p-6 text-center text-[13px] text-foreground/60">
            Escolha o cliente e a indústria para ver o que ele compra, o que parou e o que nunca
            comprou.
          </div>
        ) : isError ? (
          <div
            role="alert"
            className="flex min-h-0 flex-1 flex-col items-center justify-center gap-2 p-6 text-center"
          >
            <AlertCircle className="h-7 w-7 text-risk" aria-hidden />
            <p className="text-sm font-medium">Não foi possível montar o portfólio.</p>
            <p className="max-w-md text-xs text-foreground/60">{msgErro}</p>
          </div>
        ) : !r ? (
          <div className="flex min-h-0 flex-1 items-center justify-center gap-2 text-sm text-foreground/60">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Montando o portfólio…
          </div>
        ) : (
          <>
            <div className="shrink-0 border-b border-hair bg-iris/[0.06] px-3 py-2 text-[13px] leading-snug">
              {leituraPortfolio(r, nomeCliente, nomeIndustria)}
              <Dica texto={AJUDA_COBERTURA} lado="bottom">
                <button
                  type="button"
                  aria-label="O que é cobertura?"
                  className="ml-1.5 inline-flex translate-y-0.5 cursor-help text-foreground/50 hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-iris"
                >
                  <HelpCircle className="h-4 w-4" aria-hidden />
                </button>
              </Dica>
              {data?.meta.nuncaOcultos ? (
                <span className="ml-1 text-foreground/50">
                  (lista de “nunca comprou” mostra os mais vendidos;{" "}
                  {data.meta.nuncaOcultos.toLocaleString("pt-BR")} ficam de fora)
                </span>
              ) : null}
            </div>

            <div className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-hair px-3 py-1.5">
              {ABAS.map((a) => (
                <Dica key={a.id} texto={a.id === "criticos" ? AJUDA_ABA.criticos : AJUDA_ABA[a.id]}>
                  <button
                    type="button"
                    aria-pressed={aba === a.id}
                    onClick={() => setAba(a.id)}
                    className={`rounded border px-2.5 py-1 text-[12px] focus-visible:outline focus-visible:outline-2 focus-visible:outline-iris ${
                      aba === a.id
                        ? "border-iris/50 bg-iris/15 text-foreground"
                        : "border-hair text-foreground/70 hover:bg-white/[0.06]"
                    }`}
                  >
                    {a.rotulo} ({a.n.toLocaleString("pt-BR")})
                  </button>
                </Dica>
              ))}
              <div className="relative ml-auto min-w-[11rem]">
                <Search
                  className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-foreground/40"
                  aria-hidden
                />
                <input
                  value={busca}
                  onChange={(e) => setBusca(e.target.value)}
                  placeholder="Código ou nome do item"
                  className={`${CAMPO} w-full pl-7`}
                />
              </div>
              <Dica texto="Copia a lista dos críticos mais vendidos, só com fatos (sem preço), para você colar numa mensagem.">
                <button
                  type="button"
                  onClick={copiar}
                  disabled={r.criticos === 0}
                  className={`${CAMPO} inline-flex items-center gap-1 hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-40`}
                >
                  <Copy className="h-3.5 w-3.5" aria-hidden /> Copiar críticos
                </button>
              </Dica>
              <Dica texto="Leva para o Excel a lista da aba que está aberta, inteira (a tela mostra só os primeiros).">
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

            <div className={`min-h-0 flex-1 overflow-y-auto ${isFetching ? "opacity-60" : ""}`}>
              <table className="w-full border-collapse text-[12px]">
                <thead className="sticky top-0 bg-[oklch(0.17_0.02_220)] text-[12px] uppercase tracking-wider text-foreground/60">
                  <tr>
                    <th className="px-3 py-1.5 text-left font-semibold">Código</th>
                    <th className="px-2 py-1.5 text-left font-semibold">Item</th>
                    <Dica texto={AJUDA_COLUNA.curva}>
                      <th className="cursor-help px-2 py-1.5 text-center font-semibold">Curva</th>
                    </Dica>
                    <Dica texto={AJUDA_COLUNA.clientes}>
                      <th className="cursor-help px-2 py-1.5 text-right font-semibold">
                        Clientes que compram
                      </th>
                    </Dica>
                    <Dica texto={AJUDA_COLUNA[metrica === "valores" ? "valor" : metrica]}>
                      <th className="cursor-help px-2 py-1.5 text-right font-semibold">
                        {metrica === "valores"
                          ? "Valor no período"
                          : `${ROTULO_COLUNA[metrica]} no período`}
                      </th>
                    </Dica>
                    <Dica texto={AJUDA_COLUNA.ultima}>
                      <th className="cursor-help px-2 py-1.5 text-right font-semibold">
                        Última compra
                      </th>
                    </Dica>
                    <Dica texto={AJUDA_COLUNA.pedidosSemOItem}>
                      <th className="cursor-help px-3 py-1.5 text-right font-semibold">
                        Pedidos sem o item
                      </th>
                    </Dica>
                  </tr>
                </thead>
                <tbody>
                  {lista.slice(0, MAX_LINHAS).map((i) => (
                    <tr key={i.cod} className="border-t border-hair hover:bg-white/[0.03]">
                      <td className="px-3 py-1.5 font-mono">{i.cod}</td>
                      <td
                        className="max-w-[360px] truncate px-2 py-1.5"
                        title={i.nome ?? "(não cadastrado)"}
                      >
                        {i.nome ?? <span className="text-foreground/40">(não cadastrado)</span>}
                      </td>
                      <td
                        className={`px-2 py-1.5 text-center font-mono ${i.curva === "A" ? "font-semibold text-iris" : "text-foreground/50"}`}
                      >
                        {i.curva ?? "—"}
                      </td>
                      <td className="px-2 py-1.5 text-right font-mono tabular-nums">
                        {i.clientesCompram.toLocaleString("pt-BR")}
                      </td>
                      <td className="px-2 py-1.5 text-right font-mono tabular-nums">
                        {doItem(i, metrica)}
                      </td>
                      <td className="px-2 py-1.5 text-right font-mono tabular-nums">
                        {dataBR(i.ultimaCompra)}
                      </td>
                      <td className="px-3 py-1.5 text-right font-mono tabular-nums">
                        {i.pedidosSemOItem ?? "—"}
                      </td>
                    </tr>
                  ))}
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

            <div className="shrink-0 border-t border-hair px-3 py-1 text-[12px] leading-snug text-foreground/50">
              {r.itensCatalogo.toLocaleString("pt-BR")} itens no catálogo ·{" "}
              {metrica === "valores"
                ? `valor no período ${brl(r.valorPeriodo)}`
                : metrica === "pecas"
                  ? `${inteiro(r.pecasPeriodo)} peças no período`
                  : `${inteiro(r.pedidosPeriodo)} ${r.pedidosPeriodo === 1 ? "pedido" : "pedidos"} no período (cada pedido conta uma vez)`}
              {r.ritmoDias !== null ? ` · compra a cada ${r.ritmoDias} dias` : ""} · venda = P + F,
              soma dos itens · crítico = classe A da indústria que ele não comprou no período ·{" "}
              {data?.meta.tempoMs} ms
            </div>
          </>
        )}
      </div>
    </TooltipProvider>
  );
}

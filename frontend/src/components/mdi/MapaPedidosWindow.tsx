/**
 * Mapa de Pedidos — a lista de vendas do período, por indústria, e o que está EM ABERTO há dias.
 * (O "Mapa de Pedidos" do V1, refeito.) Clicar num pedido abre as linhas dele ao lado.
 *
 * Fonte: `GET /estatisticas/pedidos` — provado contra o Mapa de Vendas (mesmo líquido, até o centavo). Só venda
 * (P em aberto e F faturado): cotação nunca aparece. O que o V1 não fazia e é o ponto da tela: pedido em aberto há
 * mais de N dias, sem faturar — o que a indústria deixou parado.
 */
import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import {
  AlertCircle,
  ChevronDown,
  ChevronRight,
  Download,
  HelpCircle,
  Loader2,
  Search,
  TriangleAlert,
} from "lucide-react";
import axios from "axios";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { Dica } from "@/components/ui/dica";
import { TooltipProvider } from "@/components/ui/tooltip";
import {
  PERIODOS_SIMPLES,
  intervaloDoPeriodo,
  periodoAtivo,
  type IdPeriodoSimples,
} from "@/lib/pivot/modoSimples";
import {
  AJUDA,
  LIMITES_ABERTO,
  LIMITE_PADRAO,
  ROTULO_SITUACAO,
  agruparPorIndustria,
  estaParado,
  filtrarPedidos,
  matrizPedidos,
  type FiltroSituacao,
  type LinhaPedido,
  type ResumoPedidos,
} from "@/lib/mapaPedidos";
import { SELO_EM_VALORES, inteiro, pecasDoItem } from "@/lib/metricasDosMapas";
import { useMetrica } from "./bi/painel/canvas/metrica";
import { ChaveDeMetricaMapa, SeloDoMapa } from "./MetricaDosMapas";

interface Resposta {
  data: LinhaPedido[];
  /** O resumo e a frase de cada limite de "parado" (7, 15, 30), prontos do servidor. */
  resumos: Record<string, ResumoPedidos>;
  meta: {
    total: number;
    truncado: boolean;
    limite: number;
    referencia: string | null;
    tempoMs: number;
  };
}
interface ItemDoPedido {
  codigo: string;
  nome: string | null;
  qtd: number;
  preco_tabela: number;
  preco_liquido: number;
  /** D1…D10, na ordem em que foram aplicados (0 = não houve). */
  descontos: number[];
  bruto: number;
  liquido: number;
}

const p2 = (n: number) => String(n).padStart(2, "0");
const hojeIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
};
const brl = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const dataBR = (iso: string | null) => (iso ? iso.split("-").reverse().join("/") : "—");

const CAMPO =
  "h-8 rounded border border-hair bg-white/[0.04] px-2 text-[13px] text-foreground outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-iris";
const ROTULO = "text-[12px] font-medium text-foreground/60";
const MAX_LINHAS = 500;
const PERIODOS: IdPeriodoSimples[] = ["este-mes", "mes-passado", "este-ano", "ano-passado"];

export function MapaPedidosWindow() {
  const { metrica } = useMetrica();
  const hoje = React.useMemo(hojeIso, []);
  /* O período NÃO é engessado: botões em palavras e campos de data preenchem o mesmo par (início, fim). */
  const [dataIni, setDataIni] = React.useState(() => intervaloDoPeriodo("este-mes", hojeIso()).ini);
  const [dataFim, setDataFim] = React.useState(() => intervaloDoPeriodo("este-mes", hojeIso()).fim);
  const [industria, setIndustria] = React.useState("");
  const [vendedor, setVendedor] = React.useState("");
  const [situacao, setSituacao] = React.useState<FiltroSituacao>("todos");
  const [soParados, setSoParados] = React.useState(false);
  const [limiteDias, setLimiteDias] = React.useState<number>(LIMITE_PADRAO);
  const [termo, setTermo] = React.useState("");
  const [abertos, setAbertos] = React.useState<ReadonlySet<string>>(new Set());
  const [exportando, setExportando] = React.useState(false);

  const ini = dataIni;
  const fim = dataFim;
  const periodoValido = ini.length === 10 && fim.length === 10 && ini <= fim;
  const escolherPalavra = (id: IdPeriodoSimples) => {
    const p = intervaloDoPeriodo(id, hoje);
    setDataIni(p.ini);
    setDataFim(p.fim);
  };
  const palavraAtiva = periodoAtivo(ini, fim, hoje);
  const alternarPedido = (chave: string) =>
    setAbertos((a) => {
      const n = new Set(a);
      if (n.has(chave)) n.delete(chave);
      else n.add(chave);
      return n;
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
  const { data: vendedores } = useQuery({
    queryKey: ["aux", "vendedores"],
    queryFn: async (): Promise<Array<{ value: string; label: string }>> => {
      const { data } = await api.get("/aux/vendedores");
      return ((data?.data ?? data ?? []) as Record<string, unknown>[])
        .map((r) => ({
          value: String(r.value ?? r.ven_codigo ?? ""),
          label: String(r.label ?? r.ven_nome ?? ""),
        }))
        .filter((o) => o.value !== "");
    },
    staleTime: 5 * 60_000,
  });

  const { data, isLoading, isError, error, isFetching } = useQuery<Resposta>({
    queryKey: ["estatisticas", "pedidos", ini, fim, industria, vendedor],
    queryFn: async () => {
      const { data } = await api.get("/estatisticas/pedidos", {
        params: {
          de: ini,
          ate: fim,
          ...(industria ? { industria } : {}),
          ...(vendedor ? { vendedor } : {}),
        },
      });
      return data as Resposta;
    },
    enabled: periodoValido,
    staleTime: 2 * 60_000,
  });

  const todas = data?.data ?? [];
  const resumo = data?.resumos[String(limiteDias)];
  /* O alerta de 'parado' só existe onde o faturamento é baixado (no laboratório 99% ficam em P para sempre): quem diz é o servidor. */
  const alerta = resumo?.faturamento_registrado ?? true;
  const lista = React.useMemo(
    () => filtrarPedidos(todas, { situacao, soParados: soParados && alerta, limiteDias, termo }),
    [todas, situacao, soParados, alerta, limiteDias, termo],
  );
  const grupos = React.useMemo(() => {
    // limita o que desenha (o Excel leva tudo): corta por linhas, mantendo a ordem por indústria
    let restante = MAX_LINHAS;
    return agruparPorIndustria(lista).map((g) => {
      const mostradas = g.linhas.slice(0, Math.max(0, restante));
      restante -= mostradas.length;
      return { ...g, mostradas };
    });
  }, [lista]);

  const exportar = async () => {
    setExportando(true);
    try {
      const { exportarExcel } = await import("@/lib/pivot/exportarExcel");
      await exportarExcel(matrizPedidos(lista), `mapa-de-pedidos_${ini}_a_${fim}.xlsx`);
    } catch (e) {
      toast.error(
        `Não foi possível gerar o Excel: ${e instanceof Error ? e.message : "erro desconhecido"}`,
      );
    } finally {
      setExportando(false);
    }
  };

  const msgErro = axios.isAxiosError(error)
    ? ((error.response?.data as { message?: string } | undefined)?.message ?? error.message)
    : error instanceof Error
      ? error.message
      : "";

  return (
    <TooltipProvider>
      <div className="flex h-full min-h-0 flex-col overflow-hidden bg-background text-foreground">
        {/* filtros */}
        <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-hair bg-white/[0.02] px-3 py-2">
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Período">
            <span className={ROTULO}>Período:</span>
            {PERIODOS.map((id) => (
              <button
                key={id}
                type="button"
                aria-pressed={palavraAtiva === id}
                onClick={() => escolherPalavra(id)}
                className={`h-8 rounded border px-3 text-[13px] focus-visible:outline focus-visible:outline-2 focus-visible:outline-iris ${
                  palavraAtiva === id
                    ? "border-iris/60 bg-iris/15 font-medium"
                    : "border-hair bg-white/[0.04] text-foreground/80 hover:bg-white/10"
                }`}
              >
                {PERIODOS_SIMPLES.find((p) => p.id === id)?.rotulo}
              </button>
            ))}
            <label className="ml-1 flex items-center gap-1">
              <span className={ROTULO}>De</span>
              <input
                type="date"
                aria-label="Período: data inicial"
                className={`${CAMPO} w-[128px] [color-scheme:dark]`}
                value={dataIni}
                max={dataFim || undefined}
                onChange={(e) => setDataIni(e.target.value)}
              />
            </label>
            <label className="flex items-center gap-1">
              <span className={ROTULO}>Até</span>
              <input
                type="date"
                aria-label="Período: data final"
                className={`${CAMPO} w-[128px] [color-scheme:dark]`}
                value={dataFim}
                min={dataIni || undefined}
                onChange={(e) => setDataFim(e.target.value)}
              />
            </label>
          </div>
          <label className="flex items-center gap-1.5">
            <span className={ROTULO}>Indústria:</span>
            <select
              className={`${CAMPO} w-[170px]`}
              value={industria}
              onChange={(e) => setIndustria(e.target.value)}
            >
              <option value="">Todas</option>
              {(industrias ?? []).map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </label>
          <label className="flex items-center gap-1.5">
            <span className={ROTULO}>Vendedor:</span>
            <select
              className={`${CAMPO} w-[150px]`}
              value={vendedor}
              onChange={(e) => setVendedor(e.target.value)}
            >
              <option value="">Todos</option>
              {(vendedores ?? []).map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </label>
          <span className="ml-auto flex items-center gap-2">
            <SeloDoMapa
              selo={
                metrica === "pedidos"
                  ? SELO_EM_VALORES(
                      "cada linha é um pedido, então a coluna de valor continua em R$; o seletor Métricas comanda os totais e a frase de abertura",
                    )
                  : undefined
              }
            />
            <ChaveDeMetricaMapa />
          </span>
        </div>

        {!periodoValido ? (
          <div
            role="alert"
            className="flex min-h-0 flex-1 items-center justify-center p-6 text-center text-[13.5px] text-foreground/70"
          >
            Escolha as duas datas. A data inicial não pode ser depois da final.
          </div>
        ) : isLoading ? (
          <div className="flex min-h-0 flex-1 items-center justify-center gap-2 text-sm text-foreground/60">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Buscando os pedidos…
          </div>
        ) : isError ? (
          <div
            role="alert"
            className="flex min-h-0 flex-1 flex-col items-center justify-center gap-2 p-6 text-center"
          >
            <AlertCircle className="h-7 w-7 text-risk" aria-hidden />
            <p className="text-sm font-medium">Não foi possível listar os pedidos.</p>
            <p className="max-w-md text-xs text-foreground/60">{msgErro}</p>
          </div>
        ) : (
          <>
            <div className="shrink-0 border-b border-hair bg-iris/[0.06] px-3 py-2 text-[14px] leading-snug">
              {metrica === "valores" ? resumo?.leitura : resumo?.leituras[metrica]}
            </div>
            {data?.meta.truncado ? (
              <div
                role="alert"
                className="flex shrink-0 items-center gap-2 border-b border-hair bg-risk/10 px-3 py-1 text-[12.5px]"
              >
                <TriangleAlert className="h-3.5 w-3.5 shrink-0 text-risk" aria-hidden />O período
                tem {data.meta.total.toLocaleString("pt-BR")} pedidos e a tela traz só os primeiros{" "}
                {data.meta.limite.toLocaleString("pt-BR")}. Escolha uma indústria ou um período
                menor.
              </div>
            ) : null}

            <div className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-hair px-3 py-1.5">
              {(["todos", "P", "F"] as FiltroSituacao[]).map((s) => (
                <button
                  key={s}
                  type="button"
                  aria-pressed={situacao === s}
                  onClick={() => setSituacao(s)}
                  className={`h-8 rounded border px-3 text-[13px] focus-visible:outline focus-visible:outline-2 focus-visible:outline-iris ${
                    situacao === s
                      ? "border-iris/60 bg-iris/15 font-medium"
                      : "border-hair text-foreground/75 hover:bg-white/[0.06]"
                  }`}
                >
                  {s === "todos" ? "Todos" : ROTULO_SITUACAO[s]}{" "}
                  {s === "todos"
                    ? resumo?.total
                    : s === "P"
                      ? resumo?.em_aberto.n
                      : resumo?.faturados.n}
                </button>
              ))}
              {alerta ? (
                <>
                  <Dica texto={AJUDA.parados}>
                    <label className="ml-1 flex cursor-pointer items-center gap-1.5 text-[13px]">
                      <input
                        type="checkbox"
                        checked={soParados}
                        onChange={(e) => setSoParados(e.target.checked)}
                        className="accent-[var(--iris)]"
                      />
                      Só os em aberto há mais de
                    </label>
                  </Dica>
                  <select
                    aria-label="Dias em aberto"
                    value={limiteDias}
                    onChange={(e) => setLimiteDias(Number(e.target.value))}
                    className={`${CAMPO} w-[84px]`}
                  >
                    {LIMITES_ABERTO.map((d) => (
                      <option key={d} value={d}>
                        {d} dias
                      </option>
                    ))}
                  </select>
                </>
              ) : null}
              <div className="relative ml-auto min-w-[14rem]">
                <Search
                  className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-foreground/40"
                  aria-hidden
                />
                <input
                  value={termo}
                  onChange={(e) => setTermo(e.target.value)}
                  placeholder="Pedido, OC, cliente ou vendedor"
                  className={`${CAMPO} w-full pl-7`}
                />
              </div>
              <button
                type="button"
                onClick={exportar}
                disabled={exportando || lista.length === 0}
                title="Leva para o Excel a lista que está na tela, inteira"
                className={`${CAMPO} inline-flex items-center gap-1 hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-40`}
              >
                <Download className="h-3.5 w-3.5" aria-hidden /> Excel
              </button>
            </div>

            <div className="flex min-h-0 flex-1">
              <div className={`min-w-0 flex-1 overflow-auto ${isFetching ? "opacity-60" : ""}`}>
                <table className="w-full border-collapse text-[12px]">
                  <thead className="sticky top-0 z-10 bg-[oklch(0.17_0.02_220)] text-[12px] uppercase tracking-wider text-foreground/60">
                    <tr>
                      <th className="px-3 py-1.5 text-left font-semibold">Pedido</th>
                      <th className="px-2 py-1.5 text-left font-semibold">Data</th>
                      <Dica texto={AJUDA.oc}>
                        <th className="cursor-help px-2 py-1.5 text-left font-semibold">OC</th>
                      </Dica>
                      <th className="px-2 py-1.5 text-left font-semibold">Cliente</th>
                      <th className="px-2 py-1.5 text-left font-semibold">Vendedor</th>
                      <Dica texto={AJUDA.situacao}>
                        <th className="cursor-help px-2 py-1.5 text-left font-semibold">
                          Situação
                        </th>
                      </Dica>
                      {alerta ? (
                        <Dica texto={AJUDA.aberto}>
                          <th className="cursor-help px-2 py-1.5 text-right font-semibold">
                            Sem faturar há
                          </th>
                        </Dica>
                      ) : null}
                      <Dica texto={AJUDA.itens}>
                        <th className="cursor-help px-2 py-1.5 text-right font-semibold">Itens</th>
                      </Dica>
                      <Dica texto={metrica === "pecas" ? AJUDA.pecas : AJUDA.liquido}>
                        <th className="cursor-help px-3 py-1.5 text-right font-semibold">
                          {metrica === "pecas" ? "Peças" : "Total líquido"}
                        </th>
                      </Dica>
                    </tr>
                  </thead>
                  <tbody>
                    {grupos.map((g) => (
                      <React.Fragment key={g.industriaId}>
                        <tr className="bg-white/[0.05]">
                          <td
                            colSpan={alerta ? 7 : 6}
                            className="px-3 py-1.5 text-[12.5px] font-semibold"
                          >
                            {g.industria}
                            {metrica === "pedidos" ? null : (
                              <span className="ml-2 font-normal text-foreground/50">
                                {g.linhas.length.toLocaleString("pt-BR")}{" "}
                                {g.linhas.length === 1 ? "pedido" : "pedidos"}
                              </span>
                            )}
                          </td>
                          <td className="px-2 py-1.5 text-right font-mono text-foreground/60">
                            {g.itens.toLocaleString("pt-BR")}
                          </td>
                          <td className="px-3 py-1.5 text-right font-mono font-semibold tabular-nums">
                            {metrica === "valores"
                              ? brl(g.liquido)
                              : metrica === "pecas"
                                ? inteiro(g.qtd)
                                : `${inteiro(g.linhas.length)} ${g.linhas.length === 1 ? "pedido" : "pedidos"}`}
                          </td>
                        </tr>
                        {g.mostradas.map((l, i) => {
                          const parado = alerta && estaParado(l, limiteDias);
                          const chave = `${l.industria_id}|${l.pedido}`;
                          const selecionado = abertos.has(chave);
                          return (
                            <React.Fragment key={`${l.industria_id}|${chave}|${i}`}>
                              <tr
                                onClick={() => alternarPedido(chave)}
                                aria-selected={selecionado}
                                className={`cursor-pointer border-t border-hair/70 ${
                                  selecionado ? "bg-iris/10" : "hover:bg-white/[0.04]"
                                }`}
                              >
                                <td className="px-3 py-1.5 font-mono">
                                  <button
                                    type="button"
                                    aria-expanded={selecionado}
                                    aria-label={`${selecionado ? "Esconder" : "Ver"} os itens do pedido ${l.pedido}`}
                                    title={
                                      selecionado
                                        ? "Esconder os itens"
                                        : "Ver os itens deste pedido"
                                    }
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      alternarPedido(chave);
                                    }}
                                    className="mr-1.5 inline-flex h-5 w-5 items-center justify-center rounded align-middle text-foreground/55 hover:bg-white/10 hover:text-iris focus-visible:outline focus-visible:outline-2 focus-visible:outline-iris"
                                  >
                                    {selecionado ? (
                                      <ChevronDown className="h-3.5 w-3.5" aria-hidden />
                                    ) : (
                                      <ChevronRight className="h-3.5 w-3.5" aria-hidden />
                                    )}
                                  </button>
                                  {l.pedido}
                                </td>
                                <td className="px-2 py-1.5 font-mono tabular-nums text-foreground/80">
                                  {dataBR(l.data)}
                                </td>
                                <td
                                  className="max-w-[110px] truncate px-2 py-1.5 font-mono text-foreground/70"
                                  title={l.oc ?? undefined}
                                >
                                  {l.oc ?? "—"}
                                </td>
                                <td
                                  className="max-w-[210px] truncate px-2 py-1.5"
                                  title={l.cliente}
                                >
                                  {l.cliente}
                                </td>
                                <td className="max-w-[110px] truncate px-2 py-1.5 text-foreground/70">
                                  {l.vendedor ?? "—"}
                                </td>
                                <td className="px-2 py-1.5">
                                  <span
                                    className={
                                      l.situacao === "F"
                                        ? "text-iris"
                                        : alerta
                                          ? "text-attention"
                                          : "text-foreground/70"
                                    }
                                  >
                                    {ROTULO_SITUACAO[l.situacao] ?? l.situacao}
                                  </span>
                                </td>
                                {alerta ? (
                                  <td
                                    className={`px-2 py-1.5 text-right font-mono tabular-nums ${parado ? "font-semibold text-attention" : "text-foreground/55"}`}
                                  >
                                    {l.dias_aberto === null
                                      ? "—"
                                      : `${l.dias_aberto} ${l.dias_aberto === 1 ? "dia" : "dias"}`}
                                  </td>
                                ) : null}
                                <td className="px-2 py-1.5 text-right font-mono tabular-nums">
                                  {l.itens === 0 ? (
                                    <span className="text-risk">sem itens</span>
                                  ) : (
                                    l.itens
                                  )}
                                </td>
                                <td className="px-3 py-1.5 text-right font-mono tabular-nums">
                                  {metrica === "pecas" ? inteiro(l.qtd) : brl(l.liquido)}
                                </td>
                              </tr>
                              {selecionado ? (
                                <ItensDoPedido pedido={l} colSpan={alerta ? 9 : 8} />
                              ) : null}
                            </React.Fragment>
                          );
                        })}
                      </React.Fragment>
                    ))}
                  </tbody>
                </table>
                {lista.length === 0 ? (
                  <p className="px-3 py-8 text-center text-[13px] text-foreground/50">
                    Nenhum pedido neste recorte.
                  </p>
                ) : null}
                {lista.length > MAX_LINHAS ? (
                  <p className="px-3 py-2 text-[12px] text-foreground/50">
                    Mostrando os {MAX_LINHAS} primeiros de {lista.length.toLocaleString("pt-BR")}. O
                    Excel leva a lista inteira.
                  </p>
                ) : null}
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-1.5 border-t border-hair px-3 py-1 text-[12px] text-foreground/50">
              <HelpCircle className="h-3 w-3" aria-hidden />
              Venda = pedidos e faturados ·{" "}
              {metrica === "pecas"
                ? "peças = soma das quantidades dos itens"
                : "total líquido = soma dos itens (igual ao Mapa de Vendas)"}
              {data?.meta.referencia
                ? ` · última venda registrada em ${dataBR(data.meta.referencia)}`
                : ""}
            </div>
          </>
        )}
      </div>
    </TooltipProvider>
  );
}

/** As linhas de UM pedido, logo abaixo dele na lista (clicar de novo esconde). */
function ItensDoPedido({ pedido, colSpan }: { pedido: LinhaPedido; colSpan: number }) {
  const { data, isLoading, isError } = useQuery({
    queryKey: ["estatisticas", "pedido-itens", pedido.industria_id, pedido.pedido],
    queryFn: async (): Promise<ItemDoPedido[]> =>
      (
        await api.get(
          `/estatisticas/pedidos/${pedido.industria_id}/${encodeURIComponent(pedido.pedido)}/itens`,
        )
      ).data?.data ?? [],
    staleTime: 10 * 60_000,
  });
  const itens = data ?? [];
  const somaLiquido = itens.reduce((s, i) => s + i.liquido, 0);
  // só as colunas de desconto que o pedido realmente usou (D1, D2…), na numeração de sempre
  const colsDesc = Array.from({ length: 10 }, (_, d) => d).filter((d) =>
    itens.some((i) => (i.descontos?.[d] ?? 0) > 0),
  );
  const pct = (v: number) =>
    v > 0 ? `${v.toLocaleString("pt-BR", { maximumFractionDigits: 2 })}%` : "—";
  return (
    <tr className="bg-white/[0.025]">
      <td colSpan={colSpan} className="px-3 pb-2 pt-0">
        <div className="ml-6 rounded border border-hair/70 bg-background/60">
          {isLoading ? (
            <div className="flex items-center gap-2 p-3 text-[12.5px] text-foreground/60">
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Abrindo o pedido…
            </div>
          ) : isError ? (
            <p className="p-3 text-[12.5px] text-risk">
              Não foi possível abrir as linhas deste pedido.
            </p>
          ) : itens.length === 0 ? (
            <p className="p-3 text-[12.5px] text-foreground/55">Este pedido não tem itens.</p>
          ) : (
            <table className="w-full border-collapse text-[12px]">
              <thead className="text-[12px] uppercase tracking-wider text-foreground/50">
                <tr>
                  <th className="px-3 py-1 text-left font-semibold">Código</th>
                  <th className="px-2 py-1 text-left font-semibold">Item</th>
                  <th className="px-2 py-1 text-right font-semibold">Peças</th>
                  <th className="px-2 py-1 text-right font-semibold">Preço tabela</th>
                  {colsDesc.map((d) => (
                    <th
                      key={d}
                      className="px-2 py-1 text-right font-semibold"
                      title={`Desconto ${d + 1}`}
                    >
                      D{d + 1}
                    </th>
                  ))}
                  <th className="px-2 py-1 text-right font-semibold">Preço líquido</th>
                  <th className="px-3 py-1 text-right font-semibold">Total líquido</th>
                </tr>
              </thead>
              <tbody>
                {itens.map((i, k) => (
                  <tr key={`${i.codigo}-${k}`} className="border-t border-hair/50">
                    <td className="px-3 py-1 font-mono">{i.codigo}</td>
                    <td className="max-w-[380px] truncate px-2 py-1" title={i.nome ?? undefined}>
                      {i.nome ?? "(sem nome)"}
                    </td>
                    <td className="px-2 py-1 text-right font-mono tabular-nums">
                      {pecasDoItem(i.qtd)}
                    </td>
                    <td className="px-2 py-1 text-right font-mono tabular-nums">
                      {brl(i.preco_tabela)}
                    </td>
                    {colsDesc.map((d) => (
                      <td key={d} className="px-2 py-1 text-right font-mono tabular-nums text-iris">
                        {pct(i.descontos?.[d] ?? 0)}
                      </td>
                    ))}
                    <td className="px-2 py-1 text-right font-mono tabular-nums">
                      {brl(i.preco_liquido)}
                    </td>
                    <td className="px-3 py-1 text-right font-mono tabular-nums">
                      {brl(i.liquido)}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t border-hair">
                  <td colSpan={4 + colsDesc.length + 1} className="px-3 py-1 text-foreground/55">
                    {itens.length.toLocaleString("pt-BR")} {itens.length === 1 ? "item" : "itens"}
                  </td>
                  <td className="px-3 py-1 text-right font-mono font-semibold tabular-nums">
                    {brl(somaLiquido)}
                  </td>
                </tr>
              </tfoot>
            </table>
          )}
        </div>
      </td>
    </tr>
  );
}

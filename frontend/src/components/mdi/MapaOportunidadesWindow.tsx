/**
 * Mapa de Oportunidades — o que os OUTROS clientes de uma indústria compram e este cliente não (ou compra pouco).
 * O mapa do V1 (só liberado a dois tenants: RO e Target), refeito e liberado a todos. Mantém o que o REP já conhece — as
 * colunas (Aplicação, Freq. Mercado/Cliente, Gap com nível, Qtd Mercado, PDVs, preço com IPI+ST, Qtd Cliente, Captação),
 * o filtro de UF, o "só o que o mercado compra" e a lista por família — e acrescenta o que o V1 não tinha: UMA definição
 * de crítico, o mercado sem o próprio cliente, os clientes MAIS PARECIDOS com ele, a LEITURA DA IRIS e a régua "em jogo".
 *
 * Fonte: `GET /oportunidades/cliente` (SQL provado contra o cubo de Vendas, 0 centavo) e `GET /oportunidades/leitura`
 * (a IRIS redige sobre fatos medidos; nunca inventa número). A tela só pede, mostra e exporta — não recalcula e não projeta:
 * a "régua" é prioridade, não previsão de venda.
 */
import { iaLigada, useAuthStore } from "@/stores/useAuthStore";
import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import {
  AlertCircle,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  HelpCircle,
  Loader2,
  Search,
  Sparkles,
} from "lucide-react";
import axios from "axios";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { Dica } from "@/components/ui/dica";
import { TooltipProvider } from "@/components/ui/tooltip";
import {
  AJUDA_ABA,
  AJUDA_COLUNA,
  AJUDA_PARECIDOS,
  agruparPorLinha,
  leituraOportunidades,
  matrizOportunidades,
  nivelV1,
  ROTULO_STATUS,
  textoParaOCliente,
  UFS,
  type ItemOportunidade,
  type ResumoOportunidades,
  type StatusOportunidade,
} from "@/lib/oportunidades";
import {
  SELO_CONTA_CLIENTES,
  SELO_CONTA_ITENS,
  SELO_EM_PECAS,
  SELO_EM_VALORES,
  inteiro,
  type SeloDaJanela,
} from "@/lib/metricasDosMapas";
import { useMetrica } from "./bi/painel/canvas/metrica";
import { ChaveDeMetricaMapa, SeloDoMapa } from "./MetricaDosMapas";

interface Resposta {
  resumo: ResumoOportunidades;
  itens: ItemOportunidade[];
  meta: {
    tempoMs: number;
    periodo: { de: string; ate: string };
    uf: string | null;
    ufMercado: string | null;
    catalogo: boolean;
    tabela: string | null;
    cliente: string;
    industria: string;
  };
}
interface Leitura {
  leitura: string | null;
  acao: string | null;
  fallback: boolean;
}
interface PrecoItem {
  pro_codprod: string;
  preco: number;
  preco_bruto: number;
  preco_com_imposto: number;
  motivo?: string;
}

const p2 = (n: number) => String(n).padStart(2, "0");
const iso = (d: Date) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
const hojeIso = () => iso(new Date());
/** Primeiro dia do mês, `meses` meses atrás (0 = este mês). */
const inicioMes = (meses: number) => {
  const d = new Date();
  return iso(new Date(d.getFullYear(), d.getMonth() - meses, 1));
};
const brl = (n: number) =>
  n.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
const brl2 = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const int = (n: number) => Math.round(n).toLocaleString("pt-BR");

const CAMPO =
  "h-7 rounded border border-hair bg-white/[0.04] px-2 text-[12px] text-foreground outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-iris";
const ROTULO = "text-[12px] font-semibold uppercase tracking-wider text-foreground/50";
const MAX_LINHAS = 300;

type Aba = StatusOportunidade | "TODOS";
const ABAS: Aba[] = ["TODOS", "CRITICO", "COMPRA_POUCO", "OPORTUNIDADE", "EM_DIA", "SO_DELE"];
const COR_NIVEL: Record<string, string> = {
  Crítico: "border-risk/40 bg-risk/10 text-risk",
  Atenção: "border-attention/40 bg-attention/10 text-attention",
  Bom: "border-iris/40 bg-iris/10 text-iris",
  Baixo: "border-hair bg-white/[0.04] text-foreground/55",
};

type Atalho = "12m" | "6m" | "ano" | "outro";

/** A barra de frequência do V1: quantos meses (de quantos do período), em tom neutro ou, se zero, apagada. */
function FreqBar({ v, max, zero }: { v: number; max: number; zero?: boolean }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className="relative h-1.5 w-10 overflow-hidden rounded-full bg-white/10" aria-hidden>
        <span
          className={`absolute inset-y-0 left-0 rounded-full ${zero ? "bg-foreground/20" : "bg-iris/60"}`}
          style={{ width: `${max > 0 ? Math.min(100, (100 * v) / max) : 0}%` }}
        />
      </span>
      <span className="w-4 text-right font-mono tabular-nums">{v}</span>
    </span>
  );
}

export function MapaOportunidadesWindow() {
  const comIris = useAuthStore((st) => iaLigada(st.user));
  const { metrica } = useMetrica();
  const [cliente, setCliente] = React.useState("");
  const [industria, setIndustria] = React.useState("");
  const [de, setDe] = React.useState(inicioMes(11));
  const [ate, setAte] = React.useState(hojeIso());
  /** "" = o mercado todo · "_DELE" = a UF do próprio cliente · "SP"… = uma UF qualquer (o filtro de UF do V1). */
  const [uf, setUf] = React.useState("");
  const [comCatalogo, setComCatalogo] = React.useState(false);
  const [aba, setAba] = React.useState<Aba>("TODOS");
  const [porLinha, setPorLinha] = React.useState(true);
  const [recolhidas, setRecolhidas] = React.useState<ReadonlySet<string>>(new Set());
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
  const escolher = (a: Exclude<Atalho, "outro">) => {
    setAte(hojeIso());
    setDe(
      a === "12m" ? inicioMes(11) : a === "6m" ? inicioMes(5) : `${hojeIso().slice(0, 4)}-01-01`,
    );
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

  const pronto = cliente !== "" && industria !== "" && de !== "" && ate !== "" && de <= ate;
  const params = { cliente, industria, de, ate, uf, catalogo: comCatalogo };
  const { data, isFetching, isError, error } = useQuery<Resposta>({
    queryKey: ["oportunidades", "cliente", cliente, industria, de, ate, uf, comCatalogo],
    enabled: pronto,
    queryFn: async () => (await api.get("/oportunidades/cliente", { params })).data,
    staleTime: 5 * 60_000,
    retry: false,
  });

  // A leitura da IRIS: chamada à parte (leva alguns segundos) — a tela já aparece com os números enquanto ela escreve.
  const leitura = useQuery<Leitura>({
    queryKey: ["oportunidades", "leitura", cliente, industria, de, ate, uf, comCatalogo],
    enabled: comIris && pronto && !!data,
    queryFn: async () => (await api.get("/oportunidades/leitura", { params })).data,
    staleTime: 30 * 60_000,
    retry: false,
  });

  // O preço dele, pelo resolvedor ÚNICO (o mesmo do pedido). Sem tabela cadastrada, não há preço — e a tela diz isso.
  const tabela = data?.meta.tabela ?? null;
  const precos = useQuery({
    queryKey: ["oportunidades", "precos", industria, cliente, tabela],
    enabled: !!data && !!tabela,
    queryFn: async (): Promise<Map<string, PrecoItem>> => {
      const rows: PrecoItem[] =
        (await api.get("/products/prices-for-order", { params: { industria, cliente, tabela } }))
          .data?.data ?? [];
      return new Map(rows.map((p) => [p.pro_codprod.trim(), p]));
    },
    staleTime: 10 * 60_000,
    retry: false,
  });

  const nomeCliente =
    data?.meta.cliente ?? clientes?.find((c) => String(c.value) === cliente)?.label ?? "";
  const nomeIndustria =
    data?.meta.industria ?? industrias?.find((i) => i.value === industria)?.label ?? "";
  const ufDele = data?.meta.uf ?? null;

  const lista = React.useMemo(() => {
    const base = (data?.itens ?? []).filter((i) =>
      aba === "TODOS" ? i.status !== "SEM_VENDA" || comCatalogo : i.status === aba,
    );
    const termo = busca.trim().toLowerCase();
    return termo
      ? base.filter(
          (i) =>
            i.cod.toLowerCase().includes(termo) ||
            (i.nome ?? "").toLowerCase().includes(termo) ||
            (i.aplicacao ?? "").toLowerCase().includes(termo) ||
            (i.grupo ?? "").toLowerCase().includes(termo),
        )
      : base;
  }, [data, aba, busca, comCatalogo]);
  const visiveis = lista.slice(0, MAX_LINHAS);
  const familias = React.useMemo(
    () => (porLinha ? agruparPorLinha(visiveis, aba === "TODOS" ? "v1" : "trabalho") : null),
    [porLinha, visiveis, aba],
  );
  const alternar = (g: string) =>
    setRecolhidas((a) => {
      const n = new Set(a);
      if (n.has(g)) n.delete(g);
      else n.add(g);
      return n;
    });

  const exportar = async () => {
    if (!data) return;
    setExportando(true);
    try {
      const { exportarExcel } = await import("@/lib/pivot/exportarExcel");
      const nome = (s: string) => s.replace(/[^A-Za-z0-9]+/g, "-");
      await exportarExcel(
        matrizOportunidades(lista, precos.data),
        `mapa-oportunidades-${nome(nomeCliente)}-${nome(nomeIndustria)}${uf && uf !== "_DELE" ? `-${uf}` : ""}-${de}-${ate}.xlsx`,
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
    const t = textoParaOCliente(data?.itens ?? [], nomeCliente, nomeIndustria);
    if (!t) return;
    try {
      await navigator.clipboard.writeText(t);
      toast.success("Lista dos itens críticos copiada, por linha de produto.");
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
  const nAba = (s: Aba) =>
    !r
      ? 0
      : s === "TODOS"
        ? r.totalItens
        : s === "CRITICO"
          ? r.criticos
          : s === "COMPRA_POUCO"
            ? r.compraPouco
            : s === "OPORTUNIDADE"
              ? r.oportunidades
              : s === "EM_DIA"
                ? r.emDia
                : s === "SO_DELE"
                  ? r.soDele
                  : 0;

  const linhaItem = (i: ItemOportunidade) => {
    const p = precos.data?.get(i.cod);
    const nivel = nivelV1(i.status);
    const max = r?.mesesPeriodo ?? 12;
    return (
      <tr key={i.cod} className="border-t border-hair hover:bg-white/[0.03]">
        <td className="px-3 py-1.5">
          <div className="font-mono font-semibold leading-tight">{i.cod}</div>
          {i.nome ? (
            <div
              className="max-w-[170px] truncate text-[12px] leading-tight text-foreground/50"
              title={i.nome}
            >
              {i.nome}
            </div>
          ) : null}
        </td>
        <td
          className={`max-w-[240px] truncate px-2 py-1.5 text-[12px] ${i.aplicacao ? "" : "italic text-foreground/35"}`}
          title={i.aplicacao ?? "—"}
        >
          {i.aplicacao ?? "—"}
        </td>
        <td className="px-2 py-1.5 text-center">
          <FreqBar v={i.freqMercado} max={max} />
        </td>
        <td className="px-2 py-1.5 text-center">
          <FreqBar v={i.mesesCliente} max={max} zero={i.mesesCliente === 0} />
        </td>
        <td className="px-2 py-1.5 text-center">
          {i.gapFreq > 0 ? (
            <span
              className={`inline-block whitespace-nowrap rounded border px-1.5 py-0.5 text-[12px] font-bold ${COR_NIVEL[nivel]}`}
            >
              {i.gapFreq} {nivel}
            </span>
          ) : (
            <span className="font-bold text-iris">✓</span>
          )}
        </td>
        <td className="px-2 py-1.5 text-right font-mono tabular-nums text-foreground/65">
          {int(metrica === "pedidos" ? i.pedidosMercado : i.qtdMercado)}
        </td>
        <td
          className={`px-2 py-1.5 text-right font-mono font-semibold tabular-nums ${i.clientesCompram === 0 ? "text-foreground/35" : "text-sky-400"}`}
        >
          {i.clientesCompram}
        </td>
        <td className="px-2 py-1.5 text-right font-mono tabular-nums">
          {!tabela ? (
            <span
              className="text-foreground/30"
              title="Este cliente não tem tabela de preço nesta indústria"
            >
              —
            </span>
          ) : p ? (
            <span
              title={`Líquido ${brl2(p.preco)}. Com IPI e ST: ${brl2(p.preco_com_imposto)}.${p.motivo ? ` ${p.motivo}` : ""}`}
            >
              {brl2(p.preco_com_imposto)}
            </span>
          ) : precos.isLoading ? (
            <span className="text-foreground/30">…</span>
          ) : (
            <span className="text-foreground/30" title="Item sem preço na tabela dele">
              —
            </span>
          )}
        </td>
        <td className="px-2 py-1.5 text-right font-mono font-semibold tabular-nums">
          {int(metrica === "pedidos" ? i.pedidosCliente : i.qtdCliente)}
        </td>
        <td className="px-2 py-1.5 text-right font-mono font-semibold tabular-nums">
          <span
            className={
              i.captacaoPct === 0
                ? "text-risk"
                : i.captacaoPct < 30
                  ? "text-attention"
                  : "text-iris"
            }
          >
            {i.captacaoPct.toLocaleString("pt-BR", {
              minimumFractionDigits: 1,
              maximumFractionDigits: 1,
            })}
            %
          </span>
        </td>
        <td className="border-l border-hair px-2 py-1.5">
          <span
            className="inline-flex items-center gap-1.5"
            title={`${i.parecidosCompram} de ${r?.parecidosTotal ?? 0} clientes parecidos compram`}
          >
            <span
              className="relative h-1.5 w-10 overflow-hidden rounded-full bg-white/10"
              aria-hidden
            >
              <span
                className="absolute inset-y-0 left-0 rounded-full bg-iris/70"
                style={{
                  width: `${r && r.parecidosTotal > 0 ? (100 * i.parecidosCompram) / r.parecidosTotal : 0}%`,
                }}
              />
            </span>
            <span className="font-mono tabular-nums text-foreground/80">
              {i.parecidosCompram}/{r?.parecidosTotal ?? 0}
            </span>
          </span>
        </td>
        <td className="px-3 py-1.5 text-right font-mono tabular-nums">
          {metrica === "valores"
            ? i.valorDeixado > 0
              ? brl(i.valorDeixado)
              : "—"
            : metrica === "pecas"
              ? i.pecasDeixadas > 0
                ? inteiro(i.pecasDeixadas)
                : "—"
              : i.pedidosDeixados > 0
                ? i.pedidosDeixados.toLocaleString("pt-BR", { maximumFractionDigits: 1 })
                : "—"}
        </td>
      </tr>
    );
  };

  const TH = "px-2 py-1.5 font-semibold";
  const ALINHA = { left: "text-left", right: "text-right", center: "text-center" } as const;
  const cab = (texto: string, ajuda: string, alinhar: keyof typeof ALINHA = "right") => (
    <Dica texto={ajuda}>
      <th className={`cursor-help ${TH} ${ALINHA[alinhar]}`}>{texto}</th>
    </Dica>
  );

  return (
    <TooltipProvider>
      <div className="flex h-full min-h-0 flex-col overflow-hidden bg-background text-foreground">
        {/* filtros */}
        <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-hair bg-white/[0.02] px-3 py-2">
          <label className="flex items-center gap-1.5">
            <span className={ROTULO}>Cliente</span>
            <select
              className={`${CAMPO} w-[220px]`}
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
              className={`${CAMPO} w-[170px]`}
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
          <label className="flex items-center gap-1.5">
            <span className={ROTULO}>Comparar com</span>
            <select
              className={`${CAMPO} w-[150px]`}
              value={uf}
              onChange={(e) => setUf(e.target.value)}
            >
              <option value="">Todo o mercado</option>
              {ufDele ? <option value="_DELE">Só a UF dele ({ufDele})</option> : null}
              <optgroup label="Outra UF">
                {UFS.map((u) => (
                  <option key={u} value={u}>
                    {u}
                  </option>
                ))}
              </optgroup>
            </select>
          </label>
          <Dica texto="Desligado, a lista traz só o que o mercado ou ele compraram. Ligado, traz também os itens do catálogo que ninguém comprou no período.">
            <label className="flex cursor-pointer items-center gap-1.5 text-[12px] text-foreground/70">
              <input
                type="checkbox"
                checked={comCatalogo}
                onChange={(e) => setComCatalogo(e.target.checked)}
                className="accent-[oklch(0.73_0.1_155)]"
              />
              Incluir o catálogo inteiro
            </label>
          </Dica>
          <span className="ml-auto">
            <ChaveDeMetricaMapa />
          </span>
        </div>

        {!pronto ? (
          <div className="flex min-h-0 flex-1 items-center justify-center p-6 text-center text-[13px] text-foreground/60">
            Escolha o cliente e a indústria para ver o que os clientes parecidos com ele compram e
            ele não.
          </div>
        ) : isError ? (
          <div
            role="alert"
            className="flex min-h-0 flex-1 flex-col items-center justify-center gap-2 p-6 text-center"
          >
            <AlertCircle className="h-7 w-7 text-risk" aria-hidden />
            <p className="text-sm font-medium">Não foi possível montar o mapa.</p>
            <p className="max-w-md text-xs text-foreground/60">{msgErro}</p>
          </div>
        ) : !r ? (
          <div className="flex min-h-0 flex-1 items-center justify-center gap-2 text-sm text-foreground/60">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Comparando com o mercado…
          </div>
        ) : (
          <>
            {/* a manchete (fatos) + a leitura da IRIS (o que ninguém vê) */}
            <div className="shrink-0 space-y-1.5 border-b border-hair bg-iris/[0.05] px-3 py-2">
              <p className="text-[13px] leading-snug">
                {leituraOportunidades(r, nomeCliente, nomeIndustria, metrica)}
              </p>
              {leitura.isLoading ? (
                <p className="flex items-center gap-1.5 text-[12px] text-foreground/55">
                  <Sparkles className="h-3.5 w-3.5 animate-pulse text-iris" aria-hidden /> A IRIS
                  está olhando o que os outros clientes fazem e este não…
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

            {/* números: os 4 do V1 (portfólio, críticos, captação, gap) + os novos. Fora de Valores, o cartão que NÃO segue o
                seletor Métricas ganha o selo (só o ícone: o cartão é estreito; o texto vai no title). */}
            <div className="grid shrink-0 grid-cols-2 gap-2 border-b border-hair px-3 py-2 sm:grid-cols-4 xl:grid-cols-7">
              {(
                [
                  [
                    "Produtos no portfólio",
                    int(r.totalItens),
                    "text-foreground",
                    "Quantos itens aparecem na lista (o que o mercado ou ele compraram; com 'catálogo inteiro', o catálogo todo).",
                    SELO_CONTA_ITENS,
                  ],
                  [
                    `Críticos (≥${r.limiarCritico}m, zero)`,
                    int(r.criticos),
                    "text-risk",
                    AJUDA_ABA.CRITICO,
                    SELO_CONTA_ITENS,
                  ],
                  [
                    "Compra pouco",
                    int(r.compraPouco),
                    "text-attention",
                    AJUDA_ABA.COMPRA_POUCO,
                    SELO_CONTA_ITENS,
                  ],
                  [
                    "Taxa de captação",
                    r.captacao === null ? "—" : `${Math.round(r.captacao * 100)}%`,
                    "text-iris",
                    "Dos itens que o mercado compra, quantos ele compra (em itens, não em dinheiro).",
                    SELO_CONTA_ITENS,
                  ],
                  [
                    metrica === "pecas" ? "Gap total (peças)" : "Gap total (unidades)",
                    int(r.gapUnidades),
                    "text-attention",
                    "Unidades que o mercado levou dos itens em que ele tem lacuna (crítico, oportunidade ou compra pouco), menos o que ele levou.",
                    metrica === "pedidos"
                      ? SELO_EM_PECAS(
                          "o gap é medido em unidades (peças); pedidos não somam entre itens",
                        )
                      : undefined,
                  ],
                  [
                    "Parecidos achados",
                    int(r.parecidosTotal),
                    "text-foreground",
                    AJUDA_PARECIDOS,
                    SELO_CONTA_CLIENTES,
                  ],
                  [
                    "Em jogo (críticos)",
                    metrica === "pecas"
                      ? r.pecasDeixadasCriticos > 0
                        ? `${inteiro(r.pecasDeixadasCriticos)} peças`
                        : "—"
                      : r.valorDeixadoCriticos > 0
                        ? brl(r.valorDeixadoCriticos)
                        : "—",
                    "text-iris",
                    metrica === "pecas" ? AJUDA_COLUNA.deixadoPecas : AJUDA_COLUNA.deixado,
                    metrica === "pedidos"
                      ? SELO_EM_VALORES(
                          "a régua dos críticos soma valores; pedidos não somam entre itens",
                        )
                      : undefined,
                  ],
                ] as Array<[string, string, string, string, SeloDaJanela | undefined]>
              ).map(([rot, val, cor, ajuda, selo]) => (
                <Dica key={rot} texto={ajuda} lado="bottom">
                  <div className="cursor-help rounded border border-hair bg-white/[0.02] px-2.5 py-1.5">
                    <div className="flex items-start justify-between gap-1">
                      <div className={`${ROTULO} leading-tight`}>{rot}</div>
                      {metrica !== "valores" ? <SeloDoMapa selo={selo} soIcone /> : null}
                    </div>
                    <div className={`font-mono text-[16px] font-semibold tabular-nums ${cor}`}>
                      {val}
                    </div>
                  </div>
                </Dica>
              ))}
            </div>

            <div className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-hair px-3 py-1.5">
              {ABAS.map((s) => (
                <Dica key={s} texto={AJUDA_ABA[s]}>
                  <button
                    type="button"
                    aria-pressed={aba === s}
                    onClick={() => setAba(s)}
                    className={`rounded border px-2.5 py-1 text-[12px] focus-visible:outline focus-visible:outline-2 focus-visible:outline-iris ${
                      aba === s
                        ? "border-iris/50 bg-iris/15 text-foreground"
                        : "border-hair text-foreground/70 hover:bg-white/[0.06]"
                    }`}
                  >
                    {s === "TODOS" ? "Todos" : ROTULO_STATUS[s]} ({nAba(s).toLocaleString("pt-BR")})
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
              {porLinha && familias ? (
                <>
                  <button
                    type="button"
                    onClick={() => setRecolhidas(new Set())}
                    className="text-[12px] text-foreground/55 hover:text-foreground hover:underline"
                  >
                    Expandir todas
                  </button>
                  <button
                    type="button"
                    onClick={() => setRecolhidas(new Set(familias.map((f) => f.grupo)))}
                    className="text-[12px] text-foreground/55 hover:text-foreground hover:underline"
                  >
                    Recolher todas
                  </button>
                </>
              ) : null}
              <div className="relative ml-auto min-w-[10rem]">
                <Search
                  className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-foreground/40"
                  aria-hidden
                />
                <input
                  value={busca}
                  onChange={(e) => setBusca(e.target.value)}
                  placeholder="Código, nome, aplicação ou linha"
                  className={`${CAMPO} w-full pl-7`}
                />
              </div>
              <Dica texto="Copia os críticos mais fortes, por linha de produto, só com código e nome (sem preço), para você colar numa mensagem ao cliente.">
                <button
                  type="button"
                  onClick={copiar}
                  disabled={r.criticos === 0}
                  className={`${CAMPO} inline-flex items-center gap-1 hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-40`}
                >
                  <Copy className="h-3.5 w-3.5" aria-hidden /> Copiar críticos
                </button>
              </Dica>
              <Dica texto="Leva para o Excel a lista da aba que está aberta, inteira, com as colunas do V1 e as novas.">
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
              <table className="w-full min-w-[1100px] border-collapse text-[12px]">
                <thead className="sticky top-0 z-10 bg-[oklch(0.17_0.02_220)] text-[12px] uppercase tracking-wider text-foreground/60">
                  <tr>
                    <th className={`${TH} px-3 text-left`}>Código</th>
                    {cab("Aplicação", AJUDA_COLUNA.aplicacao, "left")}
                    {cab("Freq. Mercado", AJUDA_COLUNA.freqMercado, "center")}
                    {cab("Freq. Cliente", AJUDA_COLUNA.freqCliente, "center")}
                    {cab("Gap", AJUDA_COLUNA.gap, "center")}
                    {metrica === "pedidos"
                      ? cab("Pedidos Mercado", AJUDA_COLUNA.pedidosMercado)
                      : cab("Qtd Mercado", AJUDA_COLUNA.qtdMercado)}
                    {cab("PDVs", AJUDA_COLUNA.pdvs)}
                    {cab("Preço c/ IPI+ST", AJUDA_COLUNA.preco)}
                    {metrica === "pedidos"
                      ? cab("Pedidos Cliente", AJUDA_COLUNA.pedidosCliente)
                      : cab("Qtd Cliente", AJUDA_COLUNA.qtdCliente)}
                    {cab("Captação", AJUDA_COLUNA.captacao)}
                    {cab("Parecidos", AJUDA_COLUNA.parecidos, "left")}
                    <Dica
                      texto={
                        metrica === "pecas"
                          ? AJUDA_COLUNA.deixadoPecas
                          : metrica === "pedidos"
                            ? AJUDA_COLUNA.deixadoPedidos
                            : AJUDA_COLUNA.deixado
                      }
                    >
                      <th className={`cursor-help ${TH} px-3 text-right`}>Em jogo</th>
                    </Dica>
                  </tr>
                </thead>
                <tbody>
                  {familias
                    ? familias.map((f) => {
                        const fechada = recolhidas.has(f.grupo);
                        return (
                          <React.Fragment key={f.grupo}>
                            <tr
                              className="cursor-pointer bg-white/[0.04] hover:bg-white/[0.07]"
                              onClick={() => alternar(f.grupo)}
                            >
                              <td colSpan={12} className="px-3 py-1 text-[12px] font-semibold">
                                <span className="inline-flex items-center gap-1">
                                  {fechada ? (
                                    <ChevronRight
                                      className="h-3.5 w-3.5 text-foreground/50"
                                      aria-hidden
                                    />
                                  ) : (
                                    <ChevronDown
                                      className="h-3.5 w-3.5 text-foreground/50"
                                      aria-hidden
                                    />
                                  )}
                                  {f.grupo}
                                </span>
                                <span className="ml-2 font-normal text-foreground/55">
                                  {f.itens.length} {f.itens.length === 1 ? "item" : "itens"}
                                  {f.criticos > 0
                                    ? ` · ${f.criticos} crítico${f.criticos === 1 ? "" : "s"}`
                                    : ""}
                                  {metrica === "valores" && f.valorDeixado > 0
                                    ? ` · ${brl(f.valorDeixado)} em jogo`
                                    : metrica === "pecas" && f.pecasDeixadas > 0
                                      ? ` · ${inteiro(f.pecasDeixadas)} peças em jogo`
                                      : ""}
                                </span>
                              </td>
                            </tr>
                            {fechada ? null : f.itens.map(linhaItem)}
                          </React.Fragment>
                        );
                      })
                    : visiveis.map(linhaItem)}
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

            <div className="flex shrink-0 items-center gap-1 border-t border-hair px-3 py-1 text-[12px] leading-snug text-foreground/50">
              <HelpCircle className="h-3 w-3 shrink-0" aria-hidden />
              <span className="truncate">
                {r.mesesPeriodo} meses · crítico = nunca comprou e o mercado compra em ≥{" "}
                {r.limiarCritico} meses, com ≥ 3 clientes ·{" "}
                {data?.meta.ufMercado
                  ? `mercado só da UF ${data.meta.ufMercado}`
                  : "mercado: todos os clientes da indústria, sem ele"}{" "}
                · venda = P + F · &ldquo;em jogo&rdquo; é régua de prioridade, não previsão ·{" "}
                {data?.meta.tempoMs} ms
              </span>
            </div>
          </>
        )}
      </div>
    </TooltipProvider>
  );
}

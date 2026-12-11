/**
 * Ponte trimestral — "de onde veio e para onde foi o dinheiro" de um trimestre para o seguinte.
 * (O "Vendas × Churn Trimestral" do V1, refeito: uma ponte que FECHA — a soma das partes é a variação total.)
 *
 * Fonte: `POST /estatisticas/vendas/ponte-trimestral` — o cubo de Vendas (cliente × trimestre; valor = itens, venda = P+F)
 * com a ponte JÁ montada pelo servidor (decomposição, frase, cascata e ajudas: `backend/.../ponteTrimestral.derivados.ts`).
 * A tela nunca calcula: esta janela só pede, mostra e deixa o REP abrir quem entrou, cresceu, diminuiu e saiu.
 *
 * O período começa em 2025-01-01: corte por data fixa; decisão firmada do Hamilton (22/10/2026). O servidor devolve
 * a data e a janela diz isso no rodapé.
 */
import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { AlertCircle, HelpCircle, Loader2, TriangleAlert } from "lucide-react";
import { api } from "@/lib/api";
import { Dica } from "@/components/ui/dica";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { TooltipProvider } from "@/components/ui/tooltip";
import {
  CATEGORIAS,
  COMO_LER,
  NOME_CATEGORIA,
  SIGNIFICADO,
  type Categoria,
  type PonteDoServidor,
  type Transicao,
} from "@/lib/ponteTrimestral";
import {
  compacto,
  comSinalInteiro,
  inteiro,
  unidadeDe,
  type Metrica,
} from "@/lib/metricasDosMapas";
import { useMetrica } from "./bi/painel/canvas/metrica";
import { ChaveDeMetricaMapa } from "./MetricaDosMapas";

const brl = (n: number) =>
  n.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
const brlCurto = (n: number) =>
  Math.abs(n).toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
    notation: "compact",
    minimumFractionDigits: 0,
    maximumFractionDigits: 1,
  });
const comSinal = (n: number) => (n === 0 ? brl(0) : `${n > 0 ? "+" : "−"}${brl(Math.abs(n))}`);

/** Como cada métrica se escreve nesta janela: em Valores, o R$ de sempre; em Peças e Pedidos, inteiros (a conta é do servidor). */
interface Formato {
  completo: (n: number) => string;
  curto: (n: number) => string;
  sinal: (n: number) => string;
}
const FORMATO: Record<Metrica, Formato> = {
  valores: { completo: brl, curto: brlCurto, sinal: comSinal },
  pecas: { completo: inteiro, curto: compacto, sinal: comSinalInteiro },
  pedidos: { completo: inteiro, curto: compacto, sinal: comSinalInteiro },
};

/** O cabeçalho das duas colunas que seguem a métrica (texto fixo, sem número). */
const TEXTO_DA_COLUNA: Record<Metrica, { rotulo: string; ajuda: string; variacao: string }> = {
  valores: {
    rotulo: "Vendas",
    ajuda:
      "Quanto a indústria vendeu no trimestre (pedidos já feitos e faturados, valor dos itens).",
    variacao:
      "Vendas deste trimestre menos as do trimestre anterior. É a soma das quatro colunas ao lado: Entraram + Cresceram − Diminuíram − Saíram.",
  },
  pecas: {
    rotulo: "Peças",
    ajuda:
      "Quantas peças a indústria vendeu no trimestre (pedidos já feitos e faturados, soma das quantidades dos itens).",
    variacao:
      "Peças deste trimestre menos as do trimestre anterior. É a soma das quatro colunas ao lado: Entraram + Cresceram − Diminuíram − Saíram.",
  },
  pedidos: {
    rotulo: "Pedidos",
    ajuda:
      "Quantos pedidos a indústria teve no trimestre (já feitos e faturados). Um pedido conta uma vez, mesmo com vários itens.",
    variacao:
      "Pedidos deste trimestre menos os do trimestre anterior. É a soma das quatro colunas ao lado: Entraram + Cresceram − Diminuíram − Saíram.",
  },
};

const COR: Record<Categoria, string> = {
  entraram: "text-iris",
  cresceram: "text-iris",
  diminuiram: "text-risk",
  sairam: "text-risk",
  ajustes: "text-foreground/60",
};

function hojeIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/* ── a cascata (SVG, sem biblioteca): trimestre anterior → partes → trimestre atual ─────────────── */
function Cascata({ t, f }: { t: Transicao; f: Formato }) {
  const barras = t.barras;

  const W = 640;
  const H = 190;
  const topo = 22;
  const base = H - 26;
  const max = Math.max(1, ...barras.flatMap((b) => [b.de, b.ate]));
  const y = (v: number) => base - (v / max) * (base - topo);
  const largura = W / barras.length;
  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      className="h-full w-full"
      role="img"
      aria-label={`Ponte de ${t.rotuloDe} para ${t.rotuloPara}`}
    >
      <line x1={0} x2={W} y1={base} y2={base} className="stroke-foreground/20" />
      {barras.map((b, i) => {
        const x = i * largura + largura * 0.18;
        const w = largura * 0.64;
        const y1 = y(Math.max(b.de, b.ate));
        const y2 = y(Math.min(b.de, b.ate));
        const h = Math.max(1.5, y2 - y1);
        const positivo = b.ate >= b.de;
        const fill =
          b.tipo === "total" ? "fill-foreground/45" : positivo ? "fill-iris/80" : "fill-risk/80";
        const delta = b.ate - b.de;
        return (
          <Dica key={i} texto={b.dica}>
            <g
              tabIndex={0}
              aria-label={b.dica}
              className="cursor-help outline-none focus-visible:[&>rect:first-child]:stroke-iris"
            >
              {/* área de acerto: a coluna inteira, para o mouse não precisar mirar na barra fina */}
              <rect
                x={i * largura}
                y={0}
                width={largura}
                height={H}
                fill="transparent"
                strokeWidth={1.5}
              />
              <rect x={x} y={y1} width={w} height={h} rx={2} className={fill} />
              <text
                x={x + w / 2}
                y={y1 - 5}
                textAnchor="middle"
                className="fill-foreground font-mono text-[12px]"
              >
                {b.tipo === "total"
                  ? f.curto(b.ate)
                  : `${delta >= 0 ? "+" : "−"}${f.curto(Math.abs(delta))}`}
              </text>
              <text
                x={x + w / 2}
                y={H - 8}
                textAnchor="middle"
                className="fill-foreground/60 text-[12px]"
              >
                {b.rotulo}
              </text>
            </g>
          </Dica>
        );
      })}
    </svg>
  );
}

export function PonteTrimestralWindow() {
  const { metrica } = useMetrica();
  const f = FORMATO[metrica];
  const [industria, setIndustria] = React.useState("");
  const [escolhida, setEscolhida] = React.useState<string | null>(null); // `para` da transição
  const [categoria, setCategoria] = React.useState<Categoria>("sairam");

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

  const fim = React.useMemo(hojeIso, []);
  const {
    data: ponteBruta,
    isLoading,
    isError,
    error,
  } = useQuery<PonteDoServidor>({
    queryKey: ["estatisticas", "ponte-trimestral", industria],
    queryFn: async () => {
      const { data } = await api.post("/estatisticas/vendas/ponte-trimestral", {
        data_fim: fim,
        ...(industria ? { industria: Number(industria) } : {}),
      });
      return data.data as PonteDoServidor;
    },
    staleTime: 5 * 60_000,
  });

  /* O servidor entrega as 3 pontes de uma vez (mesma consulta): trocar a métrica não vai ao banco. Os campos do topo são
     os de Valores; Peças e Pedidos vêm em `metricas`. */
  const ponte = React.useMemo<PonteDoServidor | undefined>(
    () =>
      !ponteBruta || metrica === "valores"
        ? ponteBruta
        : { ...ponteBruta, ...ponteBruta.metricas[metrica] },
    [ponteBruta, metrica],
  );
  const nota = metrica === "valores" ? "" : (ponteBruta?.metricas[metrica].nota ?? "");

  /* padrão: a última transição COMPLETA (o trimestre incompleto engana). */
  const transicao = React.useMemo(() => {
    const ts = ponte?.transicoes ?? [];
    if (ts.length === 0) return null;
    return (
      ts.find((t) => t.para === escolhida) ??
      [...ts].reverse().find((t) => !t.parcial) ??
      ts[ts.length - 1]
    );
  }, [ponte, escolhida]);

  if (isLoading)
    return (
      <div className="flex h-full items-center justify-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Montando a ponte…
      </div>
    );
  if (isError)
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center">
        <AlertCircle className="h-7 w-7 text-risk" aria-hidden />
        <p className="text-sm font-medium">Não foi possível montar a ponte.</p>
        <p className="text-xs text-muted-foreground">
          {error instanceof Error ? error.message : "Tente novamente em instantes."}
        </p>
      </div>
    );
  if (!ponte || !transicao)
    return (
      <div className="flex h-full items-center justify-center p-6 text-center text-sm text-muted-foreground">
        Não há dois trimestres de venda neste recorte para comparar.
      </div>
    );

  const lista = transicao.clientes[categoria];

  return (
    <TooltipProvider>
      <div className="flex h-full min-h-0 flex-col overflow-hidden bg-background text-foreground">
        {/* leitura + filtro */}
        <div className="flex shrink-0 items-start gap-3 border-b border-hair bg-iris/[0.06] px-3 py-2">
          <div className="min-w-0 flex-1">
            <p className="text-[13px] leading-snug">{transicao.leitura}</p>
            {nota ? (
              <p className="mt-0.5 text-[12px] leading-snug text-foreground/60">{nota}</p>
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
              className="z-[100000] w-[360px] border-hair bg-[oklch(0.24_0.012_250)] text-foreground"
            >
              <p className="mb-2 text-[13px] font-semibold">Como ler este quadro</p>
              <ol className="list-decimal space-y-1.5 pl-4 text-[12.5px] leading-snug">
                {COMO_LER.map((passo) => (
                  <li key={passo}>{passo}</li>
                ))}
              </ol>
              <p className="mt-2 text-[12px] text-foreground/60">
                Passe o mouse em qualquer barra, título ou valor para ver o que ele significa.
              </p>
            </PopoverContent>
          </Popover>
          <label className="flex shrink-0 items-center gap-1.5">
            <span className="text-[12px] font-semibold uppercase tracking-wider text-foreground/50">
              Indústria
            </span>
            <select
              className="h-7 w-[170px] rounded border border-hair bg-white/[0.04] px-2 text-[12px] outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-iris"
              value={industria}
              onChange={(e) => {
                setIndustria(e.target.value);
                setEscolhida(null);
              }}
            >
              <option value="">Todas</option>
              {(industrias ?? []).map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </label>
        </div>

        {!transicao.fecha ? (
          <div
            role="alert"
            className="flex shrink-0 items-center gap-2 border-b border-hair bg-risk/10 px-3 py-1 text-[12px]"
          >
            <TriangleAlert className="h-3.5 w-3.5 shrink-0 text-risk" aria-hidden />A soma das
            partes não bate com a variação total desta transição — não confie neste quadro.
          </div>
        ) : null}

        <div className="flex min-h-0 flex-1">
          {/* esquerda: cascata + tabela das transições */}
          <div className="flex min-w-0 flex-1 flex-col">
            <div className="h-[200px] shrink-0 px-3 pt-2">
              <Cascata t={transicao} f={f} />
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto border-t border-hair">
              <table className="w-full border-collapse text-[12px]">
                <thead className="sticky top-0 bg-[oklch(0.17_0.02_220)] text-[12px] uppercase tracking-wider text-foreground/60">
                  <tr>
                    <Dica texto="Cada linha é um trimestre comparado com o anterior. Clique numa linha para ver o desenho dela no gráfico.">
                      <th className="cursor-help px-3 py-1.5 text-left font-semibold">Trimestre</th>
                    </Dica>
                    <Dica texto={TEXTO_DA_COLUNA[metrica].ajuda}>
                      <th className="cursor-help px-2 py-1.5 text-right font-semibold">
                        {TEXTO_DA_COLUNA[metrica].rotulo}
                      </th>
                    </Dica>
                    {(["entraram", "cresceram", "diminuiram", "sairam"] as Categoria[]).map((k) => (
                      <Dica key={k} texto={SIGNIFICADO[k]}>
                        <th className="cursor-help px-2 py-1.5 text-right font-semibold">
                          {NOME_CATEGORIA[k]}
                        </th>
                      </Dica>
                    ))}
                    <Dica texto={TEXTO_DA_COLUNA[metrica].variacao}>
                      <th className="cursor-help px-3 py-1.5 text-right font-semibold">Variação</th>
                    </Dica>
                  </tr>
                </thead>
                <tbody>
                  {[...ponte.transicoes].reverse().map((t) => {
                    const ativa = t.para === transicao.para;
                    return (
                      <tr
                        key={t.para}
                        onClick={() => setEscolhida(t.para)}
                        className={`cursor-pointer border-t border-hair font-mono tabular-nums ${
                          ativa ? "bg-iris/10" : "hover:bg-white/[0.04]"
                        } ${t.parcial ? "opacity-45" : ""}`}
                        aria-selected={ativa}
                      >
                        <td className="px-3 py-1.5 text-left font-sans">
                          {t.rotuloPara}
                          {t.parcial ? (
                            <Dica
                              texto={`Este trimestre ainda não terminou: só tem venda até ${t.parcial.ate}. Compará-lo com um trimestre inteiro faz a variação parecer pior do que é.`}
                            >
                              <span className="ml-1.5 cursor-help text-[12px] text-attention">
                                incompleto
                              </span>
                            </Dica>
                          ) : null}
                        </td>
                        <td className="px-2 py-1.5 text-right">{f.completo(t.valorPara)}</td>
                        {(["entraram", "cresceram", "diminuiram", "sairam"] as Categoria[]).map(
                          (k) => (
                            <td key={k} className={`px-2 py-1.5 text-right ${COR[k]}`}>
                              {t.partes[k].n === 0 ? "—" : f.sinal(t.partes[k].valor)}
                            </td>
                          ),
                        )}
                        <td
                          className={`px-3 py-1.5 text-right font-semibold ${t.delta >= 0 ? "text-iris" : "text-risk"}`}
                        >
                          {f.sinal(t.delta)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* direita: quem está em cada parte */}
          <aside
            aria-label="Clientes da categoria"
            className="flex w-[330px] shrink-0 flex-col border-l border-hair"
          >
            <div className="flex shrink-0 flex-wrap gap-1 border-b border-hair p-2">
              {CATEGORIAS.filter((k) => k !== "ajustes" || transicao.partes.ajustes.n > 0).map(
                (k) => (
                  <Dica key={k} texto={SIGNIFICADO[k]}>
                    <button
                      type="button"
                      onClick={() => setCategoria(k)}
                      aria-pressed={categoria === k}
                      className={`rounded border px-2 py-1 text-[12px] focus-visible:outline focus-visible:outline-2 focus-visible:outline-iris ${
                        categoria === k
                          ? "border-iris/50 bg-iris/15 text-foreground"
                          : "border-hair text-foreground/70 hover:bg-white/[0.06]"
                      }`}
                    >
                      {NOME_CATEGORIA[k]} ({transicao.partes[k].n})
                    </button>
                  </Dica>
                ),
              )}
            </div>
            <p className="shrink-0 px-3 pt-2 text-[12px] leading-snug text-foreground/60">
              {SIGNIFICADO[categoria]}
            </p>
            <ul className="min-h-0 flex-1 overflow-y-auto px-1 py-1">
              {lista.length === 0 ? (
                <li className="px-2 py-3 text-[12px] text-foreground/50">
                  Ninguém nesta categoria.
                </li>
              ) : (
                lista.slice(0, 60).map((c) => (
                  <li key={String(c.cliente)} className="border-b border-hair/60 px-2 py-1.5">
                    <div className="flex items-baseline gap-2">
                      <span className="min-w-0 flex-1 truncate text-[12.5px]" title={c.nome}>
                        {c.nome}
                      </span>
                      <span
                        className={`shrink-0 font-mono text-[12px] font-semibold tabular-nums ${c.delta >= 0 ? "text-iris" : "text-risk"}`}
                      >
                        {c.delta >= 0 ? "+" : "−"}
                        {f.curto(Math.abs(c.delta))}
                      </span>
                    </div>
                    <Dica
                      lado="left"
                      texto={
                        metrica === "valores"
                          ? `${c.nome} comprou ${brl(c.antes)} em ${transicao.rotuloDe} e ${brl(c.depois)} em ${transicao.rotuloPara}.`
                          : `${c.nome} ${metrica === "pecas" ? "comprou" : "fez"} ${f.completo(c.antes)} ${unidadeDe(metrica, c.antes)} em ${transicao.rotuloDe} e ${f.completo(c.depois)} ${unidadeDe(metrica, c.depois)} em ${transicao.rotuloPara}.`
                      }
                    >
                      <div className="cursor-help font-mono text-[12px] text-foreground/50">
                        {f.curto(c.antes)} → {f.curto(c.depois)}
                      </div>
                    </Dica>
                  </li>
                ))
              )}
              {lista.length > 60 ? (
                <li className="px-2 py-2 text-[12px] text-foreground/50">
                  Mostrando os 60 maiores de {lista.length}.
                </li>
              ) : null}
            </ul>
          </aside>
        </div>

        <div className="shrink-0 border-t border-hair px-3 py-1 text-[12px] leading-snug text-foreground/50">
          {ponte.transicoes.length} transições · série desde{" "}
          {ponte.inicio_serie.split("-").reverse().join("/")} (corte por data fixa; 2022–2024 ficam
          fora)
          {ponte.ultima_venda
            ? ` · última venda ${ponte.ultima_venda.split("-").reverse().join("/")}`
            : ""}{" "}
          · venda = pedidos P e F,{" "}
          {metrica === "valores"
            ? "valor dos itens"
            : metrica === "pecas"
              ? "soma das quantidades dos itens"
              : "pedidos contados uma vez cada"}{" "}
          · mostra o que mudou, não o porquê
        </div>
      </div>
    </TooltipProvider>
  );
}

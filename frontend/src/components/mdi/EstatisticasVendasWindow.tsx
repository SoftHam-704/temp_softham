/**
 * Vendas em pivot (menu Estatísticos) — o REP monta a PERGUNTA arrastando campos e o mesmo quadro vai ao Excel.
 *
 * Arquitetura (PIVOT-MOTOR-V2-DESENHO): o servidor agrega (`POST /estatisticas/vendas/pivot`, GROUPING SETS),
 * `pivotize` organiza em linhas × colunas e `PivotGrid` desenha. Esta janela só: monta a espec, valida o que dá
 * para validar antes de chamar, pede com debounce (cancelando o pedido anterior), e MOSTRA o que o servidor e o
 * motor avisarem — erro e aviso nunca ficam escondidos.
 */
import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import axios from "axios";
import { toast } from "sonner";
import {
  AlertCircle,
  ArrowDown,
  ArrowLeftRight,
  ArrowUp,
  ChevronDown,
  Download,
  GripVertical,
  Info,
  Loader2,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Sparkles,
  TriangleAlert,
  X,
} from "lucide-react";
import { api } from "@/lib/api";
import { PivotGrid } from "@/components/pivot/PivotGrid";
import {
  DIMENSOES,
  DIM_POR_ID,
  LIMITES,
  ORDEM_MEDIDAS,
  PRESETS,
  rotuloDimensao,
  validarEspec,
  type Preset,
} from "@/lib/pivot/catalogoVendas";
import { MEDIDAS_VENDAS } from "@/lib/pivot/medidas";
import {
  CARTOES_SIMPLES,
  PERIODOS_SIMPLES,
  intervaloDoPeriodo,
  periodoAtivo,
  type IdPeriodoSimples,
} from "@/lib/pivot/modoSimples";
import { useMdi } from "@/lib/mdi";
import { VendasSimples } from "./VendasSimples";
import { ESCALA_LETRA_MAIOR, estiloLetraMaior, useLetraMaior } from "@/lib/letraMaior";
import { VisoesSalvas } from "./VisoesSalvas";
import { juntarFiltros, planoDeDetalhe, type FiltrosDrill } from "@/lib/pivot/drill";
import { gravarDaEmpresa, lerDaEmpresa } from "@/lib/armazemDaEmpresa";
import { useAuthStore } from "@/stores/useAuthStore";
import {
  criarVisao,
  estadoDaVisao,
  excluirVisao,
  guardarVisoes,
  lerVisoes,
  nomeSugerido,
  type EstadoVisao,
  type Visao,
} from "@/lib/pivot/visoesSalvas";
import { nomeDoArquivo, paraMatriz } from "@/lib/pivot/paraMatriz";
import { pivotize } from "@/lib/pivot/pivotize";
import { paraColunasExtra, type AnaliseDoServidor } from "@/lib/pivot/analiseDoServidor";
import {
  MEDIDA_DA_METRICA,
  garantirPrincipal,
  ordemDaPrincipal,
  ordemDeUmaPergunta,
  trocarPrincipal,
} from "@/lib/pivot/principal";
import { pecasDoItem } from "@/lib/metricasDosMapas";
import { useMetrica } from "./bi/painel/canvas/metrica";
import { ChaveDeMetricaMapa } from "./MetricaDosMapas";
import type { Cabecalho, LinhaCubo, Ordenacao, ResultadoPivot } from "@/lib/pivot/tipos";

/* ── tipos do contrato ─────────────────────────────────────────────────── */
interface MetaCubo {
  linhas: number;
  tempoMs: number;
  caminho: string;
  guarda: unknown;
  avisos: string[];
  listaBranca?: unknown;
}

interface DadosCubo {
  cubo: LinhaCubo[];
  meta: MetaCubo;
  /** A análise que o SERVIDOR montou para esta pergunta (Curva ABC, Δ, frases); `null` = o servidor não a devolveu. */
  analise: AnaliseDoServidor | null;
  /** A espec que GEROU estes dados (a grade nunca mistura dado novo com espec antiga). */
  spec: { linhas: string[]; colunas: string[]; medidas: string[] };
  filtros: {
    dataIni: string;
    dataFim: string;
    ufs: string[];
    nIndustrias: number;
    mesmoPeriodo: boolean;
  };
}

interface ErroServidor {
  code?: string;
  message: string;
}

type Zona = "linhas" | "colunas";
type Opcao = { value: string; label: string };
type Direcao = "asc" | "desc";

const UFS = [
  "AC",
  "AL",
  "AP",
  "AM",
  "BA",
  "CE",
  "DF",
  "ES",
  "GO",
  "MA",
  "MT",
  "MS",
  "MG",
  "PA",
  "PB",
  "PR",
  "PE",
  "PI",
  "RJ",
  "RN",
  "RS",
  "RO",
  "RR",
  "SC",
  "SP",
  "SE",
  "TO",
];

const DEBOUNCE_MS = 400;
const CHAVE_MODO = "repone.vendas.modo";

/* ── datas (sem fuso: tudo em "AAAA-MM-DD") ────────────────────────────── */
const p2 = (n: number) => String(n).padStart(2, "0");
const isoDeUtc = (d: Date) =>
  `${d.getUTCFullYear()}-${p2(d.getUTCMonth() + 1)}-${p2(d.getUTCDate())}`;
function hojeIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
}
function periodoEsteAno(hoje: string) {
  return { ini: `${hoje.slice(0, 4)}-01-01`, fim: hoje };
}
function periodoAnoPassado(hoje: string) {
  const a = Number(hoje.slice(0, 4)) - 1;
  return { ini: `${a}-01-01`, fim: `${a}-12-31` };
}
/** Do 1º de janeiro de 2 anos atrás até hoje: 3 anos (o corrente PARCIAL), para comparar no mesmo trecho. */
function periodoTresAnos(hoje: string) {
  return { ini: `${Number(hoje.slice(0, 4)) - 2}-01-01`, fim: hoje };
}
function periodoUltimos12(hoje: string) {
  const [a, m, d] = hoje.split("-").map(Number);
  // do dia seguinte ao mesmo dia do ano anterior até hoje (12 meses fechados)
  const ini = new Date(Date.UTC(a - 1, m - 1, d + 1));
  return { ini: isoDeUtc(ini), fim: hoje };
}

/* ── estilos reaproveitados ────────────────────────────────────────────── */
const CAMPO =
  "h-7 rounded border border-hair bg-white/[0.04] px-2 text-[12px] text-foreground outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-iris";
const BOTAO =
  "inline-flex h-7 items-center gap-1 rounded border border-hair bg-white/[0.04] px-2 text-[12px] text-foreground/85 hover:bg-white/10 hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-iris disabled:cursor-not-allowed disabled:opacity-40";
const ICONE =
  "flex h-5 w-5 shrink-0 items-center justify-center rounded text-foreground/55 hover:bg-white/10 hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-iris disabled:cursor-not-allowed disabled:opacity-30";
const ROTULO_CAMPO = "text-[12px] font-semibold uppercase tracking-wider text-foreground/50";

/* ══════════════════════════════════════════════════════════════════════════
   Filtro multi-seleção (inline — sem portal, para ficar sempre DENTRO da janela MDI)
   ══════════════════════════════════════════════════════════════════════════ */
function FiltroMulti({
  rotulo,
  opcoes,
  valores,
  onChange,
  busca,
  carregando,
}: {
  rotulo: string;
  opcoes: Opcao[];
  valores: string[];
  onChange: (v: string[]) => void;
  busca?: boolean;
  carregando?: boolean;
}) {
  const [aberto, setAberto] = React.useState(false);
  const [q, setQ] = React.useState("");
  const raiz = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    if (!aberto) return;
    const fora = (e: MouseEvent) => {
      if (raiz.current && !raiz.current.contains(e.target as Node)) setAberto(false);
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setAberto(false);
      }
    };
    document.addEventListener("mousedown", fora);
    document.addEventListener("keydown", esc, true);
    return () => {
      document.removeEventListener("mousedown", fora);
      document.removeEventListener("keydown", esc, true);
    };
  }, [aberto]);

  const filtradas = React.useMemo(() => {
    const t = q.trim().toLowerCase();
    return t ? opcoes.filter((o) => o.label.toLowerCase().includes(t)) : opcoes;
  }, [opcoes, q]);

  const marcado = new Set(valores);
  const alternar = (v: string) =>
    onChange(marcado.has(v) ? valores.filter((x) => x !== v) : [...valores, v]);

  return (
    <div ref={raiz} className="relative">
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={aberto}
        onClick={() => setAberto((a) => !a)}
        className={`${CAMPO} inline-flex items-center gap-1.5 hover:bg-white/10`}
        title={valores.length ? `${rotulo}: ${valores.length} selecionada(s)` : `${rotulo}: todas`}
      >
        <span className="text-foreground/60">{rotulo}</span>
        <span
          className={`min-w-[1.25rem] rounded px-1 text-center font-mono text-[12px] ${
            valores.length ? "bg-iris/15 text-iris" : "text-foreground/40"
          }`}
        >
          {valores.length || "todas"}
        </span>
        <ChevronDown className="h-3 w-3 text-foreground/50" aria-hidden />
      </button>
      {aberto ? (
        <div className="absolute left-0 top-full z-40 mt-1 w-64 rounded-md border border-hair bg-[oklch(0.2_0.01_250)] p-2 shadow-xl">
          {busca ? (
            <input
              autoFocus
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder={`Buscar ${rotulo.toLowerCase()}…`}
              className={`${CAMPO} mb-1.5 w-full`}
            />
          ) : null}
          <div role="listbox" aria-multiselectable className="max-h-56 overflow-y-auto">
            {carregando ? (
              <div className="px-2 py-3 text-[12px] text-foreground/50">Carregando…</div>
            ) : filtradas.length === 0 ? (
              <div className="px-2 py-3 text-[12px] text-foreground/50">Nada encontrado.</div>
            ) : (
              filtradas.map((o) => (
                <label
                  key={o.value}
                  className="flex cursor-pointer items-center gap-2 rounded px-2 py-1 text-[12px] hover:bg-white/10"
                >
                  <input
                    type="checkbox"
                    checked={marcado.has(o.value)}
                    onChange={() => alternar(o.value)}
                    className="accent-[var(--iris)]"
                  />
                  <span className="truncate">{o.label}</span>
                </label>
              ))
            )}
          </div>
          <div className="mt-1.5 flex items-center justify-between border-t border-hair pt-1.5">
            <button
              type="button"
              className="text-[12px] text-foreground/60 hover:text-foreground disabled:opacity-40"
              disabled={valores.length === 0}
              onClick={() => onChange([])}
            >
              Limpar
            </button>
            <button
              type="button"
              className="text-[12px] text-foreground/60 hover:text-foreground"
              onClick={() => setAberto(false)}
            >
              Fechar
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

/* ══════════════════════════════════════════════════════════════════════════
   A janela
   ══════════════════════════════════════════════════════════════════════════ */
export function EstatisticasVendasWindow() {
  const hoje = React.useMemo(hojeIso, []);
  const inicial = PRESETS[0];
  /* A MEDIDA PRINCIPAL (D-M-01): o seletor Métricas do sistema (o MESMO do BI) manda no mapa — Valores → valor, Peças → qtd,
     Pedidos → pedidos. ABC, Δ, frases e a ordenação "por medida" acompanham; as medidas marcáveis seguem existindo (ver
     `lib/pivot/principal.ts`: a principal está sempre marcada e a troca preserva as outras marcações). */
  const { metrica } = useMetrica();
  const principal = MEDIDA_DA_METRICA[metrica];

  /* espec */
  const [linhas, setLinhas] = React.useState<string[]>(inicial.linhas);
  const [colunas, setColunas] = React.useState<string[]>(inicial.colunas);
  const [medidas, setMedidas] = React.useState<string[]>(() =>
    garantirPrincipal(inicial.medidas, principal),
  );
  const [ordenar, setOrdenar] = React.useState<{ medida: string; direcao: Direcao } | null>(null);
  /* Troca de métrica = ajuste do estado NO RENDER (padrão do React para estado derivado de prop): sem render intermediário,
     sem pedido duplo ao servidor. A principal antiga sai, a nova entra no lugar dela; a ordenação por ela vai junto. */
  const [principalAplicada, setPrincipalAplicada] = React.useState(principal);
  if (principalAplicada !== principal) {
    setPrincipalAplicada(principal);
    setMedidas((m) => trocarPrincipal(m, principalAplicada, principal));
    setOrdenar((o) => ordemDaPrincipal(o, principalAplicada, principal));
  }
  const [calor, setCalor] = React.useState(false);
  const [destacarVazios, setDestacarVazios] = React.useState(false);
  const { openWindow } = useMdi();

  /* modo: o simples (cartões em português) é a porta de entrada; o pivot completo fica um clique atrás.
     A escolha do REP é lembrada neste navegador (sem a memória, a janela abre simples — e nada quebra). */
  const [modo, setModo] = React.useState<"simples" | "avancado">("simples");
  React.useEffect(() => {
    try {
      if (window.localStorage.getItem(CHAVE_MODO) === "avancado") setModo("avancado");
    } catch {
      /* navegador sem storage: segue no simples */
    }
  }, []);
  const trocarModo = (m: "simples" | "avancado") => {
    setModo(m);
    try {
      window.localStorage.setItem(CHAVE_MODO, m);
    } catch {
      /* sem storage: a escolha vale só nesta abertura */
    }
  };
  const [cartaoAtivo, setCartaoAtivo] = React.useState<string | null>("vendi");
  /* A+ vale só no modo simples (o avançado é para quem monta a própria pergunta e quer a grade densa). */
  const [letraMaior, alternarLetraMaior] = useLetraMaior();
  const escala = modo === "simples" && letraMaior ? ESCALA_LETRA_MAIOR : 1;

  /* ── detalhamento (drill): rede › cliente › pedido › item. `drill` = filtros acumulados dos cliques; `trilha` = o caminho
     percorrido, com a foto do estado ANTES de cada passo (é o que permite voltar a qualquer ponto). ── */
  const [drill, setDrill] = React.useState<FiltrosDrill>({});
  const [trilha, setTrilha] = React.useState<
    Array<{
      rotulo: string;
      antes: {
        linhas: string[];
        colunas: string[];
        ordenar: { medida: string; direcao: Direcao } | null;
        drill: FiltrosDrill;
        abc: boolean;
        comparar: boolean;
        cartao: string | null;
      };
    }>
  >([]);

  /* ── perguntas salvas (por usuário, neste navegador; só a espec — o número é sempre recalculado) ── */
  const userId = useAuthStore((st) => st.user?.id);
  const chaveVisoes = `repone.vendas.visoes.v1.${userId ?? "anon"}`;
  const [visoes, setVisoes] = React.useState<Visao[]>([]);
  React.useEffect(() => {
    try {
      setVisoes(lerVisoes(lerDaEmpresa(window.localStorage, chaveVisoes)));
    } catch {
      setVisoes([]); // sem storage: as perguntas salvas valem só nesta abertura
    }
  }, [chaveVisoes]);
  const gravarVisoes = (vs: Visao[]) => {
    setVisoes(vs);
    try {
      gravarDaEmpresa(window.localStorage, chaveVisoes, guardarVisoes(vs));
    } catch {
      toast.error(
        "Não foi possível guardar neste navegador: a pergunta vale só enquanto a janela estiver aberta.",
      );
    }
  };
  const [periodoSimples, setPeriodoSimples] = React.useState<IdPeriodoSimples>("este-ano");
  const [colapsados, setColapsados] = React.useState<ReadonlySet<string>>(new Set());

  /* filtros */
  const [dataIni, setDataIni] = React.useState(() => periodoEsteAno(hoje).ini);
  const [dataFim, setDataFim] = React.useState(() => periodoEsteAno(hoje).fim);
  const [situacoes, setSituacoes] = React.useState<string[]>(["P", "F"]);
  /* análises derivadas (colunas ao lado do rótulo) */
  const [abc, setAbc] = React.useState(false);
  const [comparar, setComparar] = React.useState(false);
  const [mesmoPeriodo, setMesmoPeriodo] = React.useState(false);
  const [industrias, setIndustrias] = React.useState<string[]>([]);
  const [ufs, setUfs] = React.useState<string[]>([]);

  /* tela */
  const [painel, setPainel] = React.useState(true);
  const [msgLocal, setMsgLocal] = React.useState<string | null>(null);
  const [dados, setDados] = React.useState<DadosCubo | null>(null);
  const [carregando, setCarregando] = React.useState(false);
  const [erroServidor, setErroServidor] = React.useState<ErroServidor | null>(null);
  const [exportando, setExportando] = React.useState(false);
  const arrastando = React.useRef<{ id: string; de: Zona | "painel"; indice: number } | null>(null);
  const [sobre, setSobre] = React.useState<string | null>(null); // zona/chip sob o arrasto

  const { data: opcoesIndustria, isLoading: carregandoInd } = useQuery({
    queryKey: ["estatisticas", "industrias"],
    queryFn: async (): Promise<Opcao[]> => {
      const { data } = await api.get("/aux/industrias");
      const rows = (data?.data ?? data ?? []) as Record<string, unknown>[];
      return rows
        .map((r) => ({
          value: String(r.value ?? r.for_codigo ?? ""),
          label: String(r.label ?? r.for_nomered ?? r.for_nome ?? ""),
        }))
        .filter((o) => o.value !== "");
    },
    staleTime: 5 * 60_000,
  });
  const opcoesUf = React.useMemo(() => UFS.map((u) => ({ value: u, label: u })), []);

  /* ── a espec que irá ao servidor ──────────────────────────────────────── */
  const industriasNum = React.useMemo(
    () => industrias.map(Number).filter((n) => Number.isSafeInteger(n)),
    [industrias],
  );
  const erroLocal = React.useMemo(() => {
    if (situacoes.length === 0) return "Marque ao menos uma situação do pedido (P ou F).";
    if (mesmoPeriodo) {
      if (!(dataIni && dataFim)) return "“Mesmo período em todos os anos” exige De e Até.";
      if (dataIni.slice(5) > dataFim.slice(5))
        return "O período cruza a virada do ano (ex.: 01/11 a 31/03): para comparar anos, escolha um trecho dentro do mesmo ano (ex.: 01/01 até hoje).";
    }
    return validarEspec(linhas, colunas, medidas, {
      dataIni,
      dataFim,
      industrias: drill.industria ?? industriasNum,
    });
  }, [linhas, colunas, medidas, dataIni, dataFim, industriasNum, situacoes, mesmoPeriodo, drill]);

  const corpo = React.useMemo(
    () => ({
      linhas,
      colunas,
      medidas,
      filtros: {
        situacoes,
        ...(dataIni ? { data_ini: dataIni } : {}),
        ...(dataFim ? { data_fim: dataFim } : {}),
        ...(mesmoPeriodo && dataIni && dataFim ? { mesmo_periodo: true } : {}),
        ...(industriasNum.length ? { industria: industriasNum } : {}),
        ...(ufs.length ? { uf: ufs } : {}),
        ...drill, // o detalhamento vence os filtros da barra (é o recorte mais novo)
      },
      /* O que o SERVIDOR calcula para esta pergunta (E3b): medida principal, ordenação das linhas e os interruptores.
         Aditivo: o cubo e o SQL são os mesmos; só vem de volta um bloco `analise` (ABC, Δ e frases prontos). */
      analise: {
        medida: principal,
        abc,
        comparar,
        leituraSimples: modo === "simples",
        ...(ordenar && medidas.includes(ordenar.medida) ? { ordenar } : {}),
      },
    }),
    [
      linhas,
      colunas,
      medidas,
      situacoes,
      dataIni,
      dataFim,
      mesmoPeriodo,
      industriasNum,
      ufs,
      drill,
      principal,
      abc,
      comparar,
      modo,
      ordenar,
    ],
  );
  const chave = JSON.stringify(corpo);

  /* ── pedido: debounce + cancelamento ──────────────────────────────────── */
  React.useEffect(() => {
    if (erroLocal) {
      setCarregando(false);
      return;
    }
    setCarregando(true);
    const ctrl = new AbortController();
    const t = setTimeout(async () => {
      try {
        const { data } = await api.post("/estatisticas/vendas/pivot", corpo, {
          signal: ctrl.signal,
        });
        if (ctrl.signal.aborted) return;
        setErroServidor(null);
        setDados({
          cubo: (data?.data ?? []) as LinhaCubo[],
          analise: (data?.analise ?? null) as AnaliseDoServidor | null,
          meta: data?.meta as MetaCubo,
          spec: { linhas: corpo.linhas, colunas: corpo.colunas, medidas: corpo.medidas },
          filtros: {
            dataIni: corpo.filtros.data_ini ?? "",
            dataFim: corpo.filtros.data_fim ?? "",
            ufs: corpo.filtros.uf ?? [],
            nIndustrias: corpo.filtros.industria?.length ?? 0,
            mesmoPeriodo: !!corpo.filtros.mesmo_periodo,
          },
        });
        setCarregando(false);
      } catch (e) {
        if (axios.isCancel(e) || ctrl.signal.aborted) return;
        const resp = axios.isAxiosError(e) ? e.response?.data : undefined;
        setErroServidor({
          code: resp?.code,
          message:
            resp?.message ??
            (axios.isAxiosError(e) && !e.response
              ? "Sem resposta do servidor. Verifique a conexão e tente de novo."
              : e instanceof Error
                ? e.message
                : "Erro desconhecido ao consultar as vendas."),
        });
        setCarregando(false);
      }
    }, DEBOUNCE_MS);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
    // `chave` representa `corpo` por valor: refaz só quando a espec/filtros MUDAM de fato.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chave, erroLocal]);

  /* ── motor ────────────────────────────────────────────────────────────── */
  const ordenacao = React.useMemo(
    () => (ordenar && dados?.spec.medidas.includes(ordenar.medida) ? ordenar : null),
    [ordenar, dados],
  );
  const { resultado, erroMotor } = React.useMemo((): {
    resultado: ResultadoPivot | null;
    erroMotor: string | null;
  } => {
    if (!dados) return { resultado: null, erroMotor: null };
    try {
      const ord: Ordenacao | undefined = ordenacao
        ? { medida: ordenacao.medida, direcao: ordenacao.direcao }
        : undefined;
      return {
        resultado: pivotize(dados.cubo, { ...dados.spec, ordenarLinhas: ord }, MEDIDAS_VENDAS),
        erroMotor: null,
      };
    } catch (e) {
      return {
        resultado: null,
        erroMotor: `O quadro não pôde ser montado: ${e instanceof Error ? e.message : String(e)}`,
      };
    }
  }, [dados, ordenacao]);

  /* ── análises derivadas: colunas ao lado do rótulo + a leitura do quadro ─────────────────────────────
     Vêm PRONTAS do servidor (E3b: a tela nunca calcula ABC, Δ, ticket nem frase); aqui só se converte o formato para a grade e
     o Excel — as MESMAS colunas nos dois, então "Excel idêntico à tela" continua valendo. */
  const analise = React.useMemo(
    () => ({
      extras: paraColunasExtra(dados?.analise),
      leitura: dados?.analise?.leitura ?? [],
    }),
    [dados],
  );
  /* O silêncio é que precisa de atenção: se a análise foi pedida e o servidor não a devolveu (servidor mais antigo que a
     tela), a janela diz — ABC e Δ não somem calados. */
  const semAnalise = !!dados && !dados.analise && dados.cubo.length > 0;

  // colapso é por espec: ao trocar as linhas, os ids antigos não valem mais
  const assinaturaLinhas = dados?.spec.linhas.join(">") ?? "";
  React.useEffect(() => {
    setColapsados(new Set());
  }, [assinaturaLinhas]);

  const alternarColapso = React.useCallback((id: string) => {
    setColapsados((prev) => {
      const n = new Set(prev);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  }, []);
  const gruposColapsaveis = React.useMemo(
    () => resultado?.linhas.filter((l) => l.tipo === "subtotal").map((l) => l.id) ?? [],
    [resultado],
  );

  const ordenarPorMedida = React.useCallback((medida: string) => {
    setOrdenar((o) => ({
      medida,
      direcao: o?.medida === medida && o.direcao === "desc" ? "asc" : "desc",
    }));
  }, []);

  const medidaDoCalor = React.useMemo(() => {
    if (!dados) return null;
    return (
      dados.spec.medidas.find((m) => {
        const f = MEDIDAS_VENDAS[m]?.formato;
        return f === "moeda" || f === "inteiro" || f === "decimal";
      }) ?? null
    );
  }, [dados]);

  /* ── edição da espec (DnD + teclado usam as mesmas funções) ───────────── */
  const aplicarPreset = (p: Preset) => {
    setDrill({});
    setTrilha([]);
    setLinhas(p.linhas);
    setColunas(p.colunas);
    setMedidas(garantirPrincipal(p.medidas, principal));
    setOrdenar(
      ordemDeUmaPergunta(
        p.ordenar ? { medida: p.ordenar.medida, direcao: p.ordenar.direcao } : null,
        principal,
      ),
    );
    setAbc(!!p.abc);
    setComparar(!!p.comparar);
    setMesmoPeriodo(!!p.mesmoPeriodo);
    if (p.periodo) {
      const per = p.periodo === "tresAnos" ? periodoTresAnos(hoje) : periodoEsteAno(hoje);
      setDataIni(per.ini);
      setDataFim(per.fim);
    }
    setMsgLocal(null);
  };
  /* ── modo simples: cartão = pergunta pronta (ou outra janela); período em palavras ─────────────── */
  const escolherCartao = (id: string) => {
    const c = CARTOES_SIMPLES.find((x) => x.id === id);
    if (!c) return;
    if (c.janela) {
      openWindow(c.janela);
      return;
    }
    const p = PRESETS.find((x) => x.id === c.presetId);
    if (!p) return;
    aplicarPreset(p); // pergunta fixa (compara anos) traz o próprio período
    setCartaoAtivo(id);
    if (!c.periodoFixo) {
      const per = intervaloDoPeriodo(periodoSimples, hoje);
      setDataIni(per.ini);
      setDataFim(per.fim);
    }
  };
  const escolherPeriodo = (id: IdPeriodoSimples) => {
    setPeriodoSimples(id);
    const per = intervaloDoPeriodo(id, hoje);
    setDataIni(per.ini);
    setDataFim(per.fim);
  };

  /* ── detalhamento: o chevron » ao lado de uma linha desce um nível; a trilha volta a qualquer ponto ───────── */
  const acaoDaLinha = (l: Cabecalho): string | null =>
    dados
      ? (planoDeDetalhe(dados.spec.linhas, l.caminho, l.rotulo, rotuloDimensao)?.proxima.texto ??
        null)
      : null;
  const fotoDoPasso = () => ({
    linhas,
    colunas,
    ordenar,
    drill,
    abc,
    comparar,
    cartao: cartaoAtivo,
  });
  const detalhar = (l: Cabecalho) => {
    if (!dados) return;
    const plano = planoDeDetalhe(dados.spec.linhas, l.caminho, l.rotulo, rotuloDimensao);
    if (!plano) return;
    setTrilha((t) => [...t, { rotulo: plano.passo, antes: fotoDoPasso() }]);
    setDrill((d) => juntarFiltros(d, plano.filtros));
    setLinhas([plano.proxima.dim]);
    setColunas((c) => c.filter((x) => x !== plano.proxima.dim));
    setOrdenar({ medida: principal, direcao: "desc" });
    setAbc(false); // classe A/B/C e Δ são do nível de onde se veio, não do detalhe
    setComparar(false);
    setCartaoAtivo(null);
    setMsgLocal(null);
  };
  const voltarPara = (k: number) => {
    const alvo = trilha[k]?.antes;
    if (!alvo) return;
    setLinhas(alvo.linhas);
    setColunas(alvo.colunas);
    setOrdenar(alvo.ordenar);
    setDrill(alvo.drill);
    setAbc(alvo.abc);
    setComparar(alvo.comparar);
    setCartaoAtivo(alvo.cartao);
    setTrilha(trilha.slice(0, k));
    setMsgLocal(null);
  };

  const estadoAtual = (): EstadoVisao => ({
    linhas,
    colunas,
    medidas,
    ordenar,
    dataIni,
    dataFim,
    situacoes,
    industrias,
    ufs,
    abc,
    comparar,
    mesmoPeriodo,
    calor,
    destacarVazios,
  });
  const salvarPergunta = (nome: string): string | null => {
    const r = criarVisao(
      nome,
      estadoAtual(),
      hoje,
      visoes,
      () =>
        globalThis.crypto?.randomUUID?.() ??
        `v${Date.now()}${Math.random().toString(36).slice(2, 6)}`,
    );
    if (!r.ok) return r.motivo;
    gravarVisoes(r.visoes);
    toast.success(
      r.substituiu ? `Pergunta “${r.visao.nome}” atualizada.` : `Pergunta “${r.visao.nome}” salva.`,
    );
    return null;
  };
  const aplicarVisao = (v: Visao) => {
    setDrill({});
    setTrilha([]);
    const e = estadoDaVisao(v, hoje);
    setLinhas(e.linhas);
    setColunas(e.colunas);
    setMedidas(garantirPrincipal(e.medidas, principal));
    setOrdenar(ordemDeUmaPergunta(e.ordenar, principal));
    setDataIni(e.dataIni);
    setDataFim(e.dataFim);
    setSituacoes(e.situacoes);
    setIndustrias(e.industrias);
    setUfs(e.ufs);
    setAbc(e.abc);
    setComparar(e.comparar);
    setMesmoPeriodo(e.mesmoPeriodo);
    setCalor(e.calor);
    setDestacarVazios(e.destacarVazios);
    setCartaoAtivo(null); // a pergunta salva não é nenhum dos cartões
    if (v.periodo.tipo === "palavra") setPeriodoSimples(v.periodo.id);
    setMsgLocal(null);
  };
  const presetAtual = React.useMemo(
    () =>
      PRESETS.find(
        (p) =>
          p.linhas.join() === linhas.join() &&
          p.colunas.join() === colunas.join() &&
          [...garantirPrincipal(p.medidas, principal)].sort().join() === [...medidas].sort().join(),
      ) ?? null,
    [linhas, colunas, medidas, principal],
  );

  /** Põe a dimensão numa zona (na posição `indice`, ou no fim). Recusa com mensagem se violar uma regra. */
  const colocar = (id: string, para: Zona, indice?: number) => {
    const dim = DIM_POR_ID[id];
    if (!dim) return;
    if (para === "colunas" && dim.soLinhas) {
      setMsgLocal(`"${dim.rotulo}" só pode ficar nas Linhas (são milhares de membros).`);
      return;
    }
    const origemLinhas = linhas.indexOf(id);
    const origemColunas = colunas.indexOf(id);
    const nl = linhas.filter((d) => d !== id);
    const nc = colunas.filter((d) => d !== id);
    const alvo = para === "linhas" ? nl : nc;
    let pos = indice ?? alvo.length;
    const origemMesmaZona = para === "linhas" ? origemLinhas : origemColunas;
    if (origemMesmaZona >= 0 && indice !== undefined && origemMesmaZona < indice) pos = indice - 1;
    alvo.splice(Math.max(0, Math.min(pos, alvo.length)), 0, id);
    if (nl.length > LIMITES.linhas) {
      setMsgLocal(`No máximo ${LIMITES.linhas} dimensões nas Linhas.`);
      return;
    }
    if (nc.length > LIMITES.colunas) {
      setMsgLocal(`No máximo ${LIMITES.colunas} dimensões nas Colunas.`);
      return;
    }
    if (nl.length + nc.length > LIMITES.total) {
      setMsgLocal(`No máximo ${LIMITES.total} dimensões no total (Linhas + Colunas).`);
      return;
    }
    setMsgLocal(null);
    setLinhas(nl);
    setColunas(nc);
  };
  const remover = (id: string) => {
    setMsgLocal(null);
    setLinhas((l) => l.filter((d) => d !== id));
    setColunas((c) => c.filter((d) => d !== id));
  };
  const mover = (zona: Zona, id: string, delta: -1 | 1) => {
    const set = zona === "linhas" ? setLinhas : setColunas;
    set((arr) => {
      const i = arr.indexOf(id);
      const j = i + delta;
      if (i < 0 || j < 0 || j >= arr.length) return arr;
      const n = [...arr];
      [n[i], n[j]] = [n[j], n[i]];
      return n;
    });
  };
  /* A ORDEM das medidas é a ordem das colunas na tela E no Excel (o REP monta na ordem do portal da indústria dele):
     marcar uma medida a põe no FIM; ↑↓ no painel reordenam. */
  const alternarMedida = (id: string) =>
    setMedidas((m) =>
      m.includes(id) ? (id === principal ? m : m.filter((x) => x !== id)) : [...m, id],
    );
  const moverMedida = (id: string, delta: -1 | 1) =>
    setMedidas((m) => {
      const i = m.indexOf(id);
      const j = i + delta;
      if (i < 0 || j < 0 || j >= m.length) return m;
      const n = [...m];
      [n[i], n[j]] = [n[j], n[i]];
      return n;
    });

  /* ── DnD nativo ───────────────────────────────────────────────────────── */
  const iniciarArrasto = (e: React.DragEvent, id: string, de: Zona | "painel", indice = -1) => {
    arrastando.current = { id, de, indice };
    e.dataTransfer.setData("text/plain", id);
    e.dataTransfer.effectAllowed = "move";
  };
  const fimArrasto = () => {
    arrastando.current = null;
    setSobre(null);
  };
  const soltar = (e: React.DragEvent, zona: Zona, indice?: number) => {
    e.preventDefault();
    e.stopPropagation();
    const id = arrastando.current?.id ?? e.dataTransfer.getData("text/plain");
    fimArrasto();
    if (id) colocar(id, zona, indice);
  };
  const sobreArrasto = (e: React.DragEvent, chaveSobre: string) => {
    if (!arrastando.current) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = "move";
    if (sobre !== chaveSobre) setSobre(chaveSobre);
  };

  /* Peças: inteiro, MENOS na linha de um PRODUTO que tem fração (0,1% das linhas de pedido da R.O): aí "2,5" (`pecasDoItem`).
     Totais e subtotais seguem inteiros. A mesma regra vale na grade e no Excel. */
  const fracaoNaLinha = React.useCallback(
    (l: Cabecalho) =>
      l.tipo === "folha" && dados?.spec.linhas[dados.spec.linhas.length - 1] === "produto",
    [dados],
  );
  const formatarCelula = React.useCallback(
    (l: Cabecalho, medida: string, v: number | string | null) =>
      medida === "qtd" && typeof v === "number" && fracaoNaLinha(l) ? pecasDoItem(v) : null,
    [fracaoNaLinha],
  );

  /* ── exportar ─────────────────────────────────────────────────────────── */
  const exportar = async () => {
    if (!dados || !resultado) return;
    setExportando(true);
    try {
      const { exportarExcel } = await import("@/lib/pivot/exportarExcel");
      const matriz = paraMatriz({
        resultado,
        spec: dados.spec,
        defs: MEDIDAS_VENDAS,
        colapsados,
        rotuloDim: rotuloDimensao,
        extras: analise.extras,
        fracaoNaLinha,
      });
      await exportarExcel(matriz, nomeDoArquivo(dados.spec, { ...dados.filtros }, hojeIso()));
    } catch (e) {
      toast.error(
        `Não foi possível gerar o Excel: ${e instanceof Error ? e.message : "erro desconhecido"}`,
      );
    } finally {
      setExportando(false);
    }
  };

  /* ── pedaços de tela ──────────────────────────────────────────────────── */
  const atalho = (rotulo: string, curto: string, p: { ini: string; fim: string }) => (
    <button
      key={rotulo}
      type="button"
      className={`${BOTAO} px-1.5 text-[12px] ${dataIni === p.ini && dataFim === p.fim ? "border-iris/50 text-iris" : ""}`}
      title={`${rotulo}: ${p.ini.split("-").reverse().join("/")} a ${p.fim.split("-").reverse().join("/")}`}
      onClick={() => {
        setDataIni(p.ini);
        setDataFim(p.fim);
      }}
    >
      {curto}
    </button>
  );

  const alternarSituacao = (s: string) =>
    setSituacoes((cur) => (cur.includes(s) ? cur.filter((x) => x !== s) : [...cur, s].sort()));

  const zonaDrop = (zona: Zona, titulo: string, ids: string[]) => {
    const ativa = sobre === `zona:${zona}`;
    const max = zona === "linhas" ? LIMITES.linhas : LIMITES.colunas;
    return (
      <div
        onDragOver={(e) => sobreArrasto(e, `zona:${zona}`)}
        onDragLeave={() => setSobre((s) => (s === `zona:${zona}` ? null : s))}
        onDrop={(e) => soltar(e, zona)}
        className={`flex min-h-[40px] min-w-0 flex-1 items-center gap-1.5 rounded-md border border-dashed px-2 py-1 ${
          ativa ? "border-iris/70 bg-iris/[0.07]" : "border-hair bg-white/[0.02]"
        }`}
        aria-label={`Zona ${titulo}`}
      >
        <span className={`${ROTULO_CAMPO} w-[52px] shrink-0`}>{titulo}</span>
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1">
          {ids.length === 0 ? (
            <span className="text-[12px] text-foreground/40">
              Arraste campos para cá (ou use “+” no painel)
            </span>
          ) : null}
          {ids.map((id, i) => (
            <span
              key={id}
              draggable
              onDragStart={(e) => iniciarArrasto(e, id, zona, i)}
              onDragEnd={fimArrasto}
              onDragOver={(e) => sobreArrasto(e, `chip:${zona}:${id}`)}
              onDrop={(e) => soltar(e, zona, i)}
              className={`group inline-flex h-6 items-center gap-0.5 rounded border bg-white/[0.07] pl-1 pr-0.5 text-[12px] ${
                sobre === `chip:${zona}:${id}` ? "border-iris/70" : "border-hair"
              }`}
            >
              <GripVertical className="h-3 w-3 cursor-grab text-foreground/35" aria-hidden />
              <span className="px-0.5">{rotuloDimensao(id)}</span>
              <button
                type="button"
                className={ICONE}
                aria-label={`Mover ${rotuloDimensao(id)} para antes (${titulo})`}
                title={zona === "linhas" ? "Subir um nível" : "Mover para antes"}
                disabled={i === 0}
                onClick={() => mover(zona, id, -1)}
              >
                <ArrowUp className="h-3 w-3" aria-hidden />
              </button>
              <button
                type="button"
                className={ICONE}
                aria-label={`Mover ${rotuloDimensao(id)} para depois (${titulo})`}
                title={zona === "linhas" ? "Descer um nível" : "Mover para depois"}
                disabled={i === ids.length - 1}
                onClick={() => mover(zona, id, 1)}
              >
                <ArrowDown className="h-3 w-3" aria-hidden />
              </button>
              <button
                type="button"
                className={ICONE}
                aria-label={`Mover ${rotuloDimensao(id)} para ${zona === "linhas" ? "Colunas" : "Linhas"}`}
                title={`Mover para ${zona === "linhas" ? "Colunas" : "Linhas"}`}
                disabled={zona === "linhas" && DIM_POR_ID[id]?.soLinhas}
                onClick={() => colocar(id, zona === "linhas" ? "colunas" : "linhas")}
              >
                <ArrowLeftRight className="h-3 w-3" aria-hidden />
              </button>
              <button
                type="button"
                className={ICONE}
                aria-label={`Remover ${rotuloDimensao(id)}`}
                title="Remover"
                onClick={() => remover(id)}
              >
                <X className="h-3 w-3" aria-hidden />
              </button>
            </span>
          ))}
        </div>
        <span className="shrink-0 font-mono text-[12px] text-foreground/35">
          {ids.length}/{max}
        </span>
      </div>
    );
  };

  const grupos: Array<"O quê" | "Quem" | "Onde" | "Quando"> = ["O quê", "Quem", "Onde", "Quando"];
  const nLinhasGrade = resultado ? resultado.linhas.filter((l) => l.tipo === "folha").length : 0;
  const avisosServidor = dados?.meta?.avisos ?? [];

  return (
    <div
      className="flex h-full min-h-0 flex-col bg-background text-foreground"
      style={estiloLetraMaior(escala)}
    >
      {/* ── modo simples: cartões em português + período em palavras ─────────────── */}
      {modo === "simples" ? (
        <VendasSimples
          cartoes={CARTOES_SIMPLES}
          ativo={cartaoAtivo}
          onEscolher={escolherCartao}
          periodos={PERIODOS_SIMPLES}
          periodoAtivo={periodoAtivo(dataIni, dataFim, hoje)}
          onPeriodo={escolherPeriodo}
          industrias={opcoesIndustria ?? []}
          industria={industrias[0] ?? ""}
          onIndustria={(v) => setIndustrias(v ? [v] : [])}
          onAvancado={() => trocarModo("avancado")}
          onExportar={exportar}
          exportando={exportando}
          podeExportar={!!dados && !!resultado && !carregando && !erroLocal && !erroServidor}
          letraMaior={letraMaior}
          onLetraMaior={alternarLetraMaior}
          metricas={<ChaveDeMetricaMapa />}
        />
      ) : null}

      {/* ── faixa de filtros (modo avançado) ─────────────────────────────────── */}
      {modo === "avancado" ? (
        <div className="flex shrink-0 flex-wrap items-center gap-x-2 gap-y-1 border-b border-hair bg-white/[0.02] px-2 py-1.5">
          <button
            type="button"
            onClick={() => trocarModo("simples")}
            className="inline-flex h-7 items-center gap-1 rounded border border-hair bg-white/[0.04] px-2 text-[12px] text-foreground/85 hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-iris"
            title="Voltar às perguntas prontas, em português"
          >
            ← Modo simples
          </button>
          <label className="flex items-center gap-1.5">
            <span className={ROTULO_CAMPO}>Pergunta</span>
            <select
              aria-label="Pergunta"
              className={`${CAMPO} w-[196px]`}
              value={presetAtual?.id ?? "custom"}
              onChange={(e) => {
                const p = PRESETS.find((x) => x.id === e.target.value);
                if (p) aplicarPreset(p);
              }}
            >
              {presetAtual ? null : <option value="custom">Personalizada</option>}
              {PRESETS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.rotulo}
                </option>
              ))}
            </select>
          </label>

          <div className="flex items-center gap-1">
            <label className="flex items-center gap-1">
              <span className={ROTULO_CAMPO}>De</span>
              <input
                type="date"
                aria-label="Período: data inicial"
                className={`${CAMPO} w-[118px] [color-scheme:dark]`}
                value={dataIni}
                max={dataFim || undefined}
                onChange={(e) => setDataIni(e.target.value)}
              />
            </label>
            <label className="flex items-center gap-1">
              <span className={ROTULO_CAMPO}>Até</span>
              <input
                type="date"
                aria-label="Período: data final"
                className={`${CAMPO} w-[118px] [color-scheme:dark]`}
                value={dataFim}
                min={dataIni || undefined}
                onChange={(e) => setDataFim(e.target.value)}
              />
            </label>
            {atalho("Este ano", "Este ano", periodoEsteAno(hoje))}
            {atalho("Ano passado", "Ano passado", periodoAnoPassado(hoje))}
            {atalho("Últimos 12 meses", "12 meses", periodoUltimos12(hoje))}
          </div>

          <div
            className="flex items-center gap-1"
            role="group"
            aria-label="Situação do pedido"
            title="Venda = pedidos com situação P e F (padrão). Desligue um para ver só o outro."
          >
            <span className={ROTULO_CAMPO}>Venda</span>
            {["P", "F"].map((s) => (
              <button
                key={s}
                type="button"
                aria-pressed={situacoes.includes(s)}
                onClick={() => alternarSituacao(s)}
                className={`h-7 w-7 rounded border font-mono text-[12px] font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-iris ${
                  situacoes.includes(s)
                    ? "border-iris/50 bg-iris/15 text-iris"
                    : "border-hair bg-white/[0.04] text-foreground/45 hover:bg-white/10"
                }`}
              >
                {s}
              </button>
            ))}
          </div>

          <label
            className="flex cursor-pointer items-center gap-1.5"
            title="Soma o MESMO trecho do ano em cada ano do período (ex.: 01/01 a 19/10 de 2024, 2025 e 2026): o ano corrente parcial deixa de ser comparado com ano cheio."
          >
            <input
              type="checkbox"
              checked={mesmoPeriodo}
              onChange={(e) => setMesmoPeriodo(e.target.checked)}
              className="accent-[var(--iris)]"
            />
            <span className="text-[12px] text-foreground/80">Mesmo período em todos os anos</span>
          </label>
          <label
            className="flex cursor-pointer items-center gap-1.5"
            title="Classifica cada linha em A (até 80% das vendas), B (até 95%) ou C. O item que cruza o limite fica na classe mais alta."
          >
            <input
              type="checkbox"
              checked={abc}
              onChange={(e) => {
                setAbc(e.target.checked);
                if (e.target.checked && !ordenar)
                  setOrdenar({ medida: principal, direcao: "desc" });
              }}
              className="accent-[var(--iris)]"
            />
            <span className="text-[12px] text-foreground/80">Curva ABC</span>
          </label>
          <label
            className="flex cursor-pointer items-center gap-1.5"
            title="Mostra a diferença (R$ e %) entre as duas últimas colunas de tempo: ano, trimestre ou mês."
          >
            <input
              type="checkbox"
              checked={comparar}
              onChange={(e) => setComparar(e.target.checked)}
              className="accent-[var(--iris)]"
            />
            <span className="text-[12px] text-foreground/80">Comparar (Δ)</span>
          </label>

          <FiltroMulti
            rotulo="Indústria"
            opcoes={opcoesIndustria ?? []}
            valores={industrias}
            onChange={setIndustrias}
            busca
            carregando={carregandoInd}
          />
          <FiltroMulti rotulo="UF" opcoes={opcoesUf} valores={ufs} onChange={setUfs} />
        </div>
      ) : null}

      <VisoesSalvas
        visoes={visoes}
        onAplicar={aplicarVisao}
        onSalvar={salvarPergunta}
        onExcluir={(id) => gravarVisoes(excluirVisao(visoes, id))}
        nomeSugerido={nomeSugerido(
          (modo === "simples" && cartaoAtivo
            ? CARTOES_SIMPLES.find((c) => c.id === cartaoAtivo)?.titulo
            : presetAtual?.rotulo) ?? null,
          visoes,
        )}
        podeSalvar={!erroLocal && trilha.length === 0}
      />

      {trilha.length > 0 ? (
        <nav
          aria-label="Caminho do detalhamento"
          className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-hair bg-iris/[0.05] px-3 py-1.5 text-[13px]"
        >
          <button
            type="button"
            onClick={() => voltarPara(0)}
            className="rounded px-1.5 py-0.5 text-foreground/80 underline-offset-2 hover:text-foreground hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-iris"
          >
            Início
          </button>
          {trilha.map((p, i) => (
            <React.Fragment key={`${i}-${p.rotulo}`}>
              <span aria-hidden className="text-foreground/35">
                ›
              </span>
              {i < trilha.length - 1 ? (
                <button
                  type="button"
                  onClick={() => voltarPara(i + 1)}
                  className="max-w-[260px] truncate rounded px-1.5 py-0.5 text-foreground/80 underline-offset-2 hover:text-foreground hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-iris"
                  title={p.rotulo}
                >
                  {p.rotulo}
                </button>
              ) : (
                <span
                  aria-current="page"
                  className="max-w-[320px] truncate px-1.5 font-semibold"
                  title={p.rotulo}
                >
                  {p.rotulo}
                </span>
              )}
            </React.Fragment>
          ))}
          <button
            type="button"
            onClick={() => voltarPara(trilha.length - 1)}
            className="ml-auto inline-flex h-7 items-center rounded border border-hair bg-white/[0.04] px-2.5 text-[12.5px] hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-iris"
          >
            ← Voltar um passo
          </button>
        </nav>
      ) : null}

      <div className="flex min-h-0 flex-1">
        {/* ── painel Campos ──────────────────────────────────────────── */}
        {modo === "avancado" && painel ? (
          <aside
            aria-label="Campos"
            className="flex w-[230px] shrink-0 flex-col border-r border-hair bg-white/[0.015]"
          >
            <div className="flex h-8 shrink-0 items-center justify-between border-b border-hair px-2.5">
              <span className={ROTULO_CAMPO}>Campos</span>
              <button
                type="button"
                className={ICONE}
                aria-label="Recolher painel de campos"
                title="Recolher painel"
                onClick={() => setPainel(false)}
              >
                <PanelLeftClose className="h-3.5 w-3.5" aria-hidden />
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto px-1.5 py-1.5">
              <div className={`${ROTULO_CAMPO} px-1 pb-1`}>Medidas</div>
              <p className="px-1 pb-1 text-[12px] leading-snug text-foreground/45">
                A ordem aqui é a ordem das colunas na tela e no Excel. Use ↑ ↓ para ajustar.
              </p>
              <ul>
                {[...medidas, ...ORDEM_MEDIDAS.filter((x) => !medidas.includes(x))].map((id) => {
                  const marcada = medidas.includes(id);
                  const pos = medidas.indexOf(id);
                  return (
                    <li key={id} className="flex items-center">
                      <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 rounded px-1.5 py-[3px] text-[12px] hover:bg-white/[0.06]">
                        <input
                          type="checkbox"
                          checked={marcada}
                          disabled={id === principal}
                          title={
                            id === principal
                              ? "Medida principal: vem do seletor Métricas e manda na Curva ABC, no Δ e nas frases"
                              : undefined
                          }
                          onChange={() => alternarMedida(id)}
                          className="accent-[var(--iris)]"
                        />
                        <span className="truncate">{MEDIDAS_VENDAS[id].rotulo}</span>
                      </label>
                      {marcada && medidas.length > 1 ? (
                        <span className="flex shrink-0 items-center">
                          <button
                            type="button"
                            className={ICONE}
                            aria-label={`Subir ${MEDIDAS_VENDAS[id].rotulo} (coluna mais à esquerda)`}
                            title="Mover para antes"
                            disabled={pos === 0}
                            onClick={() => moverMedida(id, -1)}
                          >
                            <ArrowUp className="h-3 w-3" aria-hidden />
                          </button>
                          <button
                            type="button"
                            className={ICONE}
                            aria-label={`Descer ${MEDIDAS_VENDAS[id].rotulo} (coluna mais à direita)`}
                            title="Mover para depois"
                            disabled={pos === medidas.length - 1}
                            onClick={() => moverMedida(id, 1)}
                          >
                            <ArrowDown className="h-3 w-3" aria-hidden />
                          </button>
                        </span>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
              {grupos.map((g) => (
                <div key={g} className="mt-2">
                  <div className={`${ROTULO_CAMPO} px-1 pb-0.5`}>{g}</div>
                  <ul>
                    {DIMENSOES.filter((d) => d.grupo === g).map((d) => {
                      const emUso = linhas.includes(d.id) || colunas.includes(d.id);
                      return (
                        <li
                          key={d.id}
                          draggable
                          onDragStart={(e) => iniciarArrasto(e, d.id, "painel")}
                          onDragEnd={fimArrasto}
                          className={`flex items-center gap-0.5 rounded px-1 py-[2px] hover:bg-white/[0.06] ${
                            emUso ? "text-foreground/45" : ""
                          }`}
                        >
                          <GripVertical
                            className="h-3 w-3 shrink-0 cursor-grab text-foreground/30"
                            aria-hidden
                          />
                          <span className="min-w-0 flex-1 truncate text-[12px] leading-tight">
                            {d.rotulo}
                            {d.requisito ? (
                              <span className="block truncate text-[12px] text-attention/80">
                                {d.requisito}
                              </span>
                            ) : null}
                          </span>
                          <button
                            type="button"
                            className={`${ICONE} w-auto gap-0.5 px-1 text-[12px] font-semibold`}
                            aria-label={`Adicionar ${d.rotulo} às Linhas`}
                            title="Adicionar às Linhas"
                            onClick={() => colocar(d.id, "linhas")}
                          >
                            <Plus className="h-2.5 w-2.5" aria-hidden />L
                          </button>
                          <button
                            type="button"
                            className={`${ICONE} w-auto gap-0.5 px-1 text-[12px] font-semibold`}
                            aria-label={`Adicionar ${d.rotulo} às Colunas`}
                            title={d.soLinhas ? "Só pode ficar nas Linhas" : "Adicionar às Colunas"}
                            disabled={d.soLinhas}
                            onClick={() => colocar(d.id, "colunas")}
                          >
                            <Plus className="h-2.5 w-2.5" aria-hidden />C
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ))}
            </div>
          </aside>
        ) : null}

        {/* ── centro ─────────────────────────────────────────────────── */}
        <div className="flex min-w-0 flex-1 flex-col">
          {modo === "avancado" ? (
            <>
              <div className="flex shrink-0 items-stretch gap-1.5 border-b border-hair px-2 py-1.5">
                {!painel ? (
                  <button
                    type="button"
                    className={`${ICONE} h-auto self-center`}
                    aria-label="Abrir painel de campos"
                    title="Abrir painel de campos"
                    onClick={() => setPainel(true)}
                  >
                    <PanelLeftOpen className="h-4 w-4" aria-hidden />
                  </button>
                ) : null}
                {zonaDrop("linhas", "Linhas", linhas)}
                {zonaDrop("colunas", "Colunas", colunas)}
              </div>

              {/* barra de ação do quadro */}
              <div className="flex shrink-0 flex-wrap items-center gap-x-2.5 gap-y-1 border-b border-hair px-2.5 py-1">
                <label className="flex items-center gap-1.5">
                  <span className={ROTULO_CAMPO}>Ordenar por</span>
                  <select
                    aria-label="Ordenar linhas por"
                    className={`${CAMPO} w-[130px]`}
                    value={ordenacao?.medida ?? "__rotulo"}
                    onChange={(e) =>
                      setOrdenar(
                        e.target.value === "__rotulo"
                          ? null
                          : { medida: e.target.value, direcao: ordenar?.direcao ?? "desc" },
                      )
                    }
                  >
                    <option value="__rotulo">Nome</option>
                    {medidas.map((m) => (
                      <option key={m} value={m}>
                        {MEDIDAS_VENDAS[m].rotulo}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    className={BOTAO}
                    disabled={!ordenacao}
                    aria-label={`Direção da ordenação: ${ordenacao?.direcao === "asc" ? "crescente" : "decrescente"}`}
                    title="Inverter a direção (clicar no cabeçalho de uma medida também ordena)"
                    onClick={() =>
                      ordenacao &&
                      setOrdenar({
                        medida: ordenacao.medida,
                        direcao: ordenacao.direcao === "desc" ? "asc" : "desc",
                      })
                    }
                  >
                    {ordenacao?.direcao === "asc" ? (
                      <ArrowUp className="h-3.5 w-3.5" aria-hidden />
                    ) : (
                      <ArrowDown className="h-3.5 w-3.5" aria-hidden />
                    )}
                    {ordenacao?.direcao === "asc" ? "Cresc." : "Decresc."}
                  </button>
                </label>

                <label
                  className="flex cursor-pointer items-center gap-1.5"
                  title={
                    medidaDoCalor
                      ? `Escala por coluna em “${MEDIDAS_VENDAS[medidaDoCalor].rotulo}” (só linhas folha)`
                      : "Sem medida numérica para colorir"
                  }
                >
                  <input
                    type="checkbox"
                    checked={calor}
                    disabled={!medidaDoCalor}
                    onChange={(e) => setCalor(e.target.checked)}
                    className="accent-[var(--iris)]"
                  />
                  <span className="text-[12px] text-foreground/80">Mapa de calor</span>
                </label>

                <label
                  className="flex cursor-pointer items-center gap-1.5"
                  title="Sombreia as células sem venda: onde o cliente (ou o item) NÃO compra. É o 'gap' do V1, à vista."
                >
                  <input
                    type="checkbox"
                    checked={destacarVazios}
                    onChange={(e) => setDestacarVazios(e.target.checked)}
                    className="accent-[var(--iris)]"
                  />
                  <span className="text-[12px] text-foreground/80">Destacar vazios</span>
                </label>

                {gruposColapsaveis.length > 0 ? (
                  <button
                    type="button"
                    className={BOTAO}
                    onClick={() =>
                      setColapsados((c) => (c.size > 0 ? new Set() : new Set(gruposColapsaveis)))
                    }
                  >
                    {colapsados.size > 0 ? "Expandir tudo" : "Recolher tudo"}
                  </button>
                ) : null}

                <span className="ml-auto flex items-center gap-2">
                  <ChaveDeMetricaMapa />
                  {carregando ? (
                    <span
                      className="flex items-center gap-1 text-[12px] text-foreground/55"
                      role="status"
                    >
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
                      Consultando…
                    </span>
                  ) : null}
                  <button
                    type="button"
                    className={`${BOTAO} border-iris/40 text-iris hover:text-iris`}
                    disabled={
                      !dados ||
                      !resultado ||
                      carregando ||
                      exportando ||
                      !!erroLocal ||
                      !!erroServidor
                    }
                    onClick={exportar}
                    title="Gera um .xlsx idêntico ao quadro da tela (respeita os grupos recolhidos)"
                  >
                    {exportando ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
                    ) : (
                      <Download className="h-3.5 w-3.5" aria-hidden />
                    )}
                    Exportar
                  </button>
                </span>
              </div>
            </>
          ) : null}

          {/* mensagens (nunca escondidas) */}
          {msgLocal ? (
            <div
              role="alert"
              className="flex shrink-0 items-center gap-2 border-b border-[oklch(0.76_0.15_60/40%)] bg-[oklch(0.76_0.15_60/10%)] px-3 py-1 text-[12px] text-[oklch(0.86_0.1_70)]"
            >
              <TriangleAlert className="h-3.5 w-3.5 shrink-0" aria-hidden />
              <span className="min-w-0 flex-1">{msgLocal}</span>
              <button
                type="button"
                className={ICONE}
                aria-label="Fechar aviso"
                onClick={() => setMsgLocal(null)}
              >
                <X className="h-3 w-3" aria-hidden />
              </button>
            </div>
          ) : null}
          {semAnalise && !erroLocal && !erroServidor ? (
            <div
              role="alert"
              className="flex shrink-0 items-center gap-2 border-b border-[oklch(0.76_0.15_60/40%)] bg-[oklch(0.76_0.15_60/10%)] px-3 py-1 text-[12px] text-[oklch(0.86_0.1_70)]"
            >
              <TriangleAlert className="h-3.5 w-3.5 shrink-0" aria-hidden />
              <span className="min-w-0 flex-1">
                O servidor não devolveu a análise (Curva ABC, variação e frases): ele está numa
                versão mais antiga que esta tela.
              </span>
            </div>
          ) : null}
          {analise.leitura.length > 0 && !erroLocal && !erroServidor ? (
            <div
              role="status"
              className={`flex shrink-0 items-start gap-2 border-b border-hair bg-iris/[0.06] px-3 ${modo === "simples" ? "py-2.5 text-[16px] leading-snug" : "py-1.5 text-[13px]"}`}
            >
              <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0 text-iris" aria-hidden />
              <div className="min-w-0">
                <span className={`${ROTULO_CAMPO} mr-2`}>Leitura do quadro</span>
                {analise.leitura.join(" ")}
              </div>
            </div>
          ) : null}

          {/* grade / estados */}
          <div className="relative flex min-h-0 flex-1 flex-col">
            {carregando ? (
              <div
                className="absolute inset-x-0 top-0 z-40 h-0.5 overflow-hidden bg-iris/15"
                aria-hidden
              >
                <div className="h-full w-1/3 animate-pulse bg-iris/70" />
              </div>
            ) : null}
            {erroLocal ? (
              <Estado
                tipo="info"
                titulo="Falta um detalhe para montar esta pergunta"
                texto={erroLocal}
              />
            ) : erroServidor ? (
              <Estado
                tipo="erro"
                titulo={
                  erroServidor.code === "CUBO_RECUSADO"
                    ? "Esta consulta foi recusada"
                    : erroServidor.code === "CUBO_LENTO"
                      ? "A consulta demorou demais"
                      : erroServidor.code === "ESPEC_INVALIDA"
                        ? "Pedido inválido"
                        : "Não foi possível consultar as vendas"
                }
                texto={erroServidor.message}
                codigo={erroServidor.code}
              />
            ) : erroMotor ? (
              <Estado tipo="erro" titulo="Erro ao montar o quadro" texto={erroMotor} />
            ) : resultado && dados ? (
              dados.cubo.length === 0 ? (
                <Estado
                  tipo="info"
                  titulo="Nenhuma venda neste recorte"
                  texto="Nada encontrado com esse período, situação e filtros. Amplie o período ou tire um filtro."
                />
              ) : (
                <div
                  className={`flex min-h-0 flex-1 flex-col ${carregando ? "opacity-60" : ""}`}
                  aria-busy={carregando}
                >
                  <PivotGrid
                    className="min-h-0 flex-1"
                    escala={escala}
                    resultado={resultado}
                    spec={{ ...dados.spec }}
                    defs={MEDIDAS_VENDAS}
                    rotuloDim={rotuloDimensao}
                    colapsados={colapsados}
                    onAlternarColapso={alternarColapso}
                    mapaDeCalor={calor && medidaDoCalor ? { medida: medidaDoCalor } : undefined}
                    onOrdenarMedida={ordenarPorMedida}
                    ordenacao={ordenacao}
                    extras={analise.extras}
                    formatarCelula={formatarCelula}
                    acaoDaLinha={acaoDaLinha}
                    onAcaoLinha={detalhar}
                    destacarVazios={destacarVazios}
                  />
                </div>
              )
            ) : (
              <Estado tipo="info" titulo="Consultando as vendas…" texto="Um instante." carregando />
            )}
          </div>

          {/* rodapé técnico (tempo, caminho, avisos): só no modo avançado — no simples é ruído */}
          {modo === "avancado" ? (
            <>
              <div
                className="flex h-6 shrink-0 items-center gap-3 border-t border-hair bg-white/[0.02] px-2.5 font-mono text-[12px] text-foreground/55"
                role="status"
                aria-live="polite"
              >
                {dados && !erroLocal && !erroServidor ? (
                  <>
                    <span>{nLinhasGrade.toLocaleString("pt-BR")} linhas no quadro</span>
                    <span>{dados.meta.linhas.toLocaleString("pt-BR")} do cubo</span>
                    <span>{dados.meta.tempoMs.toLocaleString("pt-BR")} ms</span>
                    <span title="pedido = itens pré-somados por pedido; item = nível de produto/grupo">
                      caminho: {dados.meta.caminho}
                    </span>
                    {avisosServidor.length > 0 || (resultado?.avisos.length ?? 0) > 0 ? (
                      <span
                        className="text-attention"
                        title={[...avisosServidor, ...(resultado?.avisos ?? [])].join(" · ")}
                      >
                        {avisosServidor.length + (resultado?.avisos.length ?? 0)} aviso(s)
                      </span>
                    ) : null}
                  </>
                ) : (
                  <span>
                    {erroLocal || erroServidor
                      ? "sem resultado para esta espec"
                      : "sem consulta ainda"}
                  </span>
                )}
                <span className="ml-auto text-foreground/35">
                  Venda = P + F · valor líquido dos itens
                </span>
              </div>
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function Estado({
  tipo,
  titulo,
  texto,
  codigo,
  carregando,
}: {
  tipo: "info" | "erro";
  titulo: string;
  texto: string;
  codigo?: string;
  carregando?: boolean;
}) {
  const Icone = carregando ? Loader2 : tipo === "erro" ? AlertCircle : Info;
  return (
    <div
      role={tipo === "erro" ? "alert" : "status"}
      className="flex min-h-0 flex-1 items-center justify-center p-6"
    >
      <div className="max-w-md text-center">
        <Icone
          className={`mx-auto h-6 w-6 ${carregando ? "animate-spin" : ""} ${
            tipo === "erro" ? "text-risk" : "text-foreground/45"
          }`}
          aria-hidden
        />
        <div className="mt-2 text-[14px] font-semibold">{titulo}</div>
        <p className="mt-1 text-[12.5px] leading-relaxed text-foreground/70">{texto}</p>
        {codigo ? (
          <div className="mt-1.5 font-mono text-[12px] text-foreground/35">{codigo}</div>
        ) : null}
      </div>
    </div>
  );
}

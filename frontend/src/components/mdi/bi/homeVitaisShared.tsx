import * as React from "react";
import { Calendar, Lock, CheckCircle2, TrendingDown, TrendingUp } from "lucide-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { num, type Followup } from "../CrmWindow";
import type { Metrica } from "./painel/rotinas/tipos";
import { FORMATO_DA_METRICA, type FormatoDaMetrica } from "./metricaDasJanelas";
import { useElementSize } from "./useElementSize";

/* ============================================================
   homeVitaisShared — os VITAIS do Portal Executivo (Estação 04, DESENHAR):
   os 3 endpoints que acendem "Seu desempenho (mês)", "Carteira de clientes"
   e "Evolução das vendas" no home (routes/index.tsx). Contrato CONGELADO
   com o backend: GET /bi/home/{desempenho,carteira,evolucao-vendas}.

   Mesma disciplina do Radar de Vendas (bi/radarVendasShared.tsx): tipos +
   hooks de dado moram num único lar. O home é hoje o único consumidor, mas
   fica pronto pro dia que um painel BI dedicado precisar do mesmo dado —
   sem duplicar fetch/tipo.
   ============================================================ */

/** O período que rege o vital — eco do que o backend efetivamente aplicou
    (não confiar só na seleção local: `label` já vem formatado, e `tipo`
    decide "no mês" × "no ano" nos rótulos). `mes` é o número do mês quando
    tipo='mes'; ausente/0/null quando tipo='ano' (Ano todo). */
export type Periodo = {
  tipo: "ano" | "mes";
  ano: number;
  mes: number | null;
  label?: string;
  /* Quando o período é o mês CORRENTE, ele é parcial — e o backend trunca os
     DOIS lados da comparação no mesmo dia (comparação justa, DMAIC etapa M:
     mês parcial × mês cheio é proxy, mede outra coisa). Estes dois campos
     dizem até onde o corte foi, para o card CONFESSAR o recorte em vez de
     apresentar um delta parcial como se fosse do mês fechado.
     `null` = período completo, nada a declarar. */
  parcial_ate_dia?: number | null;
  dias_no_mes?: number | null;
  /* Ano corrente: o último dia (AAAA-MM-DD) até onde os DOIS anos foram comparados
     (jan–"dados até" contra jan–mesmo dia do ano anterior; F5 P-4). `null` = ano completo
     ou período de mês. */
  comparativo_ate?: string | null;
};

export type DesempenhoHome = {
  success: boolean;
  vendas_mes: { valor: number; delta_pct: number };
  ticket_medio: { valor: number; delta_pct: number };
  pedidos_mes: { qtd: number; delta_pct: number; qtd_anterior?: number };
  /** Peças pedidas do período (J1): a coluna que o seletor Métricas escolhe; o delta já vem do servidor. */
  pecas_mes?: { qtd: number; qtd_anterior: number; delta_pct: number };
  // `faltam`/`projecao_pct` são do contrato AMPLIADO (Estação 04, curadoria de
  // insights) — opcionais de propósito: se o backend ainda não os enviar, quem
  // consome (MetaVendasCard, routes/index.tsx) calcula `faltam` localmente e
  // OMITE a linha de projeção (honesto: nunca inventa a matemática da análise).
  meta: {
    alvo: number;
    realizado: number;
    pct: number;
    faltam?: number;
    /* null no período de ANO: a meta do ano conta só os meses fechados e já é o atingimento deles. */
    projecao_pct?: number | null;
    /* Venda do período fora da meta (indústria sem meta no ano ou inativa): fica à parte, não entra no %. */
    fora_da_meta?: number;
    /* Ano: quantos meses fechados entraram na conta (null no período de mês). */
    meses_fechados?: number | null;
  } | null;
  periodo?: Periodo;
};

/** A régua ÚNICA de cliente da casa (a do BI; F5 P-1/P-2): base = quem comprou nos últimos 12 meses (cliente e
    indústria ativos). Ativos = última compra há até 180 dias; Atenção = 90 dias ou mais (inclui os inativos: é uma
    faixa de alerta, não uma fatia); Inativos = mais de 180 dias. */
export type CarteiraHome = {
  success: boolean;
  ativos: { qtd: number; delta_pct: number };
  atencao: { qtd: number };
  inativos: { qtd: number };
  /** Clientes da base (compraram nos últimos 12 meses). */
  base: { qtd: number };
  /** O "dados até" da régua (AAAA-MM-DD). */
  dados_ate?: string | null;
  periodo?: Periodo;
};

export type EvolucaoVendasHome = {
  success: boolean;
  // `mes` chega como número (1-12) no backend real; string aceita também
  // formatos "01"/"2026-01" sem quebrar (mesLabel trata os dois).
  meses: {
    mes: string | number;
    valor: number;
    valor_ano_anterior: number;
    /** Pedidos P/F do mês (para o ticket médio mês a mês). Ausente em contrato antigo. */
    pedidos?: number;
    /** Colunas das métricas Peças e Pedidos (J1), atual e ano anterior. Ausentes em contrato antigo. */
    pecas?: number;
    pecas_ano_anterior?: number;
    pedidos_ano_anterior?: number;
  }[];
  periodo?: Periodo;
  /** A corrida do ANO pronta do servidor (série acumulada e frase), nas três métricas — a tela só escolhe uma. */
  corrida: CorridaPorMetrica;
  /** A linha "meta média mensal" do gráfico anual (meta do ano ÷ 12), pronta; `null` sem meta (REP escopado ou sem cadastro). */
  meta_media_mensal: number | null;
};

/** A CORRIDA DO MÊS — GET /bi/home/evolucao-diaria?ano=&mes= (Hamilton,
    2026-07-06: "um gráfico de linhas mostrando as vendas dia a dia do mês
    selecionado e outra linha mostrando o mês anterior seria o máximo"). Só
    existe no grão MÊS (o backend exige `mes`; "Ano todo" não tem contrapartida
    diária — o servidor manda a corrida do ano em `evolucao-vendas`). `dias` chega só até o ÚLTIMO dia com dado
    (mês em curso é parcial); `mes_anterior.dias` sempre o mês INTEIRO (base de
    comparação completa mesmo com o mês atual pela metade). `meta_alvo` é a
    meta OFICIAL do MESMO período (`ind_metas`) — `null` quando não há meta
    cadastrada (honesto, nunca 0/inventado). `mes_anterior`/`periodo` só saem
    `null` no caso extremo de tenant TOTALMENTE vazio (sem período algum pra
    ancorar). A corrida (`corrida`) já vem calculada pelo servidor. */
export type EvolucaoDiariaHome = {
  success: boolean;
  dias: {
    dia: number;
    valor: number;
    acumulado: number;
    /** Colunas das métricas Peças e Pedidos (J1). Ausentes em contrato antigo. */
    pecas?: number;
    pecas_acumulado?: number;
    pedidos?: number;
    pedidos_acumulado?: number;
  }[];
  mes_anterior: {
    ano: number;
    mes: number;
    dias: {
      dia: number;
      acumulado: number;
      pecas_acumulado?: number;
      pedidos_acumulado?: number;
    }[];
  } | null;
  meta_alvo: number | null;
  periodo?: { tipo: "mes"; ano: number; mes: number; label: string } | null;
  /** A corrida do MÊS pronta do servidor (série acumulada e frase), nas três métricas — a tela só escolhe uma. */
  corrida: CorridaPorMetrica;
};

/** Um cliente que CRUZOU a linha de atenção (90 dias sem compra) NESTA janela — a
    "novidade da semana", não o estoque acumulado de quem já está parado há
    tempo (contrato `GET /bi/home/movimentos`, Estação 04 ponto 5). */
export type MovimentosClienteCruzou = {
  cli_codigo: string | number;
  cli_nomred: string;
  cli_cidade?: string;
  cli_uf?: string;
  dias_sem_compra: number;
  valor_12m: number;
};

export type MovimentosContraste = {
  lider: { for_codigo: string | number; nome: string; share_pct: number } | null;
  queda: { for_codigo: string | number; nome: string; delta_pct: number } | null;
};

export type MovimentosHome = {
  success: boolean;
  cruzaram_atencao: { qtd: number; itens: MovimentosClienteCruzou[] };
  contraste: MovimentosContraste;
  /** O mesmo contraste medido em peças e em pedidos (J1): a tela só escolhe qual lê. */
  contraste_pecas?: MovimentosContraste;
  contraste_pedidos?: MovimentosContraste;
  periodo?: Periodo;
};

/* ============================================================
   FILTRO DE PERÍODO — as pílulas de ano+mês (Estação 04) que regem TODOS os
   vitais analíticos do home. Contrato: GET /bi/home/periodos →
   {success, anos_disponiveis, mes_corrente}. Estado elevado num contexto
   próprio (PeriodoHomeProvider, montado 1x no Cockpit); os 3 hooks de vitais
   abaixo leem daqui e incluem ano/mes na queryKey — trocar a pílula refaz
   todos os fetches juntos, sem prop-drilling pelas 2 telas (Greeting e
   LowerGrid) que consomem os vitais.
   ============================================================ */

export type PeriodosHome = {
  success: boolean;
  /** honesto: só anos que TÊM dado — nunca oferecer ano vazio na pílula. */
  anos_disponiveis: number[];
  mes_corrente: { ano: number; mes: number };
  /** Aditivo (adendo Hamilton, 2026-07-06): os meses COM MOVIMENTO de cada ano —
      pode ser um range incompleto (ano em curso) OU esparso (ex.: 2022 → [6,10,12],
      um tenant com histórico intermitente). Opcional: contrato antigo (sem este
      campo) cai no fallback por `mes_corrente` que já existia. */
  anos?: { ano: number; meses: number[] }[];
};

function usePeriodosHome(enabled: boolean) {
  return useQuery({
    queryKey: ["bi", "home", "periodos"],
    queryFn: async (): Promise<PeriodosHome> => {
      const { data } = await api.get("/bi/home/periodos");
      return data as PeriodosHome;
    },
    enabled,
    staleTime: 5 * 60_000, // o catálogo de anos/mês-corrente não muda a cada foco de janela
  });
}

type PeriodoSelecao = { ano: number; mes: number | null };

type PeriodoCtxValue = PeriodoSelecao & {
  anosDisponiveis: number[];
  mesCorrente: { ano: number; mes: number } | null;
  /** Meses COM MOVIMENTO por ano (adendo dinâmico) — undefined se o contrato
      ainda não trouxer o campo (fallback pro PeriodoFilter decidir sozinho). */
  anosComMeses?: { ano: number; meses: number[] }[];
  isLoading: boolean;
  setAno: (ano: number) => void;
  setMes: (mes: number | null) => void;
};

/** Meses (ordenados) com movimento pro ano pedido — undefined se o contrato
    ainda não trouxer `anos` (o PeriodoFilter cai no fallback por mes_corrente). */
function mesesDoAno(
  anos: { ano: number; meses: number[] }[] | undefined,
  ano: number,
): number[] | undefined {
  const lista = anos?.find((a) => a.ano === ano)?.meses;
  return lista ? [...lista].sort((a, b) => a - b) : undefined;
}

const PeriodoHomeContext = React.createContext<PeriodoCtxValue | null>(null);

/** Único no home (Cockpit envolve tudo com ele). enabled=false (sem BI) não
    busca `/periodos` — os cards BI já se bloqueiam sozinhos antes de qualquer
    hook de vital rodar de verdade; aqui só evitamos uma chamada de rede que
    ninguém vai usar. */
export function PeriodoHomeProvider({
  enabled,
  children,
}: {
  enabled: boolean;
  children: React.ReactNode;
}) {
  const { data, isLoading } = usePeriodosHome(enabled);
  const [selecao, setSelecao] = React.useState<PeriodoSelecao | null>(null);

  // Default = mes_corrente do backend (o mês "atual" honesto, MTD/tenant-wide) —
  // só na 1ª carga; depois disso a escolha do REP manda.
  React.useEffect(() => {
    if (data && !selecao) {
      setSelecao({ ano: data.mes_corrente.ano, mes: data.mes_corrente.mes });
    }
  }, [data, selecao]);

  const ano = selecao?.ano ?? data?.mes_corrente.ano ?? new Date().getFullYear();
  // NÃO usar `selecao?.mes ?? default`: "Ano todo" grava `mes: null` DE PROPÓSITO
  // (comentário de `setAno` acima já dizia isso), mas `??` trata `null` como
  // "ausente" e cairia pro default do mês corrente — a pílula "Ano todo" nunca
  // ficava selecionada de verdade (bug achado ao fotografar a corrida do mês:
  // clique real/nativo no botão não mudava `aria-pressed`). Distinguir
  // explicitamente "selecao ainda não inicializada" (usa o default) de
  // "selecao existe e escolheu null" (usa null mesmo).
  const mes = selecao ? selecao.mes : (data?.mes_corrente.mes ?? null);

  const value: PeriodoCtxValue = {
    ano,
    mes,
    anosDisponiveis: data?.anos_disponiveis ?? [],
    mesCorrente: data?.mes_corrente ?? null,
    anosComMeses: data?.anos,
    isLoading,
    setAno: (novoAno) => {
      setSelecao((prev) => {
        const mesPrev = prev?.mes ?? mes;
        if (mesPrev == null) return { ano: novoAno, mes: null }; // "Ano todo" persiste ao trocar de ano

        // Meses com movimento do ano novo (adendo dinâmico): se o mês escolhido
        // não existe nesse ano (ex.: veio de "Ago" e o ano novo só tem até Jun,
        // ou é esparso tipo [6,10,12]), clampa pro ÚLTIMO mês com dado dele —
        // nunca deixa a seleção cair num mês morto/vazio.
        const disponiveis = mesesDoAno(data?.anos, novoAno);
        if (disponiveis && disponiveis.length > 0) {
          const mesClampado = disponiveis.includes(mesPrev)
            ? mesPrev
            : disponiveis[disponiveis.length - 1];
          return { ano: novoAno, mes: mesClampado };
        }

        // Fallback (contrato sem `anos` ainda): heurística antiga por mes_corrente.
        const maxMes = data && novoAno === data.mes_corrente.ano ? data.mes_corrente.mes : 12;
        return { ano: novoAno, mes: Math.min(mesPrev, maxMes) };
      });
    },
    setMes: (novoMes) => setSelecao((prev) => ({ ano: prev?.ano ?? ano, mes: novoMes })),
  };

  return <PeriodoHomeContext.Provider value={value}>{children}</PeriodoHomeContext.Provider>;
}

/** Consumido pelos hooks de vitais e pelo PeriodoFilter — fora do Provider é
    erro de programação (nunca inventa período em silêncio). */
export function usePeriodoHome(): PeriodoCtxValue {
  const ctx = React.useContext(PeriodoHomeContext);
  if (!ctx) throw new Error("usePeriodoHome precisa do PeriodoHomeProvider (home/Cockpit).");
  return ctx;
}

const MES_PILLS = [
  { v: 1, l: "Jan" },
  { v: 2, l: "Fev" },
  { v: 3, l: "Mar" },
  { v: 4, l: "Abr" },
  { v: 5, l: "Mai" },
  { v: 6, l: "Jun" },
  { v: 7, l: "Jul" },
  { v: 8, l: "Ago" },
  { v: 9, l: "Set" },
  { v: 10, l: "Out" },
  { v: 11, l: "Nov" },
  { v: 12, l: "Dez" },
];

/** Versão de UMA linha (dois seletores) para a home no piso de 1366×768, onde cada pixel de altura conta. */
export function PeriodoFilterCompacto() {
  const { ano, mes, anosDisponiveis, mesCorrente, anosComMeses, isLoading, setAno, setMes } =
    usePeriodoHome();
  if (isLoading || anosDisponiveis.length === 0) {
    return <div className="h-7 w-52 animate-pulse rounded-md bg-white/[0.05]" aria-hidden />;
  }
  const anos = [...anosDisponiveis].sort((a, b) => b - a);
  const disponiveis = mesesDoAno(anosComMeses, ano);
  const maxMesFallback = mesCorrente && ano === mesCorrente.ano ? mesCorrente.mes : 12;
  const mesesDisp = disponiveis
    ? MES_PILLS.filter((m) => disponiveis.includes(m.v))
    : MES_PILLS.filter((m) => m.v <= maxMesFallback);
  const cls =
    "h-7 cursor-pointer rounded-md border border-hair bg-white/[0.03] px-2 text-[12px] font-medium text-foreground outline-none transition-colors hover:bg-white/[0.07] focus-visible:border-iris/50";
  return (
    <div className="flex items-center gap-1.5" role="group" aria-label="Período">
      <Calendar className="h-3.5 w-3.5 text-muted-foreground" aria-hidden />
      <select
        aria-label="Ano"
        value={ano}
        onChange={(e) => setAno(Number(e.target.value))}
        className={cls}
      >
        {anos.map((a) => (
          <option key={a} value={a}>
            {a}
          </option>
        ))}
      </select>
      <select
        aria-label="Mês"
        value={mes ?? 0}
        onChange={(e) => setMes(Number(e.target.value) === 0 ? null : Number(e.target.value))}
        className={cls}
      >
        <option value={0}>Ano todo</option>
        {mesesDisp.map((m) => (
          <option key={m.v} value={m.v}>
            {m.l}
          </option>
        ))}
      </select>
    </div>
  );
}

/** As pílulas ano+mês (+ "Ano todo") — mesmo espírito do PeriodSelector do V1
    (2 linhas, seleção única em destaque), adaptado à pele dark: ativo em
    iris (voz da IRIS/dado), nunca moldura de tudo. Sem barra de rolagem —
    quebra elegante (flex-wrap) se não couber. */
export function PeriodoFilter() {
  const { ano, mes, anosDisponiveis, mesCorrente, anosComMeses, isLoading, setAno, setMes } =
    usePeriodoHome();

  if (isLoading || anosDisponiveis.length === 0) {
    return (
      <div className="flex flex-col items-end gap-1.5" aria-hidden>
        <div className="flex gap-1">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-6 w-11 animate-pulse rounded-full bg-white/[0.06]" />
          ))}
        </div>
        <div className="flex gap-1">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-5 w-8 animate-pulse rounded-full bg-white/[0.04]" />
          ))}
        </div>
      </div>
    );
  }

  const anos = [...anosDisponiveis].sort((a, b) => a - b);

  // Pílulas de mês DINÂMICAS (adendo Hamilton, 2026-07-06): só os meses COM
  // MOVIMENTO do ano selecionado — nada de pílula de mês morto/vazio. Pode ser
  // um range incompleto (ano em curso) OU esparso (ex.: só jun/out/dez). Sem o
  // campo `anos` ainda (contrato antigo), cai na heurística anterior.
  const disponiveis = mesesDoAno(anosComMeses, ano);
  const maxMesFallback = mesCorrente && ano === mesCorrente.ano ? mesCorrente.mes : 12;
  const mesesDisp = disponiveis
    ? MES_PILLS.filter((m) => disponiveis.includes(m.v))
    : MES_PILLS.filter((m) => m.v <= maxMesFallback);

  return (
    <div className="flex flex-col items-end gap-1.5" role="group" aria-label="Filtro de período">
      <div className="flex flex-wrap items-center justify-end gap-1">
        {anos.map((a) => {
          const ativo = a === ano;
          return (
            <button
              key={a}
              type="button"
              onClick={() => setAno(a)}
              aria-pressed={ativo}
              className={`cursor-pointer rounded-full border px-2.5 py-1 text-[12px] font-semibold transition-colors duration-200 ${
                ativo
                  ? "border-iris/30 bg-iris/[0.14] text-iris"
                  : "border-hair bg-white/[0.02] text-muted-foreground hover:bg-white/[0.06] hover:text-foreground"
              }`}
            >
              {a}
            </button>
          );
        })}
      </div>
      <div className="flex flex-wrap items-center justify-end gap-0.5">
        <button
          type="button"
          onClick={() => setMes(null)}
          aria-pressed={mes === null}
          className={`cursor-pointer whitespace-nowrap rounded-full px-2 py-0.5 text-[12px] font-medium transition-colors duration-200 ${
            mes === null
              ? "bg-iris text-background"
              : "text-muted-foreground hover:bg-white/[0.06] hover:text-foreground"
          }`}
        >
          Ano todo
        </button>
        {mesesDisp.map((m) => {
          const ativo = mes === m.v;
          return (
            <button
              key={m.v}
              type="button"
              onClick={() => setMes(m.v)}
              aria-pressed={ativo}
              className={`cursor-pointer whitespace-nowrap rounded-full px-2 py-0.5 text-[12px] font-medium transition-colors duration-200 ${
                ativo
                  ? "bg-iris text-background"
                  : "text-muted-foreground hover:bg-white/[0.06] hover:text-foreground"
              }`}
            >
              {m.l}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/**
 * O ciclo dos VITAIS — vendas, pedidos, ticket, meta do mês.
 *
 * O mesmo relógio de 10 min da vigília da IRIS (`irisDescobriuShared.tsx`), a
 * pedido de Hamilton (2026-08-29): *"vamos aproveitar para atualizar o total
 * vendido a cada ciclo de consulta da Iris"*.
 *
 * O motivo de serem o MESMO número é o que importa. Se a IRIS relê a carteira
 * a cada 10 min e os KPIs do topo ficassem parados desde o login, a tela
 * mostraria duas leituras de momentos diferentes lado a lado — e o REP não
 * teria como saber qual delas é de agora. Um relógio só, para a tela inteira.
 *
 * Diferente da vigília, esta consulta é SQL puro (sem LLM): custa pouco. Podia
 * girar mais rápido — mas aí voltaria a divergir da IRIS, que é justamente o
 * que se está consertando.
 *
 * `refetchIntervalInBackground: false`: aba escondida não consulta. Ao voltar,
 * o React Query dispara na hora se o prazo venceu.
 */
const CICLO_VITAIS_MS = 10 * 60 * 1000;

export function useDesempenhoHome(enabled = true) {
  const { ano, mes } = usePeriodoHome();
  return useQuery({
    queryKey: ["bi", "home", "desempenho", ano, mes],
    queryFn: async (): Promise<DesempenhoHome> => {
      const { data } = await api.get("/bi/home/desempenho", {
        params: mes ? { ano, mes } : { ano },
      });
      return data as DesempenhoHome;
    },
    enabled,
    staleTime: CICLO_VITAIS_MS,
    refetchInterval: CICLO_VITAIS_MS,
    refetchIntervalInBackground: false,
  });
}

export interface LinhaAcompanhamento {
  nome: string;
  valor: number;
  pedidos: number;
  clientes: number;
}

export interface AcompanhamentoHome {
  success: boolean;
  industrias: LinhaAcompanhamento[];
  grupos: LinhaAcompanhamento[];
  grupos_total: number;
  concentracao_top3_pct: { industrias: number | null; grupos: number | null };
  total_periodo: number;
  grupos_cobertura_pct: number | null;
  periodo: { label?: string } | null;
}

/** Rankings de acompanhamento (indústrias + grupos de loja). Segue a pílula de
 *  período do topo, como os outros vitais — decisão de Hamilton (2026-08-28). */
export function useAcompanhamentoHome(enabled = true) {
  const { ano, mes } = usePeriodoHome();
  return useQuery({
    queryKey: ["bi", "home", "acompanhamento", ano, mes],
    queryFn: async (): Promise<AcompanhamentoHome> => {
      const { data } = await api.get("/bi/home/acompanhamento", {
        params: mes ? { ano, mes } : { ano },
      });
      return data as AcompanhamentoHome;
    },
    enabled,
  });
}

export interface Contribuinte {
  nome: string;
  atual: number;
  anterior: number;
  delta: number;
}

export interface PorQueVariou {
  success: boolean;
  atual: number;
  anterior: number;
  delta_total: number;
  delta_pct: number | null;
  contribuintes: Contribuinte[];
  concentracao_pct: number | null;
  base: string | null;
  periodo: Periodo | null;
}

/** A CAUSA da variação (DMAIC etapa A): qual indústria explica quanto do
 *  movimento do mês. Os dois lados truncados no mesmo dia. */
export function usePorQueVariou(enabled = true) {
  const { ano, mes } = usePeriodoHome();
  return useQuery({
    queryKey: ["bi", "home", "por-que-variou", ano, mes],
    queryFn: async (): Promise<PorQueVariou> => {
      const { data } = await api.get("/bi/home/por-que-variou", {
        params: mes ? { ano, mes } : { ano },
      });
      return data as PorQueVariou;
    },
    enabled,
  });
}

export function useCarteiraHome(enabled = true) {
  const { ano, mes } = usePeriodoHome();
  return useQuery({
    queryKey: ["bi", "home", "carteira", ano, mes],
    queryFn: async (): Promise<CarteiraHome> => {
      const { data } = await api.get("/bi/home/carteira", {
        params: mes ? { ano, mes } : { ano },
      });
      return data as CarteiraHome;
    },
    enabled,
  });
}

export function useEvolucaoVendasHome(enabled = true) {
  const { ano } = usePeriodoHome();
  return useQuery({
    queryKey: ["bi", "home", "evolucao-vendas", ano],
    queryFn: async (): Promise<EvolucaoVendasHome> => {
      const { data } = await api.get("/bi/home/evolucao-vendas", { params: { ano } });
      return data as EvolucaoVendasHome;
    },
    enabled,
  });
}

/** A corrida do mês (dia a dia) — GET /bi/home/evolucao-diaria. Só existe no
    grão MÊS (o backend exige `mes`; "Ano todo" devolveria 400) — por isso se
    auto-desliga quando `mes` é null, além do `enabled` que o chamador passar
    (mesmo padrão de `useMovimentosHome` logo abaixo). `retry:false`: contrato
    novo (executor em paralelo) — se ainda não estiver no ar, falha rápido e
    quem consome trata como "sem corrida ainda" (nunca spinner infinito). */
export function useEvolucaoDiariaHome(enabled = true) {
  const { ano, mes } = usePeriodoHome();
  return useQuery({
    queryKey: ["bi", "home", "evolucao-diaria", ano, mes],
    queryFn: async (): Promise<EvolucaoDiariaHome> => {
      const { data } = await api.get("/bi/home/evolucao-diaria", { params: { ano, mes } });
      return data as EvolucaoDiariaHome;
    },
    enabled: enabled && mes != null,
    retry: false,
  });
}

/** Quem cruzou os 90 dias sem compra NESTA semana + o contraste do mês (líder ×
    queda) — contrato `GET /bi/home/movimentos` (Estação 04, pontos 4 e 5). Mesmo
    padrão dos 3 hooks acima: período vem do contexto, `enabled` deixa a Greeting
    não bater no endpoint quando o usuário não tem BI. `retry:false` — o contrato
    é novo (executor em paralelo); se ainda não estiver no ar, falha rápido e os
    consumidores tratam a ausência como "nada a reportar" (vazio honesto, nunca
    erro assustando o REP). */
export function useMovimentosHome(enabled = true) {
  const { ano, mes } = usePeriodoHome();
  return useQuery({
    queryKey: ["bi", "home", "movimentos", ano, mes],
    queryFn: async (): Promise<MovimentosHome> => {
      const { data } = await api.get("/bi/home/movimentos", {
        params: mes ? { ano, mes } : { ano },
      });
      return data as MovimentosHome;
    },
    enabled,
    retry: false,
  });
}

const MES_ABBR = [
  "Jan",
  "Fev",
  "Mar",
  "Abr",
  "Mai",
  "Jun",
  "Jul",
  "Ago",
  "Set",
  "Out",
  "Nov",
  "Dez",
];

/** Aceita 1..12 (número, o formato real do backend), "01".."12", "2026-01"
    ou já um rótulo pronto ("Jan") — nunca quebra, só não traduz o que não
    reconhece (honestidade > adivinhação). */
export function mesLabel(m: string | number): string {
  const s = String(m);
  if (/^\d{1,2}$/.test(s)) {
    const n = Number(s);
    if (n >= 1 && n <= 12) return MES_ABBR[n - 1];
  }
  const iso = /^(\d{4})-(\d{2})$/.exec(s);
  if (iso) {
    const mm = Number(iso[2]);
    if (mm >= 1 && mm <= 12) return MES_ABBR[mm - 1];
  }
  return s;
}

const MES_NOME_COMPLETO = [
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

/** Nome COMPLETO do mês (1..12) — "Junho", não a abreviação "Jun" de
    `mesLabel` (formato pedido por Hamilton na legenda/frase da corrida do
    mês). Fora do intervalo 1..12 → string vazia (honesto: nunca escreve
    "undefined"/"NaN" na tela; quem chama decide o fallback textual). */
export function mesNomeCompleto(m: string | number): string {
  const n = typeof m === "number" ? m : Number(m);
  return Number.isInteger(n) && n >= 1 && n <= 12 ? MES_NOME_COMPLETO[n - 1] : "";
}

/** Variação percentual com sinal — "+12,5%" / "-3,2%" / "0,0%". Mesma régua
    em todo KPI de vitais (nunca número cru, sempre com contexto). */
export function fmtDeltaPct(pct: number): string {
  const n = num(pct);
  const abs = Math.abs(n).toLocaleString("pt-BR", {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });
  if (n > 0) return `+${abs}%`;
  if (n < 0) return `-${abs}%`;
  return `${abs}%`;
}

/** "12,3%" — 1 casa decimal, pt-BR, SEM sinal (a direção já vem do ícone/cor/
    texto de quem chama; ex.: "puxou X% das vendas", "está X% à frente do mês
    passado"). Compartilhado por `ContrasteMesCardReal` (routes/index.tsx) e
    pela corrida do mês (`deriveRaceInsight`, abaixo) — 2ª ocorrência, mora
    aqui (regra da casa: helper usado 2× vira shared). */
export function fmtPct1(n: number): string {
  return `${num(n).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;
}

/** Sem acesso ao BI: convite honesto — NUNCA número falso (mesmo espírito
    do card do Radar de Vendas). Reusado pelos 3 vitais do home. */
export function BiLockedCard({
  icon: Icon = Lock,
  title,
  desc,
  numberBadge,
}: {
  icon?: React.ComponentType<{ className?: string }>;
  title: string;
  desc: string;
  /** Chip numerado ("02") pra casar com o eyebrow dos cards vizinhos no
      PriorityBoard — opcional; sem ele o chip fica como sempre foi (Carteira/Evolução). */
  numberBadge?: string;
}) {
  return (
    <div className="glass flex h-full flex-col rounded-xl p-5">
      <span className="inline-flex w-fit items-center gap-1.5 rounded-md bg-white/[0.06] px-2 py-0.5 text-[12px] font-semibold uppercase tracking-wider text-muted-foreground ring-1 ring-inset ring-white/10">
        <Icon className="h-3 w-3" aria-hidden />
        {numberBadge ? `${numberBadge} · ${title}` : title}
      </span>
      <p className="mt-3 text-[12px] leading-relaxed text-muted-foreground">{desc}</p>
      <div className="mt-auto flex items-center gap-2 border-t border-hair pt-4">
        <span className="inline-flex items-center gap-1.5 rounded-md border border-iris/25 bg-iris/[0.08] px-2.5 py-1 text-[12px] font-medium uppercase tracking-wide text-iris">
          <Lock className="h-3 w-3" aria-hidden />
          recurso do plano BI
        </span>
      </div>
    </div>
  );
}

/* ============================================================
   MetaGauge — o mini-anel "vs META" (regra da casa: KPI com meta nunca é só a
   barra linear, tem que marcar visualmente o alvo mesmo passando de 100%).
   SVG à mão, sem dependência nova (mesmo traço do Donut em FinanceiroRelatorios.
   tsx) — vive aqui porque é o 1º consumidor (MetaVendasCard) e qualquer painel
   de BI futuro com meta reusa em vez de redesenhar.
   ============================================================ */
export function MetaGauge({
  pct,
  size = 64,
  stroke = 7,
}: {
  /** Percentual da meta atingido — aceita >100 (meta batida), o anel só não
      preenche além da volta cheia (frac clampado em 1). */
  pct: number;
  size?: number;
  stroke?: number;
}) {
  const r = (size - stroke) / 2;
  const circ = 2 * Math.PI * r;
  const frac = Math.max(0, Math.min(1, pct / 100));
  const dash = frac * circ;
  const bateu = pct >= 100;
  const color = bateu ? "var(--iris)" : "var(--attention)";
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }} aria-hidden>
      <svg width={size} height={size} style={{ transform: "rotate(-90deg)" }}>
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="rgba(255,255,255,0.08)"
          strokeWidth={stroke}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={color}
          strokeWidth={stroke}
          strokeDasharray={`${dash} ${circ - dash}`}
          strokeLinecap="round"
        />
      </svg>
      <div className="absolute inset-0 flex items-center justify-center">
        <span className="font-mono text-[13px] font-bold leading-none tabular-nums text-foreground">
          {Math.round(pct)}%
        </span>
      </div>
    </div>
  );
}

/* ============================================================
   PROMESSAS DE HOJE — suporte pro card do CRM no Portal Home (Estação 04,
   ponto 3): compromissos que vencem hoje ou já atrasaram (`atraso_dias >= 0`).
   NÃO é BI-gated (CRM faz parte do produto, não do plano pago) — por isso vive
   ao lado dos vitais de BI mas sem nenhum `enabled`/`podeUsarBi` aqui dentro.

   Nota de escopo: `CrmWindow.tsx` já busca `/crm/followups` inline (mesma
   query key "crm","followups" — o cache é compartilhado, não duplica request
   de rede) pra alimentar a lente "Prometidos". Os ~6 linhas de fetch abaixo
   duplicam essa queryFn porque esta rodada (Estação 04) tem escopo fechado em
   routes/index.tsx + homeVitaisShared.tsx — refatorar CrmWindow pra consumir
   este mesmo hook fica pra uma rodada de limpeza dedicada.
   ============================================================ */
export function usePromessasHoje() {
  const { data, isLoading } = useQuery({
    queryKey: ["crm", "followups"],
    queryFn: async (): Promise<{ total: number; items: Followup[] }> => {
      const { data } = await api.get("/crm/followups");
      const items = (data?.data ?? []) as Followup[];
      return { total: Number(data?.total ?? items.length), items };
    },
  });

  const itensHoje = React.useMemo(
    () => (data?.items ?? []).filter((f) => f.atraso_dias >= 0),
    [data],
  );
  const atrasadas = React.useMemo(
    () => itensHoje.filter((f) => f.atraso_dias > 0).length,
    [itensHoje],
  );

  return { itensHoje, atrasadas, hoje: itensHoje.length - atrasadas, isLoading };
}

/** "Cumpri" otimista (mesmo padrão de CrmWindow: some da lista na hora, PATCH
    reconcilia depois) — devolvido como função pronta pra não duplicar o
    setQueryData em cada lar que tiver o botão ✓ Cumpri (hoje: o card do home). */
export function useCumprirFollowup() {
  const queryClient = useQueryClient();
  return React.useCallback(
    async (id: number) => {
      queryClient.setQueryData<{ total: number; items: Followup[] } | undefined>(
        ["crm", "followups"],
        (prev) =>
          prev
            ? {
                total: Math.max(0, prev.total - 1),
                items: prev.items.filter((f) => f.crm_followup_id !== id),
              }
            : prev,
      );
      try {
        await api.patch(`/crm/followups/${id}/concluir`);
      } finally {
        void queryClient.invalidateQueries({ queryKey: ["crm", "followups"] });
      }
    },
    [queryClient],
  );
}

/** Variante compacta — vive ao lado da saudação (Greeting), mesma
    honestidade, menos espaço vertical. */
export function BiLockedInline() {
  return (
    <div className="glass flex items-center gap-3 rounded-lg px-4 py-3">
      <Lock className="h-4 w-4 shrink-0 text-iris/70" aria-hidden />
      <div className="leading-tight">
        <div className="text-[12px] font-medium text-foreground">
          Desempenho é recurso do plano BI
        </div>
        <div className="text-[12px] text-muted-foreground">Fale com seu consultor SoftHam</div>
      </div>
    </div>
  );
}

/* ============================================================
   CORRIDA DO MÊS — o gráfico de linhas do card 02 (Hamilton, 2026-07-06: "um
   gráfico de linhas mostrando as vendas dia a dia do mês selecionado e outra
   linha mostrando o mês anterior seria o máximo"). A CONTA não mora mais aqui
   (20/11/2026: "a tela nunca calcula"): o servidor manda a série acumulada e a
   frase-insight prontas, por métrica (`corrida` do evolucao-diaria e do
   evolucao-vendas); `RaceSeries` só descreve o formato que o card desenha, sem
   `if` de grão espalhado pela SVG — dia a dia dentro do MÊS, ou mês a mês
   dentro do ANO quando a pílula está em "Ano todo".
   ============================================================ */

export type RacePoint = { idx: number; acumulado: number };

export type RaceSeries = {
  /** "dia" = corrida dentro do MÊS selecionado; "mes" = corrida dentro do
      ANO (só em "Ano todo" — grão mensal). */
  grao: "dia" | "mes";
  /** Só até o último ponto com dado real (período em curso é parcial). */
  atual: RacePoint[];
  /** Cobertura COMPLETA do período comparativo (mês/ano anterior inteiro) —
      mesmo espírito do `ChartCardReal` vizinho: o comparativo vai até o fim,
      o atual para onde o dado parou (nunca finge queda no que ainda não
      aconteceu). */
  anterior: RacePoint[];
  metaAlvo: number | null;
  labelAtual: string;
  labelAnterior: string;
};

export type RaceInsight = {
  fraseComparativa: string | null;
  fraseMetaCruzada: string | null;
  /** "frente"/"atras" do comparativo — pro ícone (TrendingUp/Down) não
      precisar re-analisar o texto da frase; `null` quando não há base de
      comparação (a frase "já soma RX, o mês passado não tinha venda" não é
      nem frente nem atrás — tratada como notícia positiva por quem consome). */
  direcao: "frente" | "atras" | null;
};

/** A corrida de UMA métrica, como o servidor entrega. */
export type CorridaDaMetrica = { serie: RaceSeries; insight: RaceInsight };
/** As três métricas do seletor (Valores · Peças · Pedidos): a tela só escolhe a marcada. */
export type CorridaPorMetrica = Record<Metrica, CorridaDaMetrica>;

/* ============================================================
   useElementSize / idxFromClientX — a base do crosshair de hover dos
   gráficos de linha do BI (Corrida do Mês abaixo + o gráfico anual da
   janela Evolução das vendas, EvolucaoVendasWindow). Truque deliberado:
   o <svg> usa como viewBox as PRÓPRIAS dimensões medidas do container
   (`useElementSize`, ResizeObserver) — 1 unidade de viewBox = 1px real.
   Isso elimina de vez o letterbox/distorção que `preserveAspectRatio="none"`
   causaria (círculo vira oval, texto fica condensado sob escala não-
   uniforme) SEM abrir mão de geometria exata pro mouse: `idxFromClientX`
   não precisa compensar offset/escala nenhum, é regra de três direta.
   Bônus: o gráfico reflow de verdade quando a janela MDI é redimensionada
   (não só re-escala com faixas vazias).
   O hook mora em ./useElementSize (ref de CALLBACK — o bug do gráfico em
   branco de 30/11/2026 está contado lá); daqui só se reexporta.
   ============================================================ */
export { useElementSize };

/** Índice de série (1-based, 1..maxIdx) mais próximo de um `clientX` de
    mouse — `rectLeft`/`viewBoxW` já vêm no MESMO espaço (px reais, via
    `useElementSize`), então a conversão é direta, sem correção de letterbox. */
export function idxFromClientX(
  clientX: number,
  rectLeft: number,
  padL: number,
  padR: number,
  viewBoxW: number,
  maxIdx: number,
): number {
  const t = (clientX - rectLeft - padL) / Math.max(1, viewBoxW - padL - padR);
  return Math.round(Math.min(maxIdx, Math.max(1, 1 + t * (maxIdx - 1))));
}

/* ============================================================
   CorridaMesChart — o gráfico de linhas da corrida. Hamilton, 2026-07-06
   (2ª rodada): "o gráfico ficou muito pequeno, não temos os dias no eixo X".
   Mora AQUI (não mais em routes/index.tsx) porque agora tem 2 lares: o card
   02 do Portal Executivo E a seção "Corrida do mês/ano" da janela Evolução
   das vendas (EvolucaoVendasWindow) — regra da casa, 2ª ocorrência não
   duplica, mora no lar compartilhado.

   Upgrade desta rodada: ~2× a área de plot (h-52, ~208px — o gráfico passa
   a ser o dono do card); eixo X com os DIAS (1·5·10·15·20·25·fechamento) no
   grão diário, ou os 12 MESES no grão anual (Ano todo); eixo Y com 4
   gridlines rotuladas (moneyCompact) — o suficiente pra ler a escala sem
   virar planilha; crosshair + tooltip flutuante ao passar o mouse (ponto
   mais próximo, `idxFromClientX`, sem lib nova — só liga no mouse, nunca em
   toque contínuo). Mantém tudo que já existia: sólido verde-IRIS = período
   atual, tracejado neutro = anterior, hairline âmbar da meta com rótulo,
   legenda, frase-insight. Eixo sempre no zero (veto da planta).
   ============================================================ */
export function CorridaMesChart({
  serie,
  insight,
  loading,
  compacto = false,
  formato = FORMATO_DA_METRICA.valores,
}: {
  serie: RaceSeries | null;
  insight: RaceInsight | null;
  loading: boolean;
  /** Home no piso de 1366×768: gráfico mais baixo e a frase-insight em uma linha. */
  compacto?: boolean;
  /** Como se escrevem eixos e dicas (J2): o padrão é R$ — a HOME não passa e fica como sempre foi. */
  formato?: FormatoDaMetrica;
}) {
  const [wrapRef, { w: W, h: H }] = useElementSize<HTMLDivElement>();
  const [hoverIdx, setHoverIdx] = React.useState<number | null>(null);

  if (loading) {
    return (
      <div
        className={`mt-3 animate-pulse rounded-md bg-white/[0.03] ${compacto ? "h-32" : "h-52"}`}
        aria-hidden
      />
    );
  }
  if (!serie || serie.atual.length === 0) {
    return (
      <div className="mt-3 flex h-52 items-center justify-center rounded-md border border-hair bg-white/[0.02] px-3 text-center text-[12px] text-muted-foreground">
        Sem vendas registradas neste período ainda.
      </div>
    );
  }

  const ready = W > 0 && H > 0;
  const padL = 66,
    padR = 14,
    padT = 16,
    padB = 26;
  const maxIdx = Math.max(serie.anterior.at(-1)?.idx ?? 1, serie.atual.at(-1)?.idx ?? 1, 1);
  const maxValRaw = Math.max(
    serie.atual.length ? Math.max(...serie.atual.map((p) => p.acumulado)) : 0,
    serie.anterior.length ? Math.max(...serie.anterior.map((p) => p.acumulado)) : 0,
    serie.metaAlvo ?? 0,
  );
  const maxVal = maxValRaw > 0 ? maxValRaw : 1;
  const scaleX = (idx: number) =>
    padL + ((idx - 1) / Math.max(1, maxIdx - 1)) * (Math.max(1, W) - padL - padR);
  // eixo no zero SEMPRE (veto da planta) — a base do gráfico é 0, nunca o
  // menor valor da série.
  const scaleY = (v: number) =>
    Math.max(1, H) - padB - (v / maxVal) * (Math.max(1, H) - padT - padB);

  const pathOf = (pts: RacePoint[]) =>
    pts.map((p, i) => `${i === 0 ? "M" : "L"} ${scaleX(p.idx)},${scaleY(p.acumulado)}`).join(" ");
  const pathAtual = pathOf(serie.atual);
  const pathAnterior = pathOf(serie.anterior);
  const ultimoPt = serie.atual.at(-1)!;
  const areaAtual = `${pathAtual} L ${scaleX(ultimoPt.idx)},${H - padB} L ${scaleX(serie.atual[0].idx)},${H - padB} Z`;
  const metaY = serie.metaAlvo != null && serie.metaAlvo > 0 ? scaleY(serie.metaAlvo) : null;
  const metaLabelAcima = metaY != null && metaY > padT + 10;

  // Eixo Y — 4 referências (0/33%/66%/100% do teto), rótulo compacto à
  // esquerda (moneyCompact).
  const yTicks = [0, 1 / 3, 2 / 3, 1].map((f) => ({ v: maxVal * f, y: scaleY(maxVal * f) }));

  // Eixo X — dias fixos que cabem sem poluir no grão diário; os 12 meses
  // (nunca lotam) no grão anual.
  const xTicks =
    serie.grao === "mes"
      ? Array.from({ length: 12 }, (_, i) => ({ idx: i + 1, label: mesLabel(i + 1) }))
      : (() => {
          const base = [1, 5, 10, 15, 20, 25].filter((d) => d <= maxIdx);
          const last = base.at(-1) ?? 0;
          if (maxIdx - last >= 3) base.push(maxIdx);
          return base.map((d) => ({ idx: d, label: String(d) }));
        })();

  function handleMove(e: React.MouseEvent<HTMLDivElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    setHoverIdx(idxFromClientX(e.clientX, rect.left, padL, padR, W, maxIdx));
  }
  function handleLeave() {
    setHoverIdx(null);
  }

  const hoverAtual = hoverIdx != null ? serie.atual.find((p) => p.idx === hoverIdx) : undefined;
  const hoverAnterior =
    hoverIdx != null ? serie.anterior.find((p) => p.idx === hoverIdx) : undefined;
  const hoverTexto = (() => {
    if (hoverIdx == null || (!hoverAtual && !hoverAnterior)) return null;
    const cabecalho =
      serie.grao === "dia" ? `Dia ${hoverIdx}` : mesNomeCompleto(hoverIdx) || `Mês ${hoverIdx}`;
    const partes = [cabecalho];
    if (hoverAtual) partes.push(formato.comUnidade(hoverAtual.acumulado));
    if (hoverAnterior)
      partes.push(`${serie.labelAnterior}: ${formato.comUnidade(hoverAnterior.acumulado)}`);
    return partes.join(" · ");
  })();
  const hoverLeftPx = hoverIdx != null ? Math.min(W - 70, Math.max(70, scaleX(hoverIdx))) : null;

  return (
    <>
      <div
        ref={wrapRef}
        className={`relative mt-3 ${compacto ? "h-32" : "h-52"}`}
        onMouseMove={ready ? handleMove : undefined}
        onMouseLeave={handleLeave}
        onTouchStart={handleLeave}
      >
        {ready && (
          <svg viewBox={`0 0 ${W} ${H}`} className="h-full w-full" aria-hidden>
            <defs>
              <linearGradient id="corridaMesArea" x1="0" x2="0" y1="0" y2="1">
                <stop offset="0%" stopColor="var(--bi-cyan, var(--iris))" stopOpacity="0.32" />
                <stop offset="100%" stopColor="var(--bi-cyan, var(--iris))" stopOpacity="0" />
              </linearGradient>
            </defs>

            {/* eixo Y — gridlines rotuladas */}
            {yTicks.map(({ v, y }, i) => (
              <React.Fragment key={i}>
                <line
                  x1={padL}
                  x2={W - padR}
                  y1={y}
                  y2={y}
                  stroke="var(--bi-foreground, white)"
                  strokeOpacity={i === 0 ? 0.14 : 0.06}
                  strokeDasharray={i === 0 ? undefined : "2 5"}
                />
                <text
                  x={padL - 6}
                  y={y + 4}
                  textAnchor="end"
                  fontSize="12"
                  className="tabular-nums"
                  fill="var(--bi-soft-foreground, oklch(0.72 0.02 220))"
                >
                  {v > 0 ? formato.compacto(v) : formato.zero}
                </text>
              </React.Fragment>
            ))}

            {/* eixo X — os dias (ou os meses, em "Ano todo") */}
            {xTicks.map(({ idx, label }, i) => (
              <text
                key={idx}
                x={scaleX(idx)}
                y={H - 6}
                textAnchor={i === 0 ? "start" : i === xTicks.length - 1 ? "end" : "middle"}
                fontSize="12"
                className="tabular-nums"
                fill="var(--bi-soft-foreground, oklch(0.72 0.02 220))"
              >
                {label}
              </text>
            ))}

            {metaY != null && (
              <>
                <line
                  x1={padL}
                  x2={W - padR}
                  y1={metaY}
                  y2={metaY}
                  stroke="var(--bi-orange, oklch(0.76 0.15 60))"
                  strokeOpacity="0.6"
                  strokeWidth="1"
                  strokeDasharray="3 3"
                />
                <text
                  x={W - padR}
                  y={metaLabelAcima ? metaY - 5 : metaY + 10}
                  textAnchor="end"
                  fontSize="12"
                  className="tabular-nums"
                  fill="var(--bi-orange, oklch(0.76 0.15 60))"
                >
                  Meta {formato.compacto(serie.metaAlvo!)}
                </text>
              </>
            )}

            <path d={areaAtual} fill="url(#corridaMesArea)" className="anim-chart-fade" />
            <path
              d={pathAnterior}
              fill="none"
              stroke="var(--bi-muted-foreground, oklch(0.75 0.02 220))"
              strokeWidth="1.3"
              strokeDasharray="3.5 3.5"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="anim-chart-fade"
            />
            <path
              d={pathAtual}
              fill="none"
              stroke="var(--bi-cyan, var(--iris))"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="anim-chart-draw"
            />
            <circle
              cx={scaleX(ultimoPt.idx)}
              cy={scaleY(ultimoPt.acumulado)}
              r="3.2"
              fill="var(--bi-cyan, var(--iris))"
              stroke="var(--bi-background, oklch(0.14 0.02 220))"
              strokeWidth="1.6"
              className="anim-chart-fade"
            />

            {/* crosshair — só aparece com o mouse sobre o plot */}
            {hoverIdx != null && (
              <line
                x1={scaleX(hoverIdx)}
                x2={scaleX(hoverIdx)}
                y1={padT}
                y2={H - padB}
                stroke="var(--bi-foreground, white)"
                strokeOpacity="0.22"
                strokeDasharray="2 3"
              />
            )}
            {hoverAtual && (
              <circle
                cx={scaleX(hoverAtual.idx)}
                cy={scaleY(hoverAtual.acumulado)}
                r="3.4"
                fill="var(--bi-cyan, var(--iris))"
                stroke="var(--bi-foreground, white)"
                strokeWidth="1.4"
              />
            )}
            {hoverAnterior && (
              <circle
                cx={scaleX(hoverAnterior.idx)}
                cy={scaleY(hoverAnterior.acumulado)}
                r="2.8"
                fill="var(--bi-background, oklch(0.16 0.02 220))"
                stroke="var(--bi-muted-foreground, oklch(0.75 0.02 220))"
                strokeWidth="1.3"
              />
            )}
          </svg>
        )}

        {/* tooltip flutuante — HTML por cima do SVG; só existe com hover de
            mouse (onMouseMove nem dispara em toque contínuo, e onTouchStart
            limpa qualquer resquício — some em touch sem quebrar). */}
        {hoverTexto && hoverLeftPx != null && (
          <div
            style={{ left: hoverLeftPx }}
            className="pointer-events-none absolute top-1 z-10 -translate-x-1/2 whitespace-nowrap rounded-md border border-[var(--bi-border-hover,color-mix(in_oklab,white_15%,transparent))] bg-[var(--bi-popover,oklch(0.2_0.02_220))] px-2.5 py-1.5 text-[12px] font-medium text-[color:var(--bi-foreground,var(--color-foreground))] shadow-lg"
          >
            {hoverTexto}
          </div>
        )}
      </div>

      <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-[color:var(--bi-muted-foreground,var(--color-muted-foreground))]">
        <span className="inline-flex items-center gap-1.5">
          <span
            className="h-0.5 w-4 rounded-full bg-[var(--bi-cyan,var(--color-iris))]"
            aria-hidden
          />{" "}
          {serie.labelAtual}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <svg width="16" height="6" aria-hidden>
            <line
              x1="0"
              y1="3"
              x2="16"
              y2="3"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeDasharray="3 3"
            />
          </svg>
          tracejado = {serie.labelAnterior}
        </span>
      </div>

      {insight?.fraseComparativa && (
        <div
          className={`mt-2 flex gap-2 rounded-md border border-hair bg-white/[0.02] px-3 text-[12px] text-[color:var(--bi-muted-foreground,var(--color-muted-foreground))] ${
            compacto ? "items-center py-1.5 leading-snug" : "items-start py-2 leading-relaxed"
          }`}
          title={compacto ? insight.fraseComparativa : undefined}
        >
          {insight.direcao === "atras" ? (
            <TrendingDown className="mt-0.5 h-3 w-3 shrink-0 text-risk" aria-hidden />
          ) : (
            <TrendingUp
              className="mt-0.5 h-3 w-3 shrink-0 text-[color:var(--bi-cyan,var(--color-iris))]"
              aria-hidden
            />
          )}
          <span className={compacto ? "min-w-0 truncate" : undefined}>
            {insight.fraseComparativa}
            {insight.fraseMetaCruzada && (
              <span className="ml-1.5 inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[12px] font-medium text-[color:var(--bi-cyan,var(--color-iris))] bg-[color-mix(in_oklab,var(--bi-cyan,var(--color-iris))_15%,transparent)]">
                <CheckCircle2 className="h-2.5 w-2.5" aria-hidden />
                {insight.fraseMetaCruzada}
              </span>
            )}
          </span>
        </div>
      )}
    </>
  );
}

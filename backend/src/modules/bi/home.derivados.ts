/**
 * As contas da Evolução que a TELA fazia e agora o SERVIDOR faz (Hamilton, 20/11/2026: "a tela nunca
 * calcula — o servidor calcula"; D-BI-13 das 3 métricas). Funções PURAS (sem banco, sem Express): a corrida do mês e do ano e a frase-insight. Moraram em
 * `homeVitaisShared.{buildRaceSerieMes,buildRaceSerieAno,deriveRaceInsight}`; a saída é a MESMA, byte a byte (o teste
 * `home.derivados.test.ts` carrega as funções antigas como oráculo). A tela só exibe o que chega.
 *
 * Os formatadores (R$ compacto, "119 mil peças", 1 casa decimal pt-BR) vieram junto: o texto da frase nasce aqui.
 */

export type Metrica = "valores" | "pecas" | "pedidos";
export const METRICAS: readonly Metrica[] = ["valores", "pecas", "pedidos"];

/* ── formatadores (cópia fiel dos da tela: CrmWindow.num/money, radarVendasShared.moneyCompact, homeVitaisShared) ── */

export const num = (v: unknown): number => {
  const n = Number(String(v ?? "").replace(",", "."));
  return Number.isFinite(n) ? n : 0;
};

/** "R$ 4.120,00"; zero ou vazio = "—" (a mesma regra do `money` da tela). */
export const money = (v: unknown): string => {
  if (v == null || v === "") return "—";
  const n = Number(String(v).replace(",", "."));
  if (!Number.isFinite(n) || n === 0) return "—";
  return `R$ ${n.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
};

export function moneyCompact(v: number): string {
  const n = num(v);
  const abs = Math.abs(n);
  if (abs >= 1_000_000) {
    return `R$ ${(n / 1_000_000).toLocaleString("pt-BR", {
      minimumFractionDigits: 1,
      maximumFractionDigits: 1,
    })} Mi`;
  }
  if (abs >= 1_000) {
    return `R$ ${Math.floor(n / 1_000).toLocaleString("pt-BR")} mil`;
  }
  return money(n);
}

export const fmtContagem = (v: unknown): string =>
  Math.round(num(v)).toLocaleString("pt-BR", { maximumFractionDigits: 0 });

export function contagemCompacta(v: number): string {
  const n = num(v);
  const abs = Math.abs(n);
  if (abs >= 1_000_000)
    return `${(n / 1_000_000).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} Mi`;
  if (abs >= 1_000)
    return `${Math.floor(n / 1_000).toLocaleString("pt-BR")} mil`;
  return fmtContagem(n);
}

/** "12,3%" — 1 casa decimal, pt-BR, sem sinal. */
export function fmtPct1(n: number): string {
  return `${num(n).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;
}

/** Compacto com a unidade, para frases ("R$ 820 mil", "119 mil peças", "417 pedidos"). */
const COM_UNIDADE: Record<Metrica, (v: number) => string> = {
  valores: moneyCompact,
  pecas: (v) => `${contagemCompacta(v)} peças`,
  pedidos: (v) =>
    `${contagemCompacta(v)} ${Math.round(num(v)) === 1 ? "pedido" : "pedidos"}`,
};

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
export function mesNomeCompleto(m: string | number): string {
  const n = typeof m === "number" ? m : Number(m);
  return Number.isInteger(n) && n >= 1 && n <= 12
    ? MES_NOME_COMPLETO[n - 1]!
    : "";
}

/* ── a corrida do mês e do ano ────────────────────────────────────────────────────────────────────────────────── */

export interface RacePoint {
  idx: number;
  acumulado: number;
}

export interface RaceSeries {
  /** "dia" = corrida dentro do MÊS selecionado; "mes" = corrida dentro do ANO ("Ano todo"). */
  grao: "dia" | "mes";
  /** Só até o último ponto com dado real (período em curso é parcial). */
  atual: RacePoint[];
  /** Cobertura COMPLETA do período comparativo. */
  anterior: RacePoint[];
  /** A meta existe só em valor (R$): fora de Valores é `null`. */
  metaAlvo: number | null;
  labelAtual: string;
  labelAnterior: string;
}

export interface RaceInsight {
  fraseComparativa: string | null;
  fraseMetaCruzada: string | null;
  direcao: "frente" | "atras" | null;
}

export interface CorridaDaMetrica {
  serie: RaceSeries;
  insight: RaceInsight;
}

export type CorridaPorMetrica = Record<Metrica, CorridaDaMetrica>;

/** O que a corrida DIÁRIA lê do `evolucao-diaria`: os acumulados do dia, nas três colunas. */
export interface DiariaParaCorrida {
  dias?: {
    dia: number;
    acumulado?: number;
    pecas_acumulado?: number;
    pedidos_acumulado?: number;
  }[];
  mes_anterior?: {
    mes?: number;
    dias?: {
      dia: number;
      acumulado?: number;
      pecas_acumulado?: number;
      pedidos_acumulado?: number;
    }[];
  } | null;
  meta_alvo?: number | null;
  periodo?: { mes?: number | null } | null;
}

/** O que a corrida ANUAL lê do `evolucao-vendas`: os 12 meses nas três colunas, ano atual e anterior. */
export interface MesParaCorrida {
  valor?: number;
  valor_ano_anterior?: number;
  pecas?: number;
  pecas_ano_anterior?: number;
  pedidos?: number;
  pedidos_ano_anterior?: number;
}

function acumuladoDoDia(
  d: {
    acumulado?: number;
    pecas_acumulado?: number;
    pedidos_acumulado?: number;
  },
  metrica: Metrica,
): number {
  if (metrica === "pecas") return num(d.pecas_acumulado);
  if (metrica === "pedidos") return num(d.pedidos_acumulado);
  return num(d.acumulado);
}

function colunasDoMes(
  m: MesParaCorrida,
  metrica: Metrica,
): { atual: number; anterior: number } {
  if (metrica === "pecas")
    return { atual: num(m.pecas), anterior: num(m.pecas_ano_anterior) };
  if (metrica === "pedidos")
    return { atual: num(m.pedidos), anterior: num(m.pedidos_ano_anterior) };
  return { atual: num(m.valor), anterior: num(m.valor_ano_anterior) };
}

/** Corrida DIÁRIA (mês selecionado) a partir do contrato do `evolucao-diaria`. */
export function buildRaceSerieMes(
  d: DiariaParaCorrida,
  metrica: Metrica = "valores",
): RaceSeries {
  const atual: RacePoint[] = (d.dias ?? [])
    .map((x) => ({ idx: num(x.dia), acumulado: acumuladoDoDia(x, metrica) }))
    .sort((a, b) => a.idx - b.idx);
  const anterior: RacePoint[] = (d.mes_anterior?.dias ?? [])
    .map((x) => ({ idx: num(x.dia), acumulado: acumuladoDoDia(x, metrica) }))
    .sort((a, b) => a.idx - b.idx);
  return {
    grao: "dia",
    atual,
    anterior,
    metaAlvo: metrica === "valores" ? (d.meta_alvo ?? null) : null,
    labelAtual: mesNomeCompleto(d.periodo?.mes ?? 0) || "Este mês",
    labelAnterior: mesNomeCompleto(d.mes_anterior?.mes ?? 0) || "Mês anterior",
  };
}

/** Corrida MENSAL ("Ano todo") a partir dos 12 meses do `evolucao-vendas`. `metaAnual` é a meta da casa do período. */
export function buildRaceSerieAno(
  meses: MesParaCorrida[],
  ano: number,
  metaAnual: number | null,
  metrica: Metrica = "valores",
): RaceSeries {
  // Meses FUTUROS do ano em curso vêm zerados: corta o "atual" no último com dado real.
  let ultimoComDado = -1;
  for (let i = meses.length - 1; i >= 0; i--) {
    if (colunasDoMes(meses[i]!, metrica).atual > 0) {
      ultimoComDado = i;
      break;
    }
  }
  let acc = 0;
  let accAnt = 0;
  const atual: RacePoint[] = [];
  const anterior: RacePoint[] = [];
  meses.forEach((m, i) => {
    const idx = i + 1;
    const col = colunasDoMes(m, metrica);
    acc += col.atual;
    accAnt += col.anterior;
    anterior.push({ idx, acumulado: Math.round(accAnt * 100) / 100 });
    if (i <= ultimoComDado)
      atual.push({ idx, acumulado: Math.round(acc * 100) / 100 });
  });
  return {
    grao: "mes",
    atual,
    anterior,
    metaAlvo: metrica === "valores" ? metaAnual : null,
    labelAtual: String(ano),
    labelAnterior: String(ano - 1),
  };
}

/** A frase-insight: deriva do ÚLTIMO ponto comum às duas séries (sem dado nos dois lados, `null`). */
export function deriveRaceInsight(
  s: RaceSeries,
  fmt: (v: number) => string = moneyCompact,
): RaceInsight {
  const ultimo = s.atual.at(-1);
  if (!ultimo || ultimo.idx <= 0) {
    return { fraseComparativa: null, fraseMetaCruzada: null, direcao: null };
  }

  const D = ultimo.idx;
  const valAtualD = ultimo.acumulado;
  const anteriorNoD = s.anterior.find((p) => p.idx === D)?.acumulado ?? 0;
  const rotuloAnteriorSujeito =
    s.grao === "dia" ? "o mês passado" : "o ano passado";
  const rotuloAnteriorContraido =
    s.grao === "dia" ? "do mês passado" : "do ano passado";
  const prefixo = s.grao === "dia" ? `No dia ${D}` : `Em ${mesNomeCompleto(D)}`;

  let fraseComparativa: string | null = null;
  let direcao: "frente" | "atras" | null = null;
  if (anteriorNoD > 0) {
    const pct = ((valAtualD - anteriorNoD) / anteriorNoD) * 100;
    direcao = pct >= 0 ? "frente" : "atras";
    fraseComparativa = `${prefixo}, você está ${fmtPct1(Math.abs(pct))} ${direcao === "frente" ? "à frente" : "atrás"} ${rotuloAnteriorContraido}.`;
  } else if (valAtualD > 0) {
    fraseComparativa = `${prefixo}, você já soma ${fmt(valAtualD)} — ${rotuloAnteriorSujeito} ainda não tinha venda registrada até aqui.`;
  }

  let fraseMetaCruzada: string | null = null;
  if (fraseComparativa && s.metaAlvo != null && s.metaAlvo > 0) {
    const metaAlvo = s.metaAlvo;
    const cruzou = s.atual.find((p) => p.acumulado >= metaAlvo);
    if (cruzou) {
      const quando =
        s.grao === "dia"
          ? `no dia ${cruzou.idx}`
          : `em ${mesNomeCompleto(cruzou.idx)}`;
      fraseMetaCruzada = `Meta cruzada ${quando}.`;
    }
  }

  return { fraseComparativa, fraseMetaCruzada, direcao };
}

/** A corrida DO MÊS pronta, nas três métricas (a tela só escolhe a que o seletor Métricas marcou). */
export function corridaDoMes(d: DiariaParaCorrida): CorridaPorMetrica {
  const um = (m: Metrica): CorridaDaMetrica => {
    const serie = buildRaceSerieMes(d, m);
    return { serie, insight: deriveRaceInsight(serie, COM_UNIDADE[m]) };
  };
  return { valores: um("valores"), pecas: um("pecas"), pedidos: um("pedidos") };
}

/** A corrida DO ANO pronta, nas três métricas. */
export function corridaDoAno(
  meses: MesParaCorrida[],
  ano: number,
  metaAnual: number | null,
): CorridaPorMetrica {
  const um = (m: Metrica): CorridaDaMetrica => {
    const serie = buildRaceSerieAno(meses, ano, metaAnual, m);
    return { serie, insight: deriveRaceInsight(serie, COM_UNIDADE[m]) };
  };
  return { valores: um("valores"), pecas: um("pecas"), pedidos: um("pedidos") };
}

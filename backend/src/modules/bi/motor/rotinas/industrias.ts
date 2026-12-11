/**
 * Cálculo PURO dos cartões novos da aba Indústrias: o mapa de calor indústria × mês (F8b) e a concentração em clientes por
 * indústria (F8c). A fonte (banco ou sintética) entrega as linhas já somadas; aqui só nasce o widget e o texto.
 *
 * Concentração: mesmos pisos da lente `dependencia` (`pisos.ts`) — só se fala de uma indústria com pelo menos
 * `CLIENTES_MINIMOS` clientes, e só passa do piso com os 3 maiores ≥ 50% ou os 5 maiores ≥ 70% das vendas dela. Quando
 * nenhuma passa, o cartão CALA por escrito (nada de alarme inventado). Texto sem causa: diz quanto, nunca por quê.
 */
import type { Ym } from "../data/load";
import { monthLabel, monthShort, pct } from "../engine/format";
import type { Widget } from "../engine/types";
import { CLIENTES_MINIMOS, TOP3_NOTAVEL, TOP5_NOTAVEL } from "../descobertas/pisos";
import type { Faixa } from "./periodo";
import { FMT_DA_METRICA } from "./metrica";
import type { LinhaDeConcentracao, LinhaDoHeatmap, Metrica } from "./tipos";

/* ── F8b: mapa de calor ───────────────────────────────────────────────────────────────────────────────────────────── */

/** Os meses (Ym) das faixas, em ordem e sem repetir: com meses salteados, só os escolhidos. */
export function mesesDasFaixas(faixas: readonly Faixa[]): Ym[] {
  const out: Ym[] = [];
  for (const f of faixas) {
    const [yi, mi] = f.de.split("-").map(Number) as [number, number, number];
    const [yf, mf, df] = f.ateExclusivo.split("-").map(Number) as [number, number, number];
    const a = yi * 12 + mi - 1;
    const b = yf * 12 + mf - 1 - (df === 1 ? 1 : 0);
    for (let v = a; v <= b; v++) if (!out.includes(v)) out.push(v);
  }
  return out.sort((x, y) => x - y);
}

export interface HeatmapDeIndustrias {
  widget: Extract<Widget, { kind: "heatmap" }>;
  /** Indústrias ativas com venda no recorte e quantas o mapa mostra. */
  n: number;
  mostradas: number;
}

export function montarHeatmap(
  linhas: readonly LinhaDoHeatmap[],
  meses: readonly Ym[],
  o: { parcial: { ym: Ym; ate: string } | null; titulo: string; metrica?: Metrica },
): HeatmapDeIndustrias | null {
  if (!linhas.length || !meses.length) return null;
  const porId = new Map<number, { nome: string; pos: number }>();
  for (const l of linhas)
    if (!porId.has(l.industriaId)) porId.set(l.industriaId, { nome: l.industria, pos: l.pos });
  const ordem = [...porId.entries()].sort((a, b) => a[1].pos - b[1].pos || a[0] - b[0]);
  const valores = new Map<string, number>();
  for (const l of linhas) valores.set(`${l.industriaId}|${l.ym}`, l.valor);
  const marca = (v: Ym) => (o.parcial?.ym === v ? "*" : "");
  const legenda = [
    "Mais escuro = mais vendas na indústria naquele mês (a escala é de cada linha: o maior mês da indústria é o mais escuro).",
    ...(o.parcial
      ? [`* ${monthLabel(o.parcial.ym)} é mês parcial: vai só até ${o.parcial.ate}.`]
      : []),
  ].join(" ");
  return {
    widget: {
      kind: "heatmap",
      title: o.titulo,
      rows: ordem.map(([, x]) => x.nome),
      cols: meses.map((v) => `${monthShort(v)}${marca(v)}`),
      values: ordem.map(([id]) => meses.map((v) => valores.get(`${id}|${v}`) ?? 0)),
      fmt: FMT_DA_METRICA[o.metrica ?? "valores"],
      escala: "linha",
      valorNaCelula: false,
      legenda,
      wide: true,
    },
    n: linhas[0]!.n,
    mostradas: ordem.length,
  };
}

/* ── F8c: concentração por indústria ──────────────────────────────────────────────────────────────────────────────── */

export interface IndustriaConcentrada extends LinhaDeConcentracao {
  /** Frações (0..1) do total da indústria. */
  p1: number;
  p3: number;
  p5: number;
  /** Passa do piso da lente `dependencia`: 3 maiores ≥ 50% ou 5 maiores ≥ 70%. */
  passa: boolean;
}

export interface ConcentracaoDeIndustrias {
  /** Indústrias com clientes suficientes (≥ `CLIENTES_MINIMOS`), maiores primeiro. */
  candidatas: IndustriaConcentrada[];
  passam: IndustriaConcentrada[];
  /** Indústrias ativas com venda que ficaram de fora por terem poucos clientes. */
  poucosClientes: number;
}

/** A tabela mostra as 8 maiores indústrias. */
export const INDUSTRIAS_NA_TABELA = 8;

export function concentracaoDe(linhas: readonly LinhaDeConcentracao[]): ConcentracaoDeIndustrias {
  const validas = linhas.filter((l) => l.total > 0);
  const candidatas = validas
    .filter((l) => l.clientes >= CLIENTES_MINIMOS)
    .map((l): IndustriaConcentrada => {
      const p3 = l.top3 / l.total;
      const p5 = l.top5 / l.total;
      return {
        ...l,
        p1: l.top1 / l.total,
        p3,
        p5,
        passa: p3 >= TOP3_NOTAVEL || p5 >= TOP5_NOTAVEL,
      };
    })
    .sort((a, b) => b.total - a.total || a.industriaId - b.industriaId);
  return {
    candidatas,
    passam: candidatas.filter((x) => x.passa),
    poucosClientes: validas.length - candidatas.length,
  };
}

/** Qual critério do piso a indústria cumpre (o dos 3 maiores vem primeiro) e a fração dele. */
export function criterioDe(x: IndustriaConcentrada): { k: 3 | 5; fracao: number } {
  return x.p3 >= TOP3_NOTAVEL ? { k: 3, fracao: x.p3 } : { k: 5, fracao: x.p5 };
}

const pc = (f: number) => pct(f * 100, false);

export const TEXTO_DO_PISO = `3 maiores clientes ≥ ${TOP3_NOTAVEL * 100}% ou 5 maiores ≥ ${TOP5_NOTAVEL * 100}% das vendas da indústria, com pelo menos ${CLIENTES_MINIMOS} clientes`;
export const MENSAGEM_SEM_PASSAR = "Nenhuma indústria passa do piso de dependência";

/** O cartão: tabela das 8 maiores quando alguém passa; mensagem escrita (cala) quando ninguém passa. */
export function widgetDeConcentracao(c: ConcentracaoDeIndustrias): Widget {
  if (!c.passam.length)
    return {
      kind: "summary",
      title: "Quanto de cada indústria vem dos maiores clientes",
      lines: [
        { label: "Indústrias avaliadas", value: String(c.candidatas.length) },
        { label: "Acima do piso", value: "0" },
      ],
      bullets: [
        `${MENSAGEM_SEM_PASSAR} (${TEXTO_DO_PISO}).`,
        ...(c.poucosClientes
          ? [
              `${c.poucosClientes} ${c.poucosClientes === 1 ? "indústria com menos" : "indústrias com menos"} de ${CLIENTES_MINIMOS} clientes ficaram de fora da conta.`,
            ]
          : []),
      ],
    };
  return {
    kind: "table",
    title: `As ${Math.min(INDUSTRIAS_NA_TABELA, c.candidatas.length)} maiores indústrias: quanto das vendas vem dos maiores clientes`,
    cols: [
      { label: "Indústria" },
      { label: "Maior cliente", num: true },
      { label: "3 maiores", num: true },
      { label: "Clientes", num: true },
    ],
    rows: c.candidatas
      .slice(0, INDUSTRIAS_NA_TABELA)
      .map((x) => [
        x.industria,
        pc(x.p1),
        x.passa ? { v: pc(x.p3), tone: "amber" as const } : pc(x.p3),
        String(x.clientes),
      ]),
    footnote: `Em âmbar: acima do piso (${TEXTO_DO_PISO}).`,
    wide: true,
  };
}

/** A leitura dos números: cada indústria acima do piso, com os dois cortes. Só aritmética sobre a consulta. */
export function leituraDeConcentracao(c: ConcentracaoDeIndustrias): string[] {
  if (!c.passam.length) return [`${MENSAGEM_SEM_PASSAR}.`];
  const dentro = new Set(c.candidatas.slice(0, INDUSTRIAS_NA_TABELA).map((x) => x.industriaId));
  const linhas = c.passam
    .slice(0, 5)
    .map(
      (x) =>
        `${x.industria}: 3 maiores clientes somam ${pc(x.p3)} das vendas; 5 maiores, ${pc(x.p5)}.`,
    );
  if (c.passam.length > 5) linhas.push(`E mais ${c.passam.length - 5} acima do piso.`);
  const fora = c.passam.filter((x) => !dentro.has(x.industriaId));
  if (fora.length)
    linhas.push(
      `Acima do piso e fora das ${INDUSTRIAS_NA_TABELA} maiores da tabela: ${fora.map((x) => x.industria).join(", ")}.`,
    );
  return linhas;
}

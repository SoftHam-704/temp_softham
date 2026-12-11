import type { Dataset } from "../data/load";
import { ymM, ymY } from "../data/load";
import * as C from "./calc";
import {
  brl,
  brlShort,
  int,
  monthLabel,
  monthName,
  monthShort,
  norm,
  pct,
  periodLabel,
  signedBrl,
} from "./format";
import { MEDIDAS } from "../chart/catalog";
import type { Ctx, Resposta, Tone, Widget } from "./types";

const FATO = { sistema: true, externa: false, inferencia: false };
const ESP = { sistema: true, externa: false, inferencia: true };

export function defaultCtx(d: Dataset): Ctx {
  const last = C.lastMonth(d);
  const cli = Number(d.contexto.cliente_codigo) || d.clients[0]?.cod;
  const ini = d.contexto.periodo_inicio?.match(/(\d{2})\/(\d{4})$/);
  const fim = d.contexto.periodo_fim?.match(/(\d{2})\/(\d{4})$/);
  const a = ini ? +ini[2] * 12 + +ini[1] - 1 : last - 5;
  const b = fim ? +fim[2] * 12 + +fim[1] - 1 : last;
  return { cli, a, b };
}

const clientName = (d: Dataset, cli: number) =>
  d.clients.find((c) => c.cod === cli)?.nome ?? `Cliente ${cli}`;
const regra = (d: Dataset, id: string) => d.regras.find((r) => r.id === id);
const fonte = (d: Dataset, a: number, b: number) =>
  `Fonte: ${d.fileName} • Pedidos de venda (P/F) • ${periodLabel(a, b)}`;

/** Extracts client / months from free text, keeping the current context as fallback. */
export function parseCtx(d: Dataset, text: string, ctx: Ctx): Ctx {
  const t = norm(text);
  let cli = ctx.cli;
  const code = t.match(/\b(\d{4})\b/);
  const byName = [...d.clients]
    .sort((x, y) => y.nome.length - x.nome.length)
    .find((c) => t.includes(norm(c.nome)));
  if (byName) cli = byName.cod;
  else if (code && d.clients.some((c) => c.cod === +code[1])) cli = +code[1];
  const last = C.lastMonth(d);
  const meses = t.match(/(\d{1,2})\s*mes/);
  if (meses) {
    const n = Math.min(24, Math.max(1, +meses[1]));
    return { cli, a: last - n + 1, b: last };
  }
  if (/\bano\b|12 mes/.test(t) && !/ano passado/.test(t)) return { cli, a: last - 11, b: last };
  return { ...ctx, cli };
}

type Intent = (d: Dataset, c: Ctx, text: string) => Resposta;

export function route(d: Dataset, text: string, ctx: Ctx): { r: Resposta; ctx: Ctx } {
  const t = norm(text);
  const c = parseCtx(d, text, ctx);
  const pick: [RegExp, Intent][] = [
    [/conselho|diretoria|decisao|board/, board],
    [/desconto/, discount],
    [/resumo/, summaryForIndustry],
    [/mercado|setor|noticia|concorr/, market],
    [/sumir|sumiram|atrasad|parou de comprar|pararam/, late],
    [/clientes em queda|clientes.*(queda|caindo)|carteira/, decline],
    [/compra(ndo)? menos|ano passado|mesmo periodo|yoy|caindo|queda/, yoy],
    [/evolu|24 meses|tendencia/, evolution],
    [/meta/, meta],
    [/por industria|mix|industrias/, mix],
    [/produto/, products],
    [/abc|pareto|curva/, abcCurve],
    [/calor|heatmap|cliente x mes|cliente × mes/, heatmap],
    [/sazonal/, season],
    [/compar|ranking|outros clientes/, compare],
    [/venda|fatur|ticket|pedido/, factSummary],
  ];
  const hit = pick.find(([re]) => re.test(t));
  if (!hit) return { r: fallback(d, c, text), ctx: c };
  try {
    return { r: hit[1](d, c, text), ctx: c };
  } catch {
    return {
      r: unable(
        c,
        "Não consegui fazer essa conta com a planilha carregada — faltam colunas ou dados necessários.",
      ),
      ctx: c,
    };
  }
}

function unable(c: Ctx, msg: string): Resposta {
  void c;
  return {
    camada: "FATO",
    confianca: "baixa",
    texto: msg,
    widgets: [],
    uses: FATO,
    limites: [msg],
  };
}

/* ---------------- FATO: vendas + ticket ---------------- */
function factSummary(d: Dataset, c: Ctx): Resposta {
  const o = C.salesOf(d, c.cli),
    nome = clientName(d, c.cli);
  const n = c.b - c.a + 1;
  const cur = C.summarize(o, c.a, c.b),
    prev = C.summarize(o, c.a - n, c.a - 1);
  if (!cur.pedidos || cur.ticket == null)
    return unable(c, `Não encontrei vendas de ${nome} em ${periodLabel(c.a, c.b)}.`);
  const tv = prev.ticket ? C.variation(cur.ticket, prev.ticket) : null;
  const rows = C.monthly(o, c.a, c.b);
  const refAnt = `${monthLabel(c.a - n)} – ${monthLabel(c.a - 1)}`;
  return {
    camada: "FATO",
    confianca: "alta",
    uses: FATO,
    footnote: fonte(d, c.a, c.b),
    texto: `Aqui estão as vendas de ${nome} em ${periodLabel(c.a, c.b)}: ${int(cur.pedidos)} pedidos, ${brl(cur.fat)} de faturamento e ticket médio de ${brl(cur.ticket)}${tv != null ? `, ${tv >= 0 ? "alta" : "queda"} de ${pct(Math.abs(tv), false)} contra os ${n} meses anteriores` : ""}.`,
    widgets: [
      {
        kind: "table",
        title: `${int(cur.pedidos)} pedidos somam ${brlShort(cur.fat)} no período`,
        cols: [
          { label: "Mês" },
          { label: "Pedidos", num: true },
          { label: "Faturamento", num: true },
          { label: "Ticket médio", num: true },
        ],
        rows: rows.map((r) => [
          monthLabel(r.ym),
          int(r.pedidos),
          brl(r.fat),
          r.ticket ? brl(r.ticket) : "—",
        ]),
        total: ["TOTAL", int(cur.pedidos), brl(cur.fat), brl(cur.ticket)],
        footnote: fonte(d, c.a, c.b),
      },
      lineOf(`Faturamento nos últimos ${n} meses`, rows),
      {
        kind: "kpi",
        title: "Ticket médio no período",
        value: brl(cur.ticket),
        delta: tv,
        deltaLabel: `vs. ${n} meses anteriores (${refAnt})`,
        sub: prev.ticket ? `Antes: ${brl(prev.ticket)}` : "Sem período anterior para comparar",
        medida: MEDIDAS.ticket.rotulo,
        fmt: "brl",
        valorNum: cur.ticket,
        ...(prev.ticket
          ? { anterior: prev.ticket, refRotulo: `${n} meses anteriores, ${refAnt}` }
          : {}),
        // O ticket é a razão faturamento ÷ pedidos: os rótulos vêm do catálogo, não de texto fixo.
        formula: `${MEDIDAS.faturamento.rotulo} ÷ ${int(cur.pedidos)} ${MEDIDAS.pedidos.rotulo.toLowerCase()}`,
      },
    ],
  };
}
const lineOf = (title: string, rows: { ym: number; fat: number }[]): Widget => {
  const peak = rows.reduce((m, r) => (r.fat > m.fat ? r : m), rows[0]);
  return {
    kind: "line",
    title: `${title} — pico em ${monthLabel(peak.ym)}`,
    fmt: "brl",
    area: true,
    passo: "mês",
    aditiva: MEDIDAS.faturamento.aditiva,
    data: rows.map((r) => ({ label: monthShort(r.ym), fat: r.fat })),
    series: [{ key: "fat", name: MEDIDAS.faturamento.rotulo, tone: "cyan" }],
  };
};

/* ---------------- ESPECIALISTA: YoY ---------------- */
function yoy(d: Dataset, c: Ctx): Resposta {
  const o = C.salesOf(d, c.cli),
    nome = clientName(d, c.cli);
  const cur = C.summarize(o, c.a, c.b),
    prev = C.summarize(o, c.a - 12, c.b - 12);
  if (!prev.pedidos)
    return unable(c, `Não há vendas de ${nome} no mesmo período do ano anterior para comparar.`);
  const v = C.variation(cur.fat, prev.fat) ?? 0;
  const ind = C.industryYoY(o, c.a, c.b);
  const down = ind.filter((x) => x.delta < 0).slice(0, 2),
    up = [...ind].reverse().find((x) => x.delta > 0);
  const r1 = regra(d, "R1"),
    r2 = regra(d, "R2");
  const mixTxt = `o mix mudou — maior queda em ${down.map((x) => `${x.industria} (${signedBrl(x.delta)})`).join(" e ") || "nenhuma indústria"}${up ? `; maior alta em ${up.industria} (${signedBrl(up.delta)})` : ""}.`;
  const months = C.range(c.a, c.b);
  return {
    camada: "ESPECIALISTA",
    confianca: "média",
    uses: ESP,
    footnote: fonte(d, c.a - 12, c.b),
    texto: `${v < 0 ? "Sim" : "Não"}. ${v < 0 ? "Houve uma redução" : "Houve um aumento"} de ${pct(Math.abs(v), false)} no faturamento em comparação com o mesmo período do ano passado (${brl(cur.fat)} contra ${brl(prev.fat)}).`,
    analise: `${mixTxt} ${Math.abs(v) > 10 && r1 ? `Pela regra ${r1.id}: ${r1.texto}` : r2 ? `Pela regra ${r2.id}: ${r2.texto}` : ""}`,
    widgets: [
      {
        kind: "bar",
        title: `${ymY(c.b)} ${v < 0 ? "abaixo" : "acima"} de ${ymY(c.b) - 1} em ${pct(Math.abs(v), false)}`,
        fmt: "brl",
        data: months.map((m) => ({
          label: monthName(ymM(m)),
          prev: C.summarize(o, m - 12, m - 12).fat,
          cur: C.summarize(o, m, m).fat,
        })),
        series: [
          { key: "prev", name: String(ymY(c.b) - 1), tone: "muted" },
          { key: "cur", name: String(ymY(c.b)), tone: "cyan" },
        ],
      },
      {
        kind: "bar",
        title: `${down[0]?.industria ?? "—"} puxa a queda; ${up?.industria ?? "—"} compensa em parte`,
        fmt: "brl",
        horizontal: true,
        signed: true,
        data: ind.map((x) => ({ label: x.industria, delta: x.delta })),
        series: [{ key: "delta", name: "Variação", tone: "cyan" }],
      },
    ],
  };
}

/* ---------------- FATO: evolução 24m ---------------- */
function evolution(d: Dataset, c: Ctx): Resposta {
  const o = C.salesOf(d, c.cli),
    nome = clientName(d, c.cli),
    last = C.lastMonth(d);
  const cur = C.monthly(o, last - 11, last),
    prev = C.monthly(o, last - 23, last - 12);
  const slope = C.trendSlopePct([...prev, ...cur].map((r) => r.fat));
  let ac = 0,
    ap = 0;
  const sc = cur.reduce((s, r) => s + r.fat, 0),
    sp = prev.reduce((s, r) => s + r.fat, 0);
  return {
    camada: "FATO",
    confianca: "alta",
    uses: FATO,
    footnote: fonte(d, last - 23, last),
    texto: `Evolução de ${nome} em 24 meses: ${brl(sc)} nos últimos 12 meses contra ${brl(sp)} nos 12 anteriores (${pct(C.variation(sc, sp) ?? 0)}). A linha de tendência ${slope >= 0 ? "sobe" : "cai"} ${pct(Math.abs(slope), false)} ao mês em média.`,
    widgets: [
      {
        kind: "line",
        title: `Últimos 12 meses ${sc >= sp ? "acima" : "abaixo"} dos 12 anteriores`,
        fmt: "brl",
        data: cur.map((r, i) => ({ label: monthName(ymM(r.ym)), cur: r.fat, prev: prev[i].fat })),
        series: [
          { key: "cur", name: `${monthShort(last - 11)}–${monthShort(last)}`, tone: "cyan" },
          {
            key: "prev",
            name: `${monthShort(last - 23)}–${monthShort(last - 12)}`,
            tone: "muted",
            dashed: true,
          },
        ],
      },
      {
        kind: "line",
        title: `Acumulado: diferença de ${signedBrl(sc - sp)} em 12 meses`,
        fmt: "brl",
        area: true,
        data: cur.map((r, i) => ({
          label: monthName(ymM(r.ym)),
          cur: (ac += r.fat),
          prev: (ap += prev[i].fat),
        })),
        series: [
          { key: "cur", name: "Acumulado atual", tone: "teal" },
          { key: "prev", name: "Acumulado anterior", tone: "muted", dashed: true },
        ],
      },
      {
        kind: "kpi",
        title: "Tendência mensal (24 meses)",
        value: pct(slope),
        delta: slope,
        deltaLabel: "inclinação da reta / média mensal",
        sub: `Média mensal: ${brl((sc + sp) / 24)}`,
      },
    ],
  };
}

/* ---------------- FATO: mix ---------------- */
function mix(d: Dataset, c: Ctx): Resposta {
  const o = C.salesOf(d, c.cli),
    nome = clientName(d, c.cli);
  const ind = [...C.byIndustry(o, c.a, c.b)]
    .map(([name, value]) => ({ name, value: C.round2(value) }))
    .sort((a, b) => b.value - a.value);
  if (!ind.length) return unable(c, `Sem vendas de ${nome} no período.`);
  const tot = ind.reduce((s, x) => s + x.value, 0);
  const yo = C.industryYoY(o, c.a, c.b);
  return {
    camada: "FATO",
    confianca: "alta",
    uses: FATO,
    footnote: fonte(d, c.a, c.b),
    texto: `Vendas de ${nome} por indústria em ${periodLabel(c.a, c.b)}: ${ind[0].name} lidera com ${pct((ind[0].value / tot) * 100, false)} do faturamento.`,
    widgets: [
      {
        kind: "donut",
        title: `${ind[0].name} concentra ${pct((ind[0].value / tot) * 100, false)} das compras`,
        data: ind,
        fmt: "brl",
        itens: "indústrias",
      },
      {
        kind: "bar",
        title: `${ind.length} indústrias, da maior para a menor`,
        fmt: "brl",
        horizontal: true,
        data: ind.map((x) => ({ label: x.name, v: x.value })),
        series: [{ key: "v", name: "Faturamento", tone: "teal" }],
      },
      {
        kind: "table",
        title: "Participação e variação contra o ano anterior",
        cols: [
          { label: "Indústria" },
          { label: "Faturamento", num: true },
          { label: "Part.", num: true },
          { label: "vs. ano ant.", num: true },
        ],
        rows: ind.map((x) => {
          const y = yo.find((z) => z.industria === x.name);
          const v = y ? C.variation(y.cur, y.prev) : null;
          return [
            x.name,
            brl(x.value),
            pct((x.value / tot) * 100, false),
            v == null ? "—" : { v: pct(v), tone: v < 0 ? "danger" : "ok" },
          ];
        }),
        total: ["TOTAL", brl(tot), "100,0%", ""],
        footnote: fonte(d, c.a, c.b),
      },
    ],
  };
}

/* ---------------- FATO: produtos ---------------- */
function products(d: Dataset, c: Ctx): Resposta {
  const nome = clientName(d, c.cli);
  const { top } = C.topProducts(d, c.cli, c.a, c.b, 10);
  if (!top.length) return unable(c, `Sem itens vendidos para ${nome} no período.`);
  return {
    camada: "FATO",
    confianca: "alta",
    uses: FATO,
    footnote: fonte(d, c.a, c.b),
    texto: `Os 10 produtos mais vendidos para ${nome} em ${periodLabel(c.a, c.b)}. O líder é ${top[0].produto}, com ${brl(top[0].cur)}.`,
    widgets: [
      {
        kind: "bar",
        title: `${top[0].produto} lidera o top 10`,
        fmt: "brl",
        horizontal: true,
        data: top.map((x) => ({ label: x.produto, v: C.round2(x.cur) })),
        series: [{ key: "v", name: "Faturamento", tone: "cyan" }],
      },
      {
        kind: "table",
        title: `${top.filter((x) => (x.var ?? 0) < 0).length} dos 10 caíram contra o ano anterior`,
        cols: [
          { label: "Produto" },
          { label: "Qtd", num: true },
          { label: "Faturamento", num: true },
          { label: "vs. ano ant.", num: true },
        ],
        rows: top.map((x) => [
          x.produto,
          int(x.qtd),
          brl(x.cur),
          x.var == null ? "novo" : { v: pct(x.var), tone: x.var < 0 ? "danger" : "ok" },
        ]),
        footnote: fonte(d, c.a, c.b),
      },
    ],
  };
}

/* ---------------- ESPECIALISTA: carteira em queda ---------------- */
function decline(d: Dataset, c: Ctx): Resposta {
  const rows = C.portfolio(d, c.a, c.b).filter((r) => r.var != null && r.prev > 0);
  const down = rows
    .filter((r) => (r.var as number) < -10)
    .sort((a, b) => (a.var as number) - (b.var as number));
  const r1 = regra(d, "R1");
  return {
    camada: "ESPECIALISTA",
    confianca: "média",
    uses: ESP,
    footnote: fonte(d, c.a - 12, c.b),
    texto: `${down.length} clientes da carteira caíram mais de 10% em ${periodLabel(c.a, c.b)} contra o mesmo período do ano anterior.`,
    analise: r1 ? `Regra ${r1.id}: ${r1.texto}` : undefined,
    widgets: [
      {
        kind: "table",
        title: `${down[0]?.nome ?? "—"} tem a maior queda`,
        cols: [
          { label: "Cliente" },
          { label: "Atual", num: true },
          { label: "Ano ant.", num: true },
          { label: "Var.", num: true },
        ],
        rows: down
          .slice(0, 10)
          .map((r) => [
            r.nome,
            brl(r.cur),
            brl(r.prev),
            { v: pct(r.var as number), tone: "danger" },
          ]),
      },
      {
        kind: "bar",
        title: "Tamanho da queda por cliente",
        fmt: "pct",
        horizontal: true,
        signed: true,
        data: down.slice(0, 10).map((r) => ({ label: r.nome, v: C.round2(r.var as number) })),
        series: [{ key: "v", name: "Variação %", tone: "danger" }],
      },
      {
        kind: "scatter",
        title: "Carteira: faturamento × variação (quadrante inferior = atenção)",
        xLabel: "Faturamento",
        yLabel: "Var. %",
        data: rows.map((r) => ({
          name: r.nome,
          x: r.cur,
          y: C.round2(Math.max(-100, Math.min(200, r.var as number))),
        })),
      },
    ],
  };
}

/* ---------------- FATO: ABC ---------------- */
function abcCurve(d: Dataset): Resposta {
  const last = C.lastMonth(d),
    a = last - 11;
  const rows = C.abc(d, a, last);
  if (!rows.length) return unable({ cli: 0, a, b: last }, "Sem vendas nos últimos 12 meses.");
  const cnt = (k: string) => rows.filter((r) => r.cls === k);
  const sum = (k: string) => cnt(k).reduce((s, r) => s + r.share, 0);
  return {
    camada: "FATO",
    confianca: "alta",
    uses: FATO,
    footnote: fonte(d, a, last),
    texto: `Curva ABC dos clientes em ${periodLabel(a, last)}: ${cnt("A").length} clientes (classe A) geram ${pct(sum("A"), false)} do faturamento.`,
    widgets: [
      {
        kind: "pareto",
        title: `${cnt("A").length} de ${rows.length} clientes fazem ${pct(sum("A"), false)} das vendas`,
        data: rows.map((r) => ({
          name: r.nome,
          value: C.round2(r.cur),
          cum: C.round2(r.cum),
          cls: r.cls,
        })),
        fmt: "brl",
        itens: "clientes",
      },
      {
        kind: "kpis",
        title: "Classes",
        items: (["A", "B", "C"] as const).map((k, i) => ({
          label: `Classe ${k}`,
          value: `${cnt(k).length} clientes`,
          sub: `${pct(sum(k), false)} do faturamento`,
          tone: (["cyan", "amber", "muted"] as Tone[])[i],
        })),
      },
    ],
  };
}

/* ---------------- FATO: heatmap ---------------- */
function heatmap(d: Dataset): Resposta {
  const last = C.lastMonth(d),
    a = last - 11,
    months = C.range(a, last);
  const top = C.abc(d, a, last).slice(0, 12);
  const values = top.map((r) => {
    const o = C.salesOf(d, r.cod);
    return months.map((m) => C.summarize(o, m, m).fat);
  });
  const totals = months.map((m) => C.summarize(d.orders, m, m).fat);
  const peak = months[totals.indexOf(Math.max(...totals))];
  return {
    camada: "FATO",
    confianca: "alta",
    uses: FATO,
    footnote: fonte(d, a, last),
    texto: `Mapa de calor dos 12 maiores clientes em ${periodLabel(a, last)}. O mês mais forte da empresa foi ${monthLabel(peak)}.`,
    widgets: [
      {
        kind: "heatmap",
        title: "Onde cada grande cliente comprou mais",
        rows: top.map((r) => r.nome),
        cols: months.map(monthShort),
        values,
        wide: true,
      },
      {
        kind: "bar",
        title: `Total da empresa por mês — pico em ${monthLabel(peak)}`,
        fmt: "brl",
        data: months.map((m, i) => ({ label: monthShort(m), v: totals[i] })),
        series: [{ key: "v", name: "Faturamento", tone: "teal" }],
        wide: true,
      },
    ],
  };
}

/* ---------------- FATO: metas ---------------- */
function meta(d: Dataset): Resposta {
  const year = ymY(C.lastMonth(d));
  const { rows, maxM } = C.metaReal(d, year);
  if (!rows.length) return unable({ cli: 0, a: 0, b: 0 }, `Não há metas cadastradas para ${year}.`);
  const ok = rows.filter((r) => (r.ating ?? 0) >= 100);
  return {
    camada: "FATO",
    confianca: "alta",
    uses: FATO,
    footnote: `Fonte: ${d.fileName} • metas + pedidos de venda • Jan–${monthName(maxM)}/${year}`,
    texto: `Meta × realizado por indústria de Jan a ${monthName(maxM)}/${year}: ${ok.length} de ${rows.length} indústrias bateram a meta acumulada.`,
    widgets: [
      {
        kind: "bar",
        title: `${ok.length} de ${rows.length} indústrias acima da meta`,
        fmt: "brl",
        data: rows.map((r) => ({ label: r.industria, meta: r.meta, real: r.real })),
        series: [
          { key: "meta", name: "Meta", tone: "muted" },
          { key: "real", name: "Realizado", tone: "cyan" },
        ],
        wide: true,
      },
      {
        kind: "gauges",
        title: "Atingimento acumulado",
        items: rows.map((r) => ({
          label: r.industria,
          pct: r.ating ?? 0,
          sub: `${brlShort(r.real)} de ${brlShort(r.meta)}`,
        })),
      },
    ],
  };
}

/* ---------------- ESPECIALISTA: sazonalidade ---------------- */
function season(d: Dataset): Resposta {
  const s = C.seasonality(d),
    r3 = regra(d, "R3");
  const max = s.reduce((m, x) => (x.media > m.media ? x : m)),
    min = s.reduce((m, x) => (x.media < m.media ? x : m));
  return {
    camada: "ESPECIALISTA",
    confianca: "média",
    uses: ESP,
    texto: `Média mensal de faturamento da empresa: ${monthName(max.mes)} é o mês mais forte (${brl(max.media)}) e ${monthName(min.mes)} o mais fraco (${brl(min.media)}).`,
    analise: r3 ? `Regra ${r3.id}: ${r3.texto}` : undefined,
    widgets: [
      {
        kind: "radar",
        title: `${monthName(max.mes)} no topo, ${monthName(min.mes)} no vale`,
        data: s.map((x) => ({ label: monthName(x.mes), value: C.round2(x.media) })),
      },
      {
        kind: "line",
        title: "Faturamento médio por mês do ano",
        fmt: "brl",
        area: true,
        data: s.map((x) => ({ label: monthName(x.mes), v: C.round2(x.media) })),
        series: [{ key: "v", name: "Média", tone: "teal" }],
      },
      ...(r3 ? [{ kind: "rule", title: r3.tema, id: r3.id, text: r3.texto } as Widget] : []),
    ],
  };
}

/* ---------------- BATEDOR: mercado ---------------- */
function market(d: Dataset, c: Ctx): Resposta {
  const idx = C.sectorIndex(d),
    nome = clientName(d, c.cli);
  if (!idx.length) return unable(c, "A planilha não tem índice de mercado para comparar.");
  const o = C.salesOf(d, c.cli);
  const roll = (m: number) => C.summarize(o, m - 2, m).fat;
  const first = idx.find((x) => x.ym - 2 >= idx[0].ym) ?? idx[0];
  const base = roll(first.ym) || 1,
    sbase = first.valor;
  const data = idx
    .filter((x) => x.ym >= first.ym)
    .map((x) => ({
      label: monthShort(x.ym),
      cli: C.round2((roll(x.ym) / base) * 100),
      setor: C.round2((x.valor / sbase) * 100),
    }));
  const avg = (a: number, b: number) => {
    const v = idx.filter((x) => x.ym >= a && x.ym <= b);
    return v.reduce((s, x) => s + x.valor, 0) / (v.length || 1);
  };
  const sv = C.variation(avg(c.a, c.b), avg(c.a - 12, c.b - 12)) ?? 0;
  const cv = C.variation(C.summarize(o, c.a, c.b).fat, C.summarize(o, c.a - 12, c.b - 12).fat) ?? 0;
  const news = d.benchmark.filter((b) => b.unidade.toLowerCase().startsWith("not"));
  return {
    camada: "BATEDOR",
    confianca: "média",
    externo: true,
    uses: { sistema: true, externa: true, inferencia: true },
    footnote: `Fonte externa: ${d.benchmark[0]?.fonte ?? "benchmark_externo"} — não verificada`,
    texto: `Pesquisa externa (dados de demonstração): o índice do setor ${sv >= 0 ? "cresceu" : "caiu"} ${pct(Math.abs(sv), false)} em ${periodLabel(c.a, c.b)} contra o ano anterior, enquanto ${nome} ${cv >= 0 ? "cresceu" : "caiu"} ${pct(Math.abs(cv), false)}. ${cv < sv ? "O cliente está abaixo do mercado — o problema parece específico dele." : "O cliente acompanha ou supera o mercado."}`,
    widgets: [
      {
        kind: "line",
        title: `${nome} ${cv < sv ? "descola para baixo" : "acompanha"} o setor (base 100)`,
        fmt: "idx",
        refY: 100,
        data,
        series: [
          { key: "setor", name: "Índice do setor", tone: "orange", dashed: true },
          { key: "cli", name: nome, tone: "cyan" },
        ],
      },
      {
        kind: "list",
        title: "Notícias do período",
        badge: "fonte externa — não verificada",
        items: news.map((n) => {
          const [y, m] = n.periodo.split("-").map(Number);
          return {
            title: n.indicador,
            sub: n.obs,
            right: monthLabel(y * 12 + m - 1),
            tone: "orange" as Tone,
          };
        }),
      },
    ],
  };
}

/* ---------------- ESCALA: desconto ---------------- */
function discount(d: Dataset, c: Ctx, text: string): Resposta {
  const pctAsk = Number(
    norm(text)
      .match(/(\d+(?:[.,]\d+)?)\s*%/)?.[1]
      ?.replace(",", ".") ?? NaN,
  );
  const o = C.salesOf(d, c.cli),
    nome = clientName(d, c.cli);
  const cur = C.summarize(o, c.a, c.b);
  const disc = C.avgDiscount(d, c.cli, c.a, c.b);
  const drops = C.topProducts(d, c.cli, c.a, c.b, 999)
    .all.map((x) => ({ ...x, delta: x.cur - x.prev }))
    .sort((a, b) => a.delta - b.delta)
    .slice(0, 3);
  const r7 = regra(d, "R7");
  const items = [
    {
      label: "Desconto médio praticado",
      value: disc == null ? "—" : pct(disc, false),
      sub: `nos pedidos de ${periodLabel(c.a, c.b)}`,
    },
    Number.isFinite(pctAsk) && cur.ticket
      ? {
          label: `Impacto de ${pct(pctAsk, false)} no ticket`,
          value: `−${brl((cur.ticket * pctAsk) / 100)}`,
          sub: `ticket passaria de ${brl(cur.ticket)} para ${brl(cur.ticket * (1 - pctAsk / 100))}`,
        }
      : { label: "Impacto no ticket", value: "—", sub: "informe o percentual na pergunta" },
    {
      label: "Itens com maior queda",
      value: drops[0] ? signedBrl(drops[0].delta) : "—",
      sub: drops.map((x) => x.produto).join(" • "),
    },
  ];
  return {
    camada: "ESCALA",
    confianca: "baixa",
    uses: ESP,
    texto: `Essa decisão é sua. ${r7?.texto ?? "Desconto é política da indústria."} Posso preparar os números para a conversa sobre ${nome}.`,
    widgets: [
      {
        kind: "decision",
        title: "Decisão humana",
        text: "A IRIS não decide descontos. Abaixo, os números de apoio calculados a partir dos pedidos.",
        items,
        button: "Preparar resumo para a indústria",
      },
    ],
  };
}
function summaryForIndustry(d: Dataset, c: Ctx): Resposta {
  const o = C.salesOf(d, c.cli),
    nome = clientName(d, c.cli);
  const cur = C.summarize(o, c.a, c.b),
    prev = C.summarize(o, c.a - 12, c.b - 12);
  const disc = C.avgDiscount(d, c.cli, c.a, c.b);
  const ind = C.industryYoY(o, c.a, c.b);
  const drops = C.topProducts(d, c.cli, c.a, c.b, 999)
    .all.map((x) => ({ ...x, delta: x.cur - x.prev }))
    .sort((a, b) => a.delta - b.delta)
    .slice(0, 5);
  return {
    camada: "ESCALA",
    confianca: "baixa",
    uses: ESP,
    texto: `Resumo de uma página sobre ${nome} para levar à indústria. Os números vêm dos pedidos; a decisão continua sendo sua.`,
    widgets: [
      {
        kind: "summary",
        title: `Resumo — ${nome} • ${periodLabel(c.a, c.b)}`,
        lines: [
          { label: "Faturamento", value: brl(cur.fat) },
          { label: "Mesmo período ano anterior", value: brl(prev.fat) },
          { label: "Variação", value: pct(C.variation(cur.fat, prev.fat) ?? 0) },
          { label: "Pedidos", value: int(cur.pedidos) },
          { label: "Ticket médio", value: cur.ticket ? brl(cur.ticket) : "—" },
          { label: "Desconto médio praticado", value: disc == null ? "—" : pct(disc, false) },
        ],
        bullets: [
          ...ind
            .filter((x) => x.delta < 0)
            .slice(0, 2)
            .map((x) => `${x.industria}: ${signedBrl(x.delta)} contra o ano anterior`),
          ...drops.map((x) => `${x.produto}: ${signedBrl(x.delta)}`),
        ],
      },
    ],
  };
}

/* ---------------- ESPECIALISTA: atrasados ---------------- */
function late(d: Dataset): Resposta {
  const rows = C.lateClients(d),
    r5 = regra(d, "R5");
  return {
    camada: "ESPECIALISTA",
    confianca: "média",
    uses: ESP,
    texto: rows.length
      ? `${rows.length} clientes ativos passaram de 1,5 vez o seu intervalo habitual de compra. ${rows[0].nome} está há ${rows[0].since} dias sem comprar.`
      : "Nenhum cliente ativo está atrasado pela regra R5.",
    analise: r5 ? `Regra ${r5.id}: ${r5.texto}` : undefined,
    widgets: [
      {
        kind: "list",
        title: "Ordenado por dias sem comprar",
        items: rows.slice(0, 10).map((r) => ({
          title: r.nome,
          sub: `intervalo habitual ${Math.round(r.interval)} dias • ${r.cidade}-${r.uf}`,
          right: `${r.since} dias`,
          tone: r.ratio > 3 ? "danger" : "amber",
        })),
      },
      {
        kind: "bar",
        title: "Quanto cada um comprava por mês antes de sumir",
        fmt: "brl",
        horizontal: true,
        data: rows.slice(0, 10).map((r) => ({ label: r.nome, v: C.round2(r.mensal) })),
        series: [{ key: "v", name: "Média mensal", tone: "amber" }],
      },
    ],
  };
}

/* ---------------- FATO: comparar clientes ---------------- */
function compare(d: Dataset, c: Ctx): Resposta {
  const me = d.clients.find((x) => x.cod === c.cli);
  const peers = C.portfolio(d, c.a, c.b)
    .filter((r) => !me || r.vendedor === me.vendedor)
    .filter((r) => r.cur > 0)
    .sort((a, b) => b.cur - a.cur);
  const pos = peers.findIndex((r) => r.cod === c.cli) + 1;
  return {
    camada: "FATO",
    confianca: "alta",
    uses: FATO,
    footnote: fonte(d, c.a, c.b),
    texto: `Ranking dos clientes de ${me?.vendedor ?? "toda a carteira"} em ${periodLabel(c.a, c.b)}. ${me ? `${me.nome} está em ${pos}º de ${peers.length}.` : ""}`,
    widgets: [
      {
        kind: "bar",
        title: `${me?.nome ?? ""} em ${pos}º lugar por faturamento`,
        fmt: "brl",
        horizontal: true,
        data: peers.slice(0, 10).map((r) => ({ label: r.nome, v: r.cur })),
        series: [{ key: "v", name: "Faturamento", tone: "cyan" }],
      },
      {
        kind: "table",
        title: "Faturamento e variação contra o ano anterior",
        cols: [
          { label: "#" },
          { label: "Cliente" },
          { label: "Faturamento", num: true },
          { label: "Var.", num: true },
        ],
        rows: peers
          .slice(0, 10)
          .map((r, i) => [
            String(i + 1),
            r.nome,
            brl(r.cur),
            r.var == null ? "—" : { v: pct(r.var), tone: r.var < 0 ? "danger" : "ok" },
          ]),
      },
    ],
  };
}

function fallback(d: Dataset, c: Ctx, text: string): Resposta {
  const base = factSummary(d, c);
  const msg = `Não tenho, na planilha, dados para responder exatamente “${text.slice(0, 80)}”.`;
  return {
    ...base,
    texto: `${msg} Mostro o que os dados permitem: ${base.texto.charAt(0).toLowerCase()}${base.texto.slice(1)}`,
    limites: [msg],
  };
}

export const CATALOGO = [
  "Painel do conselho para a decisão",
  "Vendas e ticket do cliente nos últimos 6 meses",
  "Esse cliente compra menos que ano passado?",
  "Evolução do cliente em 24 meses",
  "Vendas do cliente por indústria",
  "Produtos mais vendidos do cliente",
  "Clientes em queda na carteira",
  "Curva ABC dos clientes",
  "Mapa de calor cliente × mês",
  "Meta × realizado por indústria",
  "Sazonalidade",
  "Como está o mercado?",
  "Devo dar desconto de 8%?",
  "Clientes ativos que sumiram",
];

/* ---------------- ESPECIALISTA: painel do conselho ---------------- */
function board(d: Dataset, c: Ctx): Resposta {
  const parts: Resposta[] = [];
  for (const f of [evolution, market, abcCurve, meta] as Intent[]) {
    try {
      parts.push(f(d, c, ""));
    } catch {
      /* seção indisponível */
    }
  }
  const pickW = (r: Resposta | undefined, kinds: string[]) =>
    (r?.widgets ?? []).filter((w) => kinds.includes(w.kind)).slice(0, 2);
  const [ev, mk, ab, mt] = parts;
  const ok = (r?: Resposta) => r && r.widgets.length > 0;
  return {
    camada: "ESPECIALISTA",
    confianca: "média",
    uses: { sistema: true, externa: !!mk?.uses.externa, inferencia: true },
    footnote: `Fonte: ${d.fileName} • pedidos de venda (P/F), benchmark, metas`,
    texto: `Painel do conselho — ${clientName(d, c.cli)} e carteira lado a lado: evolução, mercado, concentração (ABC) e meta × realizado.`,
    analise: [ev?.texto, mk?.texto, ab?.texto, mt?.texto].filter(Boolean).join(" "),
    widgets: [
      ...(ok(ev) ? pickW(ev, ["line"]).slice(0, 1) : []),
      ...(ok(mk) ? pickW(mk, ["line", "bar"]).slice(0, 1) : []),
      ...(ok(ab) ? pickW(ab, ["pareto"]) : []),
      ...(ok(mt) ? pickW(mt, ["bar"]).map((w) => ({ ...w, wide: false }) as Widget) : []),
      ...(ok(ev) ? pickW(ev, ["kpi"]) : []),
      ...(ok(ab) ? pickW(ab, ["kpis"]) : []),
    ],
  };
}

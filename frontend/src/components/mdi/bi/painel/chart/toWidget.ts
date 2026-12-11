/**
 * Traduz o resultado (tabela plana) para o `Widget` declarativo que a UI sabe desenhar. A UI só desenha: nenhum
 * cálculo acontece aqui além de empilhar/pivotar o que já veio calculado. Todo gráfico tem a TABELA por trás.
 */
import type { Fmt, Interativo, Series, Tone, Widget } from "../engine/types";
import { classeDoAcumulado } from "../rotinas/calculos";
import { brl, int, pct } from "../engine/format";
import {
  DIMENSOES,
  FILTRO_DA_DIM,
  filtraPorClique,
  MEDIDAS,
  type DimId,
  type MeasureId,
} from "./catalog";
import type { ChartResult, Linha } from "./run";
import { OUTROS } from "./run";
import { separarRotuloProduto } from "./rotulo";

const TONES: Tone[] = ["cyan", "amber", "ok", "orange", "violet"];
/** Plural de cada dimensão, para as frases da "leitura dos números" ("as 3 maiores indústrias"). */
const PLURAL: Partial<Record<DimId, string>> = {
  industria: "indústrias",
  produto: "produtos",
  grupo: "grupos de produto",
  cliente: "clientes",
  vendedor: "vendedores",
  segmento: "áreas de atuação",
  uf: "UFs",
  cidade: "cidades",
};
const itensDe = (d: DimId | undefined) => (d ? PLURAL[d] : undefined);
const round1 = (v: number) => Math.round(v * 10) / 10;

export const formatar = (fmt: Fmt, v: number | string | null | undefined): string => {
  if (v == null || v === "") return "—";
  if (typeof v === "string") return v;
  if (!Number.isFinite(v)) return "—";
  // Negativo com o sinal de menos de verdade (U+2212), igual ao do percentual: "−R$ 8.490,43", não "-R$ 8.490,43".
  if (v < 0 && fmt !== "pct") return "−" + (fmt === "brl" ? brl(-v) : int(-v));
  return fmt === "brl" ? brl(v) : fmt === "pct" ? pct(v) : int(v);
};

const texto = (v: Linha[string]) => (v == null ? "—" : String(v));
const unicos = (linhas: Linha[], id: string) => [...new Set(linhas.map((l) => texto(l[id])))];

export function tituloDe(r: ChartResult): string {
  const { spec } = r;
  const med = spec.measures.map((m) => MEDIDAS[m].rotulo).join(" e ");
  const dims = spec.dims.map((d) => DIMENSOES[d].rotulo.toLowerCase());
  let t = dims.length ? `${med} por ${dims.join(" e ")}` : med;
  if (spec.kind === "pareto") t = `Curva ABC — ${med} por ${dims[0]}`;
  if (spec.comparar) {
    t += " — contra o ano anterior";
    const dp = r.total[`${spec.measures[0]}__dpct`];
    if (typeof dp === "number") t += ` (${pct(dp)})`;
  }
  // O "top N" vale para a 1ª dimensão quando ela é uma categoria (não o tempo).
  const categoria = spec.dims[0] != null && !DIMENSOES[spec.dims[0]].tempo;
  if (categoria && spec.top && r.avisos.some((a) => a.startsWith("Mostrando")))
    t += ` (top ${spec.top})`;
  return t;
}

/** Séries de uma dimensão de "camadas" (2ª dimensão): uma chave por categoria, na ordem em que aparecem. */
function pivotar(r: ChartResult, preencher: 0 | null) {
  const eixo = unicos(r.linhas, "d0");
  const camadas = unicos(r.linhas, "d1");
  const m = r.spec.measures[0]!;
  const series: Series[] = camadas.map((nome, j) => ({
    key: `s${j}`,
    name: nome,
    tone: nome === OUTROS ? "muted" : TONES[j % TONES.length]!,
  }));
  const data = eixo.map((a) => {
    const linha: Record<string, number | string | null> = { label: a };
    camadas.forEach((c, j) => {
      const achada = r.linhas.find((l) => texto(l["d0"]) === a && texto(l["d1"]) === c);
      const v = achada ? achada[m] : null;
      linha[`s${j}`] = typeof v === "number" ? v : preencher;
    });
    return linha;
  });
  return { data, series };
}

/**
 * O clique-para-filtrar de um gráfico de UMA dimensão categórica (indústria, cliente, vendedor, UF): `chaves` por item,
 * na ordem de `linhas`. Item sem ID único não é clicável e o motivo vai escrito (o tooltip o mostra).
 */
export function interativoDe(r: ChartResult): Interativo | undefined {
  const dm = r.spec.dims[0];
  if (r.spec.dims.length !== 1 || dm == null || !filtraPorClique(dm) || !r.ids) return undefined;
  const chaves: Interativo["chaves"] = [];
  const semChave: Record<number, string> = {};
  r.linhas.forEach((l, i) => {
    const id = r.ids![i]?.[0];
    if (id != null) return void chaves.push(id);
    chaves.push(null);
    const rotulo = texto(l["d0"]);
    semChave[i] =
      rotulo === OUTROS
        ? `"${OUTROS}" reúne vários itens: não dá para filtrar por ele.`
        : rotulo === "—"
          ? "Sem cadastro: não há o que filtrar."
          : `"${rotulo}" agrega mais de um cadastro com o mesmo nome: filtre pela lista do cabeçalho.`;
  });
  return chaves.some((c) => c != null)
    ? {
        filtraPor: FILTRO_DA_DIM[dm],
        chaves,
        ...(Object.keys(semChave).length ? { semChave } : {}),
      }
    : undefined;
}

/**
 * Produto na tabela: o CÓDIGO é o identificador (o nome se repete), então vira coluna própria antes do nome (e a
 * indústria, quando o rótulo a traz). Só apresentação: o rótulo continua o mesmo no dado.
 */
function partesDoProduto(rotulo: string): [string, string, string] {
  if (rotulo === OUTROS || rotulo === "—") return ["", rotulo, ""];
  const p = separarRotuloProduto(rotulo);
  return [p.codigo, p.nome || p.codigo, p.industria];
}

function paraTabela(r: ChartResult): Widget {
  const ehProduto = (c: ChartResult["colunas"][number]) =>
    c.papel === "dim" && r.spec.dims[Number(c.id.slice(1))] === "produto";
  const comInd = r.linhas.some((l) =>
    r.colunas.some((c) => ehProduto(c) && partesDoProduto(texto(l[c.id]))[2] !== ""),
  );
  const cols = r.colunas.flatMap((c) =>
    ehProduto(c)
      ? [
          { label: "Código", num: false },
          { label: c.rotulo, num: false },
          ...(comInd ? [{ label: "Indústria", num: false }] : []),
        ]
      : [{ label: c.rotulo, num: c.papel === "medida" }],
  );
  const rows = r.linhas.map((l) =>
    r.colunas.flatMap((c) => {
      if (c.papel !== "dim") return [formatar(c.fmt, l[c.id] as number | null)];
      if (!ehProduto(c)) return [texto(l[c.id])];
      const [cod, nome, ind] = partesDoProduto(texto(l[c.id]));
      return comInd ? [cod, nome, ind] : [cod, nome];
    }),
  );
  const temDims = r.spec.dims.length > 0;
  const totalLinha = r.colunas.flatMap((c, i) => {
    if (c.papel === "dim") {
      const vazios = ehProduto(c) ? (comInd ? 3 : 2) : 1;
      return Array.from({ length: vazios }, (_, k) => (i === 0 && k === 0 ? "TOTAL" : ""));
    }
    return [formatar(c.fmt, r.total[c.anterior ? c.id : (c.medida as MeasureId)] ?? null)];
  });
  return {
    kind: "table",
    title: `Dados — ${tituloDe(r)}`,
    cols,
    rows,
    ...(temDims && r.linhas.length ? { total: totalLinha } : {}),
    footnote: [...r.avisos, r.fonte].join(" "),
    wide: true,
  };
}

function paraGrafico(r: ChartResult): Widget {
  const { spec } = r;
  const title = tituloDe(r);
  const m0 = spec.measures[0]!;
  const fmt = MEDIDAS[m0].fmt;
  const nDim = spec.dims.length;
  switch (spec.kind) {
    case "line":
    case "bar": {
      const tipoLinha = spec.kind === "line";
      let data: Array<Record<string, number | string | null>>;
      let series: Series[];
      if (nDim === 2) {
        ({ data, series } = pivotar(r, tipoLinha ? null : 0));
      } else {
        series = spec.measures.map((m, i) => ({
          key: m,
          name: MEDIDAS[m].rotulo,
          tone: TONES[i]!,
        }));
        if (spec.comparar)
          series.push({
            key: `${m0}__ant`,
            name: `${MEDIDAS[m0].rotulo} · ano anterior`,
            tone: "muted",
            dashed: true,
          });
        data = r.linhas.map((l) => {
          const p: Record<string, number | string | null> = { label: texto(l["d0"]) };
          for (const s of series) {
            const v = l[s.key];
            p[s.key] = typeof v === "number" ? v : tipoLinha ? null : 0;
          }
          return p;
        });
      }
      // Série no tempo de UMA medida: a UI mostra piso/teto (e total/média só se a medida soma).
      const passo =
        nDim === 1 && spec.measures.length === 1 && DIMENSOES[spec.dims[0]!].tempo
          ? ({ mes: "mês", trimestre: "trimestre", ano: "ano" } as const)[
              spec.dims[0] as "mes" | "trimestre" | "ano"
            ]
          : undefined;
      return tipoLinha
        ? {
            kind: "line",
            title,
            data,
            series,
            fmt,
            area: series.length === 1,
            ...(passo
              ? {
                  passo,
                  aditiva: MEDIDAS[m0].aditiva,
                  ...(MEDIDAS[m0].aditiva && r.total[m0] != null
                    ? { totalRecorte: r.total[m0] as number }
                    : {}),
                }
              : {}),
          }
        : {
            kind: "bar",
            title,
            data: data as Array<Record<string, number | string>>,
            series,
            fmt,
            wide: data.length > 8,
            ...(nDim === 1 && interativoDe(r) ? { interativo: interativoDe(r)! } : {}),
          };
    }
    case "hbar":
      return {
        kind: "bar",
        title,
        data: r.linhas.map((l) => ({ label: texto(l["d0"]), [m0]: (l[m0] as number) ?? 0 })),
        series: [{ key: m0, name: MEDIDAS[m0].rotulo, tone: "cyan" }],
        fmt,
        horizontal: true,
        // Sem "% do total" quando a medida não soma (ticket, clientes/produtos distintos, pedidos).
        aditiva: MEDIDAS[m0].aditiva,
        // O total só vira base de "participação" quando a medida soma (o ticket do recorte não é a soma das linhas).
        ...(MEDIDAS[m0].aditiva && r.total[m0] != null ? { total: r.total[m0] as number } : {}),
        ...(itensDe(spec.dims[0]) ? { itens: itensDe(spec.dims[0])! } : {}),
        ...(interativoDe(r) ? { interativo: interativoDe(r)! } : {}),
      };
    case "stacked": {
      const { data, series } = pivotar(r, 0);
      return {
        kind: "bar",
        title,
        data: data as Array<Record<string, number | string>>,
        series,
        fmt,
        stacked: true,
        wide: data.length > 8,
      };
    }
    case "donut":
      return {
        kind: "donut",
        title,
        data: r.linhas.map((l) => ({ name: texto(l["d0"]), value: (l[m0] as number) ?? 0 })),
        fmt,
        ...(itensDe(spec.dims[0]) ? { itens: itensDe(spec.dims[0])! } : {}),
        ...(interativoDe(r) ? { interativo: interativoDe(r)! } : {}),
      };
    case "pareto": {
      const totalGeral = r.total[m0] ?? 0;
      let acumulado = 0;
      const data = r.linhas.map((l) => {
        const valor = (l[m0] as number) ?? 0;
        const antes = totalGeral ? (acumulado / totalGeral) * 100 : 0;
        acumulado += valor;
        const cls = classeDoAcumulado(antes);
        return {
          name: texto(l["d0"]),
          value: valor,
          cum: round1(totalGeral ? (acumulado / totalGeral) * 100 : 0),
          cls,
        };
      });
      return {
        kind: "pareto",
        title,
        data,
        fmt,
        total: totalGeral,
        ...(itensDe(spec.dims[0]) ? { itens: itensDe(spec.dims[0])! } : {}),
        ...(interativoDe(r) ? { interativo: interativoDe(r)! } : {}),
      };
    }
    case "heatmap": {
      const rows = unicos(r.linhas, "d0");
      const cols = unicos(r.linhas, "d1");
      const values = rows.map((a) =>
        cols.map((c) => {
          const achada = r.linhas.find((l) => texto(l["d0"]) === a && texto(l["d1"]) === c);
          const v = achada ? achada[m0] : 0;
          return typeof v === "number" ? v : 0;
        }),
      );
      return { kind: "heatmap", title, rows, cols, values, wide: cols.length > 8 };
    }
    case "scatter": {
      const m1 = spec.measures[1]!;
      return {
        kind: "scatter",
        title: `${MEDIDAS[m1].rotulo} × ${MEDIDAS[m0].rotulo} por ${DIMENSOES[spec.dims[0]!].rotulo.toLowerCase()}`,
        data: r.linhas
          .filter((l) => typeof l[m0] === "number" && typeof l[m1] === "number")
          .map((l) => ({ name: texto(l["d0"]), x: l[m0] as number, y: l[m1] as number })),
        xLabel: MEDIDAS[m0].rotulo,
        yLabel: MEDIDAS[m1].rotulo,
      };
    }
    case "kpi": {
      if (spec.measures.length === 1)
        return {
          kind: "kpi",
          title: MEDIDAS[m0].rotulo,
          value: formatar(fmt, r.total[m0] ?? null),
        };
      return {
        kind: "kpis",
        title,
        items: spec.measures.map((m, i) => ({
          label: MEDIDAS[m].rotulo,
          value: formatar(MEDIDAS[m].fmt, r.total[m] ?? null),
          tone: TONES[i % TONES.length]!,
        })),
      };
    }
    case "table":
      return paraTabela(r);
  }
}

export interface WidgetsDoGrafico {
  grafico: Widget;
  tabela: Widget;
}
export function paraWidgets(r: ChartResult): WidgetsDoGrafico {
  return { grafico: paraGrafico(r), tabela: paraTabela(r) };
}

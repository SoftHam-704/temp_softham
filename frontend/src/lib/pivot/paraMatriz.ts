/**
 * `paraMatriz` — a MESMA tabela que a grade mostra, em forma de matriz (cabeçalhos + linhas), para exportar.
 *
 * Função PURA: sem React, sem exceljs, sem relógio. O Excel é só um desenhista desta matriz; o que decide se
 * "o arquivo é idêntico à tela" é esta função, por isso é ela que tem teste. Regras espelhadas da `PivotGrid`:
 *   · linhas = `visiveis(resultado.linhas, colapsados)` (o colapso vale), total geral por último;
 *   · colunas = os cabeçalhos que NÃO são subtotal (folhas, depois o Total), cada um × as medidas pedidas;
 *   · cabeçalho com um nível por dimensão de coluna (+ uma linha de medidas se houver mais de uma);
 *   · célula inexistente = `null` (VAZIO no Excel, jamais 0).
 */
import { visiveis, idDoCaminho } from "./pivotize";
import type {
  Cabecalho,
  ColunaExtra,
  DefMedida,
  FormatoMedida,
  ResultadoPivot,
  TipoCabecalho,
} from "./tipos";

export type ValorMatriz = number | string | null;

export interface ColunaMatriz {
  medida: string;
  rotulo: string;
  formato: FormatoMedida;
  /** `true` na(s) coluna(s) do Total geral. */
  total: boolean;
}

export interface LinhaMatriz {
  id: string;
  tipo: TipoCabecalho;
  nivel: number;
  rotulo: string;
  /** Um valor por `colunas[i]`. */
  valores: ValorMatriz[];
  /** Texto das colunas derivadas (ABC, Δ), uma por `Matriz.nExtras`; `null` = vazio. */
  extras: Array<string | null>;
}

export interface Mesclagem {
  /** Índices 0-based na matriz de CABEÇALHO (coluna 0 = a dos rótulos das linhas). */
  l0: number;
  c0: number;
  l1: number;
  c1: number;
}

export interface Matriz {
  /** Linhas de cabeçalho, cada uma com `1 + colunas.length` textos. */
  cabecalhos: string[][];
  mesclagens: Mesclagem[];
  colunas: ColunaMatriz[];
  linhas: LinhaMatriz[];
  /** Colunas derivadas entre o rótulo e as medidas (0 = nenhuma). Os cabeçalhos/mesclagens já as incluem. */
  nExtras: number;
}

export interface EntradaMatriz {
  resultado: ResultadoPivot;
  spec: { linhas: string[]; colunas: string[]; medidas: string[] };
  defs: Record<string, DefMedida>;
  colapsados: ReadonlySet<string>;
  rotuloDim?: (dimId: string) => string;
  /** Colunas derivadas que a grade mostra: o Excel leva as MESMAS (idêntico à tela). */
  extras?: ColunaExtra[];
  /**
   * Peças (`qtd`) com FRAÇÃO só nas linhas em que a grade também mostra fração (a linha de um produto): aí o número vai com
   * até 3 casas; nas demais, inteiro — como na tela (E3b). Sem isto, a medida segue o formato dela.
   */
  fracaoNaLinha?: (linha: Cabecalho) => boolean;
}

/** Valor da matriz: número como NÚMERO, data como "AAAA-MM-DD", ausente/ilegível como `null`. */
export function valorDaCelula(
  v: number | string | null | undefined,
  f: FormatoMedida,
): ValorMatriz {
  if (v === null || v === undefined || v === "") return null;
  if (f === "data") {
    const m = /^(\d{4}-\d{2}-\d{2})/.exec(String(v));
    return m ? m[1] : null;
  }
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : null;
}

/** Peças na linha: inteiro (arredondado como a grade, metade para longe do zero) ou, onde a fração vale, até 3 casas. */
export function pecasNaLinha(v: number, comFracao: boolean): number {
  if (comFracao) return Math.round(v * 1000) / 1000;
  return Math.sign(v) * Math.round(Math.abs(v));
}

export function paraMatriz({
  resultado,
  spec,
  defs,
  colapsados,
  rotuloDim,
  extras = [],
  fracaoNaLinha,
}: EntradaMatriz): Matriz {
  const C = spec.colunas.length;
  const multiMedida = spec.medidas.length > 1;
  const niveis = Math.max(C, 1);

  /* ── colunas (mesma ordem da grade: folhas, depois o Total) ── */
  const cabsCol = resultado.colunas.filter((c) => c.tipo !== "subtotal");
  const colunas: ColunaMatriz[] = [];
  const cabDaColuna: Cabecalho[] = [];
  for (const cab of cabsCol) {
    for (const id of spec.medidas) {
      const def = defs[id];
      colunas.push({
        medida: id,
        rotulo: def.rotulo,
        formato: def.formato,
        total: cab.tipo === "total",
      });
      cabDaColuna.push(cab);
    }
  }

  /* ── cabeçalhos ── */
  const rotuloPorId = new Map(resultado.colunas.map((c) => [c.id, c.rotulo]));
  const corner = spec.linhas.map((d) => (rotuloDim ? rotuloDim(d) : d)).join(" › ") || "Linhas";
  const nLinhasCab = niveis + (multiMedida ? 1 : 0);
  const cabecalhos: string[][] = Array.from({ length: nLinhasCab }, () =>
    new Array<string>(1 + colunas.length).fill(""),
  );
  const mesclagens: Mesclagem[] = [];
  cabecalhos[0][0] = corner;
  if (nLinhasCab > 1) mesclagens.push({ l0: 0, c0: 0, l1: nLinhasCab - 1, c1: 0 });

  colunas.forEach((col, i) => {
    const cab = cabDaColuna[i];
    const j = i + 1;
    if (cab.tipo === "total") {
      cabecalhos[0][j] = "Total";
    } else {
      for (let n = 1; n <= niveis; n++) {
        if (n > cab.caminho.length) continue;
        const id = n === cab.caminho.length ? cab.id : idDoCaminho(cab.caminho.slice(0, n));
        cabecalhos[n - 1][j] = rotuloPorId.get(id) ?? String(cab.caminho[n - 1] ?? "(vazio)");
      }
    }
    if (multiMedida) cabecalhos[niveis][j] = col.rotulo;
  });

  /* Mesclagens: por nível, colunas FOLHA consecutivas com o mesmo prefixo de caminho. */
  const ehTotal = (i: number) => cabDaColuna[i].tipo === "total";
  const chavePrefixo = (i: number, n: number) => idDoCaminho(cabDaColuna[i].caminho.slice(0, n));
  for (let n = 1; n <= niveis; n++) {
    let ini = 0;
    for (let i = 1; i <= colunas.length; i++) {
      const fecha =
        i === colunas.length ||
        ehTotal(i) !== ehTotal(ini) ||
        (!ehTotal(i) && chavePrefixo(i, n) !== chavePrefixo(ini, n));
      if (!fecha) continue;
      if (i - ini > 1 && !ehTotal(ini))
        mesclagens.push({ l0: n - 1, c0: ini + 1, l1: n - 1, c1: i });
      ini = i;
    }
  }
  /* O bloco do Total ocupa todos os níveis de cabeçalho de dimensão (e todas as suas medidas). */
  const iTotal = colunas.findIndex((_, i) => ehTotal(i));
  if (iTotal >= 0) {
    const larg = colunas.length - iTotal;
    if (niveis > 1 || larg > 1)
      mesclagens.push({ l0: 0, c0: iTotal + 1, l1: niveis - 1, c1: iTotal + larg });
  }

  /* ── linhas ── */
  const linhas: LinhaMatriz[] = visiveis(resultado.linhas, colapsados).map((l) => ({
    id: l.id,
    tipo: l.tipo,
    nivel: l.nivel,
    rotulo: l.rotulo,
    valores: colunas.map((col, i) => {
      const v = valorDaCelula(resultado.celula(l.id, cabDaColuna[i].id)?.[col.medida], col.formato);
      return fracaoNaLinha && col.medida === "qtd" && typeof v === "number"
        ? pecasNaLinha(v, fracaoNaLinha(l))
        : v;
    }),
    extras: extras.map((e) => e.valores.get(l.id) ?? null),
  }));

  /* ── colunas derivadas: entram logo depois do rótulo, como na grade ── */
  const nE = extras.length;
  if (nE === 0) return { cabecalhos, mesclagens, colunas, linhas, nExtras: 0 };
  const cabComExtras = cabecalhos.map((row, r) => [
    row[0],
    ...extras.map((e) => (r === 0 ? e.rotulo : "")),
    ...row.slice(1),
  ]);
  const mescComExtras = mesclagens.map((m) =>
    m.c0 === 0 ? m : { ...m, c0: m.c0 + nE, c1: m.c1 + nE },
  );
  if (nLinhasCab > 1)
    extras.forEach((_, i) =>
      mescComExtras.push({ l0: 0, c0: 1 + i, l1: nLinhasCab - 1, c1: 1 + i }),
    );
  return {
    cabecalhos: cabComExtras,
    mesclagens: mescComExtras,
    colunas,
    linhas,
    nExtras: nE,
  };
}

/* ── nome do arquivo ───────────────────────────────────────────────────── */
const limpa = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^A-Za-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "");

export function nomeDoArquivo(
  spec: { linhas: string[]; colunas: string[] },
  filtros: { dataIni?: string; dataFim?: string; ufs?: string[]; nIndustrias?: number },
  hoje: string,
): string {
  const eixo = (ids: string[]) => limpa(ids.join("-")) || "total";
  const partes = [
    "mapa-de-vendas",
    `${eixo(spec.linhas)}-x-${eixo(spec.colunas)}`,
    `${filtros.dataIni || "inicio"}_a_${filtros.dataFim || hoje}`,
  ];
  if (filtros.ufs?.length) partes.push(`uf-${filtros.ufs.map(limpa).join("-")}`);
  if (filtros.nIndustrias) partes.push(`${filtros.nIndustrias}-industrias`);
  return `${partes.join("_")}.xlsx`;
}

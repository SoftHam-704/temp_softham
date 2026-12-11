/**
 * Porta de entrada do `executarGrafico`: o navegador manda uma `ChartSpec` e aqui ela é RECONSTRUÍDA campo a campo,
 * só com o que o catálogo conhece e dentro de limites. Qualquer coisa fora disso é recusada — nada passa "de carona".
 * (Validar a combinação em si — tipo × dimensões × medidas — é `validar`, em `spec.ts`.)
 */
import {
  DIMENSOES,
  MEDIDAS,
  ROTULO_TIPO,
  type ChartKind,
  type DimId,
  type MeasureId,
} from "./catalog";
import type { ChartSpec, Filtros } from "./spec";

export const LIMITES = {
  dims: 2,
  /** Indicadores e tabela mostram até 4 medidas (o limite do catálogo). */
  medidas: 4,
  itensPorLista: 200,
  tamanhoDoTexto: 100,
  top: 200,
  /** Meses desde o ano 0: com folga para qualquer data real. */
  mesMaximo: 12 * 3000,
} as const;

const tem = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);
const ehObjeto = (x: unknown): x is Record<string, unknown> =>
  typeof x === "object" && x !== null && !Array.isArray(x);

function lista<T>(x: unknown, nome: string, max: number, item: (v: unknown) => T): T[] {
  if (!Array.isArray(x) || x.length > max) throw new Error(`${nome}: lista inválida`);
  return x.map(item);
}
const texto = (nome: string) => (v: unknown) => {
  if (typeof v !== "string" || v.length > LIMITES.tamanhoDoTexto || v.length === 0)
    throw new Error(`${nome}: texto inválido`);
  return v;
};
const inteiro = (nome: string, min: number, max: number) => (v: unknown) => {
  if (typeof v !== "number" || !Number.isInteger(v) || v < min || v > max)
    throw new Error(`${nome}: número inválido`);
  return v;
};

export function lerSpec(entrada: unknown): ChartSpec {
  if (!ehObjeto(entrada)) throw new Error("Pedido inválido.");
  const kind = entrada["kind"];
  if (typeof kind !== "string" || !tem(ROTULO_TIPO, kind)) throw new Error("Tipo inválido.");
  const dims = lista(entrada["dims"], "dimensões", LIMITES.dims, (v) => {
    if (typeof v !== "string" || !tem(DIMENSOES, v)) throw new Error("Dimensão inválida.");
    return v as DimId;
  });
  const medidas = lista(entrada["measures"], "medidas", LIMITES.medidas, (v) => {
    if (typeof v !== "string" || !tem(MEDIDAS, v)) throw new Error("Medida inválida.");
    return v as MeasureId;
  });
  const f = entrada["filtros"] ?? {};
  if (!ehObjeto(f)) throw new Error("Filtros inválidos.");
  const filtros: Filtros = {};
  const mes = inteiro("período", 0, LIMITES.mesMaximo);
  if (f["de"] != null) filtros.de = mes(f["de"]);
  if (f["ate"] != null) filtros.ate = mes(f["ate"]);
  const textos = (k: "industria" | "uf" | "vendedor") => {
    if (f[k] != null) {
      const l = lista(f[k], k, LIMITES.itensPorLista, texto(k));
      if (l.length) filtros[k] = l;
    }
  };
  textos("industria");
  textos("uf");
  textos("vendedor");
  if (f["cliente"] != null) {
    const l = lista(
      f["cliente"],
      "cliente",
      LIMITES.itensPorLista,
      inteiro("cliente", 0, 2 ** 31 - 1),
    );
    if (l.length) filtros.cliente = l;
  }
  const spec: ChartSpec = { kind: kind as ChartKind, dims, measures: medidas, filtros };
  if (entrada["top"] != null) spec.top = inteiro("top", 1, LIMITES.top)(entrada["top"]);
  if (entrada["comparar"] != null) {
    if (entrada["comparar"] !== "ano_anterior") throw new Error("Comparação inválida.");
    spec.comparar = "ano_anterior";
  }
  return spec;
}

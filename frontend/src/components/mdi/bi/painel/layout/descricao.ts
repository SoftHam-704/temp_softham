/**
 * Descrição em português simples do que um gráfico livre mostra ("Faturamento por mês, de Nov/2025 a Out/2026."). Fica no
 * rodapé do construtor no lugar da linha de consulta que o motor escreve para conferência, e nunca cita nome técnico.
 * PURA: só lê a especificação e o catálogo de rótulos.
 */
import { monthLabel } from "../engine/format";
import { DIMENSOES, MEDIDAS } from "../chart/catalog";
import type { ChartSpec } from "../chart/spec";

/** Minúscula na primeira letra, exceto sigla ("UF" continua "UF"). */
const minuscula = (t: string) =>
  /^[A-ZÀ-Ý][a-zà-ÿ]/.test(t) ? t[0]!.toLowerCase() + t.slice(1) : t;

const lista = (itens: string[]) =>
  itens.length <= 1
    ? (itens[0] ?? "")
    : `${itens.slice(0, -1).join(", ")} e ${itens[itens.length - 1]}`;

const maiuscula = (t: string) => (t ? t[0]!.toUpperCase() + t.slice(1) : t);

export interface ApoioDaDescricao {
  /** Último mês com dado: com ele, "de X a Y" que termina nele vira "últimos N meses". */
  ultimo?: number;
  /** Nome do cliente filtrado (o filtro guarda só o código). Sem ele a frase diz "do cliente escolhido". */
  nomeCliente?: string;
}

/** O período em palavras: um mês, "últimos N meses" (terminando no último mês com dado) ou "de X a Y". */
export function descreverPeriodo(
  de: number | undefined,
  ate: number | undefined,
  ultimo?: number,
): string {
  if (de == null || ate == null) return "";
  if (de === ate) return `em ${monthLabel(de)}`;
  const n = ate - de + 1;
  if (ultimo != null && ate === ultimo && n > 1) return `nos últimos ${n} meses`;
  return `de ${monthLabel(de)} a ${monthLabel(ate)}`;
}

/** "Faturamento por mês, de Nov/2025 a Out/2026, só da indústria X, comparado com o mesmo período do ano anterior." */
export function descreverGrafico(spec: ChartSpec, apoio: ApoioDaDescricao = {}): string {
  const medidas = spec.measures.map((m) => minuscula(MEDIDAS[m].rotulo));
  const dims = spec.dims.map((d) => minuscula(DIMENSOES[d].rotulo));
  let nucleo = lista(medidas);
  if (spec.kind === "scatter" && medidas.length === 2)
    nucleo = `${medidas[0]} contra ${medidas[1]}`;
  if (dims.length) nucleo += ` por ${lista(dims)}`;
  const partes = [maiuscula(nucleo)];
  const periodo = descreverPeriodo(spec.filtros.de, spec.filtros.ate, apoio.ultimo);
  if (periodo) partes.push(periodo);
  if (spec.top != null) partes.push(`só os ${spec.top} maiores`);
  const ind = spec.filtros.industria?.[0];
  if (ind) partes.push(`só da indústria ${ind}`);
  if (spec.filtros.cliente?.length)
    partes.push(`só do cliente ${apoio.nomeCliente ?? "escolhido"}`);
  if (spec.comparar === "ano_anterior")
    partes.push("comparado com o mesmo período do ano anterior");
  return `${partes.join(", ")}.`;
}

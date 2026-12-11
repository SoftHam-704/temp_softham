/**
 * Porta de entrada do filtro global (servidor): o navegador manda um objeto e aqui ele é RECONSTRUÍDO campo a campo,
 * no molde de `lerSpec`. Resultado = forma canônica (ordenado, sem duplicados, sem lista vazia). Chave desconhecida
 * recusa o pedido inteiro — nada passa "de carona".
 */
import { LIMITES } from "../chart/entrada";
import { CHAVES_DE_LINHA, LINHAS } from "./linhas";
import { CHAVES_DO_FILTRO, type FiltroGlobal } from "./tipos";

export const MAX_ANOS = 2;
export const UF_VALIDA = /^[A-Z]{2}$/;
const INT_MAX = 2 ** 31 - 1;

/** Anos que existem no banco (min/max do contexto). Quando fornecido, ano fora do intervalo é recusado. */
export interface AnosDoContexto {
  min: number;
  max: number;
}

const tem = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);
const ehObjeto = (x: unknown): x is Record<string, unknown> =>
  typeof x === "object" && x !== null && !Array.isArray(x);

function lista<T>(x: unknown, nome: string, max: number, item: (v: unknown) => T): T[] {
  if (!Array.isArray(x) || x.length > max) throw new Error(`${nome}: lista inválida`);
  return x.map(item);
}
const inteiro = (nome: string, min: number, max: number) => (v: unknown) => {
  if (typeof v !== "number" || !Number.isInteger(v) || v < min || v > max)
    throw new Error(`${nome}: número inválido`);
  return v;
};
const unicosOrdenados = <T extends number | string>(l: T[]): T[] =>
  [...new Set(l)].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));

export function lerFiltroGlobal(entrada: unknown, anosDoContexto?: AnosDoContexto): FiltroGlobal {
  if (entrada == null) return {};
  if (!ehObjeto(entrada)) throw new Error("Filtro inválido.");
  for (const k of Object.keys(entrada))
    if (!(CHAVES_DO_FILTRO as readonly string[]).includes(k))
      throw new Error("Filtro inválido: campo desconhecido.");
  const f: FiltroGlobal = {};
  const ids = (k: "industria" | "cliente" | "vendedor") => {
    if (!tem(entrada, k) || entrada[k] == null) return;
    const l = unicosOrdenados(lista(entrada[k], k, LIMITES.itensPorLista, inteiro(k, 0, INT_MAX)));
    if (l.length) f[k] = l;
  };
  if (tem(entrada, "anos") && entrada["anos"] != null) {
    const min = anosDoContexto?.min ?? 0;
    const max = anosDoContexto?.max ?? INT_MAX;
    const l = unicosOrdenados(lista(entrada["anos"], "anos", MAX_ANOS, inteiro("anos", min, max)));
    if (l.length) f.anos = l;
  }
  if (tem(entrada, "meses") && entrada["meses"] != null) {
    const l = unicosOrdenados(lista(entrada["meses"], "meses", 12, inteiro("meses", 1, 12)));
    if (l.length) f.meses = l;
  }
  ids("industria");
  ids("cliente");
  ids("vendedor");
  if (tem(entrada, "uf") && entrada["uf"] != null) {
    const l = unicosOrdenados(
      lista(entrada["uf"], "uf", LIMITES.itensPorLista, (v) => {
        if (typeof v !== "string" || !UF_VALIDA.test(v)) throw new Error("uf: texto inválido");
        return v;
      }),
    );
    if (l.length) f.uf = l;
  }
  if (tem(entrada, "rede") && entrada["rede"] != null) {
    const l = unicosOrdenados(
      lista(entrada["rede"], "rede", LIMITES.itensPorLista, (v) => {
        if (typeof v !== "string" || v.length === 0 || v.length > LIMITES.tamanhoDoTexto)
          throw new Error("rede: texto inválido");
        return v;
      }),
    );
    if (l.length) f.rede = l;
  }
  // Linha de produto: só as chaves da lista branca (qualquer outra recusa o pedido inteiro).
  if (tem(entrada, "linha") && entrada["linha"] != null) {
    const l = unicosOrdenados(
      lista(entrada["linha"], "linha", LINHAS.length, (v) => {
        if (typeof v !== "string" || !CHAVES_DE_LINHA.includes(v))
          throw new Error("linha: chave inválida");
        return v;
      }),
    );
    if (l.length) f.linha = l;
  }
  return f;
}

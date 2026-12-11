/**
 * O filtro global na URL — PURO. Chaves curtas (a, m, ind, cli, ven, uf, rede, lin), todas listas. Nada persiste fora da
 * URL (nem localStorage). Na leitura NUNCA lança: o que não passa em `lerFiltroGlobal` é descartado campo a campo,
 * então um link velho ou editado à mão abre a tela sem filtro em vez de quebrar.
 */
import { lerFiltroGlobal } from "../../filtros/entrada";
import { CHAVES_DO_FILTRO, type FiltroGlobal } from "../../filtros/tipos";

export const CHAVE_NA_URL: Record<keyof FiltroGlobal, string> = {
  anos: "a",
  meses: "m",
  industria: "ind",
  cliente: "cli",
  vendedor: "ven",
  uf: "uf",
  rede: "rede",
  linha: "lin",
};

export type BuscaDoFiltro = Partial<Record<(typeof CHAVE_NA_URL)[keyof FiltroGlobal], unknown[]>>;

/** Forma canônica; entrada inválida vira "sem filtro" naquele campo. */
export function canonico(f: unknown): FiltroGlobal {
  try {
    return lerFiltroGlobal(f);
  } catch {
    const out: FiltroGlobal = {};
    if (typeof f !== "object" || f === null) return out;
    for (const k of CHAVES_DO_FILTRO) {
      try {
        const so = lerFiltroGlobal({ [k]: (f as Record<string, unknown>)[k] });
        if (so[k]) (out as Record<string, unknown>)[k] = so[k];
      } catch {
        /* campo inválido: fica de fora */
      }
    }
    return out;
  }
}

/** `validateSearch` da rota: devolve só as chaves do filtro, já válidas (arrays; o resto da URL é descartado). */
export function validarBusca(busca: Record<string, unknown>): BuscaDoFiltro {
  const bruto: Record<string, unknown> = {};
  for (const k of CHAVES_DO_FILTRO) {
    const v = busca[CHAVE_NA_URL[k]];
    // Um valor solto (?ind=5) vale como lista de um.
    if (v !== undefined && v !== null) bruto[k] = Array.isArray(v) ? v : [v];
  }
  return buscaDoFiltro(canonico(bruto));
}

export function filtroDaBusca(busca: Record<string, unknown>): FiltroGlobal {
  const bruto: Record<string, unknown> = {};
  for (const k of CHAVES_DO_FILTRO) bruto[k] = busca[CHAVE_NA_URL[k]];
  return canonico(bruto);
}

/** Filtro → chaves da URL. Campo vazio vira `undefined` (o roteador não escreve a chave). */
export function buscaDoFiltro(f: FiltroGlobal): BuscaDoFiltro {
  const out: Record<string, unknown[]> = {};
  for (const k of CHAVES_DO_FILTRO) {
    const v = f[k];
    if (v?.length) out[CHAVE_NA_URL[k]] = [...v];
  }
  return out as BuscaDoFiltro;
}

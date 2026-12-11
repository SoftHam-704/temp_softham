/**
 * Filtro global → `ChartSpec` — PURO. Dimensões entram como E (interseção com o que a spec já tinha); o período
 * EXPLÍCITO da spec vence o do filtro e isso fica declarado em `aplicacao` (prova negativa: o cartão diz o que aplicou
 * e o que ignorou). O período do filtro é a envoltória do recorte, mais os meses residuais quando há buracos.
 */
import type { RecorteGlobal } from "../rotinas/periodo";
import type { ChartSpec, Filtros } from "../chart/spec";
import type { FiltroGlobal } from "./tipos";

export interface AplicacaoDoFiltro {
  /** Campos do filtro global que chegaram ao SQL/memória. */
  aplicados: string[];
  /** Campos do filtro global ignorados, com o motivo. */
  ignorados: Array<{ campo: string; motivo: string }>;
  /** Quem definiu o período: a spec (vence), o filtro ou nenhum. */
  periodo: "spec" | "filtro" | "nenhum";
  /** Campos cuja interseção com a spec ficou vazia (nada casa). */
  semIntersecao: string[];
  /** O recorte não tem nenhum dia antes do "dados até". */
  vazio: boolean;
}

/** Interseção; vazia devolve null (o chamador põe um valor que não casa com nada). */
function cruzar<T>(a: T[] | undefined, b: T[] | undefined): T[] | null | undefined {
  if (!b?.length) return a;
  if (a === undefined) return b;
  const s = new Set(b);
  const r = a.filter((x) => s.has(x));
  return r.length ? r : null;
}

export function aplicarFiltroGlobal(
  spec: ChartSpec,
  g: FiltroGlobal,
  recorte: RecorteGlobal,
): { spec: ChartSpec; aplicacao: AplicacaoDoFiltro } {
  const f: Filtros = { ...spec.filtros };
  const ap: AplicacaoDoFiltro = {
    aplicados: [],
    ignorados: [],
    periodo: "nenhum",
    semIntersecao: [],
    vazio: recorte.vazio,
  };

  // Dimensões: E. Interseção vazia → valor impossível (ids ≥ 0; "??" não é UF), declarada em `semIntersecao`.
  const dim = <K extends "industriaId" | "vendedorId" | "cliente" | "uf" | "rede" | "linha">(
    campo: string,
    chave: K,
    valor: Filtros[K],
    impossivel: NonNullable<Filtros[K]>,
  ) => {
    if (!valor?.length) return;
    const r = cruzar(f[chave] as unknown[] | undefined, valor as unknown[]);
    ap.aplicados.push(campo);
    if (r === null) {
      f[chave] = impossivel;
      ap.semIntersecao.push(campo);
    } else f[chave] = r as Filtros[K];
  };
  dim("industria", "industriaId", g.industria, [-1]);
  dim("cliente", "cliente", g.cliente, [-1]);
  dim("vendedor", "vendedorId", g.vendedor, [-1]);
  dim("uf", "uf", g.uf, ["??"]);
  dim("rede", "rede", g.rede, ["\u0000"]);
  // Linha: interseção vazia = lista vazia, que no `onde()` não casa nada.
  dim("linha", "linha", g.linha, []);

  // Período: o explícito da spec vence.
  const querPeriodo = !!g.anos?.length || !!g.meses?.length;
  if (spec.filtros.de != null || spec.filtros.ate != null) {
    ap.periodo = "spec";
    if (querPeriodo)
      for (const c of ["anos", "meses"] as const)
        if (g[c]?.length)
          ap.ignorados.push({ campo: c, motivo: "o período da própria spec prevalece" });
  } else if (querPeriodo && recorte.envoltoria) {
    f.de = recorte.envoltoria.de;
    f.ate = recorte.envoltoria.ate;
    if (recorte.mesesResiduais) f.meses = recorte.mesesResiduais;
    ap.periodo = "filtro";
    if (g.anos?.length) ap.aplicados.push("anos");
    if (g.meses?.length) ap.aplicados.push("meses");
  } else if (querPeriodo) {
    ap.ignorados.push({
      campo: "periodo",
      motivo: "recorte sem nenhum dia antes do dados até (o chamador deve tratar como vazio)",
    });
  }
  return { spec: { ...spec, filtros: f }, aplicacao: ap };
}

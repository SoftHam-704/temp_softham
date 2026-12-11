import { lerFiltroGlobal } from "../filtros/entrada";
import { CHAVES_DO_FILTRO, type FiltroGlobal } from "../filtros/tipos";
import { METRICA_PADRAO, ORDEM_DAS_ABAS, ehMetrica, type Metrica, type RotinaId } from "./tipos";

const IDS = new Set<string>(ORDEM_DAS_ABAS);

/** Valida o pedido do navegador: só os 8 ids conhecidos (lista fechada); qualquer outra coisa é recusada. */
export function lerIdDaRotina(x: unknown): RotinaId {
  const id = (x as { id?: unknown } | null | undefined)?.id;
  if (typeof id !== "string" || !IDS.has(id)) throw new Error("rotina inválida");
  return id as RotinaId;
}

/**
 * Anos plausíveis do banco. O contexto real (min/max da view) é assunto das opções do filtro; aqui só se recusa o
 * absurdo, para o recorte nunca nascer de um ano que não existe.
 */
export const ANOS_PLAUSIVEIS = { min: 1990, max: 2100 };

/** O filtro global que veio junto do pedido (ausente = sem filtro). Reconstruído campo a campo por `lerFiltroGlobal`. */
export function lerFiltroDoPedido(x: unknown): FiltroGlobal {
  const f = (x as { filtro?: unknown } | null | undefined)?.filtro;
  return lerFiltroGlobal(f, ANOS_PLAUSIVEIS);
}

/** A métrica do pedido (lista fechada). Ausente = "valores" (o comportamento de sempre); valor fora da lista é recusado. */
export function lerMetricaDoPedido(x: unknown): Metrica {
  const m = (x as { metrica?: unknown } | null | undefined)?.metrica;
  if (m === undefined || m === null) return METRICA_PADRAO;
  if (!ehMetrica(m)) throw new Error("métrica inválida");
  return m;
}

/** Pedido de uma rotina: o id (lista fechada), o filtro global e a métrica (ambos opcionais). */
export function lerPedidoDaRotina(x: unknown): {
  id: RotinaId;
  filtro: FiltroGlobal;
  metrica: Metrica;
} {
  return {
    id: lerIdDaRotina(x),
    filtro: lerFiltroDoPedido(x),
    metrica: lerMetricaDoPedido(x),
  };
}

/**
 * Parte da CHAVE DE CACHE que identifica o filtro: forma canônica (a mesma de `lerFiltroGlobal`, listas ordenadas e
 * sem duplicados) numa ordem fixa de campos. Dois filtros iguais dão a mesma chave; qualquer diferença dá outra.
 */
export function chaveDoFiltro(f: FiltroGlobal): string {
  return JSON.stringify(CHAVES_DO_FILTRO.map((k) => f[k] ?? null));
}

/** Chaves de cache: sessão/tenant + a forma canônica do filtro (sem filtro = a chave de sempre mais o filtro vazio). */
export const chaveDoResumo = (emp: unknown, sub: unknown, schema: string, f: FiltroGlobal) =>
  `resumo:${emp}:${sub}:${schema}:${chaveDoFiltro(f)}`;
export const chaveDaRotina = (
  id: string,
  emp: unknown,
  sub: unknown,
  schema: string,
  f: FiltroGlobal,
  metrica: Metrica = METRICA_PADRAO,
) => `rotina:${id}:${emp}:${sub}:${schema}:${chaveDoFiltro(f)}:${metrica}`;

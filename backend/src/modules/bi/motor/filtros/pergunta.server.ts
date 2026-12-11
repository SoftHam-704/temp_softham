/**
 * O filtro global na pergunta, lado do servidor: lê do banco o "dados até" e os nomes dos ids e entrega à fusão pura
 * (`pergunta.ts`). SÓ no servidor. O schema vem da SESSÃO; o filtro já chega reconstruído por `lerFiltroGlobal`.
 */
import { consultar } from "../../painel/acesso";
import { criarFonteSql } from "../descobertas/fonte.server";
import { consultaNomesDeIndustrias } from "../rotinas/consultas";
import type { ChartSpec } from "../chart/spec";
import { consultaDeRotulos, rotulosDeLinhas, type RotulosDoFiltro } from "./consultas";
import { fundirNaPergunta, type Fusao, type PeriodoDaOrigem } from "./pergunta";
import type { FiltroGlobal } from "./tipos";

const CACHE_MS = 60_000;
const TETO = 200;
const rotulosEmCache = new Map<string, { ate: number; v: RotulosDoFiltro }>();

async function rotulosDe(schema: string, filtro: FiltroGlobal): Promise<RotulosDoFiltro> {
  const pedido = {
    ...(filtro.industria ? { industria: filtro.industria } : {}),
    ...(filtro.cliente ? { cliente: filtro.cliente } : {}),
    ...(filtro.vendedor ? { vendedor: filtro.vendedor } : {}),
  };
  const chave = `${schema}:${JSON.stringify(pedido)}`;
  const hit = rotulosEmCache.get(chave);
  if (hit && hit.ate > Date.now()) return hit.v;
  const q = consultaDeRotulos(schema, pedido);
  const v = rotulosDeLinhas(pedido, q ? await consultar(schema, q.sql, q.params, q.fallback) : []);
  if (rotulosEmCache.size >= TETO)
    rotulosEmCache.delete(rotulosEmCache.keys().next().value as string);
  rotulosEmCache.set(chave, { ate: Date.now() + CACHE_MS, v });
  return v;
}

export interface Preparo extends Fusao {
  rotulos: RotulosDoFiltro;
}

/** A pergunta com o filtro global fundido (especificação efetiva + `aplicacao`), com os nomes já resolvidos. */
export async function prepararPergunta(
  schema: string,
  spec: ChartSpec,
  filtro: FiltroGlobal,
  periodo: PeriodoDaOrigem,
): Promise<Preparo> {
  const fonte = criarFonteSql(schema);
  const [ultimoDia, hoje, rotulos] = await Promise.all([
    fonte.ultimoDia(),
    fonte.hoje ? fonte.hoje() : Promise.resolve(null),
    rotulosDe(schema, filtro),
  ]);
  return {
    ...fundirNaPergunta({ spec, filtro, periodo, ultimoDia, hoje: hoje ?? null, rotulos }),
    rotulos,
  };
}

/** Nomes das indústrias do filtro (as lentes focam por nome). Id sem nenhuma venda não devolve nome. */
export async function nomesDasIndustrias(schema: string, ids: number[]): Promise<string[]> {
  const q = consultaNomesDeIndustrias(schema, ids);
  return (await consultar(schema, q.sql, q.params, q.fallback)).map((r) => String(r["nome"]));
}

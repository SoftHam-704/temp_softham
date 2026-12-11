/**
 * Séries de calibração da FAIXA dos KPIs sobre o banco do RepOne. SÓ no servidor. Cada série é o indicador como teria
 * aparecido nos últimos 12 fechamentos mensais (`faixas.serie.ts`); quem calibra é `calibrar` (faixas.ts).
 * Cache de 60 s por (schema, indicador, "dados até", filtro canônico) — a mesma série serve a todas as abas e aos filtros
 * que só diferem no período (a série não depende de anos/meses). Duas chamadas simultâneas iguais dividem a mesma consulta.
 */
import { consultar } from "../../painel/acesso";
import { diasNoMes, lerDia, ymDe } from "../descobertas/tempo";
import type { Ym } from "../data/load";
import type { Consulta } from "../chart/sql";
import { chaveDoFiltro } from "./entrada";
import { consultaMetas, consultaRealizadoDoAno, consultaTemMetas } from "./consultas";
import { consultaModoDoVendedor, consultaSerieDeInativos } from "./equipe.consultas";
import { semColunasDeCarteira } from "./equipe.server";
import type { Escopo } from "./escopo";
import {
  anosDosFechamentos,
  consultaFaturamentoMensal,
  consultaInicioDaView,
  fechamentosDe,
  serieDeAtingimento,
  serieDeInativos,
  serieDeVariacao,
  type IndicadorComSerie,
} from "./faixas.serie";
import { isoDe, type Janelas } from "./periodo";
import type { DadosDeMetas } from "./tipos";

const n = (v: unknown) => Number(v ?? 0);

const CACHE_MS = 60_000;
/** Onde começa a view muda só quando entra carga nova: lembra por mais tempo. */
const CACHE_INICIO_MS = 10 * 60_000;
const TETO = 200;
const cache = new Map<string, { ate: number; valor: unknown }>();
const emVoo = new Map<string, Promise<unknown>>();

async function lembrar<T>(chave: string, ms: number, obter: () => Promise<T>): Promise<T> {
  const hit = cache.get(chave);
  if (hit && hit.ate > Date.now()) return hit.valor as T;
  let voo = emVoo.get(chave) as Promise<T> | undefined;
  if (!voo) {
    voo = obter().finally(() => emVoo.delete(chave));
    emVoo.set(chave, voo);
  }
  const valor = await voo;
  if (cache.size >= TETO) cache.delete(cache.keys().next().value as string);
  cache.set(chave, { ate: Date.now() + ms, valor });
  return valor;
}

/** Só as dimensões do filtro: a série da faixa não depende do período escolhido. */
const dimensoesDoFiltro = (esc: Escopo) => ({
  ...(esc.filtro.industria?.length ? { industria: esc.filtro.industria } : {}),
  ...(esc.filtro.cliente?.length ? { cliente: esc.filtro.cliente } : {}),
  ...(esc.filtro.vendedor?.length ? { vendedor: esc.filtro.vendedor } : {}),
  ...(esc.filtro.uf?.length ? { uf: esc.filtro.uf } : {}),
  ...(esc.filtro.rede?.length ? { rede: esc.filtro.rede } : {}),
  ...(esc.filtro.linha?.length ? { linha: esc.filtro.linha } : {}),
});

async function dadosDeMetasDoAno(schema: string, ano: number, esc: Escopo): Promise<DadosDeMetas> {
  const [metas, real] = await Promise.all([
    consultar(schema, ...parametros(consultaMetas(schema, ano, esc))),
    consultar(schema, ...parametros(consultaRealizadoDoAno(schema, ano, esc))),
  ]);
  return {
    temMetas: metas.length > 0,
    metas: metas.map((r) => ({
      industriaId: n(r["id"]),
      industria: String(r["industria"]),
      ativa: r["ativa"] === true,
      mes: n(r["m"]),
      meta: n(r["meta"]),
    })),
    realizado: real.map((r) => ({
      industriaId: n(r["id"]),
      industria: String(r["industria"]),
      ativa: r["ativa"] === true,
      mes: n(r["m"]),
      valor: n(r["v"]),
    })),
  };
}
const parametros = (q: Consulta): [string, unknown[], Consulta["fallback"]] => [
  q.sql,
  q.params,
  q.fallback,
];

async function atingimento(schema: string, j: Janelas, esc: Escopo): Promise<number[]> {
  const tem = (await consultar(schema, ...parametros(consultaTemMetas(schema))))[0]?.["existe"];
  if (tem !== true) return [];
  // A série é do fechamento, não do filtro de meses: só a indústria acompanha (R4).
  const { meses: _meses, ...filtro } = esc.filtro;
  void _meses;
  const e: Escopo = { ...esc, filtro };
  const fech = fechamentosDe(j);
  const anos = anosDosFechamentos(fech);
  const dados = await Promise.all(anos.map((a) => dadosDeMetasDoAno(schema, a, e)));
  return serieDeAtingimento(new Map(anos.map((a, i) => [a, dados[i]!])), fech);
}

async function inicioDaView(schema: string): Promise<Ym | null> {
  return lembrar(`faixa-ini:${schema}`, CACHE_INICIO_MS, async () => {
    const r = (await consultar(schema, ...parametros(consultaInicioDaView(schema))))[0];
    const d = lerDia(r?.["ini"] == null ? null : String(r["ini"]));
    return d ? ymDe(d) : null;
  });
}

async function variacao(schema: string, j: Janelas, esc: Escopo): Promise<number[]> {
  const fech = fechamentosDe(j);
  const ultimo = fech[fech.length - 1]!;
  const de = fech[0]! - 23;
  const [linhas, ini] = await Promise.all([
    consultar(schema, ...parametros(consultaFaturamentoMensal(schema, de, ultimo, esc))),
    inicioDaView(schema),
  ]);
  const mensal = new Map<Ym, number>(linhas.map((r) => [n(r["k"]), n(r["v"])]));
  return serieDeVariacao(mensal, fech, ini);
}

async function pctInativos(schema: string, j: Janelas, esc: Escopo): Promise<number[]> {
  const modo = (await consultar(schema, ...parametros(consultaModoDoVendedor(schema))))[0]?.[
    "modo"
  ];
  // 1xN: não há carteira (um dono por cliente); sem carteira não há % de inativos para calibrar.
  if (modo != null && String(modo) !== "1x1") return [];
  const fech = fechamentosDe(j);
  const fins = fech.map((f) => {
    const ano = Math.floor(f / 12);
    const mes = (f % 12) + 1;
    return `${ano}-${String(mes).padStart(2, "0")}-${String(diasNoMes(ano, mes)).padStart(2, "0")}`;
  });
  try {
    const [linhas, ini] = await Promise.all([
      consultar(schema, ...parametros(consultaSerieDeInativos(schema, fins, esc))),
      inicioDaView(schema),
    ]);
    return serieDeInativos(
      linhas.map((r) => ({
        fim: String(r["fim"]),
        base: n(r["base"]),
        inativos: n(r["inativos"]),
      })),
      fech,
      ini,
    );
  } catch (e) {
    // Tenant sem as colunas de carteira: não há série (o cartão já diz isso); qualquer outra falha sobe e vira aviso.
    if (semColunasDeCarteira(e)) return [];
    throw e;
  }
}

/** Série cronológica (até 12 pontos, só fechamentos com base) do indicador, sob o filtro global (ver o escopo em `faixas.kpi.ts`). */
export function serieDeFaixa(
  schema: string,
  indicador: IndicadorComSerie,
  j: Janelas,
  esc: Escopo,
): Promise<number[]> {
  const filtro =
    indicador === "atingimento_meta"
      ? chaveDoFiltro({ industria: esc.filtro.industria })
      : chaveDoFiltro(dimensoesDoFiltro(esc));
  const chave = `faixa:${schema}:${indicador}:${isoDe(j.ultimoDia)}:${filtro}`;
  return lembrar(chave, CACHE_MS, () =>
    indicador === "atingimento_meta"
      ? atingimento(schema, j, esc)
      : indicador === "pct_inativos"
        ? pctInativos(schema, j, esc)
        : variacao(schema, j, esc),
  );
}

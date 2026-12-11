/**
 * Fonte de dados do motor de descobertas sobre o banco do RepOne. SÓ no servidor. Cada leitura é UMA consulta agregada de
 * leitura (pelo `consultar`, que já impõe READ ONLY, timeout e o papel do tenant); aqui só se desempacota o resultado.
 */
import { consultar } from "../../painel/acesso";
import { lerFuturos } from "../chart/run";
import type { Consulta } from "../chart/sql";
import {
  consultaDecomposicao,
  consultaEncolhendo,
  consultaFuturosDoPedido,
  consultaLargouMarcas,
  consultaNomesDeClientes,
  consultaRelogio,
  consultaSerie,
  consultaTopClientes,
  consultaUltimoDia,
} from "./consultas";
import { lerDia, type Dia } from "./tempo";
import type {
  DimDecomp,
  FonteDeDescobertas,
  LinhaDecomp,
  LinhaEncolhendo,
  LinhaLargou,
  LinhaMes,
  LinhaRelogio,
  MarcaLargada,
} from "./tipos";

const CACHE_MS = 60_000;

/** `array_agg` de inteiros chega como array; qualquer outra coisa vira lista vazia. */
const ids = (v: unknown): number[] =>
  Array.isArray(v) ? v.map(Number).filter(Number.isInteger) : [];
const ultimoDiaEmCache = new Map<string, { ate: number; dia: Dia | null; hoje: Dia | null }>();

export function criarFonteSql(schema: string): FonteDeDescobertas {
  const rodar = (q: Consulta) => consultar(schema, q.sql, q.params, q.fallback);
  const relogio = async () => {
    const hit = ultimoDiaEmCache.get(schema);
    if (hit && hit.ate > Date.now()) return hit;
    const r = (await rodar(consultaUltimoDia(schema)))[0];
    const novo = {
      ate: Date.now() + CACHE_MS,
      dia: lerDia(r?.["ud"] == null ? null : String(r["ud"])),
      hoje: lerDia(r?.["hoje"] == null ? null : String(r["hoje"])),
    };
    ultimoDiaEmCache.set(schema, novo);
    return novo;
  };
  return {
    ultimoDia: async () => (await relogio()).dia,
    hoje: async () => (await relogio()).hoje,
    async futuros(spec) {
      return lerFuturos((await rodar(consultaFuturosDoPedido(schema, spec)))[0]);
    },
    async serie(spec, de, ate, corte) {
      const rows = await rodar(consultaSerie(schema, spec, de, ate, corte));
      return rows.map((r): LinhaMes => ({
        ym: Number(r["k"]),
        fat: Number(r["a"]),
        fatC: Number(r["b"]),
        ped: Number(r["n1"]),
        pedC: Number(r["n2"]),
        cli: Number(r["n3"]),
        cliC: Number(r["n4"]),
      }));
    },
    async decomposicao(spec, q) {
      const rows = await rodar(consultaDecomposicao(schema, spec, q));
      return rows.map((r): LinhaDecomp => ({
        dim: String(r["dim"]) as DimDecomp,
        k: String(r["k"]),
        l: String(r["l"]),
        cur: Number(r["c"]),
        base: Number(r["b"]),
        ncat: Number(r["n"]),
      }));
    },
    async topClientes(spec, de, ate) {
      const rows = await rodar(consultaTopClientes(schema, spec, de, ate));
      return {
        linhas: rows.map((r) => ({ k: String(r["k"]), l: String(r["l"]), v: Number(r["v"]) })),
        n: Number(rows[0]?.["n"] ?? 0),
        total: Number(rows[0]?.["t"] ?? 0),
      };
    },
    async encolhendo(spec, q) {
      const rows = await rodar(consultaEncolhendo(schema, spec, q));
      return rows.map((r): LinhaEncolhendo => ({
        k: String(r["k"]),
        l: String(r["l"]),
        ids: ids(r["ids"]),
        base: Number(r["base_m"]),
        recente: Number(r["rec_m"]),
        ultima: String(r["ultima"]),
        diasSem: Number(r["dsem"]),
        mesesBase: Number(r["meses_b"]),
        diasCompraBase: Number(r["dias_b"]),
        total12: Number(r["t12"]),
      }));
    },
    async largou(spec, q) {
      const rows = await rodar(consultaLargouMarcas(schema, spec, q));
      return rows.map((r): LinhaLargou => ({
        k: String(r["k"]),
        l: String(r["l"]),
        ids: ids(r["ids"]),
        regulares: Number(r["regulares"]),
        marcas: (Array.isArray(r["marcas"])
          ? (r["marcas"] as Array<Record<string, unknown>>)
          : []
        ).map((m): MarcaLargada => ({
          industria: String(m["industria"]),
          ultima: String(m["ultima"]),
          diasSem: Number(m["diasSem"]),
          v12: Number(m["v12"]),
          compras12: Number(m["compras12"]),
          ciclo: m["ciclo"] == null ? null : Number(m["ciclo"]),
        })),
        diasSemUnidade: Number(r["dsem_u"]),
        total12: Number(r["t12"]),
      }));
    },
    async relogio(spec, q) {
      const rows = await rodar(consultaRelogio(schema, spec, q));
      return rows.map((r): LinhaRelogio => ({
        k: String(r["k"]),
        l: String(r["l"]),
        ids: ids(r["ids"]),
        industria: String(r["industria"]),
        ciclo: Number(r["ciclo"]),
        desvio: Number(r["dp"]),
        recompras: Number(r["n"]),
        ultima: String(r["ultima"]),
        diasSem: Number(r["dsem"]),
        v12: Number(r["v12"]),
        nTotal: Number(r["nt"]),
        total12: Number(r["t12"]),
      }));
    },
    async nomesDeClientes(cods) {
      if (!cods.length) return new Map();
      const rows = await rodar(consultaNomesDeClientes(schema, cods));
      return new Map(rows.map((r) => [Number(r["cod"]), String(r["nome"])]));
    },
  };
}

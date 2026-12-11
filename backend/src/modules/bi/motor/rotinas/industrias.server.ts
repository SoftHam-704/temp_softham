/**
 * Leituras da aba Indústrias sobre o banco do RepOne (mapa de calor e concentração). SÓ no servidor: quem chama injeta o
 * `rodar` da fonte (READ ONLY, timeout e papel do tenant pelo `consultar`; consultas idênticas rodam uma vez só).
 */
import type { Linha } from "../consulta";
import {
  consultaConcentracaoPorIndustria,
  consultaHeatmapDeIndustrias,
} from "./industrias.consultas";
import type { FonteDeRotinas } from "./tipos";

const n = (v: unknown) => Number(v ?? 0);
type Rodar = (q: { sql: string; params: unknown[] }) => Promise<Linha[]>;

export function leiturasDeIndustrias(
  schema: string,
  rodar: Rodar,
): Pick<FonteDeRotinas, "heatmapDeIndustrias" | "concentracaoPorIndustria"> {
  return {
    async heatmapDeIndustrias(j, esc, metrica) {
      const rows = await rodar(consultaHeatmapDeIndustrias(schema, j, esc, metrica));
      return rows.map((r) => ({
        industriaId: n(r["k"]),
        industria: String(r["l"] ?? "—"),
        ym: n(r["ym"]),
        valor: n(r["v"]),
        pos: n(r["pos"]),
        n: n(r["n"]),
      }));
    },
    async concentracaoPorIndustria(j, esc, metrica) {
      const rows = await rodar(consultaConcentracaoPorIndustria(schema, j, esc, metrica));
      return rows.map((r) => ({
        industriaId: n(r["k"]),
        industria: String(r["l"] ?? "—"),
        total: n(r["total"]),
        clientes: n(r["clientes"]),
        top1: n(r["top1"]),
        top3: n(r["top3"]),
        top5: n(r["top5"]),
      }));
    },
  };
}

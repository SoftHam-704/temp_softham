/** Fonte da curva ABC de SKUs sobre o banco do RepOne. SÓ no servidor: a leitura passa pelo `consultar` (READ ONLY, timeout, papel do tenant). */
import { consultar } from "../../painel/acesso";
import { consultaCurvaSku } from "./consultas";
import type { FonteDeCurvaSku } from "./curva-sku.montar";
import { criarFonteDeRotinas } from "./fonte.server";

const n = (v: unknown) => Number(v ?? 0);

export function criarFonteDeCurvaSku(schema: string): FonteDeCurvaSku {
  const { contexto } = criarFonteDeRotinas(schema);
  return {
    contexto,
    async skus(j, esc) {
      const q = consultaCurvaSku(schema, j, esc);
      const rows = await consultar(schema, q.sql, q.params, q.fallback);
      return rows.map((r) => ({
        chave: String(r["k"]),
        codigo: String(r["cod"] ?? ""),
        produto: String(r["p"] ?? ""),
        industria: String(r["ind"] ?? "—"),
        valor: n(r["v"]),
        quantidade: n(r["q"]),
      }));
    },
  };
}

/**
 * Leitura da narrativa 5 sobre o banco do RepOne. SÓ no servidor: quem chama injeta o `rodar` da fonte (READ ONLY, timeout e
 * papel do tenant pelo `consultar`; consultas idênticas rodam uma vez só).
 */
import type { Linha } from "../consulta";
import { consultaClientesSemComprar } from "./narrativas.consultas";
import { DIAS_SEM_COMPRAR } from "./narrativas";
import type { FonteDeRotinas } from "./tipos";

type Rodar = (q: { sql: string; params: unknown[] }) => Promise<Linha[]>;

export function leiturasDeNarrativas(
  schema: string,
  rodar: Rodar,
): Pick<FonteDeRotinas, "clientesSemComprar"> {
  return {
    async clientesSemComprar(j, esc) {
      const r = (await rodar(consultaClientesSemComprar(schema, j, esc)))[0] ?? {};
      return {
        clientes: Number(r["clientes"] ?? 0),
        valor: Number(r["valor"] ?? 0),
        dias: DIAS_SEM_COMPRAR,
      };
    },
  };
}

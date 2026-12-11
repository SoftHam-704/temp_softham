/**
 * Leituras da aba Equipe sobre o banco do RepOne (carteira de clientes e ranking de vendedores). SÓ no servidor: quem chama
 * injeta o `rodar` da fonte (READ ONLY, timeout e papel do tenant pelo `consultar`; consultas idênticas rodam uma vez só).
 */
import { ErroDeConsulta, type Linha } from "../consulta";
import {
  consultaCarteira,
  consultaModoDoVendedor,
  consultaRankingDeVendedores,
} from "./equipe.consultas";
import type { FonteDeRotinas, LeituraDaCarteira, LinhaDeTabela, Metrica } from "./tipos";

const n = (v: unknown) => Number(v ?? 0);
const arred = (v: number, metrica?: Metrica) =>
  metrica === "pecas" ? Math.round(v * 1000) / 1000 : Math.round(v * 100) / 100;
type Rodar = (q: { sql: string; params: unknown[] }) => Promise<Linha[]>;

/** Coluna inexistente (42703): o tenant ainda não tem as colunas de carteira nem no resumo nem na view. */
export const semColunasDeCarteira = (e: unknown): boolean =>
  e instanceof ErroDeConsulta && e.codigoPg === "42703";

export function leiturasDeEquipe(
  schema: string,
  rodar: Rodar,
): Pick<FonteDeRotinas, "carteiraDeClientes" | "rankingDeVendedores"> {
  return {
    async carteiraDeClientes(j, esc): Promise<LeituraDaCarteira> {
      const modo = String((await rodar(consultaModoDoVendedor(schema)))[0]?.["modo"] ?? "1x1");
      // 1xN: o cliente não tem UM vendedor dono; "carteira" não existe neste modo.
      if (modo !== "1x1") return { situacao: "modo", modo };
      try {
        const rows = await rodar(consultaCarteira(schema, j, esc));
        return {
          situacao: "ok",
          clientes: rows.map((r) => ({
            id: n(r["id"]),
            carteiraId: r["vid"] == null ? null : n(r["vid"]),
            carteira: String(r["vnome"] ?? "—"),
            cumpre: r["cumpre"] !== false,
            ult: String(r["ult"]),
          })),
        };
      } catch (e) {
        if (semColunasDeCarteira(e)) return { situacao: "sem_colunas" };
        throw e;
      }
    },
    async rankingDeVendedores(j, limite, esc, metrica) {
      const rows = await rodar(consultaRankingDeVendedores(schema, j, limite, esc, metrica));
      const com = rows.filter((r) => r["k"] != null);
      const r0 = rows[0] ?? {};
      return {
        linhas: com.map((r): LinhaDeTabela => ({
          k: String(r["k"]),
          // O banco devolve "—" quando o pedido não tem vendedor de autoria: o nome honesto é "Sem vendedor".
          l: r["l"] == null || r["l"] === "—" ? "Sem vendedor" : String(r["l"]),
          ativa: true,
          atual: arred(n(r["va"]), metrica),
          anterior: arred(n(r["vp"]), metrica),
        })),
        totalAtual: n(com[0]?.["ta"]),
        totalAnterior: n(com[0]?.["tp"]),
        n: n(com[0]?.["n"]),
        foraDeMetas: { vendedores: n(r0["fn"]), valor: n(r0["fv"]) },
      };
    },
  };
}

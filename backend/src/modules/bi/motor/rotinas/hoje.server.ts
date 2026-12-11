/**
 * Leituras de banco da aba Hoje no RepOne BI.
 * Executa exclusivamente no servidor via pg.server.
 */
import type { Linha } from "../consulta";
import { consultaClientesSemComprar } from "./narrativas.consultas";
import { consultaListaClientesSemComprar, consultaResumoDoMes } from "./hoje.consultas";
import { lerContatoDosClientes } from "./contato.leitura";
import { DIAS_SEM_COMPRAR } from "./narrativas";
import type { FonteDeRotinas, ListaClientesSemComprar, ResumoDoMes } from "./tipos";

type Rodar = (q: { sql: string; params: unknown[] }) => Promise<Linha[]>;

export function leiturasDeHoje(
  schema: string,
  rodar: Rodar,
): Pick<FonteDeRotinas, "listaClientesSemComprar" | "resumoDoMes" | "contatoDosClientes"> {
  return {
    contatoDosClientes: (ids) => lerContatoDosClientes(schema, ids, rodar),
    async resumoDoMes(j, esc, metrica): Promise<ResumoDoMes> {
      const rows = await rodar(consultaResumoDoMes(schema, j, esc, metrica));
      const r = rows[0] ?? {};
      return {
        fatAtual: Number(r["fat_atual"] ?? 0),
        fatAnterior: Number(r["fat_ant"] ?? 0),
        cliAtual: Number(r["cli_atual"] ?? 0),
        cliAnterior: Number(r["cli_ant"] ?? 0),
        pedAtual: Number(r["ped_atual"] ?? 0),
        pedAnterior: Number(r["ped_ant"] ?? 0),
        // Aditivo: só na leitura pedida em peças (nas de valores o JSON é o de sempre).
        ...(metrica === "pecas"
          ? { qtdAtual: Number(r["qtd_atual"] ?? 0), qtdAnterior: Number(r["qtd_ant"] ?? 0) }
          : {}),
      };
    },
    async listaClientesSemComprar(j, limite = 20, esc): Promise<ListaClientesSemComprar> {
      const [resTotais, rows] = await Promise.all([
        rodar(consultaClientesSemComprar(schema, j, esc)).then((rs) => rs[0] ?? {}),
        rodar(consultaListaClientesSemComprar(schema, j, limite, esc)),
      ]);

      const totalClientes = Number(resTotais["clientes"] ?? 0);
      const valorTotal12m = Number(resTotais["valor"] ?? 0);

      const itens = rows.map((r) => ({
        cliente_id: Number(r["cliente_id"] ?? 0),
        cliente: String(r["cliente"] ?? "—"),
        dias_sem_comprar: Number(r["dias_sem_comprar"] ?? DIAS_SEM_COMPRAR),
        ultima_compra: String(r["ultima_compra"] ?? ""),
        valor_12m: Number(r["valor_12m"] ?? 0),
      }));

      return {
        itens,
        totalClientes,
        valorTotal12m,
      };
    },
  };
}

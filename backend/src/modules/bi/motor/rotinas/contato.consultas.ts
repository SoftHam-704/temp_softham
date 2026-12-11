/**
 * SQL do contato do cliente — PURO, só SELECT. A view `<schema>.vw_clientes_contato` (aplicada pelo DBA) é a ÚNICA porta
 * para o telefone: o papel do BI não lê `clientes`. O schema só passa se for um identificador seguro; os ids vão como `$1`.
 */
import { SCHEMA_VALIDO, type Consulta } from "../chart/sql";

/** Teto de ids por consulta (a lista da aba Hoje tem 15; folga para listas maiores sem virar varredura). */
export const MAX_IDS_DE_CONTATO = 200;

export function consultaContatoDosClientes(schema: string, ids: number[]): Consulta {
  if (typeof schema !== "string" || !SCHEMA_VALIDO.test(schema)) throw new Error("schema inválido");
  if (ids.length > MAX_IDS_DE_CONTATO || ids.some((x) => !Number.isInteger(x)))
    throw new Error("ids de cliente inválidos");
  return {
    sql:
      `select cliente_id, fone1_digitos, fone3_digitos ` +
      `from "${schema}".vw_clientes_contato where cliente_id = any($1::int[])`,
    params: [ids],
  };
}

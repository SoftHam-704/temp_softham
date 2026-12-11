/**
 * MÓDULO ABERTO DE VERDADE para a empresa (war game `tenant-por-cnpj`).
 *
 * `moduloLiberado` só diz que o módulo foi LIBERADO no ambiente. Para `iris` e `bi` isso não basta: o preparo do banco da
 * empresa também tem de ter sido conferido (`iris/preparoPorTenant.ts`, `bi/preparoPorTenant.ts`; resposta guardada por poucos
 * segundos). Todo comportamento que depende de IRIS ou BI fora das rotas `/iris` e `/bi` (flag do login, `iaAtiva` do token,
 * leitura dos mapas) pergunta AQUI, nunca a `moduloLiberado` sozinho. Falha FECHADA: qualquer erro = fechado.
 * A empresa do servidor: sempre aberta, sem consulta nenhuma (comportamento de antes).
 */
import {
  moduloLiberado,
  type ModuloDoTenant,
} from "../config/modulosLiberados";
import { ehTenantDoServidor } from "../config/tenant";
import { biPreparado } from "../modules/bi/preparoPorTenant";
import { irisPreparada } from "../modules/iris/preparoPorTenant";

export async function moduloAberto(
  schema: string,
  modulo: ModuloDoTenant,
): Promise<boolean> {
  if (ehTenantDoServidor(schema)) return true;
  if (!moduloLiberado(schema, modulo)) return false;
  try {
    if (modulo === "bi") return (await biPreparado(schema)) === true;
    if (modulo === "iris") return (await irisPreparada(schema)) === true;
    return true;
  } catch {
    return false;
  }
}

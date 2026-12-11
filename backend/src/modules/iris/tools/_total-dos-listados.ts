/**
 * A frase que separa o total dos LISTADOS do total da EMPRESA (F2 rodada 2, S1): o modelo atribuiu o total da
 * empresa aos 10 do ranking. Os dois números chegam do banco; aqui só há a razão entre eles, nunca soma de linhas.
 */
import { brl } from "../../../shared/formatoBR";

export function leituraDosListados(e: {
  quantos: number;
  soma: number;
  total: number;
  /** «listados», «clientes listados»… */
  oQue?: string;
  /** Há filtro de indústria/cliente: o total é o do recorte pedido. */
  filtrado?: boolean;
}): string {
  const oQue = e.oQue ?? "listados";
  const pct =
    e.total > 0 ? ((e.soma / e.total) * 100).toFixed(1).replace(".", ",") : "0";
  return (
    `Os ${e.quantos} ${oQue} somam ${brl(e.soma)} (${pct}% das vendas da empresa no período` +
    `${e.filtrado ? ", dentro do filtro pedido" : ""}, ${brl(e.total)}). ` +
    `${brl(e.total)} é o total da empresa, não o dos listados.`
  );
}

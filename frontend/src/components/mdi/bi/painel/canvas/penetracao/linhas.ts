/** Montagem PURA das linhas do cartão de penetração (agrupa por cliente, ordena, soma o "não compra"). */
import type { ClasseDePenetracao, PenetracaoDoCliente } from "../../rotinas/penetracao.tipos";

import { TOP_CLIENTES } from "../../rotinas/penetracao.constantes";

export { TOP_CLIENTES };

const ordemDeBytes = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

export interface ClienteNaMatriz {
  clienteId: number;
  cliente: string;
  A?: PenetracaoDoCliente;
  B?: PenetracaoDoCliente;
  /** Itens A + B que o cliente não leva (universo − comprados). */
  naoCompra: number;
  /** Itens A + B que ele comprou. */
  comprados: number;
  /** Faturamento do cliente no recorte: a ordem das linhas. */
  faturamento: number;
}

export function agruparPorCliente(linhas: readonly PenetracaoDoCliente[]): ClienteNaMatriz[] {
  const m = new Map<number, ClienteNaMatriz>();
  for (const l of linhas) {
    const c = m.get(l.clienteId) ?? {
      clienteId: l.clienteId,
      cliente: l.cliente,
      naoCompra: 0,
      comprados: 0,
      faturamento: l.faturamento,
    };
    c[l.classe as ClasseDePenetracao] = l;
    c.naoCompra += l.universo - l.comprados;
    c.comprados += l.comprados;
    m.set(l.clienteId, c);
  }
  return [...m.values()];
}

export function maioresClientes(
  linhas: readonly PenetracaoDoCliente[],
  n = TOP_CLIENTES,
): ClienteNaMatriz[] {
  return agruparPorCliente(linhas)
    .sort((a, b) => b.faturamento - a.faturamento || ordemDeBytes(a.cliente, b.cliente))
    .slice(0, n);
}

/**
 * Catálogo de MEDIDAS do cubo de Vendas (lado do cliente: rótulo, formato e como compõe).
 *
 * A lista branca de SQL fica no servidor; aqui só o que a tela e o `pivotize` precisam saber. A `composicao` é
 * a regra que protege os totais: só `soma`/`max`/`min` podem ser completados pelo motor; `nenhuma` (contagem
 * distinta) SÓ vale o que o servidor entregou naquele nível.
 */
import type { DefMedida } from "./tipos";

export const MEDIDAS_VENDAS: Record<string, DefMedida> = {
  valor: { id: "valor", rotulo: "Valor", formato: "moeda", composicao: "soma" },
  /** Peças: inteiro com milhar; a fração só aparece na linha de um PRODUTO (a grade decide por linha, `pecasDoItem`). */
  qtd: { id: "qtd", rotulo: "Peças", formato: "inteiro", composicao: "soma" },
  /** Contagem DISTINTA: o total NÃO é a soma dos filhos (um pedido/cliente aparece em várias células). */
  pedidos: { id: "pedidos", rotulo: "Pedidos", formato: "inteiro", composicao: "nenhuma" },
  clientes: { id: "clientes", rotulo: "Clientes", formato: "inteiro", composicao: "nenhuma" },
  ultimaCompra: { id: "ultimaCompra", rotulo: "Última compra", formato: "data", composicao: "max" },
  /**
   * Razão de AGREGADOS no nível da célula — nunca a média dos tickets das células filhas. Quem divide é o SERVIDOR (E3b,
   * 21/11/2026): o cubo já entrega o `ticket` em cada nível (célula, subtotal, total), então a tela não calcula razão
   * nenhuma e, onde o servidor não mandou o nível, a célula fica vazia (o ticket não compõe).
   */
  ticket: { id: "ticket", rotulo: "Ticket médio", formato: "moeda", composicao: "nenhuma" },
};

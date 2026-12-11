/**
 * O nome do item no arquivo da tabela de preços diz que ele está SUSPENSO/inativo?
 *
 * 🔴 "SUSPENSÃO" é PEÇA (amortecedor, kit de suspensão), não status. A regex antiga casava `suspens[ãa]`
 *    e marcava como inativo todo nome com a palavra: 1.326 itens da MOBENSANI (R$ 28 mi) sumiam do
 *    catálogo, dos pedidos, do portal e da IRIS. Status é "suspenso/suspensa" (a palavra INTEIRA, terminada
 *    em o/a): "VENDA SUSPENSA", "ITEM SUSPENSO". "SUSPENSÃO"/"SUSPENSAO" nunca casa.
 */
const INDICA_INATIVO =
  /\bsuspens[oa]\b|\binativ|descontinuad|fora\s*de\s*linha|obsolet|n[ãa]o\s*comercializ/i;

export function nomeIndicaInativo(nome: string | null | undefined): boolean {
  return INDICA_INATIVO.test(nome || "");
}

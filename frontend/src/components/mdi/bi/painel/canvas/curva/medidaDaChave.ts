import type { Metrica } from "../../rotinas/tipos";
import type { MotivoDaMetrica } from "../metricaDosCartoes";
import type { MedidaDaCurva } from "../../rotinas/curva-sku";

/**
 * A medida em que a grade de SKUs da Curva ABC ABRE, dada a chave do topo (decisão do Hamilton, 19/11): Valores → Valor,
 * Peças → Quantidade, Pedidos → Valor (a curva não existe em pedidos: pedido não se soma entre os itens). O seletor próprio
 * Valor/Quantidade continua valendo; trocar a chave reposiciona a grade. A classificação A/B/C segue a função de sempre.
 */
export const medidaDaChave = (m: Metrica): MedidaDaCurva =>
  m === "pecas" ? "quantidade" : "valor";

const MOTIVO_PEDIDOS: MotivoDaMetrica = {
  metrica: "valores",
  motivo: "a curva ABC não existe em pedidos: pedido não se soma entre os itens",
};

/** Selo da grade: só com a chave em Pedidos e a grade ainda em Valor (se a pessoa escolheu Quantidade, o número é peças). */
export const seloDaGrade = (m: Metrica, medida: MedidaDaCurva): MotivoDaMetrica | null =>
  m === "pedidos" && medida === "valor" ? MOTIVO_PEDIDOS : null;

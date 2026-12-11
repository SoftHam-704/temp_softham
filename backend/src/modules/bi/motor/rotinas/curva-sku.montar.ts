/**
 * Montagem da curva ABC de SKUs (grid da aba Curva ABC) — PURA: a fonte entra por parâmetro. Mesmo recorte e mesmos filtros do
 * Pareto de produtos da rotina (`aplicacaoRecorte`: dimensões e período valem). A classificação NÃO é feita aqui: o servidor
 * entrega os SKUs com as duas medidas e a tela classifica pela chave Valor/Quantidade (`classificarSkus`); aqui só se confere.
 */
import type { FiltroGlobal } from "../filtros/tipos";
import type { Dia } from "../descobertas/tempo";
import { aplicacaoNaoSeAplica, aplicacaoRecorte } from "./aplicacao";
import { CORTE_ABC } from "./calculos";
import { REGRA_QUANTIDADE } from "../glossario/regras";
import { conferirCurvaSku } from "./conferencia";
import { TETO_DE_SKUS_DA_CURVA } from "./consultas";
import { escopoDe, type Escopo } from "./escopo";
import { janelasDe, type Janelas } from "./periodo";
import type { CurvaSkuCarregada, SkuBruto } from "./curva-sku";
import type { AplicacaoDoCartao } from "./tipos";

export const MOTIVO_SEM_VENDAS_NA_CURVA = "Sem venda no recorte escolhido.";
export const AVISO_DA_CURVA_SKU =
  `Curva ABC de produtos (Pareto): SKU = indústria + código; A até ${CORTE_ABC.a}% do acumulado, B até ${CORTE_ABC.b}%, C o resto. ` +
  `${REGRA_QUANTIDADE}`;

export interface FonteDeCurvaSku {
  contexto(): Promise<{ ultimoDia: Dia | null; hoje: Dia | null }>;
  /** Pede até `TETO_DE_SKUS_DA_CURVA + 1` linhas: a +1 só avisa que estourou. */
  skus(j: Janelas, esc: Escopo): Promise<SkuBruto[]>;
}

/** O recorte tem SKUs demais para o grid (estoura o teto): sem dado, com o motivo escrito. */
export class RecorteGrandeDemais extends Error {
  constructor() {
    super(
      `O recorte tem mais de ${TETO_DE_SKUS_DA_CURVA.toLocaleString("pt-BR")} SKUs: estreite o filtro (indústria, período) para ver a curva.`,
    );
    this.name = "ErroDeConsulta";
  }
}

const VAZIA = (
  rotuloPeriodo: string,
  aviso: string,
  aplicacao: AplicacaoDoCartao,
): CurvaSkuCarregada => ({
  skus: [],
  rotuloPeriodo,
  avisos: [aviso],
  aplicacao,
  conferencia: { ok: true, falhas: [] },
});

export async function montarCurvaSku(
  fonte: FonteDeCurvaSku,
  filtro: FiltroGlobal = {},
): Promise<CurvaSkuCarregada> {
  const k = await fonte.contexto();
  const semVenda = (aplicacao: AplicacaoDoCartao) =>
    VAZIA("", MOTIVO_SEM_VENDAS_NA_CURVA, aplicacao);
  if (!k.ultimoDia) return semVenda({ aplicados: [], ignorados: [], periodo: "não se aplica" });
  const j = janelasDe(k.ultimoDia, k.hoje);
  const esc = escopoDe(filtro, j);
  if (esc.vazio) return semVenda(aplicacaoNaoSeAplica(esc, MOTIVO_SEM_VENDAS_NA_CURVA));
  const todos = await fonte.skus(j, esc);
  if (todos.length > TETO_DE_SKUS_DA_CURVA) throw new RecorteGrandeDemais();
  const aplicacao = aplicacaoRecorte(esc);
  if (!todos.length) return VAZIA(esc.rotulos.periodo, MOTIVO_SEM_VENDAS_NA_CURVA, aplicacao);
  return {
    skus: todos,
    rotuloPeriodo: esc.rotulos.periodo,
    avisos: [AVISO_DA_CURVA_SKU],
    aplicacao,
    conferencia: conferirCurvaSku(todos),
  };
}

/**
 * A leitura da IRIS sobre o Mapa de Oportunidades — "a visão que ninguém vê".
 *
 * Princípio-mãe da casa: os detectores são determinísticos (os OLHOS: `oportunidades.service.ts` + os padrões abaixo) e o
 * LLM é a VOZ e o JUÍZO — ele escolhe o que importa e redige; NUNCA calcula e NUNCA inventa. Só recebe fatos medidos.
 *
 * O que o REP não vê olhando a lista item a item, e a IRIS enxerga:
 *   · a FAMÍLIA que falta (4 dos 6 críticos são "BUCHAS": ele não trabalha a linha, não um item solto);
 *   · o que os clientes MAIS PARECIDOS com ele compram e ele não (nem o mercado inteiro: os 15 que compram o que ele compra);
 *   · o que ele compra pouco comparado ao ritmo de quem compra;
 *   · o tamanho da lacuna em régua (nunca promessa de venda).
 *
 * Modelo BARATO (Haiku 5.5, `MODEL_HAIKU`) — redação curta sobre fatos prontos. Nunca lança: qualquer falha vira
 * `fallback: true` e a tela mostra só os números (a promessa não é IA infalível, é nunca fingir que é IA sendo template).
 * Cache em memória por 30 min (mesma pergunta, mesma resposta: não paga de novo a cada abertura da janela).
 */
import {
  LEIS_DA_IRIS,
  lerComIris,
  type LeituraIris,
} from "../../shared/irisLeitura";
import type {
  ItemOportunidade,
  ResumoOportunidades,
} from "./oportunidades.service";

const SYSTEM_PROMPT = `Você é a IRIS, a inteligência do RepOne — a parceira de um REPRESENTANTE comercial de autopeças. Fala na 1ª pessoa, calorosa e direta, e mostra ao REP o que ele não enxerga sozinho.
Recebe os FATOS do Mapa de Oportunidades de UM cliente (o que os outros clientes da indústria compram e ele não, e o que ele compra menos que o ritmo de quem compra). Escreva uma LEITURA CURTA: no máximo 3 frases de leitura + 1 frase de ação. Comece pelo que mais surpreende: uma FAMÍLIA inteira que falta (não item solto), o que os clientes MAIS PARECIDOS com ele compram, ou o que ele compra pouco.
${LEIS_DA_IRIS}`;

export type { LeituraIris };

interface Familia {
  grupo: string;
  criticos: number;
  itens: number;
}

/** Famílias (grupo do produto) que concentram os críticos/oportunidades — o padrão que uma lista item a item esconde. */
export function familiasQueFaltam(itens: ItemOportunidade[]): Familia[] {
  const m = new Map<string, Familia>();
  for (const i of itens) {
    if (i.status !== "CRITICO" && i.status !== "OPORTUNIDADE") continue;
    const g = i.grupo ?? "SEM GRUPO";
    const f = m.get(g) ?? { grupo: g, criticos: 0, itens: 0 };
    f.itens++;
    if (i.status === "CRITICO") f.criticos++;
    m.set(g, f);
  }
  return [...m.values()]
    .filter((f) => f.itens >= 2)
    .sort((a, b) => b.criticos - a.criticos || b.itens - a.itens)
    .slice(0, 3);
}

export function fatosParaIris(
  cliente: string,
  industria: string,
  resumo: ResumoOportunidades,
  itens: ItemOportunidade[],
): Record<string, unknown> {
  const top = (s: ItemOportunidade["status"], n: number) =>
    itens
      .filter((i) => i.status === s)
      .slice(0, n)
      .map((i) => ({
        codigo: i.cod,
        item: i.nome,
        familia: i.grupo,
        clientes_que_compram: i.clientesCompram,
        parecidos_que_compram: `${i.parecidosCompram} de ${resumo.parecidosTotal}`,
        meses_que_o_mercado_compra: i.mesesMercado,
        valor_deixado_regua: i.valorDeixado,
      }));
  return {
    cliente,
    industria,
    periodo_meses: resumo.mesesPeriodo,
    itens_que_o_mercado_compra: resumo.itensMercado,
    captacao_pct:
      resumo.captacao === null ? null : Math.round(resumo.captacao * 100),
    criticos: resumo.criticos,
    oportunidades: resumo.oportunidades,
    compra_pouco: resumo.compraPouco,
    valor_deixado_criticos_regua: resumo.valorDeixadoCriticos,
    clientes_parecidos_achados: resumo.parecidosTotal,
    familias_que_faltam: familiasQueFaltam(itens),
    criticos_principais: top("CRITICO", 5),
    compra_pouco_principais: top("COMPRA_POUCO", 3),
  };
}

/** Escreve a leitura da IRIS sobre o mapa (motor compartilhado em `shared/irisLeitura.ts`). */
export function lerOportunidadesComIris(
  chave: string,
  fatos: Record<string, unknown>,
): Promise<LeituraIris> {
  return lerComIris("OPORTUNIDADES", SYSTEM_PROMPT, chave, fatos);
}

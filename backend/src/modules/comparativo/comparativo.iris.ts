/**
 * A leitura da IRIS sobre o Comparativo de Clientes — o que os dois lados dizem um do outro e o REP não vê numa lista.
 *
 * Os OLHOS são determinísticos (`comparativo.service.ts` + as famílias abaixo); o LLM só escolhe e redige — ver
 * `shared/irisLeitura.ts` (motor compartilhado, leis da casa, cache, fallback honesto).
 *
 * O que uma lista item a item esconde: a FAMÍLIA inteira que só um lado compra (não item solto) e o tamanho real da diferença
 * de mix em dinheiro. A conversa que importa para o REP é "A já leva isto e B ainda não": cross-sell medido, não palpite.
 */
import { LEIS_DA_IRIS, lerComIris } from "../../shared/irisLeitura";
import type { ItemComparativo, ResumoComparativo } from "./comparativo.service";

const SYSTEM_PROMPT = `Você é a IRIS, a inteligência do RepOne — a parceira de um REPRESENTANTE comercial de autopeças. Fala na 1ª pessoa, calorosa e direta, e mostra ao REP o que ele não enxerga sozinho.
Recebe os FATOS do Comparativo entre dois clientes (ou duas redes) de UMA indústria, no mesmo período: o lado A é a REFERÊNCIA, o lado B é o ALVO. Escreva uma LEITURA CURTA: no máximo 3 frases de leitura + 1 frase de ação. Comece pelo que mais surpreende: uma FAMÍLIA inteira que A leva e B não (a conversa de venda para B), o quanto os dois se parecem, ou o que B leva e A não (a conversa no outro sentido).
${LEIS_DA_IRIS}`;

interface Familia {
  grupo: string;
  itens: number;
  valor: number;
}

/** Famílias (grupo do produto) que só UM lado compra, por valor — o padrão que a lista item a item esconde. */
export function familiasDeUmLado(
  itens: ItemComparativo[],
  lado: "SO_A" | "SO_B",
): Familia[] {
  const m = new Map<string, Familia>();
  for (const i of itens) {
    if (i.status !== lado) continue;
    const g = i.grupo ?? "SEM GRUPO";
    const f = m.get(g) ?? { grupo: g, itens: 0, valor: 0 };
    f.itens++;
    f.valor += lado === "SO_A" ? i.valA : i.valB;
    m.set(g, f);
  }
  return [...m.values()]
    .filter((f) => f.itens >= 2)
    .map((f) => ({ ...f, valor: Math.round(f.valor * 100) / 100 }))
    .sort((a, b) => b.valor - a.valor)
    .slice(0, 3);
}

export function fatosComparativo(
  nomeA: string,
  nomeB: string,
  industria: string,
  porRede: boolean,
  resumo: ResumoComparativo,
  itens: ItemComparativo[],
): Record<string, unknown> {
  const top = (s: "SO_A" | "SO_B", n: number) =>
    itens
      .filter((i) => i.status === s)
      .sort((x, y) => (s === "SO_A" ? y.valA - x.valA : y.valB - x.valB))
      .slice(0, n)
      .map((i) => ({
        codigo: i.cod,
        item: i.nome,
        familia: i.grupo,
        valor: s === "SO_A" ? i.valA : i.valB,
      }));
  return {
    industria,
    tipo_de_lado: porRede ? "rede de lojas" : "cliente",
    referencia_A: {
      nome: nomeA,
      valor: resumo.a.valor,
      itens: resumo.a.itens,
      lojas: resumo.a.lojas,
    },
    alvo_B: {
      nome: nomeB,
      valor: resumo.b.valor,
      itens: resumo.b.itens,
      lojas: resumo.b.lojas,
    },
    itens_em_comum: resumo.ambos,
    itens_so_da_referencia: resumo.soA,
    itens_so_do_alvo: resumo.soB,
    sobreposicao_pct:
      resumo.sobreposicao === null
        ? null
        : Math.round(resumo.sobreposicao * 100),
    valor_dos_itens_so_da_referencia: resumo.valorSoA,
    valor_dos_itens_so_do_alvo: resumo.valorSoB,
    familias_so_da_referencia: familiasDeUmLado(itens, "SO_A"),
    familias_so_do_alvo: familiasDeUmLado(itens, "SO_B"),
    principais_so_da_referencia: top("SO_A", 5),
    principais_so_do_alvo: top("SO_B", 3),
  };
}

export function lerComparativoComIris(
  chave: string,
  fatos: Record<string, unknown>,
) {
  return lerComIris("COMPARATIVO", SYSTEM_PROMPT, chave, fatos);
}

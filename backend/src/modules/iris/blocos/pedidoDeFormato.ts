/**
 * O que o REP pediu sobre a FORMA do quadro («em barras», «da maior para a menor»), aplicado nos blocos já medidos.
 *
 * Sem isto o chat não tinha como atender e o modelo desenhava barras com caracteres, com ordem e tamanhos errados
 * (tela de 11/12/2026). Aqui só se troca a forma e se reordena o que a tool trouxe: nenhum número é criado.
 */
import type { Bloco } from "../vendor/sdk/iris-contracts/src/index";

export interface PedidoDeFormato {
  forma: "barra" | "linha" | null;
  ordem: "desc" | "asc" | null;
}

const normalizar = (s: string) =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/* «barra» sozinho é peça (barra de direção): só vale a expressão de forma. */
const BARRAS = /\b(em|no formato de|grafico de|grafico em)\s+barras?\b/;
const LINHA = /\b(em|grafico de|grafico em)\s+linhas?\b/;
const DECRESCENTE =
  /\b(do|da) maior (para|pra|pro|ao|a|ate)( [oa])? menor\b|\bordem decrescente\b|\bmaior(es)? primeiro\b/;
const CRESCENTE =
  /\b(do|da) menor (para|pra|pro|ao|a|ate)( [oa])? maior\b|\bordem crescente\b|\bmenor(es)? primeiro\b/;

export function lerPedidoDeFormato(pergunta: string): PedidoDeFormato {
  const t = normalizar(pergunta);
  return {
    forma: BARRAS.test(t) ? "barra" : LINHA.test(t) ? "linha" : null,
    ordem: DECRESCENTE.test(t) ? "desc" : CRESCENTE.test(t) ? "asc" : null,
  };
}

/** Coluna que ordena uma tabela de vendas. Duas colunas de ano (comparativo) não casam: a ordem dos meses fica. */
const COLUNA_DE_VENDAS = ["faturamento", "valor", "vendas"];

function ordenar<T>(
  itens: readonly T[],
  valor: (x: T) => unknown,
  ordem: "desc" | "asc",
): T[] {
  const n = (x: T) => {
    const v = valor(x);
    return typeof v === "number" ? v : null;
  };
  return [...itens].sort((a, b) => {
    const va = n(a);
    const vb = n(b);
    /* sem valor vai para o fim nas duas ordens */
    if (va === null || vb === null)
      return (va === null ? 1 : 0) - (vb === null ? 1 : 0);
    return ordem === "desc" ? vb - va : va - vb;
  });
}

function noGrafico(b: Bloco, p: PedidoDeFormato): Bloco {
  const d = b.dados as unknown as {
    eixo?: string;
    categorias?: string[];
    series?: Array<{ rotulo?: string; valores: number[] }>;
    formaPedida?: string;
  };
  if (!d.categorias || !d.series) return b;
  let { eixo, categorias, series, formaPedida } = d;
  /* Com mais de uma série não há «a maior»: a ordem fica como veio. */
  const ordenou = !!p.ordem && series.length === 1;
  if (ordenou) {
    const valores = series[0].valores;
    const indices = ordenar(
      categorias.map((_, i) => i),
      (i) => valores[i],
      p.ordem!,
    );
    categorias = indices.map((i) => d.categorias![i]);
    series = [{ ...series[0], valores: indices.map((i) => valores[i]) }];
    /* fora de ordem no calendário, os meses viram categorias */
    eixo = "categoria";
  }
  if (p.forma === "linha" && eixo === "tempo") formaPedida = "linha";
  else if (ordenou) formaPedida = "barra-horizontal";
  else if (p.forma === "barra")
    formaPedida = eixo === "tempo" ? "barra" : "barra-horizontal";
  /* «Evolução» promete ordem no tempo; reordenado por valor, o título diz a ordem. */
  const titulo =
    ordenou && d.eixo === "tempo"
      ? `${series[0].rotulo ?? "Valores"} em ordem ${p.ordem === "desc" ? "decrescente" : "crescente"}`
      : undefined;
  return {
    ...b,
    ...(titulo ? { titulo } : {}),
    dados: {
      ...d,
      eixo,
      categorias,
      series,
      ...(formaPedida ? { formaPedida } : {}),
    },
  } as unknown as Bloco;
}

function naTabela(b: Bloco, p: PedidoDeFormato): Bloco {
  if (!p.ordem) return b;
  const d = b.dados as unknown as {
    colunas: Array<{ chave: string }>;
    linhas: Array<Record<string, unknown>>;
  };
  const coluna = COLUNA_DE_VENDAS.find((k) =>
    d.colunas.some((c) => c.chave === k),
  );
  if (!coluna) return b;
  return {
    ...b,
    dados: { ...d, linhas: ordenar(d.linhas, (l) => l[coluna], p.ordem) },
  } as unknown as Bloco;
}

export function aplicarPedidoDeFormato(
  blocos: readonly Bloco[],
  p: PedidoDeFormato | undefined,
): Bloco[] {
  if (!p || (!p.forma && !p.ordem)) return [...blocos];
  return blocos.map((b) =>
    b.tipo === "grafico"
      ? noGrafico(b, p)
      : b.tipo === "relacao"
        ? naTabela(b, p)
        : b,
  );
}

/** Consultas que não rendem quadro: num pedido só de forma sobre a conversa, atrapalham (3 de 5 no ensaio de 11/12). */
const SEM_QUADRO = new Set([
  "consultar_vendas_cruzado",
  "consultar_dados_livre",
]);

export const ehPedidoSobreAConversa = (
  pergunta: string,
  mensagens: number,
): boolean => {
  const p = lerPedidoDeFormato(pergunta);
  return (
    mensagens > 1 &&
    !!(p.forma || p.ordem) &&
    !/cruzad/.test(normalizar(pergunta))
  );
};

export const semConsultaSemQuadro = <T extends { name: string }>(
  tools: readonly T[],
): T[] => tools.filter((t) => !SEM_QUADRO.has(t.name));

/** Instrução do turno, depois do prompt fixo (sem cache): vale só para este pedido. */
export const AVISO_DE_FORMATO =
  "PEDIDO DE FORMATO neste turno: o REP quer ver a resposta anterior em outra forma ou ordem. Chame de novo a mesma consulta, com o mesmo período e os mesmos filtros (para meses: consultar_vendas_periodo com agrupar_por=mes). A TELA desenha o gráfico e a tabela no formato e na ordem pedidos. Responda em UMA frase curta, sem lista, sem tabela, sem gráfico em texto e sem repetir os valores.";

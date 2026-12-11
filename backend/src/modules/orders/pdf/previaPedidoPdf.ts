/**
 * Caso de uso da prévia da Fase 1.
 *
 * Mantém as fronteiras deliberadas do piloto: recebe bytes e catálogo por
 * injeção, devolve uma estrutura serializável com evidência, mas não expõe
 * HTTP, não persiste o arquivo, não consulta banco e não cria pedido.
 */
import {
  extrairPdfDigital,
  textoDoDocumento,
  type FalhaExtracaoPdf,
} from "./extratorPdfDigital";
import {
  casarCodigoDeFabrica,
  type MatchCodigoProduto,
  type ProdutoParaMatch,
} from "./matcherCodigoProduto";
import {
  parsearPedidoSolopes,
  type ItemPedidoSolopes,
  type PreviaSolopes,
} from "./parserPedidoSolopes";
import type { LinhaExtraidaPorIa } from "./analisePedidoComIa.service";
import {
  medirCobertura,
  type CoberturaDaExtracao,
} from "./coberturaDaExtracao";

export type ItemDaPreviaPedido = Readonly<{
  codigoCliente: string;
  codigoFabrica: string;
  descricao: string;
  quantidade: number;
  unidade: string;
  valorUnitario: string;
  valorTotal: string;
  match: MatchDaPreviaPedido;
  evidencia: ItemPedidoSolopes["evidencia"];
  /**
   * 🔴 A linha foi COMPROVADA no documento?
   *
   * Só a análise por IA pode devolver `false` — no parser determinístico o
   * item vem do próprio texto, então é sempre `true`.
   *
   * `false` significa: o modelo afirmou esta linha, mas não conseguiu apontar
   * onde ela está no PDF. Ela aparece na prévia MARCADA, e o contrato de quem
   * consome é: **nunca vira pedido sem o REP tocar nela.**
   *
   * Antes de 2026-08-27 uma linha assim derrubava a prévia inteira (502). Ver
   * `specs/por-que-o-v1-resolve-e-o-v2-nao.md` — a régua era binária demais,
   * e uma linha ruim de 21 matava as 20 certas.
   */
  comprovada: boolean;
}>;

/** Match vindo da decisão humana já persistida. `deParaId` deixa a origem
 * auditável: não fingimos que foi um acerto do catálogo global. */
export type MatchDeParaCliente = Readonly<{
  estado: "resolvido";
  regra: "de_para_cliente";
  produto: ProdutoParaMatch;
  deParaId: string;
}>;

export type MatchDaPreviaPedido = MatchCodigoProduto | MatchDeParaCliente;

export type DeParaResolvidoParaPrevia = Readonly<{
  codigoExternoBruto: string;
  deParaId: string;
  produto: ProdutoParaMatch;
}>;

export type PreviaPedidoPronta = Readonly<{
  estado: "pronta";
  layout: "solopes-v1" | "ia-texto-v1";
  resumo: Readonly<{
    itens: number;
    codigosFabricaDistintos: number;
    pecas: number;
    semFinanceiro: boolean;
    casados: number;
    ambiguos: number;
    naoEncontrados: number;
    /**
     * 🔴 Quantas linhas a IA NÃO conseguiu comprovar no documento.
     *
     * Fica no resumo de propósito: quem consome precisa saber o tamanho do
     * problema sem varrer a lista — e uma prévia com metade das linhas não
     * comprovadas merece outra conversa que uma com nenhuma.
     *
     * Sempre `0` no parser determinístico, que extrai do próprio texto.
     */
    naoComprovadas: number;
    /**
     * 🔴 A extração leu o documento inteiro?
     *
     * A 4ª chamada do piloto devolveu 59 itens perfeitos de um documento com
     * 105 — e nada na resposta dizia isso. Prévia que parece completa sem
     * estar é a pior falha que sobrou: silenciosa e convincente.
     *
     * Ausente no parser determinístico, que lê tudo por construção.
     */
    cobertura?: CoberturaDaExtracao;
  }>;
  itens: readonly ItemDaPreviaPedido[];
}>;

export type PreviaPedidoRecusada = Readonly<{
  estado: "recusada";
  codigo: FalhaExtracaoPdf["codigo"] | "LAYOUT_NAO_RECONHECIDO";
  mensagem: string;
}>;

export type ResultadoPreviaPedido = PreviaPedidoPronta | PreviaPedidoRecusada;
export type PedidoPdfPreparado = PreviaSolopes | PreviaPedidoRecusada;

type LinhaComEvidencia = Readonly<{
  codigoCliente: string;
  codigoFabrica: string;
  descricao: string;
  quantidade: number;
  unidade: string;
  valorUnitario: string;
  valorTotal: string;
  evidencia: ItemPedidoSolopes["evidencia"];
  /** Só a IA marca `false`; o parser determinístico sempre comprova. */
  comprovada?: boolean;
}>;

function itemDaPrevia(
  item: LinhaComEvidencia,
  catalogo: readonly ProdutoParaMatch[],
  deParaPorCodigo: ReadonlyMap<string, DeParaResolvidoParaPrevia>,
): ItemDaPreviaPedido {
  const dePara = deParaPorCodigo.get(item.codigoFabrica);
  return {
    codigoCliente: item.codigoCliente,
    codigoFabrica: item.codigoFabrica,
    descricao: item.descricao,
    quantidade: item.quantidade,
    unidade: item.unidade,
    valorUnitario: item.valorUnitario,
    valorTotal: item.valorTotal,
    /* Ausente = comprovada. O parser determinístico extrai do próprio texto,
       então não há o que desconfiar; só a IA afirma sem provar. */
    comprovada: item.comprovada ?? true,
    match: dePara
      ? {
          estado: "resolvido",
          regra: "de_para_cliente",
          produto: dePara.produto,
          deParaId: dePara.deParaId,
        }
      : casarCodigoDeFabrica(item.codigoFabrica, catalogo),
    evidencia: item.evidencia,
  };
}

export function montarPreviaPedidoSolopes(
  pedido: PreviaSolopes,
  catalogo: readonly ProdutoParaMatch[],
  dePara: readonly DeParaResolvidoParaPrevia[] = [],
): PreviaPedidoPronta {
  const deParaPorCodigo = new Map(
    dePara.map((registro) => [registro.codigoExternoBruto, registro]),
  );
  const itens = pedido.itens.map((item) =>
    itemDaPrevia(item, catalogo, deParaPorCodigo),
  );

  return {
    estado: "pronta",
    layout: pedido.layout,
    resumo: {
      itens: itens.length,
      codigosFabricaDistintos: new Set(itens.map((item) => item.codigoFabrica))
        .size,
      pecas: itens.reduce((total, item) => total + item.quantidade, 0),
      semFinanceiro: pedido.semFinanceiro,
      casados: itens.filter((item) => item.match.estado === "resolvido").length,
      ambiguos: itens.filter((item) => item.match.estado === "ambiguo").length,
      naoEncontrados: itens.filter(
        (item) => item.match.estado === "nao_encontrado",
      ).length,
      /* Sempre 0: o parser determinístico extrai do próprio texto, então
         toda linha é comprovada por construção. */
      naoComprovadas: 0,
    },
    itens,
  };
}

/**
 * A IA só fornece candidatos, e cada um chega com a marca de ter sido
 * comprovado — ou não — no texto local do PDF.
 *
 * ⚠️ Mudou em 2026-08-27: uma linha não comprovada costumava derrubar a
 * prévia inteira (502). Hoje ela vem MARCADA (`comprovada: false`) e o resumo
 * conta quantas são. O contrato de quem consome: **linha não comprovada nunca
 * vira pedido sem o REP tocar nela.**
 *
 * O de-para e o matcher determinístico decidem os produtos do mesmo jeito,
 * comprovada ou não — o que muda é o quanto se confia na linha, não como ela
 * casa com o catálogo.
 */
export function montarPreviaPedidoIa(
  linhas: readonly LinhaExtraidaPorIa[],
  textoFonte: string,
  catalogo: readonly ProdutoParaMatch[],
  dePara: readonly DeParaResolvidoParaPrevia[] = [],
): PreviaPedidoPronta {
  const itensDeIa: LinhaComEvidencia[] = linhas.map((linha) => {
    const trecho = linha.trechoEvidencia;
    return {
      codigoCliente: linha.codigoCliente ?? "—",
      codigoFabrica: linha.codigoFabrica ?? "",
      descricao: linha.descricao ?? "Descrição não identificada pela análise",
      quantidade: linha.quantidade ?? 0,
      unidade: linha.unidade ?? "—",
      // Preço nunca vem da IA nesta fase. Campo vazio explicita que a tabela
      // do sistema, e não o arquivo/modelo, será a fonte quando Pedidos existir.
      valorUnitario: "",
      valorTotal: "",
      evidencia: { offsetInicio: textoFonte.indexOf(trecho), trecho },
      comprovada: linha.comprovada,
    };
  });
  const deParaPorCodigo = new Map(
    dePara.map((registro) => [registro.codigoExternoBruto, registro]),
  );
  const itens = itensDeIa.map((item) =>
    itemDaPrevia(item, catalogo, deParaPorCodigo),
  );
  return {
    estado: "pronta",
    layout: "ia-texto-v1",
    resumo: {
      itens: itens.length,
      codigosFabricaDistintos: new Set(
        itens.map((item) => item.codigoFabrica).filter(Boolean),
      ).size,
      pecas: itens.reduce((total, item) => total + item.quantidade, 0),
      semFinanceiro: true,
      casados: itens.filter((item) => item.match.estado === "resolvido").length,
      ambiguos: itens.filter((item) => item.match.estado === "ambiguo").length,
      naoEncontrados: itens.filter(
        (item) => item.match.estado === "nao_encontrado",
      ).length,
      /* 🔴 O número que o REP precisa ver antes de confiar na prévia. */
      naoComprovadas: itens.filter((item) => !item.comprovada).length,
      /* E este é o que impede a prévia de mentir por omissão. */
      cobertura: medirCobertura(textoFonte, itens.length),
    },
    itens,
  };
}

/** Classifica o texto explicitamente: zero itens não é "prévia vazia" no
 * piloto, é um layout ainda não reconhecido que precisa de novo parser. */
export function criarPreviaPedidoSolopes(
  texto: string,
  catalogo: readonly ProdutoParaMatch[],
): ResultadoPreviaPedido {
  const pedido = parsearPedidoSolopes(texto);
  if (pedido.itens.length === 0) {
    return {
      estado: "recusada",
      codigo: "LAYOUT_NAO_RECONHECIDO",
      mensagem: "Este layout de pedido ainda não é reconhecido pelo piloto.",
    };
  }
  return montarPreviaPedidoSolopes(pedido, catalogo);
}

/**
 * Valida e classifica o arquivo antes de qualquer leitura de catálogo. A rota
 * usa esta etapa para que PDF inválido ou layout desconhecido não consuma banco
 * nem revele produtos por acidente.
 */
export async function prepararPedidoPdf(
  arquivo: Uint8Array,
): Promise<PedidoPdfPreparado> {
  const extracao = await extrairPdfDigital(arquivo);
  if (!extracao.ok) {
    return {
      estado: "recusada",
      codigo: extracao.codigo,
      mensagem: extracao.mensagem,
    };
  }

  const pedido = parsearPedidoSolopes(textoDoDocumento(extracao.documento));
  if (pedido.itens.length === 0) {
    return {
      estado: "recusada",
      codigo: "LAYOUT_NAO_RECONHECIDO",
      mensagem: "Este layout de pedido ainda não é reconhecido pelo piloto.",
    };
  }
  return pedido;
}

export async function gerarPreviaPedidoPdf(
  arquivo: Uint8Array,
  catalogo: readonly ProdutoParaMatch[],
): Promise<ResultadoPreviaPedido> {
  const preparado = await prepararPedidoPdf(arquivo);
  if ("estado" in preparado) return preparado;
  return montarPreviaPedidoSolopes(preparado, catalogo);
}

/**
 * Parser determinístico do layout SOLOPES da Fase 1.
 *
 * Entrada: texto já extraído de um PDF digital. Não é um parser universal de
 * pedidos e não consulta catálogo, banco ou modelo. A forma é deliberadamente
 * estreita: se outro layout não obedecer às colunas, ele deve ser classificado
 * antes de ganhar parser próprio — nunca "adaptado" por aproximação.
 */

export type ItemPedidoSolopes = Readonly<{
  codigoCliente: string;
  codigoFabrica: string;
  descricao: string;
  quantidade: number;
  unidade: "PC" | "KT" | "JG";
  valorUnitario: string;
  valorTotal: string;
  evidencia: Readonly<{ offsetInicio: number; trecho: string }>;
}>;

export type PreviaSolopes = Readonly<{
  layout: "solopes-v1";
  semFinanceiro: boolean;
  itens: readonly ItemPedidoSolopes[];
}>;

const VALOR_BR = "\\d{1,3}(?:\\.\\d{3})*,\\d{2}|\\d+,\\d{2}";

/**
 * `codigoFabrica` = ao menos uma LETRA em qualquer posição, e nada fora de
 * [A-Z0-9]. Guarda de domínio: o cabeçalho traz `000002 - COMPRADOR`, e seis
 * dígitos sozinhos não são item.
 *
 * Exige AMBOS: ao menos uma LETRA e ao menos um DÍGITO. O comprador do
 * cabeçalho (`000002 - MILTON`) é só letras e cai fora por aí — não por
 * posição. Tirar a letra-inicial sem pôr o dígito no lugar faria `MILTON`
 * virar item: medido, e é o bug que o gabarito documenta.
 *
 * ⚠️ Corrigido em 2026-08-26, junto com a guarda gêmea do matcher. Era
 * `[A-Z][A-Z0-9]{1,19}` — exigia LETRA INICIAL e fazia sumir, EM SILÊNCIO,
 * todo item cujo código começa com dígito (`4PK0815`, `21801009`, `01610`).
 * Pior que não casar: o item não chegava sequer à prévia, e o resumo mentia.
 * Corrigir só no matcher não bastava — o item nunca chega lá se o parser não
 * o capturar.
 *
 * O delimitador monetário vem depois da unidade. Assim a descrição pode repetir
 * códigos e trazer barras, hífens ou números de ano sem fazer parte do match.
 */
const ITEM_SOLOPES = new RegExp(
  String.raw`(?<!\d)(?<codigoCliente>\d{6})\s+(?<codigoFabrica>(?=[A-Z0-9]{2,20}\s)(?=[A-Z0-9]*[A-Z])[A-Z0-9]*\d[A-Z0-9]*)\s+(?<descricao>.*?)\s+(?<quantidade>\d+)\s+(?<unidade>PC|KT|JG)\s+(?<valorUnitario>${VALOR_BR})\s+(?<valorTotal>${VALOR_BR})`,
  "gs",
);

export function parsearPedidoSolopes(texto: string): PreviaSolopes {
  const itens: ItemPedidoSolopes[] = [];

  for (const match of texto.matchAll(ITEM_SOLOPES)) {
    const grupos = match.groups;
    if (!grupos) continue;

    const trecho = match[0].replace(/\s+/g, " ").trim();
    itens.push({
      codigoCliente: grupos.codigoCliente,
      codigoFabrica: grupos.codigoFabrica,
      descricao: grupos.descricao.replace(/\s+/g, " ").trim(),
      quantidade: Number(grupos.quantidade),
      unidade: grupos.unidade as ItemPedidoSolopes["unidade"],
      valorUnitario: grupos.valorUnitario,
      valorTotal: grupos.valorTotal,
      evidencia: { offsetInicio: match.index, trecho },
    });
  }

  return {
    layout: "solopes-v1",
    semFinanceiro:
      itens.length > 0 &&
      itens.every(
        (item) => item.valorUnitario === "0,00" && item.valorTotal === "0,00",
      ),
    itens,
  };
}

export type TotaisPedidoEmitidoReferencia = Readonly<{
  itens: number;
  pecas: number;
  totalLiquidoComIpiEst: string;
  totalSemImpostos: string;
}>;

/** Referência R7, não parser de entrada. Só lê os totais declarados no rodapé
 * do pedido emitido para provar que a normalização monetária futura terá uma
 * régua independente do pedido SOLOPES, que é "sem financeiro". */
export function lerTotaisPedidoEmitidoReferencia(
  texto: string,
): TotaisPedidoEmitidoReferencia | null {
  const totalComImpostos = texto.match(
    /Total líquido c\/IPI e ST:\s*([\d.,]+)/i,
  )?.[1];
  const totalSemImpostos = texto.match(
    /Total líquido \(sem impostos\):\s*([\d.,]+)/i,
  )?.[1];
  const itens = texto.match(/Quantidade de itens no pedido:\s*(\d+)/i)?.[1];
  const pecas = texto.match(/Qtd total peças:\s*(\d+)/i)?.[1];

  if (!totalComImpostos || !totalSemImpostos || !itens || !pecas) return null;
  return {
    itens: Number(itens),
    pecas: Number(pecas),
    totalLiquidoComIpiEst: totalComImpostos,
    totalSemImpostos,
  };
}

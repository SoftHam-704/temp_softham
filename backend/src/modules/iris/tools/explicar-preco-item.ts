/**
 * explicar_preco_item — LEITURA (F11): por que o item do pedido saiu com esse preço.
 *
 * NÃO recalcula nada. Lê o que o MOTOR ÚNICO (`shared/pedidoCalculo.ts`) decidiu e o serviço gravou no item:
 * `ite_camada_preco` (qual dos preços da tabela valeu) e `ite_motivo_preco` (a frase do motor: «menor preço: especial
 * (R$ …) venceu», «preço 2 (líquido/promoção, fechado)», «preço-base informado, descontos informados»…), mais a cascata
 * efetiva (D1..D11) e o texto dela (`ite_descontos`). A leitura é a da tela (`pedido.leitura.ts` `lerPedido`: escopo K3,
 * 404 idêntico). A camada vira português com o MESMO vocabulário do motor (`pedidoCalculo.ts`, `Camada`).
 *
 * Item ANTIGO (gravado pelo V1, camada `L`): o V1 não registrava o motivo. A tool diz isso em vez de inventar um.
 */
import type { LeitorSql } from "../../../shared/scope";
import { lerPedido } from "../../orders/pedido.leitura";
import { emTransacao } from "../../orders/pedido.service";
import { recortarPraModelo } from "./_limite-linhas";
import {
  abrirPedidoV2,
  codigoOpcional,
  industriasDoPedido,
  numeroDoPedido,
  quantidadeLegivel,
  reais,
  RESPOSTA_PEDIDO_NAO_ENCONTRADO,
  respostaDoErroDePedido,
} from "./_pedido-v2";
import { ToolContext } from "./ctx";

export const EXPLICAR_PRECO_ITEM_TOOL = {
  name: "explicar_preco_item",
  description:
    "Explica por que um item de um pedido JÁ GRAVADO saiu com aquele preço: qual preço da tabela valeu (bruto, " +
    "promoção, especial, menor preço, preço informado), o motivo registrado pelo cálculo e a cascata de descontos " +
    "efetiva. Não recalcula. Use para 'por que o produto X saiu com esse preço no pedido Y', 'de onde veio esse desconto'.",
  input_schema: {
    type: "object",
    properties: {
      pedido: {
        type: "string",
        description: "Número do pedido como aparece na tela (ex.: AB000123).",
      },
      produto: {
        type: "string",
        description:
          "Código do produto no pedido. Sem ele, a tool explica todos os itens.",
      },
      industria_id: {
        type: "integer",
        description:
          "Código da indústria. Só é preciso quando o mesmo número existe em mais de uma indústria.",
      },
    },
    required: ["pedido"],
  },
} as const;

const DICA = "Informe o número do pedido e, se quiser, o código do produto.";

/** A camada do motor em português (vocabulário de `pedidoCalculo.ts`: `Camada = B | E | P | PC | M | L`). */
export const CAMADA_DO_PRECO: Record<string, string> = {
  B: "preço 1 (bruto da tabela), com a cascata de descontos",
  E: "preço 3 (especial da tabela)",
  P: "preço 2 (líquido/promoção da tabela, fechado: não leva desconto)",
  PC: "promoção do cliente",
  M: "preço ou descontos informados pelo REP",
  L: "item antigo, gravado pelo sistema anterior",
};

export async function explicarPrecoItem(
  input: { pedido?: unknown; produto?: unknown; industria_id?: unknown },
  ctx: ToolContext,
): Promise<Record<string, unknown>> {
  const aberto = await abrirPedidoV2(
    ctx,
    {
      /* `pedido_evento`/`pedido_transmissao`: o `lerPedido` monta o estado de envio; `pedido_rascunho`: `fixarNoPrimario`. */
      tabelas: ["pedido_evento", "pedido_transmissao", "pedido_rascunho"],
      colunas: [
        ["itens_ped", "ite_motivo_preco"],
        ["itens_ped", "ite_camada_preco"],
      ],
    },
    "ver",
    DICA,
  );
  if (!aberto.ok) return { ...aberto.resposta };
  const numero = numeroDoPedido(input?.pedido);
  const industriaPedida = codigoOpcional(input?.industria_id);
  const produto =
    input?.produto === undefined || input.produto === null
      ? null
      : String(input.produto).trim().toUpperCase();
  if (!numero || industriaPedida === "invalido" || produto === "") {
    return {
      erro: "parametro_invalido",
      mensagem: "Preciso do número do pedido (letras e números).",
      dica: DICA,
    };
  }
  const req = aberto.req;
  try {
    const inds = await emTransacao(req, async (cx) => {
      await cx.query("SET TRANSACTION READ ONLY");
      const todas = await industriasDoPedido(
        req,
        cx as unknown as LeitorSql,
        numero,
      );
      return industriaPedida === null
        ? todas
        : todas.filter((i) => i.id === industriaPedida);
    });
    if (inds.length === 0) return { ...RESPOSTA_PEDIDO_NAO_ENCONTRADO };
    if (inds.length > 1) {
      return {
        precisa: "industria_id",
        mensagem: `O pedido ${numero} existe em mais de uma indústria da sua carteira. De qual delas?`,
        opcoes: inds.map((i) => ({ industria_id: i.id, industria: i.nome })),
      };
    }
    const ind = inds[0]!;
    const p = await lerPedido(req, { pedido: numero, industria: ind.id });
    const itens = p.itens.filter(
      (i) => produto === null || i.ite_produto.trim().toUpperCase() === produto,
    );
    if (itens.length === 0) {
      return {
        erro: "item_nao_encontrado",
        mensagem: `O produto ${produto} não está no pedido ${numero}.`,
        dica: "Confira o código do produto (o pedido lista os itens com código).",
      };
    }
    const explicados = itens.map((i) => ({
      codigo: i.ite_produto,
      produto: i.ite_nomeprod,
      quantidade: quantidadeLegivel(i.ite_quant),
      preco_tabela_unitario: reais(i.ite_puni),
      preco_liquido_unitario: reais(i.ite_puniliq),
      total_liquido: reais(i.ite_totliquido),
      preco_que_valeu:
        CAMADA_DO_PRECO[i.ite_camada_preco] ?? i.ite_camada_preco,
      motivo_registrado:
        i.ite_motivo_preco ??
        (i.ite_camada_preco === "L"
          ? "O sistema anterior não registrava o motivo do preço deste item."
          : null),
      cascata: i.ite_descontos,
      descontos_efetivos: i.ite_des
        .map((d, n) => ({ d: `D${n + 1}`, pct: d }))
        .filter((x) => x.pct !== "0" && x.pct !== "0.00"),
      promocao: i.ite_promocao === "S",
    }));
    const recorte = recortarPraModelo(explicados);
    return {
      pedido: numero,
      industria_id: ind.id,
      industria: ind.nome,
      tabela: p.ped_tabela,
      itens: recorte.linhas,
      total_itens: recorte.total,
      truncado: recorte.truncado,
      linguagem:
        "Explique com o motivo registrado; não refaça a conta. Produto sempre com o código. O desconto é política da indústria, não placar do REP.",
    };
  } catch (e) {
    return { ...respostaDoErroDePedido(e) };
  }
}

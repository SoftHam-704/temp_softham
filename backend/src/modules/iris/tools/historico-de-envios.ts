/**
 * historico_de_envios — LEITURA (F11): o que aconteceu com o envio de UM pedido à indústria.
 *
 * Reusa o serviço da tela (`envio/envio.service.ts` `listarEnvios`: mesmo escopo K3 do GET do pedido, mesmo DTO sem
 * segredo, host nem usuário do servidor de e-mail) e o estado do ciclo (`pedido.repositorio.ts` `estadoTransmissao`,
 * o mesmo que a tela mostra). A tool só TRADUZ para a IRIS narrar: quando, por quem, por qual meio, para quem, se o
 * servidor aceitou, recusou ou ficou incerto, e quem ficou de fora num aceite em parte.
 *
 * Fora da carteira = «não encontrado», igual a pedido inexistente (D-11, RN-42).
 */
import type { LeitorSql } from "../../../shared/scope";
import { ROTULO_DO_CANAL } from "../../orders/envio/envio.canais";
import { listarEnvios } from "../../orders/envio/envio.service";
import * as repo from "../../orders/pedido.repositorio";
import { emTransacao } from "../../orders/pedido.service";
import {
  abrirPedidoV2,
  codigoOpcional,
  industriasDoPedido,
  numeroDoPedido,
  quandoBR,
  RESPOSTA_PEDIDO_NAO_ENCONTRADO,
  respostaDoErroDePedido,
} from "./_pedido-v2";
import { ToolContext } from "./ctx";

export const HISTORICO_DE_ENVIOS_TOOL = {
  name: "historico_de_envios",
  description:
    "Histórico do envio de UM pedido à indústria: se foi enviado, quando, por quem, por qual meio (e-mail pelo " +
    "sistema, WhatsApp, portal…), para quais endereços, e se o e-mail foi aceito, recusado ou ficou incerto. Use para " +
    "'o pedido X foi para a indústria?', 'quem mandou o pedido X', 'por que o pedido X não chegou'.",
  input_schema: {
    type: "object",
    properties: {
      pedido: {
        type: "string",
        description: "Número do pedido como aparece na tela (ex.: AB000123).",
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

const DICA =
  "Informe o número do pedido (e a indústria, se houver mais de uma).";

/** Estado do envio em português (os códigos do banco nunca chegam ao REP). */
export const ROTULO_DO_ESTADO: Record<string, string> = {
  aceito: "aceito pelo servidor de e-mail",
  registrado: "registrado pelo REP",
  recusado: "recusado (não saiu)",
  incerto: "incerto (não deu para confirmar se saiu)",
  enviando: "em andamento",
};

const ESTADO_DO_PEDIDO: Record<string, string> = {
  sem_registro: "Sem registro de envio",
  transmitido: "Enviado à indústria",
  reaberto_precisa_retransmitir:
    "Reaberto depois do envio: precisa ser enviado de novo",
};

export async function historicoDeEnvios(
  input: { pedido?: unknown; industria_id?: unknown },
  ctx: ToolContext,
): Promise<Record<string, unknown>> {
  const aberto = await abrirPedidoV2(
    ctx,
    {
      tabelas: [
        "pedido_evento",
        "pedido_transmissao",
        "pedido_envio",
        "pedido_rascunho",
      ],
    },
    "ver",
    DICA,
  );
  if (!aberto.ok) return { ...aberto.resposta };
  const numero = numeroDoPedido(input?.pedido);
  const industriaPedida = codigoOpcional(input?.industria_id);
  if (!numero || industriaPedida === "invalido") {
    return {
      erro: "parametro_invalido",
      mensagem: "Preciso do número do pedido (letras e números).",
      dica: DICA,
    };
  }
  const req = aberto.req;
  try {
    const alvo = await emTransacao(req, async (cx) => {
      await cx.query("SET TRANSACTION READ ONLY");
      const inds = await industriasDoPedido(
        req,
        cx as unknown as LeitorSql,
        numero,
      );
      const escolhidas =
        industriaPedida === null
          ? inds
          : inds.filter((i) => i.id === industriaPedida);
      if (escolhidas.length !== 1) return { inds: escolhidas, estado: null };
      return {
        inds: escolhidas,
        estado: await repo.estadoTransmissao(cx, numero, escolhidas[0]!.id),
      };
    });
    if (alvo.inds.length === 0) return { ...RESPOSTA_PEDIDO_NAO_ENCONTRADO };
    if (alvo.inds.length > 1) {
      return {
        precisa: "industria_id",
        mensagem: `O pedido ${numero} existe em mais de uma indústria da sua carteira. De qual delas?`,
        opcoes: alvo.inds.map((i) => ({
          industria_id: i.id,
          industria: i.nome,
        })),
      };
    }
    const ind = alvo.inds[0]!;
    const h = await listarEnvios(req, { pedido: numero, industria: ind.id });
    const t = alvo.estado!;
    return {
      pedido: numero,
      industria_id: ind.id,
      industria: ind.nome,
      estado: ESTADO_DO_PEDIDO[t.estado] ?? t.estado,
      ultimo_envio: t.ultima
        ? {
            quando: quandoBR(t.ultima.em),
            por: t.ultima.por,
            canal: ROTULO_DO_CANAL[t.ultima.canal ?? ""] ?? "Outro meio",
          }
        : null,
      reaberto_em: quandoBR(t.reabertoEm),
      envios: h.envios.map((e) => ({
        quando: quandoBR(e.criado_em),
        por: e.por,
        meio:
          e.meio === "email"
            ? "E-mail pelo sistema"
            : (ROTULO_DO_CANAL[e.canal ?? ""] ?? "Registro manual"),
        para_quem:
          e.finalidade === "cliente" ? "cópia ao cliente" : "indústria",
        estado: ROTULO_DO_ESTADO[e.estado] ?? e.estado,
        destinatarios: e.entregues ?? e.para,
        recusados: e.recusados ?? [],
        destinatarios_nao_conferidos: e.destinatarios_nao_conferidos === true,
        simulado: e.simulado === true,
        motivo: e.erro?.texto ?? null,
        conferencia: e.conferencia || null,
      })),
      registros_manuais: h.manuais.map((m) => ({
        quando: quandoBR(m.em),
        por: m.por,
        canal: ROTULO_DO_CANAL[m.canal] ?? "Outro meio",
        destinatarios: m.destinatarios,
        observacao: m.observacao,
      })),
      linguagem:
        "Sem registro não é 'não enviado'. Envio simulado não saiu de verdade: diga isso. A IRIS não envia: quem envia é o REP, pela janela do pedido.",
    };
  } catch (e) {
    return { ...respostaDoErroDePedido(e) };
  }
}

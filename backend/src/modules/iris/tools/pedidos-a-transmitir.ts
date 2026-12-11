/**
 * pedidos_a_transmitir — LEITURA (F11, R-37): pedidos de venda que ainda não foram para a indústria.
 *
 * Duas listas, as duas da carteira do usuário (D-11):
 *   1. **Sem registro de envio** há mais de `DIAS_UTEIS_SEM_ENVIO` dia(s) útil(eis) desde que o pedido foi criado no V2;
 *   2. **Reabertos e alterados sem reenvio** (R-37): o último evento de envio é `reaberto` e houve `editado` depois dele —
 *      a indústria tem a versão antiga. Reaberto SEM alteração só entra na contagem (o REP pode estar no meio da edição).
 *
 * O estado vem do MESMO lugar que a tela usa (`pedido_evento` tipos `transmitido`/`reaberto`, como
 * `pedido.repositorio.ts` `estadoTransmissao`). Só pedidos NASCIDOS no V2 (`ped_canal_criacao <> 'v1'`): o histórico do
 * V1 não tem registro de envio por desenho, e listá-lo seria acusar 7 mil pedidos antigos de «não enviados».
 * Situação `P` só: faturado (`F`) já chegou à indústria; cotação/portal/excluído não são venda a mandar.
 *
 * LINGUAGEM: «sem registro de envio», NUNCA «não enviado» (RN-101: o REP pode ter mandado por fora).
 */
import type { Request } from "express";
import { pedidoAutoriaClause } from "../../../shared/carteira";
import { pedidoTemItensSQL } from "../../../shared/pedidoComItens";
import { ehDiaUtil } from "../../../shared/diasUteis";
import type { LeitorSql } from "../../../shared/scope";
import { emTransacao } from "../../orders/pedido.service";
import type { Cx } from "../../orders/pedido.repositorio";
import { recortarPraModelo } from "./_limite-linhas";
import {
  abrirPedidoV2,
  escopoNaConexao,
  quandoBR,
  reais,
  respostaDoErroDePedido,
} from "./_pedido-v2";
import { ToolContext } from "./ctx";

/**
 * [DEFAULT — Hamilton confirma] Dias ÚTEIS sem registro de envio a partir dos quais o pedido entra na lista. Útil =
 * segunda a sexta, descontados os feriados nacionais (a régua única `shared/diasUteis.ts`, D-PF-02). Spec do módulo: «há mais de X horas úteis
 * [INDEFINIDO — decidir na F11]» (`corpus/referencia/modulo-pedidos.md` §2).
 */
export const DIAS_UTEIS_SEM_ENVIO = 1;

/** Teto de linhas lidas (cada lista). Mais que isso é atraso estrutural, não fila do dia: a tool diz que cortou. */
const LIMITE = 200;

export const PEDIDOS_A_TRANSMITIR_TOOL = {
  name: "pedidos_a_transmitir",
  description:
    "Pedidos de venda da carteira do REP que ainda não foram enviados à indústria: os SEM REGISTRO DE ENVIO há mais " +
    "de 1 dia útil e os REABERTOS E ALTERADOS sem reenvio (a indústria está com a versão antiga). Use para 'o que " +
    "ficou para mandar', 'pedidos parados', 'o que falta enviar à indústria'. Diga sempre 'sem registro de envio', " +
    "nunca 'não enviado' (o REP pode ter mandado por fora). Cada linha marca cliente_inativo / industria_inativa.",
  input_schema: {
    type: "object",
    properties: {},
    required: [],
  },
} as const;

const DICA = "Sem parâmetros: a tool já usa a carteira de quem está logado.";

/** Fuso de São Paulo fixo (UTC−3, sem horário de verão desde 2019): os campos UTC do `Date` deslocado = hora local. */
const DESLOCAMENTO_BR = 3 * 3600 * 1000;
const DIA = 24 * 3600 * 1000;

/** `agora` menos `diasUteis` dias úteis (fim de semana e feriado nacional não contam — D-PF-02), no relógio de São Paulo. */
export function inicioDoPrazo(agora: Date, diasUteis: number): Date {
  let d = new Date(agora.getTime() - DESLOCAMENTO_BR);
  let faltam = diasUteis;
  while (faltam > 0) {
    d = new Date(d.getTime() - DIA);
    if (ehDiaUtil(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate()))
      faltam--;
  }
  return new Date(d.getTime() + DESLOCAMENTO_BR);
}

interface LinhaATransmitir {
  pedido: string;
  industria_id: number;
  industria: string | null;
  cliente_id: number;
  cliente: string | null;
  valor: string | null;
  criado_em: string;
  ultimo: string | null;
  reaberto_em: string | null;
  alterado: boolean;
  cliente_inativo: boolean;
  industria_inativa: boolean;
}

export interface PedidosATransmitir {
  limiar: { dias_uteis: number; desde: string | null; provisorio: true };
  sem_registro_de_envio: {
    pedido: string;
    industria_id: number;
    industria: string | null;
    cliente_id: number;
    cliente: string | null;
    cliente_inativo: boolean;
    industria_inativa: boolean;
    valor: string | null;
    criado_em: string | null;
  }[];
  reabertos_alterados_sem_reenvio: {
    pedido: string;
    industria_id: number;
    industria: string | null;
    cliente_id: number;
    cliente: string | null;
    cliente_inativo: boolean;
    industria_inativa: boolean;
    valor: string | null;
    reaberto_em: string | null;
  }[];
  reabertos_sem_alteracao: number;
  truncado: boolean;
  linguagem: string;
}

/**
 * O detector (exportado para a prova de integração poder fixar o `agora`). Só leitura: transação `READ ONLY` no
 * primário (`emTransacao`, que também confere banco e schema), escopo da carteira na MESMA conexão.
 */
export async function listarPedidosATransmitir(
  req: Request,
  agora: Date = new Date(),
): Promise<PedidosATransmitir> {
  const desde = inicioDoPrazo(agora, DIAS_UTEIS_SEM_ENVIO);
  const linhas = await emTransacao(req, async (cx: Cx) => {
    await cx.query("SET TRANSACTION READ ONLY");
    const leitor = cx as unknown as LeitorSql;
    const { escopo, industriaVisivel } = await escopoNaConexao(req, leitor);
    const params: unknown[] = [desde.toISOString(), LIMITE + 1];
    const autoria = await pedidoAutoriaClause(req, params, "p", {
      escopo,
      leitor,
    });
    const r = await cx.query(
      `SELECT p.ped_pedido AS pedido, p.ped_industria::int AS industria_id,
              COALESCE(NULLIF(btrim(f.for_nomered), ''), f.for_nome) AS industria,
              p.ped_cliente::int AS cliente_id, COALESCE(NULLIF(btrim(c.cli_nomred), ''), c.cli_nome) AS cliente,
              (c.cli_tipopes IS DISTINCT FROM 'A') AS cliente_inativo,
              (f.for_tipo2 = 'I') AS industria_inativa,
              round(p.ped_totliq::numeric, 2)::text AS valor,
              to_char(cr.evt_quando AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM-DD"T"HH24:MI:SS') AS criado_em,
              u.evt_tipo AS ultimo,
              to_char(u.evt_quando AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM-DD"T"HH24:MI:SS') AS reaberto_em,
              (u.evt_tipo = 'reaberto' AND EXISTS (
                 SELECT 1 FROM pedido_evento e
                  WHERE e.evt_pedido = p.ped_pedido AND e.evt_industria = p.ped_industria
                    AND e.evt_tipo = 'editado' AND e.evt_id > u.evt_id)) AS alterado
         FROM pedidos p
         JOIN LATERAL (SELECT evt_quando FROM pedido_evento
                        WHERE evt_pedido = p.ped_pedido AND evt_industria = p.ped_industria AND evt_tipo = 'criado'
                        ORDER BY evt_id LIMIT 1) cr ON TRUE
         LEFT JOIN LATERAL (SELECT evt_id, evt_tipo, evt_quando FROM pedido_evento
                             WHERE evt_pedido = p.ped_pedido AND evt_industria = p.ped_industria
                               AND evt_tipo IN ('transmitido', 'reaberto')
                             ORDER BY evt_id DESC LIMIT 1) u ON TRUE
         LEFT JOIN clientes c ON c.cli_codigo = p.ped_cliente
         LEFT JOIN fornecedores f ON f.for_codigo = p.ped_industria
        WHERE p.ped_canal_criacao <> 'v1' AND p.ped_situacao = 'P'
          AND ${pedidoTemItensSQL("p")}
          AND ((u.evt_tipo IS NULL AND cr.evt_quando < $1::timestamptz) OR u.evt_tipo = 'reaberto')
          ${autoria}
        ORDER BY cr.evt_quando, p.ped_pedido, p.ped_industria
        LIMIT $2`,
      params,
    );
    const visiveis: LinhaATransmitir[] = [];
    for (const l of r.rows as unknown as LinhaATransmitir[]) {
      if (await industriaVisivel(l.industria_id)) visiveis.push(l);
    }
    return visiveis;
  });
  const truncado = linhas.length > LIMITE;
  const lidas = linhas.slice(0, LIMITE);
  return {
    limiar: {
      dias_uteis: DIAS_UTEIS_SEM_ENVIO,
      desde: quandoBR(
        new Date(desde.getTime() - DESLOCAMENTO_BR).toISOString(),
      ),
      provisorio: true,
    },
    sem_registro_de_envio: lidas
      .filter((l) => l.ultimo === null)
      .map((l) => ({
        pedido: l.pedido,
        industria_id: l.industria_id,
        industria: l.industria,
        cliente_id: l.cliente_id,
        cliente: l.cliente,
        cliente_inativo: l.cliente_inativo === true,
        industria_inativa: l.industria_inativa === true,
        valor: reais(l.valor),
        criado_em: quandoBR(l.criado_em),
      })),
    reabertos_alterados_sem_reenvio: lidas
      .filter((l) => l.ultimo === "reaberto" && l.alterado === true)
      .map((l) => ({
        pedido: l.pedido,
        industria_id: l.industria_id,
        industria: l.industria,
        cliente_id: l.cliente_id,
        cliente: l.cliente,
        cliente_inativo: l.cliente_inativo === true,
        industria_inativa: l.industria_inativa === true,
        valor: reais(l.valor),
        reaberto_em: quandoBR(l.reaberto_em),
      })),
    reabertos_sem_alteracao: lidas.filter(
      (l) => l.ultimo === "reaberto" && l.alterado !== true,
    ).length,
    truncado,
    linguagem:
      "Diga 'sem registro de envio' (nunca 'não enviado'); para enviar, o REP abre o pedido e usa 'Enviar à indústria'. " +
      "Linha com cliente_inativo ou industria_inativa = true continua na lista (o pedido existe), mas AVISE que o cliente/a indústria está inativo(a) — confirmar com o REP antes de mandar.",
  };
}

export async function pedidosATransmitir(
  _input: Record<string, unknown>,
  ctx: ToolContext,
): Promise<Record<string, unknown>> {
  const aberto = await abrirPedidoV2(
    ctx,
    {
      /* `pedido_rascunho`: o `emTransacao` fixa o primário com um UPDATE nela (`fixarNoPrimario`). */
      tabelas: ["pedido_evento", "pedido_rascunho"],
      colunas: [["pedidos", "ped_canal_criacao"]],
    },
    "ver",
    DICA,
  );
  if (!aberto.ok) return { ...aberto.resposta };
  try {
    const r = await listarPedidosATransmitir(aberto.req);
    const sem = recortarPraModelo(r.sem_registro_de_envio);
    const reab = recortarPraModelo(r.reabertos_alterados_sem_reenvio);
    return {
      ...r,
      sem_registro_de_envio: sem.linhas,
      reabertos_alterados_sem_reenvio: reab.linhas,
      total_sem_registro: sem.total,
      total_reabertos_alterados: reab.total,
      truncado: r.truncado || sem.truncado || reab.truncado,
    };
  } catch (e) {
    return { ...respostaDoErroDePedido(e) };
  }
}

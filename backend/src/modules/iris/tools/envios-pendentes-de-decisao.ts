/**
 * envios_pendentes_de_decisao — LEITURA (F11): envios à indústria que esperam uma DECISÃO do REP.
 *
 *   - **incerto** (inclui o `enviando` abandonado há mais de `MINUTOS_DE_ABANDONO`): não deu para confirmar se o e-mail
 *     saiu. O sistema NUNCA reenvia sozinho; o REP confere a cópia e escolhe «Confirmei: saiu» ou «Não saiu: enviar de novo»;
 *   - **recusado**: nada saiu (senha, endereço, conexão…); o REP corrige e envia de novo, ou registra se mandou por fora;
 *   - **aceito em parte** (decisão do Hamilton, 23/11/2026): conta como enviado, mas algum endereço da indústria recusou.
 *
 * Olha só o ÚLTIMO envio à indústria de cada pedido (a cópia ao cliente não é transmissão): um recusado seguido de um
 * aceito já está resolvido. Um registro manual de transmissão DEPOIS do envio pendente também resolve. Pedido excluído
 * (`E`/`X`) não entra. Mesma leitura que a tela (`envio.repositorio.ts` `COLUNAS_DO_ENVIO`, `envio.service.ts`
 * `paraDto`/`entregaDoEnvio`); carteira do usuário (D-11).
 */
import type { Request } from "express";
import { pedidoAutoriaClause } from "../../../shared/carteira";
import type { LeitorSql } from "../../../shared/scope";
import { COLUNAS_DO_ENVIO } from "../../orders/envio/envio.repositorio";
import { paraDto } from "../../orders/envio/envio.service";
import type { Cx, Linha } from "../../orders/pedido.repositorio";
import { emTransacao } from "../../orders/pedido.service";
import { recortarPraModelo } from "./_limite-linhas";
import {
  abrirPedidoV2,
  escopoNaConexao,
  quandoBR,
  respostaDoErroDePedido,
} from "./_pedido-v2";
import { ToolContext } from "./ctx";

/** Teto de pedidos com envio lidos numa chamada. */
const LIMITE = 500;

export const ENVIOS_PENDENTES_DE_DECISAO_TOOL = {
  name: "envios_pendentes_de_decisao",
  description:
    "Envios de pedido à indústria que esperam uma decisão do REP: e-mails INCERTOS (não deu para confirmar se " +
    "saíram), RECUSADOS (não saíram) e ACEITOS EM PARTE (algum endereço da indústria recusou). Use para 'algum envio " +
    "deu problema?', 'o que ficou pendente no envio', 'pedido que não chegou'. A IRIS não reenvia: diz o que o REP decide.",
  input_schema: {
    type: "object",
    properties: {},
    required: [],
  },
} as const;

const DICA = "Sem parâmetros: a tool já usa a carteira de quem está logado.";

const O_QUE_DECIDIR: Record<string, string> = {
  incerto:
    "Conferir a cópia na própria caixa de e-mail e, no envio do pedido, escolher «Confirmei: saiu» ou «Não saiu: enviar de novo».",
  recusado:
    "Corrigir o motivo e enviar de novo pelo pedido, ou registrar o envio se mandou por fora.",
  aceito_em_parte:
    "Conferir com a indústria se quem ficou de fora precisa receber; se precisar, enviar de novo para esse endereço.",
};

type LinhaPendente = Linha & {
  canal?: string | null;
  cliente_id: number;
  cliente: string | null;
  industria_nome: string | null;
  resolvido_depois: boolean;
};

export async function listarEnviosPendentes(req: Request): Promise<{
  pendentes: Record<string, unknown>[];
  truncado: boolean;
}> {
  const linhas = await emTransacao(req, async (cx: Cx) => {
    await cx.query("SET TRANSACTION READ ONLY");
    const leitor = cx as unknown as LeitorSql;
    const { escopo, industriaVisivel } = await escopoNaConexao(req, leitor);
    const params: unknown[] = [LIMITE + 1];
    const autoria = await pedidoAutoriaClause(req, params, "p", {
      escopo,
      leitor,
    });
    const r = await cx.query(
      `SELECT ${COLUNAS_DO_ENVIO},
              p.ped_cliente::int AS cliente_id, COALESCE(NULLIF(btrim(c.cli_nomred), ''), c.cli_nome) AS cliente,
              COALESCE(NULLIF(btrim(f.for_nomered), ''), f.for_nome) AS industria_nome,
              EXISTS (SELECT 1 FROM pedido_evento ev
                       WHERE ev.evt_pedido = ult.env_pedido AND ev.evt_industria = ult.env_industria
                         AND ev.evt_tipo = 'transmitido' AND ev.evt_quando > ult.env_criado_em
                         AND NOT EXISTS (SELECT 1 FROM pedido_transmissao t
                                          WHERE t.trn_evento_id = ev.evt_id AND t.trn_envio_id = ult.env_id)) AS resolvido_depois
         FROM (SELECT DISTINCT ON (env_pedido, env_industria) *
                 FROM pedido_envio WHERE env_finalidade = 'industria'
                ORDER BY env_pedido, env_industria, env_criado_em DESC, env_id DESC) ult
         JOIN pedidos p ON p.ped_pedido = ult.env_pedido AND p.ped_industria = ult.env_industria
         LEFT JOIN clientes c ON c.cli_codigo = p.ped_cliente
         LEFT JOIN fornecedores f ON f.for_codigo = p.ped_industria
        WHERE p.ped_situacao NOT IN ('E', 'X') AND (TRUE${autoria})
        ORDER BY ult.env_criado_em DESC
        LIMIT $1`,
      params,
    );
    const visiveis: LinhaPendente[] = [];
    for (const l of r.rows as unknown as LinhaPendente[]) {
      if (await industriaVisivel(Number.parseInt(l.industria!, 10)))
        visiveis.push(l);
    }
    return visiveis;
  });
  const pendentes: Record<string, unknown>[] = [];
  for (const l of linhas.slice(0, LIMITE)) {
    const e = paraDto(l);
    const parcial = e.estado === "aceito" && (e.recusados ?? []).length > 0;
    const situacao =
      e.estado === "incerto" || e.estado === "recusado"
        ? e.estado
        : parcial
          ? "aceito_em_parte"
          : null;
    if (situacao === null) continue;
    if (situacao !== "aceito_em_parte" && l.resolvido_depois === true) continue;
    pendentes.push({
      pedido: l.env_pedido,
      industria_id: Number.parseInt(l.industria!, 10),
      industria: l.industria_nome,
      cliente_id: l.cliente_id,
      cliente: l.cliente,
      situacao:
        situacao === "aceito_em_parte"
          ? "aceito em parte"
          : situacao === "incerto"
            ? "incerto (não deu para confirmar se saiu)"
            : "recusado (não saiu)",
      quando: quandoBR(e.criado_em),
      por: e.por,
      motivo: e.erro?.texto ?? null,
      recusados: e.recusados ?? [],
      simulado: e.simulado === true,
      o_que_decidir: O_QUE_DECIDIR[situacao],
    });
  }
  return { pendentes, truncado: linhas.length > LIMITE };
}

export async function enviosPendentesDeDecisao(
  _input: Record<string, unknown>,
  ctx: ToolContext,
): Promise<Record<string, unknown>> {
  const aberto = await abrirPedidoV2(
    ctx,
    {
      /* `pedido_rascunho`: o `emTransacao` fixa o primário com um UPDATE nela (`fixarNoPrimario`). */
      tabelas: [
        "pedido_envio",
        "pedido_transmissao",
        "pedido_evento",
        "pedido_rascunho",
      ],
      colunas: [["pedido_transmissao", "trn_envio_id"]],
    },
    "ver",
    DICA,
  );
  if (!aberto.ok) return { ...aberto.resposta };
  try {
    const r = await listarEnviosPendentes(aberto.req);
    const recorte = recortarPraModelo(r.pendentes);
    return {
      pendentes: recorte.linhas,
      total: recorte.total,
      truncado: r.truncado || recorte.truncado,
      linguagem:
        "A IRIS não reenvia nem confirma envio: diz o que aconteceu e o que o REP decide na janela do pedido. Envio simulado não saiu de verdade.",
    };
  } catch (e) {
    return { ...respostaDoErroDePedido(e) };
  }
}

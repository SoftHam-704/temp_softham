/**
 * PAINEL DA FILA DE CONSOLIDAÇÃO (C1, só leitura): os pedidos em `Q` («Aguardando consolidação») agrupados por
 * cliente × indústria, com o total do grupo contra o pedido mínimo da indústria. Porta de `consolidation-stats` do V1
 * (`orders.controller.ts:836-855`) com o escopo que o V1 não tinha (autoria + indústrias do vendedor). Transação
 * `READ ONLY`; a tela só exibe: todo número e frase saem prontos daqui. A ação «Consolidar» é a C2 (não existe ainda).
 * Lei VENDAS: nenhuma palavra de comissão.
 */
import type { Request } from "express";
import {
  escopoDeCarteira,
  opcoesDeEscopo,
  type LeitorSql,
} from "../../shared/scope";
import { pedidoAutoriaClause } from "../../shared/carteira";
import { montarGrupo, type GrupoDaFila } from "./pedido.regras";
import { emLeitura, usuarioDaRequisicao } from "./pedido.leitura";
import type { Cx } from "./pedido.repositorio";

export const LIMITE_FILA = 500;

export interface FilaDeConsolidacao {
  grupos: GrupoDaFila[];
  truncado: boolean;
  limite: number;
  vazio: string;
  /** a fila não é venda (V1: `Q` fora de `P/F`); aviso fixo do painel */
  aviso: string;
}

/**
 * O recorte da fila (autoria + indústrias do vendedor; sem vínculo = nada; master vê tudo), com o alias `p` de `pedidos`.
 * UMA fonte: o painel (C1) e a consolidação (C2: prévia e conferência «a lista é a fila de hoje») usam a mesma.
 */
export async function clausulaDaFila(
  req: Request,
  cx: Cx,
  user: { userId: number; role: string | undefined },
): Promise<{ sql: string; params: unknown[] }> {
  const leitor = cx as unknown as LeitorSql;
  const escopo = await escopoDeCarteira(
    user.userId,
    user.role,
    leitor,
    opcoesDeEscopo(req),
  );
  const params: unknown[] = [];
  const autoria = await pedidoAutoriaClause(req, params, "p", {
    escopo,
    leitor,
  });
  let industrias = "";
  if (
    escopo.modo === "vazio" ||
    (escopo.modo === "restrito" && escopo.venId === null)
  ) {
    industrias = " AND FALSE";
  } else if (escopo.modo === "restrito") {
    params.push(escopo.venId);
    const n = params.length;
    industrias = ` AND (NOT EXISTS (SELECT 1 FROM vendedor_ind WHERE vin_codigo = $${n})
        OR p.ped_industria IN (SELECT vin_industria FROM vendedor_ind WHERE vin_codigo = $${n}))`;
  }
  return { sql: `${autoria}${industrias}`, params };
}

export async function filaDeConsolidacao(
  req: Request,
): Promise<FilaDeConsolidacao> {
  const user = usuarioDaRequisicao(req);
  return emLeitura(req, async (cx) => {
    const { sql: recorte, params } = await clausulaDaFila(req, cx, user);
    const r = await cx.query(
      `SELECT p.ped_cliente::text AS cliente, COALESCE(c.cli_nomred, c.cli_nome, '') AS cliente_nome,
              p.ped_industria::text AS industria, COALESCE(f.for_nomered, f.for_nome, '') AS industria_nome,
              count(*)::text AS pedidos,
              string_agg(p.ped_pedido, ',' ORDER BY p.ped_data, p.ped_pedido) AS numeros,
              to_char(min(p.ped_data), 'DD/MM/YYYY') AS mais_antigo,
              COALESCE(sum(p.ped_totliq::numeric), 0)::numeric(14,2)::text AS total,
              max(COALESCE(f.for_min_order, 0))::numeric(14,2)::text AS minimo
         FROM pedidos p
         LEFT JOIN clientes c ON c.cli_codigo = p.ped_cliente
         LEFT JOIN fornecedores f ON f.for_codigo = p.ped_industria
        WHERE p.ped_situacao = 'Q'${recorte}
        GROUP BY p.ped_cliente, c.cli_nomred, c.cli_nome, p.ped_industria, f.for_nomered, f.for_nome
        ORDER BY min(p.ped_data), p.ped_cliente, p.ped_industria
        LIMIT ${LIMITE_FILA + 1}`,
      params,
    );
    const linhas = r.rows as Record<string, string | null>[];
    return {
      grupos: linhas.slice(0, LIMITE_FILA).map((l) =>
        montarGrupo({
          cliente: Number.parseInt(l.cliente!, 10),
          clienteNome: l.cliente_nome ?? "",
          industria: Number.parseInt(l.industria!, 10),
          industriaNome: l.industria_nome ?? "",
          pedidos: Number.parseInt(l.pedidos!, 10),
          numeros: (l.numeros ?? "").split(","),
          maisAntigo: l.mais_antigo!,
          total: l.total ?? "0.00",
          minimo: l.minimo,
        }),
      ),
      truncado: linhas.length > LIMITE_FILA,
      limite: LIMITE_FILA,
      vazio: "Nenhum pedido aguardando consolidação.",
      aviso:
        "Pedidos na fila ainda não são venda: ficam fora das suas vendas até serem consolidados.",
    };
  });
}

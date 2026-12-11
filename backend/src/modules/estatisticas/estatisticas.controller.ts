/**
 * `POST /estatisticas/vendas/pivot` — o cubo de Vendas do motor de pivot.
 *
 * Recebe uma ESPEC (dimensões, medidas, filtros), valida contra a lista branca, constrói o SQL e devolve as
 * linhas PLANAS com a máscara `GROUPING` — o `pivotize` do front as organiza. É uma LEITURA (POST só porque a
 * espec é grande): transação `READ ONLY`, `statement_timeout` e `work_mem` fixos, e TETOS de tamanho.
 *
 * ── Tetos (medidos pelo `dba` no lab, 02/10/2026) ──────────────────────────
 * Sem produto/grupo (caminho PEDIDO) o maior resultado medido tem 4,5 mil linhas e roda em < 0,8 s: sem guarda.
 * Com produto/grupo (caminho ITEM) o resultado pode passar de 40 mil linhas e 12 MB: uma consulta-guarda conta o
 * tamanho ANTES (0,7–2,1 s) e RECUSA com mensagem em vez de agregar e serializar. NÃO se usa a estimativa do
 * planner (errou 160× com as estatísticas velhas) nem a contagem do cadastro de produtos (a fila de
 * identificação tem códigos que não estão no cadastro). O top-N com "(demais)" ainda NÃO foi provado, por isso
 * acima do teto o servidor recusa — nunca trunca em silêncio.
 */
import { Request, Response } from "express";
import { db } from "../../shared/db";
import { ErroDeEspec, lerEspec, type EspecCubo } from "./cuboVendas.espec";
import {
  construirConsulta,
  mapearLinhas,
  type ConsultaCubo,
} from "./cuboVendas.sql";
import { LISTA_BRANCA } from "./cuboVendas.listaBranca";
import { chaveDoCubo, lembrarCubo } from "./cuboCache";
import { lerPedidoDeAnalise, montarAnalise } from "./pivot/analise";
import type { LinhaCubo } from "./pivot/tipos";

export const TETOS = {
  /** Folhas do resultado (o total com subtotais fica ≤ ~48 mil). */
  folhas: 40_000,
  /** Linhas × colunas da grade densa. */
  celulas: 200_000,
  colunas: 120,
  /** Rede de segurança depois de executar. */
  linhasResultado: LISTA_BRANCA.limites.tetoLinhasResultado,
} as const;

/** Avisos que a TELA precisa mostrar quando a dimensão entra no pivot (verdades que não são óbvias). */
const AVISO_DA_DIMENSAO: Record<string, string> = {
  grupo_produto:
    "O grupo de produto é o do cadastro ATUAL, não o da época da venda.",
  vendedor_carteira:
    "A carteira é a ATUAL do cliente, não a da época do pedido.",
  rede: "Rede é texto livre do cadastro; clientes sem rede aparecem em “(sem rede)”.",
  produto:
    "Produto sem cadastro aparece como “(não cadastrado)” e vai para a fila de identificação.",
  ano: "Pedidos com data inválida (antes de 1990) aparecem em “(data inválida)”.",
  trimestre:
    "Pedidos com data inválida (antes de 1990) aparecem em “(data inválida)”.",
  mes: "Pedidos com data inválida (antes de 1990) aparecem em “(data inválida)”.",
};

const fmt = (n: number) => n.toLocaleString("pt-BR");

type ResultadoDoCubo = {
  c: ConsultaCubo;
  rows: Array<Record<string, unknown>>;
  tamanho: { folhas: number; linhas: number; colunas: number } | null;
};

/**
 * Roda UMA espec no cubo: leitura pura, com rédea, guarda de tamanho e tetos. É o único caminho ao banco dos mapas
 * de Vendas (o pivot e a ponte trimestral): nenhum mapa abre consulta própria. Com cache de 60 s (`cuboCache.ts`): a
 * mesma pergunta, do mesmo usuário e tenant, não volta ao banco; trocar só a ANÁLISE (ABC, Comparar, ordenação) não
 * muda a espec do SQL e por isso cai no cache.
 */
export function executarCubo(
  req: Request,
  espec: EspecCubo,
): Promise<ResultadoDoCubo> {
  return lembrarCubo(
    chaveDoCubo(req, espec),
    () => consultarCubo(req, espec),
    (r) => r.rows.length,
  );
}

async function consultarCubo(
  req: Request,
  espec: EspecCubo,
): Promise<ResultadoDoCubo> {
  const c = construirConsulta(espec);
  const { rows, tamanho } = await db(req).transaction(async (client) => {
    /* Leitura pura, com rédea: nada aqui escreve e nada aqui trava o banco da frota. */
    await client.query("SET TRANSACTION READ ONLY");
    await client.query(
      `SET LOCAL statement_timeout = '${LISTA_BRANCA.limites.statementTimeout}'`,
    );
    await client.query(
      `SET LOCAL work_mem = '${LISTA_BRANCA.limites.workMem}'`,
    );

    let tam: { folhas: number; linhas: number; colunas: number } | null = null;
    if (c.guarda) {
      const g = (await client.query(c.guarda.sql, c.guarda.params))
        .rows[0] as Record<string, unknown>;
      tam = {
        folhas: Number(g.folhas),
        linhas: Number(g.linhas),
        colunas: Number(g.colunas),
      };
      if (tam.folhas > TETOS.folhas) {
        throw new ErroDeEspec(
          `Esta combinação geraria ${fmt(tam.folhas)} linhas (o limite é ${fmt(TETOS.folhas)}). Restrinja o período, a indústria ou o grupo de produto.`,
          422,
        );
      }
      if (tam.colunas > TETOS.colunas) {
        throw new ErroDeEspec(
          `Esta combinação geraria ${fmt(tam.colunas)} colunas (o limite é ${TETOS.colunas}). Use um período menor ou outra dimensão nas colunas.`,
          422,
        );
      }
      const celulas = tam.linhas * Math.max(tam.colunas, 1);
      if (celulas > TETOS.celulas) {
        throw new ErroDeEspec(
          `A grade teria ${fmt(celulas)} células (o limite é ${fmt(TETOS.celulas)}). Restrinja os filtros.`,
          422,
        );
      }
    }
    const r = await client.query(c.sql, c.params);
    return { rows: r.rows as Array<Record<string, unknown>>, tamanho: tam };
  });

  if (rows.length > TETOS.linhasResultado) {
    throw new ErroDeEspec(
      `O resultado tem ${fmt(rows.length)} linhas (o limite é ${fmt(TETOS.linhasResultado)}). Restrinja os filtros.`,
      422,
    );
  }

  return { c, rows, tamanho };
}

export async function pivotVendasHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const espec = lerEspec(req.body);
    /* A análise (Curva ABC, Δ, frases) é ADITIVA: só vem se o pedido a trouxe (E3b); validada ANTES de ir ao banco. */
    const pedidoAnalise = lerPedidoDeAnalise(req.body);
    if (pedidoAnalise && !espec.medidas.includes(pedidoAnalise.medida))
      throw new ErroDeEspec(
        "A medida principal da análise precisa estar entre as medidas pedidas.",
      );
    const t0 = Date.now();
    const { c, rows, tamanho } = await executarCubo(req, espec);
    const cubo = mapearLinhas(rows, c);

    const avisos = [
      ...new Set(
        [...espec.linhas, ...espec.colunas]
          .map((id) => AVISO_DA_DIMENSAO[id])
          .filter(Boolean),
      ),
    ];
    if (
      espec.filtros.mesmo_periodo &&
      espec.filtros.data_ini &&
      espec.filtros.data_fim
    ) {
      const dm = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
      avisos.push(
        `Mesmo período em todos os anos: só entra o trecho de ${dm(espec.filtros.data_ini)} a ${dm(espec.filtros.data_fim)} de cada ano — o ano corrente parcial é comparado com o mesmo trecho dos anteriores.`,
      );
    }

    res.json({
      success: true,
      data: cubo,
      ...(pedidoAnalise
        ? {
            analise: montarAnalise(
              cubo as unknown as LinhaCubo[],
              {
                linhas: espec.linhas,
                colunas: espec.colunas,
                medidas: espec.medidas,
                filtros: espec.filtros,
              },
              pedidoAnalise,
            ),
          }
        : {}),
      meta: {
        linhas: rows.length,
        tempoMs: Date.now() - t0,
        caminho: c.nivelItem ? "item" : "pedido",
        guarda: tamanho,
        avisos,
        listaBranca: LISTA_BRANCA.versao,
      },
    });
  } catch (error: any) {
    if (error instanceof ErroDeEspec) {
      res.status(error.status).json({
        success: false,
        code: error.status === 422 ? "CUBO_RECUSADO" : "ESPEC_INVALIDA",
        message: error.message,
      });
      return;
    }
    if (error?.code === "57014") {
      res.status(504).json({
        success: false,
        code: "CUBO_LENTO",
        message:
          "A consulta demorou demais. Restrinja o período, a indústria ou o grupo de produto.",
      });
      return;
    }
    console.error("❌ [ESTATISTICAS] vendas/pivot:", error?.message ?? error);
    res.status(500).json({
      success: false,
      message: "Não foi possível montar o mapa agora.",
    });
  }
}

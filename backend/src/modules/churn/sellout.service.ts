import { pedidoTemItensSQL } from "../../shared/pedidoComItens";
import type { Request } from "express";
import { db } from "../../shared/db";
import { buildIndustryScope } from "../../shared/orderScope";
import { carteiraClienteClause } from "../../shared/carteira";
import { brlRedondo } from "../../shared/formatoBR";

/* ============================================================================
   SELL-OUT × SELL-IN — o que o cliente REVENDEU contra o que ele COMPROU.

   Entrega 5 da Carteira (`corpus/referencia/crm-projeto/crm-07-proposta-v2`).

   ── POR QUE ISTO VALE ─────────────────────────────────────────────────────
   `crm_sellout` é o ativo que o levantamento mandou não reimplementar: 1.157
   registros, **R$ 77,3 milhões**, mensal, desde 2023, 70 clientes × 8
   indústrias. Vem da indústria — o REP não digita nada.

   Sozinho ele é um número. Cruzado com o sell-in (nossos pedidos), vira duas
   perguntas que nenhum relatório do V1 responde:

     ① VENDEU E ENCALHOU — comprou muito de nós e revendeu pouco. O estoque
       está parado na prateleira dele. Vender MAIS agora é empurrar problema:
       o próximo pedido não vem, e ninguém entende por quê.

     ② REVENDEU E NÃO REPÔS — girou muito e comprou pouco de nós. O giro
       existe, e quem está abastecendo é o CONCORRENTE. É espaço de prateleira
       sendo perdido em tempo real.

   O ② é o mais valioso: é dinheiro que já foi provado que existe naquele
   ponto de venda, indo para outro fornecedor.

   ── ⚠️ A ARMADILHA QUE ESTE SERVIÇO SE RECUSA A CAIR ──────────────────────
   Medido em 2026-08-26: **só 8 das 14 indústrias têm sell-out**. PRODUFLEX,
   BASTON, BROSOL, CESTARI, EXCELITE, VCLEAN e as duas BSL têm **zero**.

   Se a conta ignorar isso, toda venda dessas 8 indústrias vira "encalhe"
   automático — sell-out zero porque a indústria NÃO MANDA o dado, não porque
   o cliente não revendeu. Seria acusar o cliente com base na ausência de
   informação, e é exatamente a doença que medimos no `vis_valido`.

   Por isso o cálculo só considera pares cliente×indústria onde a indústria
   TEM sell-out, e o retorno DIZ quantas ficaram de fora e quais.

   ── ⚠️ A SEGUNDA ARMADILHA — e eu CAÍ nela antes de medir ─────────────────
   Proteger a ausência no nível da INDÚSTRIA não basta: a indústria pode mandar
   sell-out e **não reportar aquele CLIENTE específico**. Medido: dos 277
   clientes com pedido nos 12 meses, só **46 aparecem no sell-out** — 83% não
   são reportados por ninguém.

   A primeira versão deste serviço classificou a REDE ANCORA MG como *"estoque
   parado na prateleira"* com R$ 4,6 mi de sell-in — e ela tem **ZERO linhas de
   sell-out, de indústria nenhuma**. Não é encalhe: é ausência de dado. Acusar
   o cliente pelo silêncio da indústria é a doença do `vis_valido` outra vez,
   só que com o nome de outra pessoa.

   Daí o sinal `SEM_DADO_DO_CLIENTE`: separado, contado, e NUNCA somado ao
   valor encalhado.

   ── A LEI DA BASE CURTA (RECADO-DO-V1-2026-08-26 §1) ──────────────────────
   AMPRI tem 4 meses de sell-out; WELLFAR tem 3. Comparar 12 meses de sell-in
   com 4 de sell-out produz "encalhe" que é só janela desalinhada. Cada linha
   carrega `mesesDeSellout` e a `baseCurta` fica explícita — com base curta,
   dizer "não sei ainda" vale mais que inventar precisão.
   ============================================================================ */

export type SinalSellout =
  | "ENCALHOU"
  | "GIRANDO_SEM_REPOR"
  | "EQUILIBRADO"
  /** A indústria manda sell-out, mas NÃO reporta ESTE cliente. Ausência de
   *  informação — jamais "encalhe". Ver a armadilha #2 no cabeçalho. */
  | "SEM_DADO_DO_CLIENTE";

export interface ParSellout {
  clienteId: number;
  cliente: string;
  industriaId: number;
  industria: string;
  /** O que o cliente comprou de nós na janela (R$). */
  sellIn: number;
  /** Peças e pedidos DISTINTOS que ele comprou de nós na janela (E3a). A revenda só existe em R$: giro e sinal seguem em valores. */
  sellInPecas: number;
  sellInPedidos: number;
  /** O que ele revendeu, segundo a indústria (R$). */
  sellOut: number;
  /** sellOut ÷ sellIn. 1,0 = girou tudo que comprou. Null sem base. */
  giro: number | null;
  sinal: SinalSellout;
  /** Meses distintos de sell-out DESTA indústria — o denominador da confiança. */
  mesesDeSellout: number;
  /** `true` = menos de 6 meses de sell-out: o número é indicativo, não veredito. */
  baseCurta: boolean;
  /** A frase pronta. A tela e a IRIS falam, não recalculam. */
  motivo: string;
}

/** Abaixo disto o giro é "encalhe": revendeu menos da metade do que comprou. */
const GIRO_BAIXO = 0.5;
/** Acima disto está girando mais do que repõe conosco. */
const GIRO_ALTO = 1.5;
/** Mínimo de meses de sell-out para tratar o número como veredito, não indício. */
const MESES_PARA_CONFIAR = 6;

function classificar(
  sellIn: number,
  sellOut: number,
  clienteReportado: boolean,
): { sinal: SinalSellout; giro: number | null } {
  /* A GUARDA QUE FALTAVA: sem o cliente na base de sell-out, não há o que
     comparar. Zero aqui é silêncio da indústria, não prateleira parada. */
  if (!clienteReportado) return { sinal: "SEM_DADO_DO_CLIENTE", giro: null };
  if (sellIn <= 0) {
    // Revendeu e não comprou nada de nós na janela — o caso mais gritante do ②.
    return {
      sinal: sellOut > 0 ? "GIRANDO_SEM_REPOR" : "EQUILIBRADO",
      giro: null,
    };
  }
  const giro = sellOut / sellIn;
  if (giro < GIRO_BAIXO) return { sinal: "ENCALHOU", giro };
  if (giro > GIRO_ALTO) return { sinal: "GIRANDO_SEM_REPOR", giro };
  return { sinal: "EQUILIBRADO", giro };
}

/* Era `style:"currency"` com zero casas — mesma forma, mas emitindo U+00A0
   entre o `R$` e o número, o que fazia este texto diferir byte a byte dos
   outros. Um dono, um espaço: `shared/formatoBR.ts`. */
const brl = brlRedondo;

function redigir(p: Omit<ParSellout, "motivo">): string {
  const ressalva = p.baseCurta
    ? ` ⚠️ Só ${p.mesesDeSellout} ${p.mesesDeSellout === 1 ? "mês" : "meses"} de sell-out desta indústria — indício, não veredito.`
    : "";

  if (p.sinal === "ENCALHOU") {
    const pct = p.giro === null ? "" : ` (${Math.round(p.giro * 100)}%)`;
    return `Comprou ${brl(p.sellIn)} e revendeu ${brl(p.sellOut)}${pct}. O estoque está parado na prateleira dele — vender mais agora empurra o problema para o próximo pedido.${ressalva}`;
  }
  if (p.sinal === "GIRANDO_SEM_REPOR") {
    if (p.sellIn <= 0) {
      return `Revendeu ${brl(p.sellOut)} e NÃO comprou nada de nós na janela. O giro existe e quem abastece é o concorrente.${ressalva}`;
    }
    return `Revendeu ${brl(p.sellOut)} e comprou só ${brl(p.sellIn)}. Está girando mais do que repõe conosco — espaço de prateleira indo para o concorrente.${ressalva}`;
  }
  if (p.sinal === "SEM_DADO_DO_CLIENTE") {
    return `Comprou ${brl(p.sellIn)}, mas a ${p.industria} não reporta o sell-out deste cliente — não dá para dizer se girou ou encalhou. Sem informação não é o mesmo que sem giro.`;
  }
  return `Compra e revenda em equilíbrio: ${brl(p.sellIn)} contra ${brl(p.sellOut)}.${ressalva}`;
}

export interface AnaliseSellout {
  pares: ParSellout[];
  resumo: {
    paresAnalisados: number;
    encalhou: number;
    girandoSemRepor: number;
    equilibrado: number;
    /** Comprou, mas a indústria não reporta este cliente. NÃO é encalhe. */
    semDadoDoCliente: number;
    /** R$ girando sem reposição — o dinheiro que está indo para o concorrente. */
    valorGirandoSemRepor: number;
    /** R$ parado na prateleira do cliente. */
    valorEncalhado: number;
  };
  cobertura: {
    janelaMeses: number;
    industriasComSellout: number;
    /** ⚠️ As que NÃO mandam sell-out: toda venda delas ficou FORA da análise. */
    industriasSemSellout: string[];
    paresForaPorFaltaDeSellout: number;
  };
}

export async function analisarSellout(
  req: Request,
  opts: { janelaMeses?: number; limite?: number } = {},
): Promise<AnaliseSellout> {
  const janela =
    opts.janelaMeses && opts.janelaMeses > 0 ? opts.janelaMeses : 12;
  const limite = opts.limite && opts.limite > 0 ? opts.limite : 100;

  const params: unknown[] = [janela];
  const escopo = await buildIndustryScope(req, "f.for_codigo", params);
  /* Carteira de CLIENTES (não só de indústrias): o operador restrito só vê o sell-out dos clientes dele. */
  const roster = await carteiraClienteClause(req, params, "c.cli_vendedor");

  const { rows } = await db(req).query<{
    cli: number;
    cliente: string;
    ind: number;
    industria: string;
    sell_in: string;
    sell_in_pecas: string;
    sell_in_pedidos: number;
    sell_out: string;
    meses_sellout: number;
    cliente_reportado: boolean;
  }>(
    `
    WITH janela AS (
      SELECT (date_trunc('month', CURRENT_DATE) - ($1 || ' months')::interval)::date AS inicio
    ),
    /* Só indústrias que DE FATO mandam sell-out. É esta CTE que impede a
       acusação injusta: sem ela, quem não manda dado vira "encalhe". */
    /* Clientes que a base de sell-out conhece — de QUALQUER indústria e em
       QUALQUER período. Não usa a janela de propósito: o que se pergunta aqui
       é "esta indústria reporta este cliente?", não "reportou nos 12 meses". */
    cliente_reportado AS (
      SELECT DISTINCT cli_codigo, for_codigo FROM crm_sellout
    ),
    com_sellout AS (
      -- GROUP BY, nao window function: COUNT(DISTINCT ...) OVER (...) nao
      -- existe no Postgres ("DISTINCT is not implemented for window
      -- functions") -- erro que so aparece em execucao, nao na compilacao.
      SELECT for_codigo, COUNT(DISTINCT periodo)::int AS meses
      FROM crm_sellout
      GROUP BY for_codigo
    ),
    so AS (
      SELECT s.cli_codigo AS cli, s.for_codigo AS ind, SUM(s.valor)::numeric AS v
      FROM crm_sellout s, janela j
      WHERE s.periodo >= j.inicio
      GROUP BY 1, 2
    ),
    si AS (
      SELECT p.ped_cliente AS cli, p.ped_industria AS ind, SUM(p.ped_totliq)::numeric AS v,
             COUNT(*)::int AS ped,   -- pedidos DISTINTOS (PK pedido + indústria) do par (E3a)
             SUM(q.q)::numeric AS pc
      FROM pedidos p
      CROSS JOIN janela j
      LEFT JOIN LATERAL (
        SELECT SUM(i.ite_quant) AS q FROM itens_ped i
         WHERE i.ite_pedido = p.ped_pedido AND i.ite_industria = p.ped_industria
      ) q ON TRUE
      WHERE p.ped_data >= j.inicio
        AND p.ped_situacao IN ('P', 'F')
        AND ${pedidoTemItensSQL("p")}
      GROUP BY 1, 2
    )
    SELECT
      COALESCE(so.cli, si.cli)                        AS cli,
      c.cli_nome                                      AS cliente,
      COALESCE(so.ind, si.ind)                        AS ind,
      COALESCE(f.for_nomered, f.for_nome, '—')        AS industria,
      COALESCE(si.v, 0)::numeric                      AS sell_in,
      COALESCE(si.pc, 0)::numeric                     AS sell_in_pecas,
      COALESCE(si.ped, 0)::int                        AS sell_in_pedidos,
      COALESCE(so.v, 0)::numeric                      AS sell_out,
      cs.meses::int                                   AS meses_sellout,
      (cr.cli_codigo IS NOT NULL)                     AS cliente_reportado
    FROM so
    FULL OUTER JOIN si ON si.cli = so.cli AND si.ind = so.ind
    JOIN com_sellout cs ON cs.for_codigo = COALESCE(so.ind, si.ind)
    JOIN clientes c     ON c.cli_codigo  = COALESCE(so.cli, si.cli)
    JOIN fornecedores f ON f.for_codigo  = COALESCE(so.ind, si.ind)
    LEFT JOIN cliente_reportado cr
           ON cr.cli_codigo = COALESCE(so.cli, si.cli)
          AND cr.for_codigo = COALESCE(so.ind, si.ind)
    WHERE (COALESCE(si.v, 0) > 0 OR COALESCE(so.v, 0) > 0)
      ${escopo.clause}${roster}
    ORDER BY GREATEST(COALESCE(so.v, 0), COALESCE(si.v, 0)) DESC
    LIMIT ${limite}
    `,
    escopo.params,
  );

  const pares: ParSellout[] = rows.map((r) => {
    const sellIn = Number(r.sell_in) || 0;
    const sellOut = Number(r.sell_out) || 0;
    const { sinal, giro } = classificar(sellIn, sellOut, r.cliente_reportado);
    const parcial: Omit<ParSellout, "motivo"> = {
      clienteId: r.cli,
      cliente: r.cliente,
      industriaId: r.ind,
      industria: r.industria,
      sellIn,
      sellInPecas: Math.round(Number(r.sell_in_pecas) || 0),
      sellInPedidos: Number(r.sell_in_pedidos) || 0,
      sellOut,
      giro,
      sinal,
      mesesDeSellout: r.meses_sellout,
      baseCurta: r.meses_sellout < MESES_PARA_CONFIAR,
    };
    return { ...parcial, motivo: redigir(parcial) };
  });

  /* A cobertura NÃO é decoração: é o que impede a tela de mentir por omissão.
     "Filtrar é certo, filtrar em silêncio não é" (RECADO-DO-V1 §2). */
  const semSellout = await db(req).query<{ nome: string }>(
    `SELECT COALESCE(for_nomered, for_nome, '—') AS nome
       FROM fornecedores
      WHERE for_codigo NOT IN (SELECT DISTINCT for_codigo FROM crm_sellout)
      ORDER BY 1`,
  );
  const comSellout = await db(req).query<{ n: string }>(
    `SELECT COUNT(DISTINCT for_codigo) AS n FROM crm_sellout`,
  );
  const foraPorFalta = await db(req).query<{ n: string }>(
    `SELECT COUNT(*) AS n FROM (
       SELECT DISTINCT p.ped_cliente, p.ped_industria
         FROM pedidos p
        WHERE p.ped_data >= (date_trunc('month', CURRENT_DATE) - ($1 || ' months')::interval)::date
          AND p.ped_situacao IN ('P','F')
          AND ${pedidoTemItensSQL("p")}
          AND p.ped_industria NOT IN (SELECT DISTINCT for_codigo FROM crm_sellout)
     ) t`,
    [janela],
  );

  return {
    pares,
    resumo: {
      paresAnalisados: pares.length,
      encalhou: pares.filter((p) => p.sinal === "ENCALHOU").length,
      girandoSemRepor: pares.filter((p) => p.sinal === "GIRANDO_SEM_REPOR")
        .length,
      equilibrado: pares.filter((p) => p.sinal === "EQUILIBRADO").length,
      /** Comprou, mas a indústria não reporta este cliente. NÃO é encalhe. */
      semDadoDoCliente: pares.filter((p) => p.sinal === "SEM_DADO_DO_CLIENTE")
        .length,
      valorGirandoSemRepor: pares
        .filter((p) => p.sinal === "GIRANDO_SEM_REPOR")
        .reduce((s, p) => s + p.sellOut, 0),
      valorEncalhado: pares
        .filter((p) => p.sinal === "ENCALHOU")
        .reduce((s, p) => s + (p.sellIn - p.sellOut), 0),
    },
    cobertura: {
      janelaMeses: janela,
      industriasComSellout: Number(comSellout.rows[0]?.n ?? 0),
      industriasSemSellout: semSellout.rows.map((r) => r.nome),
      paresForaPorFaltaDeSellout: Number(foraPorFalta.rows[0]?.n ?? 0),
    },
  };
}

/* Exposto para `test/sellout-regras.test.ts`: a classificação é o coração do
   serviço e o lugar onde já caí uma vez (ver a 2ª armadilha no cabeçalho). */
export const classificarParaTeste = classificar;
export const redigirParaTeste = redigir;

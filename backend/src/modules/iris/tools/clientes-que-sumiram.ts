/**
 * clientes_que_sumiram — comprou no período A e NÃO comprou no período B.
 *
 * ── Por que existe (Hamilton, na tela, 2026-08-29) ────────────────────────
 * Pergunta: *"quais clientes meus compraram em 2025 e sumiram em 2026?"*
 *
 * Não havia tool para isso. A IRIS fez o que sobrou: chamou `ranking_clientes`
 * de 2025, recebeu **57 linhas** com todo mundo que comprou, e aplicou o
 * "sumiu" DE CABEÇA, escrevendo a lista à mão no texto. O resultado tinha a
 * contradição embutida na própria resposta:
 *
 *   "4. FORTBRAS AUTOPECAS CONTAGEM (este cliente comprou em 2025, mas também
 *    realizou compras em 2026, então não conta como sumido)"
 *
 * Ela listou como sumido e explicou no parêntese que não era. E o total saiu
 * 17 quando o banco diz **16** — errou por um, com o erro visível no texto.
 *
 * É a lei 2 sendo violada por falta de ferramenta: *"todo número que você
 * disser vem de uma linha devolvida por uma tool"*. Sem a tool, ela calcula.
 *
 * ── O que ela responde, e o que NÃO responde ──────────────────────────────
 * Responde ausência ENTRE DOIS PERÍODOS — a pergunta que nenhuma outra faz:
 *   · `clientes_em_risco` mede ritmo individual e atraso (churn relativo);
 *   · `clientes_nunca_compraram` isola quem nunca começou;
 *   · esta isola quem **estava e não está** num recorte que o REP escolheu.
 *
 * São três filas de trabalho diferentes: reconquista por ritmo, prospecção, e
 * reconquista por recorte. A terceira é a que o REP pede quando fecha o ano.
 *
 * ── A definição de "sumiu" ────────────────────────────────────────────────
 * Comprou em A (pelo menos um pedido) e **zero** pedidos em B. Não é "comprou
 * menos": é ausência. Quem caiu 90% continua fora daqui — isso é churn.
 *
 * ⚠️ Sem `WHERE situacao IN ('P','F')` aqui, e isso é DE PROPÓSITO. A view
 * `v_iris_vendas_industria` já filtra `ped_situacao IN ('P','F')` no corpo dela, e ainda
 * TRADUZ a coluna para 'Em aberto'/'Faturado'. Repetir o filtro com os códigos
 * crus não casa com nada: a primeira versão desta tool devolveu ZERO linhas
 * por isso, em silêncio. Filtro redundante não é inofensivo quando a coluna
 * mudou de vocabulário no caminho.
 */
import { runScopedQuery } from "../../../shared/iris-sql-runner";
import { dataISO } from "../../../shared/dataISO";
import { clienteEnderecavelSQL } from "../../../shared/clienteAtivo";
import { checkContext, ToolContext } from "./ctx";
import {
  marcaDoRecorte,
  naCarteiraSQL,
  recorteDeCarteira,
} from "./_carteira-propria";

const DICA =
  "Informe os dois períodos: `de` (quando ele comprava) e `ate` (quando sumiu). " +
  "Aceita ano ('2025') ou intervalo ('2025-01-01..2025-06-30').";

export const CLIENTES_QUE_SUMIRAM_TOOL = {
  name: "clientes_que_sumiram",
  description:
    "Clientes que compraram num período e NÃO compraram no período seguinte — " +
    "'comprou em 2025 e sumiu em 2026', 'quem parou de comprar este ano', " +
    "'quem eu perdi'. Devolve a lista com o que cada um faturava antes, para o " +
    "REP saber quanto vale reconquistar. " +
    "NÃO use para: quem nunca comprou (use `clientes_nunca_compraram`), " +
    "quem está esfriando pelo ritmo (use `clientes_em_risco`), nem para " +
    "comparar faturamento entre anos (use `comparar_anos`). " +
    /* 🔴 Sem esta linha ela PEDIA ESCLARECIMENTO em vez de chamar a tool
       ("preciso saber qual período específico de 2026"), mesmo com os dois
       anos escritos na pergunta. Campo obrigatório sem exemplo de
       preenchimento vira motivo para não usar a ferramenta. */
    "Os anos citados na pergunta JÁ SÃO os períodos: em 'comprou em 2025 e " +
    "sumiu em 2026', use periodo_base='2025' e periodo_ausencia='2026'. " +
    /* 🔴 Acrescentado em 29/09, medido com o Jev: "clientes que não compram há
       mais de 90 dias" tinha confiança 0,35–0,43 e `nenhuma_tool` à frente —
       a descrição só falava em ANOS. Mas `periodo_ausencia` aceita intervalo
       ISO desde sempre (`faixa()`), então prazo em dias SEMPRE coube aqui.

       ⚠️ Esta tool NÃO filtra por UF, e a descrição não diz que filtra: ela
       devolve a UF de cada cliente, e o recorte por estado é feito sobre as
       linhas devolvidas. Prometer filtro que não existe é o contrato que mente
       sobre a implementação (ver `desambiguacaoRedeCliente.test.ts`). */
    /* 🔴 08/12/2026 (P7, produção): para «sumiram nos últimos 90 dias» a IRIS montou as datas sozinha e pôs a
       ausência DEPOIS do último pedido; sem pedido no período, os 278 clientes do ano «sumiram» (R$ 73,7 mi, que
       eram as vendas do ano inteiro). Prazo em dias agora é `dias_sem_comprar`: a conta de data é do servidor. */
    "Prazo em DIAS — 'quem não compra há mais de 90 dias', 'quem sumiu nos " +
    "últimos 60 dias': use dias_sem_comprar=N e NÃO monte datas; o servidor " +
    "calcula a janela até hoje e a base dos 12 meses anteriores a ela. " +
    "A lista traz a UF de cada cliente. " +
    "Não pergunte ao REP qual mês: o ano inteiro é o padrão, e sem os " +
    "parâmetros a tool usa ano passado contra o atual. Chame primeiro.",
  input_schema: {
    type: "object",
    properties: {
      periodo_base: {
        type: "string",
        description:
          "Quando ele COMPRAVA. Ano ('2025') ou intervalo ISO ('2025-01-01..2025-06-30').",
      },
      periodo_ausencia: {
        type: "string",
        description:
          "Quando ele SUMIU. Mesmo formato. Precisa ser posterior ao base.",
      },
      dias_sem_comprar: {
        type: "integer",
        description:
          "Prazo em dias sem comprar ('há mais de 90 dias' → 90). Com ele, NÃO informe periodo_ausencia: " +
          "o servidor calcula a janela até hoje. periodo_base é opcional (padrão: os 12 meses anteriores).",
      },
      limite: {
        type: "integer",
        description: "Máximo de clientes na lista (padrão 50, teto 200).",
      },
    },
    /* 🔴 NENHUM campo obrigatório, e isso é DE PROPÓSITO.
       Com `required`, a IRIS pedia esclarecimento em vez de chamar a tool —
       duas vezes, com os dois anos escritos na pergunta ("preciso saber qual
       período específico de 2026"). Campo obrigatório dá ao modelo um motivo
       para NÃO usar a ferramenta, e aí ele responde de cabeça, que é o
       problema que esta tool veio resolver.
       Sem `required` + padrão explícito, ele chama primeiro e refina depois. */
    required: [],
    additionalProperties: false,
  },
} as const;

/** `2025` → 2025-01-01..2025-12-31 · `a..b` → a..b. `null` se não entender. */
function faixa(txt: string): { de: string; ate: string } | null {
  const t = String(txt ?? "").trim();

  const soAno = /^(20\d{2})$/.exec(t);
  if (soAno) return { de: `${soAno[1]}-01-01`, ate: `${soAno[1]}-12-31` };

  const intervalo = /^(\d{4}-\d{2}-\d{2})\s*\.\.\s*(\d{4}-\d{2}-\d{2})$/.exec(
    t,
  );
  if (intervalo) return { de: intervalo[1], ate: intervalo[2] };

  return null;
}

/** Soma dias a uma data `YYYY-MM-DD` em UTC (sem horário de verão no caminho). */
function somarDias(iso: string, dias: number): string {
  const [a, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(a, m - 1, d + dias)).toISOString().slice(0, 10);
}

const reais = (n: number) =>
  n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

/** Teto do `dias_sem_comprar`: dois anos. Acima disso a pergunta é outra (cliente perdido há muito). */
const DIAS_MAX = 730;

export type ClientesQueSumiramResult =
  | {
      periodo_base: { de: string; ate: string };
      periodo_ausencia: { de: string; ate: string };
      compraram_no_base: number;
      sumiram: number;
      /** Presente quando a janela veio de `dias_sem_comprar` (a conta de data foi do servidor). */
      dias_sem_comprar?: number;
      mostrando: number;
      truncado: boolean;
      valor_perdido: number;
      clientes: Array<Record<string, unknown>>;
      /* D-16/D-34: com o recorte, os totais acima são da EMPRESA e a lista é da carteira (a contagem dela vem aqui). */
      recorte?: "carteira_propria";
      aviso_recorte?: string;
      /** Os dois pares de números lado a lado, para o modelo não chamar o da empresa de «sua carteira» (P7b). */
      leitura_do_recorte?: string;
      na_carteira?: {
        compraram_no_base: number;
        sumiram: number;
        valor_perdido: number;
      };
    }
  | { erro: string; mensagem: string; dica: string };

export async function clientesQueSumiram(
  args: {
    periodo_base?: string;
    periodo_ausencia?: string;
    dias_sem_comprar?: number;
    limite?: number;
  },
  ctx: ToolContext,
): Promise<ClientesQueSumiramResult> {
  const erroCtx = checkContext(ctx, DICA);
  if (erroCtx) return erroCtx;

  /* Padrão quando a IRIS não informa: ano PASSADO contra o ATUAL — que é a
     pergunta que o REP faz em 9 de 10 vezes ("quem eu perdi este ano?"). */
  const anoAtual = new Date().getFullYear();
  const dias =
    args.dias_sem_comprar === undefined || args.dias_sem_comprar === null
      ? null
      : Math.trunc(Number(args.dias_sem_comprar));
  if (dias !== null && !(dias >= 1 && dias <= DIAS_MAX)) {
    return {
      erro: "dias_invalido",
      mensagem: `dias_sem_comprar precisa ser um número de 1 a ${DIAS_MAX}.`,
      dica: DICA,
    };
  }

  let base: { de: string; ate: string } | null;
  let ausencia: { de: string; ate: string } | null;
  if (dias !== null) {
    /* «Há N dias sem comprar» = nenhum pedido nos últimos N dias, HOJE incluído. `dataISO` usa a data LOCAL. */
    const hoje = dataISO(new Date()) as string;
    ausencia = { de: somarDias(hoje, -(dias - 1)), ate: hoje };
    base = args.periodo_base
      ? faixa(args.periodo_base)
      : { de: somarDias(ausencia.de, -365), ate: somarDias(ausencia.de, -1) };
  } else {
    base = faixa(args.periodo_base ?? String(anoAtual - 1));
    ausencia = faixa(args.periodo_ausencia ?? String(anoAtual));
  }
  if (!base || !ausencia) {
    return {
      erro: "periodo_invalido",
      mensagem:
        "Não entendi os períodos. Use ano ('2025') ou intervalo ('2025-01-01..2025-06-30').",
      dica: DICA,
    };
  }

  /* Ausência ANTES da base é pergunta ao contrário, e responder assim daria
     uma lista plausível e sem sentido. Recusa é melhor que resposta torta. */
  if (ausencia.de <= base.de) {
    return {
      erro: "periodos_fora_de_ordem",
      mensagem: `O período de ausência (${ausencia.de}) precisa vir DEPOIS do período base (${base.de}).`,
      dica: DICA,
    };
  }

  /* Base que ENTRA na ausência ('2026' contra os últimos 90 dias): o pedaço sobreposto sai da base. Não muda quem
     sumiu (o NOT EXISTS já exige zero pedido na ausência), mas «quantos compraram no período» deixa de contar a
     própria janela de ausência. Recortar é melhor que recusar: a recusa custaria outra volta ao modelo. */
  if (base.ate >= ausencia.de)
    base = { de: base.de, ate: somarDias(ausencia.de, -1) };

  /* 🔴 SEM DADO NÃO É SUMIÇO (P7, 08/12/2026). Ausência que começa depois do último pedido registrado não tem como
     ter pedido nenhum: TODO cliente da base «some», e o valor perdido vira a venda do período inteiro. Foi o que a
     tela mostrou («278 sumiram, R$ 73,7 mi»). A view é a mesma da consulta, então o último pedido é o que ela enxerga. */
  const ult = await runScopedQuery({
    sql: `SELECT MAX(v.data) AS ultima FROM v_iris_vendas_industria v`,
    params: [],
    tenantSchema: ctx.tenantSchema,
    vendedorId: ctx.vendedorId,
  });
  if (ult.ok === false) {
    return { erro: ult.reason, mensagem: ult.detail, dica: DICA };
  }
  const ultima = dataISO(
    (ult.rows[0] as Record<string, unknown> | undefined)?.ultima,
  );
  if (!ultima || ultima < ausencia.de) {
    return {
      erro: "ausencia_sem_vendas",
      mensagem: ultima
        ? `Não há vendas registradas depois de ${ultima.split("-").reverse().join("/")}: o período de ausência ` +
          `(${ausencia.de} a ${ausencia.ate}) começa depois disso, e sem dado não dá para dizer quem sumiu.`
        : "Não há vendas registradas para comparar.",
      dica:
        "Não diga que algum cliente sumiu nem informe valor perdido. Para prazo em dias, chame de novo com " +
        "dias_sem_comprar=N e sem datas. Se o período foi pedido assim pelo usuário, explique que ainda não há " +
        "vendas registradas nele.",
    };
  }

  const limite = Math.min(Math.max(Number(args.limite ?? 50) || 50, 1), 200);

  /* `NOT EXISTS` em vez de `NOT IN`: com NULL na subconsulta, `NOT IN` devolve
     conjunto vazio SEM erro — some com a resposta inteira em silêncio. */
  const porCarteira = recorteDeCarteira(ctx);
  const sql = `
    WITH base AS (
      SELECT v.cliente_id,
             MAX(v.cliente)                    AS cliente,
             MAX(v.cnpj)                       AS cnpj,
             MAX(v.uf)                         AS uf,
             SUM(v.valor)::float8              AS valor_antes,
             COUNT(DISTINCT v.pedido)::int     AS pedidos_antes,
             MAX(v.data)                       AS ultima_compra
        FROM v_iris_vendas_industria v
       WHERE v.data BETWEEN $1 AND $2
         /* 🔴 O AGRUPADOR DO LEGADO NÃO É CLIENTE (medido em produção,
            14/09/2026). A lista trouxe, entre 30 linhas:

              cliente: "INATIVOS" · cnpj: "01" · uf: "" · R$ 41.586,69

            É o registro "CLIENTES INATIVOS COM PEDIDOS" do legado — o
            churn.service.ts já tinha tropeçado nele e cravado a mesma
            régua (só CNPJ de 14 dígitos). Ocupava uma das 30 posições e
            somava no valor perdido, e o REP não tem para quem ligar.

            (Sem crase neste bloco: ele vive dentro de template literal — o
            mesmo aviso que o churn.service.ts deixou escrito, e que eu li
            hoje antes de cometer o erro assim mesmo.)

            O filtro é AQUI, no base, e não no sumidos: assim o
            base_total ("quantos compraram no período") também deixa de
            contar o agrupador. Filtrar depois de agregar deixaria o
            denominador torto — e denominador torto foi o erro que se
            repetiu três vezes nesta frente. */
         AND ${clienteEnderecavelSQL("v.cnpj")}
       GROUP BY v.cliente_id
    ),
    sumidos AS (
      SELECT b.* FROM base b
       WHERE NOT EXISTS (
         SELECT 1 FROM v_iris_vendas_industria d
          WHERE d.cliente_id = b.cliente_id
            AND d.data BETWEEN $3 AND $4
       )
    )
    ${
      porCarteira
        ? `, lista AS (
      SELECT s.* FROM sumidos s
       WHERE ${naCarteiraSQL("s.cliente_id")}
       ORDER BY s.valor_antes DESC
       LIMIT $5
    )
    SELECT l.*,
           (SELECT COUNT(*)::int FROM base)    AS base_total,
           (SELECT COUNT(*)::int FROM sumidos) AS sumidos_total,
           (SELECT COALESCE(SUM(valor_antes), 0)::float8 FROM sumidos) AS perdido_total,
           (SELECT COUNT(*)::int FROM base WHERE ${naCarteiraSQL("base.cliente_id")}) AS base_carteira,
           (SELECT COUNT(*)::int FROM sumidos WHERE ${naCarteiraSQL("sumidos.cliente_id")}) AS sumidos_carteira,
           (SELECT COALESCE(SUM(valor_antes), 0)::float8 FROM sumidos
             WHERE ${naCarteiraSQL("sumidos.cliente_id")}) AS perdido_carteira
      FROM (SELECT 1) um LEFT JOIN lista l ON true
     ORDER BY l.valor_antes DESC NULLS LAST`
        : `
    SELECT s.*,
           (SELECT COUNT(*)::int FROM base)    AS base_total,
           (SELECT COUNT(*)::int FROM sumidos) AS sumidos_total,
           (SELECT COALESCE(SUM(valor_antes), 0)::float8 FROM sumidos) AS perdido_total
      FROM sumidos s
     ORDER BY s.valor_antes DESC
     LIMIT $5`
    }
  `;

  const r = await runScopedQuery({
    sql,
    params: [base.de, base.ate, ausencia.de, ausencia.ate, limite],
    tenantSchema: ctx.tenantSchema,
    vendedorId: ctx.vendedorId,
  });
  if (r.ok === false) {
    return { erro: r.reason, mensagem: r.detail, dica: DICA };
  }

  /* Com o recorte a consulta SEMPRE devolve uma linha (os totais da empresa); sem cliente da carteira ela vem com
     `cliente_id` nulo. Os totais saem dela; a lista, só das que têm cliente. */
  const todas = r.rows as Array<Record<string, unknown>>;
  const linhas = porCarteira
    ? todas.filter((x) => x.cliente_id != null)
    : todas;

  /* Os totais vêm da JANELA, não do `length` — contar as linhas devolvidas
     depois do LIMIT e chamar isso de total é o bug do "200 vs 281", que já
     custou caro aqui: a IRIS afirma um número errado com confiança. */
  const base0 = porCarteira ? todas : linhas;
  const baseTotal = base0.length > 0 ? Number(base0[0].base_total) : 0;
  const sumidosTotal = base0.length > 0 ? Number(base0[0].sumidos_total) : 0;
  const perdido = base0.length > 0 ? Number(base0[0].perdido_total) : 0;
  const sumidosCarteira = porCarteira
    ? Number(base0[0]?.sumidos_carteira ?? 0)
    : 0;

  const naCarteira = porCarteira
    ? {
        compraram_no_base: Number(base0[0]?.base_carteira ?? 0),
        sumiram: sumidosCarteira,
        valor_perdido: Number(
          Number(base0[0]?.perdido_carteira ?? 0).toFixed(2),
        ),
      }
    : null;

  return {
    periodo_base: base,
    periodo_ausencia: ausencia,
    compraram_no_base: baseTotal,
    sumiram: sumidosTotal,
    ...(dias !== null ? { dias_sem_comprar: dias } : {}),
    mostrando: linhas.length,
    truncado: (porCarteira ? sumidosCarteira : sumidosTotal) > linhas.length,
    valor_perdido: Number(perdido.toFixed(2)),
    ...(naCarteira
      ? {
          ...marcaDoRecorte(ctx),
          na_carteira: naCarteira,
          leitura_do_recorte:
            `Na carteira do usuário: ${naCarteira.sumiram} clientes sumiram (${reais(naCarteira.valor_perdido)}). ` +
            `Na empresa: ${sumidosTotal} (${reais(Number(perdido.toFixed(2)))}). ` +
            "Ao dizer 'sua carteira', use os números da carteira.",
        }
      : {}),
    clientes: linhas.map((x) => ({
      cliente: x.cliente,
      cnpj: x.cnpj ?? "",
      uf: x.uf ?? "",
      valor: Number(Number(x.valor_antes).toFixed(2)),
      pedidos: Number(x.pedidos_antes),
      /* `dataISO`, não `String().slice(0,10)`: o pg devolve `Date` e o slice
         entregava "Wed Jan 14" — sem ano. Ver `shared/dataISO.ts`. */
      ultima_compra: dataISO(x.ultima_compra),
    })),
  };
}

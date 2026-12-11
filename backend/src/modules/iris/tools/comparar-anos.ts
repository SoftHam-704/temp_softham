/**
 * comparar_anos — este ano contra o passado (YoY), com a variação já calculada.
 *
 * ── Portada do V1 (2026-08-28) ────────────────────────────────────────────
 * Origem: `RepOne/backend/src/modules/iris/tools/comparar-anos.ts` (77 linhas).
 *
 * ── ⚠️ O AJUSTE DO RITO, e é o motivo desta tool existir separada ─────────
 * O V1 compara os anos INTEIROS. Perguntada em agosto, ele soma 12 meses de
 * 2025 contra 8 meses (e meio) de 2026 e apresenta a diferença como queda.
 *
 * Não é detalhe: é o mesmo erro de proxy que o estudo de DMAIC mediu neste
 * projeto e custou **31,4 pontos percentuais** numa comparação mês a mês. Aqui
 * o erro é maior ainda — comparar 12 meses com 8 é −33% garantido, mesmo num
 * ano em que o REP vendeu mais.
 *
 * Por isso `truncar_no_mesmo_dia` nasce **ligado**: quando o ano B ainda está
 * correndo, o ano A é cortado no mesmo dia do calendário. Comparação justa por
 * padrão, e a resposta diz explicitamente até que dia cada ano foi contado —
 * porque um número comparativo sem o recorte é um número que engana sozinho.
 *
 * Quem quiser o ano fechado contra o ano fechado pede `false` de propósito.
 */
import { runScopedQuery } from "../../../shared/iris-sql-runner";
import { dataISO } from "../../../shared/dataISO";
import { checkContext, ToolContext } from "./ctx";

export const COMPARAR_ANOS_TOOL = {
  name: "comparar_anos",
  description:
    "Compara dois anos em faturamento e peças, com a variação percentual pronta. Use para " +
    "'como está 2026 contra 2025', 'cresci ou caí este ano', 'comparativo anual'. Pode quebrar " +
    "por mês ou por indústria. Por padrão trunca o ano mais antigo no mesmo dia do ano em " +
    "curso — sem isso a comparação acusa queda falsa só porque o ano atual ainda não acabou.",
  input_schema: {
    type: "object",
    properties: {
      ano_a: {
        type: "number",
        description: "Ano base, o mais antigo (ex.: 2025).",
      },
      ano_b: {
        type: "number",
        description: "Ano comparado, o mais recente (ex.: 2026).",
      },
      agrupar_por: {
        type: "string",
        enum: ["mes", "industria", "nenhum"],
        description: "Quebra da comparação. Padrão: mes.",
      },
      industria: {
        type: "string",
        description: "Restringe a uma indústria (nome parcial).",
      },
      truncar_no_mesmo_dia: {
        type: "boolean",
        description:
          "Padrão TRUE: corta o ano A no mesmo dia até onde o ano B tem dado, para a " +
          "comparação ser justa. Só passe false para comparar anos fechados inteiros.",
      },
    },
    required: ["ano_a", "ano_b"],
  },
} as const;

const DICA = "Informe ano_a e ano_b (ex.: 2025 e 2026).";

const MESES = [
  "jan",
  "fev",
  "mar",
  "abr",
  "mai",
  "jun",
  "jul",
  "ago",
  "set",
  "out",
  "nov",
  "dez",
];

export async function compararAnos(
  input: {
    ano_a?: unknown;
    ano_b?: unknown;
    agrupar_por?: unknown;
    industria?: unknown;
    truncar_no_mesmo_dia?: unknown;
  },
  ctx: ToolContext,
) {
  const erroCtx = checkContext(ctx, DICA);
  if (erroCtx) return erroCtx;

  /* Ordem canônica: A = o ano MAIS ANTIGO, B = o mais novo. A variação é sempre «B contra A» (o novo contra o velho),
     que é como o REP lê («2026 subiu X% sobre 2025»), qualquer que seja a ordem em que o modelo passou os anos. */
  const pedidoA = Number(input?.ano_a);
  const pedidoB = Number(input?.ano_b);
  const trocar =
    Number.isInteger(pedidoA) && Number.isInteger(pedidoB) && pedidoA > pedidoB;
  const anoA = trocar ? pedidoB : pedidoA;
  const anoB = trocar ? pedidoA : pedidoB;
  const valido = (a: number) => Number.isInteger(a) && a >= 2000 && a <= 2100;
  if (!valido(anoA) || !valido(anoB)) {
    return {
      erro: "anos_invalidos",
      mensagem: "Quais anos você quer comparar?",
      dica: DICA,
    };
  }
  if (anoA === anoB) {
    return {
      erro: "anos_iguais",
      mensagem: `Os dois anos são ${anoA} — não há o que comparar.`,
      dica: DICA,
    };
  }

  const eixo = ["mes", "industria", "nenhum"].includes(
    String(input?.agrupar_por ?? "mes"),
  )
    ? String(input?.agrupar_por ?? "mes")
    : "mes";
  const industria = String(input?.industria ?? "").trim();
  const truncar = input?.truncar_no_mesmo_dia !== false;

  const condInd = industria ? "AND v.industria ILIKE $1" : "";
  const paramsInd: unknown[] = industria ? [`%${industria}%`] : [];

  /* Até onde CADA ano tem dado. Sai do próprio banco: usar `new Date()` daria
     o dia de hoje, e no lab (ou num tenant que parou de sincronizar) o último
     pedido pode ser de semanas atrás — o corte tem que seguir o DADO. */
  const limiteQ = await runScopedQuery({
    sql: `
      SELECT EXTRACT(YEAR FROM v.data)::int AS ano,
             MAX(v.data)                    AS ultimo,
             MIN(v.data)                    AS primeiro
        FROM v_iris_vendas_industria v
       WHERE EXTRACT(YEAR FROM v.data)::int IN (${anoA}, ${anoB})
         ${condInd}
       GROUP BY 1
    `,
    params: paramsInd,
    tenantSchema: ctx.tenantSchema,
    vendedorId: ctx.vendedorId,
  });
  if (limiteQ.ok === false) {
    return { erro: limiteQ.reason, mensagem: limiteQ.detail, dica: DICA };
  }

  const porAno = new Map<number, { ultimo: string | null }>();
  for (const r of limiteQ.rows as Array<Record<string, unknown>>) {
    porAno.set(Number(r.ano), { ultimo: dataISO(r.ultimo) });
  }

  /* O corte: `MM-DD` do último dia com dado no ano B, aplicado aos dois anos.
     Comparar "até 14/08" com "até 14/08" é a única leitura honesta enquanto o
     ano B ainda corre. */
  const ultimoB = porAno.get(anoB)?.ultimo ?? null;
  const mmddB = ultimoB ? ultimoB.slice(5) : null;
  const cortar = truncar && !!mmddB;
  const condCorte = cortar ? `AND TO_CHAR(v.data, 'MM-DD') <= '${mmddB}'` : "";

  const eixoCol =
    eixo === "industria"
      ? "v.industria"
      : eixo === "mes"
        ? `LPAD(EXTRACT(MONTH FROM v.data)::int::text, 2, '0')`
        : `'total'`;

  const sql = `
    SELECT ${eixoCol}                                 AS rotulo,
           EXTRACT(YEAR FROM v.data)::int             AS ano,
           COALESCE(SUM(v.valor), 0)::float8          AS valor,
           COALESCE(SUM(v.quantidade), 0)::float8     AS pecas,
           COUNT(DISTINCT v.pedido)::int              AS pedidos
      FROM v_iris_vendas_industria v
     WHERE EXTRACT(YEAR FROM v.data)::int IN (${anoA}, ${anoB})
       ${condInd}
       ${condCorte}
     GROUP BY 1, 2
     ORDER BY 1, 2
  `;

  const r = await runScopedQuery({
    sql,
    params: paramsInd,
    tenantSchema: ctx.tenantSchema,
    vendedorId: ctx.vendedorId,
  });
  if (r.ok === false) {
    return { erro: r.reason, mensagem: r.detail, dica: DICA };
  }

  type Linha = {
    rotulo: string;
    valor_a: number;
    valor_b: number;
    pecas_a: number;
    pecas_b: number;
  };
  const mapa = new Map<string, Linha>();
  for (const x of r.rows as Array<Record<string, unknown>>) {
    const k = String(x.rotulo ?? "(sem nome)");
    if (!mapa.has(k)) {
      mapa.set(k, {
        rotulo: k,
        valor_a: 0,
        valor_b: 0,
        pecas_a: 0,
        pecas_b: 0,
      });
    }
    const e = mapa.get(k)!;
    if (Number(x.ano) === anoA) {
      e.valor_a = Number(x.valor);
      e.pecas_a = Number(x.pecas);
    } else {
      e.valor_b = Number(x.valor);
      e.pecas_b = Number(x.pecas);
    }
  }

  /* `null` quando a base é zero — não 0, nem 100. Crescer "de nada para
     alguma coisa" não tem percentual; forçar um número aqui faria a IRIS
     narrar "+100%" num cliente que estreou, ou "0%" num que sumiu. */
  const variacao = (a: number, b: number): number | null =>
    a > 0 ? Number((((b - a) / a) * 100).toFixed(1)) : null;

  const linhas = [...mapa.values()].map((e) => ({
    ...e,
    rotulo:
      eixo === "mes" ? (MESES[Number(e.rotulo) - 1] ?? e.rotulo) : e.rotulo,
    variacao_pct: variacao(e.valor_a, e.valor_b),
    /* Estreia e desaparecimento têm nome, para a IRIS não inventar o pct. */
    ...(e.valor_a === 0 && e.valor_b > 0 ? { nota: "só no ano novo" } : {}),
    ...(e.valor_b === 0 && e.valor_a > 0 ? { nota: "sumiu no ano novo" } : {}),
  }));

  const totalA = linhas.reduce((s, x) => s + x.valor_a, 0);
  const totalB = linhas.reduce((s, x) => s + x.valor_b, 0);

  return {
    ano_a: anoA,
    ano_b: anoB,
    industria: industria || null,
    /* O RECORTE, dito em voz alta. Um comparativo sem isto engana sozinho. */
    recorte: cortar
      ? {
          truncado: true,
          ate_o_dia: mmddB,
          explicacao:
            `Os dois anos foram contados até ${mmddB.split("-").reverse().join("/")}, ` +
            `o último dia com dado em ${anoB}. Sem esse corte, ${anoA} apareceria com ` +
            `o ano inteiro contra um ${anoB} ainda em curso — e a diferença seria do ` +
            `calendário, não da venda.`,
        }
      : {
          truncado: false,
          explicacao:
            `Anos inteiros, sem corte.` +
            (ultimoB
              ? ` Atenção: ${anoB} tem dado só até ${ultimoB}, então a comparação inclui ` +
                `meses que ainda não aconteceram do lado de ${anoB}.`
              : ""),
        },
    total: {
      valor_a: totalA,
      valor_b: totalB,
      variacao_pct: variacao(totalA, totalB),
      diferenca: Number((totalB - totalA).toFixed(2)),
    },
    agrupado_por: eixo === "nenhum" ? null : eixo,
    linhas: eixo === "nenhum" ? null : linhas,
  };
}

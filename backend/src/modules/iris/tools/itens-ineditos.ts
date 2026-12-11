/**
 * itens_ineditos — SKUs que ESTREARAM na carteira num período.
 *
 * ── Portada do V1 (2026-08-28) ────────────────────────────────────────────
 * Lacuna registrada por RODRIGO ODON (ro_consult, 25/08): *"quais itens
 * inéditos vendemos este mês de AMPRI, de todos os clientes — itens vendidos
 * em agosto/2026 mas que nunca tinham sido vendidos para nenhum cliente da
 * carteira antes"*.
 *
 * A conta é simples: para cada item vendido no período, achar a PRIMEIRA venda
 * dele na história. Se a estreia cai dentro do período, é inédito.
 *
 * ── ⚠️ A armadilha, e por que ela é o coração desta tool ──────────────────
 * "Nunca vendido antes" só significa alguma coisa se houver "antes" suficiente.
 * Medido no V1 em 25/08: **6 das 14 indústrias tinham menos de 12 meses de
 * histórico** — a própria AMPRI do pedido do Rodrigo começou em 17/04/2026,
 * quatro meses antes da pergunta.
 *
 * Numa indústria recém-representada, TODO item do primeiro mês é "inédito", e
 * a resposta vira ruído com cara de precisão. Pior: o REP tomaria decisão de
 * portfólio em cima disso.
 *
 * Por isso a tool NÃO se cala: devolve desde quando há dado e um aviso
 * explícito quando a base é curta. É a mesma disciplina do resto da casa —
 * com base insuficiente, dizer "não sei ainda" vale mais que fingir precisão.
 */
import { runScopedQuery } from "../../../shared/iris-sql-runner";
import { dataISO } from "../../../shared/dataISO";
import { checkContext, ToolContext } from "./ctx";

export const ITENS_INEDITOS_TOOL = {
  name: "itens_ineditos",
  description:
    "Produtos que estrearam na carteira num período — vendidos ali pela primeira vez na " +
    "história, para qualquer cliente. Use para 'itens inéditos', 'o que é novo', 'produtos " +
    "que nunca tínhamos vendido'. Aceita recorte por indústria. SEMPRE leia o aviso de " +
    "histórico junto com o número: com base curta, quase tudo parece inédito.",
  input_schema: {
    type: "object",
    properties: {
      data_inicio: {
        type: "string",
        description: "Início do período (YYYY-MM-DD).",
      },
      data_fim: {
        type: "string",
        description: "Fim do período (YYYY-MM-DD), inclusivo.",
      },
      industria: {
        type: "string",
        description:
          "Nome da indústria (busca parcial). Sem isso, olha a carteira toda.",
      },
      limite: {
        type: "number",
        description: "Quantos devolver (1 a 300; padrão 100).",
      },
    },
    required: ["data_inicio", "data_fim"],
  },
} as const;

const DICA = "Informe o período (YYYY-MM-DD) e, se quiser, a indústria.";
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Abaixo disto, "inédito" não quer dizer nada — a base é que é nova. */
const MESES_MINIMOS = 12;

/**
 * Distância em meses de CALENDÁRIO entre duas datas `YYYY-MM-DD`.
 *
 * Não divide dias por 30,44: esse número aparece no texto do aviso, então
 * precisa ser o que uma pessoa contaria olhando o calendário. Pela média, uma
 * base que começa em 17/04 vista de 01/08 arredonda para 4 — são 4 no
 * calendário, mas por pouco mais de três meses e meio de dado.
 */
export function mesesEntre(desde: string, ate: string): number {
  const [ay, am] = desde.split("-").map(Number);
  const [by, bm] = ate.split("-").map(Number);
  return (by - ay) * 12 + (bm - am);
}

/**
 * A DECISÃO do aviso, isolada porque é onde a tool pode mentir.
 *
 * Três situações que exigem textos diferentes — e um quarto caso, o silêncio:
 *  · sem NENHUMA venda antes → o número não distingue novidade de estreia;
 *  · base curta e lista vazia → explicar o vazio, não falar de "parecer inédito";
 *  · base curta com itens → o aviso clássico do V1;
 *  · base longa → `null`. Avisar sempre seria ruído, e ruído se ignora.
 */
export function montarAlertaHistorico(dados: {
  semHistorico: boolean;
  mesesDeBase: number | null;
  totalItens: number;
  industria: string;
  inicio: string;
  desde: string | null;
}): string | null {
  const { semHistorico, mesesDeBase, totalItens, industria, inicio, desde } =
    dados;
  const baseCurta =
    semHistorico || (mesesDeBase !== null && mesesDeBase < MESES_MINIMOS);
  if (!baseCurta) return null;

  const daInd = industria ? ` de ${industria}` : "";

  if (semHistorico) {
    return (
      `Atenção: não há NENHUMA venda registrada${daInd} antes de ${inicio}. ` +
      `Sem histórico anterior, todo item do período aparece como inédito por definição — ` +
      `este número não distingue novidade de estreia da própria base.`
    );
  }

  const m = `${mesesDeBase} ${mesesDeBase === 1 ? "mês" : "meses"}`;

  if (totalItens === 0) {
    return (
      `Nenhum item inédito no período. Vale o contexto: só há ${m} de histórico${daInd} ` +
      `antes de ${inicio}${desde ? ` (desde ${desde})` : ""} — base curta para afirmar ` +
      `novidade em qualquer direção.`
    );
  }

  return (
    `Atenção: só há ${m} de histórico antes deste período` +
    `${industria ? ` para ${industria}` : ""}. Com base curta, quase todo item parece ` +
    `inédito — o que você está vendo pode ser o catálogo aparecendo, não novidade de verdade.`
  );
}

export async function itensIneditos(
  input: {
    data_inicio?: unknown;
    data_fim?: unknown;
    industria?: unknown;
    limite?: unknown;
  },
  ctx: ToolContext,
) {
  const erroCtx = checkContext(ctx, DICA);
  if (erroCtx) return erroCtx;

  const ini = String(input?.data_inicio ?? "");
  const fim = String(input?.data_fim ?? "");
  if (!DATE_RE.test(ini) || !DATE_RE.test(fim)) {
    return {
      erro: "datas_invalidas",
      mensagem: "De qual período você quer os itens inéditos?",
      dica: DICA,
    };
  }
  const limite = Math.max(1, Math.min(300, Number(input?.limite) || 100));
  const industria = String(input?.industria ?? "").trim();

  /* Duas consultas, e a separação é DELIBERADA.
     A primeira versão carregava o histórico como sub-select da lista de itens.
     Provado em 2026-08-28: quando não há item inédito nenhum, a lista volta
     vazia — e o histórico vai junto, `desde: null`. A tool ficava MUDA
     exatamente no caso que a originou (recorte de indústria com pouca base).
     O aviso não pode depender de haver resultado; é ele que EXPLICA o
     resultado. Por isso o histórico é consultado por si. */
  const filtroInd = industria ? `AND v.industria ILIKE $2` : "";

  const sqlBase = `
    SELECT MIN(v.data) AS desde,
           MAX(v.data) AS ate,
           COUNT(*)::int AS linhas
      FROM v_iris_vendas_industria v
     WHERE v.data < $1::date
       ${filtroInd}
  `;
  const paramsBase: unknown[] = [ini];
  if (industria) paramsBase.push(`%${industria}%`);

  const baseQ = await runScopedQuery({
    sql: sqlBase,
    params: paramsBase,
    tenantSchema: ctx.tenantSchema,
    vendedorId: ctx.vendedorId,
  });
  if (baseQ.ok === false) {
    return { erro: baseQ.reason, mensagem: baseQ.detail, dica: DICA };
  }
  const base = (baseQ.rows[0] ?? {}) as Record<string, unknown>;

  /* `estreia` olha a HISTÓRIA INTEIRA (sem filtro de data) — é o que define
     "inédito". O recorte por indústria vale para os dois lados: um item da
     AMPRI que já vendeu pela IMA não conta como estreia da AMPRI. */
  const filtroInd2 = industria ? `AND v.industria ILIKE $4` : "";
  const sql = `
    WITH estreia AS (
      SELECT v.produto_codigo,
             MIN(v.data) AS primeira_venda
        FROM v_iris_vendas_industria v
       WHERE v.produto_codigo IS NOT NULL
         ${filtroInd2}
       GROUP BY v.produto_codigo
    ),
    no_periodo AS (
      SELECT v.produto_codigo,
             MAX(v.produto_nome)                       AS produto,
             MAX(v.industria)                          AS industria,
             ROUND(SUM(v.valor)::numeric, 2)::float8   AS valor,
             SUM(v.quantidade)::float8                 AS quantidade,
             COUNT(DISTINCT v.cliente_id)::int         AS clientes,
             MIN(v.data)                               AS primeira_no_periodo
        FROM v_iris_vendas_industria v
       WHERE v.data BETWEEN $1 AND $2
         AND v.produto_codigo IS NOT NULL
         ${filtroInd2}
       GROUP BY v.produto_codigo
    )
    SELECT n.*,
           COUNT(*) OVER ()::int AS total_real
      FROM no_periodo n
      JOIN estreia e ON e.produto_codigo = n.produto_codigo
     WHERE e.primeira_venda >= $1::date
     ORDER BY n.valor DESC
     LIMIT $3
  `;

  const params: unknown[] = [ini, fim, limite];
  if (industria) params.push(`%${industria}%`);

  const resultado = await runScopedQuery({
    sql,
    params,
    tenantSchema: ctx.tenantSchema,
    vendedorId: ctx.vendedorId,
  });

  if (resultado.ok === false) {
    return { erro: resultado.reason, mensagem: resultado.detail, dica: DICA };
  }

  const linhas = resultado.rows as Array<Record<string, unknown>>;
  const total = linhas.length > 0 ? Number(linhas[0].total_real) : 0;

  /* O AVISO. Sem ele o número mente por omissão: numa indústria que começou
     há 4 meses, "42 itens inéditos" é só o catálogo dela aparecendo. */
  const desde = dataISO(base.desde);
  const semHistorico = Number(base.linhas ?? 0) === 0;
  const mesesDeBase = desde ? mesesEntre(desde, ini) : null;

  return {
    periodo: { de: ini, ate: fim },
    industria: industria || null,
    total_itens: total,
    mostrando: linhas.length,
    truncado: total > linhas.length,
    historico: {
      desde,
      meses_antes_do_periodo: mesesDeBase,
      /* Zero venda ANTES do período não é "base curta" — é ausência de base.
         Aí todo item do período é inédito por definição, e o número não
         significa nada. É diferente o bastante para ter nome próprio. */
      sem_historico_anterior: semHistorico,
    },
    alerta_historico_curto: montarAlertaHistorico({
      semHistorico,
      mesesDeBase,
      totalItens: total,
      industria,
      inicio: ini,
      desde,
    }),
    itens: linhas.map((x) => ({
      produto_codigo: x.produto_codigo,
      produto: x.produto,
      industria: x.industria,
      valor: x.valor,
      quantidade: x.quantidade,
      clientes: x.clientes,
      estreou_em: dataISO(x.primeira_no_periodo),
    })),
  };
}

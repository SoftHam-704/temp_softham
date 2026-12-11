/**
 * agrupar_clientes_rede — as redes de lojas da carteira, e quanto cada uma vale.
 *
 * ── Portada do V1 (2026-08-28) ────────────────────────────────────────────
 * Origem: `RepOne/backend/src/modules/iris/tools/agrupar-clientes-rede.ts`.
 * Pedido registrado pela ro_consult; o V1 anota que só o AGRUPAMENTO foi
 * especificado, e que os campos do relatório sairiam depois.
 *
 * Rede de lojas é o GRUPO COMERCIAL (`cli_redeloja`): FORTBRAS, GRUPO ANCORA,
 * ROLEMAR. Importa porque a negociação costuma ser com a rede, não com a loja —
 * e porque a soma das lojas é o número que dá poder ao REP na conversa com a
 * indústria.
 *
 * ── A normalização do nome, que o V1 aprendeu na prática ──────────────────
 * `cli_redeloja` é texto livre digitado no cadastro: a mesma rede aparece como
 * "GRUPO FORTBRAS", "GRUPO  FORTBRAS" e "grupo fortbras". Sem colapsar espaço
 * e caixa, o agrupamento se fragmenta em grupos duplicados — e a rede que vale
 * R$ 500 mil aparece como três de R$ 170 mil.
 *
 * ── Ajuste do Rito: o V1 agrupa mas não SOMA ──────────────────────────────
 * Lá cada rede vem com a lista de lojas e o faturado de CADA uma; o total da
 * rede fica para quem estiver lendo somar de cabeça. Aqui a soma vem pronta,
 * ordenada por valor — é o que responde "quais redes carregam minha carteira".
 *
 * ⚠️ Não confundir com `clientes_ocultos_estatisticas`: lá o assunto é a
 * marcação `atuacao='FILIAL'`, que ESCONDE o cliente das estatísticas. Um
 * cliente pode ter rede e não ser filial, e vice-versa.
 */
import { runScopedQuery } from "../../../shared/iris-sql-runner";
import { dataISO } from "../../../shared/dataISO";
import { statusCompleto, legendaStatus } from "../../../shared/statusCliente";
import { checkContext, ToolContext } from "./ctx";

export const AGRUPAR_CLIENTES_REDE_TOOL = {
  name: "agrupar_clientes_rede",
  description:
    "As redes de lojas da carteira com as lojas de cada uma, o faturamento somado da rede e " +
    "o status de cada loja. Use para 'quais redes eu atendo', 'quanto a rede X vale', " +
    "'lojas do GRUPO ALFA', 'meu faturamento por grupo'. A negociação costuma ser com " +
    "a rede, não com a loja isolada. ⚠️ NÃO responde COBERTURA DE CATÁLOGO nem gap — para " +
    "'quanto do catálogo o cliente cobre' ou 'o que ele não compra', use curva_abc_cruzada. " +
    /* 🔴 Hamilton perguntou "quanto vendi para a REDE ANCORA BH este ano?" e a
       IRIS chamou ESTA tool — porque o NOME DO CLIENTE começa com "REDE".
       Respondeu "não encontrei a rede ANCORA BH" para um cliente que faturou
       R$ 952.526,74 em 2026, com 10 pedidos.

       A tool estava CERTA (não existe rede "ANCORA BH"; a rede dela é "GRUPO
       REDE ANCORA"). Errada foi a escolha — e o gatilho era uma palavra no
       nome do cliente. Medido: as redes deste tenant se chamam "GRUPO …", e
       há exatamente 1 cliente cujo nome começa com "REDE". */
    "⚠️ CUIDADO com o nome: existe CLIENTE cujo nome começa com 'REDE' — " +
    "'REDE BETA BH' é uma LOJA, e a rede dela é 'GRUPO REDE BETA'. As redes " +
    "deste tenant se chamam 'GRUPO ...'. Se o REP citou um nome específico e quer " +
    "o faturamento DELE, é cliente: use consultar_vendas_periodo com filtro de " +
    "cliente. Só use esta tool quando a pergunta for sobre o AGRUPAMENTO (várias " +
    "lojas somadas).",
  input_schema: {
    type: "object",
    properties: {
      rede: {
        type: "string",
        description: "Filtra uma rede específica (nome parcial).",
      },
      data_inicio: {
        type: "string",
        description: "Início do período do faturamento (YYYY-MM-DD).",
      },
      data_fim: { type: "string", description: "Fim do período (YYYY-MM-DD)." },
      limite: {
        type: "number",
        description: "Quantas redes devolver (1 a 100; padrão 30).",
      },
    },
    required: [],
  },
} as const;

const DICA =
  "Sem parâmetros devolve todas as redes da carteira, da que mais fatura para a que menos.";
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** A mesma rede grafada de três jeitos tem que virar um grupo só. */
const REDE_NORM = `UPPER(TRIM(REGEXP_REPLACE(v.rede_lojas, ' +', ' ', 'g')))`;

export async function agruparClientesRede(
  input: {
    rede?: unknown;
    data_inicio?: unknown;
    data_fim?: unknown;
    limite?: unknown;
  },
  ctx: ToolContext,
) {
  const erroCtx = checkContext(ctx, DICA);
  if (erroCtx) return erroCtx;

  const limite = Math.max(1, Math.min(100, Number(input?.limite) || 30));
  const redeBusca = String(input?.rede ?? "").trim();
  const ini = String(input?.data_inicio ?? "");
  const fim = String(input?.data_fim ?? "");
  const temPeriodo = DATE_RE.test(ini) && DATE_RE.test(fim);

  const conds = [
    `v.rede_lojas IS NOT NULL`,
    `TRIM(v.rede_lojas) <> ''`,
    /* Loja inativa não entra: a pergunta é sobre com quem se trabalha hoje.
       Ver a memória `filtro-ativos-analises` — análise de "agir agora" filtra;
       histórico de dinheiro nunca. */
    `v.cliente_ativo`,
  ];
  const params: unknown[] = [];
  if (redeBusca) {
    params.push(`%${redeBusca.replace(/\s+/g, " ").toUpperCase()}%`);
    conds.push(`${REDE_NORM} LIKE $${params.length}`);
  }

  /* O faturamento vem por LEFT JOIN com um agregado da view de vendas — não
     por JOIN direto na tabela de pedidos, que multiplicaria a linha do cliente
     por pedido e inflaria a contagem de lojas. */
  const filtroData = temPeriodo
    ? `WHERE data BETWEEN '${ini}'::date AND '${fim}'::date`
    : "";

  const sql = `
    WITH vendas AS (
      SELECT cliente_id,
             SUM(valor)::float8            AS faturado,
             COUNT(DISTINCT pedido)::int   AS pedidos,
             MAX(data)                     AS ultima_compra
        FROM v_iris_vendas_industria
        ${filtroData}
       GROUP BY cliente_id
    )
    SELECT ${REDE_NORM}                                AS rede,
           MAX(TRIM(v.rede_lojas))                     AS rede_original,
           v.cliente_id,
           COALESCE(NULLIF(TRIM(v.nome_reduzido), ''), v.razao_social) AS loja,
           v.razao_social,
           v.cnpj,
           v.cidade,
           v.uf,
           v.telefone,
           v.atuacao,
           COALESCE(k.faturado, 0)::float8             AS faturado,
           COALESCE(k.pedidos, 0)::int                 AS pedidos,
           k.ultima_compra,
           (CURRENT_DATE - k.ultima_compra)::int       AS dias_sem_compra
      FROM v_iris_clientes v
      LEFT JOIN vendas k ON k.cliente_id = v.cliente_id
     WHERE ${conds.join(" AND ")}
     GROUP BY v.cliente_id, v.rede_lojas, v.nome_reduzido, v.razao_social,
              v.cnpj, v.cidade, v.uf, v.telefone, v.atuacao,
              k.faturado, k.pedidos, k.ultima_compra
     ORDER BY 1, faturado DESC
  `;

  const r = await runScopedQuery({
    sql,
    params,
    tenantSchema: ctx.tenantSchema,
    vendedorId: ctx.vendedorId,
  });
  if (r.ok === false) {
    return { erro: r.reason, mensagem: r.detail, dica: DICA };
  }

  const linhas = r.rows as Array<Record<string, unknown>>;
  if (linhas.length === 0) {
    return {
      total_redes: 0,
      total_lojas: 0,
      redes: [],
      aviso: redeBusca
        ? `Não achei rede com "${redeBusca}" na sua carteira.`
        : `Nenhum cliente ativo da sua carteira tem rede de lojas preenchida no cadastro. ` +
          `O campo é livre e costuma ficar em branco — não significa que não haja redes.`,
    };
  }

  const porRede = new Map<
    string,
    { rede: string; lojas: Array<Record<string, unknown>> }
  >();
  for (const x of linhas) {
    const chave = String(x.rede);
    if (!porRede.has(chave)) {
      porRede.set(chave, { rede: String(x.rede_original ?? chave), lojas: [] });
    }
    const dias = x.dias_sem_compra === null ? null : Number(x.dias_sem_compra);
    porRede.get(chave)!.lojas.push({
      cliente_id: x.cliente_id,
      loja: x.loja,
      razao_social: x.razao_social,
      cnpj: x.cnpj ?? "",
      cidade: x.cidade ?? "",
      uf: x.uf ?? "",
      telefone: x.telefone ?? "",
      /* `atuacao='FILIAL'` é a marcação que tira a loja das estatísticas —
         dito aqui porque explica por que ela some de outros relatórios. */
      filial_de_rede: x.atuacao === "FILIAL",
      faturado: Number(Number(x.faturado).toFixed(2)),
      pedidos: Number(x.pedidos),
      ultima_compra: dataISO(x.ultima_compra),
      dias_sem_compra: dias,
      ...statusCompleto(dias),
    });
  }

  /* A soma por rede — o número que o V1 deixava para o leitor fazer de cabeça,
     e que é justamente o que dá poder na conversa com a indústria. */
  const redes = [...porRede.values()]
    .map((g) => {
      const faturado = g.lojas.reduce((s, l) => s + Number(l.faturado), 0);
      const ativas = g.lojas.filter((l) => l.status === "ativo").length;
      return {
        rede: g.rede,
        lojas_na_rede: g.lojas.length,
        lojas_ativas: ativas,
        lojas_paradas: g.lojas.length - ativas,
        faturado_total: Number(faturado.toFixed(2)),
        lojas: g.lojas,
      };
    })
    .sort((a, b) => b.faturado_total - a.faturado_total);

  const totalGeral = redes.reduce((s, x) => s + x.faturado_total, 0);

  return {
    periodo: temPeriodo ? { de: ini, ate: fim } : "todo o histórico",
    filtro_rede: redeBusca || null,
    total_redes: redes.length,
    total_lojas: linhas.length,
    faturado_em_redes: Number(totalGeral.toFixed(2)),
    mostrando: Math.min(redes.length, limite),
    truncado: redes.length > limite,
    legenda_status: legendaStatus(),
    redes: redes.slice(0, limite),
  };
}

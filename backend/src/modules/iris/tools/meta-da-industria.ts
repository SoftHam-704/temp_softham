/**
 * meta_da_industria — a meta OFICIAL da marca, e o quanto já foi realizado.
 *
 * ── A decisão que gerou esta tool (Hamilton, 2026-08-29) ──────────────────
 * Perguntado se a meta era do vendedor, ele fechou: **"a meta é sempre a da
 * INDÚSTRIA"**. Não há meta pessoal no RepOne, não há rateio, e não haverá
 * enquanto ele não disser o contrário.
 *
 * Isso resolve o achado do mesmo dia (`ACHADO-minha-meta-le-tabela-vazia`):
 * a `minha_meta` lia `vend_metas` — 0 linhas — e respondia "não há meta
 * cadastrada" enquanto `ind_metas` guardava 17. A resposta era *honestamente
 * falsa*: correta quanto à view, mentirosa quanto ao mundo.
 *
 * ── Por que uma tool NOVA em vez de trocar a view da antiga ───────────────
 * Trocar `v_iris_metas` (que embute `current_setting('app.vendedor_id')`) por
 * `ind_metas` apagaria o escopo por vendedor SILENCIOSAMENTE — a lei que
 * guardamos em todas as outras tools cairia justo aqui, sem ninguém ver.
 * Uma fonte nova, com o escopo NO NOME, torna a diferença impossível de
 * confundir: `v_iris_metas_industria` não tem vendedor porque a meta não tem.
 *
 * ── A regra de linguagem, e por que ela vive AQUI ─────────────────────────
 * Toda saída carrega `escopo: "meta_da_industria"` e um `aviso_de_leitura`
 * literal. Não é redundância: é a lei do dia aplicada — *não se corrige a
 * FORMA da resposta pedindo ao modelo que mude a forma*. Se a regra morasse
 * só no systemPrompt, bastaria uma pergunta enviesada ("qual é a MINHA meta
 * de agosto?") para a IRIS espelhar o possessivo do REP e chamar de dele uma
 * meta que é da marca. Vindo no dado, ela narra o que recebeu.
 *
 * ── 🔴 O DEFEITO DAS PRIMEIRAS HORAS, e a lição que ele deixou ────────────
 * A primeira versão foi ao ar e deu **8,8%** onde o painel mostrava **95%**.
 * A causa: ela cruzava DUAS MEDIDAS DE ESCOPOS DIFERENTES —
 *
 *   meta      ← `v_iris_metas_industria`  · a marca INTEIRA, sem vendedor
 *   realizado ← `v_iris_vendas`           · UM vendedor (embute app.vendedor_id)
 *
 * Dividia a venda de um REP pela meta da empresa toda. Medido: agosto/2026 tem
 * R$ 6.231.288,21 em 336 pedidos, de SEIS vendedores; a view escopada via só a
 * fatia de um (R$ 2.395.647,75 / 149).
 *
 * O que fez o defeito PASSAR pela validação: conferi a tool contra a
 * `v_iris_vendas` e os dois bateram — mas ambos vinham da MESMA fonte
 * enviesada. Comparar A com A não prova nada. Quem trouxe a terceira medição
 * foi o print do painel, do Hamilton.
 *
 *   Duas fontes que concordam não são duas provas quando uma deriva da outra.
 *
 * ── Fonte ─────────────────────────────────────────────────────────────────
 * As duas pontas agora vêm do MESMO escopo — a marca inteira:
 *   meta      ← `v_iris_metas_industria`
 *   realizado ← `v_iris_vendas_industria`  (SEM filtro de vendedor)
 *
 * A view do realizado tem paridade PROVADA com o BI: a migration só aplica se
 * recalcular o fato do painel e bater ao centavo. Ela também corrige um
 * `INNER JOIN clientes` da `v_iris_vendas` que sumia com R$ 4.631,00 em
 * pedidos de cliente órfão — dinheiro não pode desaparecer por cadastro.
 *
 * Ambas já filtram `ped_situacao IN ('P','F')` (lei da casa: só isso é venda).
 */
import { runScopedQuery } from "../../../shared/iris-sql-runner";
import { diasUteisRestantes } from "../../../shared/diasUteis";
import { checkContext, recusaMeta, ToolContext } from "./ctx";

export const META_DA_INDUSTRIA_TOOL = {
  name: "meta_da_industria",
  description:
    "Meta OFICIAL DA INDÚSTRIA (da marca no tenant) com o realizado e o percentual " +
    'atingido — por ano, por mês e por indústria. Use para "qual a meta da INDÚSTRIA ALFA", ' +
    '"estamos batendo a meta?", "quanto falta para bater agosto", "como estão as metas ' +
    'deste ano". Devolve também quanto falta por dia útil restante. O cálculo já vem ' +
    "pronto: não cruze com outra tool.\n" +
    /* Sem esta linha o modelo espelha o possessivo da pergunta e transforma a
       meta da marca em "sua meta" — exatamente o que Hamilton separou. */
    "⚠️ É a meta DA INDÚSTRIA, nunca a meta pessoal do REP. O RepOne não tem meta " +
    "individual e não rateia a da marca por vendedor. Ao narrar, diga sempre " +
    '"meta da <INDÚSTRIA>" ou "meta da marca" — NUNCA "sua meta" ou "sua cota", ' +
    "mesmo que a pergunta venha no possessivo.\n" +
    /* O realizado também é coletivo. Sem esta linha o modelo diz "a meta é da
       equipe, e você já fez 95% dela" — meia verdade pior que erro inteiro. */
    "⚠️ O REALIZADO é a soma de TODOS os vendedores do tenant, não a venda de " +
    'quem pergunta. Diga "a equipe já fez" / "as vendas do tenant somam" — nunca ' +
    '"você já fez". Para a venda pessoal do REP existe a tool `minhas_vendas`.',
  input_schema: {
    type: "object",
    properties: {
      ano: { type: "integer", description: "Ano da meta, ex.: 2026." },
      mes: {
        type: "integer",
        description:
          "Mês (1–12) para o recorte mensal. Sem isso, devolve o ano inteiro somado.",
      },
      industria: {
        type: "string",
        description: "Restringe a uma indústria (nome parcial).",
      },
    },
    required: ["ano"],
  },
} as const;

export interface MetaDaIndustriaInput {
  ano?: unknown;
  mes?: unknown;
  industria?: unknown;
}

const DICA = "Informe o ano (ex.: 2026); mês e indústria são opcionais.";

/* A frase que vai junto de TODA resposta — inclusive a de erro. É o que impede
   o modelo de converter a meta coletiva em possessivo do REP. */
const AVISO =
  "Esta é a meta da INDÚSTRIA (o que a marca espera do tenant), não uma meta " +
  "pessoal do representante. O RepOne não tem meta individual nem rateio por REP. " +
  /* Metade nova, e a que faltava: dizer que a meta é coletiva sem dizer o
     mesmo do realizado deixa a porta aberta para a leitura "a meta é da
     equipe, mas esses 95% são meus". O par tem que ser nomeado inteiro. */
  "O REALIZADO ao lado dela também é da equipe inteira — é a soma de TODOS os " +
  "vendedores do tenant, não a venda de quem está perguntando.";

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
] as const;

/** Dinheiro a 2 casas — as colunas de meta são `double` no schema legado. */
const dinheiro = (v: unknown) => Number(Number(v ?? 0).toFixed(2));

export async function metaDaIndustria(
  input: MetaDaIndustriaInput,
  ctx: ToolContext,
): Promise<Record<string, unknown>> {
  const ctxErr = checkContext(ctx, DICA);
  if (ctxErr) return ctxErr;
  if (ctx.veMeta !== true) return recusaMeta();

  const ano = Number(input?.ano);
  if (!Number.isInteger(ano) || ano < 2000 || ano > 2100) {
    return {
      erro: "parametro_invalido",
      mensagem: "De qual ano é a meta?",
      dica: DICA,
      /* Sim, também aqui. A IRIS vai repreguntar o ano, e a repergunta é a
         primeira frase que o REP lê sobre meta na conversa — se ela sair sem
         escopo, ele responde "a minha de agosto" e a conversa nasce torta.
         O teste que achou esta falta contava as ocorrências no arquivo. */
      escopo: "meta_da_industria",
      aviso_de_leitura: AVISO,
    };
  }

  const mesPedido = Number(input?.mes);
  const mes =
    Number.isInteger(mesPedido) && mesPedido >= 1 && mesPedido <= 12
      ? mesPedido
      : null;
  const industria = String(input?.industria ?? "").trim();

  /* Nomes de coluna são FIXOS (`meta_jan`…`meta_dez`); `MESES` é o whitelist.
     Nada aqui vem do input — o input só escolhe QUAL do array. */
  const somaMetas = MESES.map((m) => `COALESCE(m.meta_${m}, 0)`).join(" + ");
  const colMeta = mes
    ? `COALESCE(m.meta_${MESES[mes - 1]}, 0)`
    : `(${somaMetas})`;

  const params: unknown[] = [ano];
  /* O filtro por nome é aplicado DEPOIS do FULL JOIN, sobre o nome coalescido —
     senão a indústria que só tem venda (nome vindo da direita) escaparia dele. */
  let condInd = false;
  if (industria) {
    params.push(`%${industria.replace(/[%_]/g, "\\$&")}%`);
    condInd = true;
  }

  const condMesVenda = mes
    ? `AND EXTRACT(MONTH FROM v.data)::int = ${mes}`
    : "";

  /* FULL OUTER JOIN, e não LEFT do lado da meta. A diferença vale R$ 55.423,24.
     ─────────────────────────────────────────────────────────────────────────
     Com LEFT (a primeira versão), indústria com VENDA e SEM meta sumia da
     conta. Medido em agosto/2026: BSL BRASIL, CESTARI, VCLEAN e BASTON venderam
     R$ 55.423,24 em 9 pedidos sem ter meta cadastrada. A tool somava
     R$ 6.175.864,97 (93,8%) enquanto o painel mostrava R$ 6.231.288,21 (95%).

     Parecia desenho defensável — "sem meta não há régua". Não é: o REP compara
     o que a IRIS diz com o painel na mesma tela, e um total menor que o dele
     não vira nuance, vira desconfiança. O painel soma TODA venda contra a soma
     das metas; a IRIS faz igual.

     As duas pontas continuam necessárias:
       · meta sem venda  → a indústria parada, que é a que pede atenção
       · venda sem meta  → o dinheiro que o total não pode perder            */
  const q = await runScopedQuery({
    sql: `
      WITH realizado AS (
        SELECT v.industria_id,
               /* O nome vem daqui quando a indústria não tem meta — sem isto a
                  linha apareceria sem identificação nenhuma. */
               MAX(v.industria)                     AS industria,
               SUM(v.valor)::float8                 AS faturado,
               -- pedido_chave (pedido + industria), e não o pedido puro: no
               -- softhamdev dá o mesmo número, mas o tenant tmbrep REUSA
               -- numeração entre indústrias -- foi o bug das 88 junções de
               -- 2026-08-03. Contar pelo número solto é defeito adormecido,
               -- que só acorda na migração.
               COUNT(DISTINCT v.pedido_chave)::int  AS pedidos
          FROM v_iris_vendas_industria v
         WHERE EXTRACT(YEAR FROM v.data)::int = $1
           ${condMesVenda}
         GROUP BY v.industria_id
      )
      SELECT COALESCE(m.industria_id, r.industria_id)  AS industria_id,
             COALESCE(m.industria, r.industria)        AS industria,
             COALESCE(${colMeta}, 0)::float8           AS meta,
             COALESCE(r.faturado, 0)::float8           AS faturado,
             COALESCE(r.pedidos, 0)::int               AS pedidos,
             (SELECT MAX(data) FROM v_iris_vendas_industria)::date::text AS ultima_venda
        FROM (SELECT * FROM v_iris_metas_industria WHERE ano = $1) m
        FULL OUTER JOIN realizado r ON r.industria_id = m.industria_id
       -- O filtro de ano vive na subquery, NÃO aqui: num FULL JOIN, condição de
       -- WHERE sobre a tabela da esquerda descarta as linhas que só existem à
       -- direita (m.* vem NULL, e NULL = $1 é falso) -- o LEFT de volta, sem
       -- avisar. É o mesmo tipo de erro silencioso que este JOIN veio corrigir.
       ${condInd ? `WHERE COALESCE(m.industria, r.industria) ILIKE $${params.length}` : ""}
       ORDER BY COALESCE(m.industria, r.industria)
    `,
    params,
    tenantSchema: ctx.tenantSchema,
    vendedorId: ctx.vendedorId,
  });

  if (q.ok === false) {
    return {
      erro: q.reason,
      mensagem: q.detail,
      dica: DICA,
      escopo: "meta_da_industria",
      aviso_de_leitura: AVISO,
    };
  }

  const linhas = q.rows as Array<Record<string, unknown>>;
  if (linhas.length === 0) {
    return {
      erro: "sem_meta_cadastrada",
      mensagem:
        `Não há meta de indústria cadastrada para ${ano}` +
        (industria ? ` na indústria "${industria}"` : "") +
        `. A meta se cadastra na ficha da indústria, na aba Meta Anual.`,
      ano,
      ...(industria ? { industria } : {}),
      escopo: "meta_da_industria",
      aviso_de_leitura: AVISO,
      meta: null,
    };
  }

  const porIndustria = linhas.map((x) => {
    const meta = dinheiro(x.meta);
    const faturado = dinheiro(x.faturado);
    return {
      industria_id: x.industria_id,
      industria: x.industria,
      meta,
      faturado,
      pedidos: Number(x.pedidos),
      /* `null` sem meta — nunca 0 (diria que não bateu nada) nem 100 (diria
         que bateu tudo). A verdade é que ninguém cadastrou aquele mês. */
      pct_atingido:
        meta > 0 ? Number(((faturado / meta) * 100).toFixed(1)) : null,
      falta: meta > 0 ? dinheiro(Math.max(0, meta - faturado)) : null,
      tem_meta: meta > 0,
    };
  });

  const metaTotal = dinheiro(porIndustria.reduce((s, x) => s + x.meta, 0));
  const fatTotal = dinheiro(porIndustria.reduce((s, x) => s + x.faturado, 0));
  const falta =
    metaTotal > 0 ? dinheiro(Math.max(0, metaTotal - fatTotal)) : null;

  /* Dias úteis só fazem sentido no recorte MENSAL — no ano inteiro, "faltam X
     por dia" seria uma média sem uso. Ninguém planeja um ano por dia útil. */
  const dias = mes ? diasUteisRestantes(ano, mes) : null;
  const semMeta = porIndustria.filter((x) => !x.tem_meta).length;

  /* 🔴 O ritmo VIRA RUÍDO quando restam pouquíssimos dias.
     Medido em 29/08/2026 (sábado): restava 1 dia útil no mês, e a conta honesta
     — faltavam R$ 4,18 mi ÷ 1 — anunciava "R$ 4,18 milhões por dia". A
     aritmética estava certa e a informação era inútil: ninguém fecha quatro
     milhões numa segunda-feira. Pior, a IRIS narraria isso como se fosse uma
     orientação de trabalho.

     A régua é a mesma das outras tools: `null` quando o número existe mas não
     significa nada, e uma frase dizendo POR QUÊ. Com 2 dias ou menos, o que o
     REP precisa ouvir é "o mês acabou", não uma meta diária impossível. */
  const ritmoUtil = dias !== null && dias > 2;

  /* O mês pedido começa depois do último pedido: o zero é falta de dado, não falta de venda (S6). */
  const ultimaVenda = String(linhas[0].ultima_venda ?? "");
  const semDadoDoMes =
    mes !== null &&
    ultimaVenda !== "" &&
    `${ano}-${String(mes).padStart(2, "0")}-01` > ultimaVenda;

  return {
    escopo: "meta_da_industria",
    aviso_de_leitura: AVISO,
    ...(semDadoDoMes
      ? {
          aviso_sem_dado: `a base tem vendas até ${ultimaVenda.split("-").reverse().join("/")}; não há dado deste mês; não diga que a equipe não vendeu`,
        }
      : {}),
    referencia: mes
      ? { ano, mes, mes_nome: MESES[mes - 1] }
      : { ano, periodo: "ano inteiro" },
    ...(industria ? { filtro_industria: industria } : {}),
    total: {
      meta: metaTotal,
      faturado: fatTotal,
      pct_atingido:
        metaTotal > 0
          ? Number(((fatTotal / metaTotal) * 100).toFixed(1))
          : null,
      falta,
      pedidos: porIndustria.reduce((s, x) => s + x.pedidos, 0),
    },
    ...(mes
      ? {
          ritmo: {
            dias_uteis_restantes: dias,
            /* `null` quando o mês fechou (dividir por 0 daria `Infinity`, que
               a IRIS narraria como se fosse um valor) ou quando não há meta. */
            falta_por_dia_util:
              falta !== null && ritmoUtil ? dinheiro(falta / dias!) : null,
            observacao:
              dias === 0
                ? "O mês já fechou — não há dia útil restante."
                : !ritmoUtil
                  ? `Restam ${dias} dia(s) útil(eis): o mês está no fim e a meta diária deixaria de ser um plano. Trate o que falta como saldo do mês, não como tarefa do dia.`
                  : "Dias úteis contam segunda a sexta, descontados os feriados nacionais; feriado estadual e municipal não entram na conta.",
          },
        }
      : {}),
    industrias_no_plano: porIndustria.length,
    ...(semMeta
      ? {
          aviso_sem_meta: `${semMeta} de ${porIndustria.length} indústrias não têm meta para ${mes ? "este mês de " : ""}${ano} — elas entram no realizado, mas não no percentual.`,
        }
      : {}),
    por_industria: porIndustria,
  };
}

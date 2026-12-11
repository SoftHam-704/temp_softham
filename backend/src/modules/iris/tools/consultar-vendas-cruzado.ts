/**
 * consultar_vendas_cruzado — faturamento em DOIS eixos ao mesmo tempo.
 *
 * ── Portada do V1 (2026-08-28) ────────────────────────────────────────────
 * Origem: `RepOne/backend/src/modules/iris/tools/consultar-vendas-cruzado.ts`.
 * Nasceu de um pedido que a `consultar_vendas_periodo` não atende: ela quebra
 * por UM eixo por vez, e o REP pensa território — *"relatório de vendas por
 * indústria e região"*.
 *
 * ── Ajuste do Rito: os eixos são PARÂMETRO, não fixos ─────────────────────
 * O V1 fixa indústria × UF. O custo de generalizar é zero (a query é a mesma
 * com duas colunas de whitelist), e o alcance triplica: cliente × mês responde
 * "quem cresceu e quem caiu"; indústria × mês responde "qual marca embalou".
 * Fixar dois eixos criaria a mesma lacuna de novo, uma pergunta adiante.
 *
 * ── O que ela devolve, e por que a matriz importa ─────────────────────────
 * Além das linhas cruzadas, vêm os **totais por linha e por coluna**. É o que
 * separa uma matriz de uma lista comprida: sem as margens, o REP soma de
 * cabeça para saber quanto a MOBENSANI fez em MG somando todas as cidades.
 *
 * ── MODO `serie_mensal` (10/11/2026) — a curva sobreposta ─────────────────
 * "Curva sobreposta: vendas gerais da indústria X cruzado com as compras do cliente Y."
 * Devolve `meses: [{mes, industria_total, cliente_valor}]` da indústria INTEIRA e de UM
 * cadastro de cliente, sem o LIMIT de células da matriz. Os totais saem do SQL; o modelo
 * nunca soma. O cliente é resolvido por nome (parcial), mas SÓ entre os cadastros que
 * compraram da indústria no período: se sobrar mais de um, a tool devolve os candidatos
 * (código, cidade, ativo/inativo, valor) e pede a escolha — NUNCA soma cadastros em
 * silêncio. Os cadastros sem compra no recorte (duplicatas inativas, por exemplo) são
 * listados à parte, para ficar claro o que foi descartado e por quê.
 * Correções do parecer do revisor (11/11/2026): cadastro de cidade DESCONHECIDA nunca passa pelo
 * filtro de cidade (pede escolha); busca também pela razão social e sem depender de acento/caixa
 * (translate, sem extensão); o filtro de cidade vale ANTES de qualquer corte de compradores;
 * indústria com nome repetido pede escolha (`industria_id`); LIKE com escape de %, _ e \.
 * ⚠️ Curva de GRUPO de lojas NÃO existe aqui: o iris_ro só enxerga a rede (`cli_redeloja`)
 * pela `v_iris_clientes`, escopada por vendedor — somaria só parte do grupo. Ver relatório
 * `iris-curva-sobreposta.md`.
 */
import { runScopedQuery } from "../../../shared/iris-sql-runner";
import { brl, decimalBR } from "../../../shared/formatoBR";
import { checkContext, ToolContext } from "./ctx";
import {
  marcaDoRecorte,
  naCarteiraSQL,
  recorteDeCarteira,
} from "./_carteira-propria";

/* Whitelist dos eixos — a coluna que entra na SQL sai SEMPRE daqui, nunca do
   input. Mesma disciplina de `consultar-vendas-periodo` e `segmentoProduto`. */
const EIXOS = {
  industria: { col: "v.industria", rotulo: "indústria" },
  uf: { col: `COALESCE(NULLIF(TRIM(v.uf), ''), '??')`, rotulo: "UF" },
  cliente: { col: "v.cliente", rotulo: "cliente" },
  mes: { col: `TO_CHAR(v.data, 'YYYY-MM')`, rotulo: "mês" },
  produto: { col: "v.produto_codigo", rotulo: "produto" },
} as const;

type Eixo = keyof typeof EIXOS;
const NOMES = Object.keys(EIXOS) as Eixo[];

export const CONSULTAR_VENDAS_CRUZADO_TOOL = {
  name: "consultar_vendas_cruzado",
  description:
    "Faturamento cruzado em DOIS eixos ao mesmo tempo — indústria × UF, cliente × mês, " +
    "indústria × mês, e por aí. Use para 'vendas por indústria e região', 'como cada " +
    "cliente evoluiu mês a mês', 'qual marca cresceu em qual estado'. Devolve também os " +
    "totais de cada linha e de cada coluna. Para UM eixo só, use consultar_vendas_periodo. " +
    "📈 CURVA SOBREPOSTA / 'cruzado' / 'vendas gerais da indústria X com as compras do " +
    "cliente Y mês a mês': use modo='serie_mensal' com `industria` e `cliente` (nome " +
    "parcial; `cidade`, `cliente_id` e `industria_id` desambiguam). Devolve a série mensal da indústria " +
    "inteira e de UM cadastro, com totais e participação JÁ CALCULADOS. Se o nome casar " +
    "com mais de um cadastro, ela devolve os candidatos: pergunte ao REP qual, nunca " +
    "escolha nem some. ⚠️ Cite SOMENTE valores presentes no payload (totais, meses, " +
    "participação). Não existe neste payload o total do cliente em outras indústrias nem " +
    "de outros cadastros ou de grupo de lojas: não escreva esses números.",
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
      linha: {
        type: "string",
        enum: [...NOMES],
        description: "O eixo das linhas. Padrão: industria.",
      },
      coluna: {
        type: "string",
        enum: [...NOMES],
        description: "O eixo das colunas. Padrão: uf.",
      },
      industria: {
        type: "string",
        description: "Filtra por indústria (nome parcial).",
      },
      uf: { type: "string", description: "Filtra por UF (ex.: MG)." },
      modo: {
        type: "string",
        enum: ["matriz", "serie_mensal"],
        description:
          "'matriz' (padrão): cruzamento de dois eixos. 'serie_mensal': curva mês a mês da " +
          "indústria inteira contra UM cliente (exige `industria` e `cliente`).",
      },
      cliente: {
        type: "string",
        description:
          "Só no modo serie_mensal: nome (parcial) do cliente. Informar cliente já ativa serie_mensal.",
      },
      cidade: {
        type: "string",
        description:
          "Só no modo serie_mensal: cidade do cadastro, para desambiguar nomes iguais.",
      },
      cliente_id: {
        type: "number",
        description:
          "Só no modo serie_mensal: código do cadastro escolhido entre os candidatos devolvidos.",
      },
      industria_id: {
        type: "number",
        description:
          "Só no modo serie_mensal: código da indústria escolhida entre os candidatos devolvidos (quando o nome casa com mais de uma).",
      },
      limite: {
        type: "number",
        description: "Quantas células devolver (1 a 400; padrão 150).",
      },
    },
    required: ["data_inicio", "data_fim"],
  },
} as const;

const DICA =
  "Informe o período e os dois eixos (linha/coluna): industria, uf, cliente, mes ou produto.";
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export async function consultarVendasCruzado(
  input: {
    data_inicio?: unknown;
    data_fim?: unknown;
    linha?: unknown;
    coluna?: unknown;
    industria?: unknown;
    uf?: unknown;
    limite?: unknown;
    modo?: unknown;
    cliente?: unknown;
    cidade?: unknown;
    cliente_id?: unknown;
    industria_id?: unknown;
  },
  ctx: ToolContext,
) {
  const erroCtx = checkContext(ctx, DICA);
  if (erroCtx) return erroCtx;

  /* Pedir um cliente é pedir a curva dele: o modelo esquece o `modo` com facilidade. */
  const querSerie =
    input?.modo === "serie_mensal" ||
    String(input?.cliente ?? "").trim() !== "" ||
    (input?.cliente_id !== undefined && input?.cliente_id !== null);
  if (querSerie) return serieMensal(input, ctx);

  const ini = String(input?.data_inicio ?? "");
  const fim = String(input?.data_fim ?? "");
  if (!DATE_RE.test(ini) || !DATE_RE.test(fim)) {
    return {
      erro: "datas_invalidas",
      mensagem: "De qual período você quer o cruzamento?",
      dica: DICA,
    };
  }

  const escolher = (v: unknown, padrao: Eixo): Eixo =>
    NOMES.includes(String(v ?? "") as Eixo) ? (String(v) as Eixo) : padrao;
  const linha = escolher(input?.linha, "industria");
  const coluna = escolher(input?.coluna, "uf");

  if (linha === coluna) {
    /* Cruzar um eixo com ele mesmo devolve a diagonal — parece resposta e não
       é. Melhor recusar e apontar a tool certa. */
    return {
      erro: "eixos_iguais",
      mensagem:
        `Os dois eixos são "${EIXOS[linha].rotulo}" — cruzar um eixo com ele mesmo não ` +
        `mostra nada. Escolha dois diferentes, ou use consultar_vendas_periodo para um só.`,
      dica: DICA,
    };
  }

  const limite = Math.max(1, Math.min(400, Number(input?.limite) || 150));

  const conds = ["v.data BETWEEN $1::date AND $2::date"];
  const params: unknown[] = [ini, fim];
  const industria = String(input?.industria ?? "").trim();
  if (industria) {
    params.push(`%${industria.replace(/[%_]/g, "\\$&")}%`);
    conds.push(`v.industria ILIKE $${params.length}`);
  }
  const uf = String(input?.uf ?? "")
    .trim()
    .toUpperCase()
    .slice(0, 2);
  if (uf) {
    params.push(uf);
    conds.push(`UPPER(COALESCE(v.uf, '')) = $${params.length}`);
  }
  const where = conds.join(" AND ");
  /* D-16/D-34 (F2.2): com cliente num dos eixos, as CÉLULAS são só da carteira de quem não é gestor (por código, nunca
     por nome); o `total` segue da EMPRESA e o da carteira vai ao lado. */
  const porCarteira = recorteDeCarteira(ctx);
  const afetado = porCarteira && (linha === "cliente" || coluna === "cliente");

  /* O TOTAL vem de consulta própria — não da soma das células devolvidas.
     Mesmo defeito que o V1 tem em toda tool de agregação (soma `rows` depois
     do LIMIT); aqui morde ainda mais, porque uma matriz estoura o limite bem
     antes de uma lista. */
  const totalQ = await runScopedQuery({
    sql: `
      SELECT COALESCE(SUM(v.valor), 0)::float8      AS valor,
             COALESCE(SUM(v.quantidade), 0)::float8 AS pecas,
             COUNT(DISTINCT v.pedido)::int          AS pedidos${
               afetado
                 ? `,
             COALESCE(SUM(v.valor) FILTER (WHERE ${naCarteiraSQL("v.cliente_id")}), 0)::float8 AS valor_da_carteira`
                 : ""
             }
        FROM v_iris_vendas_industria v
       WHERE ${where}
    `,
    params,
    tenantSchema: ctx.tenantSchema,
    vendedorId: ctx.vendedorId,
  });
  if (totalQ.ok === false) {
    return { erro: totalQ.reason, mensagem: totalQ.detail, dica: DICA };
  }
  const t = (totalQ.rows[0] ?? {}) as Record<string, number>;
  const totalValor = Number(t.valor ?? 0);

  const colLinha = EIXOS[linha].col;
  const colColuna = EIXOS[coluna].col;

  const q = await runScopedQuery({
    sql: `
      SELECT ${colLinha}                             AS linha,
             ${colColuna}                            AS coluna,
             COALESCE(SUM(v.valor), 0)::float8       AS valor,
             COALESCE(SUM(v.quantidade), 0)::float8  AS pecas,
             COUNT(DISTINCT v.pedido)::int           AS pedidos,
             COUNT(*) OVER ()::int                   AS celulas_no_total
        FROM v_iris_vendas_industria v
       WHERE ${where}${afetado ? ` AND ${naCarteiraSQL("v.cliente_id")}` : ""}
       GROUP BY 1, 2
       ORDER BY valor DESC
       LIMIT ${limite}
    `,
    params,
    tenantSchema: ctx.tenantSchema,
    vendedorId: ctx.vendedorId,
  });
  if (q.ok === false) {
    return { erro: q.reason, mensagem: q.detail, dica: DICA };
  }

  const linhas = q.rows as Array<Record<string, unknown>>;
  if (linhas.length === 0 && !(afetado && totalValor > 0)) {
    return {
      erro: "sem_dados",
      mensagem:
        `Nenhuma venda entre ${ini} e ${fim}` +
        (industria ? ` para "${industria}"` : "") +
        (uf ? ` em ${uf}` : "") +
        `. Vale conferir o período e os filtros antes de concluir que não houve venda.`,
      filtros: { industria: industria || null, uf: uf || null },
    };
  }

  const celulas = linhas.map((x) => ({
    linha: String(x.linha ?? "(sem nome)"),
    coluna: String(x.coluna ?? "(sem nome)"),
    valor: Number(Number(x.valor).toFixed(2)),
    pecas: Number(x.pecas),
    pedidos: Number(x.pedidos),
    pct:
      totalValor > 0
        ? Number(((Number(x.valor) / totalValor) * 100).toFixed(1))
        : 0,
  }));

  /* As MARGENS — o que separa uma matriz de uma lista comprida. Sem elas o REP
     soma de cabeça para saber quanto a MOBENSANI fez somando todas as UFs.
     ⚠️ São somadas sobre as células DEVOLVIDAS: quando a matriz é truncada, as
     margens cobrem só o que veio, e a resposta declara isso em `truncado`. */
  const margem = (chave: "linha" | "coluna") => {
    const m = new Map<
      string,
      { rotulo: string; valor: number; pedidos: number }
    >();
    for (const c of celulas) {
      const k = c[chave];
      const atual = m.get(k) ?? { rotulo: k, valor: 0, pedidos: 0 };
      atual.valor += c.valor;
      atual.pedidos += c.pedidos;
      m.set(k, atual);
    }
    return [...m.values()]
      .map((x) => ({ ...x, valor: Number(x.valor.toFixed(2)) }))
      .sort((a, b) => b.valor - a.valor);
  };

  const totalCelulas = linhas.length > 0 ? Number(linhas[0].celulas_no_total) : 0;

  return {
    periodo: { de: ini, ate: fim },
    eixos: { linha: EIXOS[linha].rotulo, coluna: EIXOS[coluna].rotulo },
    filtros: { industria: industria || null, uf: uf || null },
    total: {
      valor: Number(totalValor.toFixed(2)),
      pecas: Number(t.pecas ?? 0),
      pedidos: Number(t.pedidos ?? 0),
    },
    ...(afetado
      ? {
          ...marcaDoRecorte(ctx),
          total_da_carteira: { valor: Number(Number(t.valor_da_carteira ?? 0).toFixed(2)) },
        }
      : {}),
    celulas_no_total: totalCelulas,
    mostrando: celulas.length,
    truncado: totalCelulas > celulas.length,
    /* Margens: os totais de cada linha e de cada coluna, já ordenados. */
    por_linha: margem("linha"),
    por_coluna: margem("coluna"),
    celulas,
  };
}

/* ══════════════════════════════════════════════════════════════════════════
   MODO serie_mensal
   ══════════════════════════════════════════════════════════════════════════ */

const DICA_SERIE =
  "Informe o período, a indústria e o cliente (nome parcial; cidade ou cliente_id desambiguam).";
const VIEW = "v_iris_vendas_industria";

/** Maiúsculas, sem acento, espaços colapsados — o MESMO critério do SQL (`NORM_SQL`). */
export const normalizar = (v: string) =>
  v
    .trim()
    .replace(/\s+/g, " ")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toUpperCase();

/* Sem `unaccent`: o cluster não tem a extensão e DDL está fora de questão. `translate` é nativo.
   Os dois literais têm o MESMO comprimento (travado por teste). */
export const ACENTOS = "ÁÀÂÃÄáàâãäÉÈÊËéèêëÍÌÎÏíìîïÓÒÔÕÖóòôõöÚÙÛÜúùûüÇçÑñ";
export const SEM_ACENTO = "AAAAAAAAAAEEEEEEEEIIIIIIIIOOOOOOOOOOUUUUUUUUCCNN";
export const NORM_SQL = (col: string) =>
  `UPPER(translate(regexp_replace(COALESCE(${col}, ''), '\\s+', ' ', 'g'), '${ACENTOS}', '${SEM_ACENTO}'))`;

/** Padrão de LIKE seguro: `%`, `_` e `\` do que o REP digitou valem como letra. */
const likeDe = (v: string) => `%${normalizar(v).replace(/[\\%_]/g, "\\$&")}%`;

/** Texto numérico do SQL (`ROUND(...)::text`) → número com 2 casas exatas. */
const dinheiro = (t: unknown) => Number(Number(t ?? 0).toFixed(2));

/** Quantos candidatos a resposta de ambiguidade LISTA (o total real vai na mensagem). */
const MAX_LISTADOS = 20;
/** Teto de compradores varridos por nome; acima disso o nome é genérico demais para decidir. */
const MAX_COMPRADORES = 500;
/** Cadastros lidos pela busca de nome/razão social. Acima disso o nome é genérico demais (nunca se corta em silêncio). */
const MAX_CADASTROS = 500;
/** Com filtro de cidade, a leitura de compradores vai além da trava: a trava vale DEPOIS da cidade (A-c3). */
const MAX_COMPRADORES_LIDOS_COM_CIDADE = 5000;

interface Candidato {
  cliente_id: number;
  nome: string;
  cidade: string | null;
  uf: string | null;
  ativo: boolean | null;
  valor: number;
  pedidos: number;
}

const paraLista = (c: Candidato) => ({
  cliente_id: c.cliente_id,
  nome: c.nome,
  cidade: c.cidade,
  uf: c.uf,
  ativo: c.ativo,
  valor: c.valor,
  pedidos: c.pedidos,
});

async function serieMensal(
  input: {
    data_inicio?: unknown;
    data_fim?: unknown;
    industria?: unknown;
    cliente?: unknown;
    cidade?: unknown;
    cliente_id?: unknown;
    industria_id?: unknown;
  },
  ctx: ToolContext,
) {
  const ini = String(input?.data_inicio ?? "");
  const fim = String(input?.data_fim ?? "");
  if (!DATE_RE.test(ini) || !DATE_RE.test(fim) || ini > fim) {
    return {
      erro: "datas_invalidas",
      mensagem: "De qual período você quer a curva?",
      dica: DICA_SERIE,
    };
  }
  const indBusca = String(input?.industria ?? "").trim();
  const indIdPedido =
    input?.industria_id === undefined || input?.industria_id === null
      ? null
      : Number(input.industria_id);
  if (
    indIdPedido !== null &&
    !(Number.isInteger(indIdPedido) && indIdPedido > 0)
  ) {
    return {
      erro: "industria_id_invalido",
      mensagem:
        "industria_id precisa ser o código (inteiro positivo) de um dos candidatos.",
      dica: DICA_SERIE,
    };
  }
  if (!indBusca && indIdPedido === null) {
    return {
      erro: "industria_obrigatoria",
      mensagem:
        "A curva sobreposta compara UMA indústria com UM cliente. Qual indústria?",
      dica: DICA_SERIE,
    };
  }
  const cliBusca = String(input?.cliente ?? "").trim();
  const cliIdPedido =
    input?.cliente_id === undefined || input?.cliente_id === null
      ? null
      : Number(input.cliente_id);
  if (
    cliIdPedido !== null &&
    !(Number.isInteger(cliIdPedido) && cliIdPedido > 0)
  ) {
    return {
      erro: "cliente_id_invalido",
      mensagem:
        "cliente_id precisa ser o código (inteiro positivo) de um dos candidatos.",
      dica: DICA_SERIE,
    };
  }
  if (!cliBusca && cliIdPedido === null) {
    return {
      erro: "cliente_obrigatorio",
      mensagem:
        "A curva sobreposta compara a indústria com UM cliente. Qual cliente?",
      dica: DICA_SERIE,
    };
  }
  const cidade = String(input?.cidade ?? "").trim();
  const sc = { tenantSchema: ctx.tenantSchema, vendedorId: ctx.vendedorId };
  /* D-16/D-34 (F2.2): o comprador procurado por NOME na coletiva só pode ser da carteira (por código). */
  const porCarteira = recorteDeCarteira(ctx);

  /* ── 1. A indústria, por NOME ou CÓDIGO: ambiguidade volta ao REP ───────── */
  const indQ = await runScopedQuery({
    sql: `
      SELECT v.industria_id AS id, MAX(v.industria) AS nome
        FROM ${VIEW} v
       WHERE v.data BETWEEN $1::date AND $2::date
         AND ${NORM_SQL("v.industria")} LIKE $3
         ${indIdPedido !== null ? "AND v.industria_id = $4" : ""}
       GROUP BY v.industria_id
       ORDER BY 2, 1
       LIMIT 21
    `,
    params: [
      ini,
      fim,
      indIdPedido !== null ? "%" : likeDe(indBusca),
      ...(indIdPedido !== null ? [indIdPedido] : []),
    ],
    ...sc,
  });
  if (indQ.ok === false) {
    return { erro: indQ.reason, mensagem: indQ.detail, dica: DICA_SERIE };
  }
  const inds = indQ.rows as Array<{ id: number; nome: string }>;
  if (inds.length === 0) {
    return {
      erro: "industria_nao_encontrada",
      mensagem: `Não achei venda da indústria "${indBusca || indIdPedido}" entre ${ini} e ${fim}. Vale conferir a grafia e o período.`,
      procurado: indBusca || String(indIdPedido),
    };
  }
  /* Nome IGUAL em mais de um código de indústria (cadastro legado duplica): usar o primeiro
     calaria as vendas do outro. Nunca soma, nunca descarta — pede a escolha. */
  const exatas = inds.filter(
    (x) => normalizar(String(x.nome)) === normalizar(indBusca),
  );
  if (inds.length > 1 && exatas.length !== 1) {
    const total =
      inds.length > MAX_LISTADOS
        ? `mais de ${MAX_LISTADOS}`
        : String(inds.length);
    return {
      erro: "industria_ambigua",
      mensagem:
        exatas.length > 1
          ? `Há ${exatas.length} códigos de indústria com o nome "${indBusca}". Qual deles? Nada é somado.`
          : `"${indBusca}" casa com ${total} indústrias. Qual delas?`,
      candidatos: inds.slice(0, MAX_LISTADOS).map((x) => ({
        id: Number(x.id),
        nome: String(x.nome).trim(),
      })),
      dica: "Peça ao REP qual indústria e chame de novo com industria_id.",
    };
  }
  const ind = exatas.length === 1 ? exatas[0] : inds[0];
  const indId = Number(ind.id);
  const indNome = String(ind.nome).trim();

  /* ── 2. O cadastro (escopado por vendedor): cidade/ativo e a busca por RAZÃO SOCIAL ── */
  const paramCli = cliIdPedido !== null ? cliIdPedido : likeDe(cliBusca);
  /* CIDADE: com `cliente_id` explícito o REP já escolheu o cadastro: o filtro não se aplica. */
  const filtraCidade = cidade !== "" && cliIdPedido === null;
  const maxLidos = filtraCidade
    ? MAX_COMPRADORES_LIDOS_COM_CIDADE
    : MAX_COMPRADORES;
  const cadQ = await runScopedQuery({
    sql: `
      SELECT v.cliente_id AS id,
             COALESCE(NULLIF(TRIM(v.nome_reduzido), ''), v.razao_social) AS nome,
             v.cidade, v.uf, v.cliente_ativo AS ativo
        FROM v_iris_clientes v
       WHERE ${
         cliIdPedido !== null
           ? "v.cliente_id = $1"
           : `(${NORM_SQL("v.nome_reduzido")} LIKE $1 OR ${NORM_SQL("v.razao_social")} LIKE $1)`
       }
       ORDER BY v.cliente_id
       LIMIT ${MAX_CADASTROS + 1}
    `,
    params: [paramCli],
    ...sc,
  });
  if (cadQ.ok === false) {
    return { erro: cadQ.reason, mensagem: cadQ.detail, dica: DICA_SERIE };
  }
  if (cadQ.rows.length > MAX_CADASTROS) {
    return {
      erro: "cadastro_generico_demais",
      mensagem: `"${cliBusca}" casa com mais de ${MAX_CADASTROS} cadastros. Informe um nome mais específico (ou o código do cadastro).`,
      procurado: cliBusca,
    };
  }
  const cadastro = new Map<
    number,
    { nome: string; cidade: string | null; uf: string | null; ativo: boolean }
  >();
  for (const r of cadQ.rows as Array<Record<string, unknown>>) {
    cadastro.set(Number(r.id), {
      nome: String(r.nome ?? "").trim(),
      cidade: r.cidade ? String(r.cidade).trim() : null,
      uf: r.uf ? String(r.uf).trim() : null,
      ativo: r.ativo === true,
    });
  }

  /* ── 3. Quem COMPROU da indústria: pelo nome da venda (reduzido) OU pelo código de um cadastro
        achado pela razão social. Sem LIMIT antes do filtro de cidade; ordem determinística. ── */
  const comprasQ = await runScopedQuery({
    sql: `
      SELECT v.cliente_id,
             MAX(v.cliente)                                  AS nome,
             MAX(v.uf)                                       AS uf,
             ROUND(SUM(v.valor)::numeric, 2)::text           AS valor,
             COUNT(DISTINCT v.pedido)::int                   AS pedidos
        FROM ${VIEW} v
       WHERE v.industria_id = $1
         AND v.data BETWEEN $2::date AND $3::date${porCarteira ? ` AND ${naCarteiraSQL("v.cliente_id")}` : ""}
         ${
           cliIdPedido !== null
             ? "AND v.cliente_id = $4"
             : `AND (${NORM_SQL("v.cliente")} LIKE $4 OR v.cliente_id = ANY($5::int[]))`
         }
       GROUP BY v.cliente_id
       ORDER BY SUM(v.valor) DESC, v.cliente_id
       LIMIT ${maxLidos + 1}
    `,
    params: [
      indId,
      ini,
      fim,
      paramCli,
      ...(cliIdPedido !== null ? [] : [[...cadastro.keys()]]),
    ],
    ...sc,
  });
  if (comprasQ.ok === false) {
    return {
      erro: comprasQ.reason,
      mensagem: comprasQ.detail,
      dica: DICA_SERIE,
    };
  }
  const genericoDemais = () => ({
    erro: "cliente_generico_demais",
    mensagem: `"${cliBusca}" casa com mais de ${maxLidos} compradores de ${indNome}. Informe um nome mais específico (ou o código do cadastro).`,
    procurado: cliBusca,
  });
  if (comprasQ.rows.length > maxLidos) return genericoDemais();

  const comCompra: Candidato[] = (
    comprasQ.rows as Array<Record<string, unknown>>
  ).map((r) => {
    const id = Number(r.cliente_id);
    const c = cadastro.get(id);
    return {
      cliente_id: id,
      nome: String(r.nome ?? c?.nome ?? "(sem nome)").trim(),
      cidade: c?.cidade ?? null,
      uf: c?.uf ?? (r.uf ? String(r.uf).trim() : null),
      ativo: c ? c.ativo : null,
      valor: dinheiro(r.valor),
      pedidos: Number(r.pedidos),
    };
  });
  /* Os que casam o nome mas NÃO compraram da indústria no período: ficam fora da curva
     (valor zero em todo mês), mas são DECLARADOS — o REP vê o que foi descartado. */
  const idsCompra = new Set(comCompra.map((c) => c.cliente_id));
  const semCompra = [...cadastro.entries()]
    .filter(([id]) => !idsCompra.has(id))
    .slice(0, MAX_LISTADOS)
    .map(([id, c]) => ({
      cliente_id: id,
      nome: c.nome,
      cidade: c.cidade,
      ativo: c.ativo,
    }));

  /* CIDADE: cidade DESCONHECIDA (cadastro de outro vendedor) nunca é a cidade pedida. */
  const cidadeBate = (c: Candidato) =>
    c.cidade !== null && normalizar(c.cidade).includes(normalizar(cidade));
  const candidatos = filtraCidade ? comCompra.filter(cidadeBate) : comCompra;
  const cidadeNaoConferida = filtraCidade
    ? comCompra.filter((c) => c.cidade === null)
    : [];

  if (candidatos.length === 0 && cidadeNaoConferida.length > 0) {
    return {
      erro: "cidade_nao_conferida",
      mensagem:
        `Nenhum cadastro que eu consiga conferir em ${cidade} comprou de ${indNome} entre ${ini} e ${fim}, ` +
        `mas ${cidadeNaoConferida.length} cadastro(s) com esse nome compraram e a cidade deles não consta no que posso ver ` +
        `(sem cidade no cadastro ou fora da sua carteira). Qual deles? A curva é de UM cadastro: nada é somado.`,
      procurado: cliBusca,
      candidatos: cidadeNaoConferida.slice(0, MAX_LISTADOS).map(paraLista),
      dica: "Peça ao REP o cadastro (código) e chame de novo com cliente_id.",
    };
  }
  if (candidatos.length === 0) {
    return {
      erro: "cliente_sem_compra_no_recorte",
      mensagem:
        `Nenhum cadastro que case com "${cliBusca || cliIdPedido}"` +
        (filtraCidade ? ` em ${cidade}` : "") +
        ` comprou de ${indNome} entre ${ini} e ${fim}. Vale conferir o nome, a cidade e o período. ` +
        (porCarteira
          ? `(A busca só enxerga a SUA carteira: o cliente pode existir na carteira de outro vendedor. Não afirme que ele não existe nem que não comprou.)`
          : `(A busca pelo nome reduzido cobre todos os vendedores; pela razão social, só a sua carteira.)`),
      cadastros_sem_compra_no_recorte: semCompra,
      ...marcaDoRecorte(ctx),
    };
  }
  if (candidatos.length > 1) {
    return {
      erro: "cliente_ambiguo",
      mensagem:
        `"${cliBusca}" casa com ${candidatos.length} cadastros que compraram de ${indNome} no período` +
        (candidatos.length > MAX_LISTADOS
          ? ` (listo os ${MAX_LISTADOS} maiores)`
          : "") +
        `. Qual deles? A curva é de UM cadastro: nada é somado.`,
      procurado: cliBusca,
      total_de_candidatos: candidatos.length,
      candidatos: candidatos.slice(0, MAX_LISTADOS).map(paraLista),
      dica: "Peça ao REP o cadastro (código/cidade) e chame de novo com cliente_id.",
    };
  }
  const alvo = candidatos[0];

  /* ── 3. A série mensal e os TOTAIS — tudo no SQL ────────────────────────── */
  const serieQ = await runScopedQuery({
    sql: `
      WITH lim AS (
        SELECT date_trunc('month', $2::date) AS m0,
               date_trunc('month', MAX(v.data)) AS m1
          FROM ${VIEW} v
         WHERE v.industria_id = $1 AND v.data BETWEEN $2::date AND $3::date
      ), meses AS (
        SELECT generate_series(m0, m1, interval '1 month') AS m FROM lim
      ), ind AS (
        SELECT date_trunc('month', v.data) AS m, SUM(v.valor)::numeric AS valor,
               COUNT(DISTINCT v.pedido) AS pedidos
          FROM ${VIEW} v
         WHERE v.industria_id = $1 AND v.data BETWEEN $2::date AND $3::date
         GROUP BY 1
      ), cli AS (
        SELECT date_trunc('month', v.data) AS m, SUM(v.valor)::numeric AS valor,
               COUNT(DISTINCT v.pedido) AS pedidos
          FROM ${VIEW} v
         WHERE v.industria_id = $1 AND v.cliente_id = $4
           AND v.data BETWEEN $2::date AND $3::date
         GROUP BY 1
      )
      SELECT TO_CHAR(meses.m, 'YYYY-MM')                      AS mes,
             ROUND(COALESCE(ind.valor, 0), 2)::text           AS industria_total,
             COALESCE(ind.pedidos, 0)::int                    AS industria_pedidos,
             ROUND(COALESCE(cli.valor, 0), 2)::text           AS cliente_valor,
             COALESCE(cli.pedidos, 0)::int                    AS cliente_pedidos
        FROM meses
        LEFT JOIN ind ON ind.m = meses.m
        LEFT JOIN cli ON cli.m = meses.m
       ORDER BY 1
    `,
    params: [indId, ini, fim, alvo.cliente_id],
    ...sc,
  });
  if (serieQ.ok === false) {
    return { erro: serieQ.reason, mensagem: serieQ.detail, dica: DICA_SERIE };
  }
  const totQ = await runScopedQuery({
    sql: `
      SELECT ROUND(COALESCE(SUM(v.valor), 0)::numeric, 2)::text                          AS ind_valor,
             COUNT(DISTINCT v.pedido)::int                                               AS ind_pedidos,
             ROUND(COALESCE(SUM(v.valor) FILTER (WHERE v.cliente_id = $4), 0)::numeric, 2)::text AS cli_valor,
             COUNT(DISTINCT v.pedido) FILTER (WHERE v.cliente_id = $4)::int              AS cli_pedidos
        FROM ${VIEW} v
       WHERE v.industria_id = $1 AND v.data BETWEEN $2::date AND $3::date
    `,
    params: [indId, ini, fim, alvo.cliente_id],
    ...sc,
  });
  if (totQ.ok === false) {
    return { erro: totQ.reason, mensagem: totQ.detail, dica: DICA_SERIE };
  }
  const t = (totQ.rows[0] ?? {}) as Record<string, unknown>;
  const indTotal = dinheiro(t.ind_valor);
  const cliTotal = dinheiro(t.cli_valor);
  const participacao =
    indTotal > 0 ? Number(((cliTotal / indTotal) * 100).toFixed(1)) : null;

  const meses = (serieQ.rows as Array<Record<string, unknown>>).map((r) => ({
    mes: String(r.mes),
    industria_total: dinheiro(r.industria_total),
    industria_pedidos: Number(r.industria_pedidos),
    cliente_valor: dinheiro(r.cliente_valor),
    cliente_pedidos: Number(r.cliente_pedidos),
  }));

  return {
    modo: "serie_mensal",
    periodo: { de: ini, ate: fim },
    industria: { industria_id: indId, nome: indNome },
    cliente: {
      cliente_id: alvo.cliente_id,
      nome: alvo.nome,
      cidade: alvo.cidade,
      uf: alvo.uf,
      ativo: alvo.ativo,
      escopo: "um_cadastro",
    },
    escopo_da_curva:
      `UM cadastro de cliente (código ${alvo.cliente_id}) contra a indústria inteira. ` +
      `Não é grupo de lojas nem soma de cadastros.`,
    totais: {
      industria: { valor: indTotal, pedidos: Number(t.ind_pedidos ?? 0) },
      cliente: { valor: cliTotal, pedidos: Number(t.cli_pedidos ?? 0) },
      participacao_pct: participacao,
    },
    /* Texto pronto: o modelo CITA estes, não recalcula. */
    texto_pronto: {
      industria_total: brl(indTotal),
      cliente_total: brl(cliTotal),
      participacao:
        participacao === null ? null : `${decimalBR(participacao)}%`,
    },
    meses,
    ...marcaDoRecorte(ctx),
    cadastros_sem_compra_no_recorte: semCompra,
    ...(cidadeNaoConferida.length > 0
      ? {
          cadastros_de_cidade_nao_conferida: cidadeNaoConferida
            .slice(0, MAX_LISTADOS)
            .map((c) => ({ cliente_id: c.cliente_id, nome: c.nome })),
        }
      : {}),
    aviso_de_leitura:
      "Cite somente os valores deste payload. Ele NÃO traz o total do cliente em outras " +
      "indústrias, nem de outros cadastros ou do grupo de lojas: não escreva esses números.",
  };
}

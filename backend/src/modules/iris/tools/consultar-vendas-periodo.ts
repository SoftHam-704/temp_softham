/**
 * consultar_vendas_periodo — o "quanto vendi" com recorte livre.
 *
 * ── Portada do V1 (2026-08-28) ────────────────────────────────────────────
 * Origem: `RepOne/backend/src/modules/iris/tools/consultar-vendas-periodo.ts`
 * (140 linhas). É a tool mais pedida do V1: qualquer pergunta de faturamento
 * com um "por" no meio ("por indústria", "por cliente", "por mês", "por UF")
 * cai aqui.
 *
 * A `minhas_vendas` do V2 responde o total do período; esta responde a
 * DECOMPOSIÇÃO — que é o que separa consulta de análise.
 *
 * ── 🔴 O que o V1 faz e o V2 NÃO consegue fazer hoje ──────────────────────
 * O V1 tem um parâmetro `escopo` (pedido | cotacao | ambos), nascido de lacunas
 * de 31/07 (promarrep, Maria Salazar): *"valor total de cada fábrica, em pedido
 * e cotação separados"*. A regra de ouro dele: **cotação NUNCA soma com
 * pedido** — somar seria inflar faturamento com proposta que o cliente ainda
 * não aprovou.
 *
 * No V2 essa pergunta não tem resposta possível, e a causa é estrutural: as
 * views `v_iris_*` filtram `ped_situacao IN ('P','F')` no CORPO da view.
 * Cotação está fora antes de qualquer tool rodar.
 *
 * Medido no lab em 2026-08-28 (softhamdev, tabela crua, todos os vendedores),
 * com a semântica conferida em `shared/utils/situacao-pedido.ts` do V1:
 *
 *   P 6.148  Pedido ................ ✅ venda
 *   F    47  Faturado .............. ✅ venda
 *   E   280  Excluído .............. ❌ correto ficar fora
 *   B   198  BONIFICAÇÃO (R$ 840k) . ❌ correto — mercadoria sem cobrança
 *   D     2  Bonificação pendente .. ❌ correto
 *   X    10  Cancelado (R$ 418k) ... ❌ correto
 *   C    32 ┐ COTAÇÃO ............... 🔴 42 docs, R$ 415 mil INVISÍVEIS
 *   A    10 ┘                          — e essa é pergunta legítima de REP
 *
 * Ou seja: o filtro da view está CERTO em quase tudo. Bonificação não é
 * faturamento (o REP não vendeu, a indústria bonificou), cancelado e excluído
 * também não. A única perda real é a cotação — proposta viva, que o REP
 * acompanha e a IRIS hoje não enxerga.
 *
 * **Portanto esta tool NÃO aceita `escopo`.** Prometer o parâmetro e devolver
 * sempre só pedido seria pior que não ter: a IRIS afirmaria "cotação: R$ 0"
 * com confiança. Quando as views ganharem `C`/`A`/`CC`, o parâmetro entra —
 * com a regra do V1 intacta: nunca somar cotação e pedido no mesmo número.
 */
import { runScopedQuery } from "../../../shared/iris-sql-runner";
import { checkContext, ToolContext } from "./ctx";
import {
  marcaDoRecorte,
  naCarteiraSQL,
  TOTAL_DA_CARTEIRA,
  recorteDeCarteira,
} from "./_carteira-propria";
import {
  AVISO_DOS_CALCULOS,
  calculosDaSerieMensal,
} from "./_calculos-da-serie";
import { destaquesDaSerieMensal } from "./_destaques-da-serie";
import { leituraDosListados } from "./_total-dos-listados";

export const CONSULTAR_VENDAS_PERIODO_TOOL = {
  name: "consultar_vendas_periodo",
  description:
    "Vendas de um período DECOMPOSTAS por um eixo: indústria, cliente, mês, UF ou produto. " +
    "Use para 'quais as principais/top/maiores indústrias', 'quanto vendi por indústria', 'faturamento por cliente em julho', 'vendas por " +
    "estado'. Aceita filtro por indústria e por cliente (busca parcial pelo nome). Para o " +
    "total puro do período sem quebra, use minhas_vendas. Só conta pedido válido — cotação " +
    "não entra em faturamento. " +
    /* Gêmeo do aviso em `agrupar-clientes-rede.ts`: nome de cliente começando
       com "REDE" levava a IRIS para a tool de agrupamento, que respondia
       "não encontrei" com razão — e o REP ficava sem o número. */
    "✅ É ESTA a tool para 'quanto vendi para o CLIENTE X', mesmo quando o nome " +
    "dele começa com 'REDE' ou 'GRUPO' — passe o nome em `cliente` e ela busca " +
    "por aproximação no cadastro. " +
    AVISO_DOS_CALCULOS,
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
      agrupar_por: {
        type: "string",
        enum: ["industria", "cliente", "mes", "uf", "produto", "nenhum"],
        description: "Eixo da quebra. Padrão: industria.",
      },
      industria: {
        type: "string",
        description: "Filtra por indústria (nome parcial).",
      },
      cliente: {
        type: "string",
        description: "Filtra por cliente (nome parcial).",
      },
      limite: {
        type: "number",
        description: "Quantos grupos devolver (1 a 100; padrão 30).",
      },
    },
    required: ["data_inicio", "data_fim"],
  },
} as const;

const DICA =
  "Informe o período (YYYY-MM-DD) e o eixo em agrupar_por (industria/cliente/mes/uf/produto).";
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/* Whitelist de eixo → coluna. NUNCA interpolar entrada do usuário em SQL:
   o valor que entra na query vem SEMPRE deste mapa, nunca do input. */
const EIXOS = {
  industria: { col: "v.industria", rotulo: "indústria" },
  cliente: { col: "v.cliente", rotulo: "cliente" },
  mes: { col: `TO_CHAR(v.data, 'YYYY-MM')`, rotulo: "mês" },
  uf: { col: `COALESCE(v.uf, '??')`, rotulo: "UF" },
  produto: { col: "v.produto_codigo", rotulo: "produto" },
} as const;

type Eixo = keyof typeof EIXOS;

export async function consultarVendasPeriodo(
  input: {
    data_inicio?: unknown;
    data_fim?: unknown;
    agrupar_por?: unknown;
    industria?: unknown;
    cliente?: unknown;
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
      mensagem: "De qual período você quer as vendas?",
      dica: DICA,
    };
  }
  if (ini > fim) {
    return {
      erro: "periodo_invertido",
      mensagem: `O início (${ini}) é depois do fim (${fim}).`,
      dica: DICA,
    };
  }

  const pedido = String(input?.agrupar_por ?? "industria");
  const semQuebra = pedido === "nenhum";
  const eixo: Eixo = (Object.keys(EIXOS) as Eixo[]).includes(pedido as Eixo)
    ? (pedido as Eixo)
    : "industria";
  const limite = Math.max(1, Math.min(100, Number(input?.limite) || 30));
  const industria = String(input?.industria ?? "").trim();
  const cliente = String(input?.cliente ?? "").trim();

  const porCarteira = recorteDeCarteira(ctx);
  const conds = ["v.data BETWEEN $1::date AND $2::date"];
  const params: unknown[] = [ini, fim];
  if (industria) {
    params.push(`%${industria}%`);
    conds.push(`v.industria ILIKE $${params.length}`);
  }
  if (cliente) {
    params.push(`%${cliente}%`);
    conds.push(`v.cliente ILIKE $${params.length}`);
    /* D-16/D-34: o filtro por NOME de cliente é consulta a cliente: só a carteira (por código, não por nome). */
    if (porCarteira) conds.push(naCarteiraSQL("v.cliente_id"));
  }
  const where = conds.join(" AND ");
  /* O recorte mexe no resultado só quando há cliente na jogada: eixo cliente ou filtro por cliente. */
  const afetado =
    porCarteira && (cliente !== "" || (!semQuebra && eixo === "cliente"));

  /* O TOTAL vem da sua própria consulta, não da soma das linhas devolvidas.
     O V1 soma `rows` depois do LIMIT — é o bug do "200 vs 281": com 40
     indústrias e limite 30, o total ficaria 25% menor e a IRIS afirmaria esse
     número. Aqui o total é o total, e o `pct` de cada grupo é calculado
     sobre ele — então os percentuais somam menos de 100% quando há corte, que
     é exatamente a verdade. */
  const totalQ = await runScopedQuery({
    sql: `
      SELECT COALESCE(SUM(v.valor), 0)::float8        AS valor,
             COALESCE(SUM(v.quantidade), 0)::float8   AS pecas,
             COUNT(DISTINCT v.pedido)::int            AS pedidos,
             COUNT(DISTINCT v.cliente_id)::int        AS clientes${
               porCarteira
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
  const total = {
    valor: Number(t.valor ?? 0),
    pecas: Number(t.pecas ?? 0),
    pedidos: Number(t.pedidos ?? 0),
    clientes: Number(t.clientes ?? 0),
  };

  const cabecalho = {
    periodo: { de: ini, ate: fim },
    filtros: {
      industria: industria || null,
      cliente: cliente || null,
    },
    total,
    ...(afetado ? marcaDoRecorte(ctx) : {}),
    ...(afetado && !cliente
      ? { total_da_carteira: { valor: Number(t.valor_da_carteira ?? 0) } }
      : {}),
    ...(afetado && cliente
      ? {
          ...TOTAL_DA_CARTEIRA,
          aviso_filtro_cliente:
            "O filtro por nome de cliente só enxerga a carteira de quem pergunta: total zero não prova que o " +
            "cliente não existe nem que não comprou. Não afirme isso.",
        }
      : {}),
  };

  if (semQuebra) return { ...cabecalho, agrupado_por: null, grupos: null };

  const col = EIXOS[eixo].col;
  /* Por mês ordena CRONOLOGICAMENTE (é uma série, não um ranking); os outros
     eixos ordenam por valor, que é o que a pergunta quer ver primeiro. */
  const ordem = eixo === "mes" ? "rotulo ASC" : "valor DESC";
  const nomeProduto = eixo === "produto" ? ", MAX(v.produto_nome) AS nome" : "";

  const consultaDosGrupos = `
      SELECT ${col}                                   AS rotulo${nomeProduto},
             COALESCE(SUM(v.valor), 0)::float8        AS valor,
             COALESCE(SUM(v.quantidade), 0)::float8   AS pecas,
             COUNT(DISTINCT v.pedido)::int            AS pedidos,
             COUNT(*) OVER ()::int                    AS total_real
        FROM v_iris_vendas_industria v
       WHERE ${where}${porCarteira && eixo === "cliente" ? ` AND ${naCarteiraSQL("v.cliente_id")}` : ""}
       GROUP BY ${col}
       ORDER BY ${ordem}
       LIMIT ${limite}
    `;
  /* Fora do recorte e da série mensal, a soma dos LISTADOS sai do banco (janela sobre as linhas do LIMIT). */
  const somaOsListados = !porCarteira && eixo !== "mes";
  const gruposQ = await runScopedQuery({
    sql: somaOsListados
      ? `
      SELECT g.*, ROUND((SUM(g.valor) OVER ())::numeric, 2)::float8 AS total_dos_listados
        FROM (${consultaDosGrupos}) g
       ORDER BY ${ordem}
    `
      : consultaDosGrupos,
    params,
    tenantSchema: ctx.tenantSchema,
    vendedorId: ctx.vendedorId,
  });
  if (gruposQ.ok === false) {
    return { erro: gruposQ.reason, mensagem: gruposQ.detail, dica: DICA };
  }

  const linhas = gruposQ.rows as Array<Record<string, unknown>>;
  const totalGrupos = linhas.length > 0 ? Number(linhas[0].total_real) : 0;

  /* Série cortada pelo limite não tem média nem variação confiáveis. */
  const calculos =
    eixo === "mes" && totalGrupos === linhas.length && linhas.length > 0
      ? calculosDaSerieMensal(
          linhas.map((x) => ({
            rotulo: String(x.rotulo),
            valor: Number(x.valor),
          })),
          total.valor,
          cabecalho.periodo,
        )
      : undefined;

  /* Só quando a lista está CORTADA: completa, a soma é o próprio total. */
  const soma =
    somaOsListados && totalGrupos > linhas.length
      ? Number(linhas[0]?.total_dos_listados)
      : NaN;

  return {
    ...cabecalho,
    ...(Number.isFinite(soma)
      ? {
          total_dos_listados: soma,
          leitura_dos_totais: leituraDosListados({
            quantos: linhas.length,
            soma,
            total: total.valor,
            filtrado: !!(industria || cliente),
          }),
        }
      : {}),
    ...(calculos ? { calculos } : {}),
    ...(calculos && ctx.destaquesDaSerie
      ? {
          destaques: destaquesDaSerieMensal(
            linhas.map((x) => ({
              rotulo: String(x.rotulo),
              valor: Number(x.valor),
            })),
            cabecalho.periodo,
          ),
        }
      : {}),
    agrupado_por: EIXOS[eixo].rotulo,
    grupos_no_total: totalGrupos,
    mostrando: linhas.length,
    truncado: totalGrupos > linhas.length,
    grupos: linhas.map((x) => ({
      rotulo: String(x.rotulo ?? "(sem nome)"),
      ...(x.nome ? { nome: x.nome } : {}),
      valor: Number(x.valor),
      pecas: Number(x.pecas),
      pedidos: Number(x.pedidos),
      /* Percentual sobre o total REAL do período. Quando a lista está
         truncada os pct somam menos de 100% — e isso é o correto: o resto
         existe, só não coube. */
      pct:
        total.valor > 0
          ? Number(((Number(x.valor) / total.valor) * 100).toFixed(1))
          : 0,
    })),
  };
}

/**
 * curva_abc — Pareto: quem são os poucos que fazem a maior parte do dinheiro.
 *
 * ── Portada do V1 (2026-08-28) ────────────────────────────────────────────
 * Origem: `RepOne/backend/src/modules/iris/tools/curva-abc.ts` (63 linhas).
 *
 * A = até 80% do faturamento acumulado · B = 80–95% · C = o resto. Os cortes
 * de 80/95 são os do V1 e ficam: os REPs já leem "cliente A" com esse
 * significado, e mudar a régua tornaria as duas versões incomparáveis durante
 * a migração — que é justamente quando a comparação importa.
 *
 * ── O que o V1 já faz certo, e por isso foi preservado ────────────────────
 * A query NÃO tem LIMIT: classifica a carteira inteira e só corta na
 * apresentação. Sem isso a curva seria calculada sobre um pedaço e o "80%"
 * não seria 80% de nada. É o oposto do que a `ranking_clientes` do V1 faz —
 * ver a nota lá.
 *
 * ── 🔴 O ajuste que a prova no lab obrigou ────────────────────────────────
 * O V1 classifica pelo acumulado DEPOIS de somar o item. Numa carteira
 * concentrada isso colapsa: medido em 2026-08-28, a REDE ANCORA BH sozinha faz
 * 90,2% do faturamento — o primeiro item já estoura os 80%, cai em B, e a
 * resposta sai com **"curva A: 0 clientes"** numa carteira onde um cliente É a
 * carteira.
 *
 * Concentração não é exceção no ramo: é o caso comum de quem tem uma rede
 * grande. E era exatamente essa a informação que o Pareto deveria dar.
 *
 * Aqui a faixa é decidida pelo acumulado ANTES do item, então quem cruza a
 * fronteira pertence à faixa que fecha. O primeiro item é sempre A.
 *
 * ── Outros ajustes do Rito ────────────────────────────────────────────────
 * 1. O corte de apresentação é PARAMETRIZÁVEL e a resposta diz que cortou.
 *    O V1 fatia em 100 silenciosamente.
 * 2. Devolve `linha_de_corte`: o menor valor que ainda é curva A. É a
 *    informação ACIONÁVEL — "faltam R$ 3 mil pro Fulano virar A" é conversa de
 *    vendedor; "a curva A tem 12 clientes" é estatística.
 */
import { runScopedQuery } from "../../../shared/iris-sql-runner";
import { checkContext, ToolContext } from "./ctx";
import {
  idsDaCarteira,
  marcaDoRecorte,
  recorteDeCarteira,
} from "./_carteira-propria";

export const CURVA_ABC_TOOL = {
  name: "curva_abc",
  description:
    "Curva ABC (Pareto) de clientes ou produtos num período: A = os que fazem até 80% do " +
    "faturamento, B = os 80–95%, C = a cauda. Use para 'curva ABC', 'quais clientes fazem " +
    "meu faturamento', 'concentração da carteira', 'quais produtos puxam a venda'. Classifica " +
    "a carteira INTEIRA, mesmo mostrando só os primeiros.",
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
      dimensao: {
        type: "string",
        enum: ["cliente", "produto", "industria"],
        description: "O que classificar. Padrão: cliente.",
      },
      industria: {
        type: "string",
        description: "Restringe a uma indústria (nome parcial).",
      },
      limite: {
        type: "number",
        description:
          "Quantas linhas devolver (1 a 200; padrão 50). A curva é calculada sobre tudo.",
      },
      apenas_curva: {
        type: "string",
        enum: ["A", "B", "C"],
        description:
          "Devolve só uma das faixas. Útil para 'quem são meus clientes A'.",
      },
    },
    required: ["data_inicio", "data_fim"],
  },
} as const;

const DICA =
  "Informe o período (YYYY-MM-DD) e a dimensão (cliente/produto/industria).";
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * `chave` = o que AGRUPA; `rotulo` = o que aparece. Cliente agrupa pelo CÓDIGO (`cliente_id`), nunca pelo nome
 * reduzido: dois clientes diferentes com o mesmo nome reduzido viravam um só (282 → 281 no lab) e um cliente pequeno
 * podia "subir" de classe somado a um homônimo (F5 P-5). O nome é só o rótulo.
 */
const DIMENSOES = {
  cliente: {
    chave: "v.cliente_id",
    rotulo: "COALESCE(MIN(v.cliente), '(sem nome)')",
  },
  produto: {
    chave: `COALESCE(NULLIF(TRIM(v.produto_codigo), ''), '(sem código)')`,
    rotulo: `COALESCE(NULLIF(TRIM(v.produto_codigo), ''), '(sem código)')`,
  },
  industria: { chave: "v.industria", rotulo: "v.industria" },
} as const;

type Dimensao = keyof typeof DIMENSOES;

/** Os cortes do Pareto, na convenção que os REPs já leem no V1. */
export const CORTE_A = 80;
export const CORTE_B = 95;

/**
 * Classifica uma lista JÁ ORDENADA por valor decrescente em A/B/C.
 *
 * Isolada porque é a regra, e porque o caso que a quebrou (carteira onde um
 * cliente faz 90%) não aparece em toda base — precisa de teste próprio para
 * não voltar. Ver a nota do cabeçalho.
 */
export function classificarPareto<T extends { valor: number }>(
  itens: T[],
): Array<T & { pct: number; pct_acumulado: number; curva: "A" | "B" | "C" }> {
  const total = itens.reduce((s, x) => s + x.valor, 0);
  let acumulado = 0;
  return itens.map((x) => {
    const pctAntes = total > 0 ? (acumulado / total) * 100 : 0;
    acumulado += x.valor;
    const pctAcc = total > 0 ? (acumulado / total) * 100 : 0;
    return {
      ...x,
      pct: total > 0 ? Number(((x.valor / total) * 100).toFixed(1)) : 0,
      pct_acumulado: Number(pctAcc.toFixed(1)),
      curva: (pctAntes < CORTE_A ? "A" : pctAntes < CORTE_B ? "B" : "C") as
        "A" | "B" | "C",
    };
  });
}

/**
 * Totais por faixa. Soma em VALOR CHEIO e arredonda só no fim: arredondar o acumulado a cada passo deixava a classe B
 * alguns centavos acima da soma direta (R$ 0,05 no lab; F5 P-8). PURA — é o que o teste exercita.
 */
export function resumirPorCurva(
  classificados: Array<{ curva: "A" | "B" | "C"; valor: number }>,
): Record<"A" | "B" | "C", { qtd: number; valor: number }> {
  const bruto = { A: 0, B: 0, C: 0 };
  const qtd = { A: 0, B: 0, C: 0 };
  for (const it of classificados) {
    qtd[it.curva]++;
    bruto[it.curva] += it.valor;
  }
  const arred = (n: number) => Number(n.toFixed(2));
  return {
    A: { qtd: qtd.A, valor: arred(bruto.A) },
    B: { qtd: qtd.B, valor: arred(bruto.B) },
    C: { qtd: qtd.C, valor: arred(bruto.C) },
  };
}

export async function curvaAbc(
  input: {
    data_inicio?: unknown;
    data_fim?: unknown;
    dimensao?: unknown;
    industria?: unknown;
    limite?: unknown;
    apenas_curva?: unknown;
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
      mensagem: "De qual período você quer a curva ABC?",
      dica: DICA,
    };
  }

  const pedida = String(input?.dimensao ?? "cliente");
  const dimensao: Dimensao = (Object.keys(DIMENSOES) as Dimensao[]).includes(
    pedida as Dimensao,
  )
    ? (pedida as Dimensao)
    : "cliente";
  const limite = Math.max(1, Math.min(200, Number(input?.limite) || 50));
  const industria = String(input?.industria ?? "").trim();
  const faixa = ["A", "B", "C"].includes(String(input?.apenas_curva ?? ""))
    ? String(input?.apenas_curva)
    : null;

  const params: unknown[] = [ini, fim];
  let condInd = "";
  if (industria) {
    params.push(`%${industria}%`);
    condInd = `AND v.industria ILIKE $${params.length}`;
  }

  /* SEM LIMIT — de propósito. A curva precisa da população inteira: 80% de
     uma amostra não é 80% de coisa nenhuma. O corte acontece depois, na
     apresentação, e é dito na resposta. */
  const sql = `
    SELECT ${DIMENSOES[dimensao].rotulo}            AS rotulo,
           ${dimensao === "cliente" ? "v.cliente_id" : "NULL"}::int AS codigo,
           ${dimensao === "produto" ? "MAX(v.produto_nome)" : "NULL"}::text AS nome,
           COALESCE(SUM(v.valor), 0)::float8        AS valor,
           COALESCE(SUM(v.quantidade), 0)::float8   AS pecas,
           COUNT(DISTINCT v.pedido)::int            AS pedidos
      FROM v_iris_vendas_industria v
     WHERE v.data BETWEEN $1::date AND $2::date
       ${condInd}
     GROUP BY ${DIMENSOES[dimensao].chave}
    HAVING SUM(v.valor) > 0
     ORDER BY valor DESC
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
  const total = linhas.reduce((s, x) => s + Number(x.valor), 0);

  const classificados = classificarPareto(
    linhas.map((x) => ({
      rotulo: String(x.rotulo ?? "(sem nome)"),
      ...(x.codigo != null ? { codigo: Number(x.codigo) } : {}),
      ...(x.nome ? { nome: x.nome as string } : {}),
      valor: Number(x.valor),
      pecas: Number(x.pecas),
      pedidos: Number(x.pedidos),
    })),
  );

  const resumo = resumirPorCurva(classificados);

  /* A LINHA DE CORTE: o menor valor que ainda é curva A. É o número que vira
     conversa ("faltam R$ 3 mil pro Fulano virar A"), enquanto "a curva A tem
     12 clientes" é só estatística. */
  const ultimoA = [...classificados].reverse().find((x) => x.curva === "A");
  const primeiroB = classificados.find((x) => x.curva === "B");

  const porFaixa = faixa
    ? classificados.filter((x) => x.curva === faixa)
    : classificados;

  /* D-16/D-34 (F2.2): por CLIENTE, a classe, a posição e o % acumulado são os da EMPRESA (a população inteira acima);
     a lista que chega ao modelo é só a carteira de quem não é gestor. Produto e indústria são agregados: não mudam. */
  const porCarteira = recorteDeCarteira(ctx) && dimensao === "cliente";
  let mostrados = porFaixa;
  /* I1 (F2.2b): quantos clientes de cada classe estão FORA da carteira. O valor da classe só sai com 2 ou mais deles. */
  const foraPorClasse = { A: 0, B: 0, C: 0 };
  if (porCarteira) {
    const carteira = await idsDaCarteira(ctx);
    if (carteira.ok === false)
      return { erro: carteira.erro, mensagem: carteira.mensagem, dica: DICA };
    for (const x of classificados)
      if (!carteira.ids.has(Number((x as { codigo?: number }).codigo)))
        foraPorClasse[x.curva]++;
    mostrados = porFaixa.filter((x) =>
      carteira.ids.has(Number((x as { codigo?: number }).codigo)),
    );
  }

  return {
    periodo: { de: ini, ate: fim },
    dimensao,
    industria: industria || null,
    total,
    /* Quantos entraram na CLASSIFICAÇÃO — não quantos foram devolvidos. */
    classificados: classificados.length,
    /* Com o recorte, se QUALQUER classe tiver exatamente 1 cliente FORA da carteira, o valor das TRÊS sai `null`
       (A2: com uma só escondida, o complemento total − visíveis − próprios daria o valor do de fora). A contagem segue
       da empresa. Classe com 0 de fora não força nada: não há o que esconder nela. */
    resumo: porCarteira
      ? resumoSemCelulaPequena(resumo, foraPorClasse)
      : resumo,
    linha_de_corte: ultimoA
      ? {
          menor_valor_curva_a: porCarteira ? null : ultimoA.valor,
          maior_valor_curva_b: porCarteira ? null : (primeiroB?.valor ?? null),
          leitura:
            `${resumo.A.qtd} de ${classificados.length} ` +
            `${dimensao === "cliente" ? "clientes" : dimensao === "produto" ? "produtos" : "indústrias"} ` +
            (porCarteira && algumaClasseEscondida(foraPorClasse)
              ? "fazem a curva A (o percentual não é dito: ele revelaria o valor de cliente de outra carteira)."
              : `fazem ${total > 0 ? ((resumo.A.valor / total) * 100).toFixed(0) : 0}% do faturamento.`),
        }
      : null,
    filtro_curva: faixa,
    mostrando: Math.min(mostrados.length, limite),
    truncado: mostrados.length > limite,
    /* Com o recorte, o `pct_acumulado` (que inclui os de fora) sai da lista: dois acumulados vizinhos revelam o
       valor de quem está entre eles. A classe (`curva`) e o `pct` do próprio cliente ficam. */
    itens: porCarteira
      ? mostrados
          .slice(0, limite)
          .map(({ pct_acumulado: _acc, ...resto }) => resto)
      : mostrados.slice(0, limite),
    ...(porCarteira ? marcaDoRecorte(ctx) : {}),
  };
}

/** Alguma classe tem exatamente 1 cliente FORA da carteira? (0 não esconde nada; 2 ou mais não se isola por subtração.) */
function algumaClasseEscondida(fora: Record<"A" | "B" | "C", number>): boolean {
  return fora.A === 1 || fora.B === 1 || fora.C === 1;
}

/**
 * A2 (F2.2b): se QUALQUER classe tem exatamente 1 cliente fora da carteira, o valor das três sai `null` (anular só a
 * escondida deixa o complemento total − visíveis − próprios entregar o valor do de fora). Sem classe assim, os valores
 * saem; sobra só `total − próprios`, o resíduo I5 aceito (D-41 (a)).
 */
function resumoSemCelulaPequena(
  resumo: Record<"A" | "B" | "C", { qtd: number; valor: number }>,
  fora: Record<"A" | "B" | "C", number>,
): Record<"A" | "B" | "C", { qtd: number; valor: number | null }> {
  const esconde = algumaClasseEscondida(fora);
  const f = (c: { qtd: number; valor: number }) => ({
    qtd: c.qtd,
    valor: esconde ? null : c.valor,
  });
  return { A: f(resumo.A), B: f(resumo.B), C: f(resumo.C) };
}

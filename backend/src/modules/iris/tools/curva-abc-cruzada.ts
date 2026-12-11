/**
 * curva_abc_cruzada — a curva da REFERÊNCIA cruzada com o que UM cliente
 * comprou, e o GAP: o que a referência vende e ele nunca levou.
 *
 * ── Portada do V1 (2026-08-28) ────────────────────────────────────────────
 * Origem: `RepOne/backend/src/modules/iris/tools/curva-abc-cruzada.ts` (445 l.),
 * a maior tool do V1 — e a que resolve MAIS pedidos de REP de uma vez.
 *
 * Quatro lacunas registradas eram, no fundo, o mesmo pedido:
 *   · "comparação da curva ABC do cliente com a curva geral"     — Maria Salazar, 03/08
 *   · "ABC de produtos de uma indústria + quanto o cliente comprou de cada um
 *      + os itens que ele NÃO comprou (gap de catálogo)"          — Jorge Salazar, 03/08
 *   · "ABC de produtos vendidos em MG + quanto o cliente comprou" — Jorge Salazar, 03/08
 *   · "ABC da indústria lado a lado com a ABC do cliente"         — Jorge Salazar, 31/07
 *
 * A `curva_abc` entrega UMA curva por vez, sem recorte de cliente nem de UF —
 * por isso o REP não conseguia o cruzamento e a IRIS registrava lacuna.
 *
 * ── O que ela entrega, e por que isso é diferente das outras ──────────────
 * Todas as demais tools dizem o que ACONTECEU. Esta diz o que NÃO aconteceu e
 * deveria: os produtos que a referência mais vende e este cliente nunca comprou.
 * Gap de catálogo é a única saída acionável do conjunto — o REP pega a lista e
 * liga.
 *
 * `dimensao='produto'` (padrão): referência = curva ABC dos produtos no recorte
 * (geral, de uma indústria, de uma UF, ou os dois). Cliente = o que ele comprou
 * de cada um. Item da referência sem compra dele = gap.
 *
 * `dimensao='cliente'`: referência = curva dos clientes na carteira inteira;
 * recorte = a mesma curva dentro da indústria/UF. Acha o "cliente A na carteira
 * que compra como C nesta indústria" — a pergunta da Maria.
 *
 * ── As lições do V1 que vieram junto (cada uma custou um incidente) ───────
 * 1. **Resolver indústria e cliente por NOME.** O REP fala "MTE", "UNIFAP" — o
 *    modelo não sabe que MTE é o código 16. Sem isso, ele chamava a tool com o
 *    parâmetro VAZIO e a referência vinha da carteira inteira, errada e SEM AVISO.
 * 2. **Ambiguidade volta pro REP, nunca vira chute.** Dois clientes casam com o
 *    nome? Devolve os candidatos. Escolher um seria dar o número de outro.
 * 3. **Busca tolerante a espaço duplo.** O cadastro da frota tem
 *    "LWM  ATACADO  LOJA 3" e o REP digita simples. Sem normalizar os dois
 *    lados, a tool diz "não encontrado" para um cliente que existe.
 * 4. **Lote com a referência calculada UMA vez.** Em 05/08 a IRIS anunciou "vou
 *    rodar os 30 cruzamentos em paralelo" e a tela travou: ~22s de banco, e a
 *    referência (1.453 produtos) recalculada 30 vezes, idêntica.
 * 5. **A UF recorta a REFERÊNCIA, nunca as compras do cliente.** Aplicá-la aos
 *    dois lados zera tudo sempre que o cliente é de outro estado — a primeira
 *    versão devolveu "cobertura 0%, gap A 98", resposta trivialmente errada com
 *    cara de resposta.
 * 6. **Eco dos parâmetros usados.** Em 05/08 um PDF trouxe totais que não batiam
 *    com nenhum período testado, e não havia como saber se foi a data ou o
 *    escopo. Resposta com dinheiro na tela tem que ser reproduzível.
 *
 * ── Ajuste do Rito ────────────────────────────────────────────────────────
 * A classificação A/B/C usa `classificarPareto` de `curva-abc.ts`, que corrige
 * o defeito do V1: lá o item que cruza os 80% cai em B, e uma carteira onde um
 * cliente faz 90% saía com "curva A: 0". Ver a nota lá.
 */
import { runScopedQuery } from "../../../shared/iris-sql-runner";
import { dataISO } from "../../../shared/dataISO";
import { resolverClientePorNome } from "../../../shared/resolverClientePorNome";
import { classificarPareto } from "./curva-abc";
import { checkContext, ToolContext } from "./ctx";
import {
  idsDaCarteira,
  marcaDoRecorte,
  recorteDeCarteira,
} from "./_carteira-propria";

export const CURVA_ABC_CRUZADA_TOOL = {
  name: "curva_abc_cruzada",
  description:
    "COBERTURA DE CATÁLOGO e GAP: quanto do que uma indústria vende o cliente já compra, e " +
    "o que ele NUNCA levou. Use SEMPRE que a pergunta falar em 'cobertura de catálogo', " +
    "'gap', 'o que o cliente X não compra', 'quanto do catálogo ele cobre', 'oportunidades " +
    "nesse cliente', 'comparar a cobertura de vários clientes'. ⚠️ NÃO confundir com " +
    "agrupar_clientes_rede (essa dá FATURAMENTO por rede, não cobertura de catálogo). " +
    "Aceita VÁRIOS clientes de uma vez no campo `clientes` — é o caminho certo para " +
    "comparar dois ou mais. Com dimensao='cliente', compara a posição na carteira contra a " +
    "posição dentro de uma indústria.",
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
        enum: ["produto", "cliente"],
        description:
          "'produto' (padrão): referência × cliente × gap de catálogo. " +
          "'cliente': posição na carteira × posição no recorte.",
      },
      cliente: {
        type: "string",
        description:
          "Nome do cliente (parcial). Obrigatório em dimensao='produto'.",
      },
      clientes: {
        type: "array",
        items: { type: "string" },
        description:
          "Vários clientes de uma vez (até 50) — devolve o resumo de cada um.",
      },
      industria: {
        type: "string",
        description: "Recorta a referência a uma indústria (nome parcial).",
      },
      uf: {
        type: "string",
        description:
          "Recorta a referência a uma UF (ex.: MG). Não afeta as compras do cliente.",
      },
      incluir_nao_comprados: {
        type: "boolean",
        description:
          "Padrão true: inclui na lista os itens que ele nunca comprou (o gap).",
      },
      limite: {
        type: "number",
        description: "Quantos itens na lista (1 a 300; padrão 60).",
      },
    },
    required: ["data_inicio", "data_fim"],
  },
} as const;

const DICA =
  "Informe o período e o cliente; opcionalmente a indústria ou a UF que define a referência.";
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_LOTE = 50;

/** Normaliza espaço múltiplo dos DOIS lados — ver lição 3 do cabeçalho. */
const normalizar = (v: string) => v.trim().replace(/\s+/g, " ").toUpperCase();

/** A mesma normalização, em SQL. */
const NORM_SQL = (col: string) =>
  `UPPER(regexp_replace(COALESCE(${col}, ''), '\\s+', ' ', 'g'))`;

/** Chave do item: o código normalizado, para MB-4106 = mb 4106 = MB4106. */
const CHAVE = `regexp_replace(upper(trim(v.produto_codigo)), '[^A-Z0-9]', '', 'g')`;

type Resolucao =
  | { ok: true; id: number | null; nome: string }
  | { ok: false; erro: Record<string, unknown> };

/**
 * Acha uma entidade por nome, devolvendo AMBIGUIDADE em vez de escolher.
 * Escolher no chute daria o número de outro cliente — lição 2 do cabeçalho.
 *
 * ⚠️ Para CLIENTE, use `resolverClientePorNome` de `shared/` — ele varre as
 * duas views porque desambiguar nome é resolução de IDENTIDADE, não definição
 * de carteira (a distinção está documentada lá, com a lei que a sustenta).
 * Esta função aqui cobre INDÚSTRIA, que tem view única.
 */
async function resolverPorNome(
  ctx: ToolContext,
  busca: string,
  cfg: {
    view: string;
    colId: string;
    colNome: string;
    colNome2?: string;
    rotulo: string;
  },
): Promise<Resolucao> {
  const alvo = normalizar(busca);
  const segundo = cfg.colNome2
    ? ` OR ${NORM_SQL(`v.${cfg.colNome2}`)} LIKE $1`
    : "";
  const sql = `
      SELECT DISTINCT v.${cfg.colId} AS id,
             COALESCE(NULLIF(TRIM(v.${cfg.colNome}), ''), ${cfg.colNome2 ? `v.${cfg.colNome2}` : "''"}) AS nome
        FROM ${cfg.view} v
       WHERE ${NORM_SQL(`v.${cfg.colNome}`)} LIKE $1${segundo}
       ORDER BY 2
       LIMIT 6
    `;
  const r = await runScopedQuery({
    sql,
    params: [`%${alvo}%`],
    tenantSchema: ctx.tenantSchema,
    vendedorId: ctx.vendedorId,
  });
  if (r.ok === false) {
    return { ok: false, erro: { erro: r.reason, mensagem: r.detail } };
  }

  const linhas = r.rows as Array<{ id: number; nome: string }>;
  if (linhas.length === 0) {
    return {
      ok: false,
      erro: {
        erro: `${cfg.rotulo}_nao_encontrado`,
        mensagem:
          `Não achei ${cfg.rotulo} com "${busca}" na sua carteira. ` +
          `A busca ignora maiúsculas e espaço duplo, então vale conferir a grafia.`,
        procurado: busca,
      },
    };
  }

  const exato = linhas.find((x) => normalizar(String(x.nome)) === alvo);
  if (linhas.length > 1 && !exato) {
    return {
      ok: false,
      erro: {
        erro: `${cfg.rotulo}_ambiguo`,
        mensagem: `"${busca}" casa com ${linhas.length} ${cfg.rotulo}s. Qual deles?`,
        procurado: busca,
        candidatos: linhas.map((x) => ({
          id: x.id,
          nome: String(x.nome).trim(),
        })),
      },
    };
  }

  const escolhido = exato ?? linhas[0];
  return {
    ok: true,
    id: Number(escolhido.id),
    nome: String(escolhido.nome).trim(),
  };
}

export async function curvaAbcCruzada(
  input: {
    data_inicio?: unknown;
    data_fim?: unknown;
    dimensao?: unknown;
    cliente?: unknown;
    clientes?: unknown;
    industria?: unknown;
    uf?: unknown;
    incluir_nao_comprados?: unknown;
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
      mensagem: "De qual período você quer o cruzamento?",
      dica: DICA,
    };
  }

  /* D-16/D-34 (F2.2): quem não é gestor resolve cliente SÓ na própria carteira, e a lista por cliente é só dela. */
  const porCarteira = recorteDeCarteira(ctx);
  const dimensao = input?.dimensao === "cliente" ? "cliente" : "produto";
  const limite = Math.max(1, Math.min(300, Number(input?.limite) || 60));
  const uf =
    String(input?.uf ?? "")
      .trim()
      .toUpperCase()
      .slice(0, 2) || null;
  const incluirGap = input?.incluir_nao_comprados !== false;

  /* ── Resolve a indústria por NOME (lição 1) ───────────────────────────── */
  let indNome: string | null = null;
  const indBusca = String(input?.industria ?? "").trim();
  if (indBusca) {
    const r = await resolverPorNome(ctx, indBusca, {
      view: "v_iris_industrias",
      colId: "industria_id",
      colNome: "nome_reduzido",
      colNome2: "nome",
      rotulo: "industria",
    });
    if (!r.ok) return { ...r.erro, dica: DICA };
    indNome = r.nome;
  }

  /* ── Resolve o(s) cliente(s) ──────────────────────────────────────────── */
  const listaBruta = Array.isArray(input?.clientes)
    ? (input.clientes as unknown[]).map((x) => String(x).trim()).filter(Boolean)
    : [];
  const emLote = listaBruta.length > 1;

  const clientesLote: Array<{ id: number; nome: string }> = [];
  const naoAchados: string[] = [];
  if (emLote) {
    for (const nome of listaBruta.slice(0, MAX_LOTE)) {
      const r = await resolverClientePorNome(nome, ctx, {
        soCarteira: porCarteira,
      });
      if (r.ok && r.id !== null) clientesLote.push({ id: r.id, nome: r.nome });
      else naoAchados.push(nome);
    }
    if (clientesLote.length === 0) {
      return {
        erro: "nenhum_cliente_encontrado",
        mensagem: `Não achei nenhum dos ${listaBruta.length} clientes da lista na sua carteira.`,
        procurados: listaBruta.slice(0, 10),
        dica: DICA,
      };
    }
  }

  let cliId: number | null = null;
  let cliNome = "";
  const cliBusca =
    String(input?.cliente ?? "").trim() ||
    (listaBruta.length === 1 ? listaBruta[0] : "");
  if (!emLote && cliBusca) {
    const r = await resolverClientePorNome(cliBusca, ctx, {
      soCarteira: porCarteira,
    });
    if (!r.ok) return { ...r.erro, dica: DICA };
    cliId = r.id;
    cliNome = r.nome;
  }

  if (dimensao === "produto" && !cliId && !emLote) {
    return {
      erro: "cliente_obrigatorio",
      mensagem:
        "De qual cliente? O cruzamento por produto compara a referência com UM cliente " +
        "(ou uma lista deles, no campo `clientes`).",
      dica: DICA,
    };
  }

  /* ── Filtros da REFERÊNCIA ────────────────────────────────────────────── */
  const condRef = ["v.data BETWEEN $1::date AND $2::date"];
  const paramsRef: unknown[] = [ini, fim];
  if (indNome) {
    paramsRef.push(indNome);
    condRef.push(`v.industria = $${paramsRef.length}`);
  }
  if (uf) {
    paramsRef.push(uf);
    condRef.push(`UPPER(COALESCE(v.uf, '')) = $${paramsRef.length}`);
  }

  const escopo = {
    industria: indNome,
    uf,
    descricao:
      [indNome ? `indústria ${indNome}` : null, uf ? `UF ${uf}` : null]
        .filter(Boolean)
        .join(" + ") || "carteira inteira",
  };

  /* Eco do que foi REALMENTE consultado — lição 6. Sem isto, um número na tela
     não é reproduzível, e conferir depois vira adivinhação. */
  const parametros_usados = {
    data_inicio: ini,
    data_fim: fim,
    dimensao,
    industria: indNome,
    uf,
    cliente_id: cliId,
    /* O texto diz o alcance VERDADEIRO do dado (a view coletiva não filtra vendedor). Sem o recorte, tudo é da
       empresa — o antigo «vendedor N» fazia a IRIS chamar de «suas vendas» o que era da empresa (corrigido em
       07/12/2026, ledger v1.8). Com o recorte: referência e totais da empresa, clientes e valores só da carteira
       (D-16/D-34). Os nomes `totais.carteira` e `na_carteira` são a REFERÊNCIA (a empresa inteira), não a carteira. */
    escopo_vendedor: porCarteira
      ? `carteira própria do vendedor ${ctx.vendedorId} (clientes e valor por cliente); referência e totais: empresa`
      : "empresa inteira (todos os vendedores): referência, totais e clientes",
    situacoes: "as da view (P, F)",
  };

  /* ═════════ dimensao = 'cliente' — carteira × recorte ═══════════════════ */
  if (dimensao === "cliente") {
    if (!indNome && !uf) {
      return {
        erro: "recorte_obrigatorio",
        mensagem:
          "Comparar a curva do cliente com ela mesma não diz nada. Informe a indústria " +
          "ou a UF que define o recorte a comparar contra a carteira inteira.",
        dica: DICA,
      };
    }

    const sqlClientes = (conds: string[]) => `
      SELECT v.cliente_id                       AS id,
             MAX(v.cliente)                     AS nome,
             SUM(v.valor)::float8               AS valor,
             SUM(v.quantidade)::float8          AS qtd
        FROM v_iris_vendas_industria v
       WHERE ${conds.join(" AND ")}
       GROUP BY v.cliente_id
      HAVING SUM(v.valor) > 0
       ORDER BY valor DESC
    `;

    const geralQ = await runScopedQuery({
      sql: sqlClientes(["v.data BETWEEN $1::date AND $2::date"]),
      params: [ini, fim],
      tenantSchema: ctx.tenantSchema,
      vendedorId: ctx.vendedorId,
    });
    if (geralQ.ok === false) {
      return { erro: geralQ.reason, mensagem: geralQ.detail, dica: DICA };
    }
    const recorteQ = await runScopedQuery({
      sql: sqlClientes(condRef),
      params: paramsRef,
      tenantSchema: ctx.tenantSchema,
      vendedorId: ctx.vendedorId,
    });
    if (recorteQ.ok === false) {
      return { erro: recorteQ.reason, mensagem: recorteQ.detail, dica: DICA };
    }

    const geral = classificarPareto(
      (geralQ.rows as Array<Record<string, unknown>>).map((x) => ({
        id: Number(x.id),
        nome: String(x.nome ?? ""),
        valor: Number(x.valor),
        qtd: Number(x.qtd),
      })),
    );
    const recorte = classificarPareto(
      (recorteQ.rows as Array<Record<string, unknown>>).map((x) => ({
        id: Number(x.id),
        nome: String(x.nome ?? ""),
        valor: Number(x.valor),
        qtd: Number(x.qtd),
      })),
    );
    const porId = new Map(
      recorte.map((x, i) => [x.id, { ...x, posicao: i + 1 }]),
    );

    const todasAsLinhas = geral.map((g, i) => {
      const r = porId.get(g.id) ?? null;
      return {
        cliente_id: g.id,
        cliente: g.nome,
        na_carteira: {
          valor: g.valor,
          curva: g.curva,
          posicao: i + 1,
          pct: g.pct,
        },
        no_recorte: r
          ? { valor: r.valor, curva: r.curva, posicao: r.posicao, pct: r.pct }
          : null,
      };
    });

    /* A posição e a classe acima são da EMPRESA; a lista que chega ao modelo é só a carteira de quem não é gestor. */
    let linhas = todasAsLinhas;
    if (porCarteira) {
      const carteira = await idsDaCarteira(ctx);
      if (carteira.ok === false)
        return { erro: carteira.erro, mensagem: carteira.mensagem, dica: DICA };
      linhas = todasAsLinhas.filter((l) => carteira.ids.has(l.cliente_id));
    }

    /* O achado que a pergunta persegue: quem é grande na carteira e some no
       recorte. É a lista de quem tem espaço para crescer NESTA indústria. */
    const ordem = { A: 0, B: 1, C: 2 } as const;
    const alertas = linhas.filter(
      (l) =>
        l.na_carteira.curva === "A" &&
        (!l.no_recorte || ordem[l.no_recorte.curva] > ordem.A),
    );

    return {
      periodo: { de: ini, ate: fim },
      parametros_usados,
      dimensao,
      escopo,
      totais: {
        carteira: Number(geral.reduce((s, x) => s + x.valor, 0).toFixed(2)),
        recorte: Number(recorte.reduce((s, x) => s + x.valor, 0).toFixed(2)),
        clientes_na_carteira: geral.length,
        clientes_no_recorte: recorte.length,
      },
      /* Pronto para virar frase, sem a IRIS derivar nada. */
      clientes_A_que_caem_no_recorte: alertas.slice(0, 30).map((l) => ({
        cliente: l.cliente,
        na_carteira: l.na_carteira.curva,
        no_recorte: l.no_recorte?.curva ?? "não compra",
        valor_na_carteira: l.na_carteira.valor,
        valor_no_recorte: l.no_recorte?.valor ?? 0,
      })),
      mostrando: Math.min(linhas.length, limite),
      truncado: linhas.length > limite,
      itens: linhas.slice(0, limite),
      ...marcaDoRecorte(ctx),
    };
  }

  /* ═════════ dimensao = 'produto' — referência × cliente × GAP ═══════════ */
  const refQ = await runScopedQuery({
    sql: `
      SELECT ${CHAVE}                          AS chave,
             MAX(TRIM(v.produto_codigo))       AS codigo,
             MAX(v.produto_nome)               AS produto,
             MAX(v.industria)                  AS industria,
             SUM(v.valor)::float8              AS valor,
             SUM(v.quantidade)::float8         AS qtd,
             COUNT(DISTINCT v.cliente_id)::int AS clientes
        FROM v_iris_vendas_industria v
       WHERE ${condRef.join(" AND ")}
         AND ${CHAVE} <> ''
       GROUP BY 1
      HAVING SUM(v.valor) > 0
       ORDER BY valor DESC
    `,
    params: paramsRef,
    tenantSchema: ctx.tenantSchema,
    vendedorId: ctx.vendedorId,
  });
  if (refQ.ok === false) {
    return { erro: refQ.reason, mensagem: refQ.detail, dica: DICA };
  }

  const refLinhas = refQ.rows as Array<Record<string, unknown>>;
  if (refLinhas.length === 0) {
    return {
      erro: "referencia_vazia",
      mensagem:
        `Não há venda de ${escopo.descricao} entre ${ini} e ${fim}. ` +
        `Sem referência não há curva para cruzar.`,
      parametros_usados,
    };
  }

  /* A referência é classificada UMA vez e serve a todos os clientes do lote —
     lição 4. Recalculá-la por cliente foi o que travou a tela em 05/08. */
  const referencia = classificarPareto(
    refLinhas.map((x) => ({
      chave: String(x.chave),
      codigo: String(x.codigo ?? x.chave),
      produto: String(x.produto ?? ""),
      industria: String(x.industria ?? ""),
      valor: Number(x.valor),
      qtd: Number(x.qtd),
      clientes: Number(x.clientes),
    })),
  ).map((x, i) => ({ ...x, posicao: i + 1 }));
  const totalRef = referencia.reduce((s, x) => s + x.valor, 0);

  /* ⚠️ As compras do cliente NÃO levam o filtro de UF — lição 5. A pergunta é
     "produtos vendidos em MG, e quanto ESTE cliente comprou de cada um"; como
     cada cliente tem uma UF só, filtrar os dois lados zera tudo sempre que ele
     é de outro estado. Indústria e período continuam valendo: mesmo catálogo,
     mesma janela. */
  const condCli = ["v.data BETWEEN $1::date AND $2::date"];
  const paramsCli: unknown[] = [ini, fim];
  if (indNome) {
    paramsCli.push(indNome);
    condCli.push(`v.industria = $${paramsCli.length}`);
  }

  if (emLote) {
    paramsCli.push(clientesLote.map((c) => c.id));
    condCli.push(`v.cliente_id = ANY($${paramsCli.length}::int[])`);

    const loteQ = await runScopedQuery({
      sql: `
        SELECT v.cliente_id              AS cli,
               ${CHAVE}                  AS chave,
               SUM(v.valor)::float8      AS valor
          FROM v_iris_vendas_industria v
         WHERE ${condCli.join(" AND ")}
           AND ${CHAVE} <> ''
         GROUP BY 1, 2
        HAVING SUM(v.valor) > 0
      `,
      params: paramsCli,
      tenantSchema: ctx.tenantSchema,
      vendedorId: ctx.vendedorId,
    });
    if (loteQ.ok === false) {
      return { erro: loteQ.reason, mensagem: loteQ.detail, dica: DICA };
    }

    const porCliente = new Map<number, Map<string, number>>();
    for (const c of clientesLote) porCliente.set(c.id, new Map());
    for (const x of loteQ.rows as Array<Record<string, unknown>>) {
      porCliente.get(Number(x.cli))?.set(String(x.chave), Number(x.valor));
    }

    const linhas = clientesLote.map(({ id, nome }) => {
      const compras = porCliente.get(id) ?? new Map<string, number>();
      const gapA = referencia.filter(
        (r) => r.curva === "A" && !compras.has(r.chave),
      );
      const comprados = referencia.filter((r) => compras.has(r.chave)).length;
      return {
        cliente_id: id,
        cliente: nome,
        comprou_do_catalogo: comprados,
        nunca_comprou: referencia.length - comprados,
        pct_cobertura: referencia.length
          ? Number(((comprados / referencia.length) * 100).toFixed(1))
          : 0,
        gap_curva_A: gapA.length,
        valor_do_gap_A: Number(
          gapA.reduce((s, r) => s + r.valor, 0).toFixed(2),
        ),
        comprou_no_periodo: Number(
          [...compras.values()].reduce((a, b) => a + b, 0).toFixed(2),
        ),
        top_gap_A: gapA.slice(0, 5).map((r) => ({
          codigo: r.codigo,
          produto: r.produto,
          vendido_na_referencia: r.valor,
          posicao: r.posicao,
        })),
      };
    });

    return {
      periodo: { de: ini, ate: fim },
      parametros_usados: {
        ...parametros_usados,
        clientes_no_lote: clientesLote.length,
      },
      dimensao,
      escopo,
      referencia: {
        descricao: escopo.descricao,
        total: Number(totalRef.toFixed(2)),
        produtos: referencia.length,
      },
      ...(naoAchados.length ? { nao_encontrados: naoAchados } : {}),
      /* I4 (F2.2b): a referência é da empresa e as linhas por cliente, da carteira: o resultado declara o recorte. */
      ...marcaDoRecorte(ctx),
      /* Ordenado por quem tem mais dinheiro parado em curva A — é a fila de
         trabalho, não uma lista alfabética. */
      clientes: linhas.sort((a, b) => b.valor_do_gap_A - a.valor_do_gap_A),
      observacao:
        "Lote: por cliente vem o resumo de cobertura e o top-5 do gap curva A. " +
        "Para a lista completa de UM cliente, chame de novo com `cliente` (singular).",
    };
  }

  paramsCli.push(cliId);
  condCli.push(`v.cliente_id = $${paramsCli.length}`);

  const cliQ = await runScopedQuery({
    sql: `
      SELECT ${CHAVE}                  AS chave,
             SUM(v.valor)::float8      AS valor,
             SUM(v.quantidade)::float8 AS qtd,
             MAX(v.data)               AS ultima_compra
        FROM v_iris_vendas_industria v
       WHERE ${condCli.join(" AND ")}
         AND ${CHAVE} <> ''
       GROUP BY 1
      HAVING SUM(v.valor) > 0
       ORDER BY valor DESC
    `,
    params: paramsCli,
    tenantSchema: ctx.tenantSchema,
    vendedorId: ctx.vendedorId,
  });
  if (cliQ.ok === false) {
    return { erro: cliQ.reason, mensagem: cliQ.detail, dica: DICA };
  }

  const doCliente = classificarPareto(
    (cliQ.rows as Array<Record<string, unknown>>).map((x) => ({
      chave: String(x.chave),
      valor: Number(x.valor),
      qtd: Number(x.qtd),
      ultima_compra: dataISO(x.ultima_compra),
    })),
  ).map((x, i) => ({ ...x, posicao: i + 1 }));
  const totalCli = doCliente.reduce((s, x) => s + x.valor, 0);
  const porChave = new Map(doCliente.map((x) => [x.chave, x]));

  const linhas = referencia.map((r) => {
    const c = porChave.get(r.chave) ?? null;
    return {
      codigo: r.codigo,
      produto: r.produto,
      referencia: {
        valor: r.valor,
        qtd: r.qtd,
        curva: r.curva,
        posicao: r.posicao,
        pct: r.pct,
        clientes_que_compraram: r.clientes,
      },
      cliente: c
        ? {
            valor: c.valor,
            qtd: c.qtd,
            curva: c.curva,
            posicao: c.posicao,
            ultima_compra: c.ultima_compra,
          }
        : { valor: 0, qtd: 0, curva: null, posicao: null, ultima_compra: null },
      status: c ? "comprou" : "nunca_comprou",
    };
  });

  const gap = linhas.filter((l) => l.status === "nunca_comprou");
  const gapA = gap.filter((l) => l.referencia.curva === "A");
  const gapB = gap.filter((l) => l.referencia.curva === "B");
  const visiveis = incluirGap
    ? linhas
    : linhas.filter((l) => l.status === "comprou");

  return {
    periodo: { de: ini, ate: fim },
    parametros_usados,
    dimensao,
    escopo,
    cliente: { cliente_id: cliId, nome: cliNome },
    referencia: {
      descricao: escopo.descricao,
      total: Number(totalRef.toFixed(2)),
      produtos: referencia.length,
    },
    cliente_total: Number(totalCli.toFixed(2)),
    /* A leitura de cara: do que a referência mais vende, quanto deste catálogo
       o cliente simplesmente não compra. */
    cobertura: {
      produtos_da_referencia: linhas.length,
      comprados: linhas.length - gap.length,
      nunca_comprados: gap.length,
      pct_cobertura:
        linhas.length > 0
          ? Number(
              (((linhas.length - gap.length) / linhas.length) * 100).toFixed(1),
            )
          : 0,
      gap_curva_A: gapA.length,
      gap_curva_B: gapB.length,
      valor_do_gap_A: Number(
        gapA.reduce((s, l) => s + l.referencia.valor, 0).toFixed(2),
      ),
    },
    /* O que o REP leva para a próxima visita: os curva A da referência que este
       cliente nunca comprou, com quantos outros já compraram (a prova de que o
       item gira). */
    oportunidades_curva_A: gapA.slice(0, 20).map((l) => ({
      codigo: l.codigo,
      produto: l.produto,
      vendido_na_referencia: l.referencia.valor,
      clientes_que_compraram: l.referencia.clientes_que_compraram,
      posicao: l.referencia.posicao,
    })),
    mostrando: Math.min(visiveis.length, limite),
    truncado: visiveis.length > limite,
    itens: visiveis.slice(0, limite),
    /* I4 (F2.2b): idem ao lote — a referência por produto é da empresa; o cliente, da carteira. */
    ...marcaDoRecorte(ctx),
  };
}

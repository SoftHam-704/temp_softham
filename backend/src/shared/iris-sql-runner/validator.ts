/**
 * validator.ts — 2ª camada de defesa da consulta livre da IRIS.
 *
 * HISTÓRICO (V1 → F3 → F6, regex): a versão anterior deste arquivo validava o SQL
 * por REGEX sobre a string (statement único / whitelist de FROM-JOIN por identificador
 * / lista de palavras proibidas / máscara de literais para não confundir dado com
 * estrutura). Passou por 4 rodadas de auditoria adversarial (M-A, M-A2, Opus-F3,
 * Opus-F6) que fecharam bypasses reais um a um: B1 (`FROM a, b` escapava a whitelist),
 * B2 (LIMIT escondido em CTE), B3 (`set_config` não casava `\bset\b`), R1/R2 (funções de
 * catálogo em posição de SELECT; palavra proibida dentro de literal), F1 (CTE homônima
 * de catálogo "lavava" o objeto real), F2 (dollar-quote/E-string enganava a máscara),
 * F3 (`v_iris_comissoes` passava por regex de família; `TABLE`/aspas-duplas driblavam
 * o loop de FROM/JOIN). Cada rodada fechou o bypass ACHADO — mas regex sobre texto SQL
 * não tem como provar que NÃO existe um 5º bypass: é sempre "o que a auditoria pensou
 * em tentar", nunca "o que a gramática do Postgres permite".
 *
 * M-FIX4 (WAR-GAME F6, caminho C, 2026-07-11) — REESCRITA para PARSER REAL (AST):
 * troca de categoria, não mais um ajuste pontual. Em vez de re-implementar a gramática
 * do Postgres em regex (jogo de gato-e-rato que perde por definição — qualquer sintaxe
 * nova do dialeto é um bypass em potencial), o SQL agora é validado sobre a ÁRVORE que
 * o PRÓPRIO parser do Postgres produz (`pgsql-parser`, WASM do `libpg-query` — o parser
 * de verdade, não uma aproximação). Isso fecha estruturalmente as 3 CATEGORIAS de bypass
 * que a auditoria achou (F1/F2/F3) e todas as suas variações não-testadas:
 *   • CTE homônima de catálogo (F1) — a árvore distingue exatamente qual `RangeVar`
 *     está DENTRO do corpo da própria CTE (onde o nome não está em escopo, exceto em
 *     WITH RECURSIVE) do que está FORA — sem precisar reimplementar escopo de CTE em
 *     regex/profundidade-de-parênteses. Ver o escopo léxico em `walkSelectInner`
 *     (M-FIX5/F6-C2b abaixo).
 *   • Dollar-quote/E-string enganando a máscara de literais (F2) — a árvore já chega
 *     com literais resolvidos como nós de valor (`A_Const`); não existe mais "máscara"
 *     para enganar, o parser JÁ fez esse trabalho com a gramática real.
 *   • Whitelist de família por regex (F3) e `TABLE`/aspas-duplas driblando o loop de
 *     FROM/JOIN — todo objeto referenciado em QUALQUER sintaxe (`FROM x`, `FROM "x"`,
 *     `TABLE x`, dentro de subquery, dentro de CTE) vira o MESMO nó `RangeVar` na
 *     árvore — um único ponto de checagem (`checkRangeVar`) cobre todas as variações
 *     de sintaxe simultaneamente, inclusive as que ninguém pensou em testar ainda.
 *
 * Decisões de implementação desta rodada (documentadas para o Hamilton/próxima
 * auditoria — nenhuma é reinterpretação da política de segurança, são escolhas de
 * COMO aplicar a mesma política sobre a árvore):
 *   D1 (preserva B1/B2, LAUDO M-A) — comma-join (`FROM a, b`) segue BANIDO por
 *      decisão de produto ("nenhum recado legítimo precisa de SQL-89"), não só
 *      porque a whitelist antiga vazava por ali. Na árvore isso é `fromClause.length
 *      > 1` em qualquer nó — join explícito (`JOIN`/`CROSS JOIN`) é SEMPRE 1 item
 *      (`JoinExpr` aninhado), então a checagem não pega join de verdade.
 *   D2 (function call em FROM) — o pedido original ("recusa function call em
 *      FROM/JOIN") vale para QUALQUER função aí, não só as de catálogo — a árvore
 *      representa isso com um tipo de nó PRÓPRIO (`RangeFunction`, nunca aparece fora
 *      de uma posição de FROM), banido incondicionalmente onde aparecer.
 *   D3 (SQLValueFunction) — `current_user`/`session_user`/`current_schema` sem
 *      parênteses (forma de palavra-reservada do padrão SQL) viram um nó PRÓPRIO
 *      (`SQLValueFunction`), não `FuncCall` — sem checagem dedicada, driblariam o
 *      denylist de função. Mesma motivação do R1 original (disclosure de identidade
 *      de sessão/catálogo); `CURRENT_DATE`/`CURRENT_TIME`/etc (sem risco) NÃO entram.
 *
 * M-FIX5 (WAR-GAME F6-C2, 2026-07-11) — achados A/B/C da AUDITORIA INDEPENDENTE do
 * validador-AST. A reescrita fechou o eixo de RELAÇÕES (allowlist positiva), mas duas
 * sobras do espírito antigo continuavam abertas; ambas fechadas de forma estrutural:
 *   A/C (função em DENYLIST) — a auditoria provou que denylist de função é o MESMO
 *      gato-e-rato: `query_to_xml` banido, mas a família irmã (`table_to_xml`,
 *      `query_to_xml_and_xmlschema`, `schema_to_xml`, `database_to_xml`,
 *      `cursor_to_xml`) lia QUALQUER objeto pelo ARGUMENTO string; `dblink` banido, mas
 *      `dblink_exec`/`dblink_connect` passavam. → Função virou ALLOWLIST POSITIVA
 *      (`FUNC_ALLOWLIST`, só análise pura): qualquer função de leitura-de-objeto/IO/
 *      rede/catálogo/sessão é recusada por construção. Schema de função só `pg_catalog`
 *      (built-ins que o parser qualifica, ex.: `substring`). Ver `checkFuncCall`.
 *   B (LIMIT textual + dollar-quote) — `applyLimit`/`maskStringLiterals` operavam sobre
 *      a STRING e não entendiam `$$…$$`: um `SELECT $$limit 999999$$ …` fazia o teto
 *      ser "detectado" dentro do literal e a consulta rodar SEM LIMIT nenhum (+ corrompia
 *      o literal). → LIMIT agora é 100% pela ÁRVORE: o teto é aplicado no `limitCount`
 *      do SelectStmt de topo, e o SQL final enviado ao banco é o DEPARSE da árvore JÁ
 *      VALIDADA (não a string crua). Isso elimina a classe inteira de bugs textuais do
 *      LIMIT E fecha qualquer divergência parser-vs-Postgres (o banco executa exatamente
 *      a árvore auditada, re-serializada). `maskStringLiterals`/`computeParenDepths`/
 *      `applyLimit` foram DELETADOS (não há mais processamento textual). Ver passo 6.
 *   C2b (ESCOPO LÉXICO de CTE — 2ª rodada da auditoria independente) — `collectCteNames`
 *      juntava os nomes de CTE num set GLOBAL achatado, mas visibilidade de CTE é LÉXICA:
 *      uma CTE-isca (`WITH v_iris_comissoes AS (...)`) num subquery irmão "liberava" o
 *      `FROM v_iris_comissoes` REAL de topo. → A caminhada agora carrega o escopo VISÍVEL
 *      por nível de query (`walkNode(node, visible)` + `walkSelectInner`): as CTEs de um
 *      `withClause` só valem no próprio SelectStmt e descendentes. Isso resolve F1 e
 *      `WITH RECURSIVE` de graça (sem o antigo `selfStack`, removido).
 *
 * Continua em 3 camadas (nenhuma sozinha é a segurança):
 *   1) este validador (parser real + regras acima);
 *   2) role `iris_ro`, read-only, sem GRANT de escrita, transação `READ ONLY`;
 *   3) pool exclusivo com timeout curto (ver `index.ts`).
 * Suposição pessimista mantida: mesmo que este validador tenha um bug, as camadas
 * seguintes seguram.
 */

export type ValidateFreeSqlResult =
  { ok: true; sql: string; truncated: boolean } | { ok: false; detail: string };

/**
 * Views curadas do MVP — allowlist EXPLÍCITA (não regex de família). Único
 * objeto que a consulta livre pode enxergar. `v_iris_comissoes` (8ª view, sigilo
 * D-06) fica de fora de propósito — allowlist fechada, qualquer view nova só entra
 * aqui por decisão explícita.
 */
const ALLOWED_VIEWS = new Set([
  "v_iris_clientes",
  "v_iris_pedidos",
  "v_iris_vendas",
  "v_iris_pedido_itens",
  "v_iris_industrias",
  "v_iris_produtos",
  "v_iris_metas",
  /* Meta COLETIVA da marca (2026-08-29). Entra separada de `v_iris_metas`
     de propósito: aquela tem escopo por vendedor, esta não tem vendedor
     nenhum — e o nome carrega a diferença. */
  "v_iris_metas_industria",
  /* O realizado NO MESMO ESCOPO da meta — a marca inteira, sem filtro de
     vendedor. Existe porque cruzar `v_iris_metas_industria` (coletiva) com
     `v_iris_vendas` (escopada por REP) dava 8,8% onde o painel dava 95%.
     Paridade com o BI é provada na migration: ela aborta se divergir de um
     centavo. (2026-08-29) */
  "v_iris_vendas_industria",
]);

/**
 * M-FIX5/F6-C2 (achados A/C da auditoria independente): função vira ALLOWLIST
 * POSITIVA, não denylist. A auditoria provou que denylist de função é o MESMO
 * gato-e-rato que a whitelist de relação abandonou: `query_to_xml` estava banido
 * mas a família irmã (`table_to_xml`, `query_to_xml_and_xmlschema`, `schema_to_xml`,
 * `database_to_xml`, `cursor_to_xml`…) lia QUALQUER objeto (inclusive `v_iris_comissoes`
 * e catálogo) pelo ARGUMENTO string; `dblink` pelado banido mas `dblink_exec`/
 * `dblink_connect` passavam. Agora: só as funções de ANÁLISE puras abaixo são
 * permitidas; qualquer outra (leitura de objeto/IO/rede/catálogo/sessão) é recusada
 * por construção — fail-closed, convergente, extensível por decisão explícita.
 * Nenhuma função aqui lê arquivo, rede, catálogo, sessão, nem aceita relação/consulta
 * como argumento.
 */
const FUNC_ALLOWLIST = new Set([
  // agregações
  "sum",
  "count",
  "avg",
  "min",
  "max",
  "stddev",
  "stddev_pop",
  "stddev_samp",
  "variance",
  "var_pop",
  "var_samp",
  "array_agg",
  "string_agg",
  "bool_and",
  "bool_or",
  "every",
  "corr",
  "covar_pop",
  "covar_samp",
  // janela (window)
  "rank",
  "dense_rank",
  "row_number",
  "ntile",
  "percent_rank",
  "cume_dist",
  "lag",
  "lead",
  "first_value",
  "last_value",
  "nth_value",
  "percentile_cont",
  "percentile_disc",
  "mode",
  // numéricas
  "abs",
  "ceil",
  "ceiling",
  "floor",
  "round",
  "trunc",
  "sign",
  "mod",
  "div",
  "power",
  "sqrt",
  "cbrt",
  "exp",
  "ln",
  "log",
  "greatest",
  "least",
  "width_bucket",
  "gcd",
  "lcm",
  // string
  "lower",
  "upper",
  "initcap",
  "length",
  "char_length",
  "character_length",
  "octet_length",
  "trim",
  "btrim",
  "ltrim",
  "rtrim",
  "lpad",
  "rpad",
  "left",
  "right",
  "substr",
  "substring",
  "strpos",
  "position",
  "replace",
  "translate",
  "overlay",
  "concat",
  "concat_ws",
  "split_part",
  "reverse",
  "repeat",
  "format",
  "to_char",
  "to_number",
  "ascii",
  "chr",
  "starts_with",
  "regexp_replace",
  "regexp_match",
  "regexp_matches",
  "regexp_count",
  "regexp_substr",
  // data/hora (sem disclosure — só cálculo)
  "date_trunc",
  "date_part",
  "extract",
  "age",
  "to_date",
  "to_timestamp",
  "make_date",
  "make_time",
  "make_timestamp",
  "make_interval",
  "date_bin",
  "justify_days",
  "justify_hours",
  "justify_interval",
  "timezone",
  "now",
  "current_date",
  "current_time",
  "current_timestamp",
  "localtime",
  "localtimestamp",
  // condicional / null
  "coalesce",
  "nullif",
]);

/**
 * `SQLValueFunction.op` proibidos — forma de palavra-reservada (sem parênteses) de
 * `current_user`/`session_user`/`current_schema`/etc, que o parser NÃO representa
 * como `FuncCall` (por isso precisam de checagem própria, D3 no cabeçalho). Funções
 * de data/hora (`CURRENT_DATE`, `CURRENT_TIME`, `LOCALTIME`...) não são disclosure de
 * identidade/catálogo e ficam de fora.
 */
const SQLVALUEFUNC_DENYLIST = new Set([
  "SVFOP_CURRENT_USER",
  "SVFOP_USER",
  "SVFOP_SESSION_USER",
  "SVFOP_CURRENT_CATALOG", // current_database() em forma de palavra-reservada
  "SVFOP_CURRENT_SCHEMA",
  "SVFOP_CURRENT_ROLE",
]);

/**
 * Statements de escrita/DDL/admin — o nome da chave do nó na árvore, banido em
 * QUALQUER profundidade (inclusive dentro do corpo de uma CTE "de leitura").
 */
const WRITE_OR_DDL_NODES = new Set([
  "InsertStmt",
  "UpdateStmt",
  "DeleteStmt",
  "MergeStmt",
  "CreateStmt",
  "CreateTableAsStmt",
  "DropStmt",
  "AlterTableStmt",
  "TruncateStmt",
  "CopyStmt",
  "GrantStmt",
  "ExecuteStmt",
  "CallStmt",
  "DoStmt",
  "VariableSetStmt",
  "TransactionStmt",
  "ExplainStmt",
]);

/**
 * Tipos de item-de-FROM que só existem pra representar "função usada como fonte de
 * linhas" (`RangeFunction`, ex.: `FROM generate_series(...)`) ou tabela-amostra/
 * função-XML — nenhum tem recado legítimo aqui (D2 no cabeçalho). Banidos onde
 * aparecerem, sem precisar rastrear "estou dentro de um FROM" durante a caminhada.
 */
const FORBIDDEN_FROM_ITEM_NODES = new Set([
  "RangeFunction",
  "RangeTableFunc",
  "RangeTableSample",
]);

/**
 * M-FIX5/F6-C2 (achado da re-auditoria): tipos `reg*` do Postgres — um CAST para eles
 * (`'pg_authid'::regclass`, `'x'::regrole`, `'y'::regnamespace`…) RESOLVE o nome do
 * objeto no catálogo do sistema (retorna OID / confirma existência), SEM `RangeVar` nem
 * `FuncCall` — escaparia da caminhada. Nenhuma consulta legítima da IRIS casta pra `reg*`.
 * Banido no nó `TypeCast` (o último componente do `typeName`).
 */
const REG_TYPES = new Set([
  "regclass",
  "regrole",
  "regnamespace",
  "regproc",
  "regprocedure",
  "regoper",
  "regoperator",
  "regtype",
  "regconfig",
  "regdictionary",
  "regcollation",
]);

const DEFAULT_LIMIT = 500;

/** Import dinâmico memoizado — `pgsql-parser` é ESM puro; o backend é CommonJS. */
let parserModulePromise: Promise<typeof import("pgsql-parser")> | null = null;
function getParser(): Promise<typeof import("pgsql-parser")> {
  if (!parserModulePromise) {
    parserModulePromise = import("pgsql-parser");
  }
  return parserModulePromise;
}

export async function validateFreeSql(
  sqlInput: string,
  /** Views da allowlist negadas a este usuário (ex.: meta, D-13). */
  negadas?: ReadonlySet<string>,
): Promise<ValidateFreeSqlResult> {
  if (typeof sqlInput !== "string" || !sqlInput.trim()) {
    return { ok: false, detail: "SQL vazio" };
  }

  // 1 `;` bem no final é tolerado (jeito natural do LLM terminar a frase).
  const sql = sqlInput.trim().replace(/;\s*$/, "");
  if (!sql) {
    return { ok: false, detail: "SQL vazio" };
  }

  // ── 1) parse real — se a gramática do Postgres não aceita, não vai pro banco ──
  let tree: any;
  try {
    const { parse } = await getParser();
    tree = await parse(sql);
  } catch (err: any) {
    return {
      ok: false,
      detail: `SQL inválido: ${err?.message || String(err)}`,
    };
  }

  const stmts: any[] = Array.isArray(tree?.stmts) ? tree.stmts : [];

  // ── 2) exatamente 1 statement ──
  if (stmts.length !== 1) {
    return { ok: false, detail: "apenas 1 statement é permitido" };
  }

  const top = stmts[0]?.stmt;
  const topKeys = top && typeof top === "object" ? Object.keys(top) : [];

  // ── 3) o statement de topo tem que ser SELECT (aceita WITH.../set-ops, que são
  // SelectStmt com withClause/op) ──
  if (topKeys.length !== 1 || topKeys[0] !== "SelectStmt") {
    return { ok: false, detail: "apenas SELECT/WITH é permitido" };
  }

  // ── 4-5) caminhada recursiva com ESCOPO LÉXICO de CTE (M-FIX5/F6-C2b). Escrita/DDL
  // em qualquer profundidade, objetos de FROM/JOIN fora da allowlist ∪ CTEs EM ESCOPO,
  // funções fora da allowlist, comma-join, cast reg*. O escopo começa vazio. ──
  const violation = walkNode(top, new Set<string>());
  if (violation) {
    return { ok: false, detail: violation };
  }

  const negada = negadas ? achaRelacao(top, negadas) : null;
  if (negada) {
    /* C2 (F2.2b): a view coletiva de vendas por cliente tem mensagem própria (não é meta); as de meta mantêm o texto. */
    return {
      ok: false,
      detail:
        negada.toLowerCase() === "v_iris_vendas_industria"
          ? `a view ${negada} não está disponível para este acesso: a consulta livre não lê as vendas por cliente da empresa; use as tools de vendas`
          : `a view ${negada} não está disponível para este acesso: a meta aparece só para quem enxerga a carteira inteira`,
    };
  }

  // ── 6) LIMIT + SQL FINAL — 100% pela ÁRVORE (M-FIX5/F6-C2). O teto é aplicado no
  // nó `limitCount` do SelectStmt de topo, e o SQL enviado ao banco é o DEPARSE da
  // árvore JÁ VALIDADA (não a string crua). Isso (a) elimina a classe inteira de bugs
  // do LIMIT textual — o dollar-quote não engana mais nada, virou literal `A_Const` na
  // árvore — e (b) fecha qualquer divergência parser-vs-Postgres: o banco executa
  // exatamente a árvore que auditamos, re-serializada canonicamente. ──
  const sel = top.SelectStmt;
  const existing = limitIntValue(sel.limitCount);
  let truncated = false;
  if (sel.limitCount == null || existing == null || existing > DEFAULT_LIMIT) {
    // ausente, expressão não-inteira, ou acima do teto → aplica LIMIT 500.
    sel.limitCount = await freshLimit500();
    truncated = existing != null && existing > DEFAULT_LIMIT;
  }

  let finalSql: string;
  try {
    const { deparse } = await getParser();
    finalSql = await deparse(tree);
  } catch (err: any) {
    return {
      ok: false,
      detail: `falha ao serializar a consulta: ${err?.message || String(err)}`,
    };
  }

  return { ok: true, sql: finalSql, truncated };
}

/** 1ª relação da árvore (já validada) cujo nome está em `nomes`. CTE homônima também recusa: falha fechado. */
function achaRelacao(node: any, nomes: ReadonlySet<string>): string | null {
  if (node === null || typeof node !== "object") return null;
  const rel = node.RangeVar?.relname;
  if (typeof rel === "string" && nomes.has(rel.toLowerCase())) return rel;
  for (const v of Object.values(node)) {
    const achada = achaRelacao(v, nomes);
    if (achada) return achada;
  }
  return null;
}

/** Nó `limitCount` de um `LIMIT 500` pronto — roubado de um parse trivial e clonado
 * a cada uso (a árvore de cada request é mutada em separado). Memoiza o parse. */
let limit500Template: any = null;
async function freshLimit500(): Promise<any> {
  if (!limit500Template) {
    const { parse } = await getParser();
    const t: any = await parse("SELECT 1 LIMIT 500");
    limit500Template = t.stmts[0].stmt.SelectStmt.limitCount;
  }
  return JSON.parse(JSON.stringify(limit500Template));
}

/** Valor inteiro de um nó `limitCount` se for um literal inteiro (`A_Const`), senão
 * null (ausente, ou expressão/param/float — tratados como "sem teto confiável"). */
function limitIntValue(lc: any): number | null {
  const ival = lc?.A_Const?.ival?.ival;
  return typeof ival === "number" ? ival : null;
}

/**
 * Caminha a árvore aplicando as regras de segurança, com ESCOPO LÉXICO de CTE
 * (M-FIX5/F6-C2b — achado da re-auditoria). Retorna o detalhe da 1ª violação
 * (fail-fast) ou `null`.
 *
 * `visible` = nomes de CTE VISÍVEIS neste ponto (as CTEs declaradas nos `withClause`
 * dos SelectStmt ancestrais + o do atual). Visibilidade de CTE em SQL é LÉXICA — só
 * vale na query que a prefixa e descendentes, NUNCA em irmãos/tios. Um `RangeVar`
 * homônimo de um objeto proibido só ganha o atalho se o nome estiver EM ESCOPO aqui;
 * uma CTE-isca declarada num subquery irmão não envenena o `FROM` de topo (era o furo
 * do set global achatado + `selfStack`). O escopo entra e sai naturalmente na
 * recursão (`walkSelectInner`), então F1 (auto-ref não-recursiva) e `WITH RECURSIVE`
 * caem certos sem tratamento especial.
 */
function walkNode(node: any, visible: Set<string>): string | null {
  if (Array.isArray(node)) {
    for (const item of node) {
      const err = walkNode(item, visible);
      if (err) return err;
    }
    return null;
  }
  if (node === null || typeof node !== "object") return null;

  const shallow = shallowCheck(node, visible);
  if (shallow) return shallow;

  // recursão com ESCOPO: um SelectStmt introduz suas CTEs (withClause) num escopo que
  // vale só para ele e descendentes.
  const sel = node.SelectStmt;
  if (sel && typeof sel === "object") {
    return walkSelectInner(sel, visible);
  }

  // recursão genérica — herda o mesmo escopo (cobre args de função, joins, exprs…).
  for (const value of Object.values(node)) {
    const err = walkNode(value, visible);
    if (err) return err;
  }
  return null;
}

/**
 * Checagens NÃO-recursivas sobre um único nó: escrita/DDL, função-em-FROM, comma-join,
 * SELECT INTO, RangeVar (contra allowlist ∪ escopo), FuncCall, SQLValueFunction, cast
 * reg*. Serve tanto para nós genéricos quanto para o corpo de um SelectStmt.
 */
function shallowCheck(node: any, visible: Set<string>): string | null {
  for (const key of Object.keys(node)) {
    if (WRITE_OR_DDL_NODES.has(key))
      return "comando não permitido (só leitura)";
    if (FORBIDDEN_FROM_ITEM_NODES.has(key)) {
      return `function call em FROM/JOIN não é permitida (${key})`;
    }
  }
  // D1: comma-join (`FROM a, b`) — `fromClause` com mais de 1 item (JOIN explícito é
  // sempre 1 item, `JoinExpr` aninhado).
  if (Array.isArray(node.fromClause) && node.fromClause.length > 1) {
    return "lista de tabelas separada por vírgula em FROM não é permitida (use JOIN explícito)";
  }
  // `SELECT ... INTO`: `intoClause.rel` é um `RangeVar` SEM wrapper (campo tipado
  // estático) — a checagem genérica de `node.RangeVar` nunca o veria. Banido direto.
  if (node.intoClause) {
    return "SELECT ... INTO não é permitido (materializa tabela)";
  }
  if (node.RangeVar) {
    const err = checkRangeVar(node.RangeVar, visible);
    if (err) return err;
  }
  if (node.FuncCall) {
    const err = checkFuncCall(node.FuncCall);
    if (err) return err;
  }
  if (node.SQLValueFunction) {
    const op = node.SQLValueFunction.op;
    if (typeof op === "string" && SQLVALUEFUNC_DENYLIST.has(op)) {
      return `função de sessão não permitida: ${op}`;
    }
  }
  // cast para tipo `reg*` resolve nome de objeto do catálogo (M-FIX5/F6-C2).
  if (node.TypeCast) {
    const names = node.TypeCast?.typeName?.names;
    if (Array.isArray(names) && names.length > 0) {
      const tname = names[names.length - 1]?.String?.sval;
      if (typeof tname === "string" && REG_TYPES.has(tname.toLowerCase())) {
        return `cast para tipo de catálogo não permitido: ${tname}`;
      }
    }
  }
  return null;
}

/**
 * Recursão de um `SelectStmt` com escopo léxico de CTE. As CTEs do `withClause` deste
 * SelectStmt entram no escopo do CORPO da query (fromClause/target/where/…). Cada CORPO
 * de CTE vê as CTEs irmãs mas NÃO o próprio nome se o `WITH` não é `RECURSIVE` (F1: num
 * CTE não-recursivo o nome não está em escopo no próprio corpo → `FROM x` ali resolve o
 * objeto REAL). `WITH RECURSIVE` mantém o próprio nome visível (auto-ref legítima).
 */
function walkSelectInner(sel: any, parentVisible: Set<string>): string | null {
  const wc = sel.withClause;
  const withNames = new Set<string>();
  let recursive = false;
  if (wc && Array.isArray(wc.ctes)) {
    recursive = !!wc.recursive;
    for (const c of wc.ctes) {
      const n = c?.CommonTableExpr?.ctename;
      if (typeof n === "string") withNames.add(n.toLowerCase());
    }
  }
  const mainScope =
    withNames.size > 0
      ? new Set<string>([...parentVisible, ...withNames])
      : parentVisible;

  // checagens diretas do próprio SelectStmt (comma-join / INTO) sob o escopo do corpo.
  if (Array.isArray(sel.fromClause) && sel.fromClause.length > 1) {
    return "lista de tabelas separada por vírgula em FROM não é permitida (use JOIN explícito)";
  }
  if (sel.intoClause) {
    return "SELECT ... INTO não é permitido (materializa tabela)";
  }

  // corpos das CTEs — escopo do corpo = escopo do SelectStmt menos o próprio nome
  // (exceto RECURSIVE).
  if (wc && Array.isArray(wc.ctes)) {
    for (const c of wc.ctes) {
      const cte = c?.CommonTableExpr;
      if (!cte) continue;
      const name =
        typeof cte.ctename === "string" ? cte.ctename.toLowerCase() : undefined;
      let bodyScope = mainScope;
      if (name && !recursive) {
        bodyScope = new Set<string>(mainScope);
        bodyScope.delete(name);
      }
      const err = walkNode(cte.ctequery, bodyScope);
      if (err) return err;
    }
  }

  // tudo do SelectStmt exceto o withClause (já tratado), com o escopo do corpo.
  for (const [key, value] of Object.entries(sel)) {
    if (key === "withClause") continue;
    // set-op (`A UNION B`): os braços `larg`/`rarg` são CORPOS CRUS de SelectStmt (o
    // parser NÃO os embrulha em `{SelectStmt:{...}}`), então `walkNode` não casaria
    // `node.SelectStmt` e o `withClause` PRÓPRIO do braço nunca entraria no escopo —
    // um `FROM cte_local_do_braço` legítimo era bloqueado (F6-C2b Achado 1). Recursão
    // direta por `walkSelectInner` dá ao braço seu escopo próprio.
    if (
      (key === "larg" || key === "rarg") &&
      value &&
      typeof value === "object"
    ) {
      const err = walkSelectInner(value, mainScope);
      if (err) return err;
      continue;
    }
    const err = walkNode(value, mainScope);
    if (err) return err;
  }
  return null;
}

function checkRangeVar(rv: any, visible: Set<string>): string | null {
  if (rv.schemaname) {
    return `referência com schema qualificado não é permitida: ${rv.schemaname}.${rv.relname ?? ""}`;
  }
  const raw = String(rv.relname ?? "");
  // F6-C2b Achado 2: identificador com maiúscula = citado/case-sensitive. O deparse
  // renderiza nome de CTE SEM aspas (dobra pra minúsculo), mas PRESERVA as aspas numa
  // referência `"MixedCase"` — então casá-la por minúsculo com uma CTE em escopo é
  // ilusório (o SQL final resolveria uma relação EXTERNA case-sensitive, não a CTE).
  // Nossas 7 views são minúsculas; recusa fail-safe (nenhum recado legítimo da IRIS usa
  // identificador citado com maiúscula).
  if (raw !== raw.toLowerCase()) {
    return `referência com identificador case-sensitive não é permitida: ${raw}`;
  }
  const rel = raw.toLowerCase();
  if (ALLOWED_VIEWS.has(rel)) return null;
  if (visible.has(rel)) return null; // CTE EM ESCOPO neste ponto
  return `objeto não permitido: ${rv.relname} (apenas views v_iris_* do MVP)`;
}

function checkFuncCall(fc: any): string | null {
  const parts: string[] = (Array.isArray(fc.funcname) ? fc.funcname : [])
    .map((p: any) => p?.String?.sval)
    .filter((s: any): s is string => typeof s === "string")
    .map((s: string) => s.toLowerCase());
  if (parts.length === 0) return null;

  const fname = parts[parts.length - 1];
  // schema qualificador: o parser marca built-ins do padrão SQL (substring, trim,
  // overlay, position, extract…) como `pg_catalog.<nome>`. Só `pg_catalog` é aceito
  // como schema — qualquer outro (função de outro schema, possivelmente maliciosa) é
  // recusado. Sem qualificador (comum) segue para a checagem de nome.
  if (parts.length > 1) {
    const schema = parts[parts.length - 2];
    if (schema !== "pg_catalog") {
      return `função de schema não permitido: ${parts.join(".")}`;
    }
  }
  // ALLOWLIST POSITIVA — qualquer função fora da lista de análise é recusada.
  if (!FUNC_ALLOWLIST.has(fname)) {
    return `função não permitida: ${fname}`;
  }
  return null;
}

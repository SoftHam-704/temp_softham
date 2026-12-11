/**
 * De onde cada consulta lê as vendas — PURO, sem I/O. O fato canônico é a view `<schema>.vw_vendas` (1 linha por item); para
 * as consultas que não precisam do item existem DUAS tabelas de resumo (DDL em `VIEW-VENDAS-PERF2-APLICAR.sql`, conferidas
 * contra a view): `mv_vendas_pedido` (grão pedido) e `mv_vendas_pedido_grupo` (grão pedido × grupo de produto). A diferença
 * é de ~22× no tempo do servidor com o MESMO resultado (relatório F8, seção 6).
 *
 * REGRA (`escolherFonte`): só colunas do resumo por pedido → `mv_vendas_pedido`; usa `grupo_id`/`grupo` e nada fora delas →
 * `mv_vendas_pedido_grupo`; QUALQUER outra coluna (produto/SKU, linha, raiz de CNPJ, item…) → a view.
 * Medida: `count(*)` de itens vira `sum(n_itens)` (`Relacao.itens`); `sum(valor)`, `sum(quantidade)`, `count(distinct
 * pedido_chave)` e `count(distinct cliente_id)` valem iguais nas duas fontes; SKU distinto exige a view.
 *
 * Cada construtor de SQL é escrito UMA vez, em função de uma `Relacao`; `consultaDe` o monta sobre a view, descobre pelas
 * colunas do texto qual fonte serve e, se for um resumo, monta de novo sobre ele guardando o SQL da view como `fallback`
 * (multi-tenant: outro tenant pode não ter as tabelas — quem executa decide, em `pg.server.ts`).
 */

export type FonteVendas = "view" | "pedido" | "grupo";
/** As fontes de resumo (tudo que não é a view). */
export type FonteDeResumo = Exclude<FonteVendas, "view">;

/**
 * Colunas de `mv_vendas_pedido` (as que o BI consome em nível de pedido; `n_itens` só existe nas tabelas de resumo). A
 * carteira do cliente (id, nome e `cumpre_metas`) é atributo do CLIENTE e entrou nos resumos no PERF3B, sem mudar o grão.
 */
export const COLUNAS_DO_PEDIDO: ReadonlySet<string> = new Set([
  "pedido_chave",
  "industria_id",
  "data",
  "mes",
  "cliente_id",
  "cliente",
  "rede",
  "uf",
  "cidade",
  "area_atuacao_cliente",
  "vendedor_autoria_id",
  "vendedor_autoria",
  "vendedor_autoria_cumpre_metas",
  "vendedor_carteira_id",
  "vendedor_carteira",
  "vendedor_carteira_cumpre_metas",
  "industria",
  "industria_ativa",
  "cliente_ativo",
  "valor",
  "quantidade",
]);
/** Colunas a mais de `mv_vendas_pedido_grupo`. */
export const COLUNAS_DO_GRUPO: ReadonlySet<string> = new Set(["grupo_id", "grupo"]);

/**
 * Todas as colunas da `vw_vendas` (42, conferidas no banco em 24/10/2026 com o PERF3B aplicado). O texto do SQL é varrido por estes nomes: o que for
 * coluna da view e NÃO for do resumo manda a consulta para a view. Coluna nova na view que ficar fora desta lista só seria
 * vista pelo teste A=B (`resumos.integracao.test.ts`), por isso a lista é parte do contrato.
 */
export const COLUNAS_DA_VIEW: readonly string[] = [
  "industria_id",
  "pedido",
  "item_lancto",
  "pedido_chave",
  "situacao",
  "pedido_origem",
  "data",
  "mes",
  "cliente_id",
  "cliente",
  "rede",
  "raiz_cnpj",
  "uf",
  "cidade",
  "area_atuacao_cliente_id",
  "area_atuacao_cliente",
  "vendedor_autoria_cod",
  "vendedor_autoria_id",
  "vendedor_autoria",
  "vendedor_autoria_cumpre_metas",
  "vendedor_carteira_id",
  "vendedor_carteira",
  "vendedor_carteira_cumpre_metas",
  "industria",
  "produto_codigo",
  "produto_codigo_norm",
  "produto_cadastrado",
  "produto",
  "grupo_id",
  "grupo",
  "linha_leve",
  "linha_pesada",
  "linha_agricola",
  "linha_utilitarios",
  "linha_offroad",
  "linha_motocicletas",
  "linha_amarela",
  "produto_sem_linha",
  "quantidade",
  "valor",
  "cliente_ativo",
  "industria_ativa",
];
const DA_VIEW: ReadonlySet<string> = new Set(COLUNAS_DA_VIEW);

export const SCHEMA_DE_VENDAS = /^[a-z][a-z0-9_]{1,40}$/;
/** Nome (sem schema) de cada fonte. */
export const NOME_DA_FONTE: Record<FonteVendas, string> = {
  view: "vw_vendas",
  pedido: "mv_vendas_pedido",
  grupo: "mv_vendas_pedido_grupo",
};

/** O que um construtor de SQL precisa saber da fonte: a tabela (já qualificada) e como contar itens. */
export interface Relacao {
  fonte: FonteVendas;
  tabela: string;
  /** Nº de itens: `count(*)` na view, `coalesce(sum(n_itens), 0)` no resumo (soma da coluna `n_itens`). */
  itens: string;
}

/** Confere o schema e monta a relação. É a ÚNICA interpolação de texto externo, e só passa se for um identificador seguro. */
export function relacaoDe(schema: string, fonte: FonteVendas): Relacao {
  if (typeof schema !== "string" || !SCHEMA_DE_VENDAS.test(schema))
    throw new Error("schema inválido");
  return {
    fonte,
    tabela: `"${schema}".${NOME_DA_FONTE[fonte]}`,
    itens: fonte === "view" ? "count(*)" : "coalesce(sum(n_itens), 0)",
  };
}

/** Colunas da view que o SQL usa (palavras inteiras, fora de literais e de identificadores entre aspas). */
export function colunasUsadas(sql: string): string[] {
  const semLiterais = sql.replace(/'(?:[^']|'')*'|"[^"]*"/g, " ");
  const achadas = new Set<string>();
  for (const m of semLiterais.matchAll(/[a-z_][a-z0-9_]*/g))
    if (DA_VIEW.has(m[0])) achadas.add(m[0]);
  return [...achadas];
}

/** A fonte mais barata que serve a um conjunto de colunas (ver a regra no topo do arquivo). */
export function escolherFonte(colunas: Iterable<string>): FonteVendas {
  let grupo = false;
  for (const c of colunas) {
    if (COLUNAS_DO_GRUPO.has(c)) grupo = true;
    else if (!COLUNAS_DO_PEDIDO.has(c)) return "view";
  }
  return grupo ? "grupo" : "pedido";
}

/** Uma consulta: o texto, os parâmetros e, se lê um resumo, o mesmo SQL sobre a view (para o tenant sem as tabelas). */
export interface ConsultaDeVendas {
  sql: string;
  params: unknown[];
  fallback?: { fonte: FonteDeResumo; sql: string };
}

/**
 * Monta a consulta pela fonte mais barata que serve às colunas dela. `montar` tem de ser determinístico: os parâmetros
 * da versão sobre o resumo são os mesmos da versão sobre a view (`fallback` os reaproveita).
 */
export function consultaDe(
  schema: string,
  montar: (r: Relacao) => { sql: string; params: unknown[] },
): ConsultaDeVendas {
  const v = montar(relacaoDe(schema, "view"));
  const fonte = escolherFonte(colunasUsadas(v.sql));
  if (fonte === "view") return { sql: v.sql, params: v.params };
  return comFallback(montar(relacaoDe(schema, fonte)), v, fonte);
}

/** Une a consulta sobre o resumo com a sua versão sobre a view (mesmos parâmetros): é o que `consultaDe` devolve. */
export function comFallback(
  r: { sql: string; params: unknown[] },
  v: { sql: string },
  fonte: FonteVendas,
): ConsultaDeVendas {
  return fonte === "view"
    ? { sql: v.sql, params: r.params }
    : { sql: r.sql, params: r.params, fallback: { fonte, sql: v.sql } };
}

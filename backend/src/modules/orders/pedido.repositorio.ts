/**
 * SQL do serviço de pedido (F5). Toda função recebe a CONEXÃO DA TRANSAÇÃO (`cx`) e nunca o `query` global do pool:
 * é isso que mantém escopo, número, cabeçalho, itens e evento na mesma transação (RN-56, contrato 1 e 6 da F5).
 *
 * Dinheiro e percentual saem do banco como TEXTO decimal (`coluna::numeric::text`, RN-11) e entram como
 * `$n::numeric`: o JavaScript nunca vê o `double` do clone. Nenhum `Math.round`/`Number()` sobre dinheiro.
 */
import type { PoolClient } from "pg";

export type Cx = Pick<PoolClient, "query">;
export type Linha = Record<string, string | null>;

/** Conexão do pg como `Cx`: `query` aceita texto + params e devolve `rows`. */
const q = async (
  cx: Cx,
  sql: string,
  params: unknown[] = [],
): Promise<Linha[]> => (await cx.query(sql, params)).rows as Linha[];

/**
 * ACH-F4-05: o pgpool do cluster balanceia SELECT para a réplica (a sessão tem um "nó de leitura" fixo). Numa
 * transação de gravação isso faria o serviço LER cliente, itens e sequence com atraso da réplica. Um comando de
 * ESCRITA (aqui, um UPDATE de 0 linhas, sem efeito e sem trigger) como PRIMEIRO da transação faz o pgpool mandar tudo
 * o que vem depois ao primário (`disable_load_balance_on_write = transaction`). Recomendação do dba (F4.md §5).
 */
export async function fixarNoPrimario(cx: Cx): Promise<void> {
  await cx.query(
    `UPDATE pedido_rascunho SET rsc_versao = rsc_versao WHERE false`,
  );
}

/** Conexão em uso: banco e schema (M-11: o serviço confere antes de escrever). */
export async function ambienteDaConexao(
  cx: Cx,
): Promise<{ banco: string; schema: string }> {
  const r = await q(
    cx,
    `SELECT current_database() AS banco, current_schema() AS schema`,
  );
  return { banco: r[0]!.banco!, schema: r[0]!.schema! };
}

/**
 * Descontos D1..D9 que o servidor ofereceria como padrão (RN-07): `cli_desc1..9` do cliente × indústria se > 0,
 * senão `for_des1..9` da indústria. Só para RECUSAR a ausência silenciosa (I-7); nunca para gravar.
 */
export async function descontosPadraoDoCliente(
  cx: Cx,
  cliente: number,
  industria: number,
): Promise<string[]> {
  const col = (i: number): string =>
    `COALESCE(NULLIF(GREATEST(ci.cli_desc${i}::float8, 0), 0), NULLIF(GREATEST(f.for_des${i}, 0), 0), 0)::numeric::text AS d${i}`;
  const r = await q(
    cx,
    `SELECT ${[1, 2, 3, 4, 5, 6, 7, 8, 9].map(col).join(", ")}
       FROM fornecedores f
       LEFT JOIN LATERAL (SELECT * FROM cli_ind x WHERE x.cli_codigo = $1 AND x.cli_forcodigo = f.for_codigo
                           ORDER BY x.cli_lancamento LIMIT 1) ci ON true
      WHERE f.for_codigo = $2`,
    [cliente, industria],
  );
  return [1, 2, 3, 4, 5, 6, 7, 8, 9].map((i) => r[0]?.[`d${i}`] ?? "0");
}

/* ================================ contexto ================================= */

export async function hojeNoBrasil(cx: Cx): Promise<string> {
  const r = await q(
    cx,
    `SELECT to_char((now() AT TIME ZONE 'America/Sao_Paulo')::date, 'YYYY-MM-DD') AS d`,
  );
  return r[0]!.d!;
}

export async function lerUsuario(
  cx: Cx,
  userId: number,
): Promise<{ nome: string; iniciais: string | null } | null> {
  const r = await q(
    cx,
    `SELECT substring(nome FROM 1 FOR 20) AS nome, iniciais FROM user_nomes WHERE codigo = $1`,
    [userId],
  );
  return r[0] ? { nome: r[0].nome ?? "", iniciais: r[0].iniciais } : null;
}

/** `ven_codigo` do usuário (vendedor ligado por `ven_codusu`); sem vínculo = `null`. */
export async function vendedorDoUsuario(
  cx: Cx,
  userId: number,
): Promise<number | null> {
  const r = await q(
    cx,
    `SELECT ven_codigo::text AS v FROM vendedores WHERE ven_codusu = $1 ORDER BY ven_codigo LIMIT 1`,
    [userId],
  );
  return r[0]?.v ? Number.parseInt(r[0].v, 10) : null;
}

/** VR-2: o vendedor existe e está ATIVO (`ven_status` 'A' ou vazio; 'I' = inativo)? Vendedor 0 nunca é atribuível. */
export async function vendedorAtivo(cx: Cx, codigo: number): Promise<boolean> {
  const r = await q(
    cx,
    `SELECT 1 AS ok FROM vendedores WHERE ven_codigo = $1 AND $1 > 0 AND COALESCE(ven_status, 'A') <> 'I'`,
    [codigo],
  );
  return r.length > 0;
}

/** VR-2: nome de um vendedor (leitura/exibição); sem registro = `null`. */
export async function nomeDoVendedor(
  cx: Cx,
  codigo: number,
): Promise<string | null> {
  const r = await q(
    cx,
    `SELECT NULLIF(TRIM(ven_nome), '') AS n FROM vendedores WHERE ven_codigo = $1`,
    [codigo],
  );
  return r[0]?.n ?? null;
}

/** VR-2: vendedores ATIVOS que a gerência pode atribuir (código e nome; nada mais do cadastro sai daqui). */
export async function vendedoresAtribuiveis(
  cx: Cx,
): Promise<{ codigo: number; nome: string }[]> {
  const r = await q(
    cx,
    `SELECT ven_codigo::text AS c, TRIM(ven_nome) AS n FROM vendedores
      WHERE ven_codigo > 0 AND COALESCE(ven_status, 'A') <> 'I' ORDER BY TRIM(ven_nome), ven_codigo`,
  );
  return r.map((x) => ({ codigo: Number.parseInt(x.c!, 10), nome: x.n ?? "" }));
}

/** `par_iniciapedido` do usuário (situação inicial do pedido, RN-01); sem registro = `null`. */
export async function situacaoInicialDoUsuario(
  cx: Cx,
  userId: number,
): Promise<string | null> {
  const r = await q(
    cx,
    `SELECT par_iniciapedido AS s FROM parametros WHERE par_usuario = $1 ORDER BY par_id LIMIT 1`,
    [userId],
  );
  return r[0]?.s?.trim() || null;
}

export async function lerCliente(
  cx: Cx,
  cliente: number,
): Promise<{ vendedor: number | null; suframa: string | null } | null> {
  const r = await q(
    cx,
    `SELECT cli_vendedor::text AS v, cli_suframa FROM clientes WHERE cli_codigo = $1`,
    [cliente],
  );
  if (!r[0]) return null;
  return {
    vendedor: r[0].v ? Number.parseInt(r[0].v, 10) : null,
    suframa: r[0].cli_suframa,
  };
}

/** O nome com que o REP reconhece o cliente (reduzido, senão a razão social). */
export async function nomeDoCliente(
  cx: Cx,
  cliente: number,
): Promise<string | null> {
  const r = await q(
    cx,
    `SELECT COALESCE(NULLIF(btrim(cli_nomred), ''), NULLIF(btrim(cli_nome), '')) AS n FROM clientes WHERE cli_codigo = $1`,
    [cliente],
  );
  return r[0]?.n ?? null;
}

export async function lerIndustria(
  cx: Cx,
  industria: number,
): Promise<{
  nome: string;
  usaMenorPreco: boolean;
  pedidoMinimo: string | null;
} | null> {
  const r = await q(
    cx,
    `SELECT COALESCE(for_nomered, for_nome, '') AS nome,
            for_usa_menor_preco::text AS menor,
            for_min_order::numeric::text AS minimo
       FROM fornecedores WHERE for_codigo = $1`,
    [industria],
  );
  if (!r[0]) return null;
  return {
    nome: r[0].nome ?? "",
    usaMenorPreco: r[0].menor === "true",
    pedidoMinimo: r[0].minimo,
  };
}

/** Preço escolhido (1/2/3) e ADD do cadastro do cliente × indústria; sem linha = tudo `null` (padrão do motor). */
/**
 * Raspa R3b — a PROMOÇÃO DO CLIENTE vigente (V1 migration 091, `promo_cliente` + `promo_cliente_item`): por `pro_id`, o
 * líquido (modo L) OU o percentual (modo D) da promo ATIVA do cliente × indústria cuja vigência cobre `data`. Tabela ausente
 * no tenant = mapa vazio (o motor segue sem promo, como sempre foi). Valor ≤ 0 nem entra (o motor trata como ausente).
 */
export async function promosDoCliente(
  cx: Cx,
  cliente: number,
  industria: number,
  data: string,
): Promise<Map<number, { liquido?: string; pct?: string }>> {
  const m = new Map<number, { liquido?: string; pct?: string }>();
  const tem = await q(
    cx,
    `SELECT (to_regclass('promo_cliente') IS NOT NULL AND to_regclass('promo_cliente_item') IS NOT NULL)::text AS ok`,
  );
  if (tem[0]?.ok !== "true") return m;
  const r = await q(
    cx,
    `SELECT pci.pro_id::text AS pro, pc.modo,
            pci.promo_desc_pct::numeric::text AS pct, pci.promo_preco_liq::numeric::text AS liq
       FROM promo_cliente pc
       JOIN promo_cliente_item pci ON pci.promo_id = pc.promo_id
      WHERE pc.cli_codigo = $1 AND pc.for_codigo = $2 AND pc.ativo
        AND pc.data_inicio <= $3::date AND pc.data_fim >= $3::date`,
    [cliente, industria, data],
  );
  for (const l of r) {
    const pro = Number.parseInt(l.pro!, 10);
    if (l.modo === "L" && l.liq !== null) m.set(pro, { liquido: l.liq });
    else if (l.modo === "D" && l.pct !== null) m.set(pro, { pct: l.pct });
  }
  return m;
}

export async function lerClienteNaIndustria(
  cx: Cx,
  cliente: number,
  industria: number,
): Promise<{
  precoEscolhido: string | null;
  cliDesc10: string | null;
  cliDesc11: string | null;
  transportadora: number | null;
}> {
  const r = await q(
    cx,
    `SELECT cli_preco_escolhido::text AS escolhido,
            cli_desc10::numeric::text AS d10, cli_desc11::numeric::text AS d11,
            cli_transportadora::text AS transp
       FROM cli_ind WHERE cli_codigo = $1 AND cli_forcodigo = $2
       ORDER BY cli_lancamento LIMIT 1`,
    [cliente, industria],
  );
  return {
    precoEscolhido: r[0]?.escolhido ?? null,
    cliDesc10: r[0]?.d10 ?? null,
    cliDesc11: r[0]?.d11 ?? null,
    transportadora: r[0]?.transp ? Number.parseInt(r[0].transp, 10) : null,
  };
}

export async function tabelaExiste(
  cx: Cx,
  industria: number,
  tabela: string,
): Promise<boolean> {
  const r = await q(
    cx,
    `SELECT 1 AS x FROM cad_tabelaspre WHERE itab_idindustria = $1 AND TRIM(itab_tabela) = TRIM($2) LIMIT 1`,
    [industria, tabela],
  );
  return r.length > 0;
}

/** A transportadora existe no cadastro? (`ped_transp` não tem FK: sem isto o pedido gravaria um código solto.) */
export async function transportadoraExiste(
  cx: Cx,
  codigo: number,
): Promise<boolean> {
  const r = await q(
    cx,
    `SELECT 1 AS x FROM transportadora WHERE tra_codigo = $1 LIMIT 1`,
    [codigo],
  );
  return r.length > 0;
}

const NOVE = (p: string): string =>
  [1, 2, 3, 4, 5, 6, 7, 8, 9]
    .map((i) => `COALESCE(${p}${i}, 0)::numeric::text AS d${i}`)
    .join(", ");

/** Prio 1 (RN-14): `cli_descpro` do cliente NA indústria, por grupo de produto → D1..D9 em texto. */
export async function cascatasPorGrupoDoCliente(
  cx: Cx,
  cliente: number,
  industria: number,
): Promise<Map<number, string[]>> {
  const r = await q(
    cx,
    `SELECT cli_grupo::text AS g, ${NOVE("cli_desc")} FROM cli_descpro WHERE cli_codigo = $1 AND cli_forcodigo = $2`,
    [cliente, industria],
  );
  return mapaDeCascatas(r, "g");
}

/** Prio 2 (RN-14): `grupo_desc` pela chave `gde_id` = `itab_grupodesconto` (como o V1 do V2 já faz; ver a nota no F5.md). */
export async function cascatasDeGrupoDeTabela(
  cx: Cx,
): Promise<Map<number, string[]>> {
  const r = await q(
    cx,
    `SELECT gde_id::text AS g, ${NOVE("gde_desc")} FROM grupo_desc`,
  );
  return mapaDeCascatas(r, "g");
}

function mapaDeCascatas(linhas: Linha[], chave: string): Map<number, string[]> {
  const m = new Map<number, string[]>();
  for (const l of linhas) {
    m.set(
      Number.parseInt(l[chave]!, 10),
      [1, 2, 3, 4, 5, 6, 7, 8, 9].map((i) => l[`d${i}`] ?? "0"),
    );
  }
  return m;
}

export interface ProdutoComPreco {
  proId: number;
  codigo: string;
  nome: string | null;
  grupo: number | null;
  embalagem: number | null;
  peso: string | null;
  codigoNormalizado: string | null;
  grupoDesconto: number | null;
  temLinhaDeTabela: boolean;
  vencimento: string | null;
  tabela: {
    bruto: string | null;
    promo: string | null;
    especial: string | null;
    precoPeso: string | null;
    pesoProduto: string | null;
    descontoAdd: string | null;
    /** a empresa aplica o ADD da tabela só por ação do representante (`emp_add_so_manual`) */
    addSoManual: boolean;
    ipi: string | null;
    st: string | null;
  };
}

/** Colunas de `produtoComPreco` e do lote do catálogo: um SELECT só, para o preço do catálogo ser o MESMO do item. */
const SELECT_PRODUTO_COM_PRECO = `
  SELECT p.pro_id::text AS pro_id, p.pro_codprod, p.pro_nome, p.pro_grupo::text AS grupo, p.pro_embalagem::text AS embalagem,
         p.pro_peso::numeric::text AS peso, p.pro_codigonormalizado,
         t.itab_grupodesconto::text AS grupodesc, (t.itab_idprod IS NOT NULL)::text AS tem_linha,
         t.itab_datavencimento::text AS vencimento,
         t.itab_precobruto::numeric::text AS bruto, t.itab_precopromo::numeric::text AS promo,
         t.itab_precoespecial::numeric::text AS especial, t.itab_prepeso::numeric::text AS preco_peso,
         t.itab_descontoadd::numeric::text AS add, t.itab_ipi::numeric::text AS ipi, t.itab_st::numeric::text AS st,
         COALESCE((SELECT emp_add_so_manual FROM empresa_status ORDER BY emp_id LIMIT 1), false)::text AS add_manual`;

/** `n` = posição do parâmetro com o nome da tabela. */
const linhaDeTabelaDoProduto = (n: number): string => `
  LATERAL (
         SELECT * FROM cad_tabelaspre x
          WHERE x.itab_idprod = p.pro_id AND x.itab_idindustria = p.pro_industria
            AND TRIM(x.itab_tabela) = TRIM($${n}) AND COALESCE(x.itab_status, true) = true
          ORDER BY x.itab_datatabela DESC NULLS LAST LIMIT 1)`;

function paraProdutoComPreco(l: Linha): ProdutoComPreco {
  const int = (t: string | null): number | null =>
    t === null ? null : Number.parseInt(t, 10);
  return {
    proId: Number.parseInt(l.pro_id!, 10),
    codigo: l.pro_codprod!,
    nome: l.pro_nome,
    grupo: int(l.grupo),
    embalagem: int(l.embalagem),
    peso: l.peso,
    codigoNormalizado: l.pro_codigonormalizado,
    grupoDesconto: int(l.grupodesc),
    temLinhaDeTabela: l.tem_linha === "true",
    vencimento: l.vencimento,
    tabela: {
      bruto: l.bruto,
      promo: l.promo,
      especial: l.especial,
      precoPeso: l.preco_peso,
      pesoProduto: l.peso,
      descontoAdd: l.add,
      addSoManual: l.add_manual === "true",
      ipi: l.ipi,
      st: l.st,
    },
  };
}

/** Produto DA INDÚSTRIA do pedido + a linha da tabela escolhida (RN-13: linha inativa = sem preço). `null` = não é dessa indústria. */
export async function produtoComPreco(
  cx: Cx,
  industria: number,
  codigo: string,
  tabela: string,
): Promise<ProdutoComPreco | null> {
  const r = await q(
    cx,
    `${SELECT_PRODUTO_COM_PRECO}
       FROM cad_prod p
       LEFT JOIN ${linhaDeTabelaDoProduto(3)} t ON true
      WHERE p.pro_industria = $1 AND TRIM(p.pro_codprod) = TRIM($2)
      ORDER BY p.pro_id LIMIT 1`,
    [industria, codigo, tabela],
  );
  return r[0] ? paraProdutoComPreco(r[0]) : null;
}

/**
 * O catálogo INTEIRO da indústria que tem linha ATIVA na tabela, numa consulta só (a mesma linha de tabela de
 * `produtoComPreco`): é o que permite resolver o preço do catálogo sem uma ida ao banco por produto.
 */
export async function produtosDaTabelaComPreco(
  cx: Cx,
  industria: number,
  tabela: string,
): Promise<ProdutoComPreco[]> {
  const r = await q(
    cx,
    `${SELECT_PRODUTO_COM_PRECO}
       FROM cad_prod p
       JOIN ${linhaDeTabelaDoProduto(2)} t ON true
      WHERE p.pro_industria = $1
      ORDER BY p.pro_codprod, p.pro_id`,
    [industria, tabela],
  );
  return r.map(paraProdutoComPreco);
}

/**
 * Os produtos pedidos (por `pro_id`) COM a linha ATIVA da tabela, ou sem ela (`temLinhaDeTabela = false`): o mesmo SELECT
 * do catálogo e do item, para quem precisa do preço de uma PÁGINA de produtos sem trazer o catálogo inteiro (portal do lojista).
 */
export async function produtosPorIdComPreco(
  cx: Cx,
  industria: number,
  tabela: string,
  proIds: number[],
): Promise<ProdutoComPreco[]> {
  if (proIds.length === 0) return [];
  const r = await q(
    cx,
    `${SELECT_PRODUTO_COM_PRECO}
       FROM cad_prod p
       LEFT JOIN ${linhaDeTabelaDoProduto(3)} t ON true
      WHERE p.pro_industria = $1 AND p.pro_id = ANY($2::int[])
      ORDER BY p.pro_codprod, p.pro_id`,
    [industria, proIds, tabela],
  );
  return r.map(paraProdutoComPreco);
}

/** Um produto ATIVO da indústria que casa com algum dos códigos digitados (as chaves de comparação, já em MAIÚSCULAS). */
export interface CandidatoDeCodigo {
  proId: number;
  /** exatos: código, conversão, código original, código normalizado, código de barras */
  exatos: string[];
  /** sem separadores: código, conversão, código original */
  normalizados: string[];
}

/**
 * Candidatos para os códigos DIGITADOS (cotação do portal do lojista), numa consulta só: os mesmos 5 campos do V1 em igualdade
 * exata e os 3 sem separadores. NUNCA por nome (D-PL-08). Quem escolhe (e recusa o ambíguo) é o chamador.
 */
export async function candidatosPorCodigo(
  cx: Cx,
  industria: number,
  codigos: string[],
  normalizados: string[],
): Promise<CandidatoDeCodigo[]> {
  if (codigos.length === 0) return [];
  const ex = (c: string): string => `UPPER(TRIM(COALESCE(${c}, '')))`;
  const nm = (c: string): string =>
    `REGEXP_REPLACE(UPPER(TRIM(COALESCE(${c}, ''))), '[^A-Z0-9]', '', 'g')`;
  const EXATOS = [
    "pro_codprod",
    "pro_conversao",
    "pro_codigooriginal",
    "pro_codigonormalizado",
    "pro_codbarras",
  ].map(ex);
  const NORMAIS = ["pro_codprod", "pro_conversao", "pro_codigooriginal"].map(
    nm,
  );
  const r = await q(
    cx,
    `SELECT pro_id::text AS pro_id, ${EXATOS.map((e, i) => `${e} AS c${i + 1}`).join(", ")},
            ${NORMAIS.map((e, i) => `${e} AS n${i + 1}`).join(", ")}
       FROM cad_prod
      WHERE pro_industria = $1 AND pro_status IS NOT FALSE
        AND (${EXATOS.map((e) => `${e} = ANY($2::text[])`).join(" OR ")}
             OR ${NORMAIS.map((e) => `${e} = ANY($3::text[])`).join(" OR ")})
      ORDER BY pro_id`,
    [industria, codigos, normalizados],
  );
  return r.map((l) => ({
    proId: Number.parseInt(l.pro_id!, 10),
    exatos: [1, 2, 3, 4, 5].map((i) => l[`c${i}`] ?? ""),
    normalizados: [1, 2, 3].map((i) => l[`n${i}`] ?? ""),
  }));
}

/** OC já usada por outro pedido do mesmo cliente nesta indústria (D-16: só avisa). */
export async function ocDuplicada(
  cx: Cx,
  cliente: number,
  industria: number,
  oc: string,
  ignorarPedido?: string,
): Promise<string | null> {
  const r = await q(
    cx,
    `SELECT ped_pedido FROM pedidos
      WHERE ped_cliente = $1 AND ped_industria = $2 AND ped_oc = $3 AND ped_pedido <> COALESCE($4, '')
      ORDER BY ped_pedido LIMIT 1`,
    [cliente, industria, oc, ignorarPedido ?? null],
  );
  return r[0]?.ped_pedido ?? null;
}

/* ================================ numeração ================================ */

/** RN-84: próximo número da sequence do tenant × maior número em uso (no padrão INICIAIS+N). */
export async function conferirNumeracao(
  cx: Cx,
): Promise<{ proximo: string; maior: string; ok: boolean }> {
  const r = await q(
    cx,
    `SELECT proximo::text, maior_em_uso::text AS maior, ok::text FROM fn_pedido_numeracao_conferir(current_schema())`,
  );
  return {
    proximo: r[0]!.proximo!,
    maior: r[0]!.maior!,
    ok: r[0]!.ok === "true",
  };
}

/** `nextval` da sequence ÚNICA do tenant, QUALIFICADA pelo schema da conexão (RN-82). Texto (bigint). */
export async function proximoNumero(cx: Cx): Promise<string> {
  const r = await q(
    cx,
    `SELECT nextval(format('%I.pedidos_ped_numero_seq', current_schema())::regclass)::text AS n`,
  );
  return r[0]!.n!;
}

/* ================================ cabeçalho ================================ */

export interface CabecalhoParaGravar {
  numero: string;
  pedido: string;
  tabela: string;
  data: string;
  industria: number;
  cliente: number;
  transp: number;
  vendedor: number;
  cliind: string | null;
  situacao: string;
  descontos: string[]; // 9
  condpag: string | null;
  tipofrete: string | null;
  totliq: string;
  totbruto: string;
  totalipi: string;
  comprador: string | null;
  emailcomp: string | null;
  obs: string | null;
  oc: string | null;
  pedindustria: string | null;
  canal: string;
}

/**
 * INSERT do cabeçalho com `ON CONFLICT (ped_pedido) WHERE <padrão> DO NOTHING` (RN-85, contrato 4 da F5): devolve
 * `false` quando o número já existia (0 linhas) e o chamador sorteia outro. `ped_origem = 'WEB'` e `ped_versao = 1`
 * são FIXOS aqui (RN-03, I-3): nunca vêm do corpo.
 */
export async function inserirCabecalho(
  cx: Cx,
  c: CabecalhoParaGravar,
): Promise<boolean> {
  const r = await cx.query(
    `INSERT INTO pedidos (
        ped_numero, ped_pedido, ped_tabela, ped_data, ped_industria, ped_cliente, ped_transp, ped_vendedor, ped_cliind,
        ped_situacao, ped_pri, ped_seg, ped_ter, ped_qua, ped_qui, ped_sex, ped_set, ped_oit, ped_nov,
        ped_condpag, ped_tipofrete, ped_totliq, ped_totbruto, ped_totalipi, ped_comprador, ped_emailcomp, ped_obs,
        ped_origem, ped_oc, ped_pedindustria, ped_versao, ped_canal_criacao)
     VALUES ($1::int, $2, $3, $4::date, $5, $6, $7, $8, $9,
             $10, $11::numeric, $12::numeric, $13::numeric, $14::numeric, $15::numeric, $16::numeric, $17::numeric, $18::numeric, $19::numeric,
             $20, $21, $22::numeric, $23::numeric, $24::numeric, $25, $26, $27,
             'WEB', $28, $29, 1, $30)
     ON CONFLICT (ped_pedido) WHERE ped_pedido ~ '^[A-Z]{1,4}[0-9]{6,}$' DO NOTHING
     RETURNING ped_pedido`,
    [
      c.numero,
      c.pedido,
      c.tabela,
      c.data,
      c.industria,
      c.cliente,
      c.transp,
      c.vendedor,
      c.cliind,
      c.situacao,
      ...c.descontos,
      c.condpag,
      c.tipofrete,
      c.totliq,
      c.totbruto,
      c.totalipi,
      c.comprador,
      c.emailcomp,
      c.obs,
      c.oc,
      c.pedindustria,
      c.canal,
    ],
  );
  return (r.rowCount ?? 0) > 0;
}

export async function lerCabecalho(
  cx: Cx,
  pedido: string,
  industria: number,
): Promise<Linha | null> {
  const r = await q(
    cx,
    `SELECT ped_pedido, ped_industria::text, ped_numero::text, ped_cliente::text, ped_vendedor::text, ped_situacao,
            to_char(ped_data, 'YYYY-MM-DD') AS ped_data, ped_tabela, ped_versao::text, ped_canal_criacao, ped_transp::text,
            ped_tipofrete, ped_condpag, ped_comprador, ped_emailcomp, ped_obs, ped_oc, ped_pedindustria, ped_cliind,
            ped_pri::numeric::text, ped_seg::numeric::text, ped_ter::numeric::text, ped_qua::numeric::text, ped_qui::numeric::text,
            ped_sex::numeric::text, ped_set::numeric::text, ped_oit::numeric::text, ped_nov::numeric::text,
            ped_totliq::numeric::text AS liq, ped_totbruto::numeric::text AS bru, ped_totalipi::numeric::text AS ipi
       FROM pedidos WHERE ped_pedido = $1 AND ped_industria = $2`,
    [pedido, industria],
  );
  return r[0] ?? null;
}

/* ================================== itens ================================== */

export interface ItemParaGravar {
  pedido: string;
  industria: number;
  proId: number;
  produto: string;
  complemento: string | null;
  nome: string | null;
  grupo: number | null;
  codigoNormalizado: string | null;
  seq: number;
  quantidade: string;
  /** NULL só em item antigo copiado (F6): não inventa preço-base. */
  puni: string | null;
  puniliq: string;
  /** 11 descontos; NULL só em item antigo copiado (RN-64: não inventa 0). */
  des: (string | null)[];
  descontosTexto: string;
  totbruto: string | null;
  totliquido: string;
  ipi: string | null;
  st: string | null;
  valcomipi: string | null;
  valcomst: string | null;
  promocao: "S" | "N" | null;
  camada: string;
  motivo: string;
  /** NULL = promo% desconhecido (item antigo copiado, D-53): não inventa 0. */
  descPromoCliente: string | null;
  editadoMao: boolean;
  forcadoDescontos: boolean;
  forcadoMultiplo: boolean;
}

export interface ItemDepoisDoBanco {
  lancto: number;
  ipi: string | null;
  st: string | null;
  valcomipi: string | null;
  valcomst: string | null;
  totliquido: string | null;
  totbruto: string | null;
}

/** RETURNING comum de item: o que o banco (inclusive a trigger SUFRAMA) deixou gravado. */
const RETORNO_ITEM = `ite_lancto::text AS lancto, ite_ipi::numeric::text AS ipi, ite_st::numeric::text AS st,
       ite_valcomipi::numeric::text AS valcomipi, ite_valcomst::numeric::text AS valcomst,
       ite_totliquido::numeric::text AS totliquido, ite_totbruto::numeric::text AS totbruto`;

const comoItemDepois = (l: Linha): ItemDepoisDoBanco => ({
  lancto: Number.parseInt(l.lancto!, 10),
  ipi: l.ipi!,
  st: l.st!,
  valcomipi: l.valcomipi!,
  valcomst: l.valcomst!,
  totliquido: l.totliquido!,
  totbruto: l.totbruto!,
});

/** INSERT de UM item. O cabeçalho já existe (a trigger SUFRAMA precisa achá-lo — F4b caso d). */
export async function inserirItem(
  cx: Cx,
  i: ItemParaGravar,
): Promise<ItemDepoisDoBanco> {
  const r = await q(
    cx,
    `INSERT INTO itens_ped (
        ite_pedido, ite_industria, ite_idproduto, ite_produto, ite_embuch, ite_nomeprod, ite_grupo, ite_data, ite_seq,
        ite_codigonormalizado, ite_quant, ite_puni, ite_puniliq, ite_des1, ite_des2, ite_des3, ite_des4, ite_des5, ite_des6,
        ite_des7, ite_des8, ite_des9, ite_des10, ite_des11, ite_descontos, ite_totbruto, ite_totliquido, ite_ipi, ite_st,
        ite_valcomipi, ite_valcomst, ite_promocao, ite_camada_preco, ite_motivo_preco, ite_desc_promo_cliente,
        ite_editado_mao, ite_forcado_descontos, ite_forcado_multiplo)
     VALUES ($1, $2, $3, $4, $5, $6, $7::smallint, (now() AT TIME ZONE 'America/Sao_Paulo'), $8::smallint,
             $9, $10::numeric, $11::numeric, $12::numeric, $13::numeric, $14::numeric, $15::numeric, $16::numeric, $17::numeric, $18::numeric,
             $19::numeric, $20::numeric, $21::numeric, $22::numeric, $23::numeric, $24, $25::numeric, $26::numeric, $27::numeric, $28::numeric,
             $29::numeric, $30::numeric, $31, $32, $33, $34::numeric, $35, $36, $37)
     RETURNING ${RETORNO_ITEM}`,
    [
      i.pedido,
      i.industria,
      i.proId,
      i.produto,
      i.complemento ?? "",
      i.nome === null ? null : i.nome.slice(0, 100),
      i.grupo,
      i.seq,
      i.codigoNormalizado,
      i.quantidade,
      i.puni,
      i.puniliq,
      ...i.des,
      i.descontosTexto,
      i.totbruto,
      i.totliquido,
      i.ipi,
      i.st,
      i.valcomipi,
      i.valcomst,
      i.promocao,
      i.camada,
      i.motivo.slice(0, 200),
      i.descPromoCliente,
      i.editadoMao,
      i.forcadoDescontos,
      i.forcadoMultiplo,
    ],
  );
  return comoItemDepois(r[0]!);
}

/** Itens do pedido como TEXTO decimal, na forma que o motor lê (`LinhaGravada`) e que o diff guarda. */
export async function lerItens(
  cx: Cx,
  pedido: string,
  industria: number,
  /** Edição: `FOR UPDATE` nos itens (I-2). Outro escritor de item não passa pela trava do cabeçalho em pedido `v1`. */
  travar = false,
): Promise<Linha[]> {
  return q(
    cx,
    `SELECT ite_lancto::text AS lancto, ite_seq::text AS seq, ite_produto, ite_nomeprod, ite_embuch, ite_idproduto::text AS proid,
            ite_quant::numeric::text AS quant, ite_puni::numeric::text AS puni, ite_puniliq::numeric::text AS puniliq,
            ite_totbruto::numeric::text AS totbruto, ite_totliquido::numeric::text AS totliquido,
            COALESCE(ite_des1, 0)::numeric::text AS d1, COALESCE(ite_des2, 0)::numeric::text AS d2, COALESCE(ite_des3, 0)::numeric::text AS d3,
            COALESCE(ite_des4, 0)::numeric::text AS d4, COALESCE(ite_des5, 0)::numeric::text AS d5, COALESCE(ite_des6, 0)::numeric::text AS d6,
            COALESCE(ite_des7, 0)::numeric::text AS d7, COALESCE(ite_des8, 0)::numeric::text AS d8, COALESCE(ite_des9, 0)::numeric::text AS d9,
            COALESCE(ite_des10, 0)::numeric::text AS d10, COALESCE(ite_des11, 0)::numeric::text AS d11,
            ite_ipi::numeric::text AS ipi, ite_st::numeric::text AS st,
            ite_valcomipi::numeric::text AS valcomipi, ite_valcomst::numeric::text AS valcomst,
            ite_promocao, ite_descontos, ite_qtdfat::text AS qtdfat, ite_faturado,
            ite_camada_preco, ite_motivo_preco, ite_desc_promo_cliente::numeric::text AS desc_promo,
            ite_forcado_descontos::text AS forcado,
            (SELECT pr.pro_embalagem::text FROM cad_prod pr WHERE pr.pro_id = ite_idproduto) AS embalagem
       FROM itens_ped WHERE ite_pedido = $1 AND ite_industria = $2 ORDER BY ite_lancto ${travar ? "FOR UPDATE" : ""}`,
    [pedido, industria],
  );
}

/** UPDATE de item existente: só as colunas dadas (item não tocado NUNCA passa por aqui). */
export async function atualizarItem(
  cx: Cx,
  pedido: string,
  industria: number,
  lancto: number,
  colunas: { coluna: string; valor: unknown; numerico?: boolean }[],
): Promise<ItemDepoisDoBanco | null> {
  if (colunas.length === 0) return null;
  const sets = colunas.map(
    (c, k) => `${c.coluna} = $${k + 4}${c.numerico ? "::numeric" : ""}`,
  );
  const r = await q(
    cx,
    `UPDATE itens_ped SET ${sets.join(", ")}
      WHERE ite_pedido = $1 AND ite_industria = $2 AND ite_lancto = $3
      RETURNING ${RETORNO_ITEM}`,
    [pedido, industria, lancto, ...colunas.map((c) => c.valor)],
  );
  return r[0] ? comoItemDepois(r[0]) : null;
}

/**
 * O pedido faz parte de um consolidado? Consolidado não troca de cliente (Onda 1 B2). Vale para os DOIS lados (D-31, regra 7):
 * a ORIGEM (V1: `ped_consolidado_id`; V2: situação `U` / `ped_consolidado_pedido`) e o MESTRE (existe origem `U` apontando para
 * ele). Sem a coluna do V2 (DDL da consolidação ainda não aplicada) vale só a marca do V1.
 */
export async function pedidoConsolidado(
  cx: Cx,
  pedido: string,
  industria: number,
): Promise<boolean> {
  const v2 = (await consolidacaoInstalada(cx))
    ? ` OR p.ped_situacao IN ('U') OR p.ped_consolidado_pedido IS NOT NULL
        OR EXISTS (SELECT 1 FROM pedidos o WHERE o.ped_consolidado_pedido = p.ped_pedido AND o.ped_industria = p.ped_industria
                      AND o.ped_situacao IN ('U'))`
    : "";
  const r = await q(
    cx,
    `SELECT 1 AS x FROM pedidos p WHERE p.ped_pedido = $1 AND p.ped_industria = $2
        AND (p.ped_consolidado_id IS NOT NULL${v2})`,
    [pedido, industria],
  );
  return r.length > 0;
}

/* ============================ consolidação (D-31, C2) ============================ */

/**
 * A DDL da consolidação (`dados/CONSOLIDACAO-APLICAR.sql`: coluna `ped_consolidado_pedido` + `U` no CHECK do evento) está
 * neste schema? Lida a cada chamada (barata; sem cache): aplicar a DDL no dia D liga a rotina sem reiniciar o servidor, e
 * sem ela nenhuma consulta cita a coluna (a leitura e a troca de cliente seguem funcionando como antes).
 */
export async function consolidacaoInstalada(cx: Cx): Promise<boolean> {
  const r = await q(
    cx,
    `SELECT EXISTS (SELECT 1 FROM pg_attribute
                     WHERE attrelid = to_regclass('pedidos') AND attname = 'ped_consolidado_pedido' AND NOT attisdropped)::text AS ok`,
  );
  return r[0]?.ok === "true";
}

/** Os pedidos `Q` de um cliente × indústria que o operador vê (a MESMA autoria da fila), em ordem de número. */
export async function filaDoPar(
  cx: Cx,
  cliente: number,
  industria: number,
  autoria: { sql: string; params: unknown[] },
): Promise<Linha[]> {
  const params = [...autoria.params, cliente, industria];
  const pc = `$${params.length - 1}`;
  const pi = `$${params.length}`;
  return q(
    cx,
    `SELECT p.ped_pedido, to_char(p.ped_data, 'YYYY-MM-DD') AS ped_data, p.ped_versao::text AS ped_versao,
            COALESCE(p.ped_totliq::numeric, 0)::numeric(14,2)::text AS liq,
            (SELECT count(*) FROM itens_ped i WHERE i.ite_pedido = p.ped_pedido AND i.ite_industria = p.ped_industria)::text AS itens
       FROM pedidos p
      WHERE p.ped_situacao IN ('Q') AND p.ped_cliente = ${pc} AND p.ped_industria = ${pi}${autoria.sql}
      ORDER BY p.ped_pedido`,
    params,
  );
}

/** Origens `U` que apontam para o mestre (número real + indústria), em ordem de número. */
export async function origensDoMestre(
  cx: Cx,
  mestre: string,
  industria: number,
  travar = false,
): Promise<Linha[]> {
  return q(
    cx,
    `SELECT ped_pedido, ped_versao::text AS ped_versao, to_char(ped_data, 'YYYY-MM-DD') AS ped_data
       FROM pedidos
      WHERE ped_consolidado_pedido = $1 AND ped_industria = $2 AND ped_situacao IN ('U')
      ORDER BY ped_pedido ${travar ? "FOR UPDATE" : ""}`,
    [mestre, industria],
  );
}

/** Para onde a origem foi consolidada (`null` = não é origem do V2). Só com a DDL instalada. */
export async function mestreDaOrigem(
  cx: Cx,
  pedido: string,
  industria: number,
): Promise<string | null> {
  const r = await q(
    cx,
    `SELECT ped_consolidado_pedido AS m FROM pedidos WHERE ped_pedido = $1 AND ped_industria = $2`,
    [pedido, industria],
  );
  return r[0]?.m ?? null;
}

/**
 * O ÚLTIMO evento de consolidação do mestre (`consolidar` ou `desfazer_consolidacao`). O diff do `consolidar` guarda os
 * `ite_lancto` COPIADOS de cada origem: é isso que permite desfazer sem coluna nova (proposta D-31, regra 5).
 */
export async function ultimoEventoDeConsolidacao(
  cx: Cx,
  mestre: string,
  industria: number,
): Promise<{
  id: number;
  operacao: string;
  diff: Record<string, unknown>;
} | null> {
  const r = await q(
    cx,
    `SELECT evt_id::text AS id, evt_diff->>'operacao' AS operacao, evt_diff::text AS diff
       FROM pedido_evento
      WHERE evt_pedido = $1 AND evt_industria = $2 AND evt_tipo = 'situacao'
        AND evt_diff->>'operacao' IN ('consolidar', 'desfazer_consolidacao')
      ORDER BY evt_id DESC LIMIT 1`,
    [mestre, industria],
  );
  if (!r[0]) return null;
  return {
    id: Number.parseInt(r[0].id!, 10),
    operacao: r[0].operacao ?? "",
    diff: JSON.parse(r[0].diff ?? "{}") as Record<string, unknown>,
  };
}

/**
 * O UPDATE do cabeçalho da TROCA DE CLIENTE (Onda 1 B2): as colunas e os tipos vêm do serviço (nunca do corpo da requisição),
 * a versão sobe 1 e `WHERE ped_versao` é a trava (0 linhas = devolve `null` e o serviço responde 409).
 */
export async function atualizarCabecalhoDaTroca(
  cx: Cx,
  chave: { pedido: string; industria: number; versaoEsperada: number },
  colunas: { coluna: string; valor: unknown; tipo?: string }[],
): Promise<number | null> {
  const params: unknown[] = [
    chave.pedido,
    chave.industria,
    chave.versaoEsperada,
  ];
  const sets = colunas.map((c) => {
    params.push(c.valor);
    return `${c.coluna} = $${params.length}${c.tipo ?? ""}`;
  });
  const r = await q(
    cx,
    `UPDATE pedidos SET ${sets.join(", ")}, ped_versao = ped_versao + 1
      WHERE ped_pedido = $1 AND ped_industria = $2 AND ped_versao = $3
      RETURNING ped_versao::text AS v`,
    params,
  );
  return r[0] ? Number.parseInt(r[0].v!, 10) : null;
}

export async function removerItem(
  cx: Cx,
  pedido: string,
  industria: number,
  lancto: number,
): Promise<boolean> {
  const r = await cx.query(
    `DELETE FROM itens_ped WHERE ite_pedido = $1 AND ite_industria = $2 AND ite_lancto = $3`,
    [pedido, industria, lancto],
  );
  return (r.rowCount ?? 0) > 0;
}

export async function maiorSeq(
  cx: Cx,
  pedido: string,
  industria: number,
): Promise<number> {
  const r = await q(
    cx,
    `SELECT COALESCE(max(ite_seq), 0)::text AS m FROM itens_ped WHERE ite_pedido = $1 AND ite_industria = $2`,
    [pedido, industria],
  );
  return Number.parseInt(r[0]!.m!, 10);
}

/* ================================== evento ================================= */

export interface EventoParaGravar {
  pedido: string;
  industria: number;
  tipo:
    | "criado"
    | "editado"
    | "situacao"
    | "transmitido"
    | "reaberto"
    | "nota_fiscal";
  /** Só no evento `situacao` (CHECK `ck_pedido_evento_situacao`). */
  situacaoDe?: string | null;
  situacaoPara: string | null;
  mudaVenda: boolean;
  versaoAntes: number | null;
  versaoDepois: number;
  userId: number;
  userNome: string;
  venCodigo: number | null;
  /** `portal` = pedido do portal do lojista (rev. 6 da ponte); só o gravador do portal usa. */
  origem: "janela" | "importacao" | "iris" | "sistema" | "portal";
  motivo?: string | null;
  diff: unknown;
}

/**
 * Portal do Lojista (D-PL, 26/11/2026): marca o uso do link no ENVIO do pedido, na mesma transação de escrita.
 * F6 (achado 6 do revisor): só o MESMO link que abriu o envio, ainda vivo — mesmo resumo, não revogado, ativo, não vencido. Se o
 * REP revogou ou gerou outro enquanto o envio corria, o UPDATE (READ COMMITTED: reavalia na versão nova da linha) não acha nada
 * e devolve `false`: quem chama desfaz a transação inteira (nenhum J nasce depois da revogação).
 */
export async function marcarUltimoAcessoDoLink(
  cx: Cx,
  linkId: number,
  tokenResumo: string,
): Promise<boolean> {
  const r = await q(
    cx,
    `UPDATE portal_clientes SET ultimo_acesso = now()
      WHERE id = $1 AND token_resumo = $2 AND revogado_em IS NULL AND ativo IS TRUE AND expira_em > now()
      RETURNING id`,
    [linkId, tokenResumo],
  );
  return r.length > 0;
}

/**
 * F6 (achado 4 do revisor): o USO do link numa LEITURA do portal (link vazado em grupo agora deixa rastro para o REP). No máximo
 * 1 vez por hora por link (o próprio UPDATE confere), só no link vivo com o MESMO resumo. Roda numa escrita curta e separada,
 * depois da resposta da leitura (a transação da leitura continua somente leitura).
 */
export async function marcarUsoDoLinkNaLeitura(
  cx: Cx,
  linkId: number,
  tokenResumo: string,
): Promise<void> {
  await q(
    cx,
    `UPDATE portal_clientes SET ultimo_acesso = now()
      WHERE id = $1 AND token_resumo = $2 AND revogado_em IS NULL AND ativo IS TRUE AND expira_em > now()
        AND (ultimo_acesso IS NULL OR ultimo_acesso < now() - interval '1 hour')`,
    [linkId, tokenResumo],
  );
}

/** Grava o evento (append-only) e devolve o `evt_id` (a transmissão se pendura nele). */
export async function inserirEvento(
  cx: Cx,
  e: EventoParaGravar,
): Promise<number> {
  const r = await q(
    cx,
    `INSERT INTO pedido_evento (evt_pedido, evt_industria, evt_tipo, evt_situacao_de, evt_situacao_para, evt_muda_venda,
                                evt_versao_antes, evt_versao_depois, evt_user_id, evt_user_nome, evt_ven_codigo, evt_origem,
                                evt_motivo, evt_diff)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14::jsonb)
     RETURNING evt_id::text AS id`,
    [
      e.pedido,
      e.industria,
      e.tipo,
      e.situacaoDe ?? null,
      e.situacaoPara,
      e.mudaVenda,
      e.versaoAntes,
      e.versaoDepois,
      e.userId,
      e.userNome,
      e.venCodigo,
      e.origem,
      e.motivo ?? null,
      JSON.stringify(e.diff),
    ],
  );
  return Number.parseInt(r[0]!.id!, 10);
}

/** Quem e quando mexeu por último (para o `atual` do 409). */
export async function ultimoEvento(
  cx: Cx,
  pedido: string,
  industria: number,
): Promise<{ por: string; em: string } | null> {
  const r = await q(
    cx,
    `SELECT evt_user_nome AS por, evt_quando::text AS em FROM pedido_evento
      WHERE evt_pedido = $1 AND evt_industria = $2 ORDER BY evt_id DESC LIMIT 1`,
    [pedido, industria],
  );
  return r[0] ? { por: r[0].por!, em: r[0].em! } : null;
}

/** Portal do Lojista (revisão do REP): o `evt_diff` do evento «criado» pelo portal (origem `portal`); sem ele, `null`. */
export async function diffDaCriacaoPeloPortal(
  cx: Cx,
  pedido: string,
  industria: number,
): Promise<unknown> {
  const r = await q(
    cx,
    `SELECT evt_diff::text AS diff FROM pedido_evento
      WHERE evt_pedido = $1 AND evt_industria = $2 AND evt_tipo = 'criado' AND evt_origem = 'portal'
      ORDER BY evt_id LIMIT 1`,
    [pedido, industria],
  );
  return r[0]?.diff ? (JSON.parse(r[0].diff) as unknown) : null;
}

/* ================================= rascunho ================================ */

const COLUNAS_RASCUNHO = `rsc_id::text AS id, rsc_tipo AS tipo, rsc_origem AS origem, rsc_pedido AS pedido,
       rsc_industria::text AS industria, rsc_versao_base::text AS versao_base, rsc_conteudo::text AS conteudo,
       rsc_versao::text AS versao, rsc_estado AS estado, rsc_resposta::text AS resposta, rsc_atualizado_em::text AS atualizado_em`;

/**
 * Rascunhos ABERTOS do dono, do mais recente ao mais antigo (usa `ix_pedido_rascunho_dono_abertos`). Nunca de outro dono:
 * o filtro por `rsc_dono_user_id` é o único caminho. Cliente/indústria saem do conteúdo (`reg.*`, como a tela os guarda);
 * conteúdo fora do formato dá `null`, nunca erro.
 */
export async function listarRascunhosAbertosDoDono(
  cx: Cx,
  dono: number,
  limite: number,
  filtro: {
    tipo?: "novo" | "edicao";
    pedido?: string;
    industria?: number;
  } = {},
): Promise<Linha[]> {
  // O filtro vai ANTES do LIMIT (parecer I-2): 50 rascunhos novos abandonados não escondem o de edição do pedido X.
  return q(
    cx,
    `SELECT rsc_id::text AS id, rsc_tipo AS tipo, rsc_pedido AS pedido, rsc_industria::text AS industria_col,
            rsc_conteudo #>> '{reg,cliente}' AS cliente, rsc_conteudo #>> '{reg,clienteNome}' AS cliente_nome,
            rsc_conteudo #>> '{reg,industria}' AS industria, rsc_conteudo #>> '{reg,industriaNome}' AS industria_nome,
            rsc_versao::text AS versao, rsc_atualizado_em::text AS atualizado_em, rsc_criado_em::text AS criado_em,
            rsc_origem AS origem,
            (CASE WHEN jsonb_typeof(rsc_conteudo -> 'itens') = 'array' THEN jsonb_array_length(rsc_conteudo -> 'itens') ELSE 0 END)::text AS n_itens
       FROM pedido_rascunho
      WHERE rsc_dono_user_id = $1 AND rsc_estado = 'aberto'
        AND ($3::text IS NULL OR rsc_tipo = $3)
        AND ($4::text IS NULL OR rsc_pedido = $4)
        AND ($5::int IS NULL OR rsc_industria = $5)
      ORDER BY rsc_atualizado_em DESC, rsc_id DESC
      LIMIT $2`,
    [
      dono,
      limite,
      filtro.tipo ?? null,
      filtro.pedido ?? null,
      filtro.industria ?? null,
    ],
  );
}

export async function inserirRascunho(
  cx: Cx,
  dono: number,
  tipo: "novo" | "edicao",
  pedido: string | null,
  industria: number | null,
  versaoBase: number | null,
  conteudo: unknown,
  idCliente: string | null = null,
  /** F11: `iris` quando a IRIS preparou; `null` = o padrão do banco (`janela`). */
  origem: "janela" | "iris" | "duplicacao" | "importacao" | null = null,
): Promise<Linha | null> {
  // `ON CONFLICT DO NOTHING`: com id do cliente, repetir devolve null e o serviço lê o existente (idempotente)
  const r = await q(
    cx,
    `INSERT INTO pedido_rascunho (rsc_id, rsc_dono_user_id, rsc_tipo, rsc_pedido, rsc_industria, rsc_versao_base, rsc_conteudo, rsc_origem)
     VALUES (COALESCE($7::uuid, gen_random_uuid()), $1, $2, $3, $4, $5, $6::jsonb, COALESCE($8::varchar, 'janela'))
     ON CONFLICT (rsc_id) DO NOTHING
     RETURNING ${COLUNAS_RASCUNHO}`,
    [
      dono,
      tipo,
      pedido,
      industria,
      versaoBase,
      JSON.stringify(conteudo),
      idCliente,
      origem,
    ],
  );
  return r[0] ?? null;
}

/** Rascunho DO DONO (trava `FOR UPDATE` opcional); de outro dono é como inexistente. */
export async function lerRascunhoDoDono(
  cx: Cx,
  id: string,
  dono: number,
  travar = false,
): Promise<Linha | null> {
  const r = await q(
    cx,
    `SELECT ${COLUNAS_RASCUNHO} FROM pedido_rascunho WHERE rsc_id = $1::uuid AND rsc_dono_user_id = $2 ${travar ? "FOR UPDATE" : ""}`,
    [id, dono],
  );
  return r[0] ?? null;
}

/** UPDATE com trava otimista da versão do rascunho (RN-62): 0 linhas = não é aberto/da versão. */
export async function atualizarRascunho(
  cx: Cx,
  id: string,
  dono: number,
  versao: number,
  conteudo: unknown,
): Promise<Linha | null> {
  const r = await q(
    cx,
    `UPDATE pedido_rascunho SET rsc_conteudo = $4::jsonb, rsc_versao = rsc_versao + 1, rsc_atualizado_em = now()
      WHERE rsc_id = $1::uuid AND rsc_dono_user_id = $2 AND rsc_versao = $3 AND rsc_estado = 'aberto'
      RETURNING ${COLUNAS_RASCUNHO}`,
    [id, dono, versao, JSON.stringify(conteudo)],
  );
  return r[0] ?? null;
}

export async function descartarRascunhoAberto(
  cx: Cx,
  id: string,
  dono: number,
): Promise<boolean> {
  const r = await cx.query(
    `UPDATE pedido_rascunho SET rsc_estado = 'descartado', rsc_atualizado_em = now()
      WHERE rsc_id = $1::uuid AND rsc_dono_user_id = $2 AND rsc_estado = 'aberto'`,
    [id, dono],
  );
  return (r.rowCount ?? 0) > 0;
}

/** Marca o rascunho como gravado, com o pedido gerado e a resposta (RN-61, ck_pedido_rascunho_*). */
export async function marcarRascunhoGravado(
  cx: Cx,
  id: string,
  pedido: string,
  industria: number,
  resposta: unknown,
): Promise<void> {
  await cx.query(
    `UPDATE pedido_rascunho SET rsc_estado = 'gravado', rsc_pedido = $2, rsc_industria = $3, rsc_resposta = $4::jsonb,
            rsc_atualizado_em = now()
      WHERE rsc_id = $1::uuid`,
    [id, pedido, industria, JSON.stringify(resposta)],
  );
}

/* ============================ ciclo de vida (F6) ============================ */

/** Colunas que uma MUDANÇA DE ESTADO pode escrever (RN-33) e o cast de cada uma. O nome nunca vem do corpo. */
const COLUNAS_DE_ESTADO: Record<string, string> = {
  ped_situacao: "",
  ped_data: "::date",
  ped_pedindustria: "",
  ped_situacao_original: "",
  ped_vendedor: "::smallint",
  // D-31 (C2): a origem aponta o NÚMERO REAL do mestre (a indústria é a mesma por regra) — `ped_consolidado_id` (V1) guarda
  // `ped_numero`, que colide entre indústrias (16 no lab). Os três totais entram junto quando o MESTRE recebe ou devolve os
  // itens copiados: é UM UPDATE (versão + situação + totais) e a conferência diferida confere cabeçalho = Σ itens.
  ped_consolidado_pedido: "",
  ped_totliq: "::numeric",
  ped_totbruto: "::numeric",
  ped_totalipi: "::numeric",
};

/**
 * O ÚNICO `UPDATE` de estado do pedido (situação e seus efeitos, transmissão, reabertura): soma 1 à versão e só vale se
 * a versão ainda é a esperada (D-19). Devolve a versão nova, ou `null` quando outra gravação passou na frente (409).
 * `colunas` vazias = só a versão (transmitir e reabrir não mudam coluna nenhuma do pedido).
 */
export async function atualizarEstadoDoPedido(
  cx: Cx,
  pedido: string,
  industria: number,
  versaoEsperada: number,
  colunas: { coluna: string; valor: string | number | null }[],
): Promise<number | null> {
  const params: unknown[] = [pedido, industria, versaoEsperada];
  const partes: string[] = [];
  for (const c of colunas) {
    const cast = COLUNAS_DE_ESTADO[c.coluna];
    if (cast === undefined) {
      throw new Error(`coluna de estado fora da lista: ${c.coluna}`);
    }
    params.push(c.valor);
    partes.push(`${c.coluna} = $${params.length}${cast}`);
  }
  partes.push("ped_versao = ped_versao + 1");
  const r = await q(
    cx,
    `UPDATE pedidos SET ${partes.join(", ")}
      WHERE ped_pedido = $1 AND ped_industria = $2 AND ped_versao = $3
      RETURNING ped_versao::text AS v`,
    params,
  );
  return r[0] ? Number.parseInt(r[0].v!, 10) : null;
}

/** Colunas de estado que o cabeçalho de `lerCabecalho` não traz. */
export async function lerEstadoExtra(
  cx: Cx,
  pedido: string,
  industria: number,
): Promise<{ situacaoOriginal: string | null; pedIndustria: string | null }> {
  const r = await q(
    cx,
    `SELECT ped_situacao_original, ped_pedindustria FROM pedidos WHERE ped_pedido = $1 AND ped_industria = $2`,
    [pedido, industria],
  );
  return {
    situacaoOriginal: r[0]?.ped_situacao_original ?? null,
    pedIndustria: r[0]?.ped_pedindustria ?? null,
  };
}

/** D-46 (a), RN-34: próximo número do pedido NA INDÚSTRIA (trava a linha de `fornecedores`); `null` = não usa a regra. */
export async function numerarPedidoDaIndustria(
  cx: Cx,
  industria: number,
): Promise<string | null> {
  const r = await q(
    cx,
    `UPDATE fornecedores SET for_seq_pedido = COALESCE(for_seq_pedido, 0) + 1
      WHERE for_codigo = $1 AND for_usa_seq_pedido IS TRUE
      RETURNING for_seq_pedido::text AS n`,
    [industria],
  );
  return r[0]?.n ?? null;
}

/** Notas lançadas para o pedido em `fatura_ped` (D-03: a mudança de situação só AVISA). Chave ESTRITA (pedido, indústria): RN-F3. */
export async function contarNotasDoPedido(
  cx: Cx,
  pedido: string,
  industria: number,
): Promise<number> {
  const r = await q(
    cx,
    `SELECT count(*)::text AS n FROM fatura_ped WHERE fat_pedido = $1 AND fat_industria = $2`,
    [pedido, industria],
  );
  return Number.parseInt(r[0]!.n!, 10);
}

export async function contarItens(
  cx: Cx,
  pedido: string,
  industria: number,
): Promise<number> {
  const r = await q(
    cx,
    `SELECT count(*)::text AS n FROM itens_ped WHERE ite_pedido = $1 AND ite_industria = $2`,
    [pedido, industria],
  );
  return Number.parseInt(r[0]!.n!, 10);
}

/**
 * Estado de transmissão (RN-101) pelo ÚLTIMO evento entre `transmitido` e `reaberto`; o "precisa retransmitir" não é
 * coluna: é este último evento ser `reaberto` (F3, "estado derivado do evento").
 */
export async function estadoTransmissao(
  cx: Cx,
  pedido: string,
  industria: number,
): Promise<{
  estado: "sem_registro" | "transmitido" | "reaberto_precisa_retransmitir";
  ultima: { em: string; canal: string | null; por: string } | null;
  reabertoEm: string | null;
}> {
  const r = await q(
    cx,
    `SELECT e.evt_tipo, to_char(e.evt_quando AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM-DD"T"HH24:MI:SS') AS em,
            e.evt_user_nome AS por, t.trn_canal AS canal
       FROM pedido_evento e LEFT JOIN pedido_transmissao t ON t.trn_evento_id = e.evt_id
      WHERE e.evt_pedido = $1 AND e.evt_industria = $2 AND e.evt_tipo IN ('transmitido', 'reaberto')
      ORDER BY e.evt_id DESC LIMIT 2`,
    [pedido, industria],
  );
  const ultimo = r[0];
  if (!ultimo) {
    return { estado: "sem_registro", ultima: null, reabertoEm: null };
  }
  const envio = ultimo.evt_tipo === "transmitido" ? ultimo : r[1];
  return {
    estado:
      ultimo.evt_tipo === "transmitido"
        ? "transmitido"
        : "reaberto_precisa_retransmitir",
    ultima: envio
      ? { em: envio.em!, canal: envio.canal, por: envio.por! }
      : null,
    reabertoEm: ultimo.evt_tipo === "reaberto" ? ultimo.em : null,
  };
}

/** Detalhe tipado da transmissão (D-04, RN-102), pendurado no evento `transmitido`. */
export async function inserirTransmissao(
  cx: Cx,
  eventoId: number,
  t: {
    canal: string;
    destinatarios: string[] | null;
    observacao: string | null;
    hash: string;
    /** F10e-3: o envio (`pedido_envio`) de onde a transmissão nasceu. Sem ele, o INSERT é o de antes (nenhuma coluna nova). */
    envioId?: string;
  },
): Promise<void> {
  if (t.envioId !== undefined) {
    await cx.query(
      `INSERT INTO pedido_transmissao (trn_evento_id, trn_canal, trn_destinatarios, trn_observacao, trn_hash_conteudo, trn_envio_id)
       VALUES ($1, $2, $3::text[], $4, $5, $6::uuid)`,
      [eventoId, t.canal, t.destinatarios, t.observacao, t.hash, t.envioId],
    );
    return;
  }
  await cx.query(
    `INSERT INTO pedido_transmissao (trn_evento_id, trn_canal, trn_destinatarios, trn_observacao, trn_hash_conteudo)
     VALUES ($1, $2, $3::text[], $4, $5)`,
    [eventoId, t.canal, t.destinatarios, t.observacao, t.hash],
  );
}

/**
 * N-2: a ÚLTIMA transmissão do pedido nasceu de um envio SIMULADO (`env_provedor_id = 'simulado:<modo>'`)? Só o caminho de
 * ESCRITA (editar pedido transmitido, ensaio) chama: a leitura do pedido nunca toca `pedido_envio`.
 */
export async function ultimaTransmissaoSimulada(
  cx: Cx,
  pedido: string,
  industria: number,
): Promise<boolean> {
  const r = await q(
    cx,
    `SELECT 1 AS x
       FROM pedido_evento e
       JOIN pedido_transmissao t ON t.trn_evento_id = e.evt_id
       JOIN pedido_envio v ON v.env_id = t.trn_envio_id
      WHERE e.evt_pedido = $1 AND e.evt_industria = $2 AND e.evt_tipo = 'transmitido'
        AND v.env_provedor_id LIKE 'simulado:%'
        AND e.evt_id = (SELECT max(evt_id) FROM pedido_evento WHERE evt_pedido = $1 AND evt_industria = $2 AND evt_tipo IN ('transmitido', 'reaberto'))`,
    [pedido, industria],
  );
  return r.length > 0;
}

/**
 * F10e-3 (spec §4.3.5): há envio por e-mail EM CURSO (`enviando`, recente) neste pedido? Quem edita recebe 409
 * `ENVIO_EM_ANDAMENTO`. «Recente» = menos de 2 min (o envio dura no máximo ~45 s; mais velho é abandono, tratado como incerto).
 */
export async function envioEmCurso(
  cx: Cx,
  pedido: string,
  industria: number,
): Promise<boolean> {
  const r = await q(
    cx,
    `SELECT 1 AS x FROM pedido_envio
      WHERE env_pedido = $1 AND env_industria = $2 AND env_estado = 'enviando'
        AND env_criado_em > now() - interval '2 minutes'`,
    [pedido, industria],
  );
  return r.length > 0;
}

/**
 * Hash (SHA-256, hex) do conteúdo de dinheiro enviado: cabeçalho comercial + itens, em ordem de lançamento (RN-102).
 * Só impressão digital; nenhuma conta com dinheiro. Valores como `numeric` (o `double` do clone sai estável).
 */
export async function hashDoConteudo(
  cx: Cx,
  pedido: string,
  industria: number,
): Promise<string> {
  const r = await q(
    cx,
    `SELECT encode(sha256(convert_to(jsonb_build_object(
              'cabecalho', (SELECT jsonb_build_array(ped_cliente, ped_tabela, ped_pri::numeric, ped_seg::numeric, ped_ter::numeric,
                                     ped_qua::numeric, ped_qui::numeric, ped_sex::numeric, ped_set::numeric, ped_oit::numeric,
                                     ped_nov::numeric, ped_condpag, ped_tipofrete, ped_transp, ped_oc, ped_comprador,
                                     ped_totliq::numeric, ped_totbruto::numeric, ped_totalipi::numeric)
                              FROM pedidos WHERE ped_pedido = $1 AND ped_industria = $2),
              'itens', (SELECT COALESCE(jsonb_agg(jsonb_build_array(ite_produto, ite_embuch, ite_quant::numeric, ite_puni::numeric,
                                     ite_puniliq::numeric, ite_totbruto::numeric, ite_totliquido::numeric,
                                     ite_des1::numeric, ite_des2::numeric, ite_des3::numeric, ite_des4::numeric, ite_des5::numeric,
                                     ite_des6::numeric, ite_des7::numeric, ite_des8::numeric, ite_des9::numeric, ite_des10::numeric,
                                     ite_des11::numeric, ite_ipi::numeric, ite_st::numeric, ite_valcomipi::numeric, ite_valcomst::numeric)
                                     ORDER BY ite_lancto), '[]'::jsonb)
                          FROM itens_ped WHERE ite_pedido = $1 AND ite_industria = $2)
            )::text, 'UTF8')), 'hex') AS h`,
    [pedido, industria],
  );
  return r[0]!.h!;
}

/** Preços de tabela VIGENTES dos produtos do pedido, para o aviso `TABELA_MUDOU` (R-19). Só leitura de texto. */
export async function precosDaTabelaDosItens(
  cx: Cx,
  pedido: string,
  industria: number,
  tabela: string,
): Promise<
  {
    produto: string;
    puni: string | null;
    precos: (string | null)[]; // bruto, promo, especial da linha vigente
    /** Camada do preço gravado no item (B, E, P, PC, M, L). */
    camada: string;
    temLinha: boolean;
    /** Sem linha ATIVA, mas existe linha INATIVA do produto nesta tabela (I-2). */
    temLinhaInativa: boolean;
  }[]
> {
  const r = await q(
    cx,
    `SELECT i.ite_produto AS produto, i.ite_puni::numeric::text AS puni,
            (t.itab_idprod IS NOT NULL)::text AS tem_linha,
            EXISTS (SELECT 1 FROM cad_tabelaspre y
                     WHERE y.itab_idprod = i.ite_idproduto AND y.itab_idindustria = i.ite_industria
                       AND TRIM(y.itab_tabela) = TRIM($3))::text AS tem_qualquer,
            i.ite_camada_preco AS camada,
            t.itab_precobruto::numeric::text AS bruto, t.itab_precopromo::numeric::text AS promo,
            t.itab_precoespecial::numeric::text AS especial
       FROM itens_ped i
       LEFT JOIN LATERAL (
              SELECT * FROM cad_tabelaspre x
               WHERE x.itab_idprod = i.ite_idproduto AND x.itab_idindustria = i.ite_industria
                 AND TRIM(x.itab_tabela) = TRIM($3) AND COALESCE(x.itab_status, true) = true
               ORDER BY x.itab_datatabela DESC NULLS LAST LIMIT 1) t ON true
      WHERE i.ite_pedido = $1 AND i.ite_industria = $2
      ORDER BY i.ite_lancto`,
    [pedido, industria, tabela],
  );
  return r.map((l) => ({
    produto: l.produto!,
    puni: l.puni,
    precos: [l.bruto, l.promo, l.especial],
    camada: l.camada ?? "L",
    temLinha: l.tem_linha === "true",
    temLinhaInativa: l.tem_linha !== "true" && l.tem_qualquer === "true",
  }));
}

/** Itens do pedido de origem na forma que `duplicar` copia (RN-64): tudo o que o preço gravado precisa, em texto. */
export async function lerItensParaCopia(
  cx: Cx,
  pedido: string,
  industria: number,
): Promise<Linha[]> {
  return q(
    cx,
    `SELECT ite_lancto::text AS lancto, ite_seq::text AS seq, ite_idproduto::text AS proid, ite_produto, ite_nomeprod, ite_embuch,
            ite_grupo::text AS grupo, ite_codigonormalizado AS cod_norm,
            ite_quant::numeric::text AS quant, ite_puni::numeric::text AS puni, ite_puniliq::numeric::text AS puniliq,
            ite_totbruto::numeric::text AS totbruto, ite_totliquido::numeric::text AS totliquido,
            ite_des1::numeric::text AS d1, ite_des2::numeric::text AS d2, ite_des3::numeric::text AS d3,
            ite_des4::numeric::text AS d4, ite_des5::numeric::text AS d5, ite_des6::numeric::text AS d6,
            ite_des7::numeric::text AS d7, ite_des8::numeric::text AS d8, ite_des9::numeric::text AS d9,
            ite_des10::numeric::text AS d10, ite_des11::numeric::text AS d11,
            ite_ipi::numeric::text AS ipi, ite_st::numeric::text AS st,
            ite_valcomipi::numeric::text AS valcomipi, ite_valcomst::numeric::text AS valcomst,
            ite_promocao, ite_descontos, ite_camada_preco, ite_motivo_preco,
            ite_desc_promo_cliente::numeric::text AS desc_promo, ite_editado_mao::text AS editado_mao,
            ite_forcado_descontos::text AS forcado, ite_forcado_multiplo::text AS forcado_multiplo
       FROM itens_ped WHERE ite_pedido = $1 AND ite_industria = $2 ORDER BY ite_seq, ite_lancto`,
    [pedido, industria],
  );
}

/* ============================ idempotência (RN-55, F7) ============================ */

/** Trava a chave (schema + usuário + chave) até o fim da transação: dois envios simultâneos se serializam. */
export async function travarChaveDeEnvio(
  cx: Cx,
  userId: number,
  chave: string,
): Promise<void> {
  await cx.query(
    `SELECT pg_advisory_xact_lock(hashtextextended(current_schema() || ':' || $1::text || ':' || $2::text, 0))`,
    [userId, chave],
  );
}

export async function lerChaveDeEnvio(
  cx: Cx,
  userId: number,
  chave: string,
): Promise<{ hash: string; resposta: string } | null> {
  const r = await q(
    cx,
    `SELECT idm_hash_corpo::text AS hash, idm_resposta::text AS resposta
       FROM pedido_idempotencia WHERE idm_user_id = $1 AND idm_chave = $2`,
    [userId, chave],
  );
  return r[0] ? { hash: r[0].hash!, resposta: r[0].resposta! } : null;
}

export async function gravarChaveDeEnvio(
  cx: Cx,
  userId: number,
  chave: string,
  hash: string,
  status: number,
  resposta: unknown,
  location: string,
  etag: string,
): Promise<void> {
  await cx.query(
    `INSERT INTO pedido_idempotencia
       (idm_user_id, idm_chave, idm_hash_corpo, idm_http_status, idm_resposta, idm_location, idm_etag)
     VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7)`,
    [userId, chave, hash, status, JSON.stringify(resposta), location, etag],
  );
}

/* ============================ defaults do cabeçalho (RN-07, F7) ============================ */

/** Defaults de cabeçalho do V1 (regras 3.5): `cli_ind` do cliente x industria; frete so se C/F, senao o padrao do usuario. */
/**
 * Tipo de frete gravado no vínculo cliente×indústria → `C`/`F`. O V1 grava `C`/`F`; a ficha do V2 chegou a gravar
 * `CIF`/`FOB` (e variantes `CIF+IPI…`): lidos como sinônimos. Qualquer outra coisa = `null` (cai no frete do usuário).
 */
export function freteNormalizado(
  v: string | null | undefined,
): "C" | "F" | null {
  const t = (v ?? "").trim().toUpperCase();
  if (t === "C" || t.startsWith("CIF")) return "C";
  if (t === "F" || t.startsWith("FOB")) return "F";
  return null;
}

export async function defaultsDoCabecalho(
  cx: Cx,
  cliente: number,
  industria: number,
  userId: number,
): Promise<{
  ped_tabela: string | null;
  ped_condpag: string | null;
  ped_tipofrete: "C" | "F";
  ped_transp: number | null;
  ped_obs: string | null;
  ped_comprador: string | null;
  ped_emailcomp: string | null;
  ped_cliind: string | null;
}> {
  const r = await q(
    cx,
    `SELECT NULLIF(TRIM(cli_tabela), '') AS tabela, NULLIF(TRIM(cli_prazopg), '') AS prazo,
            UPPER(TRIM(cli_frete)) AS frete, cli_transportadora::text AS transp,
            NULLIF(TRIM(cli_obsparticular), '') AS obs, NULLIF(TRIM(cli_comprador), '') AS comprador,
            NULLIF(TRIM(cli_emailcomprador), '') AS email, NULLIF(TRIM(cli_codcliind), '') AS cliind
       FROM cli_ind WHERE cli_codigo = $1 AND cli_forcodigo = $2 ORDER BY cli_lancamento LIMIT 1`,
    [cliente, industria],
  );
  const p = await q(
    cx,
    `SELECT UPPER(TRIM(par_tipofretepadrao)) AS f FROM parametros WHERE par_usuario = $1 ORDER BY par_id LIMIT 1`,
    [userId],
  );
  const doCli = r[0]?.frete;
  const doUsuario = p[0]?.f;
  const frete: "C" | "F" =
    freteNormalizado(doCli) ?? freteNormalizado(doUsuario) ?? "C";
  return {
    ped_tabela: r[0]?.tabela ?? null,
    ped_condpag: r[0]?.prazo ?? null,
    ped_tipofrete: frete,
    ped_transp: r[0]?.transp ? Number.parseInt(r[0].transp, 10) : null,
    ped_obs: r[0]?.obs ?? null,
    ped_comprador: r[0]?.comprador ?? null,
    ped_emailcomp: r[0]?.email ?? null,
    ped_cliind: r[0]?.cliind ?? null,
  };
}

/**
 * F7 rev. 6/8 (decisão do Hamilton sobre a D-38 b): lê os itens GRAVADOS do pedido e diz se o cabeçalho DIVERGE da soma deles em
 * LÍQUIDO ou BRUTO (tolerância de meio centavo). O IPI NUNCA entra na medida (rev. 8: dois sentidos no legado, R5/D-18; segue pela
 * variação, AC-84). `brutoEfetivo` por item: `ite_totbruto` NULL vale arred2(`ite_puni`) × quantidade (a base da remoção,
 * `variacaoDeRemocao`, RN-72). Só lê; a aritmética do cabeçalho novo é do motor.
 */
export async function leituraDoLegado(
  cx: Cx,
  pedido: string,
  industria: number,
): Promise<{
  diverge: boolean;
  brutoEfetivoPorLancto: Map<number, string>;
}> {
  const r = await q(
    cx,
    `WITH s AS (
       SELECT COALESCE(SUM(ite_totliquido::numeric), 0) AS liq,
              COALESCE(SUM(COALESCE(ite_totbruto::numeric, ROUND(ite_puni::numeric, 2) * ite_quant::numeric)), 0) AS bruto
         FROM itens_ped WHERE ite_pedido = $1 AND ite_industria = $2)
     SELECT (abs(COALESCE(p.ped_totliq, 0)::numeric - s.liq) >= 0.005
             OR abs(COALESCE(p.ped_totbruto, 0)::numeric - s.bruto) >= 0.005)::text AS diverge
       FROM pedidos p, s WHERE p.ped_pedido = $1 AND p.ped_industria = $2`,
    [pedido, industria],
  );
  const itens = await q(
    cx,
    `SELECT ite_lancto::text AS lancto,
            COALESCE(ite_totbruto::numeric, ROUND(ite_puni::numeric, 2) * ite_quant::numeric)::text AS bruto
       FROM itens_ped WHERE ite_pedido = $1 AND ite_industria = $2`,
    [pedido, industria],
  );
  return {
    diverge: r[0]!.diverge === "true",
    brutoEfetivoPorLancto: new Map(
      itens.map((l) => [Number.parseInt(l.lancto!, 10), l.bruto ?? "0"]),
    ),
  };
}

/* ============================ faturamento (F10b) ============================ */

/** O que o BANCO calcula (`fn_pedido_faturamento`): centavos inteiros como texto. O 95% existe só lá; aqui só se LÊ. */
export interface FaturamentoDoBanco {
  notas: number;
  somaCent: string;
  totliqCent: string;
  saldoCent: string;
  excessoCent: string;
  atingeLimiar: boolean;
  notasAnomalas: number;
}

/**
 * A conta do faturamento, feita pelo banco (RN-F6, spec §2.5): líquido do pedido e Σ das notas em centavos, linha a
 * linha, só da chave `(pedido, indústria)`. `null` = pedido inexistente (a função não devolve linha).
 */
export async function faturamentoDoBanco(
  cx: Cx,
  pedido: string,
  industria: number,
): Promise<FaturamentoDoBanco | null> {
  const r = await q(
    cx,
    `SELECT notas::text AS notas, soma_cent::text AS soma, totliq_cent::text AS liq, saldo_cent::text AS saldo,
            excesso_cent::text AS excesso, atinge_limiar::text AS atinge, notas_anomalas::text AS anomalas
       FROM fn_pedido_faturamento(current_schema()::text, $1, $2)`,
    [pedido, industria],
  );
  const l = r[0];
  if (!l) return null;
  return {
    notas: Number.parseInt(l.notas!, 10),
    somaCent: l.soma!,
    totliqCent: l.liq!,
    saldoCent: l.saldo!,
    excessoCent: l.excesso!,
    atingeLimiar: l.atinge === "true",
    notasAnomalas: Number.parseInt(l.anomalas!, 10),
  };
}

/** Reserva o número da nota (`fat_lancto`) ANTES do evento (ordem da spec §2.8): a nota entra com este número. */
export async function reservarNumeroDeNota(cx: Cx): Promise<number> {
  const r = await q(
    cx,
    `SELECT nextval(pg_get_serial_sequence(format('%I.fatura_ped', current_schema()), 'fat_lancto'))::text AS n`,
  );
  return Number.parseInt(r[0]!.n!, 10);
}

export interface NotaParaGravar {
  lancto: number;
  pedido: string;
  industria: number;
  /** ISO `YYYY-MM-DD`. */
  data: string;
  /** Texto decimal com no máximo 2 casas (o banco confere por CHECK). */
  valor: string;
  nf: string;
  obs: string | null;
  origem: "janela" | "importacao" | "iris";
}

/**
 * INSERT da nota. Os percentuais ficam de fora DE PROPÓSITO (NULL por omissão: o V2 não calcula, D-CV-01); o CHECK
 * `ck_fatura_ped_v2_forma` exige isso para nota que não é do V1.
 */
export async function inserirNota(cx: Cx, n: NotaParaGravar): Promise<void> {
  await cx.query(
    `INSERT INTO fatura_ped (fat_lancto, fat_pedido, fat_industria, fat_datafat, fat_valorfat, fat_nf, fat_obs, fat_origem)
     VALUES ($1, $2, $3, $4::date, $5::numeric, $6, $7, $8)`,
    [n.lancto, n.pedido, n.industria, n.data, n.valor, n.nf, n.obs, n.origem],
  );
}

/** RN-F9: já existe nota IDÊNTICA (pedido, indústria, NF sem caixa/espaços, data e valor em centavos), inclusive do histórico? */
export async function notaDuplicada(
  cx: Cx,
  pedido: string,
  industria: number,
  nf: string,
  data: string,
  valor: string,
): Promise<{ data: string | null; valor: string } | null> {
  const r = await q(
    cx,
    `SELECT to_char(fat_datafat, 'YYYY-MM-DD') AS data, round(fat_valorfat::numeric, 2)::text AS valor
       FROM fatura_ped
      WHERE fat_pedido = $1 AND fat_industria = $2 AND upper(btrim(fat_nf)) = upper(btrim($3::text))
        AND fat_datafat IS NOT DISTINCT FROM $4::date
        AND fat_valorfat BETWEEN -9999999999999.99 AND 9999999999999.99
        AND round(fat_valorfat::numeric, 2) = round($5::numeric, 2)
      ORDER BY fat_lancto LIMIT 1`,
    [pedido, industria, nf, data, valor],
  );
  return r[0] ? { data: r[0].data, valor: r[0].valor! } : null;
}

export interface NotaLida {
  lancto: number;
  nf: string | null;
  data: string | null;
  valor: string | null;
  obs: string | null;
  origem: string;
}

/** A nota `(pedido, indústria, lancto)` TRAVADA para excluir (o `fat_lancto` sozinho se repete na produção). */
export async function lerNotaTravada(
  cx: Cx,
  pedido: string,
  industria: number,
  lancto: number,
): Promise<NotaLida | null> {
  const r = await q(
    cx,
    `SELECT fat_lancto::text AS lancto, fat_nf AS nf, to_char(fat_datafat, 'YYYY-MM-DD') AS data,
            CASE WHEN fat_valorfat BETWEEN -9999999999999.99 AND 9999999999999.99 THEN round(fat_valorfat::numeric, 2)::text END AS valor,
            fat_obs AS obs, fat_origem AS origem
       FROM fatura_ped WHERE fat_pedido = $1 AND fat_industria = $2 AND fat_lancto = $3 FOR UPDATE`,
    [pedido, industria, lancto],
  );
  const l = r[0];
  return l
    ? {
        lancto: Number.parseInt(l.lancto!, 10),
        nf: l.nf,
        data: l.data,
        valor: l.valor,
        obs: l.obs,
        origem: l.origem!,
      }
    : null;
}

/** DELETE físico da nota (a trilha é a foto no `diff` do evento, RN-F12). Devolve se apagou. */
export async function apagarNota(
  cx: Cx,
  pedido: string,
  industria: number,
  lancto: number,
): Promise<boolean> {
  const r = await cx.query(
    `DELETE FROM fatura_ped WHERE fat_pedido = $1 AND fat_industria = $2 AND fat_lancto = $3`,
    [pedido, industria, lancto],
  );
  return (r.rowCount ?? 0) > 0;
}

/* ===================== editar nota e saldo encerrado (raspa R3b) ===================== */

/** Editar nota (V1 `PUT /billing/:pedido/:lancto`): só os campos informados; dinheiro como texto decimal (o banco confere). */
export async function atualizarNota(
  cx: Cx,
  pedido: string,
  industria: number,
  lancto: number,
  n: { nf: string; data: string; valor: string; obs: string | null },
): Promise<boolean> {
  const r = await cx.query(
    `UPDATE fatura_ped SET fat_nf = $4, fat_datafat = $5::date, fat_valorfat = $6::numeric, fat_obs = $7
      WHERE fat_pedido = $1 AND fat_industria = $2 AND fat_lancto = $3`,
    [pedido, industria, lancto, n.nf, n.data, n.valor, n.obs],
  );
  return (r.rowCount ?? 0) > 0;
}

/** RN-F9 na edição: outra nota (≠ `lancto`) IDÊNTICA já lançada? Mesma regra de `notaDuplicada`. */
export async function outraNotaIdentica(
  cx: Cx,
  pedido: string,
  industria: number,
  lancto: number,
  nf: string,
  data: string,
  valor: string,
): Promise<{ data: string | null; valor: string } | null> {
  const r = await q(
    cx,
    `SELECT to_char(fat_datafat, 'YYYY-MM-DD') AS data, round(fat_valorfat::numeric, 2)::text AS valor
       FROM fatura_ped
      WHERE fat_pedido = $1 AND fat_industria = $2 AND fat_lancto <> $3 AND upper(btrim(fat_nf)) = upper(btrim($4::text))
        AND fat_datafat IS NOT DISTINCT FROM $5::date
        AND fat_valorfat BETWEEN -9999999999999.99 AND 9999999999999.99
        AND round(fat_valorfat::numeric, 2) = round($6::numeric, 2)
      ORDER BY fat_lancto LIMIT 1`,
    [pedido, industria, lancto, nf, data, valor],
  );
  return r[0] ? { data: r[0].data, valor: r[0].valor! } : null;
}

/** O ambiente tem a tabela do saldo encerrado (forma da 118 do V1)? Sem ela, o V2 só não oferece encerrar/reabrir. */
export async function temSaldoEncerrado(cx: Cx): Promise<boolean> {
  const r = await q(
    cx,
    `SELECT (to_regclass('pedido_saldo_encerrado') IS NOT NULL)::text AS ok`,
  );
  return r[0]?.ok === "true";
}

export interface SaldoEncerradoLido {
  id: number;
  motivo: string;
  observacao: string | null;
  /** foto do saldo ao encerrar (texto decimal; `null` = não registrada) */
  saldo: string | null;
  por: string | null;
  em: string;
}

/** O encerramento ATIVO do pedido × indústria (no máximo um: índice único parcial), ou `null`. Exige a tabela. */
export async function saldoEncerradoAtivo(
  cx: Cx,
  pedido: string,
  industria: number,
): Promise<SaldoEncerradoLido | null> {
  const r = await q(
    cx,
    `SELECT id::text AS id, motivo, observacao, saldo_valor::text AS saldo, encerrado_por_nome AS por,
            to_char(encerrado_em AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM-DD"T"HH24:MI:SS') AS em
       FROM pedido_saldo_encerrado
      WHERE ped_pedido = $1 AND ped_industria = $2 AND reaberto_em IS NULL
      LIMIT 1`,
    [pedido.trim(), industria],
  );
  const l = r[0];
  return l
    ? {
        id: Number.parseInt(l.id!, 10),
        motivo: l.motivo!,
        observacao: l.observacao,
        saldo: l.saldo,
        por: l.por,
        em: l.em!,
      }
    : null;
}

/** Encerra o saldo (INSERT). `null` = já havia um ativo (o índice único parcial recusou: 23505). */
export async function inserirSaldoEncerrado(
  cx: Cx,
  e: {
    pedido: string;
    industria: number;
    motivo: string;
    observacao: string | null;
    saldo: string;
    userId: number;
    nome: string | null;
  },
): Promise<number | null> {
  const r = await q(
    cx,
    `INSERT INTO pedido_saldo_encerrado
            (ped_pedido, ped_industria, motivo, observacao, saldo_valor, encerrado_por, encerrado_por_nome)
     VALUES ($1, $2, $3, $4, $5::numeric, $6, $7)
     ON CONFLICT (ped_pedido, ped_industria) WHERE reaberto_em IS NULL DO NOTHING
     RETURNING id::text AS id`,
    [
      e.pedido.trim(),
      e.industria,
      e.motivo,
      e.observacao,
      e.saldo,
      e.userId,
      e.nome?.slice(0, 160) ?? null,
    ],
  );
  return r[0] ? Number.parseInt(r[0].id!, 10) : null;
}

/** Reabre o encerramento ativo (marca `reaberto_*`; nada se apaga). `id` restringe a ESSE encerramento. */
export async function reabrirSaldoEncerrado(
  cx: Cx,
  pedido: string,
  industria: number,
  quem: { userId: number; nome: string | null },
  id?: number,
): Promise<boolean> {
  const r = await cx.query(
    `UPDATE pedido_saldo_encerrado
        SET reaberto_em = now(), reaberto_por = $3, reaberto_por_nome = $4
      WHERE ped_pedido = $1 AND ped_industria = $2 AND reaberto_em IS NULL
        AND ($5::int IS NULL OR id = $5::int)`,
    [
      pedido.trim(),
      industria,
      quem.userId,
      quem.nome?.slice(0, 160) ?? null,
      id ?? null,
    ],
  );
  return (r.rowCount ?? 0) > 0;
}

/** O encerramento que o «último faturamento» criou junto do `F` atual (lido do evento que levou a `F`), ou `null`. */
export async function encerramentoDoUltimoFaturamento(
  cx: Cx,
  pedido: string,
  industria: number,
): Promise<number | null> {
  const r = await q(
    cx,
    `SELECT evt_diff ->> 'saldo_encerrado_id' AS id
       FROM pedido_evento
      WHERE evt_pedido = $1 AND evt_industria = $2 AND evt_tipo = 'situacao' AND evt_situacao_para = 'F'
      ORDER BY evt_id DESC LIMIT 1`,
    [pedido, industria],
  );
  const id = r[0]?.id;
  return id && /^\d{1,9}$/.test(id) ? Number.parseInt(id, 10) : null;
}

/**
 * RN-F12 / P1 / I1: o `F` atual veio da regra das notas? O ÚLTIMO evento `situacao` que levou o pedido a `F` tem
 * `diff.operacao = 'faturamento'`. Devolve a situação ANTERIOR a esse `F` (`evt_situacao_de`: `P` ou `L`), lida do
 * evento, nunca por palpite. `null` = o `F` é manual, legado ou sem evento (não volta). `""` = veio das notas, mas a
 * situação anterior não é determinável (cai em `P`, com aviso).
 */
export async function fVeioDasNotas(
  cx: Cx,
  pedido: string,
  industria: number,
): Promise<string | null> {
  const r = await q(
    cx,
    `SELECT (evt_diff ->> 'operacao' = 'faturamento')::text AS regra, btrim(evt_situacao_de) AS de
       FROM pedido_evento
      WHERE evt_pedido = $1 AND evt_industria = $2 AND evt_tipo = 'situacao' AND evt_situacao_para = 'F'
      ORDER BY evt_id DESC LIMIT 1`,
    [pedido, industria],
  );
  if (r[0]?.regra !== "true") return null;
  const de = r[0]?.de ?? "";
  return de === "P" || de === "L" ? de : "";
}

/** Notas da chave `(pedido, indústria)` e, quando a nota nasceu pelo V2, quem a lançou e quando (evento `nota_fiscal`). */
export async function listarNotas(
  cx: Cx,
  pedido: string,
  industria: number,
): Promise<
  {
    lancto: number;
    nf: string | null;
    data: string | null;
    valor: string | null;
    obs: string | null;
    origem: string;
    por: string | null;
    em: string | null;
  }[]
> {
  const r = await q(
    cx,
    `SELECT f.fat_lancto::text AS lancto, f.fat_nf AS nf, to_char(f.fat_datafat, 'YYYY-MM-DD') AS data,
            CASE WHEN f.fat_valorfat BETWEEN -9999999999999.99 AND 9999999999999.99 THEN round(f.fat_valorfat::numeric, 2)::text END AS valor,
            f.fat_obs AS obs, f.fat_origem AS origem, e.evt_user_nome AS por,
            to_char(e.evt_quando AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM-DD"T"HH24:MI:SS') AS em
       FROM fatura_ped f
       LEFT JOIN LATERAL (SELECT evt_user_nome, evt_quando FROM pedido_evento x
                           WHERE x.evt_pedido = f.fat_pedido AND x.evt_industria = f.fat_industria AND x.evt_tipo = 'nota_fiscal'
                             AND x.evt_diff ->> 'acao' = 'lancada' AND x.evt_diff ->> 'fat_lancto' = f.fat_lancto::text
                           ORDER BY x.evt_id DESC LIMIT 1) e ON f.fat_origem <> 'v1'
      WHERE f.fat_pedido = $1 AND f.fat_industria = $2
      ORDER BY f.fat_datafat NULLS LAST, f.fat_lancto`,
    [pedido, industria],
  );
  return r.map((l) => ({
    lancto: Number.parseInt(l.lancto!, 10),
    nf: l.nf,
    data: l.data,
    valor: l.valor,
    obs: l.obs,
    origem: l.origem!,
    por: l.por,
    em: l.em,
  }));
}

/** Notas SEM indústria (marca e mostra, nunca descarta): fora da soma. A coluna é NOT NULL hoje; o contador protege o dia em que deixar de ser. */
export async function contarNotasSemIndustria(
  cx: Cx,
  pedido: string,
): Promise<number> {
  const r = await q(
    cx,
    `SELECT count(*)::text AS n FROM fatura_ped WHERE fat_pedido = $1 AND fat_industria IS NULL`,
    [pedido],
  );
  return Number.parseInt(r[0]!.n!, 10);
}

/* ======================= histórico de compras (cliente × indústria) ======================= */

export interface CompraDoProduto {
  codigo: string;
  nome: string | null;
  /** o produto ainda existe no cadastro DESTA indústria (senão o REP não consegue pô-lo no pedido) */
  disponivel: boolean;
  vezes: number;
  primeira: string;
  ultima: string;
  ultimoPedido: string;
  quantidadeUltima: string;
  quantidadeTotal: string;
  precoUltimo: string | null;
}

/**
 * O que o cliente já COMPRAVA desta indústria, uma linha por produto. Só venda concretizada (`p.ped_situacao IN ('P','F')`,
 * `shared/situacaoPedido.ts`) e só pedido COM itens (o INNER JOIN com `itens_ped` é exatamente a lei «pedido sem itens não
 * conta», `shared/pedidoComItens.ts`). `autoria` é a cláusula de escopo do operador (`pedidoAutoriaClause`, começa por ` AND `,
 * já com os parâmetros em `params`, que começam em $1 = cliente, $2 = indústria). Dinheiro e quantidade em TEXTO decimal.
 */
export async function comprasDoClienteNaIndustria(
  cx: Cx,
  params: unknown[],
  autoria: string,
  limite: number,
): Promise<{ linhas: CompraDoProduto[]; truncado: boolean }> {
  const r = await q(
    cx,
    `WITH v AS (
       SELECT TRIM(i.ite_produto) AS codigo, p.ped_data, p.ped_pedido,
              i.ite_quant::numeric AS qtd, i.ite_puniliq::numeric AS liq, NULLIF(TRIM(i.ite_nomeprod), '') AS nome
         FROM pedidos p
         JOIN itens_ped i ON i.ite_pedido = p.ped_pedido AND i.ite_industria = p.ped_industria
        WHERE p.ped_cliente = $1 AND p.ped_industria = $2 AND p.ped_situacao IN ('P','F')
          AND p.ped_data >= DATE '1990-01-01' AND p.ped_data <= CURRENT_DATE${autoria}),
     ult AS (
       SELECT DISTINCT ON (codigo) codigo, ped_pedido, qtd, liq, nome FROM v ORDER BY codigo, ped_data DESC, ped_pedido DESC),
     agg AS (
       SELECT codigo, count(DISTINCT ped_pedido) AS vezes, min(ped_data) AS primeira, max(ped_data) AS ultima, sum(qtd) AS total
         FROM v GROUP BY codigo)
     SELECT a.codigo, COALESCE(c.pro_nome, u.nome) AS nome, (c.pro_id IS NOT NULL)::text AS disponivel,
            a.vezes::text AS vezes, to_char(a.primeira, 'YYYY-MM-DD') AS primeira, to_char(a.ultima, 'YYYY-MM-DD') AS ultima,
            u.ped_pedido AS ultimo_pedido, u.qtd::text AS qtd_ultima, a.total::text AS qtd_total,
            round(u.liq, 2)::text AS preco_ultimo
       FROM agg a
       JOIN ult u ON u.codigo = a.codigo
       LEFT JOIN LATERAL (SELECT pro_id, pro_nome FROM cad_prod
                           WHERE pro_industria = $2 AND TRIM(pro_codprod) = a.codigo ORDER BY pro_id LIMIT 1) c ON true
      ORDER BY a.ultima DESC, a.vezes DESC, a.codigo
      LIMIT ${Math.trunc(limite) + 1}`,
    params,
  );
  const linhas = r.slice(0, limite).map((l): CompraDoProduto => ({
    codigo: l.codigo!,
    nome: l.nome,
    disponivel: l.disponivel === "true",
    vezes: Number.parseInt(l.vezes!, 10),
    primeira: l.primeira!,
    ultima: l.ultima!,
    ultimoPedido: l.ultimo_pedido!,
    quantidadeUltima: l.qtd_ultima!,
    quantidadeTotal: l.qtd_total!,
    precoUltimo: l.preco_ultimo,
  }));
  return { linhas, truncado: r.length > limite };
}

/**
 * «Expandir mix» (Onda 2, 2.4): o que a CARTEIRA compra desta indústria, por produto. `venId` = a carteira de quem pede
 * (`null` = livre). Conta clientes ATIVOS (`cli_tipopes`; filtro de ativos em análise de «agir agora»), EXCETO o próprio
 * cliente, que tenham venda P/F COM itens. `base` = quantos clientes ativos compraram algo desta indústria (o denominador
 * do «X%»). Histórico de dinheiro não é filtrado aqui: o filtro é de QUEM entra na contagem, não de venda apagada.
 */
export async function mixDaCarteira(
  cx: Cx,
  cliente: number,
  industria: number,
  venId: number | null,
): Promise<{ base: number; linhas: { codigo: string; clientes: number }[] }> {
  const r = await q(
    cx,
    `WITH k AS (
       SELECT c.cli_codigo FROM clientes c
        WHERE COALESCE(c.cli_tipopes, 'A') = 'A' AND c.cli_codigo <> $1
          AND ($3::int IS NULL OR c.cli_vendedor = $3::int)),
     v AS (
       SELECT DISTINCT p.ped_cliente AS cli, TRIM(i.ite_produto) AS codigo
         FROM pedidos p
         JOIN itens_ped i ON i.ite_pedido = p.ped_pedido AND i.ite_industria = p.ped_industria
        WHERE p.ped_industria = $2 AND p.ped_situacao IN ('P','F')
          AND p.ped_data >= DATE '1990-01-01' AND p.ped_data <= CURRENT_DATE
          AND p.ped_cliente IN (SELECT cli_codigo FROM k))
     SELECT codigo, count(*)::text AS clientes, (SELECT count(DISTINCT cli) FROM v)::text AS base
       FROM v WHERE codigo <> '' GROUP BY codigo ORDER BY count(*) DESC, codigo`,
    [cliente, industria, venId],
  );
  return {
    base: r[0] ? Number.parseInt(r[0].base!, 10) : 0,
    linhas: r.map((l) => ({
      codigo: l.codigo!,
      clientes: Number.parseInt(l.clientes!, 10),
    })),
  };
}

/** Tudo o que o cliente já comprou desta indústria (P/F com itens, de QUALQUER autor): o que o mix não pode sugerir. */
export async function codigosJaComprados(
  cx: Cx,
  cliente: number,
  industria: number,
): Promise<string[]> {
  const r = await q(
    cx,
    `SELECT DISTINCT TRIM(i.ite_produto) AS codigo
       FROM pedidos p
       JOIN itens_ped i ON i.ite_pedido = p.ped_pedido AND i.ite_industria = p.ped_industria
      WHERE p.ped_cliente = $1 AND p.ped_industria = $2 AND p.ped_situacao IN ('P','F')`,
    [cliente, industria],
  );
  return r.map((l) => l.codigo!);
}

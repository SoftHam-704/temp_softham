/**
 * SQL da API de integração `/api/v1` — só LEITURA, só o que o contrato permite (ver `integracao.util.ts`).
 *
 * Toda consulta devolve `versao` = md5 do JSON dos campos expostos (`to_jsonb` ordena as chaves: estável): é como o
 * consumidor descobre o que mudou, já que o RepOne não tem data de alteração confiável. Paginação por CHAVE (keyset): o
 * consumidor passa o último valor da chave, nunca um deslocamento. Pede-se `limit + 1` para saber se há mais.
 *
 * Regras da casa: venda = situação P e F, valor = soma dos ITENS (`ite_totliquido`); COTAÇÃO nunca sai; pedido EXCLUÍDO
 * (situação 'E') sai só como LÁPIDE (número, indústria, situação — nunca valor nem itens); situações ainda não
 * classificadas (B, X…) não saem. Join do pedido com os itens por (pedido, indústria), sem TRIM. Nenhum campo de senha,
 * comissão ou financeiro é selecionado em lugar nenhum.
 */
const COM_VERSAO = (interno: string) =>
  `SELECT t.*, md5(to_jsonb(t)::text) AS versao FROM (${interno}) t`;

/** $1 = último for_codigo (0 no início) · $2 = limit + 1 */
export const SQL_INDUSTRIAS = COM_VERSAO(`
  SELECT f.for_codigo::int AS id, btrim(f.for_nome) AS nome, NULLIF(btrim(f.for_nomered), '') AS nome_reduzido,
         NULLIF(regexp_replace(coalesce(f.for_cgc, ''), '[^0-9]', '', 'g'), '') AS cnpj,
         (coalesce(f.for_tipo2, '') <> 'I') AS ativo,
         NULLIF(btrim(f.for_cidade), '') AS cidade, NULLIF(btrim(f.for_uf), '') AS uf,
         NULLIF(btrim(f.for_email), '') AS email, NULLIF(btrim(f.for_fone), '') AS telefone
    FROM fornecedores f WHERE f.for_codigo > $1::int ORDER BY f.for_codigo LIMIT $2::int`);

/** $1 = último pro_id · $2 = limit + 1 · $3 = indústria (NULL = todas)
 *  `status_cadastro` é o pro_status CRU: no laboratório 100% dos "inativos" são FALSOS (o import de tabela de preço marca
 *  "suspensão" como inativo) — por isso NÃO se chama `ativo`. */
export const SQL_PRODUTOS = COM_VERSAO(`
  SELECT p.pro_id::int AS id, p.pro_industria::int AS industria_id, btrim(p.pro_codprod) AS codigo,
         NULLIF(btrim(p.pro_codigooriginal::text), '') AS codigo_original, btrim(p.pro_nome) AS nome,
         p.pro_grupo::int AS grupo_id, NULLIF(btrim(p.pro_aplicacao::text), '') AS aplicacao,
         NULLIF(btrim(p.pro_ncm::text), '') AS ncm, NULLIF(btrim(p.pro_embalagem::text), '') AS embalagem,
         NULLIF(btrim(p.pro_codbarras::text), '') AS codigo_barras, p.pro_status AS status_cadastro
    FROM cad_prod p
   WHERE p.pro_id > $1::int AND ($3::int IS NULL OR p.pro_industria = $3::int)
   ORDER BY p.pro_id LIMIT $2::int`);

/** $1 = último cli_codigo · $2 = limit + 1
 *  Coordenadas: só as do CLIENTE (ponto de venda) — nunca de pessoa de campo (Lei 4.886/65). */
export const SQL_CLIENTES = COM_VERSAO(`
  SELECT c.cli_codigo::int AS id,
         NULLIF(regexp_replace(coalesce(c.cli_cnpj, ''), '[^0-9]', '', 'g'), '') AS cnpj,
         btrim(c.cli_nome) AS razao_social, NULLIF(btrim(c.cli_nomred), '') AS nome_reduzido,
         NULLIF(btrim(c.cli_fantasia), '') AS nome_fantasia,
         (c.cli_tipopes = 'A') AS ativo,
         NULLIF(btrim(c.cli_endereco), '') AS endereco, NULLIF(btrim(c.cli_endnum), '') AS numero,
         NULLIF(btrim(c.cli_bairro), '') AS bairro, NULLIF(btrim(c.cli_cidade), '') AS cidade,
         NULLIF(btrim(c.cli_uf), '') AS uf, NULLIF(btrim(c.cli_cep), '') AS cep,
         NULLIF(btrim(c.cli_fone1), '') AS telefone, NULLIF(btrim(c.cli_fone2), '') AS telefone2,
         NULLIF(btrim(c.cli_email), '') AS email,
         (NULLIF(upper(regexp_replace(btrim(c.cli_redeloja), '\\s+', ' ', 'g')), '')) AS rede,
         c.cli_vendedor::int AS vendedor_id, c.cli_atuacaoprincipal AS area_atuacao_id,
         c.cli_latitude::float8 AS latitude, c.cli_longitude::float8 AS longitude,
         c.cli_datacad AS data_cadastro
    FROM clientes c WHERE c.cli_codigo > $1::int ORDER BY c.cli_codigo LIMIT $2::int`);

/** Pedidos: cursor (ped_pedido, ped_industria). $1/$2 = cursor (número, indústria) · $3 = limit + 1 · $4/$5 = janela de datas.
 *  P e F: cabeçalho + valor (soma dos itens) + nº de itens. E: LÁPIDE (sem valor). */
export const SQL_PEDIDOS = COM_VERSAO(`
  SELECT btrim(p.ped_pedido) AS numero, p.ped_industria::int AS industria_id, p.ped_situacao AS situacao,
         CASE WHEN p.ped_situacao = 'E' THEN NULL ELSE p.ped_cliente::int END AS cliente_id,
         CASE WHEN p.ped_situacao = 'E' THEN NULL ELSE p.ped_vendedor::int END AS vendedor_id,
         CASE WHEN p.ped_situacao = 'E' THEN NULL ELSE p.ped_data END AS data,
         CASE WHEN p.ped_situacao = 'E' THEN NULL ELSE NULLIF(btrim(p.ped_oc), '') END AS oc,
         CASE WHEN p.ped_situacao = 'E' THEN NULL ELSE round(coalesce(i.valor, 0)::numeric, 2) END AS valor_liquido,
         CASE WHEN p.ped_situacao = 'E' THEN NULL ELSE coalesce(i.n, 0) END AS itens,
         p.ped_pedido AS _k1
    FROM pedidos p
    LEFT JOIN LATERAL (SELECT sum(x.ite_totliquido) AS valor, count(*)::int AS n FROM itens_ped x
                        WHERE x.ite_pedido = p.ped_pedido AND x.ite_industria = p.ped_industria) i
           ON p.ped_situacao IN ('P', 'F')
   WHERE p.ped_situacao IN ('P', 'F', 'E')
     AND (p.ped_pedido, p.ped_industria) > ($1::text, $2::int)
     AND ($4::date IS NULL OR p.ped_data >= $4::date OR p.ped_situacao = 'E')
     AND ($5::date IS NULL OR p.ped_data <= $5::date OR p.ped_situacao = 'E')
   ORDER BY p.ped_pedido, p.ped_industria LIMIT $3::int`);

/** Itens dos pedidos de uma página: $1 = números (text[]) alinhados com $2 = indústrias (int[]). Só P e F. */
export const SQL_ITENS_DOS_PEDIDOS = `
  SELECT btrim(i.ite_pedido) AS numero, i.ite_industria::int AS industria_id, i.ite_lancto::int AS lancto,
         btrim(i.ite_produto) AS codigo, NULLIF(btrim(i.ite_nomeprod), '') AS nome,
         i.ite_quant::float8 AS quantidade, round(i.ite_puniliq::numeric, 4)::float8 AS preco_liquido,
         round(i.ite_totliquido::numeric, 4)::float8 AS valor_liquido
    FROM itens_ped i
    JOIN unnest($1::text[], $2::int[]) AS k(num, ind) ON i.ite_pedido = k.num AND i.ite_industria = k.ind
    JOIN pedidos p ON p.ped_pedido = i.ite_pedido AND p.ped_industria = i.ite_industria AND p.ped_situacao IN ('P', 'F')
   ORDER BY i.ite_pedido, i.ite_industria, i.ite_lancto`;

/** Reconciliação: por mês, quantos pedidos (P, F e E) e o hash da lista (número, indústria, situação). Se o hash do consumidor
 *  difere, ele pede `/pedidos/ids` daquele mês e remove o que sumiu. Cobre a exclusão FÍSICA, que uma lista não mostra. */
export const SQL_RECONCILIACAO = `
  SELECT to_char(date_trunc('month', p.ped_data), 'YYYY-MM') AS mes, count(*)::int AS pedidos,
         md5(string_agg(btrim(p.ped_pedido) || '|' || p.ped_industria || '|' || p.ped_situacao, ',' ORDER BY p.ped_pedido, p.ped_industria)) AS hash
    FROM pedidos p
   WHERE p.ped_situacao IN ('P', 'F') AND p.ped_data IS NOT NULL
     AND ($1::date IS NULL OR p.ped_data >= $1::date) AND ($2::date IS NULL OR p.ped_data <= $2::date)
   GROUP BY 1 ORDER BY 1`;

/** Lista só de ids de um mês, para o diff da reconciliação. $1/$2 = cursor · $3 = limit + 1 · $4 = 'AAAA-MM' */
export const SQL_PEDIDOS_IDS = `
  SELECT btrim(p.ped_pedido) AS numero, p.ped_industria::int AS industria_id, p.ped_situacao AS situacao, p.ped_pedido AS _k1
    FROM pedidos p
   WHERE p.ped_situacao IN ('P', 'F') AND to_char(date_trunc('month', p.ped_data), 'YYYY-MM') = $4::text
     AND (p.ped_pedido, p.ped_industria) > ($1::text, $2::int)
   ORDER BY p.ped_pedido, p.ped_industria LIMIT $3::int`;

/** `ven_cumpremetas='N'` = serviço interno (não vende, não visita): `tipo_campo` vai VAZIO, nunca «promotor» (D-16,
 *  04/12/2026). O cadastro e os pedidos seguem sendo enviados. Não há marcador de promotor até existir o papel (D-01/02).
 *  $1 = último ven_codigo · $2 = limit + 1. */
export const SQL_VENDEDORES = COM_VERSAO(`
  SELECT v.ven_codigo::int AS id, btrim(v.ven_nome) AS nome, NULLIF(btrim(v.ven_email), '') AS email,
         NULLIF(btrim(v.ven_fone1), '') AS telefone, (coalesce(v.ven_status, 'A') = 'A') AS ativo,
         CASE WHEN v.ven_cumpremetas = 'N' THEN NULL ELSE 'vendedor' END AS tipo_campo,
         v.ven_codusu::int AS usuario_id
    FROM vendedores v WHERE v.ven_codigo > $1::int ORDER BY v.ven_codigo LIMIT $2::int`);

/** $1 = último codigo · $2 = limit + 1. NUNCA seleciona a senha. */
export const SQL_USUARIOS = COM_VERSAO(`
  SELECT u.codigo::int AS id, btrim(u.nome) AS nome, NULLIF(btrim(u.sobrenome), '') AS sobrenome,
         btrim(u.usuario) AS login, NULLIF(btrim(u.telefone), '') AS telefone, coalesce(u.ativo, true) AS ativo,
         CASE WHEN u.master THEN 'master' WHEN u.gerencia THEN 'gerencia' ELSE 'usuario' END AS papel,
         CASE WHEN v.ven_codigo IS NULL OR v.ven_cumpremetas = 'N' THEN NULL ELSE 'vendedor' END AS tipo_campo,
         v.ven_codigo::int AS vendedor_id
    FROM user_nomes u LEFT JOIN vendedores v ON v.ven_codusu = u.codigo
   WHERE u.codigo > $1::int ORDER BY u.codigo LIMIT $2::int`);

/** Reconciliação dos CADASTROS: contagem + hash da lista de ids de cada recurso. Cobre a exclusão FÍSICA (uma lista de
 *  registros não mostra o que sumiu): se o hash do consumidor difere, ele pede `/<recurso>/ids` e marca o que sumiu como
 *  inativo — nunca apaga. O hash é md5 dos ids em ordem crescente, separados por vírgula. */
export const SQL_RECONCILIACAO_CADASTROS = `
  SELECT 'industrias' AS recurso, count(*)::int AS total, coalesce(md5(string_agg(for_codigo::text, ',' ORDER BY for_codigo)), md5('')) AS hash FROM fornecedores
  UNION ALL SELECT 'produtos', count(*)::int, coalesce(md5(string_agg(pro_id::text, ',' ORDER BY pro_id)), md5('')) FROM cad_prod
  UNION ALL SELECT 'clientes', count(*)::int, coalesce(md5(string_agg(cli_codigo::text, ',' ORDER BY cli_codigo)), md5('')) FROM clientes
  UNION ALL SELECT 'vendedores', count(*)::int, coalesce(md5(string_agg(ven_codigo::text, ',' ORDER BY ven_codigo)), md5('')) FROM vendedores
  UNION ALL SELECT 'usuarios', count(*)::int, coalesce(md5(string_agg(codigo::text, ',' ORDER BY codigo)), md5('')) FROM user_nomes`;

/** Só os ids, para o diff da reconciliação de cadastros. $1 = último id · $2 = limit + 1 */
export const SQL_IDS_INDUSTRIAS = `SELECT for_codigo::int AS id FROM fornecedores WHERE for_codigo > $1::int ORDER BY for_codigo LIMIT $2::int`;
export const SQL_IDS_PRODUTOS = `SELECT pro_id::int AS id FROM cad_prod WHERE pro_id > $1::int ORDER BY pro_id LIMIT $2::int`;
export const SQL_IDS_CLIENTES = `SELECT cli_codigo::int AS id FROM clientes WHERE cli_codigo > $1::int ORDER BY cli_codigo LIMIT $2::int`;

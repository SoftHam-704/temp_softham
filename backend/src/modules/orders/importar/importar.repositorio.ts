/**
 * SQL do funil «Importar para o pedido» (R4 B1). Só LEITURA, dentro da transação READ ONLY de quem chama (`emLeitura`).
 */
import type { Cx, Linha } from "../pedido.repositorio";
import type { ProdutoDoImportar } from "./importar.casador";

/**
 * `pro_status` do cadastro NÃO decide se o produto entra (decisão R4 B1, reversível aqui). Medido no ensaio em 30/11/2026:
 * 1.326 dos 1.940 produtos da MOBENSANI têm `pro_status = false` e TODOS têm linha ativa na tabela vigente — são os FALSOS
 * inativos que o import de tabela do V1 marca (nome com «suspensão»; o dba mediu R$ 28 mi vendidos desde 2025, ver
 * `portfolio/portfolio.sql.ts`). O editor, o painel da IRIS e o motor também não olham esse campo: quem diz se o produto
 * está à venda é a LINHA ATIVA da tabela escolhida. Quando o cadastro for corrigido, ligar aqui faz o casador dizer
 * «inativo no cadastro» (a regra pura já existe e está provada em `importar.casador.test.ts`).
 */
export const PRO_STATUS_DECIDE = false;

/**
 * O catálogo INTEIRO da indústria numa consulta (o casador precisa ver também o que não tem linha ativa, para dizer o
 * MOTIVO do «não encontrado»), com os códigos alternativos e se há linha ATIVA na tabela escolhida — a mesma regra de
 * linha de `produtosDaTabelaComPreco` (`TRIM(itab_tabela)` + `COALESCE(itab_status, true)`).
 */
export async function catalogoDoImportar(
  cx: Cx,
  industria: number,
  tabela: string,
): Promise<ProdutoDoImportar[]> {
  const r = await cx.query(
    `SELECT p.pro_id::text AS pro_id, p.pro_codprod, p.pro_nome,
            NULLIF(btrim(p.pro_codbarras::text), '') AS barras,
            NULLIF(btrim(p.pro_codigooriginal::text), '') AS original,
            NULLIF(btrim(p.pro_conversao::text), '') AS conversao,
            ($3::boolean AND p.pro_status IS FALSE)::text AS inativo,
            EXISTS (SELECT 1 FROM cad_tabelaspre x
                     WHERE x.itab_idprod = p.pro_id AND x.itab_idindustria = p.pro_industria
                       AND TRIM(x.itab_tabela) = TRIM($2) AND COALESCE(x.itab_status, true) = true)::text AS tem_linha
       FROM cad_prod p
      WHERE p.pro_industria = $1 AND NULLIF(btrim(p.pro_codprod), '') IS NOT NULL
      ORDER BY p.pro_id`,
    [industria, tabela, PRO_STATUS_DECIDE],
  );
  return (r.rows as Linha[]).map((l) => ({
    proId: Number.parseInt(l.pro_id!, 10),
    codigo: l.pro_codprod!,
    nome: l.pro_nome,
    codigoDeBarras: l.barras,
    codigoOriginal: l.original,
    conversao: l.conversao,
    inativo: l.inativo === "true",
    temLinhaAtiva: l.tem_linha === "true",
  }));
}

/**
 * O de-para que o REP já confirmou para ESTE cliente × indústria, para os códigos crus do arquivo, numa consulta (a mesma
 * de `resolverLotePeloDePara`: `fn_normalizar_codigo_externo` é a única normalizadora, revogado não vale).
 */
export async function deParaDoCliente(
  cx: Cx,
  cliente: number,
  industria: number,
  codigosCrus: string[],
): Promise<Map<string, number>> {
  const distintos = [...new Set(codigosCrus)];
  if (distintos.length === 0) return new Map();
  const r = await cx.query(
    `SELECT DISTINCT ON (e.bruto) e.bruto, d.produto_id::text AS produto_id
       FROM (SELECT DISTINCT bruto FROM unnest($3::text[]) AS u(bruto)) e
       JOIN ped_de_para_cliente_produto d
         ON d.cli_codigo = $1 AND d.industria_id = $2
        AND d.codigo_externo_normalizado = fn_normalizar_codigo_externo(e.bruto)
        AND d.revogado_em IS NULL
      ORDER BY e.bruto, d.de_para_id DESC`,
    [cliente, industria, distintos],
  );
  return new Map(
    (r.rows as Linha[]).map((l) => [
      l.bruto!,
      Number.parseInt(l.produto_id!, 10),
    ]),
  );
}

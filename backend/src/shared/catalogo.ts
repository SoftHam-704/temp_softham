/**
 * SONDA DO CATÁLOGO (F10e-3, parecer N-1): o DDL da F10e (`par_emailsenha_cifra`, `pedido_envio` …) existe só no schema de
 * ENSAIO; o `softhamdev` (produção do V2) ainda NÃO o tem. Código que roda nos dois mundos pergunta ao banco se a coluna
 * existe antes de citá-la.
 *
 * Por que sondar (e não um interruptor de ambiente): o interruptor é uma segunda verdade que alguém esquece de virar no dia em
 * que o DDL for aplicado (ou vira antes dele e derruba a tela). A sonda lê a verdade do banco, sozinha. Uma sonda que FALHA
 * propaga o erro (nunca «assume» um lado: o mesmo banco que não responde à sonda não responderia à consulta de verdade).
 *
 * SEM CACHE, de propósito (3ª revisão, R-1/R-2, 23/11/2026): um cache por processo precisa de uma chave de schema, e a chave
 * que o processo conhece (o ambiente) não é necessariamente o schema da conexão — quando `db(req)` passar a resolver por
 * tenant, a resposta de um schema valeria para outro. E no dia do DDL (ou do DESFAZER) o cache deixava uma janela de 60 s
 * com a resposta velha. A sonda só roda em telas raras (Parâmetros e o envio por e-mail): uma consulta ao catálogo por uso
 * custa menos que qualquer uma dessas duas falhas.
 *
 * `to_regclass($1)` resolve o nome da tabela pelo MESMO `search_path` que a consulta de verdade usa (o nome sem schema), então
 * a sonda responde exatamente sobre a tabela que o SQL seguinte vai tocar.
 */

type Consulta = (
  sql: string,
  params?: unknown[],
) => Promise<{ rows: unknown[] }>;

/** A coluna `tabela.coluna` existe na tabela que o nome `tabela` (sem schema) resolve nesta conexão? */
export async function colunaExiste(
  consulta: Consulta,
  tabela: string,
  coluna: string,
): Promise<boolean> {
  const r = await consulta(
    `SELECT EXISTS (SELECT 1 FROM pg_attribute
                     WHERE attrelid = to_regclass($1) AND attname = $2
                       AND attnum > 0 AND NOT attisdropped) AS existe`,
    [tabela, coluna],
  );
  return (r.rows[0] as { existe?: boolean } | undefined)?.existe === true;
}

/** A tabela `tabela` (sem schema) existe nesta conexão? Mesma sonda SEM cache (`to_regclass` pelo `search_path` da consulta). */
export async function tabelaExiste(
  consulta: Consulta,
  tabela: string,
): Promise<boolean> {
  const r = await consulta(`SELECT to_regclass($1) IS NOT NULL AS existe`, [
    tabela,
  ]);
  return (r.rows[0] as { existe?: boolean } | undefined)?.existe === true;
}

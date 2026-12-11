/**
 * Recorte por GRUPO DE PRODUTO em cima de `cad_tabelaspre` (porte do V1,
 * `shared/utils/grupo-produto-sql.ts`).
 *
 * Existe porque a mesma cláusula precisa ser usada pela LISTAGEM da tela e pelas
 * AÇÕES EM MASSA (zerar preço, IPI, ST, grupo de desconto…): o que a usuária
 * confere na tela tem de ser exatamente o que o UPDATE atinge. Duas leituras
 * diferentes do mesmo recorte = erro que só aparece dias depois, num pedido.
 *
 * `pro_grupo` mora em `cad_prod`, não em `cad_tabelaspre`: o recorte sai por
 * subquery no id do produto.
 *
 * Convenção do parâmetro `grupo` (a MESMA em todos os endpoints que o aceitam):
 *   ausente/''  → sem recorte (tabela inteira, comportamento histórico)
 *   número      → só aquele grupo
 *   'sem'       → só produtos SEM grupo (`pro_grupo IS NULL`) — existem itens
 *                 promocionais sem grupo em produção; sem essa opção ficariam
 *                 inalcançáveis pela ação.
 *
 * Só o NÚMERO do placeholder entra na string; o valor vai por `params` (a função
 * empurra em `params` e devolve o `$N`). Nunca interpole valor aqui.
 */

/** Núcleo comum: garante que listagem e ação recortem pelo MESMO critério. */
function recorte(g: string, params: unknown[], colProduto: string): string {
  if (g === "sem") {
    return ` AND ${colProduto} IN (SELECT pro_id FROM cad_prod WHERE pro_grupo IS NULL)`;
  }
  // Grupo corrompido NÃO cai em "sem recorte" — cai em "recorte vazio": devolver a
  // tabela inteira com o filtro quebrado faria a ação atingir tudo achando que
  // atingiu um grupo. Com recorte vazio a tela mostra 0 itens e a usuária percebe.
  const n = Number.parseInt(g, 10);
  if (!Number.isFinite(n)) {
    return ` AND ${colProduto} IN (SELECT pro_id FROM cad_prod WHERE FALSE)`;
  }
  params.push(n);
  return ` AND ${colProduto} IN (SELECT pro_id FROM cad_prod WHERE pro_grupo = $${params.length})`;
}

/**
 * Recorte da LISTAGEM. Sem grupo → sem recorte (quem lista já faz INNER JOIN com
 * `cad_prod`, a existência do produto está garantida ali).
 */
export function clausulaGrupoProduto(
  grupo: string | undefined | null,
  params: unknown[],
  colProduto = "itab_idprod",
): string {
  const g = String(grupo ?? "")
    .trim()
    .toLowerCase();
  if (!g) return "";
  return recorte(g, params, colProduto);
}

/**
 * Escopo das AÇÕES EM MASSA. Igual ao da listagem, com uma diferença que não é
 * detalhe: mesmo SEM grupo, restringe a produtos que EXISTEM em `cad_prod`.
 *
 * `cad_tabelaspre` tem linhas de preço cujo `itab_idprod` não existe mais em
 * `cad_prod` (34.728 na frota do V1). Toda rota de LEITURA junta `cad_prod`, então
 * essas linhas são invisíveis e não podem ser vendidas — mas um UPDATE sem junção
 * as alcançava, e o número que a usuária conferia antes de confirmar deixava de
 * bater com o que foi alterado. A ação passa a atingir só o que dá para ver e
 * conferir. Isto NÃO limpa os órfãos (faxina é assunto à parte).
 */
export function clausulaEscopoMassa(
  grupo: string | undefined | null,
  params: unknown[],
  colProduto = "itab_idprod",
): string {
  const g = String(grupo ?? "")
    .trim()
    .toLowerCase();
  if (!g) return ` AND ${colProduto} IN (SELECT pro_id FROM cad_prod)`;
  return recorte(g, params, colProduto);
}

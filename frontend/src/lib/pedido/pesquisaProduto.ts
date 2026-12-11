/* ============================================================
   PESQUISA DE PRODUTO conforme `par_fmtpesquisa` (raspa R2, item 5) — V1 `ItemsSection.tsx:353-360`:
   · «C» = código EXATO: casa só quando o código (ou a conversão) é IGUAL ao digitado;
   · «D» = código + descrição: o digitado está CONTIDO no código, na conversão ou na descrição.
   Comparação sem acento e sem diferença de maiúscula/minúscula (V1 `normalizeStr`). Puro, sem rede.
   ============================================================ */

export interface ProdutoPesquisavel {
  codigo: string;
  nome: string | null | undefined;
  /** `pro_conversao` do cadastro (também é código pelo qual o REP pesquisa) */
  conversao?: string | number | null;
}

/** Texto para comparar: minúsculas, sem acento, sem espaço nas pontas. */
export const normalizarBusca = (t: string | number | null | undefined): string =>
  String(t ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim();

/** O produto casa com o que o REP digitou, no formato da preferência? Busca vazia casa tudo (a lista mostra o catálogo). */
export function produtoCasa(formato: "C" | "D", digitado: string, p: ProdutoPesquisavel): boolean {
  const q = normalizarBusca(digitado);
  if (q === "") return true;
  const codigo = normalizarBusca(p.codigo);
  const conversao = normalizarBusca(p.conversao);
  if (formato === "C") return codigo === q || (conversao !== "" && conversao === q);
  return (
    codigo.includes(q) ||
    (conversao !== "" && conversao.includes(q)) ||
    normalizarBusca(p.nome).includes(q)
  );
}

/** Quem COMEÇA pelo digitado vem antes (ordem de busca, não conta) — o que a lista de sugestões já fazia. */
export function comecaPor(digitado: string, p: ProdutoPesquisavel): 0 | 1 {
  return normalizarBusca(p.codigo).startsWith(normalizarBusca(digitado)) ? 0 : 1;
}

/**
 * Ordem da lista de sugestões: 0 = código IGUAL ao digitado (ou a conversão igual), 1 = começa pelo digitado, 2 = o resto.
 * Quem digita `1234` quando também existe `12345` tem o `1234` PRIMEIRO, e o Enter (que escolhe o primeiro da lista) pega o
 * produto certo (ajuste do pedido da RBO REP, 01/12/2026; o V1 só escolhia no Enter quando sobrava um resultado).
 */
export function prioridadeDeBusca(digitado: string, p: ProdutoPesquisavel): 0 | 1 | 2 {
  const q = normalizarBusca(digitado);
  if (q === "") return 1;
  const conversao = normalizarBusca(p.conversao);
  if (normalizarBusca(p.codigo) === q || (conversao !== "" && conversao === q)) return 0;
  return comecaPor(digitado, p) === 0 ? 1 : 2;
}

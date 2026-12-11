/**
 * Resolvedores de alvo para `requirePermission` — as rotas cujo alvo depende do caminho/verbo.
 *
 * Regra de ouro (recon do `dba`, 02/10/2026): bloquear só o que é DA TELA. Uma lista que outra tela usa como
 * seletor (clientes e indústrias no Pedido, setores na ficha de cliente) não pode quebrar para quem tem a
 * outra tela liberada — por isso a LEITURA aceita qualquer das telas que a consomem, e a ESCRITA exige a
 * tela dona. `/aux/*` (os seletores) segue livre.
 */
import type { Request } from "express";
import type { ResolvedorAlvo } from "./permissoes";

const ehLeitura = (req: Request) =>
  req.method === "GET" || req.method === "HEAD";

/** Leitura LIVRE (a lista serve de seletor para outras telas); escrita exige a tela dona. */
export const escritaDe =
  (chave: string): ResolvedorAlvo =>
  (req) =>
    ehLeitura(req) ? null : { chaves: [chave] };

/** Leitura por QUALQUER das telas que consomem a lista; escrita só pela tela dona. */
export const leituraEscrita =
  (leituras: string[], escrita: string): ResolvedorAlvo =>
  (req) =>
    ehLeitura(req) ? { chaves: leituras, flag: "ver" } : { chaves: [escrita] };

/** Catálogo digital e Tabela de Preços compartilham endpoints de catálogo: qualquer das duas telas libera. */
const CATALOGO = /^\/catalog(\/|$)/;
export const tabelaOuCatalogo: ResolvedorAlvo = (req) =>
  CATALOGO.test(req.path)
    ? { chaves: ["tabelas-precos", "catalogo-digital"] }
    : { chaves: ["tabelas-precos"] };

/** `/products`: o catálogo é das duas telas; `/prices-for-order` alimenta o PEDIDO (leitura). */
export const produtosPorRota: ResolvedorAlvo = (req) => {
  if (CATALOGO.test(req.path))
    return { chaves: ["tabelas-precos", "catalogo-digital"] };
  if (/^\/prices-for-order(\/|$)/.test(req.path)) {
    return { chaves: ["tabelas-precos", "pedidos"], flag: "ver" };
  }
  return { chaves: ["tabelas-precos"] };
};

/** Financeiro: cada prefixo é uma tela. Baixa/estorno/cancelamento são POST que MODIFICAM (não incluem). */
const PREFIXOS_FINANCEIRO: Array<[RegExp, string]> = [
  [/^\/dashboard(\/|$)/, "fin-dashboard"],
  [/^\/relatorios\/fluxo-caixa(\/|$)/, "fin-fluxo"],
  [/^\/relatorios\/dre(\/|$)/, "fin-dre"],
  [/^\/plano-contas(\/|$)/, "fin-plano"],
  [/^\/centro-custo(\/|$)/, "fin-centro"],
  [/^\/fin-clientes(\/|$)/, "fin-clientes"],
  [/^\/fin-fornecedores(\/|$)/, "fin-fornecedores"],
  [/^\/contas-pagar(\/|$)/, "fin-pagar"],
  [/^\/pagamentos(\/|$)/, "fin-pagar"],
  [/^\/contas-receber(\/|$)/, "fin-receber"],
];
export const financeiroPorRota: ResolvedorAlvo = (req) => {
  const hit = PREFIXOS_FINANCEIRO.find(([re]) => re.test(req.path));
  if (!hit) return null;
  const altera =
    req.method === "POST" &&
    /\/(baixa|estornar|cancelar-abertas)(\/|$)/.test(req.path);
  return { chaves: [hit[1]], flag: altera ? "modificar" : undefined };
};

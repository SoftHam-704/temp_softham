/**
 * Permissões por GRUPO de usuário — o lado da TELA (o backend é quem barra de verdade).
 *
 * O login e o `/auth/verify` entregam `telasBloqueadas` (telas escondidas, já com a seção expandida) e
 * `telasRestritas` (telas visíveis em que alguma ação está negada). Aqui só se pergunta; nunca se decide:
 * a verdade é a do servidor, e o 403 `FORBIDDEN_MENU` é o que segura quem burlar a tela.
 *
 * Esconder menu é conforto. Sem o bloqueio no servidor seria "gate decorativo" — por isso cada tela
 * listada em `TELA_DA_JANELA` deve ter a rota correspondente decorada no backend (ver
 * `backend/src/shared/permissoes.ts`).
 */
import type { WindowKey } from "@/lib/mdi";

export type FlagPermissao = "ver" | "incluir" | "modificar" | "excluir";

/** O que o front precisa saber do usuário (estrutural — não importa o store, para não criar ciclo). */
export interface PerfilDePermissao {
  telasBloqueadas?: string[];
  telasRestritas?: Record<string, { incluir: boolean; modificar: boolean; excluir: boolean }>;
}

/** Janela MDI → tela restringível. Janela fora do mapa nunca é bloqueada por grupo. Uma LISTA = a janela exige TODAS
 *  (Raspa R1: «Metas por Indústria» é da chave `metas` e mora em Estatísticos, cujo servidor exige `estatisticas`). */
export const TELA_DA_JANELA: Partial<Record<WindowKey, string | readonly string[]>> = {
  "clientes-crud": "clientes",
  "industrias-crud": "industrias",
  "vendedores-crud": "vendedores",
  "grupos-crud": "grupos-produtos",
  "grupo-desc-crud": "grupos-descontos",
  /* raspa R3b: a promoção é do CLIENTE (a mesma tela-dona da escrita em `/promo-cliente`) */
  "promo-cliente-crud": "clientes",
  "regioes-crud": "regioes",
  "setores-crud": "setores",
  roteiros: "itinerarios",
  "areas-crud": "area-atuacao",
  "transportadoras-crud": "transportadoras",

  pedidos: "pedidos",
  "pedido-editor": "pedidos",
  "pedido-rascunhos": "pedidos",
  "pedido-fila": "pedidos",
  "pedido-iris": "pedidos",
  "pedido-visualizar": "pedidos",
  "previa-pedido-pdf": "pedidos",
  "pedido-importar": "pedidos",
  /* Cotação É pedido (situação C/A): herda a chave `pedidos` (decisão de 02/10/2026). */
  "rel-cotacoes-pendentes": "pedidos",
  campanhas: "campanhas",
  despesas: "despesas",
  "envio-emails": "envio-emails",
  "central-emails": "central-emails",
  /* Vendas em pivot (menu Estatísticos): rota `/estatisticas/vendas/pivot` do backend. */
  "estatisticas-vendas": "estatisticas",
  "mapa-metas": ["estatisticas", "metas"],
  "ponte-trimestral": "estatisticas",
  "portfolio-cliente": "estatisticas",
  "mapa-pedidos": "estatisticas",
  "mapa-oportunidades": "estatisticas",
  "comparativo-clientes": "estatisticas",
  fechamento: "estatisticas",

  "tabela-precos": "tabelas-precos",
  catalogo: "catalogo-digital",

  "bi-radar-vendas": "bi",
  bi: "bi",

  "fin-dashboard": "fin-dashboard",
  "contas-receber": "fin-receber",
  "contas-pagar": "fin-pagar",
  /* O consolidado de pagamentos é uma visão de contas a pagar. */
  "pagamentos-consolidado": "fin-pagar",
  "fluxo-caixa": "fin-fluxo",
  dre: "fin-dre",
  "fin-plano-contas": "fin-plano",
  "fin-centro-custo": "fin-centro",
  "fin-clientes": "fin-clientes",
  "fin-fornecedores": "fin-fornecedores",
  "livro-caixa": "fin-livro-caixa",

  /* "Carteira em Risco" e "Giro do Cliente" dobram em `crm-radar` (decisão de 02/10/2026). */
  crm: "crm-radar",
  carteira: "crm-radar",
  sellout: "crm-radar",

  usuarios: "usuarios",
  parametros: "parametros",
  empresa: "configuracoes",
  aprendizado: "centro-aprendizado",
  /* Raspa R1 (30/11/2026): a tela «Minha Agenda» (chave do V1 `agenda`). Aniversariantes e Novidades são da home:
     sem chave, como no V1. */
  agenda: "agenda",
  "agenda-crud": "agenda",
};

/** A tela está liberada para o usuário? (sem regra = libera: lista de negação) */
export function podeVerTela(user: PerfilDePermissao | null | undefined, tela: string): boolean {
  return !user?.telasBloqueadas?.includes(tela);
}

/** Pode executar a ação (`incluir`/`modificar`/`excluir`) na tela? `ver` equivale a `podeVerTela`. */
export function podeFazer(
  user: PerfilDePermissao | null | undefined,
  tela: string,
  flag: FlagPermissao,
): boolean {
  if (!podeVerTela(user, tela)) return false;
  if (flag === "ver") return true;
  const r = user?.telasRestritas?.[tela];
  return r ? r[flag] : true;
}

/** A janela está bloqueada para este usuário? Devolve a tela que a bloqueia, ou null. */
export function telaQueBloqueiaJanela(
  user: PerfilDePermissao | null | undefined,
  janela: WindowKey,
): string | null {
  const telas = TELA_DA_JANELA[janela];
  if (!telas) return null;
  const lista: readonly string[] = typeof telas === "string" ? [telas] : telas;
  return lista.find((t) => !podeVerTela(user, t)) ?? null;
}

export const MSG_SEM_ACESSO = "Seu grupo de usuário não tem acesso a esta tela.";

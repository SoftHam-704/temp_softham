/**
 * Catálogo de TELAS restringíveis por grupo de usuário (V2) — e a ponte com o dicionário do V1.
 *
 * ── Por que a chave é TEXTO e nunca o índice ───────────────────────────────
 * O `indice` de `user_menu_superior` NÃO é estável entre tenants do V1 (medido: `repmoraes` e `rborep`
 * trocam 100/101 entre Clientes e Indústrias). Um `requirePermission(100)` cravado bloquearia Clientes
 * num REP e Indústrias no outro. A chave é o `id` canônico da tela (`'pedidos'`); a tradução
 * `descricao` gravada → chave roda na LEITURA, uma vez, por `chaveDaDescricao`.
 *
 * ── O que entra no catálogo ────────────────────────────────────────────────
 * SÓ tela que existe no V2 hoje. Oferecer trava para tela inexistente é gate decorativo — a regra da casa.
 * Telas do V1 sem correspondente (importador, baixa-xml, NFS-e…) ficam no dicionário de
 * MIGRAÇÃO (`SINONIMOS`), para traduzir linhas que venham do V1, mas NÃO aparecem na matriz da UI.
 *
 * ── Seções NÃO são persistidas pela UI do V2 ───────────────────────────────
 * O checkbox da seção marca as telas-filhas. Linhas `sec.*` só existem em dado migrado do V1 e são
 * EXPANDIDAS na leitura (`SECAO_EXPANDE`). Isso evita o defeito do V1 em que 'PRODUTOS' era, ao mesmo
 * tempo, cabeçalho e tela, e em que esconder a seção BI não escondia a Central Estatísticos.
 */

export type ChaveTela = string;
export type FlagPermissao = "ver" | "incluir" | "modificar" | "excluir";

export interface TelaCatalogo {
  chave: ChaveTela;
  /** Rótulo mostrado na matriz (o mesmo do menu). */
  label: string;
  /** Agrupamento visual da matriz. */
  secao: string;
  /** Índice que o V1 gravava — mantido para a linha ser legível pelos dois mundos. */
  indiceV1: number;
  /** `descricao` que o V1 gravava (maiúscula, com acento). */
  descricaoV1: string;
}

export const SECOES: ReadonlyArray<{ id: string; label: string }> = [
  { id: "cadastros", label: "Cadastros" },
  { id: "movimentacoes", label: "Movimentações" },
  { id: "produtos", label: "Produtos e preços" },
  { id: "bi", label: "BI e análises" },
  { id: "financeiro", label: "Financeiro" },
  { id: "crm", label: "CRM" },
  { id: "utilitarios", label: "Utilitários" },
];

const t = (
  chave: string,
  label: string,
  secao: string,
  indiceV1: number,
  descricaoV1?: string,
): TelaCatalogo => ({
  chave,
  label,
  secao,
  indiceV1,
  descricaoV1: (descricaoV1 ?? label).toUpperCase(),
});

export const TELAS: ReadonlyArray<TelaCatalogo> = [
  t("clientes", "Clientes", "cadastros", 100),
  t("industrias", "Indústrias", "cadastros", 101),
  t("vendedores", "Vendedores", "cadastros", 102),
  t("grupos-produtos", "Grupos de Produtos", "cadastros", 103),
  t("grupos-descontos", "Grupos de Descontos", "cadastros", 104),
  t("regioes", "Regiões", "cadastros", 105),
  t("setores", "Setores / Bairros", "cadastros", 106),
  t("itinerarios", "Itinerários de Visita", "cadastros", 107),
  t("area-atuacao", "Área de Atuação", "cadastros", 108),
  t("transportadoras", "Transportadoras", "cadastros", 109),

  t("pedidos", "Pedidos de Venda", "movimentacoes", 200),
  t("campanhas", "Campanhas", "movimentacoes", 204),
  /* Despesas e os dois de e-mail NÃO estavam no `DEFAULT_MENU_ITEMS` do V1 (sem índice): número livre da faixa da seção,
     só para a linha gravada pelo V2 ser legível; a leitura é pela `descricao` (SINONIMOS), nunca pelo índice. */
  t("despesas", "Despesas de Viagem", "movimentacoes", 205),
  t("envio-emails", "Envio de Emails", "movimentacoes", 505),
  t("central-emails", "Central de Emails", "movimentacoes", 506),

  t("tabelas-precos", "Tabela de Preços", "produtos", 300),
  t("catalogo-digital", "Catálogo Digital", "produtos", 302),

  t("bi", "BI Intelligence", "bi", 400),
  t("estatisticas", "Central Estatísticos", "bi", 402),
  t("relatorios", "Central de Relatórios", "bi", 403),
  /* Raspa R1 (30/11/2026): a tela «Metas» do V1 (índice 401, `MetasPage` = metas × vendido por indústria) é no V2 a
     janela «Metas por Indústria» (`mapa-metas`), que mora em Estatísticos: a janela exige as DUAS chaves. */
  t("metas", "Metas por Indústria", "bi", 401, "Metas"),

  t("fin-dashboard", "Dashboard Financeiro", "financeiro", 600),
  t("fin-receber", "Contas a Receber", "financeiro", 601),
  t("fin-pagar", "Contas a Pagar", "financeiro", 602),
  t("fin-fluxo", "Fluxo de Caixa", "financeiro", 603),
  t("fin-dre", "DRE Gerencial", "financeiro", 604),
  t("fin-plano", "Plano de Contas", "financeiro", 605),
  t("fin-centro", "Centro de Custo", "financeiro", 606),
  t("fin-clientes", "Clientes Financeiros", "financeiro", 607),
  t("fin-fornecedores", "Fornecedores Financeiros", "financeiro", 608),
  t("fin-livro-caixa", "Livro Caixa", "financeiro", 610),

  /* "Carteira em Risco" e "Giro do Cliente" não têm chave própria: dobram em `crm-radar` (decisão
     do dia 02/10/2026 — a medição de uso decide se merecem chave separada). */
  t("crm-radar", "Radar do Rep", "crm", 700),

  t("usuarios", "Usuários do Sistema", "utilitarios", 500),
  t("parametros", "Parâmetros", "utilitarios", 501),
  t("configuracoes", "Configurações", "utilitarios", 502),
  t("centro-aprendizado", "Centro de Aprendizado", "utilitarios", 503),
  /* Raspa R1: «Minha Agenda» não tinha linha no `DEFAULT_MENU_ITEMS` do V1 (só o sinônimo). 507 = número livre da faixa
     (505/506 já são dos e-mails), só para a linha gravada pelo V2 ser legível; a leitura é pela `descricao`. */
  t("agenda", "Minha Agenda", "utilitarios", 507),
];

export const CHAVES_CATALOGO: ReadonlySet<ChaveTela> = new Set(
  TELAS.map((x) => x.chave),
);

export function telaDoCatalogo(chave: string): TelaCatalogo | undefined {
  return TELAS.find((x) => x.chave === chave);
}

/**
 * Sinônimos de `descricao` por chave — o que cada tenant do V1 tem gravado em `user_menu_superior`.
 * Porte do `permissoes-chaves.ts` do V1. ⚠️ NÃO adicionar sinônimo por palpite: casar errado bloqueia a
 * tela errada. Nome novo só entra depois de conferir a que tela ele corresponde NAQUELE tenant.
 */
export const SINONIMOS: Record<ChaveTela, string[]> = {
  "sec.cadastros": ["CADASTROS"],
  "sec.movimentacoes": ["MOVIMENTACOES"],
  "sec.financeiro": ["FINANCEIRO"],
  "sec.bi": ["BI / ANALISES", "BI/ANALISES"],
  "sec.estatisticos": ["ESTATISTICOS"],
  "sec.utilitarios": ["UTILITARIOS"],
  "sec.crm": ["CRM / ATENDIMENTOS", "CRM/ATENDIMENTOS", "CRM"],

  clientes: ["CLIENTES"],
  industrias: ["INDUSTRIAS"],
  vendedores: ["VENDEDORES"],
  "grupos-produtos": ["GRUPOS DE PRODUTOS"],
  "grupos-descontos": ["GRUPOS DE DESCONTOS", "GRUPOS DESCONTOS"],
  regioes: ["REGIOES"],
  setores: ["SETORES / BAIRROS", "SETORES/BAIRROS", "SETORES"],
  itinerarios: ["ITINERARIOS DE VISITA", "ITINERARIOS"],
  "area-atuacao": ["AREA DE ATUACAO", "AREA ATUACAO"],
  transportadoras: ["TRANSPORTADORAS"],

  pedidos: ["PEDIDOS DE VENDA"],
  importador: ["CARRINHO EM LOTE", "IMPORTADOR SIMPLIFICADO"],
  "baixa-xml": ["BAIXA VIA XML"],
  campanhas: ["CAMPANHAS"],
  "sell-out": ["SELL-OUT", "SELLOUT"],
  despesas: ["DESPESAS DE VIAGEM", "DESPESAS"],
  "envio-emails": ["ENVIO DE EMAILS"],
  /* tela do V2 (o V1 não tinha linha de permissão para ela): a `descricao` é a que o próprio V2 grava */
  "central-emails": ["CENTRAL DE EMAILS"],

  /* 'PRODUTOS' fica só aqui (uso majoritário no V1): no `repmoraes` ele é TELA, em outros tenants é
     CABEÇALHO. Casar errado só perde uma restrição possível — nunca bloqueia a tela errada. */
  "tabelas-precos": ["TABELA DE PRECOS", "TABELAS PRECOS", "PRODUTOS"],
  "importacao-precos": ["IMPORTACAO DE PRECOS"],
  "config-tabelas-precos": [
    "CONFIG. TABELAS DE PRECOS",
    "CONFIG. TABELAS PRECOS",
  ],
  "catalogo-digital": ["CATALOGO DIGITAL"],

  bi: ["BI INTELLIGENCE"],
  metas: ["METAS"],
  estatisticas: ["CENTRAL ESTATISTICOS"],
  relatorios: ["CENTRAL DE RELATORIOS", "RELATORIOS"],

  "fin-dashboard": ["DASHBOARD FINANCEIRO", "DASHBOARD HUB"],
  "fin-receber": ["CONTAS A RECEBER"],
  "fin-pagar": ["CONTAS A PAGAR"],
  "fin-fluxo": ["FLUXO DE CAIXA"],
  "fin-dre": ["DRE GERENCIAL"],
  "fin-plano": ["PLANO DE CONTAS"],
  "fin-centro": ["CENTRO DE CUSTO"],
  "fin-clientes": ["CLIENTES FINANCEIROS"],
  "fin-fornecedores": [
    "FORNECEDORES FINANCEIROS",
    "FORNECEDORES FIN.",
    "FORNECEDORES FIN",
  ],
  "fin-nfse": ["NFS-E / COMISSOES", "NFS-E", "NFSE"],
  "fin-livro-caixa": ["LIVRO CAIXA"],

  "crm-radar": ["RADAR DO REP"],
  "crm-carteira": ["CARTEIRA DE CLIENTES", "CARTEIRA"],
  "crm-atividades": ["ATIVIDADES"],
  "crm-relacionamentos": ["RELACIONAMENTOS"],
  "crm-pipeline": ["PIPELINE KANBAN", "PIPELINE"],
  "crm-visitas": ["VISITAS"],
  "crm-campo": ["CAMPO AO VIVO"],
  "crm-aftermarket": ["AFTERMARKET"],

  usuarios: ["USUARIOS DO SISTEMA", "USUARIOS"],
  parametros: ["PARAMETROS"],
  configuracoes: ["CONFIGURACOES"],
  "centro-aprendizado": ["CENTRO DE APRENDIZADO"],
  "whatsapp-ia": ["WHATSAPP IA", "VINCULAR WHATSAPP"],
  "iris-config": ["IRIS - CONFIGURACAO", "ASSISTENTE IA"],
  agenda: ["MINHA AGENDA", "AGENDA"],
};

/**
 * Seção do V1 invisível → quais telas do V2 ela esconde. EXPLÍCITO e do V2 (não derivado do V1):
 * corrige o defeito em que esconder a seção BI não escondia a Central Estatísticos.
 */
export const SECAO_EXPANDE: Record<string, ChaveTela[]> = {
  "sec.cadastros": TELAS.filter((x) => x.secao === "cadastros").map(
    (x) => x.chave,
  ),
  /* o V1 punha Campanhas e Despesas em MOVIMENTAÇÕES e o Envio de Emails em UTILITÁRIOS (`permissoes-menu.ts`): a
     seção escondida no V1 continua escondendo as mesmas telas */
  "sec.movimentacoes": ["pedidos", "campanhas", "despesas"],
  "sec.financeiro": TELAS.filter((x) => x.secao === "financeiro").map(
    (x) => x.chave,
  ),
  "sec.bi": ["bi", "estatisticas", "relatorios", "metas"],
  "sec.estatisticos": ["estatisticas"],
  "sec.utilitarios": [
    ...TELAS.filter((x) => x.secao === "utilitarios").map((x) => x.chave),
    "envio-emails",
    "central-emails",
  ],
  "sec.crm": ["crm-radar"],
};

/** Maiúsculas, sem acento, espaço colapsado: `'Contas a Receber '` e `'CONTAS A RECEBER'` são a mesma coisa. */
export function normalizarDescricao(s: unknown): string {
  return String(s ?? "")
    .toUpperCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

const REVERSO: Record<string, ChaveTela> = (() => {
  const m: Record<string, ChaveTela> = {};
  for (const [chave, nomes] of Object.entries(SINONIMOS)) {
    for (const nome of nomes) m[normalizarDescricao(nome)] = chave;
  }
  return m;
})();

/** `descricao` gravada → chave canônica; `null` quando não há par conhecido (o chamador NÃO bloqueia). */
export function chaveDaDescricao(descricao: unknown): ChaveTela | null {
  return REVERSO[normalizarDescricao(descricao)] ?? null;
}

/** Verbo HTTP → flag exigida. Exceções (POST que só lê, POST que modifica) são tratadas por rota. */
export function flagDoVerbo(metodo: string): FlagPermissao {
  switch (String(metodo || "").toUpperCase()) {
    case "POST":
      return "incluir";
    case "PUT":
    case "PATCH":
      return "modificar";
    case "DELETE":
      return "excluir";
    default:
      return "ver";
  }
}

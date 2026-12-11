import type { ComponentType } from "react";
import {
  Database,
  Factory,
  Gauge,
  Users,
  UserCheck,
  Tags,
  Layers,
  Percent,
  Map,
  MapPin,
  Route as RouteIcon,
  AlertTriangle,
  TrendingUp,
  MapPinned,
  Truck,
  ShoppingCart,
  ClipboardList,
  PackagePlus,
  Megaphone,
  BarChart3,
  Plane,
  Mail,
  Inbox,
  DollarSign,
  LayoutDashboard,
  ArrowDownCircle,
  ArrowUpCircle,
  ListTree,
  Building2,
  Building,
  HeartHandshake,
  Wallet,
  Landmark,
  Activity,
  CalendarCheck,
  Radio,
  Wrench,
  FileText,
  FileUp,
  Package as PackageIcon,
  GraduationCap,
  UserCog,
  SlidersHorizontal,
  Settings,
  Sparkles,
  Telescope,
  Handshake,
  GitCompareArrows,
  Cake,
  Newspaper,
  Sigma,
  PackageSearch,
  ListChecks,
  Target,
  BadgePercent,
} from "lucide-react";
import type { WindowKey } from "@/lib/mdi";

export type MenuItem = {
  label: string;
  icon: ComponentType<{ className?: string }>;
  window?: WindowKey;
  /** Optional pre-selected tab key (used by central-relatorios). */
  ctx?: unknown;
  /** Gate de entitlement (avaliado no MegaMenu contra o auth store). */
  requires?: "iris" | "crm" | "bi" | "master" | "gerencia" | "integracoes";
  /** Ação que não é janela MDI: abre o CRM (Customers) em outra aba, com link assinado. */
  acao?: "abrir-crm";
  /**
   * Uma linha dizendo o que o módulo FAZ — não o que ele é.
   *
   * Estrutura adotada do menu do app Clínicas (Hamilton, 2026-08-05: *"achei
   * melhor que o nosso... olhe a ESTRUTURA, as cores seguem as nossas"*). Lá
   * cada item explica ("Cadastro, anamnese, sessões e fotos") e isso mata a
   * dúvida de "o que era isso mesmo?" sem precisar abrir.
   *
   * Também é o que a BUSCA varre junto com o rótulo: quem digita "desconto"
   * acha "Grupos Descontos" pelo nome e "Tabela de Preços" pela descrição.
   */
  desc?: string;
};

export type MenuCategory = {
  label: string;
  icon: ComponentType<{ className?: string }>;
  tone: "iris" | "petrol" | "risk" | "attention" | "neutral";
  items: MenuItem[];
};

export const MENU_CATEGORIES: MenuCategory[] = [
  {
    label: "Cadastros",
    icon: Database,
    tone: "iris",
    items: [
      {
        label: "Indústrias",
        icon: Factory,
        desc: "As marcas que você representa e a política de cada uma",
        window: "industrias-crud",
      },
      {
        label: "Clientes",
        icon: Users,
        desc: "A carteira: ficha, condições por indústria, portal",
        window: "clientes-crud",
      },
      {
        label: "Promoções do cliente",
        icon: BadgePercent,
        desc: "Preço ou desconto combinado por produto e período",
        window: "promo-cliente-crud",
      },
      {
        label: "Vendedores",
        icon: UserCheck,
        desc: "Equipe, metas, vínculos com indústria e região",
        window: "vendedores-crud",
      },
      {
        label: "Tabela de Preços",
        icon: Tags,
        desc: "Listas por indústria, reajuste e importação",
        window: "tabela-precos",
      },
      {
        label: "Grupos de Produtos",
        icon: Layers,
        desc: "Classificação do catálogo e percentual próprio",
        window: "grupos-crud",
      },
      {
        label: "Grupos Descontos",
        icon: Percent,
        desc: "Cascatas de desconto reaproveitáveis",
        window: "grupo-desc-crud",
      },
      {
        label: "Regiões",
        icon: Map,
        desc: "Territórios e as cidades que cada um cobre",
        window: "regioes-crud",
      },
      {
        label: "Setores / Bairros",
        icon: MapPin,
        desc: "Subdivisões de cidade para roteiro",
        window: "setores-crud",
      },
      // ⏸️ ITINERÁRIOS e ÁREA DE ATUAÇÃO — fora do V2 por DECISÃO, não por atraso.
      //
      // Hamilton, 2026-08-04: sobre itinerários, *"essa precisamos pensar mais"*;
      // área de atuação ficou parada porque a tabela mestra é GLOBAL
      // (`public.area_atu`, compartilhada pelos 31 tenants) e o desenho no V2
      // ainda é decisão dele (global admin-only × por tenant × read-only).
      //
      // 🔴 Por que a `window` saiu daqui (2026-08-05, ele mesmo apontou): com ela
      // ligada, o menu mostrava os dois SEM o selo "ainda não" — ou seja,
      // anunciava como prontos. E medindo: nenhum dos dois está montado no
      // backend V2 nem no proxy, então a janela abria e chamava o **V1**.
      // Fingir prontidão é o oposto do que a gente vem fazendo o tempo todo.
      // Quando a decisão sair e o módulo for portado, é só devolver o `window`.
      {
        // ✅ V2-nativo desde 2026-08-05 — e é módulo NOVO, não porte. Ver o
        // cabeçalho de `RoteirosWindow.tsx`: o V1 pedia cadastro antes de
        // entregar valor (10 itinerários em 35 tenants); este abre com os
        // roteiros já montados, ordenados por dinheiro em risco.
        // 🔴 O NOME É O DO REP, NÃO O MEU. Eu tinha trocado por "Por onde
        // viajar" achando que comunicava melhor a inversão — e o efeito medido
        // foi Hamilton abrir o menu e dizer *"não achei a rota"* (2026-08-05).
        // A TELA é nova; o CONCEITO é o mesmo, e rótulo novo custa
        // retreinamento em 31 tenants. Quem explica o que mudou é a DESCRIÇÃO,
        // não o rótulo. Regra que fica: vocabulário do REP não se troca por
        // iniciativa minha.
        label: "Itinerários de Visita",
        icon: RouteIcon,
        desc: "Roteiros prontos, ordenados por quem está indo embora",
        window: "roteiros",
      },
      {
        // ✅ V2-nativo desde 2026-08-05 (Hamilton: "finalize a área de atuação
        // antes de focarmos no Itinerários"). Catálogo FECHADO: leitura livre,
        // escrita só de superadmin — ver o controller pro porquê.
        label: "Área de Atuação",
        icon: MapPinned,
        desc: "Segmentos de mercado que o cliente atende",
        window: "areas-crud",
      },
      {
        label: "Transportadoras",
        icon: Truck,
        desc: "Quem entrega o pedido",
        window: "transportadoras-crud",
      },
    ],
  },
  {
    label: "Movimentações",
    icon: ShoppingCart,
    tone: "petrol",
    items: [
      {
        label: "Pedidos de Venda",
        icon: ShoppingCart,
        desc: "Montar, conferir e transmitir à indústria",
        window: "pedidos",
      },
      {
        label: "Rascunhos de pedido",
        icon: ClipboardList,
        desc: "O que ficou em andamento: abrir ou descartar",
        window: "pedido-rascunhos",
      },
      {
        label: "Fila de consolidação",
        icon: Layers,
        desc: "Pedidos aguardando consolidação × pedido mínimo",
        window: "pedido-fila",
      },
      {
        label: "Conferir pedido em PDF",
        icon: FileText,
        desc: "Ler itens e conferir o catálogo antes de transmitir",
        window: "previa-pedido-pdf",
      },
      {
        label: "Importar para o pedido",
        icon: FileUp,
        desc: "Colar colunas, TXT, CSV, Excel ou XML da NF-e: confere e vira rascunho",
        window: "pedido-importar",
      },
      { label: "Carrinho em Lote", icon: PackagePlus, desc: "Vários clientes, um mesmo pedido" },
      {
        label: "Campanhas",
        icon: Megaphone,
        desc: "Ações comerciais por período: meta do histórico e andamento",
        window: "campanhas",
      },
      {
        label: "Despesas de Viagem",
        icon: Plane,
        desc: "Prestação de contas de campo: lançar e somar por categoria",
        window: "despesas",
      },
      {
        label: "Envio de Emails",
        icon: Mail,
        desc: "Disparo para a carteira, uma mensagem para cada cliente",
        window: "envio-emails",
        requires: "integracoes",
      },
      {
        label: "Central de E-mails",
        icon: Inbox,
        desc: "Ler a caixa de entrada sem sair do RepOne",
        window: "central-emails",
        requires: "integracoes",
      },
    ],
  },
  {
    label: "Financeiro",
    icon: DollarSign,
    tone: "attention",
    items: [
      {
        label: "Dashboard Hub",
        icon: LayoutDashboard,
        desc: "Visão geral do financeiro e atalhos",
        window: "fin-dashboard",
        requires: "master",
      },
      {
        label: "Contas a Receber",
        icon: ArrowDownCircle,
        desc: "O que entra: vendas e recebimentos",
        window: "contas-receber",
        requires: "master",
      },
      {
        label: "Contas a Pagar",
        icon: ArrowUpCircle,
        desc: "O que sai: compromissos e fornecedores",
        window: "contas-pagar",
        requires: "master",
      },
      {
        label: "Livro Caixa",
        icon: Wallet,
        desc: "Ledger de caixa e bancos",
        window: "livro-caixa",
        requires: "master",
      },
      {
        label: "DRE Gerencial",
        icon: FileText,
        desc: "Resultado do mês, linha a linha",
        window: "dre",
        requires: "master",
      },
      {
        label: "Fluxo de Caixa",
        icon: Activity,
        desc: "Entradas × saídas ao longo do tempo",
        window: "fluxo-caixa",
        requires: "master",
      },
      {
        label: "Pagamentos Consolidado",
        icon: Layers,
        desc: "Contas a pagar por centro de custo",
        window: "pagamentos-consolidado",
        requires: "master",
      },
      {
        label: "Plano de Contas",
        icon: ListTree,
        desc: "Estrutura de receitas e despesas",
        window: "fin-plano-contas",
        requires: "master",
      },
      {
        label: "Centro de Custo",
        icon: Building2,
        desc: "Classificação das despesas",
        window: "fin-centro-custo",
        requires: "master",
      },
      {
        label: "Clientes",
        icon: Users,
        desc: "Cadastro financeiro de quem paga",
        window: "fin-clientes",
        requires: "master",
      },
      {
        label: "Fornecedores",
        icon: Building,
        desc: "Cadastro financeiro de quem recebe",
        window: "fin-fornecedores",
        requires: "master",
      },
      {
        /* P4 (Hamilton, 24/11/2026): no Financeiro, SÓ administrador, antes da NFS-e. Para o REP, nunca (lei VENDAS). */
        label: "Conta-corrente das representadas",
        icon: Landmark,
        desc: "O que cada indústria deve ao escritório, mês a mês, pelas notas",
        window: "fin-conta-corrente",
        requires: "master",
      },
    ],
  },
  {
    label: "CRM",
    icon: HeartHandshake,
    tone: "iris",
    items: [
      // O menu CRM tem UMA opção: chamar o Customers (Hamilton, 04/12/2026). O Radar do próprio RepOne saiu do menu;
      // a janela «crm» continua existindo (a home ainda a abre).
      // Carteira, Atividades, Relacionamentos, Visitas, Campo Ao Vivo e Aftermarket saíram do menu
      // (24/11/2026): são do Customers (visita, follow-up, sell-out, promotor) — item apagado
      // anunciaria uma promessa já decidida para o outro produto.
      {
        label: "CRM",
        icon: Handshake,
        desc: "Visitas, follow-ups e sell-out da equipe de campo — abre em outra aba",
        acao: "abrir-crm",
        requires: "crm",
      },
    ],
  },
  // Os MAPAS (o menu "Estatísticos" do V1, refeito): menu próprio — não são relatórios de listagem, são respostas
  // ("quanto vendi", "quem parou", "o que falta no pedido dele"). Hamilton, 2026-10-19.
  {
    label: "Estatísticos",
    icon: Sigma,
    tone: "petrol",
    items: [
      {
        label: "Mapa de Vendas",
        icon: Sigma,
        desc: "Quanto vendeu, por indústria, cliente, mês… com Curva ABC, comparação entre anos e Excel",
        window: "estatisticas-vendas",
      },
      {
        label: "Metas por Indústria",
        icon: Target,
        desc: "Como cada indústria está contra a meta: quanto já vendeu, quanto falta e onde o ritmo do mês deve chegar",
        window: "mapa-metas",
        /* o servidor devolve 403 (sigilo de meta) a quem não vê a carteira inteira: o REP nem vê o item */
        requires: "gerencia",
      },
      {
        label: "Ponte trimestral",
        icon: TrendingUp,
        desc: "De onde veio e para onde foi o dinheiro de um trimestre para o seguinte: quem entrou, cresceu, diminuiu e saiu",
        window: "ponte-trimestral",
      },
      {
        label: "Portfólio do cliente",
        icon: PackageSearch,
        desc: "O que o cliente compra, o que comprava e parou, e o que nunca comprou do catálogo de uma indústria",
        window: "portfolio-cliente",
      },
      {
        label: "Mapa de Pedidos",
        icon: ListChecks,
        desc: "Os pedidos do período por indústria, com o que está em aberto há dias sem faturar",
        window: "mapa-pedidos",
      },
      {
        label: "Mapa de Oportunidades",
        icon: Telescope,
        desc: "O que os clientes parecidos com ele compram e ele não — com a leitura da IRIS",
        window: "mapa-oportunidades",
      },
      {
        label: "Comparativo de Clientes",
        icon: GitCompareArrows,
        desc: "Dois clientes (ou redes) lado a lado: o que um leva e o outro não, item a item",
        window: "comparativo-clientes",
      },
      {
        /* O Radar de Vendas mora em Estatísticos (Hamilton, 2026-10-21) — saiu do menu BI do cabeçalho.
           Acesso do BI: gerência ou acima (requires "bi", D-09 de 04/12/2026) e a tela "bi" do grupo de usuário. */
        label: "Radar de Vendas",
        icon: Gauge,
        desc: "O que vender quando chegar lá: a marca que o cliente largou, ordenada pelo dinheiro em jogo",
        window: "bi-radar-vendas",
        requires: "bi",
      },
      {
        /* Fechamento do mês (D-PF-01, 2026-11-25): o retrato do mês contra o mesmo ponto + a fila "de sempre que
           faltou". Mora em Estatísticos, junto da Carteira em Risco (uma diz o mês, a outra quem está indo embora). */
        label: "Fechamento do mês",
        icon: CalendarCheck,
        desc: "O mês contra o mesmo ponto do mês passado e quem costuma comprar e ainda não comprou",
        window: "fechamento",
      },
      {
        /* ✅ V2-nativo (2026-08-26) — a FILA de quem está indo embora.
           Mora em Estatísticos (Hamilton, 2026-10-19: "todos os mapas devem ficar
           em Estatísticos, esse é o padrão"); os Itinerários seguem em Cadastros.
           Uma diz QUEM está sangrando, a outra diz POR ONDE passar.
           "Carteira" é a palavra dele — `repcrm` está queimado (existe um
           schema repcrm_* de OUTRO produto em ~20 tenants do basesales). */
        label: "Carteira em Risco",
        icon: AlertTriangle,
        desc: "Quem está indo embora, ordenado por dinheiro",
        window: "carteira",
      },
      {
        /* ✅ V2-nativo (2026-08-27) — a Entrega 5 da Carteira, que rodava sem
           tela desde o dia 26. Fica colado na Carteira em Risco porque os dois
           se completam: aquela diz QUEM está indo embora, esta diz O QUE o
           cliente fez com o que já levou. */
        label: "Giro do Cliente",
        icon: TrendingUp,
        desc: "Sell-in x sell-out: quem vende sem repor com você",
        window: "sellout",
      },
    ],
  },
  // BI saiu do ⌘M geral (Hamilton, 2026-07-06): abre da gerência para cima (D-09),
  // vive num menu PRÓPRIO no header (podeUsarBi, ver routes/index.tsx TopBar) — não aqui.
  {
    label: "Utilitários",
    icon: Settings,
    tone: "neutral",
    items: [
      {
        /* 04/12/2026 (Hamilton): o que precisa estar preenchido para os mapas, o BI e a IRIS funcionarem inteiros —
           em agregado, nunca registro a registro. A IRIS lê a mesma conta (`prontidao_dos_cadastros`). */
        label: "Check-list dos cadastros",
        icon: ListChecks,
        desc: "O que falta preencher para o sistema e a IRIS funcionarem inteiros",
        window: "checklist-cadastros",
      },
      {
        label: "Catálogo Digital",
        icon: PackageIcon,
        desc: "O catálogo que o cliente vê",
        window: "catalogo",
      },
      {
        label: "Centro de Aprendizado",
        icon: GraduationCap,
        desc: "Podcasts e manual — como usar o sistema",
        window: "aprendizado",
      },
      {
        label: "Usuários",
        icon: UserCog,
        desc: "Quem entra e com qual perfil",
        window: "usuarios",
        requires: "master",
      },
      {
        label: "Parâmetros",
        icon: SlidersHorizontal,
        desc: "Preferências de pedido, digitação e e-mail",
        window: "parametros",
      },
      {
        /* "Configurações" virou "Dados da Empresa" (Hamilton, 2026-08-30):
           o nome antigo não distinguia de "Parâmetros", que é preferência do
           usuário. Dois rótulos vagos viraram dois que se explicam. */
        label: "Dados da Empresa",
        icon: Building2,
        desc: "CNPJ, endereço, logotipo e regra de carteira",
        window: "empresa",
        /* a rota exige nível MASTER: para os demais daria 403 */
        requires: "master",
      },
      /* Item removido em 2026-08-25: a IRIS agora abre por Ctrl+K, do chrome,
         e é para TODOS os usuários que logam (decisão de Hamilton — o V2 é
         vendido integralmente, sem cortes). Não há mais entrada de menu. */
      {
        label: "Minha Agenda",
        icon: CalendarCheck,
        desc: "Suas tarefas e compromissos, com aviso na tela",
        window: "agenda",
      },
      {
        /* Raspa R1 (30/11/2026): o «Aniversariantes por período» da home do V1, com Excel. */
        label: "Aniversariantes",
        icon: Cake,
        desc: "Quem faz aniversário no período — clientes e indústrias, com telefone e Excel",
        window: "aniversariantes",
      },
      {
        /* Raspa R1: as notícias que a SoftHam publica (a «Central de Novidades» do V1); também no sino do topo. */
        label: "Novidades da SoftHam",
        icon: Newspaper,
        desc: "O que mudou no RepOne, avisos e tutoriais",
        window: "noticias",
      },
      {
        /* O painel do BI nativo (espelho do repone-bi, janela MDI sob demanda). Gate: gerência ou acima ("bi") + tela
           "bi" do grupo. O antigo "BI" por link assinado foi removido em 03/11/2026 (F8). */
        label: "BI · Painel",
        icon: BarChart3,
        desc: "Os números da empresa em abas, nesta janela: hoje, indústrias, clientes, curva ABC, metas",
        window: "bi",
        requires: "bi",
      },
    ],
  },
];

export const TONE_STYLES: Record<
  MenuCategory["tone"],
  { chip: string; dot: string; hover: string }
> = {
  iris: { chip: "text-iris", dot: "bg-iris", hover: "group-hover:text-iris" },
  petrol: { chip: "text-foreground", dot: "bg-petrol", hover: "group-hover:text-foreground" },
  risk: { chip: "text-risk", dot: "bg-risk", hover: "group-hover:text-risk" },
  attention: { chip: "text-attention", dot: "bg-attention", hover: "group-hover:text-attention" },
  neutral: {
    chip: "text-muted-foreground",
    dot: "bg-muted-foreground",
    hover: "group-hover:text-foreground",
  },
};

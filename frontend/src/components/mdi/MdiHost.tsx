import {
  CalendarCheck,
  ShoppingCart,
  Users,
  DollarSign,
  Calendar,
  Plus,
  Sparkles,
  Package,
  Building2,
  Radar as RadarIcon,
  ClipboardList,
  SlidersHorizontal,
  UserCog,
  GraduationCap,
  Sigma,
  PackageSearch,
  ListChecks,
  Telescope,
  GitCompareArrows,
  BarChart3,
  Target,
  Megaphone,
  Plane,
  Mail,
  Inbox,
} from "lucide-react";
import * as React from "react";
import { MdiProvider, type WindowDef } from "@/lib/mdi";
import { MdiWindow } from "./MdiWindow";
import { MdiTaskbar } from "./MdiTaskbar";
import { MegaMenu } from "@/components/nav/MegaMenu";
import { SidebarMenu } from "@/components/nav/SidebarMenu";
import { useMdi } from "@/lib/mdi";
import { AgendaDiaWindow } from "./AgendaDiaWindow";
import { AvisosAgenda } from "@/components/agenda/AvisosAgenda";
import { agendaForm } from "@/lib/forms/AgendaForm";
import { campanhaForm } from "@/lib/forms/CampanhaForm";
import { DespesasWindow } from "./DespesasWindow";
import { EnvioEmailsWindow } from "./EnvioEmailsWindow";
import { CentralEmailsWindow } from "./CentralEmailsWindow";
import { PedidoVisualizarWindow, PedidoWindow } from "./PedidoWindow";
import { PedidosListaWindow } from "./PedidosListaWindow";
import { RascunhosPedidoWindow } from "./pedidos/RascunhosPedidoWindow";
import { FilaConsolidacaoWindow } from "./pedidos/FilaConsolidacaoWindow";
import { IrisPedidoWindow } from "./pedidos/IrisPedidoWindow";
import { ImportarPedidoWindow } from "./pedidos/ImportarPedidoWindow";
import { ClientesCrudWindow } from "./ClientesCrudWindow";
import { CrudWindow } from "./CrudWindow";
import { PriceTableWindow } from "./PriceTableWindow";
import { PreviaPedidoPdfWindow } from "./PreviaPedidoPdfWindow";
import { PedidoPdfWindow } from "./PedidoPdfWindow";
import { CatalogoWindow } from "./CatalogoWindow";
import { CrmWindow } from "./CrmWindow";
import { RoteirosWindow } from "./RoteirosWindow";
import { CarteiraRiscoWindow } from "./CarteiraRiscoWindow";
import { FechamentoWindow } from "./FechamentoWindow";
import { SelloutWindow } from "./SelloutWindow";
import { BiRadarVendasWindow } from "./BiRadarVendasWindow";
import { BiPainelCarregando } from "./BiPainelCarregando";
import { CotacoesPendentesWindow } from "./relatorios/CotacoesPendentesWindow";
import { EstatisticasVendasWindow } from "./EstatisticasVendasWindow";
import { PonteTrimestralWindow } from "./PonteTrimestralWindow";
import { MapaMetasWindow } from "./MapaMetasWindow";
import { PortfolioClienteWindow } from "./PortfolioClienteWindow";
import { MapaPedidosWindow } from "./MapaPedidosWindow";
import { MapaOportunidadesWindow } from "./MapaOportunidadesWindow";
import { ComparativoClientesWindow } from "./ComparativoClientesWindow";
import { EmpresaWindow } from "./EmpresaWindow";
import { ParametrosWindow } from "./ParametrosWindow";
import { UsuariosWindow } from "./UsuariosWindow";
import { AprendizadoWindow } from "./AprendizadoWindow";
import { EvolucaoVendasWindow } from "./bi/EvolucaoVendasWindow";
import { LivroCaixaWindow } from "./LivroCaixaWindow";
import { ContaCorrenteRepresentadasWindow } from "./fin/ContaCorrenteRepresentadasWindow";
import { ContasPagarWindow, ContasReceberWindow } from "./ContasWindow";
import {
  FinDashboardWindow,
  DREWindow,
  FluxoCaixaWindow,
  PagamentosConsolidadoWindow,
} from "./FinanceiroRelatorios";
import {
  centroCustoForm,
  planoContasForm,
  finClienteForm,
  finFornecedorForm,
  maskCpfCnpj,
} from "@/lib/forms/financeiroForms";
import { transportadoraForm } from "@/lib/forms/TransportadoraForm";
import {
  setorForm,
  regiaoForm,
  grupoForm,
  grupoDescForm,
  areaAtuForm,
} from "@/lib/forms/cadastrosSimples";
import { vendedorForm } from "@/lib/forms/VendedorForm";
import { industriaForm } from "@/lib/forms/IndustriaForm";
import { promoClienteForm } from "@/lib/forms/PromoClienteForm";
import {
  Truck,
  MapPin,
  Map as MapIcon,
  Layers,
  Percent,
  UserCheck,
  Factory,
  MapPinned,
  Route as RouteIcon,
  AlertTriangle,
  Tags,
  Wallet,
  Landmark,
  ArrowUpCircle,
  ArrowDownCircle,
  LayoutDashboard,
  FileText,
  Activity,
  TrendingUp,
  Cake,
  Newspaper,
  BadgePercent,
  FileUp,
} from "lucide-react";
import { AniversariantesWindow } from "./AniversariantesWindow";
import { ChecklistCadastrosWindow } from "./ChecklistCadastrosWindow";
import { NoticiasWindow } from "./NoticiasWindow";

/* O painel do BI só desce quando alguém abre a janela (chunk separado). A janela minimizada continua montada: ela
   recebe `minimized` e pausa a rede. */
const BiPainelLazy = React.lazy(() => import("./bi/painel/BiPainelWindow"));
function BiPainelWindow(props: { minimized?: boolean }) {
  return (
    <React.Suspense fallback={<BiPainelCarregando />}>
      <BiPainelLazy {...props} />
    </React.Suspense>
  );
}

/** Transportadoras — CRUD 100% herdado: classe + esta declaração, nada mais. */
function TransportadorasCrudWindow() {
  return (
    <CrudWindow
      form={transportadoraForm}
      icon={Truck}
      searchPlaceholder="Nome, CNPJ ou cidade…"
      hero={{
        image: "/cadastros-hero/transportadoras.webp",
        description: "Quem leva o pedido até o balcão do cliente.",
      }}
      listColumns={[
        { key: "nome", label: "Transportadora", width: 260, avatar: true },
        { key: "cnpj", label: "CNPJ", mono: true, width: 170 },
        { key: "cidade", label: "Cidade", width: 180 },
        { key: "uf", label: "UF", align: "center", width: 70 },
        { key: "fone", label: "Telefone", mono: true, width: 150 },
      ]}
    />
  );
}

/* CRUDs simples — cada um é só uma declaração sobre a CrudWindow genérica. */
function SetoresCrudWindow() {
  return (
    <CrudWindow
      form={setorForm}
      icon={MapPin}
      searchPlaceholder="Nome do setor…"
      hero={{
        image: "/cadastros-hero/setores.webp",
        description: "Bairros e setores que organizam o roteiro de visitas.",
      }}
      listColumns={[
        { key: "nome", label: "Setor / Bairro", width: 280, avatar: true },
        { key: "ordem", label: "Ordem", align: "center", mono: true, width: 90 },
        { key: "ativo", label: "Ativo", align: "center", width: 90 },
      ]}
    />
  );
}
function RegioesCrudWindow() {
  return (
    <CrudWindow
      form={regiaoForm}
      icon={MapIcon}
      searchPlaceholder="Descrição…"
      hero={{
        image: "/cadastros-hero/regioes.webp",
        description: "As regiões que desenham o mapa da representação.",
      }}
      listColumns={[{ key: "descricao", label: "Região", width: 320, avatar: true }]}
    />
  );
}
function GruposCrudWindow() {
  return (
    <CrudWindow
      form={grupoForm}
      icon={Layers}
      exportarExcel={{ nomeArquivo: "grupos-de-produtos" }}
      searchPlaceholder="Nome do grupo…"
      hero={{
        image: "/cadastros-hero/pecas.webp",
        description: "Famílias de produtos por indústria.",
      }}
      listColumns={[
        {
          key: "id",
          label: "Cód.",
          mono: true,
          width: 90,
          format: (v) => (v ? `#${v.padStart(3, "0")}` : "—"),
        },
        { key: "nome", label: "Grupo de produtos", width: 300, avatar: true },
        {
          key: "percomiss",
          label: "% comissão",
          align: "right",
          mono: true,
          width: 120,
          soMaster: true,
        },
        {
          key: "usaPercomiss",
          label: "Comissão própria",
          align: "center",
          width: 150,
          soMaster: true,
          format: (v) => (v === "true" ? "Sim" : "Não"),
        },
      ]}
    />
  );
}
function GrupoDescCrudWindow() {
  return (
    <CrudWindow
      form={grupoDescForm}
      icon={Percent}
      searchPlaceholder="GID ou nome…"
      hero={{
        image: "/cadastros-hero/pecas.webp",
        description: "Cascatas de desconto prontas para aplicar no pedido.",
      }}
      listColumns={[
        { key: "gid", label: "Identificador", mono: true, width: 130, avatar: true },
        { key: "nome", label: "Descrição", width: 280 },
        { key: "niveis", label: "Níveis de desconto", mono: true, width: 260, sortable: false },
      ]}
    />
  );
}

/** Raspa R3b — Promoção do cliente (091 do V1): CRUD herdado (a mesma janela de Clientes, dona do cadastro); excluir =
 *  desativar (soft, seletor Ativas/Inativas/Todas). A pele com ficha em gaveta é do Financeiro (identidadeFinanceiro.test). */
function PromoClienteCrudWindow() {
  return (
    <CrudWindow
      form={promoClienteForm}
      icon={BadgePercent}
      hasStatus
      searchPlaceholder="Cliente, indústria ou descrição…"
      hero={{
        image: "/cadastros-hero/pecas.webp",
        description: "Preço ou desconto combinado com o cliente, por produto e por período.",
      }}
      listColumns={[
        { key: "clienteNome", label: "Cliente", width: 200, avatar: true },
        { key: "industriaNome", label: "Indústria", width: 140 },
        { key: "modoRotulo", label: "Tipo", width: 170 },
        { key: "vigencia", label: "Vigência", mono: true, width: 190 },
        { key: "situacao", label: "Situação", width: 100 },
        { key: "itens", label: "Itens", mono: true, align: "right", width: 70 },
        { key: "descricao", label: "Descrição", width: 180 },
      ]}
    />
  );
}

function VendedoresCrudWindow() {
  return (
    <CrudWindow
      form={vendedorForm}
      icon={UserCheck}
      searchPlaceholder="Nome, cidade ou e-mail…"
      hero={{
        image: "/cadastros-hero/vendedores.webp",
        description: "A equipe que está na estrada vendendo em seu nome.",
      }}
      listColumns={[
        { key: "nome", label: "Vendedor", width: 260, avatar: true },
        { key: "cidade", label: "Cidade", width: 180 },
        { key: "fone1", label: "Telefone", mono: true, width: 150 },
        { key: "status", label: "Status", align: "center", width: 100 },
      ]}
    />
  );
}

function IndustriasCrudWindow({ ctx }: { ctx?: unknown }) {
  return (
    <CrudWindow
      abrirCodigo={(ctx as { abrirCodigo?: string } | undefined)?.abrirCodigo}
      abrirChave={(ctx as { abrirEm?: number } | undefined)?.abrirEm}
      form={industriaForm}
      icon={Factory}
      tema="iris-escuro"
      hasStatus
      exportarExcel={{ nomeArquivo: "industrias" }}
      searchPlaceholder="Nome ou CNPJ…"
      hero={{
        image: "/cadastros-hero/industrias.webp",
        description: "As marcas que você representa — política comercial e catálogo.",
      }}
      listColumns={[
        { key: "nomeReduzido", label: "Indústria", width: 200, avatar: true },
        { key: "razao", label: "Razão social", width: 260 },
        { key: "cnpj", label: "CNPJ", mono: true, width: 170 },
        { key: "percom", label: "% com.", align: "right", mono: true, width: 100, soMaster: true },
        { key: "status", label: "Situação", align: "center", width: 110 },
      ]}
    />
  );
}

function AreasAtuacaoCrudWindow() {
  return (
    <CrudWindow
      form={areaAtuForm}
      icon={MapPinned}
      searchPlaceholder="Descrição da área…"
      hero={{
        image: "/cadastros-hero/territorio.webp",
        description: "As áreas de atuação que o cliente marca na ficha.",
      }}
      listColumns={[
        { key: "descricao", label: "Área de atuação", width: 320, avatar: true },
        {
          key: "disponivel",
          label: "Disponível",
          align: "center",
          width: 120,
          format: (v) => (v === "false" ? "Não" : "Sim"),
        },
      ]}
    />
  );
}

/** Campanhas (Onda 3) — CRUD herdado (CrudWindow padrão); a meta e o andamento vêm do servidor (painel da seção «Simulação»). */
const TIPO_ROTULO: Record<string, string> = {
  CRESCIMENTO: "Crescimento",
  MIX: "Mix",
  POSITIVACAO: "Positivação",
  VOLUME: "Volume",
};
const STATUS_ROTULO: Record<string, string> = {
  SIMULACAO: "Simulação",
  ATIVA: "Ativa",
  CONCLUIDA: "Concluída",
  CANCELADA: "Cancelada",
};
function CampanhasWindow() {
  return (
    <CrudWindow
      form={campanhaForm}
      icon={Megaphone}
      rotuloSecao="Movimentações"
      searchPlaceholder="Campanha, cliente ou indústria…"
      hero={{
        description:
          "Ações comerciais por período: meta calculada do histórico e andamento ao vivo.",
      }}
      listColumns={[
        { key: "id", label: "Cód.", mono: true, width: 70, sortVal: (v) => Number(v) || 0 },
        { key: "descricao", label: "Campanha", width: 230 },
        { key: "clienteNome", label: "Cliente", width: 170 },
        { key: "industriaNome", label: "Indústria", width: 140 },
        { key: "tipo", label: "Tipo", width: 110, format: (v) => TIPO_ROTULO[v] ?? v },
        { key: "status", label: "Situação", width: 110, format: (v) => STATUS_ROTULO[v] ?? v },
        {
          key: "campIni",
          label: "Período",
          mono: true,
          width: 170,
          format: (v, r) =>
            v
              ? `${v.split("-").reverse().join("/")} a ${r.campFim.split("-").reverse().join("/")}`
              : "—",
        },
        {
          key: "metaValor",
          label: "Meta",
          align: "right",
          mono: true,
          width: 140,
          format: (v, r) =>
            r.tipo === "CRESCIMENTO"
              ? v
                ? `R$ ${v}`
                : "sem meta"
              : r.metaQtd
                ? `${r.metaQtd} un.`
                : "sem meta",
        },
      ]}
    />
  );
}

function AgendaCrudWindow({ ctx }: { ctx?: unknown }) {
  return (
    <CrudWindow
      abrirCodigo={(ctx as { abrirCodigo?: string } | undefined)?.abrirCodigo}
      abrirChave={(ctx as { abrirEm?: number } | undefined)?.abrirEm}
      form={agendaForm}
      icon={Calendar}
      searchPlaceholder="Título ou cliente…"
      listColumns={[
        { key: "data", label: "Data", mono: true, width: 120 },
        { key: "horaInicio", label: "Hora", mono: true, width: 80 },
        { key: "titulo", label: "O que é", width: 320 },
        { key: "clienteNome", label: "Cliente", width: 200 },
        { key: "tipo", label: "Tipo", width: 110 },
        { key: "status", label: "Situação", width: 120 },
      ]}
    />
  );
}

/* ————————— Financeiro: fundações (CRUDs herdados) ————————— */
function FinCentroCustoWindow() {
  return (
    <CrudWindow
      form={centroCustoForm}
      tema="fin"
      exportarExcel={{ nomeArquivo: "centro-de-custo" }}
      icon={Wallet}
      searchPlaceholder="Código ou descrição…"
      hero={{ description: "Os centros de custo que classificam receitas e despesas." }}
      listColumns={[
        { key: "codigo", label: "Código", mono: true, width: 120 },
        { key: "descricao", label: "Centro de custo", width: 360, avatar: true },
        {
          key: "ativo",
          label: "Situação",
          align: "center",
          width: 110,
          format: (v) => (v === "false" ? "Inativo" : "Ativo"),
        },
      ]}
    />
  );
}

function FinPlanoContasWindow() {
  return (
    <CrudWindow
      form={planoContasForm}
      tema="fin"
      exportarExcel={{ nomeArquivo: "plano-de-contas" }}
      icon={Landmark}
      searchPlaceholder="Código ou descrição…"
      hero={{ description: "A estrutura de receitas e despesas — base do DRE." }}
      listColumns={[
        {
          key: "codigo",
          label: "Código",
          mono: true,
          width: 160,
          format: (v, r) => "  ".repeat(Math.max(0, Number(r.nivel) - 1)) + v,
        },
        { key: "descricao", label: "Conta", width: 300, avatar: true },
        {
          key: "tipo",
          label: "Tipo",
          align: "center",
          width: 120,
          format: (v) => (v === "R" ? "Receita" : "Despesa"),
        },
        { key: "nivel", label: "Nível", align: "center", width: 80, mono: true },
        {
          key: "ativo",
          label: "Situação",
          align: "center",
          width: 100,
          format: (v) => (v === "false" ? "Inativo" : "Ativo"),
        },
      ]}
    />
  );
}

function FinClientesWindow() {
  return (
    <CrudWindow
      form={finClienteForm}
      tema="fin"
      icon={Users}
      searchPlaceholder="Nome ou CPF/CNPJ…"
      hero={{ description: "Os clientes do financeiro — vínculo das contas a receber." }}
      listColumns={[
        {
          key: "tipoPessoa",
          label: "Tipo",
          align: "center",
          width: 70,
          format: (v) => (v === "F" ? "PF" : "PJ"),
        },
        {
          key: "cpfCnpj",
          label: "CPF / CNPJ",
          mono: true,
          width: 170,
          format: (v) => maskCpfCnpj(v),
        },
        { key: "nomeRazao", label: "Razão social / Nome", width: 260, avatar: true },
        { key: "nomeFantasia", label: "Nome fantasia", width: 200 },
        { key: "cidade", label: "Cidade", width: 150 },
        { key: "uf", label: "UF", align: "center", width: 60 },
        { key: "telefone", label: "Telefone", mono: true, width: 140 },
        {
          key: "ativo",
          label: "Situação",
          align: "center",
          width: 100,
          format: (v) => (v === "false" ? "Inativo" : "Ativo"),
        },
      ]}
    />
  );
}

function FinFornecedoresWindow() {
  return (
    <CrudWindow
      form={finFornecedorForm}
      tema="fin"
      icon={Building2}
      searchPlaceholder="Nome ou CPF/CNPJ…"
      hero={{ description: "Os fornecedores do financeiro — vínculo das contas a pagar." }}
      listColumns={[
        {
          key: "tipoPessoa",
          label: "Tipo",
          align: "center",
          width: 70,
          format: (v) => (v === "F" ? "PF" : "PJ"),
        },
        {
          key: "cpfCnpj",
          label: "CPF / CNPJ",
          mono: true,
          width: 170,
          format: (v) => maskCpfCnpj(v),
        },
        { key: "nomeRazao", label: "Razão social / Nome", width: 260, avatar: true },
        { key: "nomeFantasia", label: "Nome fantasia", width: 200 },
        { key: "cidade", label: "Cidade", width: 150 },
        { key: "uf", label: "UF", align: "center", width: 60 },
        { key: "telefone", label: "Telefone", mono: true, width: 140 },
        {
          key: "ativo",
          label: "Situação",
          align: "center",
          width: 100,
          format: (v) => (v === "false" ? "Inativo" : "Ativo"),
        },
      ]}
    />
  );
}

export const MDI_REGISTRY: WindowDef[] = [
  {
    key: "crm",
    title: "CRM · Radar",
    subtitle: "O plano de campo de hoje",
    icon: RadarIcon,
    component: CrmWindow,
    defaultSize: { w: 1100, h: 720 },
    singleton: true,
  },
  {
    /* 🔴 ERA MOCK DO LOVABLE ATÉ 2026-08-26 — "Auto Center ABC", "Mecânica
       União", valores inventados, e o subtítulo cravava "86 ativos · 9 em
       risco" que não vinha de lugar nenhum. Escapou da limpeza de julho
       porque não estava no menu: janela registrada e inalcançável.

       Agora é a FILA REAL (`CarteiraRiscoWindow`), sobre `GET /churn/carteira`.
       A `key` foi PRESERVADA de propósito — trocar chave é migração de estado
       de janela, e não há motivo: o conceito ("a carteira do REP") é o mesmo,
       o que mudou é que agora ela diz a verdade. */
    key: "carteira",
    title: "Carteira em Risco",
    subtitle: "Quem ligar hoje · por dinheiro escorrendo",
    icon: AlertTriangle,
    component: CarteiraRiscoWindow,
    defaultSize: { w: 1080, h: 640 },
    singleton: true,
  },
  {
    /* Estatísticos, ao lado da Carteira em Risco (D-PF-01): o retrato do mês + a manchete + a fila "de sempre que
       faltou". A janela só mostra; toda conta vem de `GET /fechamento` (war-games/plano-fechamento, F2). */
    key: "fechamento",
    title: "Fechamento do mês",
    subtitle: "O mês contra o mesmo ponto · quem faltou comprar",
    icon: CalendarCheck,
    component: FechamentoWindow,
    /* F8 (28/11/2026): pede mais do que o piso dá — a geometria corta no teto da área (em 1366×768, 1278×665, a área
       útil inteira menos o respiro; antes eram 1200×630, e a grade das ações e do detalhe não cabia). Em tela grande,
       1440×860. */
    defaultSize: { w: 1440, h: 860 },
    /* F10 (29/11/2026, Hamilton: «deixe o formulário adaptável e que o próprio usuário possa ajustar o tamanho»): a
       alça redimensiona até o mínimo MEDIDO em que o conteúdo ainda se reorganiza sem cortar nada (cartões em 3
       colunas, leitura e «O que fazer» empilhados, abas que não cabem no «Mais», grades rolando por dentro), e o
       tamanho/posição que o usuário deixar volta na próxima abertura. */
    minSize: { w: 960, h: 560 },
    lembrarGeometria: true,
    singleton: true,
  },
  {
    /* A vizinha da Carteira em Risco, e a pergunta é outra: a Carteira diz
       QUEM está indo embora; esta diz O QUE o cliente fez com o que levou.

       Nasce da Entrega 5 (`sellout.service.ts`), que já rodava sem tela
       desde 2026-08-26 — é o serviço que pegou a acusação falsa de R$ 29 mi
       ao distinguir "estoque parado" de "não tenho o dado deste cliente". */
    key: "sellout",
    title: "Giro do Cliente",
    subtitle: "O que ele fez com o que comprou · sell-in × sell-out",
    icon: TrendingUp,
    component: SelloutWindow,
    defaultSize: { w: 1080, h: 640 },
    singleton: true,
  },
  {
    // Key "comissao" é LEGADO do protótipo Lovable (nunca renomeada pra não
    // quebrar os `openWindow("comissao")` já espalhados — card 02 do home,
    // ExpandBtn da Evolução das vendas). Lei de linguagem (Hamilton):
    // "vendas", nunca "comissão" — título e conteúdo já refletem isso.
    key: "comissao",
    title: "Evolução das vendas",
    subtitle: "mês a mês · comparativo anual · corrida do período",
    icon: DollarSign,
    // Estação 04 (2ª rodada, Hamilton: "não está no nível do nosso app") —
    // substitui o mock ComissaoWindow (windows.tsx, dados fabricados) pela
    // janela real: período próprio, KPIs, gráfico anual grande e a Corrida
    // do Mês/Ano (dado 100% real, /bi/home/*).
    component: EvolucaoVendasWindow,
    defaultSize: { w: 1180, h: 760 },
    singleton: true,
  },
  {
    key: "agenda",
    title: "Minha Agenda",
    subtitle: "Tarefas, compromissos e avisos",
    icon: Calendar,
    component: AgendaDiaWindow,
    defaultSize: { w: 760, h: 560 },
    singleton: true,
  },
  {
    key: "campanhas",
    title: "Campanhas",
    subtitle: "Movimentações · meta e andamento",
    icon: Megaphone,
    component: CampanhasWindow,
    defaultSize: { w: 1180, h: 680 },
    singleton: true,
  },
  {
    key: "despesas",
    title: "Despesas de Viagem",
    subtitle: "Movimentações · prestação de contas",
    icon: Plane,
    component: DespesasWindow,
    defaultSize: { w: 1120, h: 660 },
    singleton: true,
  },
  {
    key: "envio-emails",
    title: "Envio de E-mails",
    subtitle: "Movimentações · disparo para a carteira",
    icon: Mail,
    component: EnvioEmailsWindow,
    defaultSize: { w: 1220, h: 680 },
    singleton: true,
  },
  {
    key: "central-emails",
    title: "Central de E-mails",
    subtitle: "Movimentações · caixa de entrada (só leitura)",
    icon: Inbox,
    component: CentralEmailsWindow,
    defaultSize: { w: 1220, h: 680 },
    singleton: true,
  },
  {
    key: "agenda-crud",
    title: "Agenda · todos os compromissos",
    subtitle: "Lançar, editar e excluir",
    icon: Calendar,
    component: AgendaCrudWindow,
    defaultSize: { w: 1040, h: 640 },
    singleton: true,
  },
  {
    key: "pedidos",
    title: "Pedidos de Venda",
    subtitle: "Lista, detalhe e edição · o servidor calcula",
    icon: ShoppingCart,
    component: PedidosListaWindow,
    defaultSize: { w: 1280, h: 680 },
    singleton: true,
  },
  {
    key: "pedido-rascunhos",
    title: "Rascunhos de pedido",
    subtitle: "O que você deixou em andamento · abrir ou descartar",
    icon: ClipboardList,
    component: RascunhosPedidoWindow,
    defaultSize: { w: 1080, h: 520 },
    singleton: true,
  },
  {
    key: "pedido-fila",
    title: "Fila de consolidação",
    subtitle: "Aguardando consolidação · total × pedido mínimo",
    icon: Layers,
    component: FilaConsolidacaoWindow,
    defaultSize: { w: 1080, h: 520 },
    singleton: true,
  },
  {
    key: "pedido-iris",
    title: "IRIS · pedido",
    subtitle: "Recomprar · Expandir mix · IRIS Analisa (raspa R2)",
    icon: Sparkles,
    // NÃO-singleton: uma por cliente × indústria (o REP compara dois clientes lado a lado)
    component: IrisPedidoWindow,
    defaultSize: { w: 1120, h: 600 },
  },
  {
    key: "pedido-importar",
    title: "Importar para o pedido",
    subtitle: "Colar colunas · TXT, CSV, XLSX · XML da NF-e → conferir → rascunho",
    icon: FileUp,
    // NÃO-singleton: uma por importação (o REP pode conferir dois arquivos lado a lado)
    component: ImportarPedidoWindow,
    defaultSize: { w: 1280, h: 640 },
  },
  {
    key: "pedido-editor",
    title: "Editar pedido",
    subtitle: "Rascunho contínuo · o servidor calcula",
    icon: Plus,
    // NÃO-singleton (D-35): uma janela por pedido/rascunho. O mock com "Sua comissão" saiu (F8).
    component: PedidoWindow,
    defaultSize: { w: 1330, h: 650 },
  },
  {
    key: "pedido-visualizar",
    title: "Visualizar pedido",
    subtitle: "Somente leitura · nada é gravado",
    icon: ShoppingCart,
    component: PedidoVisualizarWindow,
    defaultSize: { w: 1330, h: 650 },
  },
  {
    key: "pedido-pdf",
    title: "PDF do pedido",
    subtitle: "Gerado do pedido gravado · imprimir pelo visualizador",
    icon: FileText,
    component: PedidoPdfWindow,
    defaultSize: { w: 980, h: 640 },
    singleton: true,
  },
  {
    key: "previa-pedido-pdf",
    title: "Conferir pedido em PDF",
    subtitle: "Leitura local · prévia sem transmissão",
    icon: FileText,
    component: PreviaPedidoPdfWindow,
    defaultSize: { w: 1120, h: 740 },
    singleton: true,
  },
  /* A janela `iris-chat` saiu do registro em 2026-08-25 (padrão Harness da nova
     IRIS, decisão de Hamilton): a IRIS virou MODAL EXCLUSIVO montado no chrome
     (`components/IrisChrome.tsx`, SDK `@softham/iris-ui`), aberta por Ctrl+K —
     atalho universal da frota. Ela SOBREPÕE as janelas, então não podia ser uma
     delas: o MDI empilha, a IRIS cobre.
     O antigo `IrisChatWindow.tsx` foi removido em 2026-12-06 (estava sem uso; o histórico está no git). */
  {
    key: "aprendizado",
    title: "Centro de Aprendizado",
    subtitle: "Utilitários · como usar o sistema",
    icon: GraduationCap,
    component: AprendizadoWindow,
    defaultSize: { w: 900, h: 720 },
    singleton: true,
  },
  {
    key: "usuarios",
    title: "Usuários",
    subtitle: "Utilitários · quem entra e com qual perfil",
    icon: UserCog,
    component: UsuariosWindow,
    defaultSize: { w: 1080, h: 700 },
    singleton: true,
  },
  {
    key: "parametros",
    title: "Parâmetros",
    subtitle: "Utilitários · preferências por usuário",
    icon: SlidersHorizontal,
    component: ParametrosWindow,
    defaultSize: { w: 1120, h: 700 },
    singleton: true,
  },
  {
    /* Registro ÚNICO por tenant: singleton por natureza, não só por
       conveniência — duas janelas editando a mesma linha é conflito de
       escrita esperando acontecer. */
    key: "empresa",
    title: "Dados da Empresa",
    subtitle: "Utilitários · cadastro do tenant",
    icon: Building2,
    component: EmpresaWindow,
    defaultSize: { w: 1000, h: 680 },
    singleton: true,
  },
  {
    /* O destino do link do card de cotações do home (2026-08-29). Não é
       singleton por acaso: é relatório de consulta, e abrir dois iguais só
       ocupa a área de trabalho. */
    key: "rel-cotacoes-pendentes",
    title: "Cotações pendentes",
    subtitle: "Relatório · o mapa das propostas paradas",
    icon: ClipboardList,
    component: CotacoesPendentesWindow,
    defaultSize: { w: 1180, h: 700 },
    singleton: true,
  },
  {
    /* O menu "Estatísticos" do V1, redesenhado como pivot: o REP monta a pergunta (arrastando campos) e
       exporta o mesmo quadro para o Excel. Singleton: o estado (campos, filtros, colapso) vive na janela. */
    key: "estatisticas-vendas",
    title: "Mapa de Vendas",
    subtitle: "Estatísticos",
    icon: Sigma,
    component: EstatisticasVendasWindow,
    defaultSize: { w: 1260, h: 700 },
    singleton: true,
  },
  {
    /* O "Mapa por Indústria" do V1, refeito contra a meta (E4 dos Mapas): barra de atingimento e ritmo do mês. */
    key: "mapa-metas",
    title: "Metas por Indústria",
    subtitle: "Estatísticos · como cada indústria está contra a meta",
    icon: Target,
    component: MapaMetasWindow,
    defaultSize: { w: 1240, h: 700 },
    singleton: true,
  },
  {
    /* O "Vendas × Churn Trimestral" do V1, refeito como ponte que fecha (lib/ponteTrimestral.ts). */
    key: "ponte-trimestral",
    title: "Ponte trimestral",
    subtitle: "Estatísticos · quem entrou, cresceu, diminuiu e saiu",
    icon: TrendingUp,
    component: PonteTrimestralWindow,
    defaultSize: { w: 1180, h: 700 },
    singleton: true,
  },
  {
    /* Substitui, num lugar só, Itens Nunca Comprados / Itens que Deixaram / Gap / Cobertura / Oportunidades do V1. */
    key: "portfolio-cliente",
    title: "Portfólio do cliente",
    subtitle: "Estatísticos · o que ele compra, parou e nunca comprou",
    icon: PackageSearch,
    component: PortfolioClienteWindow,
    defaultSize: { w: 1180, h: 700 },
    singleton: true,
  },
  {
    /* O "Mapa de Pedidos" do V1, refeito: lista por indústria + o que está em aberto há dias sem faturar. */
    key: "mapa-pedidos",
    title: "Mapa de Pedidos",
    subtitle: "Estatísticos · os pedidos do período e os em aberto",
    icon: ListChecks,
    component: MapaPedidosWindow,
    defaultSize: { w: 1280, h: 700 },
    singleton: true,
  },
  {
    /* O "Mapa de Oportunidades" do V1 (liberado só a dois tenants), refeito e liberado a todos: o que os clientes MAIS
       PARECIDOS com ele compram e ele não, com a leitura da IRIS. */
    key: "mapa-oportunidades",
    title: "Mapa de Oportunidades",
    subtitle: "Estatísticos · o que os parecidos com ele compram e ele não",
    icon: Telescope,
    component: MapaOportunidadesWindow,
    defaultSize: { w: 1240, h: 700 },
    singleton: true,
  },
  {
    /* O "Comparativo de Clientes" do V1, refeito: dois clientes (ou redes) lado a lado, item a item, numa indústria. */
    key: "comparativo-clientes",
    title: "Comparativo de Clientes",
    subtitle: "Estatísticos · dois clientes lado a lado, item a item",
    icon: GitCompareArrows,
    component: ComparativoClientesWindow,
    defaultSize: { w: 1180, h: 700 },
    singleton: true,
  },
  {
    key: "bi-radar-vendas",
    title: "Radar de Vendas",
    subtitle: "Estatísticos · a marca que ele largou",
    icon: TrendingUp,
    component: BiRadarVendasWindow,
    // 1280: com o painel lateral aberto, a fila ainda divide a largura com ele em 1366 (a geometria corta pela área útil)
    defaultSize: { w: 1280, h: 720 },
    singleton: true,
  },
  {
    /* O painel do BI nativo (war game bi-janela-mdi, F3): singleton, tamanho máximo (a geometria corta pela área útil). */
    key: "bi",
    title: "BI",
    subtitle: "Painel · os números da empresa",
    icon: BarChart3,
    component: BiPainelWindow,
    // Tamanho "máximo": o `geometriaJanela` corta pela área útil (1366×768 → 1278×665; telas maiores → a tela quase toda).
    defaultSize: { w: 4000, h: 2400 },
    singleton: true,
  },
  {
    key: "catalogo",
    title: "Catálogo",
    subtitle: "cad_prod · identidade do produto",
    icon: Package,
    component: CatalogoWindow,
    defaultSize: { w: 1120, h: 680 },
    singleton: true,
  },
  {
    key: "fin-dashboard",
    title: "Financeiro — Dashboard",
    subtitle: "Financeiro · visão geral e atalhos",
    icon: LayoutDashboard,
    component: FinDashboardWindow,
    defaultSize: { w: 1200, h: 720 },
    singleton: true,
  },
  {
    /* P4: só administrador (menu `requires: "master"`; o servidor responde 403 a qualquer outro). */
    key: "fin-conta-corrente",
    title: "Conta-corrente das representadas",
    subtitle: "Financeiro · apurado × NFS-e × recebido",
    icon: Landmark,
    component: ContaCorrenteRepresentadasWindow,
    defaultSize: { w: 1240, h: 660 },
    singleton: true,
  },
  {
    key: "dre",
    title: "DRE Gerencial",
    subtitle: "Financeiro · resultado do mês",
    icon: FileText,
    component: DREWindow,
    defaultSize: { w: 980, h: 680 },
    singleton: true,
  },
  {
    key: "fluxo-caixa",
    title: "Fluxo de Caixa",
    subtitle: "Financeiro · entradas × saídas",
    icon: Activity,
    component: FluxoCaixaWindow,
    defaultSize: { w: 1100, h: 700 },
    singleton: true,
  },
  {
    key: "pagamentos-consolidado",
    title: "Pagamentos Consolidado",
    subtitle: "Financeiro · CP + caixa por centro",
    icon: Layers,
    component: PagamentosConsolidadoWindow,
    defaultSize: { w: 1100, h: 700 },
    singleton: true,
  },
  {
    key: "contas-receber",
    title: "Contas a Receber",
    subtitle: "Financeiro · receitas",
    icon: ArrowDownCircle,
    component: ContasReceberWindow,
    defaultSize: { w: 1240, h: 720 },
    singleton: true,
  },
  {
    key: "contas-pagar",
    title: "Contas a Pagar",
    subtitle: "Financeiro · compromissos e fornecedores",
    icon: ArrowUpCircle,
    component: ContasPagarWindow,
    defaultSize: { w: 1240, h: 720 },
    singleton: true,
  },
  {
    key: "livro-caixa",
    title: "Livro Caixa",
    subtitle: "Financeiro · ledger de caixa e bancos",
    icon: Wallet,
    component: LivroCaixaWindow,
    defaultSize: { w: 1180, h: 720 },
    singleton: true,
  },
  {
    key: "fin-plano-contas",
    title: "Plano de Contas",
    subtitle: "Financeiro · receitas e despesas",
    icon: Landmark,
    component: FinPlanoContasWindow,
    defaultSize: { w: 960, h: 640 },
    singleton: true,
  },
  {
    key: "fin-centro-custo",
    title: "Centro de Custo",
    subtitle: "Financeiro · classificação de despesas",
    icon: Wallet,
    component: FinCentroCustoWindow,
    defaultSize: { w: 820, h: 600 },
    singleton: true,
  },
  {
    key: "fin-clientes",
    title: "Clientes (Financeiro)",
    subtitle: "Financeiro · contas a receber",
    icon: Users,
    component: FinClientesWindow,
    defaultSize: { w: 1160, h: 680 },
    singleton: true,
  },
  {
    key: "fin-fornecedores",
    title: "Fornecedores (Financeiro)",
    subtitle: "Financeiro · contas a pagar",
    icon: Building2,
    component: FinFornecedoresWindow,
    defaultSize: { w: 1160, h: 680 },
    singleton: true,
  },
  {
    key: "clientes-crud",
    title: "Cadastro de Clientes",
    subtitle: "Consultar · criar · editar",
    icon: Building2,
    component: ClientesCrudWindow,
    defaultSize: { w: 1120, h: 700 },
    singleton: true,
  },
  {
    key: "transportadoras-crud",
    title: "Transportadoras",
    subtitle: "Consultar · criar · editar",
    icon: Truck,
    component: TransportadorasCrudWindow,
    defaultSize: { w: 980, h: 640 },
    singleton: true,
  },
  {
    key: "setores-crud",
    title: "Setores / Bairros",
    subtitle: "Consultar · criar · editar",
    icon: MapPin,
    component: SetoresCrudWindow,
    defaultSize: { w: 880, h: 600 },
    singleton: true,
  },
  {
    key: "regioes-crud",
    title: "Regiões",
    subtitle: "Consultar · criar · editar",
    icon: MapIcon,
    component: RegioesCrudWindow,
    defaultSize: { w: 760, h: 560 },
    singleton: true,
  },
  {
    key: "grupos-crud",
    title: "Grupos de Produtos",
    subtitle: "Consultar · criar · editar",
    icon: Layers,
    component: GruposCrudWindow,
    defaultSize: { w: 880, h: 600 },
    singleton: true,
  },
  {
    key: "grupo-desc-crud",
    title: "Grupos de Descontos",
    subtitle: "Consultar · criar · editar",
    icon: Percent,
    component: GrupoDescCrudWindow,
    defaultSize: { w: 920, h: 640 },
    singleton: true,
  },
  {
    key: "promo-cliente-crud",
    title: "Promoções do cliente",
    subtitle: "Importar · vigência · desativar",
    icon: BadgePercent,
    component: PromoClienteCrudWindow,
    defaultSize: { w: 1120, h: 640 },
    singleton: true,
  },
  {
    key: "vendedores-crud",
    title: "Vendedores",
    subtitle: "Ficha · indústrias · regiões · metas",
    icon: UserCheck,
    component: VendedoresCrudWindow,
    defaultSize: { w: 1080, h: 700 },
    singleton: true,
  },
  {
    key: "industrias-crud",
    title: "Indústrias",
    subtitle: "Ficha · contatos · clientes · IA",
    icon: Factory,
    component: IndustriasCrudWindow,
    defaultSize: { w: 1120, h: 720 },
    singleton: true,
  },
  {
    key: "tabela-precos",
    title: "Tabela de Preços",
    subtitle: "Catálogo · 3 preços · líquido resolvido",
    icon: Tags,
    component: PriceTableWindow,
    defaultSize: { w: 1180, h: 720 },
    singleton: true,
  },
  {
    key: "areas-crud",
    title: "Áreas de Atuação",
    subtitle: "Consultar · criar · editar",
    icon: MapPinned,
    component: AreasAtuacaoCrudWindow,
    defaultSize: { w: 760, h: 560 },
    singleton: true,
  },
  {
    // 🔴 A JANELA NOVA. `itinerarios-crud` (tela-V2 sobre backend-V1, o
    // formulário vazio que cobrava 90–180 cliques antes de entregar qualquer
    // coisa) saiu do menu em 05/08 e foi apagada em 30/11: o roteiro do V2 não
    // é o itinerário do V1 com outra roupa. Hamilton, 2026-08-05: "esquece a
    // remap ou qq outro, vamos desenvolver algo novo que impressione".
    key: "roteiros",
    // Título = o nome que o REP conhece (ver menuData). A `key` continua
    // "roteiros" DE PROPÓSITO: ela é identidade técnica e não deve carregar
    // vocabulário de tela — mudar rótulo não pode virar migração de estado.
    title: "Itinerários de Visita",
    subtitle: "Roteiros prontos · por dinheiro em risco",
    icon: RouteIcon,
    component: RoteirosWindow,
    defaultSize: { w: 1180, h: 720 },
    singleton: true,
  },
  /* ⚰️ `itinerarios-crud` (a tela-V2-sobre-backend-V1 que `roteiros` substituiu) foi APAGADA na Raspa R1 (30/11/2026):
     fora do menu desde 05/08, nenhum openWindow apontava para ela, e «Planejar rota» abre `roteiros`. */
  {
    /* Raspa R1: o «Aniversariantes por período» da home do V1 (modal com Excel), como janela MDI. */
    key: "aniversariantes",
    title: "Aniversariantes",
    subtitle: "Por período · clientes e indústrias · Excel",
    icon: Cake,
    component: AniversariantesWindow,
    defaultSize: { w: 1200, h: 640 },
    singleton: true,
  },
  {
    /* 04/12/2026: o check-list do que falta nos cadastros, em agregado (a mesma conta da IRIS). */
    key: "checklist-cadastros",
    title: "Check-list dos cadastros",
    subtitle: "Utilitários · o que falta preencher",
    icon: ListChecks,
    component: ChecklistCadastrosWindow,
    defaultSize: { w: 1080, h: 680 },
    singleton: true,
  },
  {
    /* Raspa R1: a «Central de Novidades» do V1 — as notícias que a SoftHam publica no master. */
    key: "noticias",
    title: "Novidades da SoftHam",
    subtitle: "Notícias do RepOne · busca e categoria",
    icon: Newspaper,
    component: NoticiasWindow,
    defaultSize: { w: 900, h: 640 },
    singleton: true,
  },
];

export function MdiHost({ children }: { children: React.ReactNode }) {
  return (
    <MdiProvider registry={MDI_REGISTRY}>
      {children}
      <MdiLayer />
    </MdiProvider>
  );
}

function MdiLayer() {
  const { windows } = useMdi();
  return (
    <>
      {windows.map((w) => (
        <MdiWindow key={w.id} win={w} />
      ))}
      <MdiTaskbar />
      <AvisosAgenda />
      <MegaMenu />
      <SidebarMenu />
    </>
  );
}

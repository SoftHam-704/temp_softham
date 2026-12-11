import { iaLigada, portalLojistaLigadoNaEmpresa, useAuthStore } from "@/stores/useAuthStore";
import * as React from "react";
import {
  ArrowLeftRight,
  Ban,
  ClipboardCheck,
  Check,
  ClipboardList,
  CopyPlus,
  Calendar,
  Copy,
  CreditCard,
  Eye,
  Repeat,
  Send,
  Undo2,
  Inbox,
  ArrowRightCircle,
  Factory,
  FileUp,
  Globe,
  Hash,
  MessageCircle,
  Package,
  Pencil,
  Plus,
  Printer,
  Mail,
  RefreshCw,
  Search,
  Share2,
  Layers,
  Sparkles,
} from "lucide-react";
import { api } from "@/lib/api";
import { FinHero, FinRaiz, FinTitulo } from "@/components/mdi/fin/FinKit";
import { useMdi } from "@/lib/mdi";
import { maskCNPJ } from "@/lib/br-format";
import { fmtDecimalExibicao } from "@/lib/pedido/formato";
import { ler, lerResumoDoEnvio, type PedidoGravado, type ResumoDoEnvio } from "@/lib/pedido/api";
import { criarBuscaComDebounce } from "@/lib/pedido/envio-industria";
import { ROTULO_ACAO, habilitacao, type AcaoCiclo, type AcaoExecutavel } from "@/lib/pedido/ciclo";
import {
  carregarFaturamento,
  criarUltimaRespostaVence,
  larguraDaBarra,
  textoDoPercentual,
  tomDaBarra,
} from "@/lib/pedido/faturar";
import type { ResumoFaturamento } from "@/lib/pedido/api";
import { FaturarDialog, type AlvoFaturar } from "./pedidos/FaturarDialog";
import { PedidoAcaoDialog, type AlvoDaAcao } from "./pedidos/PedidoAcaoDialog";
import { DesfazerConsolidacaoDialog } from "./pedidos/ConsolidacaoDialog";
import { TrocaDeClienteDialog, type AlvoDaTroca } from "./pedidos/TrocaDeClienteDialog";
import { habilitacaoDaDuplicacao, habilitacaoDaTroca } from "@/lib/pedido/troca";
import { EnviarIndustriaDialog, type AlvoEnvio } from "./pedidos/EnviarIndustriaDialog";
import { RevisaoPortalDialog, type AlvoDaRevisao } from "./pedidos/RevisaoPortalDialog";
import { PDF_SERVIDOR_LIGADO } from "@/lib/pedido/documento";
import {
  ORDENS_DA_LISTA,
  SITUACOES_DA_LISTA,
  ordemComSaldo,
  paramsDaLista,
  type OrdemDaLista,
} from "@/lib/pedido/lista";
import { ResumoDoClienteBloco } from "./pedidos/ResumoDoClienteBloco";
import { ImprimirPedidoDialog, type AlvoImpressao } from "./pedidos/ImprimirPedidoDialog";
import { PortalIndustriaDialog, type AlvoDoPortal } from "./pedidos/PortalIndustriaDialog";
import { botaoPortais, lerInfoDoPortal, type EstadoDoPortal } from "@/lib/pedido/portalIndustria";
import { ParafluImportDialog } from "./pedidos/ParafluImportDialog";
import { temIndustriaParaflu } from "@/lib/pedido/paraflu";
import {
  dadosDoJ,
  dataBR,
  ehDoPortal,
  reais,
  situacaoSelo,
  situacaoFaixa,
  situacaoRotulo,
  TAM_EDITOR,
  vendedorRotulo,
} from "./pedidos/tema";
import "./pedidos/pedidos-fin.css";

/* ============================================================
   PedidosListaWindow — LISTAGEM «Pedidos de Venda» no modelo do V1 (decisão do Hamilton, 08/11/2026).
   Barra superior (período, situação, ordenação, atualizar, busca) · faixa de totais · coluna de INDÚSTRIAS com contagem ·
   lista (cartões) com abas Todos/Pedidos/Cotações · DETALHE à direita com o painel de ações · botão «+ NOVO».
   Lê só da API que já existe (`GET /orders`, `GET /orders/stats`). Nada é calculado aqui: valores são TEXTO do servidor.
   Ações que dependem de ciclo de vida ainda não implementado aparecem como no V1, DESABILITADAS com «em breve».
   ============================================================ */

interface LinhaPedido {
  ped_pedido: string;
  ped_numero?: number | string;
  ped_data?: string;
  ped_situacao: string;
  ped_cliente: number;
  ped_industria: number;
  ped_tabela?: string | null;
  ped_condpag?: string | null;
  ped_comprador?: string | null;
  ped_tipofrete?: string | null;
  ped_totliq?: number | string | null;
  ped_oc?: string | null;
  cli_nomred?: string | null;
  cli_nome?: string | null;
  cli_cnpj?: string | null;
  for_nomered?: string | null;
  ped_total_quant?: number | string | null;
  ped_total_items?: number | string | null;
  /* revisão do J do portal: `p.*` do `GET /orders` já traz; o `ven_nome` vem do JOIN com vendedores */
  ped_canal_criacao?: string | null;
  ped_emailcomp?: string | null;
  ped_cliind?: string | null;
  ped_vendedor?: number | string | null;
  ven_nome?: string | null;
  /* R2 item 9: só quando o filtro pede o faturamento (ordenação por saldo/parado ou «A faturar»): texto pronto do servidor */
  ped_saldo_txt?: string | null;
  ped_parado_txt?: string | null;
}

interface Totais {
  total_pedidos?: number | string;
  total_clientes?: number | string;
  total_faturamento?: number | string;
  total_quantidade?: number | string;
  ticket_medio?: number | string;
}

/* R2 item 9: as situações do V1 (`PedidosPage.tsx:1892-1902`) com D, N e «Excluídos» (E e X, que o V1 listava vazio) */
const SITUACOES = SITUACOES_DA_LISTA;

const iso = (d: Date) => d.toISOString().slice(0, 10);
const diasAtras = (n: number) => {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return iso(d);
};

const EM_BREVE = "Em breve";

/** 400/422 do servidor (filtro inválido; ordenar por saldo sem o registro de notas) chegam com a frase pronta. */
function mensagemDaLista(e: unknown): string {
  const m = (e as { response?: { data?: { message?: unknown } } })?.response?.data?.message;
  return typeof m === "string" && m ? m : "Não foi possível carregar os pedidos agora.";
}

/** Filtro inicial vindo de quem abre a janela (ex.: o chip "pedidos do portal" da página inicial
    abre já na situação J). Só valores da lista SITUACOES; qualquer outra coisa é ignorada. */
function situacaoDoCtx(ctx: unknown): string | null {
  const v = (ctx as { situacao?: unknown } | undefined)?.situacao;
  return typeof v === "string" && SITUACOES.some((s) => s.v === v) ? v : null;
}

export function PedidosListaWindow({ ctx }: { ctx?: unknown } = {}) {
  const { openWindow } = useMdi();
  const situacaoInicial = situacaoDoCtx(ctx);
  /* Pedido do portal (J) fica esperando o REP, sem prazo: com o filtro inicial em J a janela olha
     o último ano (o chip da home conta todos, sem janela de datas). */
  const [dataInicio, setDataInicio] = React.useState(() =>
    diasAtras(situacaoInicial === "J" ? 365 : 60),
  );
  const [dataFim, setDataFim] = React.useState(() => iso(new Date()));
  const [situacao, setSituacao] = React.useState(situacaoInicial ?? "Z");
  /* Janela singleton já aberta e reaberta pelo chip: o ctx novo reaplica o filtro. */
  React.useEffect(() => {
    const s = situacaoDoCtx(ctx);
    if (!s) return;
    setSituacao(s);
    if (s === "J") setDataInicio(diasAtras(365));
  }, [ctx]);
  const [ordem, setOrdem] = React.useState<OrdemDaLista>("recentes");
  /* chip «A faturar» do V1 (`PedidosPage.tsx:2080-2092`): em aberto ou faturados só em parte (o servidor decide) */
  const [aFaturar, setAFaturar] = React.useState(false);
  const [avisoLista, setAvisoLista] = React.useState("");
  const [busca, setBusca] = React.useState("");
  const [buscaAplicada, setBuscaAplicada] = React.useState("");
  const [industria, setIndustria] = React.useState<number | null>(null);
  const [linhas, setLinhas] = React.useState<LinhaPedido[]>([]);
  const [totais, setTotais] = React.useState<Totais | null>(null);
  const [carregando, setCarregando] = React.useState(true);
  const [erro, setErro] = React.useState<string | null>(null);
  const [sel, setSel] = React.useState<string | null>(null);
  /* F9b: ação do ciclo de vida em confirmação, «excluídos agora» (a lista do servidor esconde os excluídos) e o pedido lido */
  const [desfazendo, setDesfazendo] = React.useState<{
    pedido: string;
    industria: number;
    origens: string[];
  } | null>(null);
  const [acaoAberta, setAcaoAberta] = React.useState<{
    acao: AcaoExecutavel;
    alvo: AlvoDaAcao;
  } | null>(null);
  /* F10d: diálogo de faturamento (notas da indústria) */
  const [faturando, setFaturando] = React.useState<AlvoFaturar | null>(null);
  /* raspa R2 (item 4): «Imprimir pedido» (modelos 13 e 1 do V1, ordem, grupos, Excel) */
  const [imprimindo, setImprimindo] = React.useState<AlvoImpressao | null>(null);
  /* F10e-4: «Enviar à indústria» (o diálogo de três caminhos; atrás do mesmo interruptor do PDF do servidor) */
  const [enviando, setEnviando] = React.useState<AlvoEnvio | null>(null);
  /* Onda 1 B2: «Trocar cliente» e «Duplicar para outro cliente» (a prévia da diferença vem do servidor) */
  const [trocando, setTrocando] = React.useState<AlvoDaTroca | null>(null);
  /* revisão do J do portal: o texto do lojista, as linhas fora e o que conferir (texto do servidor) */
  const [revisando, setRevisando] = React.useState<AlvoDaRevisao | null>(null);
  /* onda R4 (A1): «Portais» — o arquivo para o portal da indústria do pedido (o servidor reconhece o formato) */
  const [portais, setPortais] = React.useState<AlvoDoPortal | null>(null);
  /* PARAFLU (LAG): carga do faturamento do portal. O botão só existe quando o cadastro tem a indústria (como o V1). */
  const [temParaflu, setTemParaflu] = React.useState(false);
  const [parafluAberto, setParafluAberto] = React.useState(false);
  React.useEffect(() => {
    let vivo = true;
    void temIndustriaParaflu().then((t) => vivo && setTemParaflu(t));
    return () => {
      vivo = false;
    };
  }, []);
  const [portalSel, setPortalSel] = React.useState<EstadoDoPortal>(null);
  const [excluidos, setExcluidos] = React.useState<
    { pedido: string; industria: number; cliente: string; total: string }[]
  >([]);
  const [lido, setLido] = React.useState<PedidoGravado | null>(null);
  const [lidoErro, setLidoErro] = React.useState("");
  const [rev, setRev] = React.useState(0);

  /* "última resposta vence": a leitura em voo mais antiga (o intervalo de 20 s, por exemplo) nunca sobrescreve a mais nova */
  const [ultimaLista] = React.useState(() => criarUltimaRespostaVence());
  React.useEffect(() => () => ultimaLista.invalidar(), [ultimaLista]);

  const carregar = React.useCallback(async () => {
    const vigente = ultimaLista.iniciar();
    setCarregando(true);
    setErro(null);
    try {
      /* filtro, ordem e «A faturar» vão ao SERVIDOR (ele ordena o período inteiro antes do corte de 700) */
      const p = paramsDaLista({
        dataInicio,
        dataFim,
        situacao,
        ordem,
        aFaturar,
        busca: buscaAplicada,
      });
      const [lista, st] = await Promise.all([
        api.get("/orders", { params: p.lista }),
        api
          .get("/orders/stats", { params: { ...p.stats, ...(industria ? { industria } : {}) } })
          .catch(() => null),
      ]);
      if (!vigente()) return;
      setLinhas((lista.data?.pedidos ?? []) as LinhaPedido[]);
      setAvisoLista(typeof lista.data?.aviso === "string" ? lista.data.aviso : "");
      setTotais((st?.data?.data ?? null) as Totais | null);
    } catch (e) {
      if (!vigente()) return;
      setErro(mensagemDaLista(e));
      setLinhas([]);
      setTotais(null);
    } finally {
      if (vigente()) setCarregando(false);
    }
  }, [dataInicio, dataFim, situacao, ordem, aFaturar, buscaAplicada, industria, ultimaLista]);

  React.useEffect(() => {
    void carregar();
  }, [carregar]);

  /* atualização leve: os pedidos gravados nas janelas de edição aparecem aqui sem apertar nada */
  React.useEffect(() => {
    const t = window.setInterval(() => void carregar(), 20000);
    return () => window.clearInterval(t);
  }, [carregar]);

  React.useEffect(() => {
    const t = window.setTimeout(() => setBuscaAplicada(busca.trim()), 350);
    return () => window.clearTimeout(t);
  }, [busca]);

  const industrias = React.useMemo(() => {
    const m = new Map<number, { nome: string; n: number }>();
    for (const l of linhas) {
      const a = m.get(l.ped_industria) ?? { nome: l.for_nomered || String(l.ped_industria), n: 0 };
      a.n += 1;
      m.set(l.ped_industria, a);
    }
    return [...m.entries()].sort((a, b) => a[1].nome.localeCompare(b[1].nome, "pt-BR"));
  }, [linhas]);

  const visiveis = React.useMemo(() => {
    /* a ordem já vem do servidor; aqui só o recorte da indústria escolhida na coluna */
    return industria ? linhas.filter((l) => l.ped_industria === industria) : linhas;
  }, [linhas, industria]);

  const chave = (l: LinhaPedido) => `${l.ped_pedido}/${l.ped_industria}`;
  const atual = visiveis.find((l) => chave(l) === sel) ?? null;

  /* lê o pedido selecionado: traz o estado do envio (habilita «Reabrir transmissão») e a versão atual */
  const pedidoSel = atual?.ped_pedido;
  const industriaSel = atual?.ped_industria;
  React.useEffect(() => {
    setLido(null);
    setLidoErro("");
    if (pedidoSel === undefined || industriaSel === undefined) return;
    let vivo = true;
    ler(pedidoSel, industriaSel)
      .then((p) => vivo && setLido(p))
      .catch(() => vivo && setLidoErro("Não foi possível conferir o registro de envio agora."));
    return () => {
      vivo = false;
    };
  }, [pedidoSel, industriaSel, rev]);

  /* o formato do portal da indústria do pedido selecionado (liga ou não o «Portais»; texto do servidor) */
  React.useEffect(() => {
    setPortalSel(null);
    if (pedidoSel === undefined || industriaSel === undefined) return;
    let vivo = true;
    lerInfoDoPortal(pedidoSel, industriaSel)
      .then((info) => vivo && setPortalSel({ info, erro: false }))
      .catch(() => vivo && setPortalSel({ info: null, erro: true }));
    return () => {
      vivo = false;
    };
  }, [pedidoSel, industriaSel, rev]);
  const portaisBotao = botaoPortais(!!atual, portalSel);
  const abrirPortais = () =>
    atual &&
    portaisBotao.ativa &&
    setPortais({
      pedido: atual.ped_pedido,
      industria: atual.ped_industria,
      cliente: atual.cli_nomred || atual.cli_nome || String(atual.ped_cliente),
    });

  const alvoDe = (l: LinhaPedido): AlvoDaAcao => ({
    pedido: l.ped_pedido,
    industria: l.ped_industria,
    cliente: l.cli_nomred || l.cli_nome || String(l.ped_cliente),
    situacaoRotulo: situacaoRotulo(l.ped_situacao, l.ped_canal_criacao),
    total: reais(l.ped_totliq),
    data: dataBR(l.ped_data),
    transmitido:
      !!lido &&
      lido.transmissao?.estado !== undefined &&
      lido.transmissao.estado !== "sem_registro",
    ehVenda: l.ped_situacao === "P" || l.ped_situacao === "F",
    /* o aceite mostra ANTES de confirmar o que o servidor manda conferir (os mesmos avisos que ele devolve depois) */
    ...(lido?.ped_pedido === l.ped_pedido && lido.ped_industria === l.ped_industria && lido.portal
      ? { conferencias: lido.portal.conferencias.map((a) => a.mensagem) }
      : {}),
  });

  const abrirRevisao = (l: LinhaPedido) => {
    if (!lido?.portal || lido.ped_pedido !== l.ped_pedido || lido.ped_industria !== l.ped_industria)
      return;
    setRevisando({
      pedido: l.ped_pedido,
      cliente: l.cli_nomred || l.cli_nome || String(l.ped_cliente),
      emJ: l.ped_situacao === "J",
      comprador: l.ped_comprador,
      email: l.ped_emailcomp,
      cliind: l.ped_cliind,
      vendedor: vendedorRotulo(l.ped_vendedor, l.ven_nome),
      revisao: lido.portal,
    });
  };

  const abrirTroca = (modo: AlvoDaTroca["modo"], l: LinhaPedido) => {
    if (modo === "trocar" && !lido) return; // a versão do pedido vem da leitura do detalhe
    setTrocando({
      pedido: l.ped_pedido,
      industria: l.ped_industria,
      versao: lido?.versao ?? 0,
      clienteCodigo: l.ped_cliente,
      cliente: l.cli_nomred || l.cli_nome || String(l.ped_cliente),
      modo,
    });
  };

  const abrirAcao = (acao: AcaoCiclo, l: LinhaPedido) => {
    if (acao === "faturar") {
      setFaturando({
        pedido: l.ped_pedido,
        industria: l.ped_industria,
        cliente: l.cli_nomred || l.cli_nome || String(l.ped_cliente),
        industriaNome: l.for_nomered || "",
      });
      return;
    }
    setAcaoAberta({ acao, alvo: alvoDe(l) });
  };

  /* depois de uma ação: atualiza a lista e o detalhe; duplicar abre o NOVO pedido no editor */
  const concluida = (acao: AcaoExecutavel, r: { pedido: PedidoGravado }) => {
    void carregar();
    setRev((n) => n + 1);
    if (acao === "duplicar") {
      openWindow("pedido-editor", {
        size: TAM_EDITOR,
        ctx: { pedido: r.pedido.ped_pedido, industria: r.pedido.ped_industria },
      });
    }
    if (acao === "excluir" && acaoAberta) {
      const a = acaoAberta.alvo;
      setSel(null);
      setExcluidos((x) => [
        ...x.filter((e) => !(e.pedido === a.pedido && e.industria === a.industria)),
        { pedido: a.pedido, industria: a.industria, cliente: a.cliente, total: a.total },
      ]);
    }
    if (acao === "restaurar" && acaoAberta) {
      const a = acaoAberta.alvo;
      setExcluidos((x) => x.filter((e) => !(e.pedido === a.pedido && e.industria === a.industria)));
    }
  };
  const nCotacoes = linhas.filter((l) => l.ped_situacao === "C").length;
  const nPedidos = linhas.filter((l) => l.ped_situacao === "P").length;

  /* F9a: Visualizar abre o pedido SOMENTE LEITURA (nada é gravado); Imprimir abre o diálogo dos modelos aqui (R2) */
  const abrirLeitura = (l: LinhaPedido) =>
    openWindow("pedido-visualizar", {
      size: TAM_EDITOR,
      ctx: { pedido: l.ped_pedido, industria: l.ped_industria },
    });

  const abrirEditor = (l?: LinhaPedido) =>
    openWindow("pedido-editor", {
      size: TAM_EDITOR,
      ...(l ? { ctx: { pedido: l.ped_pedido, industria: l.ped_industria } } : {}),
    });

  const stats = [
    { rot: "Faturamento", matiz: "teal", val: reais(totais?.total_faturamento) },
    {
      rot: "Quantidade",
      matiz: "azul",
      val: fmtDecimalExibicao(totais?.total_quantidade) || "—",
    },
    {
      rot: "PDVs",
      matiz: "roxo",
      val: totais?.total_clientes != null ? String(totais.total_clientes) : "—",
    },
    { rot: "Ticket médio", matiz: "ambar", val: reais(totais?.ticket_medio) },
    { rot: "Pedidos", matiz: "teal", val: String(nPedidos) },
    { rot: "Cotações", matiz: "ambar", val: String(nCotacoes) },
  ];

  return (
    <FinRaiz className="fin-janela pv1 pv1-lista" data-testid="ped-lista">
      {/* ── cabeçalho (identidade do Financeiro): título, filtros, busca e totais ── */}
      <FinHero compacto>
        <div className="pv1-lista__heroi">
          <FinTitulo as="h1" teal texto="Pedidos de *Vendas*" className="text-[22px]" />
          <div className="pv1-lista__heroi-acoes">
            <button
              type="button"
              className="fin-btn"
              data-testid="ped-rascunhos"
              title="Os rascunhos de pedido que você deixou em andamento (inclui os que a IRIS preparou)"
              onClick={() => openWindow("pedido-rascunhos", { ctx: { abrirEm: Date.now() } })}
            >
              <ClipboardList size={14} aria-hidden /> Rascunhos
            </button>
            <button
              type="button"
              className="fin-btn"
              data-testid="ped-importar"
              title={
                atual
                  ? "Importar linhas (colar, TXT, CSV, Excel, XML da NF-e) para um rascunho deste cliente nesta indústria"
                  : "Importar linhas (colar, TXT, CSV, Excel, XML da NF-e) para um rascunho de pedido"
              }
              onClick={() =>
                openWindow("pedido-importar", {
                  ctx: atual
                    ? {
                        cliente: atual.ped_cliente,
                        industria: atual.ped_industria,
                        ...(atual.ped_tabela ? { tabela: atual.ped_tabela.trim() } : {}),
                        clienteNome:
                          atual.cli_nomred || atual.cli_nome || String(atual.ped_cliente),
                        industriaNome: atual.for_nomered || "",
                        abrirEm: Date.now(),
                      }
                    : { abrirEm: Date.now() },
                })
              }
            >
              <FileUp size={14} aria-hidden /> Importar
            </button>
            <button
              type="button"
              className="fin-btn"
              data-testid="ped-portais"
              disabled={!portaisBotao.ativa}
              title={portaisBotao.titulo}
              onClick={abrirPortais}
            >
              <Globe size={14} aria-hidden /> Portais
            </button>
            {temParaflu && (
              <button
                type="button"
                className="fin-btn"
                data-testid="ped-paraflu"
                title="Importar o relatório de faturamento do portal PARAFLU"
                onClick={() => setParafluAberto(true)}
              >
                <FileUp size={14} aria-hidden /> Faturamento PARAFLU
              </button>
            )}
          </div>
        </div>
      </FinHero>
      <div className="pv1-lista__topo fin-barra">
        <div className="pv1-lista__linha">
          <div className="pv1-lista__filtros">
            <label className="pv1-chip" aria-label="Período">
              <Calendar size={13} aria-hidden />
              <input
                type="date"
                value={dataInicio}
                aria-label="Data inicial"
                onChange={(e) => setDataInicio(e.target.value)}
              />
              <span aria-hidden>–</span>
              <input
                type="date"
                value={dataFim}
                aria-label="Data final"
                onChange={(e) => setDataFim(e.target.value)}
              />
            </label>
            <select
              className="pv1-chip pv1-select"
              value={situacao}
              aria-label="Situação"
              onChange={(e) => setSituacao(e.target.value)}
            >
              {SITUACOES.map((s) => (
                <option key={s.v} value={s.v}>
                  {s.t}
                </option>
              ))}
            </select>
            <select
              className="pv1-chip pv1-select"
              value={ordem}
              aria-label="Ordenação"
              data-testid="ped-lista-ordem"
              onChange={(e) => setOrdem(e.target.value as OrdemDaLista)}
            >
              {ORDENS_DA_LISTA.map((o) => (
                <option key={o.v} value={o.v}>
                  {o.t}
                </option>
              ))}
            </select>
            <button
              type="button"
              className={`pv1-chip pv1-afaturar ${aFaturar ? "pv1-afaturar--on" : ""}`}
              aria-pressed={aFaturar}
              data-testid="ped-lista-afaturar"
              title="Pedidos ainda por faturar: em aberto, ou faturados só em parte"
              onClick={() => setAFaturar((v) => !v)}
            >
              <CreditCard size={13} aria-hidden /> A faturar
            </button>
            <button
              type="button"
              className="pv1-icone"
              aria-label="Atualizar"
              title="Atualizar"
              onClick={() => void carregar()}
            >
              <RefreshCw size={14} aria-hidden />
            </button>
          </div>
        </div>
        <div className="pv1-lista__linha pv1-lista__linha--fim">
          <label className="pv1-chip pv1-busca">
            <Search size={13} aria-hidden />
            <input
              placeholder="Buscar cliente, pedido, OC..."
              aria-label="Buscar cliente, pedido ou OC"
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
            />
          </label>
        </div>
        <div className="pv1-stats" aria-label="Totais do período">
          {stats.map((s) => (
            <div key={s.rot} className={`pv1-stats__item pv1-m--${s.matiz}`}>
              <span className="pv1-stats__rot">{s.rot}</span>
              <span className="pv1-stats__val">{s.val}</span>
            </div>
          ))}
        </div>
      </div>

      <div className="pv1-lista__corpo">
        {/* ── coluna de indústrias ── */}
        <aside className="pv1-ind" aria-label="Indústrias">
          <div className="pv1-ind__cab">
            <Factory size={13} aria-hidden /> Indústrias
          </div>
          <nav className="pv1-ind__nav">
            <button
              type="button"
              className={`pv1-ind__item ${industria === null ? "pv1-ind__item--on" : ""}`}
              onClick={() => setIndustria(null)}
            >
              <span>Todas</span>
              <span className="pv1-mono">{linhas.length}</span>
            </button>
            {industrias.map(([cod, i]) => (
              <button
                key={cod}
                type="button"
                className={`pv1-ind__item ${industria === cod ? "pv1-ind__item--sel" : ""}`}
                onClick={() => setIndustria(cod)}
              >
                <span className="pv1-ind__nome">{i.nome}</span>
                <span className="pv1-mono">{i.n}</span>
              </button>
            ))}
          </nav>
        </aside>

        {/* ── lista ── */}
        <section className="pv1-lista__col" aria-label="Pedidos">
          <div className="pv1-lista__colcab">
            <span className="pv1-lista__conta">
              <Package size={13} aria-hidden /> {visiveis.length} registros
            </span>
            <div className="pv1-abas">
              {(
                [
                  ["Todos", "Z"],
                  ["Pedidos", "P"],
                  ["Cotações", "C"],
                ] as const
              ).map(([t, v]) => (
                <button
                  key={t}
                  type="button"
                  className={`pv1-aba ${situacao === v ? "pv1-aba--on" : ""}`}
                  onClick={() => setSituacao(v)}
                >
                  {t}
                </button>
              ))}
            </div>
          </div>
          {avisoLista && (
            <div className="pv1-excl" role="status" data-testid="ped-lista-aviso">
              <span className="pv1-mute">{avisoLista}</span>
            </div>
          )}
          {excluidos.length > 0 && situacao !== "E" && (
            <div className="pv1-excl" data-testid="ped-excluidos" role="status">
              <span className="pv1-mute">Excluídos agora (a lista não mostra excluídos):</span>
              {excluidos.map((e) => (
                <button
                  key={`${e.pedido}/${e.industria}`}
                  type="button"
                  className="fin-btn pv1-acao pv1-m--azul"
                  data-testid="ped-restaurar"
                  onClick={() =>
                    setAcaoAberta({
                      acao: "restaurar",
                      alvo: {
                        pedido: e.pedido,
                        industria: e.industria,
                        cliente: e.cliente,
                        situacaoRotulo: "EXCLUÍDO",
                        total: e.total,
                        data: "",
                      },
                    })
                  }
                >
                  <Undo2 size={14} aria-hidden /> Restaurar #{e.pedido}
                </button>
              ))}
            </div>
          )}
          <div className="pv1-lista__itens" data-testid="ped-lista-itens">
            {carregando && linhas.length === 0 ? (
              <div className="pv1-vazio">Carregando…</div>
            ) : erro ? (
              <div className="pv1-vazio pv1-vazio--erro">{erro}</div>
            ) : visiveis.length === 0 ? (
              <div className="pv1-vazio">
                <Package size={28} aria-hidden />
                Nenhum pedido encontrado
              </div>
            ) : (
              visiveis.map((l) => (
                <CartaoPedido
                  key={chave(l)}
                  l={l}
                  comSaldo={aFaturar || ordemComSaldo(ordem)}
                  marcado={chave(l) === sel}
                  mostrarIndustria={industria === null}
                  onSel={() => setSel(chave(l) === sel ? null : chave(l))}
                  onDuplo={() => abrirEditor(l)}
                />
              ))
            )}
          </div>
        </section>

        {/* ── detalhe ── */}
        <Detalhe
          l={atual}
          todas={linhas}
          onEditar={() => atual && abrirEditor(atual)}
          onVisualizar={() => atual && abrirLeitura(atual)}
          onImprimir={() => {
            if (!atual) return;
            if (PDF_SERVIDOR_LIGADO) {
              openWindow("pedido-pdf", {
                ctx: {
                  pedido: atual.ped_pedido,
                  industria: atual.ped_industria,
                  abrirEm: Date.now(),
                },
              });
              return;
            }
            /* raspa R2 (item 4): o diálogo dos modelos do V1 abre aqui mesmo, como no V1 (imprimir é ação da lista) */
            setImprimindo({ pedido: atual.ped_pedido, industria: atual.ped_industria });
          }}
          onEnviar={() =>
            atual &&
            setEnviando({
              pedido: atual.ped_pedido,
              industria: atual.ped_industria,
              cliente: atual.cli_nomred || atual.cli_nome || String(atual.ped_cliente),
              industriaNome: atual.for_nomered || "",
            })
          }
          lido={lido}
          lidoErro={lidoErro}
          onAcao={(a) => atual && abrirAcao(a, atual)}
          onTroca={(m) => atual && abrirTroca(m, atual)}
          onRevisar={() => atual && abrirRevisao(atual)}
          portais={portaisBotao}
          onPortais={abrirPortais}
          periodo={{ inicio: dataInicio, fim: dataFim }}
          onIris={() =>
            atual &&
            openWindow("pedido-iris", {
              ctx: {
                cliente: atual.ped_cliente,
                industria: atual.ped_industria,
                ...(atual.ped_tabela ? { tabela: atual.ped_tabela } : {}),
                clienteNome: atual.cli_nomred || atual.cli_nome || String(atual.ped_cliente),
                industriaNome: atual.for_nomered || "",
              },
            })
          }
          onDesfazerConsolidacao={(origens) =>
            atual &&
            setDesfazendo({ pedido: atual.ped_pedido, industria: atual.ped_industria, origens })
          }
          rev={rev}
        />
      </div>

      {acaoAberta && (
        <PedidoAcaoDialog
          key={`${acaoAberta.acao}/${acaoAberta.alvo.pedido}/${acaoAberta.alvo.industria}`}
          acao={acaoAberta.acao}
          alvo={acaoAberta.alvo}
          onFechar={() => setAcaoAberta(null)}
          onConcluida={(r) => concluida(acaoAberta.acao, r)}
        />
      )}

      {desfazendo && (
        <DesfazerConsolidacaoDialog
          key={`desf/${desfazendo.pedido}/${desfazendo.industria}`}
          pedido={desfazendo.pedido}
          industria={desfazendo.industria}
          origens={desfazendo.origens}
          onFechar={() => setDesfazendo(null)}
          onFeito={() => {
            void carregar();
            setRev((n) => n + 1);
          }}
        />
      )}

      {revisando && (
        <RevisaoPortalDialog
          key={`rev/${revisando.pedido}`}
          alvo={revisando}
          onFechar={() => setRevisando(null)}
          onAceitar={() => {
            setRevisando(null);
            if (atual) abrirAcao("aceitar-portal", atual);
          }}
        />
      )}

      {trocando && (
        <TrocaDeClienteDialog
          key={`troca/${trocando.modo}/${trocando.pedido}/${trocando.industria}`}
          alvo={trocando}
          onFechar={() => setTrocando(null)}
          onTrocado={() => {
            void carregar();
            setRev((n) => n + 1);
          }}
          onRascunho={() => undefined}
          onAbrirRascunho={(r) => {
            setTrocando(null);
            openWindow("pedido-editor", { size: TAM_EDITOR, ctx: { rascunhoId: r.id } });
          }}
        />
      )}

      {enviando && (
        <EnviarIndustriaDialog
          key={`env/${enviando.pedido}/${enviando.industria}`}
          alvo={enviando}
          onFechar={() => setEnviando(null)}
          onAlterado={() => {
            void carregar();
            setRev((n) => n + 1);
          }}
        />
      )}

      {parafluAberto && (
        <ParafluImportDialog
          onFechar={() => setParafluAberto(false)}
          onImportado={() => {
            void carregar();
            setRev((n) => n + 1);
          }}
        />
      )}

      {portais && (
        <PortalIndustriaDialog
          key={`portal/${portais.pedido}/${portais.industria}`}
          alvo={portais}
          onFechar={() => setPortais(null)}
          onRegistrado={() => {
            void carregar();
            setRev((n) => n + 1);
          }}
        />
      )}

      {imprimindo && (
        <ImprimirPedidoDialog
          key={`imp/${imprimindo.pedido}/${imprimindo.industria}`}
          alvo={imprimindo}
          onFechar={() => setImprimindo(null)}
        />
      )}

      {faturando && (
        <FaturarDialog
          key={`fat/${faturando.pedido}/${faturando.industria}`}
          alvo={faturando}
          onFechar={() => setFaturando(null)}
          onAlterado={() => {
            void carregar();
            setRev((n) => n + 1);
          }}
        />
      )}

      <button
        type="button"
        className="pv1-novo"
        data-testid="ped-novo"
        onClick={() => abrirEditor()}
        title="Novo pedido"
      >
        <Plus size={22} strokeWidth={3} aria-hidden />
        <span>NOVO</span>
      </button>
    </FinRaiz>
  );
}

function CartaoPedido({
  l,
  comSaldo,
  marcado,
  mostrarIndustria,
  onSel,
  onDuplo,
}: {
  l: LinhaPedido;
  /** a lista pediu o faturamento: mostra o saldo a faturar e o tempo parado (texto do servidor) */
  comSaldo?: boolean;
  marcado: boolean;
  mostrarIndustria: boolean;
  onSel: () => void;
  onDuplo: () => void;
}) {
  return (
    <button
      type="button"
      className={`pv1-card ${marcado ? "pv1-card--on" : ""}`}
      style={{ borderLeftColor: marcado ? "var(--fin-nevoa)" : situacaoFaixa(l.ped_situacao) }}
      onClick={onSel}
      onDoubleClick={onDuplo}
      data-testid="ped-lista-card"
    >
      <div className="pv1-card__esq">
        <div className="pv1-card__cli">
          <b>{l.cli_nomred || l.cli_nome}</b>
          <span className="pv1-mono pv1-mute">#{l.ped_cliente}</span>
        </div>
        {l.cli_cnpj && <div className="pv1-mono pv1-card__cnpj">{maskCNPJ(l.cli_cnpj)}</div>}
        <div className="pv1-card__meta">
          <span className="pv1-mono pv1-card__num">#{l.ped_pedido}</span>
          <i aria-hidden />
          <span className="pv1-mute">{dataBR(l.ped_data)}</span>
          {mostrarIndustria && l.for_nomered && (
            <>
              <i aria-hidden />
              <span className="pv1-mute pv1-card__ind">{l.for_nomered}</span>
            </>
          )}
        </div>
        {l.ped_oc && (
          <div className="pv1-card__oc">
            <span className="pv1-mute">OC</span> <b className="pv1-mono">{l.ped_oc}</b>
          </div>
        )}
      </div>
      <div className="pv1-card__dir">
        <span className={`fin-selo ${situacaoSelo(l.ped_situacao)}`}>
          {situacaoRotulo(l.ped_situacao, l.ped_canal_criacao)}
        </span>
        <b className="pv1-mono">{reais(l.ped_totliq)}</b>
        {comSaldo && (
          <span className="pv1-card__saldo" data-testid="ped-lista-saldo">
            {l.ped_saldo_txt ? `a faturar ${l.ped_saldo_txt}` : "nada a faturar"}
            {l.ped_parado_txt ? ` · ${l.ped_parado_txt}` : ""}
          </span>
        )}
      </div>
    </button>
  );
}

/** F9b: as ações de CICLO DE VIDA (o backend já as tem); cada botão só liga se a situação permitir. */
const CICLO = [
  { acao: "converter", icone: ArrowRightCircle, matiz: "teal" },
  { acao: "aceitar-portal", icone: Inbox, matiz: "verde" },
  { acao: "transmitir", icone: Send, matiz: "azul" },
  { acao: "reabrir", icone: Repeat, matiz: "ambar" },
] as const;

const ACOES = [
  { rot: "Visualizar", icone: Eye, matiz: "azul", ativa: true },
  { rot: "Editar", icone: Pencil, matiz: "teal", ativa: true },
  { rot: "Duplicar", icone: Copy, matiz: "ambar", acao: "duplicar" },
  { rot: "Trocar cliente", icone: ArrowLeftRight, matiz: "azul", troca: "trocar" },
  { rot: "Duplicar p/ outro cliente", icone: CopyPlus, matiz: "ambar", troca: "duplicar" },
  { rot: "Excluir", icone: Ban, matiz: "vermelho", acao: "excluir" },
  { rot: "Imprimir", icone: Printer, matiz: "roxo", ativa: true },
  { rot: "Compartilhar", icone: Share2, matiz: "ciano", ativa: true },
  { rot: "Faturar", icone: CreditCard, matiz: "teal", acao: "faturar" },
  /* onda R4 (A1): liga só quando o servidor reconhece o formato do portal da indústria do pedido */
  { rot: "Portais", icone: Globe, matiz: "verde", portal: true },
  /* raspa R2 (item 13): o painel IRIS do V1 (Recomprar · Expandir mix · IRIS Analisa), em janela própria */
  { rot: "IRIS", icone: Sparkles, matiz: "teal", ativa: true },
] as const;

function Detalhe({
  l,
  todas,
  onEditar,
  onVisualizar,
  onImprimir,
  onEnviar,
  lido,
  lidoErro,
  onAcao,
  onTroca,
  onRevisar,
  portais,
  onPortais,
  onDesfazerConsolidacao,
  onIris,
  periodo,
  rev,
}: {
  l: LinhaPedido | null;
  todas: LinhaPedido[];
  onEditar: () => void;
  onVisualizar: () => void;
  onImprimir: () => void;
  onEnviar: () => void;
  lido: PedidoGravado | null;
  lidoErro: string;
  onAcao: (a: AcaoCiclo) => void;
  onTroca: (modo: AlvoDaTroca["modo"]) => void;
  onRevisar: () => void;
  /** «Portais»: ligado ou não, e o porquê (texto do servidor) */
  portais: { ativa: boolean; titulo: string };
  onPortais: () => void;
  onDesfazerConsolidacao: (origens: string[]) => void;
  onIris: () => void;
  /** o período da lista (a curva ABC do cliente é medida nele, como no V1) */
  periodo: { inicio: string; fim: string };
  rev: number;
}) {
  const comIris = useAuthStore((st) => iaLigada(st.user));
  const comPortal = useAuthStore((st) => portalLojistaLigadoNaEmpresa(st.user));

  const [aviso, setAviso] = React.useState("");
  const [compartilhar, setCompartilhar] = React.useState(false);
  /* trocar de pedido fecha o popover e limpa o aviso */
  React.useEffect(() => {
    setCompartilhar(false);
    setAviso("");
  }, [l?.ped_pedido, l?.ped_industria]);
  if (!l) {
    return (
      <section className="pv1-det pv1-det--vazio" aria-label="Detalhe do pedido">
        <Package size={34} aria-hidden />
        <p>Selecione um pedido para visualizar</p>
      </section>
    );
  }
  const outros = todas
    .filter((o) => o.ped_cliente === l.ped_cliente && o.ped_pedido !== l.ped_pedido)
    .slice(0, 5);
  return (
    <section className="pv1-det" aria-label="Detalhe do pedido" data-testid="ped-detalhe">
      <header className="pv1-det__cab">
        <div>
          <div className="pv1-det__num pv1-mono">#{l.ped_pedido}</div>
          <div className="pv1-det__selos">
            <span className={`fin-selo ${situacaoSelo(l.ped_situacao)}`} data-testid="ped-det-selo">
              {situacaoRotulo(l.ped_situacao, l.ped_canal_criacao)}
            </span>
            {ehDoPortal(l.ped_canal_criacao) && (
              <BotaoRevisao l={l} lido={lido} onRevisar={onRevisar} />
            )}
          </div>
        </div>
        <div className="pv1-det__valor">
          <span className="pv1-mute">Valor total</span>
          <b className="pv1-mono">{reais(l.ped_totliq)}</b>
        </div>
      </header>
      <div className="pv1-det__cli">
        <b>{l.cli_nomred || l.cli_nome}</b>
        {l.cli_cnpj && <span className="pv1-mono pv1-mute">{maskCNPJ(l.cli_cnpj)}</span>}
        <span className="pv1-mute">{l.for_nomered}</span>
      </div>
      <div className="pv1-det__info">
        <Info icone={Calendar} rot="Data" val={dataBR(l.ped_data)} />
        <Info
          icone={Package}
          rot="Itens"
          val={`${l.ped_total_items ?? "—"} itens · ${fmtDecimalExibicao(l.ped_total_quant) || "—"} un`}
        />
        <Info icone={Globe} rot="Canal" val={l.ped_tabela || "Padrão"} />
        <Info icone={Hash} rot="OC do cliente" val={l.ped_oc || "—"} mono />
      </div>
      {lido?.consolidacao &&
        lido.ped_pedido === l.ped_pedido &&
        lido.ped_industria === l.ped_industria && (
          <div className="pv1-bloco pv1-consol__info" data-testid="ped-det-consolidacao">
            <Layers size={15} aria-hidden />
            <span>{lido.consolidacao.texto}</span>
            {lido.consolidacao.papel === "mestre" && (
              <button
                type="button"
                className="fin-btn pv1-acao pv1-m--vermelho"
                disabled={!lido.consolidacao.pode_desfazer}
                title={lido.consolidacao.motivo ?? "Devolver os pedidos à fila de consolidação"}
                data-testid="ped-acao-desfazer-consolidacao"
                onClick={() =>
                  lido.consolidacao && onDesfazerConsolidacao(lido.consolidacao.origens)
                }
              >
                <Undo2 size={15} aria-hidden /> Desfazer consolidação
              </button>
            )}
          </div>
        )}

      <div className="pv1-acoes" role="group" aria-label="Ações do pedido">
        {ACOES.filter((a) => a.rot !== "IRIS" || comIris).map(
          ({ rot, icone: Icone, matiz, ...resto }) => {
            const acao = "acao" in resto ? (resto.acao as AcaoCiclo) : undefined;
            const troca = "troca" in resto ? (resto.troca as AlvoDaTroca["modo"]) : undefined;
            const h = acao
              ? habilitacao(acao, l.ped_situacao, lido?.transmissao)
              : troca === "trocar"
                ? habilitacaoDaTroca(l.ped_situacao, lido?.transmissao)
                : troca === "duplicar"
                  ? habilitacaoDaDuplicacao(l.ped_situacao)
                  : null;
            const ehPortal = "portal" in resto;
            const ativa = ehPortal
              ? portais.ativa
              : acao || troca
                ? !!h?.ok
                : "ativa" in resto && !!resto.ativa;
            const titulo = ehPortal
              ? portais.titulo
              : acao || troca
                ? h?.ok
                  ? rot
                  : (h?.motivo ?? EM_BREVE)
                : ativa
                  ? rot
                  : EM_BREVE;
            return (
              <button
                key={rot}
                type="button"
                className={`fin-btn pv1-acao pv1-m--${matiz}`}
                disabled={!ativa}
                title={titulo}
                data-testid={troca ? `ped-acao-${troca}-cliente` : `ped-acao-${rot.toLowerCase()}`}
                onClick={
                  !ativa
                    ? undefined
                    : acao
                      ? () => onAcao(acao)
                      : troca
                        ? () => onTroca(troca)
                        : rot === "Editar"
                          ? onEditar
                          : rot === "Visualizar"
                            ? onVisualizar
                            : rot === "Imprimir"
                              ? onImprimir
                              : rot === "IRIS"
                                ? onIris
                                : ehPortal
                                  ? onPortais
                                  : () => setCompartilhar((v) => !v)
                }
                aria-expanded={rot === "Compartilhar" ? compartilhar : undefined}
              >
                <Icone size={15} aria-hidden />
                {rot}
              </button>
            );
          },
        )}
      </div>
      <div className="pv1-acoes pv1-acoes--ciclo" role="group" aria-label="Ciclo de vida do pedido">
        {CICLO.filter((c) => c.acao !== "aceitar-portal" || comPortal).map(
          ({ acao, icone: Icone, matiz }) => {
            const h = habilitacao(acao, l.ped_situacao, lido?.transmissao);
            return (
              <button
                key={acao}
                type="button"
                className={`fin-btn pv1-acao pv1-m--${matiz}`}
                disabled={!h.ok}
                title={h.ok ? ROTULO_ACAO[acao] : (h.motivo ?? "")}
                data-testid={`ped-acao-${acao}`}
                onClick={h.ok ? () => onAcao(acao) : undefined}
              >
                <Icone size={15} aria-hidden />
                {acao === "transmitir" && PDF_SERVIDOR_LIGADO
                  ? "Registrar envio"
                  : ROTULO_ACAO[acao]}
              </button>
            );
          },
        )}
        {/* R2 item 9: o pedido excluído (filtro «Excluídos») volta a Pedido pelo ciclo que o servidor já tem */}
        {habilitacao("restaurar", l.ped_situacao).ok && (
          <button
            type="button"
            className="fin-btn pv1-acao pv1-m--azul"
            data-testid="ped-acao-restaurar"
            title="Restaurar o pedido excluído (volta a Pedido)"
            onClick={() => onAcao("restaurar")}
          >
            <Undo2 size={15} aria-hidden />
            {ROTULO_ACAO.restaurar}
          </button>
        )}
        {PDF_SERVIDOR_LIGADO && (
          <button
            type="button"
            className="fin-btn pv1-acao pv1-m--teal"
            data-testid="ped-acao-enviar"
            title="Enviar o pedido à indústria (e-mail, WhatsApp ou registrar)"
            onClick={onEnviar}
          >
            <Send size={15} aria-hidden />
            Enviar à indústria
          </button>
        )}
      </div>

      {compartilhar && (
        <div
          className="pv1-compart"
          role="group"
          aria-label="Compartilhar o pedido"
          data-testid="ped-compartilhar"
        >
          <p className="pv1-mute">
            Nada é enviado por aqui: você revisa e confirma no próprio WhatsApp.
          </p>
          <div className="pv1-compart__acoes">
            <button
              type="button"
              className="fin-btn pv1-acao pv1-m--verde"
              data-testid="ped-compartilhar-whatsapp"
              onClick={() => {
                window.open(
                  `https://wa.me/?text=${encodeURIComponent(textoCompartilhar(l))}`,
                  "_blank",
                  "noopener",
                );
                setAviso("WhatsApp aberto com a mensagem pronta; falta só você confirmar o envio.");
              }}
            >
              <MessageCircle size={15} aria-hidden /> WhatsApp
            </button>
            <button
              type="button"
              className="fin-btn pv1-acao pv1-m--ciano"
              data-testid="ped-compartilhar-copiar"
              onClick={() => {
                const t = textoCompartilhar(l);
                navigator.clipboard
                  .writeText(t)
                  .then(() => setAviso("Texto copiado."))
                  .catch(() =>
                    setAviso("Não foi possível copiar aqui; selecione e copie manualmente."),
                  );
              }}
            >
              <Check size={15} aria-hidden /> Copiar texto
            </button>
            {!PDF_SERVIDOR_LIGADO && (
              <button
                type="button"
                className="fin-btn pv1-acao pv1-m--azul"
                disabled
                title={EM_BREVE}
              >
                <Mail size={15} aria-hidden /> E-mail
              </button>
            )}
          </div>
          {aviso && (
            <p className="pv1-compart__aviso" role="status">
              {aviso}
            </p>
          )}
        </div>
      )}

      <div className="pv1-cards2">
        <BlocoFaturamento pedido={l.ped_pedido} industria={l.ped_industria} rev={rev} />
        <div className="pv1-bloco">
          <h3>Últimos pedidos do cliente</h3>
          {outros.length === 0 ? (
            <p className="pv1-mute">Nenhum outro pedido no período.</p>
          ) : (
            <ul className="pv1-ult">
              {outros.map((o) => (
                <li key={`${o.ped_pedido}/${o.ped_industria}`}>
                  <span className="pv1-mono">#{o.ped_pedido}</span>
                  <span className="pv1-mute">{dataBR(o.ped_data)}</span>
                  <b className="pv1-mono">{reais(o.ped_totliq)}</b>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <ResumoDoClienteBloco
        cliente={l.ped_cliente}
        industria={l.ped_industria}
        inicio={periodo.inicio}
        fim={periodo.fim}
      />

      <div className="pv1-bloco">
        <h3>Dados do pedido</h3>
        <dl className="pv1-dados">
          <div>
            <dt>Cond. pagamento</dt>
            <dd>{l.ped_condpag || "—"}</dd>
          </div>
          <div>
            <dt>Frete</dt>
            <dd>{freteTexto(l.ped_tipofrete)}</dd>
          </div>
          <div>
            <dt>Comprador</dt>
            <dd>{l.ped_comprador || "—"}</dd>
          </div>
          <div>
            <dt>Tabela de preço</dt>
            <dd>{l.ped_tabela || "—"}</dd>
          </div>
          {/* J (portal ou WhatsApp): o que o REP completa ou confere antes de aceitar; só aparece quando existe */}
          {dadosDoJ({
            situacao: l.ped_situacao,
            emailcomp: l.ped_emailcomp,
            cliind: l.ped_cliind,
            vendedor: l.ped_vendedor,
            vendedorNome: l.ven_nome,
          }).map((d) => (
            <div key={d.id} data-testid={`ped-det-${d.id}`}>
              <dt>{d.rot}</dt>
              <dd>{d.val}</dd>
            </div>
          ))}
          <div>
            <dt>Envio à indústria</dt>
            <dd data-testid="ped-envio">
              <LinhaEnvio
                base={envioTexto(lido, lidoErro)}
                pedido={l.ped_pedido}
                industria={l.ped_industria}
                rev={rev}
              />
            </dd>
          </div>
        </dl>
      </div>
    </section>
  );
}

/**
 * Revisão do J do portal: o botão ao lado do selo abre o que o lojista enviou. Em J diz quantas coisas conferir (âmbar) ou
 * «Conferir» (sem pendência); depois do aceite vira «Texto do lojista». Só aparece quando a leitura do pedido trouxe o bloco.
 */
function BotaoRevisao({
  l,
  lido,
  onRevisar,
}: {
  l: LinhaPedido;
  lido: PedidoGravado | null;
  onRevisar: () => void;
}) {
  if (!lido?.portal || lido.ped_pedido !== l.ped_pedido || lido.ped_industria !== l.ped_industria)
    return null;
  const emJ = l.ped_situacao === "J";
  const n = lido.portal.conferencias.length;
  return (
    <button
      type="button"
      className={`fin-btn pv1-acao pv1-det__revisar pv1-m--${emJ && n > 0 ? "ambar" : "teal"}`}
      data-testid="ped-portal-revisar"
      title={
        emJ
          ? "Ver o que o lojista digitou, as linhas que ficaram fora e o que conferir antes de aceitar"
          : "Ver o que o lojista digitou no portal"
      }
      onClick={onRevisar}
    >
      <ClipboardCheck size={14} aria-hidden />
      {emJ ? (n > 0 ? `Conferir (${n})` : "Conferir") : "Texto do lojista"}
    </button>
  );
}

/** F10d: o resumo de faturamento do pedido selecionado, em leitura (vale também para C/E com notas legadas). Só exibe o que o servidor diz. */
function BlocoFaturamento({
  pedido,
  industria,
  rev,
}: {
  pedido: string;
  industria: number;
  rev: number;
}) {
  const [resumo, setResumo] = React.useState<ResumoFaturamento | null>(null);
  const [erro, setErro] = React.useState(false);
  React.useEffect(() => {
    setResumo(null);
    setErro(false);
    let vivo = true;
    carregarFaturamento({ pedido, industria })
      .then((r) => vivo && setResumo(r))
      .catch(() => vivo && setErro(true));
    return () => {
      vivo = false;
    };
  }, [pedido, industria, rev]);
  return (
    <div className="pv1-bloco" data-testid="ped-bloco-faturamento">
      <h3>Faturamento</h3>
      {erro ? (
        <p className="pv1-mute">Não foi possível conferir o faturamento agora.</p>
      ) : !resumo ? (
        <p className="pv1-mute">Conferindo…</p>
      ) : (
        <>
          <p className="pv1-fat__resumo-linha">
            <span className="pv1-mute">Faturado</span>{" "}
            <b className="pv1-fat__num" data-testid="ped-bloco-faturado">
              {reais(resumo.faturado)}
            </b>{" "}
            <span className="pv1-mute">de</span>{" "}
            <b className="pv1-fat__num">{reais(resumo.total_liquido)}</b>{" "}
            <span className="pv1-mute">
              · saldo {reais(resumo.saldo)} · {textoDoPercentual(resumo.percentual)}
            </span>
          </p>
          <div className={`pv1-fat__barra pv1-fat__barra--${tomDaBarra(resumo)}`}>
            <i style={{ width: larguraDaBarra(resumo.percentual) }} />
          </div>
          {resumo.notas.length === 0 ? (
            <p className="pv1-mute">Nenhuma nota lançada.</p>
          ) : (
            <ul className="pv1-ult">
              {resumo.notas.slice(0, 3).map((n) => (
                <li key={n.fat_lancto}>
                  <span className="pv1-fat__num">NF {n.nf ?? "—"}</span>
                  <span className="pv1-mute">{dataBR(n.data)}</span>
                  <b className="pv1-fat__num">{reais(n.valor)}</b>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}

/**
 * §2.1: a linha «Envio à indústria» mantém RN-101 («Sem registro de envio», nunca «não enviado») e, com o interruptor ligado,
 * ganha o destinatário, o canal em português, a marca «simulado», «destinatários não conferidos» e o alerta âmbar de indústria
 * sem e-mail. Vem do endpoint LEVE `…/envio-resumo` (sem montar documento nem PDF), com debounce de 300 ms e AbortController:
 * navegar por vários pedidos em sequência rápida não gera rajada. Se falhar, a linha fica como era.
 */
function LinhaEnvio({
  base,
  pedido,
  industria,
  rev,
}: {
  base: string;
  pedido: string;
  industria: number;
  rev: number;
}) {
  const [resumo, setResumo] = React.useState<ResumoDoEnvio | null>(null);
  const alvo = React.useRef({ pedido, industria });
  const busca = React.useMemo(
    () =>
      criarBuscaComDebounce<ResumoDoEnvio>(
        (_chave, sinal) => lerResumoDoEnvio(alvo.current.pedido, alvo.current.industria, sinal),
        300,
      ),
    [],
  );
  React.useEffect(() => () => busca.cancelar(), [busca]);
  React.useEffect(() => {
    setResumo(null);
    alvo.current = { pedido, industria };
    if (!PDF_SERVIDOR_LIGADO) return;
    busca.agendar(`${pedido}|${industria}|${rev}`, setResumo);
  }, [busca, pedido, industria, rev]);
  const ultimo = resumo?.ultimo;
  return (
    <>
      <span>{base}</span>
      {ultimo && (
        <span className="pv1-mute" data-testid="ped-envio-detalhe">
          {" "}
          · {ultimo.canal}
          {ultimo.simulado ? " (simulado)" : ""}
          {ultimo.para.length > 0 ? ` para ${ultimo.para.join(", ")}` : ""}
          {ultimo.nao_conferidos ? "; destinatários não conferidos" : ""}
          {ultimo.recusados.length > 0 ? `; recusado: ${ultimo.recusados.join(", ")}` : ""}
        </span>
      )}
      {resumo?.industria_sem_email && (
        <span className="pv1-env__erro" data-testid="ped-envio-sem-email">
          {" "}
          · A indústria {resumo.industria_nome} não tem e-mail no cadastro.
        </span>
      )}
    </>
  );
}

/** Estado do envio com as palavras do servidor (RN-101: «sem registro de envio», nunca «não enviado»). */
function envioTexto(p: PedidoGravado | null, erro: string): string {
  if (erro) return erro;
  const t = p?.transmissao;
  if (!t) return "Conferindo…";
  if (t.estado === "sem_registro") return "Sem registro de envio";
  const ult = t.ultima
    ? `${dataBR(t.ultima.em)} por ${t.ultima.por}${t.ultima.canal ? ` (${t.ultima.canal})` : ""}`
    : "";
  return t.estado === "transmitido"
    ? `Enviado em ${ult}`
    : `Reaberto para edição (envio anterior em ${ult}); precisa ser enviado de novo`;
}

/** Tipo de frete do pedido: só F/C viram texto; vazio/nulo = «não informado» (nunca vira CIF por omissão). */
function freteTexto(t: string | null | undefined): string {
  const v = String(t ?? "")
    .trim()
    .toUpperCase();
  if (v.startsWith("F")) return "FOB — cliente paga";
  if (v.startsWith("C")) return "CIF — indústria paga";
  return "não informado";
}

/** Texto pronto para compartilhar (V1: mensagem do WhatsApp). Só dados do pedido; SEM link e SEM token (o V1 punha o JWT na URL). */
function textoCompartilhar(l: LinhaPedido): string {
  return (
    `Olá! Segue o pedido *${l.ped_pedido}*.\n\n` +
    `Cliente: *${l.cli_nomred || l.cli_nome || ""}*\n` +
    `Total: *${reais(l.ped_totliq)}*`
  );
}

function Info({
  icone: Icone,
  rot,
  val,
  mono,
}: {
  icone: React.ComponentType<{ size?: number; "aria-hidden"?: boolean }>;
  rot: string;
  val: string;
  mono?: boolean;
}) {
  return (
    <div className="pv1-info">
      <Icone size={13} aria-hidden />
      <span className="pv1-mute">{rot}</span>
      <b className={mono ? "pv1-mono" : undefined}>{val}</b>
    </div>
  );
}

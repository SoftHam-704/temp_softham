import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import {
  AlertTriangle,
  CalendarClock,
  ChevronDown,
  FilePlus2,
  FileSpreadsheet,
  Info,
  PackagePlus,
  Printer,
  RotateCw,
  UserRound,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { useMdi } from "@/lib/mdi";
import { chaveGrade } from "@/lib/dbGridCore";
import {
  celulasDoRetrato,
  dataBr,
  detalheDaIndustria,
  detalheDoMotivo,
  fraseDoValor,
  industriaComCodigo,
  industriasDoPedido,
  linhaDoVendedor,
  linhasDoMotivo,
  linhasDoRecorte,
  linhasDoVendedor,
  mesAno,
  motivosDoRecorte,
  listaDosVendedores,
  nomesDosVendedores,
  reais,
  rodapeDaFila,
  rotuloCurtoDoMotivo,
  separarCompradoras,
  textoDoGrupo,
  type DocumentoDaFila,
  type FechamentoDoMes,
  type LinhaDaFila,
  type LinhaPorVendedor,
  type LojaDaLinha,
  type RespostaFechamento,
  type Tom,
} from "@/lib/fechamento";
import {
  documentoDoPlano,
  type PlanilhaDoFechamento,
  type PlanoDoFechamento,
} from "@/lib/fechamentoAdaptador";
import { gerarPlanilhaDoFechamento } from "@/lib/fechamentoPlanilha";
import { comoAcharNoRepOne } from "@/lib/fechamentoComoAchar";
import { useAuthStore } from "@/stores/useAuthStore";
import { useCrmDisponivel } from "@/lib/customersCrm";
import { motivoQueBloqueiaItem } from "@/components/nav/permissaoDoMenu";
import { useReservaDoChip } from "./useReservaDoChip";
import { baixarXlsx } from "./fin/finExcel";
import { Dica } from "@/components/ui/dica";
import { TooltipProvider } from "@/components/ui/tooltip";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { TAM_EDITOR } from "./pedidos/tema";
import { DbGrid, type DbGridCol } from "./DbGrid";
import { FechBotao, FechFolha, FechGrade, FechRaiz, FechSegmento, FechTopo } from "./fech/FechKit";
import { useImpressaoDoFechamento } from "./fech/useImpressaoDoFechamento";
import { DocumentoDoFechamentoView, DocumentoImpresso } from "./fech/FechDocumento";

/* ============================================================
   FechamentoWindow — O FECHAMENTO DO MÊS (F2 do war game `plano-fechamento`, decisão D-PF-01).

   A janela SÓ MOSTRA. Toda conta (retrato, variações no mesmo ponto em dias úteis, projeção, meta, a fila, o "em jogo",
   a aferição, o PLANO e a planilha) vem pronta de `GET /fechamento` e `GET /fechamento/planilha`; aqui se formata e se
   dispõe. Quem precisar de outro número pede o campo ao servidor — a tela não soma, não divide, não compara.

   ── F9b-ligação (28/11/2026): A JANELA É O DOCUMENTO ENVIADO À R.O ─────────
     Hamilton (28/11): a janela fica IGUAL ao documento (o HTML do plano de 24/11) e com identidade PRÓPRIA (`.fech-raiz`,
     docs/TEMA-FECHAMENTO.md). O plano do servidor (`data.plano`, F9a) passa pelo ADAPTADOR PURO (`lib/fechamentoAdaptador.ts`)
     e vira o documento da casca (`fech/FechDocumento.tsx`): Retrato · Quanto vale · as listas 1 a 5 · Por vendedor (gestor)
     · O que não deu para medir — e, POR ÚLTIMO, a «Visão geral»: a fila única de sempre, com os filtros e as ações da
     linha (o documento começa no Retrato, como o HTML; a fila é a ferramenta de trabalho, a um clique). As ações do
     «O que fazer» levam à aba e às linhas que o servidor apontou. Excel = a planilha do servidor (uma aba por lista);
     Imprimir = o documento inteiro em papel (o mecanismo de impressão do Financeiro).

   ── F9c (29/11/2026): «não aceito nada menor que aquilo» ────────────────────
     O título em negrito das ações, o sinal dos cartões e o celular do WhatsApp vêm do servidor; nada cortado nas grades;
     a seção «Como achar isso no RepOne» (aba «No RepOne»): cada atalho abre a janela certa, com a regra de permissão do
     menu (o que o usuário não pode abrir aparece desligado, com o motivo); e a janela RESERVA embaixo a área do chip
     flutuante da barra de tarefas (medida, `useReservaDoChip`) para nenhum conteúdo ficar por baixo dele.

   ── ANTES DO DIA 15 (modo simples; o servidor não manda plano) ─────────────
     Só o retrato, com uma frase de quando a fila aparece: no começo do mês todo mundo "faltou" e a fila enganaria.

   ── A VISÃO GERAL: A FILA (F3/F6/F8, a mesma de antes, na pele do Financeiro) ───
     Um cliente ou rede por linha, o motivo, as indústrias que faltaram (sempre com código), o valor "em jogo" e, para o
     gestor, o vendedor; a ordem é a do servidor. Os chips filtram por motivo — só selecionam linhas; contagens e o total
     do rodapé filtrado vêm prontos em `fila.motivos`. F6 (só gestor): o filtro «Vendedor» seleciona as linhas que o
     SERVIDOR deu a cada um; «Por vendedor» é a tabela do retrato por vendedor. Ações: abrir o cliente, novo pedido para o
     cliente×indústria e «Mix» (a cotação no editor já no Expandir mix) — Pedido/Mix só onde o pedido V2 GRAVA (D-PF-10).
   ============================================================ */

/* F8: o SINAL de cada motivo (tema base IRIS: teal = ativo, âmbar = alerta). Não é enfeite, é categoria: um documento
   vivo esperando o REP (pedido do portal, cotação) = ativo; algo que o cliente costumava fazer e não fez (de sempre,
   recompra, fiel) = alerta; a meta da indústria é a lente do gestor, não um sinal do cliente = neutro. */
type Sinal = "ativo" | "alerta" | "neutro";
const SINAL_DO_MOTIVO: Record<string, Sinal> = {
  portal: "ativo",
  cotacao: "ativo",
  de_sempre_que_faltou: "alerta",
  recompra_vencendo: "alerta",
  fiel_sem_compra: "alerta",
  industria_abaixo_da_meta: "neutro",
};
const sinalDoMotivo = (m: string): Sinal => SINAL_DO_MOTIVO[m] ?? "neutro";

/** O tom de uma célula do retrato (modo simples) na pele do Financeiro. */
const TOM_DA_CELULA: Record<Tom, string> = {
  neutro: "",
  ok: " fech-celula__valor--ok",
  alerta: " fech-celula__valor--aviso",
};

/** Menus abertos (portal, fora da pele da janela — o cromo do app): 13px, itens com respiro, foco no tom do acento. */
const MENU = "z-[100000] max-h-72 min-w-[220px] overflow-y-auto text-[13px]";
const ITEM = "py-2 text-[13px] focus:bg-iris/15 focus:text-foreground";
const ROTULO_MENU = "text-[12px] font-semibold text-muted-foreground";
const ICONE = "h-4 w-4 shrink-0";
const ICONE_LINHA = "h-3.5 w-3.5 shrink-0";

/** Até 4 etiquetas cabem nas duas linhas da célula; com mais, 3 + «+N» (a dica lista as que ficaram de fora). O motivo
 *  do em jogo nunca fica escondido. Só escolhe o que aparece: a ordem é a do servidor. */
function motivosVisiveis(r: LinhaDaFila): { visiveis: string[]; ocultos: string[] } {
  if (r.motivos.length <= 4) return { visiveis: r.motivos, ocultos: [] };
  const primeiros = r.motivos.slice(0, 3);
  const doEmJogo = r.motivoDoEmJogo;
  const visiveis =
    doEmJogo && r.motivos.includes(doEmJogo) && !primeiros.includes(doEmJogo)
      ? [...primeiros.slice(0, 2), doEmJogo]
      : primeiros;
  return { visiveis, ocultos: r.motivos.filter((m) => !visiveis.includes(m)) };
}

/** A fila em linhas simples para o DbGrid (`Record<string, unknown>`). */
type LinhaGrade = LinhaDaFila & Record<string, unknown>;

/** A resposta de `GET /fechamento` com o plano da F9a (aditivo: ausente numa resposta antiga ou antes do dia 15). */
type FechamentoComPlano = FechamentoDoMes & { plano?: PlanoDoFechamento | null };

/** «novembro/2026» → «Novembro» (o seletor cabe no topo; o ano vem do título do documento). */
const rotuloCurto = (rotulo: string) => {
  const nome = rotulo.split("/")[0] ?? rotulo;
  return nome.charAt(0).toUpperCase() + nome.slice(1);
};

export function FechamentoWindow() {
  const { openWindow } = useMdi();
  const [exportando, setExportando] = React.useState(false);
  const { imprimindo, imprimir } = useImpressaoDoFechamento();
  /* F9c: a área embaixo que o chip da barra de tarefas cobriria (medida; 0 quando ele não alcança a janela) */
  const [refRaiz, reservaDoChip] = useReservaDoChip();
  const estiloDaRaiz = reservaDoChip ? { paddingBottom: reservaDoChip } : undefined;
  const user = useAuthStore((st) => st.user);
  const crmDisponivel = useCrmDisponivel();

  /* F11 (01/12/2026): o MÊS que a janela mostra. `undefined` = ainda não decidido (a 1ª resposta, do mês corrente, diz se o
     padrão é o mês fechado); «corrente» ou AAAA-MM do mês fechado = a escolha (do servidor ou do usuário). */
  const [escolha, setEscolha] = React.useState<string | undefined>(undefined);
  const mesPedido = escolha && escolha !== "corrente" ? escolha : null;
  const { data, isLoading, isError, error, refetch, isFetching } = useQuery<
    RespostaFechamento & { data: FechamentoComPlano }
  >({
    queryKey: ["fechamento", "mes", mesPedido ?? "corrente"],
    queryFn: async () =>
      (await api.get("/fechamento", { params: mesPedido ? { mes: mesPedido } : undefined })).data,
    staleTime: 5 * 60_000,
    /* trocar de mês não pisca a tela anterior vazia: mostra a anterior até a nova chegar */
    placeholderData: (anterior) => anterior,
  });
  const infoMes = data?.meta?.mes;
  /* o padrão do servidor (nos 5 primeiros dias úteis: o mês que acabou) decide UMA vez, na 1ª resposta */
  React.useEffect(() => {
    if (escolha !== undefined || !infoMes) return;
    setEscolha(infoMes.fechadoSugerido?.chave ?? "corrente");
  }, [escolha, infoMes]);

  /* D-PF (28/11): «Pedido» e «Mix» só aparecem onde o pedido V2 GRAVA (o servidor diz; falha ou desligado = escondidos) */
  const escrita = useQuery({
    queryKey: ["pedido", "escrita-status"],
    queryFn: async () =>
      ((await api.get("/orders/escrita-status")).data as { data: { ligada: boolean } }).data
        .ligada === true,
    staleTime: 5 * 60_000,
    retry: false,
  });
  const podePedir = escrita.data === true;

  const f: FechamentoComPlano | undefined = data?.data;
  const geradoEm = data?.meta?.geradoEm ?? "";
  /* o documento: o plano do servidor pelo adaptador PURO (nenhum número nasce aqui) */
  const doc = React.useMemo(
    () =>
      f?.plano && f.escopo !== "sem_carteira"
        ? documentoDoPlano(f.plano, {
            escopo: f.escopo,
            geradoEm,
            mesesDoCostume: f.fila?.regra.meses ?? 6,
          })
        : null,
    [f, geradoEm],
  );

  /* F9c: «Como achar isso no RepOne» — os atalhos com a regra de permissão do MENU (o REP não recebe o item de metas) */
  const gestorDoPlano = f?.escopo === "gestor";
  const comoAcharMontado = React.useMemo(
    () =>
      comoAcharNoRepOne(gestorDoPlano, (item) => motivoQueBloqueiaItem(item, user, crmDisponivel)),
    [gestorDoPlano, user, crmDisponivel],
  );
  const comoAchar = React.useMemo(
    () => ({
      dados: comoAcharMontado.doc,
      onAbrir: (id: string) => {
        const j = comoAcharMontado.janelas[id];
        if (j) openWindow(j.janela, j.ctx === undefined ? undefined : { ctx: j.ctx });
      },
    }),
    [comoAcharMontado, openWindow],
  );

  const abrirFicha = React.useCallback(
    (clienteId: number) => openWindow("clientes-crud", { ctx: { clienteId } }),
    [openWindow],
  );
  const novoPedido = React.useCallback(
    (clienteId: number, industriaId: number) =>
      openWindow("pedido-editor", {
        size: TAM_EDITOR,
        ctx: { cliente: clienteId, industria: industriaId },
      }),
    [openWindow],
  );
  /* F6: «Ampliar mix» = a cotação aberta no editor, já no cartão «Expandir mix» (o motor que existe, com a tabela dela) */
  const ampliarMix = React.useCallback(
    (d: DocumentoDaFila) =>
      openWindow("pedido-editor", {
        size: TAM_EDITOR,
        ctx: { pedido: d.pedido, industria: d.industria.id, mix: true },
      }),
    [openWindow],
  );

  /* EXCEL: a planilha PRONTA do servidor (uma aba por lista, as colunas do plano de 24/11, o nome de arquivo dele) */
  const baixarPlanilha = async () => {
    setExportando(true);
    try {
      const r = (
        await api.get("/fechamento/planilha", {
          params: mesPedido ? { mes: mesPedido } : undefined,
        })
      ).data as {
        data: PlanilhaDoFechamento | null;
      };
      if (!r.data) {
        toast.info("A planilha do plano aparece a partir do dia 15.");
        return;
      }
      baixarXlsx(await gerarPlanilhaDoFechamento(r.data), r.data.arquivo);
    } catch (e) {
      toast.error(
        `Não foi possível gerar o Excel: ${e instanceof Error ? e.message : "erro desconhecido"}`,
      );
    } finally {
      setExportando(false);
    }
  };

  const extra = React.useMemo(
    () =>
      f?.fila?.montada
        ? {
            rotulo: "Visão geral",
            conta: f.fila.totais.linhas,
            render: (ancora: string[]) => (
              <VisaoGeral
                key={ancora.join(",")}
                f={f}
                inicial={ancora[0] ?? null}
                podePedir={podePedir}
                onFicha={abrirFicha}
                onPedido={novoPedido}
                onMix={ampliarMix}
              />
            ),
          }
        : undefined,
    [f, podePedir, abrirFicha, novoPedido, ampliarMix],
  );

  if (isLoading) {
    /* esqueleto HONESTO: as caixas do documento, sem número nenhum */
    return (
      <FechRaiz janela ref={refRaiz} style={estiloDaRaiz} data-estado="carregando" aria-busy="true">
        <FechTopo titulo="Plano de fechamento" subtitulo="Montando o fechamento do mês…" />
        <div className="fech-esqueleto" aria-hidden>
          <div className="fech-esqueleto__abas" />
          <div className="fech-esqueleto__cartoes">
            {[1, 2, 3, 4, 5].map((i) => (
              <div key={i} className="fech-esqueleto__cartao" />
            ))}
          </div>
          <div className="fech-esqueleto__corpo">
            <div className="fech-esqueleto__caixa" />
            <div className="fech-esqueleto__caixa fech-esqueleto__caixa--escura" />
          </div>
        </div>
      </FechRaiz>
    );
  }

  if (isError || !f) {
    return (
      <FechRaiz janela ref={refRaiz} style={estiloDaRaiz} data-estado="erro">
        <FechTopo
          titulo="Plano de fechamento"
          subtitulo="O fechamento do mês não pôde ser montado."
        />
        <div className="fech-estado">
          <AlertTriangle className="fech-estado__icone fech-estado__icone--risco" aria-hidden />
          <p className="fech-estado__titulo">Não foi possível montar o fechamento do mês.</p>
          <p className="fech-nota">
            {error instanceof Error ? error.message : "Tente novamente em instantes."}
          </p>
          <FechBotao onClick={() => void refetch()} disabled={isFetching}>
            <RotateCw className={ICONE} aria-hidden />
            Tentar de novo
          </FechBotao>
        </div>
      </FechRaiz>
    );
  }

  /* Sem retrato = a base não tem venda, ou o operador não tem carteira: vazio HONESTO, sem número. */
  if (!f.retrato) {
    return (
      <FechRaiz janela ref={refRaiz} style={estiloDaRaiz} data-estado="vazio">
        <FechTopo titulo="Plano de fechamento" subtitulo="Fechamento do mês" />
        <div className="fech-estado">
          <Info className="fech-estado__icone" aria-hidden />
          <p className="fech-estado__titulo">
            {f.escopo === "sem_carteira"
              ? "Seu usuário ainda não tem carteira de clientes."
              : "Ainda não há venda para fechar."}
          </p>
          {f.notas.map((n) => (
            <p key={n} className="fech-nota">
              {n}
            </p>
          ))}
        </div>
      </FechRaiz>
    );
  }

  const r = f.retrato;
  const simples = f.modo === "simples";
  const subtituloSimples = `Dados de venda até ${dataBr(r.dadosAte, true)}${
    r.diaEmAndamento ? " (o dia ainda está correndo)" : ""
  }. ${r.pontoDaComparacao?.texto ?? r.regua}`;

  return (
    <TooltipProvider>
      <FechRaiz
        janela
        ref={refRaiz}
        style={estiloDaRaiz}
        data-estado={simples ? "simples" : "completo"}
      >
        <FechTopo
          titulo={doc ? doc.cabecalho.titulo : `Fechamento de ${mesAno(r.ano, r.mes)}`}
          subtitulo={doc ? doc.cabecalho.subtitulo : subtituloSimples}
        >
          {/* F11: o mês que acabou continua aqui; o REP lê quando tiver tempo (no último dia ele está vendendo) */}
          {infoMes && (
            <FechSegmento
              rotulo="Mês do fechamento"
              valor={infoMes.atual.fechado ? infoMes.anterior.chave : "corrente"}
              onMudar={(id) => setEscolha(id === "corrente" ? "corrente" : id)}
              opcoes={[
                {
                  id: infoMes.anterior.chave,
                  rotulo: `${rotuloCurto(infoMes.anterior.rotulo)} · fechado`,
                },
                {
                  id: "corrente",
                  rotulo: `${rotuloCurto(infoMes.corrente.rotulo)} · em andamento`,
                },
              ]}
            />
          )}
          <Dica texto="Baixa a planilha do plano: uma aba por lista, com as colunas «Liguei», «Vendeu» e «Observação» para preencher.">
            <FechBotao
              chassi
              data-acao="excel"
              onClick={baixarPlanilha}
              disabled={exportando || !doc}
            >
              <FileSpreadsheet className={ICONE} aria-hidden />
              Excel
            </FechBotao>
          </Dica>
          <Dica texto="Imprime (ou salva em PDF) o plano inteiro, todas as seções em sequência, em papel.">
            <FechBotao chassi data-acao="imprimir" onClick={imprimir} disabled={!doc}>
              <Printer className={ICONE} aria-hidden />
              Imprimir
            </FechBotao>
          </Dica>
        </FechTopo>

        {doc ? (
          <DocumentoDoFechamentoView doc={doc} extra={extra} comoAchar={comoAchar} />
        ) : (
          /* ── MODO SIMPLES (antes do dia 15) ou resposta sem plano: o retrato e, se houver, a fila ── */
          <div className="fech-corpo fech-simples">
            <div data-secao="retrato" className="fech-celulas">
              {celulasDoRetrato(r).map((c) => (
                <div key={c.id} data-celula={c.id} className="fin-card fech-celula">
                  <div className="fech-celula__rotulo">{c.rotulo}</div>
                  <div className={`fech-celula__valor${TOM_DA_CELULA[c.tom]}`}>{c.valor}</div>
                  <div className="fech-celula__detalhe">{c.detalhe}</div>
                </div>
              ))}
            </div>
            {simples || !f.fila?.montada ? (
              <div data-secao="modo-simples" className="fech-estado">
                <CalendarClock className="fech-estado__icone fech-estado__icone--ok" aria-hidden />
                <p className="fech-estado__titulo">
                  A fila de quem faltou aparece a partir do dia 15. No começo do mês quase todo
                  mundo ainda não comprou, e a lista só enganaria.
                </p>
                <p className="fech-nota">
                  Por enquanto vale o retrato acima: o mês contra o mesmo ponto do mês passado.
                </p>
              </div>
            ) : (
              <VisaoGeral
                f={f}
                inicial={null}
                podePedir={podePedir}
                onFicha={abrirFicha}
                onPedido={novoPedido}
                onMix={ampliarMix}
              />
            )}
          </div>
        )}

        {imprimindo && doc && (
          <FechFolha>
            <DocumentoImpresso doc={doc} comoAchar={comoAchar.dados} />
          </FechFolha>
        )}
      </FechRaiz>
    </TooltipProvider>
  );
}

/**
 * A «VISÃO GERAL»: a fila única (F3/F6/F8), na pele do Financeiro. `inicial` = a linha que uma ação do «O que fazer» apontou
 * (a âncora: a fila abre sem filtro, com ela selecionada e à vista).
 */
function VisaoGeral({
  f,
  inicial,
  podePedir,
  onFicha,
  onPedido,
  onMix,
}: {
  f: FechamentoDoMes;
  inicial: string | null;
  podePedir: boolean;
  onFicha: (clienteId: number) => void;
  onPedido: (clienteId: number, industriaId: number) => void;
  onMix: (d: DocumentoDaFila) => void;
}) {
  const [sel, setSel] = React.useState<string | null>(inicial);
  /** O motivo filtrado pelos chips (null = todos). */
  const [motivo, setMotivo] = React.useState<string | null>(null);
  /** F6 (só gestor): o vendedor filtrado (a chave do servidor; null = todos) e a vista (a fila ou a tabela por vendedor). */
  const [vendedor, setVendedor] = React.useState<string | null>(null);
  const [vista, setVista] = React.useState<"fila" | "vendedores">("fila");

  const gestor = f.escopo === "gestor";
  const porVendedor = gestor ? f?.porVendedor : undefined;
  const doVendedor = linhaDoVendedor(porVendedor, vendedor);
  const todas = f.fila?.montada ? (f.fila.linhas as LinhaGrade[]) : [];
  const linhas = linhasDoVendedor(linhasDoMotivo(todas, motivo), doVendedor ? vendedor : null);
  const porVista = vista === "vendedores" && !!porVendedor;

  const cols = React.useMemo<DbGridCol<LinhaGrade>[]>(() => {
    const meses = f.fila?.regra.meses ?? 6;
    const base: DbGridCol<LinhaGrade>[] = [
      {
        key: "nome",
        label: "Cliente ou rede",
        w: 210,
        wPct: 20,
        sortVal: (r) => r.nome,
        footer: "Total",
        render: (r) => (
          <div className="fech-fila__quem">
            <div data-nome className="fech-fila__nome">
              {r.nome}
            </div>
            <Dica texto={textoDoGrupo(r)}>
              <div className="fech-fila__sub">{textoDoGrupo(r)}</div>
            </Dica>
          </div>
        ),
      },
      {
        key: "industrias",
        label: "Indústria ou detalhe",
        w: 180,
        flex: true,
        sortVal: (r) => r.industrias.map((i) => i.id).join(","),
        render: (r) =>
          r.industrias.length > 0 ? (
            <div className="fech-fila__inds">
              {r.industrias.slice(0, 2).map((i) => (
                <Dica key={i.id} texto={detalheDaIndustria(i, meses)}>
                  <div className="fech-fila__ind">
                    <span className="fech-fila__ind-nome">{industriaComCodigo(i)}</span>
                    <span className="fech-fila__ind-valor">{reais(i.emJogo)}</span>
                  </div>
                </Dica>
              ))}
              {r.industrias.length > 2 ? (
                <Dica
                  texto={r.industrias
                    .slice(2)
                    .map((i) => detalheDaIndustria(i, meses))
                    .join(" · ")}
                >
                  <span className="fech-fila__sub">e mais {r.industrias.slice(2).length}</span>
                </Dica>
              ) : null}
            </div>
          ) : r.motivos[0] ? (
            /* F3: sem indústria «de sempre», a linha mostra a frase do servidor do primeiro motivo. F9c: nada fica
               escondido por reticências — a frase longa abre por inteiro no clique (a linha cresce) */
            <DetalheRecolhivel motivo={r.motivos[0]} texto={detalheDoMotivo(r, r.motivos[0])} />
          ) : null,
      },
      {
        key: "motivos",
        label: "Motivo",
        w: 180,
        sortVal: (r) => r.motivos.join(","),
        render: (r) => {
          const { visiveis, ocultos } = motivosVisiveis(r);
          return (
            <div className="fech-fila__motivos">
              {visiveis.map((m) => (
                <Dica key={m} texto={detalheDoMotivo(r, m)}>
                  <span
                    data-motivo={m}
                    data-do-em-jogo={r.motivoDoEmJogo === m ? "sim" : undefined}
                    className={`fech-etiqueta fech-etiqueta--${sinalDoMotivo(m)}${
                      r.motivoDoEmJogo === m ? " fech-etiqueta--forte" : ""
                    }`}
                  >
                    {rotuloCurtoDoMotivo(f.fila, m)}
                  </span>
                </Dica>
              ))}
              {ocultos.length > 0 ? (
                <Dica
                  texto={ocultos
                    .map((m) => `${rotuloCurtoDoMotivo(f.fila, m)}: ${detalheDoMotivo(r, m)}`)
                    .join(" · ")}
                >
                  <span className="fech-etiqueta fech-etiqueta--neutro">+{ocultos.length}</span>
                </Dica>
              ) : null}
            </div>
          );
        },
      },
      {
        key: "emJogo",
        label: "Em jogo",
        w: 150,
        align: "right",
        firstDir: -1,
        sortVal: (r) => r.emJogo,
        /* F8: o número que decide — Inter, maior e em peso; dígitos de largura igual */
        render: (r) =>
          r.textoDoEmJogo ? (
            <Dica texto={r.textoDoEmJogo}>
              <span className="fech-fila__emjogo">{reais(r.emJogo)}</span>
            </Dica>
          ) : (
            <span className="fech-fila__emjogo">{reais(r.emJogo)}</span>
          ),
        footer: f.fila ? (
          <span className="fech-fila__total">
            {reais(rodapeDaFila(f.fila, motivo, doVendedor))}
          </span>
        ) : undefined,
      },
    ];
    if (gestor)
      base.push({
        key: "vendedores",
        label: "Vendedor",
        w: 120,
        sortVal: (r) => nomesDosVendedores(r),
        /* F8: o 1º vendedor inteiro (até 2 linhas) e «+N» para os demais — a dica lista todos */
        render: (r) => {
          const lista = listaDosVendedores(r);
          return lista.length > 0 ? (
            <Dica texto={nomesDosVendedores(r)}>
              <div className="fech-fila__vend">
                <div className="fech-fila__vend-nome">{lista[0]}</div>
                {lista.length > 1 ? (
                  <div className="fech-fila__sub">+{lista.slice(1).length}</div>
                ) : null}
              </div>
            </Dica>
          ) : (
            <span className="fech-fila__sub">—</span>
          );
        },
      });
    /* F8: a coluna das ações tem a largura do que ela mostra — com «Pedido»/«Mix» (pedido V2 grava) ou só «Cliente»
       (D-PF-10). A chave muda junto para a DbGrid não reaproveitar a largura do outro caso. */
    base.push({
      key: podePedir ? "acoes-pedido" : "acoes",
      label: "Abrir",
      w: podePedir ? 292 : 150,
      sortable: false,
      render: (r) => (
        <Acoes
          linha={r}
          podePedir={podePedir}
          onFicha={onFicha}
          onPedido={onPedido}
          onMix={onMix}
        />
      ),
    });
    return base;
  }, [f, gestor, motivo, doVendedor, podePedir, onFicha, onPedido, onMix]);

  /* F6: a tabela do retrato por vendedor (só gestor) — números e ordem do servidor; o clique filtra a fila por ele */
  const colsVendedor = React.useMemo<DbGridCol<LinhaPorVendedor & Record<string, unknown>>[]>(
    () => [
      {
        key: "nome",
        label: "Vendedor",
        w: 260,
        flex: true,
        sortVal: (x) => x.nome,
        render: (x) => (
          <span className={x.semDono ? "fech-fila__sub" : "fech-fila__nome"}>
            {x.id !== null ? `${x.id} · ${x.nome}` : x.nome}
          </span>
        ),
        footer: "Total",
      },
      {
        key: "vendido",
        label: "Vendido no mês",
        w: 180,
        align: "right",
        firstDir: -1,
        sortVal: (x) => x.vendido,
        render: (x) => <span className="fech-fila__total">{reais(x.vendido)}</span>,
        footer: porVendedor ? (
          <span className="fech-fila__total">{reais(porVendedor.totais.vendido)}</span>
        ) : undefined,
      },
      {
        key: "emJogo",
        label: "Em jogo",
        w: 170,
        align: "right",
        firstDir: -1,
        sortVal: (x) => x.emJogo,
        render: (x) => <span className="fech-fila__total">{reais(x.emJogo)}</span>,
        footer: porVendedor ? (
          <span className="fech-fila__total">{reais(porVendedor.totais.emJogo)}</span>
        ) : undefined,
      },
      {
        key: "linhas",
        label: "Linhas da fila",
        w: 140,
        align: "right",
        firstDir: -1,
        sortVal: (x) => x.linhas,
        render: (x) => <span>{x.linhas}</span>,
        footer: porVendedor ? <span>{String(porVendedor.totais.linhas)}</span> : undefined,
      },
    ],
    [porVendedor],
  );

  const fraseDaFila = porVista && porVendedor ? porVendedor.texto : fraseDoValor(f, motivo);

  return (
    <div className="fech-geral" data-secao="visao-geral">
      {/* ── ONDE BUSCAR: filtro por motivo e o recorte por vendedor ── */}
      <div className="fech-geral__barra">
        <h2 className="fech-geral__titulo">
          Onde buscar
          {f.fila?.texto ? (
            <Dica texto={f.fila.texto}>
              <span
                tabIndex={0}
                className="fech-geral__info"
                aria-label={`Como somamos: ${f.fila.texto}`}
              >
                <Info className="h-4 w-4" aria-hidden />
              </span>
            </Dica>
          ) : null}
        </h2>
        {f.fila?.motivos && !porVista ? (
          /* F3: o filtro por motivo — os números de cada chip vêm do servidor (F6: os do vendedor filtrado) */
          <div
            data-secao="chips-motivo"
            role="group"
            aria-label="Filtrar a fila por motivo"
            className="fech-geral__chips"
          >
            <ChipDeMotivo
              ativo={motivo === null}
              rotulo="Todos"
              n={linhasDoRecorte(f.fila, doVendedor)}
              dica={f.fila.texto ?? "Toda a fila."}
              onClick={() => setMotivo(null)}
            />
            {motivosDoRecorte(f.fila, doVendedor)
              .filter((m) => m.linhas > 0 || m.id === motivo)
              .map((m) => (
                <ChipDeMotivo
                  key={m.id}
                  id={m.id}
                  ativo={motivo === m.id}
                  rotulo={m.rotuloCurto}
                  n={m.linhas}
                  dica={`${m.rotulo}: ${m.descricao} Nas ${m.linhas} ${
                    m.linhas === 1 ? "linha" : "linhas"
                  }: ${reais(m.valor)} por este motivo.`}
                  onClick={() => setMotivo(motivo === m.id ? null : m.id)}
                />
              ))}
          </div>
        ) : null}
      </div>
      {/* a frase do «quanto vale» (recolhível) e, à direita, o recorte por vendedor — na mesma faixa (F8) */}
      <div className="fech-geral__faixa">
        {fraseDaFila ? (
          <FraseRecolhivel key={fraseDaFila} texto={fraseDaFila} />
        ) : (
          <div className="fech-geral__vao" />
        )}
        {porVendedor ? (
          /* F6 (só gestor): o filtro por vendedor e a tabela do retrato por vendedor */
          <div data-secao="recorte-vendedor" className="fech-geral__recorte">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <FechBotao
                  tom={doVendedor ? "ligado" : undefined}
                  data-filtro-vendedor={vendedor ?? "todos"}
                  className="max-w-[230px]"
                  aria-label="Filtrar a fila por vendedor"
                >
                  <UserRound className={ICONE} aria-hidden />
                  <span className="truncate">
                    {doVendedor ? doVendedor.nome : "Todos os vendedores"}
                  </span>
                  <ChevronDown className={ICONE} aria-hidden />
                </FechBotao>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className={MENU}>
                <DropdownMenuLabel className={ROTULO_MENU}>
                  Fila de qual vendedor?
                </DropdownMenuLabel>
                <DropdownMenuItem
                  className={ITEM}
                  data-vendedor="todos"
                  onSelect={() => {
                    setVendedor(null);
                    setVista("fila");
                  }}
                >
                  Todos os vendedores
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                {porVendedor.linhas.map((x) => (
                  <DropdownMenuItem
                    key={x.chave}
                    className={ITEM}
                    data-vendedor={x.chave}
                    onSelect={() => {
                      setVendedor(x.chave);
                      setVista("fila");
                    }}
                  >
                    {x.id !== null ? `${x.id} · ${x.nome}` : x.nome}
                    <span className="ml-auto pl-3 font-semibold tabular-nums text-muted-foreground">
                      {x.linhas}
                    </span>
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
            <Dica texto="O retrato por vendedor: o vendido no mês pela carteira de hoje, o em jogo e as linhas da fila de cada um. Clique num vendedor para ver a fila dele.">
              <FechBotao
                tom={porVista ? "ligado" : undefined}
                data-vista={vista}
                aria-pressed={porVista}
                onClick={() => setVista(porVista ? "fila" : "vendedores")}
              >
                <Users className={ICONE} aria-hidden />
                Por vendedor
              </FechBotao>
            </Dica>
          </div>
        ) : null}
      </div>

      {/* ── FILA (ou a tabela por vendedor). A coluna flex faz a grade terminar ACIMA do rodapé ── */}
      {porVista && porVendedor ? (
        <FechGrade data-secao="por-vendedor" data-grade="fechamento-vendedores">
          <DbGrid<LinhaPorVendedor & Record<string, unknown>>
            cols={colsVendedor}
            rows={porVendedor.linhas as (LinhaPorVendedor & Record<string, unknown>)[]}
            rowKey={(x) => x.chave}
            storageKey={chaveGrade("fechamento-vendedores")}
            rowHeight={40}
            onRowClick={(x) => {
              setVendedor(x.chave);
              setVista("fila");
            }}
            keyboardNav
            ariaLabel="Retrato do mês por vendedor: vendido, em jogo e linhas da fila de cada um"
            headerClassName="fech-grade__cab"
            footerClassName="fech-grade__rod"
            emptyText={<span data-estado="sem-vendedor">Nenhuma venda nem linha no mês.</span>}
          />
        </FechGrade>
      ) : (
        <FechGrade data-grade="fechamento-fila">
          <DbGrid<LinhaGrade>
            cols={cols}
            rows={linhas}
            rowKey={(l) => l.chave}
            storageKey={chaveGrade("fechamento-fila", 2)}
            rowHeight={64}
            selectedKey={sel}
            rolarParaSelecionada
            onRowClick={(l) => setSel(l.chave)}
            keyboardNav
            ordemInicial={{ key: "emJogo", dir: -1 }}
            ariaLabel="Fila do fechamento do mês: clientes e redes que costumam comprar e ainda não compraram"
            headerClassName="fech-grade__cab"
            footerClassName="fech-grade__rod"
            emptyText={
              (motivo !== null || doVendedor) && todas.length > 0 ? (
                <span data-estado="fila-vazia-no-motivo">
                  {doVendedor
                    ? "Nenhuma linha deste vendedor com este filtro."
                    : "Nenhuma linha com este motivo."}
                </span>
              ) : (
                <span data-estado="fila-vazia">
                  Ninguém da sua carteira deixou de comprar o que costuma. Nada a procurar neste
                  momento.
                </span>
              )
            }
          />
        </FechGrade>
      )}

      {f.notas.length > 0 ? (
        <div data-secao="notas" className="fech-geral__notas">
          <Dica
            texto={
              <ul className="list-disc space-y-1 pl-4">
                {f.notas.map((n) => (
                  <li key={n}>{n}</li>
                ))}
              </ul>
            }
            lado="top"
          >
            <span tabIndex={0} className="fech-geral__info">
              <Info className="h-4 w-4" aria-hidden />
              Como ler este fechamento ({f.notas.length})
            </span>
          </Dica>
        </div>
      ) : null}
    </div>
  );
}

/**
 * F8: a frase do «quanto vale» (texto do servidor) como bloco secundário — uma linha, e «Ler tudo» abre o resto. O botão
 * só aparece quando a frase não cabe.
 */
/**
 * F9c: a frase do motivo numa célula da fila — duas linhas e, quando ela é maior, um CONTROLE que a abre por inteiro (a
 * linha cresce; «Recolher» volta). Nada some por reticências sem aviso: o recolhido é declarado (`aria-expanded`) e o
 * texto inteiro também está na lista do motivo (abas 1 a 5) e na dica.
 */
function DetalheRecolhivel({ motivo, texto }: { motivo: string; texto: string }) {
  const [aberta, setAberta] = React.useState(false);
  const [transborda, setTransborda] = React.useState(false);
  const ref = React.useRef<HTMLSpanElement>(null);
  React.useEffect(() => {
    const el = ref.current;
    if (!el || aberta) return;
    const medir = () => setTransborda(el.scrollHeight > el.clientHeight + 1);
    medir();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(medir);
    ro.observe(el);
    return () => ro.disconnect();
  }, [texto, aberta]);
  return (
    <span className="fech-fila__detalhe">
      <Dica texto={texto}>
        <span
          ref={ref}
          data-detalhe={motivo}
          data-recolhida={aberta ? undefined : "sim"}
          className={`fech-fila__det${aberta ? "" : " fech-fila__det--recolhida"}`}
        >
          {texto}
        </span>
      </Dica>
      {transborda || aberta ? (
        <button
          type="button"
          className="fech-fila__ler"
          aria-expanded={aberta}
          onClick={(e) => {
            e.stopPropagation();
            setAberta(!aberta);
          }}
        >
          {aberta ? "Recolher" : "Ler tudo"}
        </button>
      ) : null}
    </span>
  );
}

function FraseRecolhivel({ texto }: { texto: string }) {
  const [aberta, setAberta] = React.useState(false);
  const [transborda, setTransborda] = React.useState(false);
  const ref = React.useRef<HTMLParagraphElement>(null);
  React.useEffect(() => {
    const el = ref.current;
    if (!el || aberta) return;
    const medir = () => setTransborda(el.scrollHeight > el.clientHeight + 1);
    medir();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(medir);
    ro.observe(el);
    return () => ro.disconnect();
  }, [texto, aberta]);
  return (
    <div className="fech-frase">
      {/* o respiro vertical fica FORA do parágrafo: o corte da linha única é na borda do conteúdo, sem meia linha vazando */}
      <div className="fech-frase__corpo">
        <p
          ref={ref}
          data-secao="valor"
          className={`fech-frase__texto${aberta ? "" : " fech-frase__texto--uma"}`}
        >
          {texto}
        </p>
      </div>
      {transborda || aberta ? (
        <FechBotao compacto data-ler-tudo aria-expanded={aberta} onClick={() => setAberta(!aberta)}>
          <ChevronDown
            className={`${ICONE} fech-frase__seta${aberta ? " fech-frase__seta--aberta" : ""}`}
            aria-hidden
          />
          {aberta ? "Recolher" : "Ler tudo"}
        </FechBotao>
      ) : null}
    </div>
  );
}

/** Um chip do filtro por motivo (F3): o rótulo e o número de linhas vêm do servidor; clicar só seleciona. */
function ChipDeMotivo({
  id,
  ativo,
  rotulo,
  n,
  dica,
  onClick,
}: {
  id?: string;
  ativo: boolean;
  rotulo: string;
  n: number;
  dica: string;
  onClick: () => void;
}) {
  return (
    <Dica texto={dica}>
      <button
        type="button"
        data-chip={id ?? "todos"}
        aria-pressed={ativo}
        onClick={onClick}
        className="fech-chip"
      >
        {id ? (
          <span aria-hidden className={`fech-chip__ponto fech-chip__ponto--${sinalDoMotivo(id)}`} />
        ) : null}
        {rotulo}
        <span className="fech-chip__n">{n}</span>
      </button>
    </Dica>
  );
}

/**
 * Abrir o cliente, novo pedido (cliente × indústria) e, com cotação viva na linha (F6), «Mix»: a cotação no editor, já no
 * «Expandir mix». Rede com várias lojas escolhe a loja num menu; mais de uma cotação, a cotação num menu.
 * F8: sempre visíveis; a principal da linha (Pedido; sem ele, Mix; sem os dois, Cliente) leva o acento.
 */
function Acoes({
  linha,
  podePedir,
  onFicha,
  onPedido,
  onMix,
}: {
  linha: LinhaDaFila;
  /** O pedido V2 grava neste tenant? Não: «Pedido» e «Mix» ficam escondidos (abririam só o aviso de bloqueio). */
  podePedir: boolean;
  onFicha: (clienteId: number) => void;
  onPedido: (clienteId: number, industriaId: number) => void;
  onMix: (d: DocumentoDaFila) => void;
}) {
  const unicaLoja = linha.lojas.length === 1 ? linha.lojas[0] : null;
  /* F6: as indústrias do pedido = as «de sempre» + (gestor) as «abaixo da meta», na ordem do servidor */
  const inds = industriasDoPedido(linha);
  const unicaIndustria = inds.length === 1 ? inds[0] : null;
  const cotacoes = linha.cotacoes ?? [];
  const unicaCotacao = cotacoes.length === 1 ? cotacoes[0] : null;
  const principal =
    inds.length > 0 && podePedir ? "pedido" : cotacoes.length > 0 && podePedir ? "mix" : "cliente";
  const tom = (a: "cliente" | "pedido" | "mix") => (a === principal ? "principal" : undefined);
  return (
    <div className="fech-fila__acoes" onClick={(e) => e.stopPropagation()}>
      {unicaLoja ? (
        <FechBotao
          compacto
          tom={tom("cliente")}
          data-acao-linha="cliente"
          onClick={() => onFicha(unicaLoja.id)}
          aria-label={`Abrir o cliente ${unicaLoja.nome}`}
        >
          <UserRound className={ICONE_LINHA} aria-hidden />
          Cliente
        </FechBotao>
      ) : (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <FechBotao
              compacto
              tom={tom("cliente")}
              data-acao-linha="cliente"
              aria-label={`Abrir uma loja de ${linha.nome}`}
            >
              <UserRound className={ICONE_LINHA} aria-hidden />
              Cliente
              <ChevronDown className={ICONE_LINHA} aria-hidden />
            </FechBotao>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className={MENU}>
            <DropdownMenuLabel className={ROTULO_MENU}>
              Abrir a ficha de qual loja?
            </DropdownMenuLabel>
            <ItensDeLoja
              lojas={linha.lojas}
              rotuloCompravam={
                unicaIndustria
                  ? `Compravam a ${unicaIndustria.id}`
                  : "Compravam as indústrias que faltaram"
              }
              onLoja={onFicha}
            />
          </DropdownMenuContent>
        </DropdownMenu>
      )}

      {/* F3: linha sem indústria «de sempre» (só cotação, portal, recompra ou fiel) não tem indústria a sugerir */}
      {inds.length === 0 || !podePedir ? null : unicaLoja && unicaIndustria ? (
        <FechBotao
          compacto
          tom={tom("pedido")}
          data-acao-linha="pedido"
          onClick={() => onPedido(unicaLoja.id, unicaIndustria.id)}
          aria-label={`Novo pedido de ${unicaLoja.nome} na indústria ${industriaComCodigo(unicaIndustria)}`}
        >
          <FilePlus2 className={ICONE_LINHA} aria-hidden />
          Pedido
        </FechBotao>
      ) : (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <FechBotao
              compacto
              tom={tom("pedido")}
              data-acao-linha="pedido"
              aria-label={`Novo pedido para ${linha.nome}: escolher indústria e loja`}
            >
              <FilePlus2 className={ICONE_LINHA} aria-hidden />
              Pedido
              <ChevronDown className={ICONE_LINHA} aria-hidden />
            </FechBotao>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className={MENU}>
            <DropdownMenuLabel className={ROTULO_MENU}>
              {unicaLoja ? "Novo pedido em qual indústria?" : "Novo pedido: indústria e loja"}
            </DropdownMenuLabel>
            {inds.map((i) =>
              unicaLoja ? (
                <DropdownMenuItem
                  key={i.id}
                  className={ITEM}
                  onSelect={() => onPedido(unicaLoja.id, i.id)}
                >
                  {industriaComCodigo(i)}
                </DropdownMenuItem>
              ) : (
                <DropdownMenuSub key={i.id}>
                  <DropdownMenuSubTrigger className={ITEM}>
                    {industriaComCodigo(i)}
                  </DropdownMenuSubTrigger>
                  <DropdownMenuSubContent className={MENU}>
                    <ItensDeLoja
                      lojas={i.lojas ?? linha.lojas}
                      rotuloCompravam={`Compravam a ${i.id}`}
                      onLoja={(id) => onPedido(id, i.id)}
                    />
                  </DropdownMenuSubContent>
                </DropdownMenuSub>
              ),
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      )}

      {/* F6: «Ampliar» virou AÇÃO — só com cotação viva (o Expandir mix precisa da tabela de um pedido aberto) */}
      {cotacoes.length === 0 || !podePedir ? null : unicaCotacao ? (
        <Dica
          texto={`Abre a cotação ${unicaCotacao.pedido} (${industriaComCodigo(unicaCotacao.industria)}) no pedido, já no «Expandir mix»: o que a carteira compra e este cliente ainda não.`}
        >
          <FechBotao
            compacto
            tom={tom("mix")}
            data-acao="mix"
            onClick={() => onMix(unicaCotacao)}
            aria-label={`Ampliar o mix na cotação ${unicaCotacao.pedido}`}
          >
            <PackagePlus className={ICONE_LINHA} aria-hidden />
            Mix
          </FechBotao>
        </Dica>
      ) : (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <FechBotao
              compacto
              tom={tom("mix")}
              data-acao="mix"
              aria-label={`Ampliar o mix de ${linha.nome}: escolher a cotação`}
            >
              <PackagePlus className={ICONE_LINHA} aria-hidden />
              Mix
              <ChevronDown className={ICONE_LINHA} aria-hidden />
            </FechBotao>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className={MENU}>
            <DropdownMenuLabel className={ROTULO_MENU}>
              Ampliar o mix em qual cotação?
            </DropdownMenuLabel>
            {cotacoes.map((d) => (
              <DropdownMenuItem
                key={`${d.pedido}|${d.industria.id}`}
                className={ITEM}
                onSelect={() => onMix(d)}
              >
                {d.pedido} · {industriaComCodigo(d.industria)}
                {linha.tipo === "rede" ? ` · loja ${d.loja.id}` : ""}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  );
}

/**
 * As lojas de um menu: primeiro as que COMPRAVAM (marca do servidor), depois as demais, cada grupo na ordem recebida.
 * Sem a marca (resposta antiga), a lista sai como veio, sem rótulos.
 */
function ItensDeLoja({
  lojas,
  rotuloCompravam,
  onLoja,
}: {
  lojas: readonly LojaDaLinha[];
  rotuloCompravam: string;
  onLoja: (clienteId: number) => void;
}) {
  const { compravam, demais } = separarCompradoras(lojas);
  const item = (l: LojaDaLinha) => (
    <DropdownMenuItem
      key={l.id}
      className={ITEM}
      data-comprava={l.comprava ? "sim" : "nao"}
      onSelect={() => onLoja(l.id)}
    >
      {l.id} · {l.nome}
    </DropdownMenuItem>
  );
  if (compravam.length === 0) return <>{demais.map(item)}</>;
  return (
    <>
      <DropdownMenuLabel className="text-[12px] font-semibold text-iris">
        {rotuloCompravam}
      </DropdownMenuLabel>
      {compravam.map(item)}
      {demais.length > 0 ? (
        <>
          <DropdownMenuSeparator />
          <DropdownMenuLabel className={ROTULO_MENU}>Demais lojas da rede</DropdownMenuLabel>
          {demais.map(item)}
        </>
      ) : null}
    </>
  );
}

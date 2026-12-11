import * as React from "react";
import { AlertTriangle, Package, Trash2 } from "lucide-react";
import { DbGrid, type DbGridCol } from "@/components/mdi/DbGrid";
import {
  PedBusca,
  PedCampo,
  PedCampos,
  PedDescontos,
  PedFaixa,
  PedParte,
  PedPill,
  PedSelect,
  type PedFaixaTom,
  type PedOpcaoBusca,
} from "@/components/mdi/ped/PedKit";
import { TAM_EDITOR } from "./pedidos/tema";
import { PedVendedor } from "./pedidos/PedVendedor";
import { FinCard, FinRaiz, FinRotulo, FinTitulo } from "@/components/mdi/fin/FinKit";
import { ImprimirPedidoDialog } from "./pedidos/ImprimirPedidoDialog";
import { EnviarIndustriaDialog } from "./pedidos/EnviarIndustriaDialog";
import { habilitacaoDoEnvio } from "@/lib/pedido/envio-industria";
import { PDF_SERVIDOR_LIGADO } from "@/lib/pedido/documento";
import { ErroDeAcao, executarAcao } from "@/lib/pedido/ciclo";
import "./pedidos/pedidos-fin.css";
import { maskMoneyBR, maskPercentBR } from "@/lib/br-format";
import { chaveGrade } from "@/lib/dbGridCore";
import { useMdi } from "@/lib/mdi";
import {
  catalogoPrecos,
  catalogoResolvido,
  expandirMixDoCliente,
  historicoDoCliente,
  lerCliente,
  type ClienteBusca,
  type CompraDoHistorico,
  type SugestaoDeMix,
  type IndustriaBusca,
  type ProdutoCatalogo,
  type PrecoResolvido,
  type ProdutoPreco,
} from "@/lib/pedido/api";
import {
  codigoNumerico,
  fmtDecimalExibicao,
  fmtDecimalTexto,
  fmtDescontoPct,
  fmtQuando,
  fmtReais,
  hojeIso,
  maskQuantidade,
} from "@/lib/pedido/formato";
import { usePedido, type CtxPedido, type LinhaItem } from "@/lib/pedido/usePedido";
import type { ItemDigitado } from "@/lib/forms/PedidoForm";
import { prioridadeDeBusca, produtoCasa } from "@/lib/pedido/pesquisaProduto";
import { maskQuantidadePref, somarQuantidades } from "@/lib/pedido/quantidade";
import { BarraProdutividade, DuplicadoDialog, type Duplicado } from "./pedidos/ProdutividadeItens";

/* ============================================================
   PedidoWindow — a janela MDI do pedido (F8 do war game pedido-insert-edit), NÃO-singleton: uma por pedido/rascunho.
   Sob `.ped-raiz`. Só MOSTRA o que o servidor calcula: nenhum preço, desconto efetivo ou total é calculado aqui.
   O ciclo de vida (cálculo com sequência, rascunho, gravar, 409) está em `lib/pedido/usePedido.ts`.
   Atalhos escopados à janela (onKeyDown do próprio PedRaiz): Ctrl+S grava; Alt+I vai ao código do produto; Esc cancela a
   edição do item. Ctrl+K é da IRIS e Ctrl+M é do mega menu: esta janela não os captura.
   ============================================================ */

type LinhaCat = ProdutoCatalogo & Record<string, unknown>;
type LinhaHist = CompraDoHistorico & Record<string, unknown>;
type LinhaMix = SugestaoDeMix & Record<string, unknown>;

type Aba = "princ" | "itens" | "faturas" | "compr";

const ABAS: { id: Aba; rotulo: string; breve?: boolean }[] = [
  { id: "princ", rotulo: "PRINC." },
  { id: "itens", rotulo: "ITENS" },
  { id: "faturas", rotulo: "FATURAS", breve: true },
  { id: "compr", rotulo: "COMPR.", breve: true },
];

const ROTULO_SITUACAO: Record<string, string> = {
  P: "Pedido",
  C: "Cotação",
  F: "Faturado",
  A: "Cotação confirmada",
  J: "WhatsApp / Portal",
  X: "Excluído",
  E: "Excluído",
  G: "Garantia",
  N: "Notificação",
  L: "Legado",
  Q: "Aguardando consolidação",
  U: "Consolidado em outro pedido",
};

const CAMADA: Record<string, { rotulo: string; classe: string }> = {
  B: { rotulo: "Bruto", classe: "ped-camada" },
  E: { rotulo: "Especial", classe: "ped-camada ped-camada--especial" },
  P: { rotulo: "Promoção", classe: "ped-camada ped-camada--menor" },
  PC: { rotulo: "Promo cliente", classe: "ped-camada ped-camada--menor" },
  M: { rotulo: "Menor preço", classe: "ped-camada ped-camada--menor" },
  L: { rotulo: "Legado", classe: "ped-camada" },
};

const FRETE = [
  { value: "C", label: "CIF" },
  { value: "F", label: "FOB" },
];

const SITUACAO_NOVO = [
  { value: "", label: "Padrão do usuário" },
  { value: "P", label: "Pedido" },
  { value: "C", label: "Cotação" },
];

export function PedidoWindow({
  ctx,
  winId,
}: {
  ctx?: unknown;
  winId?: string;
  minimized?: boolean;
}) {
  const { closeWindow, openWindow } = useMdi();
  const p = usePedido(ctx as CtxPedido | undefined);
  const campoProduto = React.useRef<HTMLInputElement>(null);
  /* F6 do Fechamento do mês: «Ampliar mix» abre direto na aba ITENS, no cartão «Expandir mix» */
  const abrirNoMix = !!(ctx as CtxPedido | undefined)?.mix;
  const [aba, setAba] = React.useState<Aba>(abrirNoMix ? "itens" : "princ");
  /* raspa R2 (item 4): «Imprimir» abre o diálogo dos modelos do V1 (13, 1) com ordem, grupos e Excel */
  const [imprimindo, setImprimindo] = React.useState(false);
  /* F10e-1: com o interruptor ligado o «Imprimir» abre o PDF do servidor (pedido GRAVADO); desligado = folha da tela (padrão) */
  const imprimir = React.useCallback(() => {
    if (PDF_SERVIDOR_LIGADO && p.pedido) {
      /* F10e-4: o PDF abre numa janela MDI (blob com cabeçalho de autenticação, nunca token na URL) */
      openWindow("pedido-pdf", {
        ctx: {
          pedido: p.pedido.ped_pedido,
          industria: p.pedido.ped_industria,
          abrirEm: Date.now(),
        },
      });
      return;
    }
    if (p.pedido) setImprimindo(true);
  }, [p.pedido, openWindow]);
  const [enviando, setEnviando] = React.useState(false);
  const habEnvio = habilitacaoDoEnvio({
    gravado: !!p.pedido,
    edicaoPendente: !p.leitura && p.sujo,
  });
  /* «Imprimir» da lista: abre o pedido em leitura e dispara a impressão/PDF do navegador UMA vez, quando ele carregou */
  const jaImprimiu = React.useRef(false);
  const querImprimir = !!(ctx as CtxPedido | undefined)?.imprimir;
  React.useEffect(() => {
    if (!querImprimir || !p.leitura || p.carregando || !p.pedido || jaImprimiu.current) return;
    jaImprimiu.current = true;
    imprimir();
  }, [querImprimir, p.leitura, p.carregando, p.pedido, imprimir]);
  const [confirmaNovo, setConfirmaNovo] = React.useState(false);
  const [reabrindo, setReabrindo] = React.useState(false);
  /* pedido já ENVIADO à indústria: gravar volta 409 PEDIDO_TRANSMITIDO; «Reabrir transmissão» libera a edição (evento `reaberto`),
     recarrega a versão nova e avisa que o pedido precisa ser enviado de novo depois de alterado */
  const reabrirTransmissaoDaJanela = async () => {
    if (!p.pedido) return;
    setReabrindo(true);
    try {
      await executarAcao("reabrir", {
        pedido: p.pedido.ped_pedido,
        industria: p.pedido.ped_industria,
      });
      p.setErroGeral(null);
      await p.recarregarPedido();
      p.setAviso("Transmissão reaberta: faça as alterações, salve e registre o envio de novo.");
    } catch (e) {
      p.setAviso(
        e instanceof ErroDeAcao ? e.message : "Não foi possível reabrir a transmissão agora.",
      );
    } finally {
      setReabrindo(false);
    }
  };

  /* cliente + indústria + tabela escolhidos pela primeira vez: leva o REP aos itens e põe o cursor no código do produto */
  const pronto = !!(p.reg.cliente && p.reg.industria && p.reg.tabela);
  const jaRolou = React.useRef(false);
  React.useEffect(() => {
    if (!pronto || jaRolou.current || p.carregando || p.modo === "edicao" || p.itens.length > 0)
      return;
    jaRolou.current = true;
    setAba("itens");
    const t = window.setTimeout(() => campoProduto.current?.focus(), 80);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pronto, p.carregando]);

  /* «Salvar e Fechar»: grava e só fecha se nada deu errado (o erro/aviso/bloqueio fica na tela) */
  const estadoFim = React.useRef({ ok: false });
  estadoFim.current.ok =
    Object.keys(p.erros).length === 0 &&
    !p.erroGeral &&
    !p.jaGravado &&
    !p.precisaRecarregar &&
    !p.aviso;
  const gravarEFechar = async () => {
    await p.gravar();
    window.setTimeout(() => {
      if (estadoFim.current.ok && winId) closeWindow(winId);
    }, 250);
  };

  /* ADD% da tabela que ficou sem aplicar (empresa em «só por ação do representante»): NÃO deixa gravar sem perguntar.
     O servidor devolve um aviso por item; a tela pergunta uma vez e o REP decide (aplicar, gravar sem ou voltar). */
  const addPendentes = p.avisos.filter((a) => a.codigo === "ADD_DA_TABELA_NAO_APLICADO").length;
  const [perguntaAdd, setPerguntaAdd] = React.useState<null | { fechar: boolean }>(null);
  const [gravarAposAdd, setGravarAposAdd] = React.useState<null | { fechar: boolean }>(null);
  const salvar = (fechar: boolean) => {
    if (addPendentes > 0 && p.reg.addTabela !== "S") {
      setPerguntaAdd({ fechar });
      return;
    }
    void (fechar ? gravarEFechar() : p.gravar());
  };
  React.useEffect(() => {
    if (!gravarAposAdd || p.reg.addTabela !== "S") return;
    const { fechar } = gravarAposAdd;
    setGravarAposAdd(null);
    void (fechar ? gravarEFechar() : p.gravar());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gravarAposAdd, p.reg.addTabela]);

  const atalhos = (e: React.KeyboardEvent) => {
    const k = e.key.toLowerCase();
    if ((e.ctrlKey || e.metaKey) && k === "s") {
      e.preventDefault();
      salvar(false);
    } else if (e.altKey && k === "i") {
      e.preventDefault();
      campoProduto.current?.focus();
    }
    // Ctrl+K (IRIS) e Ctrl+M (mega menu) passam adiante, sem captura.
  };

  const edicao = p.modo === "edicao";
  const titulo = edicao ? "Editar *pedido*" : "Pedido *novo*";
  const numero = edicao
    ? `${p.pedido?.ped_pedido ?? ""} · versão ${p.pedido?.versao ?? ""}`
    : "RASCUNHO · sem número";
  const situacao = edicao ? (ROTULO_SITUACAO[p.reg.situacao] ?? p.reg.situacao) : "";

  /* ---------------- faixa de estado (uma linha; prioridade: erro, aviso, recuperar, rascunho) ---------------- */
  const faixa = ((): {
    tom: PedFaixaTom;
    vivo?: boolean;
    texto: string;
    acoes?: React.ReactNode;
  } => {
    if (p.leitura) {
      return {
        tom: "neutro",
        texto: "Somente leitura: este pedido não é alterado nem gravado aqui. Nada vira rascunho.",
      };
    }
    // I-3 (decisão provisória, a confirmar com o Hamilton): o rascunho já virou pedido com OUTRO conteúdo. Gravar fica
    // bloqueado; só duas saídas explícitas.
    if (p.jaGravado) {
      const g = p.jaGravado;
      return {
        tom: "aviso",
        texto: confirmaNovo
          ? `Vai existir OUTRO pedido além do ${g.ped_pedido}. O ${g.ped_pedido} continua como está. Confirmar?`
          : p.erroGeral && p.mensagem
            ? p.mensagem // o erro REAL do último envio (sem rede / resposta perdida) vem antes do texto do 409
            : `Este rascunho já virou o pedido ${g.ped_pedido} com outro conteúdo. O que você digitou agora NÃO foi gravado.`,
        acoes: confirmaNovo ? (
          <>
            <PedPill
              cheia
              data-testid="ped-confirmar-novo"
              onClick={() => {
                setConfirmaNovo(false);
                void p.gravarComoNovo();
              }}
            >
              Sim, gravar como novo
            </PedPill>
            <PedPill onClick={() => setConfirmaNovo(false)}>Cancelar</PedPill>
          </>
        ) : (
          <>
            <PedPill
              cheia
              data-testid="ped-abrir-gravado"
              onClick={() =>
                openWindow("pedido-editor", {
                  size: TAM_EDITOR,
                  ctx: { pedido: g.ped_pedido, industria: g.ped_industria },
                })
              }
            >
              Abrir o pedido gravado
            </PedPill>
            <PedPill data-testid="ped-gravar-como-novo" onClick={() => setConfirmaNovo(true)}>
              Gravar como NOVO pedido
            </PedPill>
          </>
        ),
      };
    }
    if (p.erroGeral && p.mensagem) {
      const c = p.erroGeral.codigo;
      return {
        tom:
          c === "PEDIDO_ALTERADO" ||
          c === "RECARGA_PENDENTE" ||
          c === "RASCUNHO_ALTERADO" ||
          c === "PEDIDO_TRANSMITIDO"
            ? "aviso"
            : "risco",
        texto: p.mensagem,
        acoes: (
          <>
            {p.erroGeral.pedido && (
              <PedPill
                cheia
                data-testid="ped-abrir-gravado-erro"
                onClick={() =>
                  openWindow("pedido-editor", {
                    size: TAM_EDITOR,
                    ctx: {
                      pedido: p.erroGeral!.pedido!.ped_pedido,
                      industria: p.erroGeral!.pedido!.ped_industria,
                    },
                  })
                }
              >
                Abrir o pedido {p.erroGeral.pedido.ped_pedido}
              </PedPill>
            )}
            {c === "PEDIDO_TRANSMITIDO" && p.pedido && (
              <PedPill
                cheia
                data-testid="ped-reabrir-transmissao"
                disabled={reabrindo}
                onClick={() => void reabrirTransmissaoDaJanela()}
                title="Libera o pedido para edição; depois de alterar, ele precisa ser enviado de novo"
              >
                {reabrindo ? "Reabrindo…" : "Reabrir transmissão"}
              </PedPill>
            )}
            {(c === "PEDIDO_ALTERADO" || c === "RECARGA_PENDENTE") && (
              <PedPill cheia onClick={() => void p.recarregarPedido()}>
                Recarregar
              </PedPill>
            )}
            <PedPill onClick={() => p.setErroGeral(null)}>Fechar aviso</PedPill>
          </>
        ),
      };
    }
    if (p.aviso) {
      return {
        tom: "aviso",
        texto: p.aviso,
        acoes: (
          <>
            {p.aviso.includes("Reaplicar") && (
              <PedPill cheia onClick={() => void p.reaplicarPolitica()}>
                Reaplicar política
              </PedPill>
            )}
            <PedPill onClick={() => p.setAviso(null)}>Entendi</PedPill>
          </>
        ),
      };
    }
    if (p.recuperavel?.recusa) {
      // I-11: não dá para recuperar com segurança (sem base/versão incompatível): só resta descartar
      return {
        tom: "aviso",
        texto: `O rascunho de ${fmtQuando(p.recuperavel.em)} não pôde ser recuperado: ${p.recuperavel.recusa}. Descarte-o e continue com o pedido como está.`,
        acoes: (
          <PedPill
            cheia
            data-testid="ped-descartar-recusado"
            onClick={() => void p.descartarRecuperavel()}
          >
            Descartar
          </PedPill>
        ),
      };
    }
    if (p.recuperavel) {
      return {
        tom: "aviso",
        texto: `Há um rascunho de ${fmtQuando(p.recuperavel.em)} (${p.recuperavel.rotulo}). Recuperar ou descartar?`,
        acoes: (
          <>
            <PedPill cheia disabled={p.carregando} onClick={() => void p.recuperar()}>
              Recuperar
            </PedPill>
            <PedPill onClick={() => void p.descartarRecuperavel()}>Descartar</PedPill>
          </>
        ),
      };
    }
    switch (p.estadoRasc) {
      case "salvando":
        return { tom: "neutro", vivo: true, texto: "Gravando o rascunho…" };
      case "salvo":
        return {
          tom: "ok",
          texto: `Rascunho salvo às ${fmtQuando(p.rascEm).slice(-5)}. Nada se perde se você fechar a janela.`,
        };
      case "conflito":
        return {
          tom: "aviso",
          texto:
            "Este rascunho foi alterado em outra janela. Recarregue para continuar da versão mais nova.",
          acoes: (
            <PedPill cheia onClick={() => void p.recarregarRascunho()}>
              Recarregar
            </PedPill>
          ),
        };
      case "erro":
        return {
          tom: "risco",
          texto: "Sem conexão: o rascunho será enviado quando a rede voltar. Continue digitando.",
        };
      default:
        return {
          tom: "neutro",
          texto: edicao
            ? "Pedido aberto. O servidor recalcula o que você alterar."
            : "Escolha o cliente e a indústria para começar. Os preços são calculados pelo servidor.",
        };
    }
  })();

  const gravarRotulo = "Salvar";
  const bloqueadoGravar = p.gravando || p.bloqueado || p.carregando || !!p.jaGravado;
  const totalTexto = p.calculando ? "Calculando…" : fmtReais(p.totais?.liquido);
  const minimoAbaixo =
    !!p.pedidoMinimo && p.pedidoMinimo.falta !== "0.00" && p.pedidoMinimo.falta !== "0";
  const minimoTexto = !p.pedidoMinimo
    ? "—"
    : minimoAbaixo
      ? `Faltam ${fmtReais(p.pedidoMinimo.falta)}`
      : "Atingido";

  return (
    <FinRaiz
      className="ped-raiz pv1 ped-raiz--janela"
      data-testid="ped-janela"
      data-win={winId}
      style={{ height: "100%" }}
      onKeyDown={atalhos}
    >
      <div className="pv1-ed">
        <div className="ped-topo pv1-ed__cab">
          <FinTitulo
            as="h1"
            teal
            texto={p.leitura ? "Visualizar *pedido*" : edicao ? "Editar *pedido*" : "Novo *pedido*"}
            className="text-[18px]"
          />
          <span className="pv1-ed__num pv1-mono">{numero}</span>
          {situacao && <span className="ped-selo">{situacao}</span>}
          {!p.bloqueado && !p.carregando && (
            <div className="pv1-ed__total" data-testid="ped-total-topo" aria-live="polite">
              <span>{p.totalDesatualizado ? "Total (última gravação)" : "Total líquido"}</span>
              <span>{totalTexto}</span>
            </div>
          )}
        </div>
        <PedFaixa tom={faixa.tom} vivo={faixa.vivo} acoes={faixa.acoes}>
          {faixa.texto}
        </PedFaixa>
        <ObsRestritaDoCliente cliente={p.reg.cliente} />
        <AddDaTabelaFaixa
          pendentes={addPendentes}
          aplicado={p.reg.addTabela === "S"}
          onTrazer={() => p.setCampo("addTabela", "S")}
          onTirar={() => p.setCampo("addTabela", "")}
        />

        {p.bloqueado ? (
          <div className="ped-bloqueio" role="alert" data-testid="ped-bloqueio">
            <strong>A tela de pedido está desligada neste ambiente</strong>
            <span>
              {p.bloqueioFrase ??
                "Por enquanto ela só funciona no ambiente de ensaio. Em produção o pedido segue sendo lançado no sistema atual; nada foi gravado."}
            </span>
            <PedPill cheia data-testid="ped-gravar" disabled>
              Salvar
            </PedPill>
          </div>
        ) : p.carregando ? (
          <div className="ped-bloqueio" role="status">
            <span>Abrindo o pedido…</span>
          </div>
        ) : (
          <>
            <div className="pv1-ed__corpo">
              <div className="pv1-trilho" role="tablist" aria-label="Seções do pedido">
                {ABAS.map((a) => (
                  <button
                    key={a.id}
                    type="button"
                    role="tab"
                    aria-selected={aba === a.id}
                    disabled={a.breve}
                    title={a.breve ? "Em breve" : undefined}
                    data-testid={`ped-aba-${a.id}`}
                    onClick={() => setAba(a.id)}
                  >
                    {a.rotulo}
                  </button>
                ))}
              </div>

              <fieldset className="pv1-fs" disabled={p.leitura} data-testid="ped-campos">
                <div className="pv1-painel" hidden={aba !== "princ"} data-testid="ped-painel-princ">
                  <div className="pv1-linha pv1-linha--topo">
                    <div className="pv1-cartao pv1-m--azul pv1-topo">
                      <h2>Pedido</h2>
                      <PedCampo
                        rotulo="Número"
                        valor={edicao ? String(p.pedido?.ped_pedido ?? "") : "novo"}
                        somenteLeitura
                      />
                    </div>
                    <div className="pv1-cartao pv1-m--teal pv1-topo">
                      <h2>Status operacional</h2>
                      {edicao ? (
                        <PedCampo rotulo="Situação" valor={situacao} somenteLeitura />
                      ) : (
                        <PedSelect
                          rotulo="Situação inicial"
                          valor={p.reg.situacao}
                          opcoes={SITUACAO_NOVO}
                          onMudar={(v) => p.setCampo("situacao", v)}
                        />
                      )}
                    </div>
                    <div className="pv1-cartao pv1-m--roxo pv1-topo">
                      <h2>Indústria</h2>
                      <ParteIndustria p={p} bloqueado={edicao || p.itens.length > 0} />
                    </div>
                    <div className="pv1-cartao pv1-m--ambar pv1-topo">
                      <h2>Tabela de preço</h2>
                      <PedSelect
                        rotulo="Tabela de preços"
                        valor={p.reg.tabela}
                        opcoes={[
                          { value: "", label: p.reg.industria ? "Escolha a tabela" : "—" },
                          ...p.tabelas.map((t) => ({ value: t.itab_tabela, label: t.itab_tabela })),
                          ...(p.reg.tabela && !p.tabelas.some((t) => t.itab_tabela === p.reg.tabela)
                            ? [{ value: p.reg.tabela, label: p.reg.tabela }]
                            : []),
                        ]}
                        onMudar={(v) => p.setCampo("tabela", v)}
                        desabilitado={!p.reg.industria}
                      />
                    </div>
                    <div className="pv1-cartao pv1-m--ciano pv1-topo">
                      <h2>Nº OC</h2>
                      <PedCampo
                        rotulo="OC do cliente"
                        valor={p.reg.oc}
                        onMudar={(v) => p.setCampo("oc", v)}
                      />
                    </div>
                  </div>

                  <div className="pv1-linha">
                    <div className="pv1-cartao pv1-cartao--desc pv1-m--verde pv1-topo">
                      <h2>
                        Descontos progressivos
                        {edicao && !p.leitura
                          ? " · em branco, o servidor preserva o que está gravado"
                          : ""}
                      </h2>
                      <PedDescontos
                        valores={p.CHAVES_D.map((k) => p.reg[k])}
                        adicional={p.reg.add}
                        especial={p.reg.especial}
                        onMudar={(i, v) => p.setCampo(p.CHAVES_D[i]!, v)}
                        onMudarAdicional={(v) => p.setCampo("add", v)}
                        onMudarEspecial={(v) => p.setCampo("especial", v)}
                        mascara={maskPercentBR}
                      />
                    </div>
                  </div>

                  <div className="pv1-linha pv1-linha--2">
                    <div className="pv1-cartao pv1-m--azul pv1-lado">
                      <h2>Cliente</h2>
                      <ParteCliente p={p} bloqueado={edicao} />
                      {!edicao && p.reg.cliente && p.reg.industria && (
                        <PedPill
                          onClick={() => void p.reaplicarPolitica()}
                          title="Busca de novo a tabela e os descontos do cliente"
                        >
                          Reaplicar política
                        </PedPill>
                      )}
                    </div>
                    <div className="pv1-cartao pv1-m--ciano pv1-lado">
                      <h2>Transportadora</h2>
                      <PedSelect
                        rotulo="Tipo de frete"
                        valor={p.reg.tipofrete}
                        opcoes={FRETE}
                        onMudar={(v) => p.setCampo("tipofrete", v)}
                      />
                      <PedSelect
                        rotulo="Transportadora"
                        valor={p.reg.transp}
                        opcoes={[
                          // em edição com transportadora gravada não há "vazio": em branco preservaria em silêncio
                          ...(edicao && p.reg.transp
                            ? []
                            : [{ value: "", label: "Sem transportadora" }]),
                          ...p.transportadoras.map((t) => ({
                            value: String(t.value),
                            label: t.label,
                          })),
                          ...(p.reg.transp &&
                          !p.transportadoras.some((t) => String(t.value) === p.reg.transp)
                            ? [{ value: p.reg.transp, label: `Código ${p.reg.transp}` }]
                            : []),
                        ]}
                        onMudar={(v) => p.setCampo("transp", v)}
                      />
                    </div>
                    <div className="pv1-cartao pv1-m--neutro pv1-lado">
                      <h2>Observação</h2>
                      <PedCampo
                        rotulo="Observação"
                        valor={p.reg.obs}
                        onMudar={(v) => p.setCampo("obs", v)}
                      />
                    </div>
                  </div>

                  <div className="pv1-linha pv1-linha--2">
                    <div className="pv1-cartao pv1-m--verde pv1-lado">
                      <h2>Dados do pedido</h2>
                      <PedCampos colunas={2}>
                        <PedCampo
                          rotulo="Pagamento"
                          valor={p.reg.condpag}
                          onMudar={(v) => p.setCampo("condpag", v)}
                          placeholder="30/60/90 dias"
                        />
                        <PedCampo
                          rotulo="Comprador"
                          valor={p.reg.comprador}
                          onMudar={(v) => p.setCampo("comprador", v)}
                        />
                      </PedCampos>
                      <PedVendedor
                        info={p.vendedorInfo}
                        lista={p.vendedores}
                        edicao={edicao}
                        escolhido={p.reg.vendedor}
                        motivo={p.reg.vendedorMotivo}
                        somenteLeitura={p.leitura}
                        onEscolher={(v) => p.setCampo("vendedor", v)}
                        onMotivo={(v) => p.setCampo("vendedorMotivo", v)}
                      />
                    </div>
                    <div
                      className="pv1-cartao pv1-m--neutro pv1-lado"
                      style={{ gridColumn: "span 2" }}
                    >
                      <h2>Data e pedido na indústria</h2>
                      <PedCampos colunas={2}>
                        <PedCampo
                          rotulo="Data do pedido"
                          valor={p.reg.data}
                          onMudar={(v) => p.setCampo("data", v)}
                          tipo="date"
                          min="2000-01-01"
                          max={hojeIso()}
                          aria="Data do pedido (em branco: hoje)"
                        />
                        <PedCampo
                          rotulo="Nº do pedido na indústria"
                          valor={p.reg.pedindustria}
                          onMudar={(v) => p.setCampo("pedindustria", v)}
                          maxLength={50}
                          placeholder={edicao ? "" : "Se a indústria já numerou"}
                        />
                      </PedCampos>
                    </div>
                  </div>

                  <PedAvisos p={p} />

                  <div className="pv1-resumo">
                    <div>
                      <h2 className="pv1-fin__tit">Resumo dos itens</h2>
                      <div className="pv1-gradeV1">
                        <GradeResumo p={p} />
                      </div>
                    </div>
                    <div className="pv1-fin" aria-label="Resumo financeiro">
                      <h2>Resumo financeiro</h2>
                      <div className="pv1-fin__lin">
                        <span>Itens</span>
                        <b>{p.itens.length}</b>
                      </div>
                      <div className="pv1-fin__lin">
                        <span>Subtotal</span>
                        <b>{fmtReais(p.totais?.bruto)}</b>
                      </div>
                      <div className="pv1-fin__lin">
                        <span>Descontos</span>
                        <b className="pv1-v--ambar">{fmtDescontoPct(p.totais?.desconto_pct)}</b>
                      </div>
                      <div className="pv1-fin__lin">
                        <span>IPI R$</span>
                        <b className="pv1-v--azul">{fmtReais(p.totais?.ipi)}</b>
                      </div>
                      <div className="pv1-fin__lin">
                        <span>Frete</span>
                        <b>
                          {p.reg.tipofrete === "F"
                            ? "FOB"
                            : p.reg.tipofrete === "C"
                              ? "CIF"
                              : "não informado"}
                        </b>
                      </div>
                      <div className="pv1-fin__lin">
                        <span>Pedido mínimo</span>
                        <b
                          className={minimoAbaixo ? "pv1-v--ambar" : undefined}
                          title={p.pedidoMinimo?.texto}
                          data-testid="ped-minimo"
                        >
                          {minimoTexto}
                        </b>
                      </div>
                      <div className="pv1-fin__total pv1-m--teal">
                        <span>
                          {p.totalDesatualizado ? "Total (última gravação)" : "Total líquido"}
                        </span>
                        <span>{totalTexto}</span>
                      </div>
                    </div>
                  </div>
                </div>

                <div
                  className={`pv1-painel pv1-painel--itens${p.leitura ? " pv1-painel--leitura" : ""}`}
                  hidden={aba !== "itens"}
                  data-testid="ped-painel-itens"
                >
                  <SecaoItens
                    p={p}
                    campoProduto={campoProduto}
                    onFinalizar={() => setAba("princ")}
                    abrirNoMix={abrirNoMix}
                  />
                </div>
              </fieldset>
            </div>

            <div className="pv1-rodape">
              <span className="pv1-rodape__conta pv1-mono">
                {p.itens.length} {p.itens.length === 1 ? "item" : "itens"} · {totalTexto}
              </span>
              <PedPill onClick={() => winId && closeWindow(winId)}>Fechar</PedPill>
              {PDF_SERVIDOR_LIGADO && p.pedido && (
                <PedPill
                  data-testid="ped-enviar-industria"
                  disabled={!habEnvio.ok}
                  title={habEnvio.ok ? "Enviar o pedido à indústria" : habEnvio.motivo}
                  onClick={() => setEnviando(true)}
                >
                  Enviar à indústria
                </PedPill>
              )}
              {p.leitura ? (
                <PedPill cheia data-testid="ped-imprimir" onClick={imprimir}>
                  Imprimir / PDF
                </PedPill>
              ) : (
                <>
                  <PedPill
                    cheia
                    data-testid="ped-gravar"
                    disabled={bloqueadoGravar}
                    onClick={() => salvar(false)}
                    title="Ctrl+S"
                  >
                    {p.gravando ? "Gravando…" : gravarRotulo}
                  </PedPill>
                  <PedPill
                    cheia
                    data-testid="ped-gravar-fechar"
                    disabled={bloqueadoGravar}
                    onClick={() => salvar(true)}
                  >
                    Salvar e Fechar
                  </PedPill>
                </>
              )}
            </div>
          </>
        )}
      </div>
      {perguntaAdd && (
        <PerguntaAdd
          pendentes={addPendentes}
          onVoltar={() => setPerguntaAdd(null)}
          onSem={() => {
            const f = perguntaAdd.fechar;
            setPerguntaAdd(null);
            void (f ? gravarEFechar() : p.gravar());
          }}
          onAplicar={() => {
            setGravarAposAdd(perguntaAdd);
            setPerguntaAdd(null);
            p.setCampo("addTabela", "S");
          }}
        />
      )}
      {imprimindo && p.pedido && (
        <ImprimirPedidoDialog
          alvo={{ pedido: p.pedido.ped_pedido, industria: p.pedido.ped_industria }}
          onFechar={() => setImprimindo(false)}
        />
      )}
      {enviando && p.pedido && (
        <EnviarIndustriaDialog
          alvo={{
            pedido: p.pedido.ped_pedido,
            industria: p.pedido.ped_industria,
            cliente: p.reg.clienteNome || String(p.pedido.ped_cliente ?? ""),
            industriaNome: p.reg.industriaNome || "",
          }}
          onFechar={() => setEnviando(false)}
          onAlterado={() => void p.recarregarPedido()}
        />
      )}
    </FinRaiz>
  );
}

/** F9a: a MESMA janela do pedido em modo leitura (título «Visualizar pedido»); sem tela duplicada. */
export function PedidoVisualizarWindow(props: {
  ctx?: unknown;
  winId?: string;
  minimized?: boolean;
}) {
  return <PedidoWindow {...props} ctx={{ ...(props.ctx as CtxPedido), leitura: true }} />;
}

/* ============================ observação restrita do cliente ============================ */

/**
 * A observação RESTRITA do cadastro do cliente (RBO REP, 01/12/2026): bloqueios, restrições e tudo que impede de vender
 * para ele. Uso interno do representante, sempre à vista na tela de pedido (a faixa não some nem recolhe). Vem do
 * `GET /clients/:id`, que já respeita a carteira; sem observação, não ocupa espaço.
 */
function ObsRestritaDoCliente({ cliente }: { cliente: string }) {
  const [obs, setObs] = React.useState("");
  React.useEffect(() => {
    setObs("");
    if (!cliente) return;
    const cod = codigoNumerico(cliente);
    let vivo = true;
    void lerCliente(cod).then((c) => {
      if (vivo) setObs((c?.cli_obsrestrita ?? "").trim());
    });
    return () => {
      vivo = false;
    };
  }, [cliente]);
  if (!obs) return null;
  return (
    <PedFaixa tom="risco">
      <span data-testid="ped-obs-restrita" style={{ whiteSpace: "pre-wrap" }}>
        <strong>Observação restrita do cliente (uso interno):</strong> {obs}
      </span>
    </PedFaixa>
  );
}

/* ============================ ADD% da tabela: aplicar e não esquecer ============================ */

/**
 * Empresa em «ADD% da tabela só por ação do representante» (RBO REP, 01/12/2026): o desconto adicional só vale para o cliente
 * que cumpriu uma meta que SÓ o representante conhece. Enquanto houver item com ADD% na tabela sem ele aplicado, a faixa fica
 * à vista com o botão «Trazer da tabela» (o «% Adicional» do V1); aplicado, vira um selo com «Tirar». O ADD entra uma vez por
 * item: o servidor SUBSTITUI o D10, nunca soma ao %ADD digitado.
 */
function AddDaTabelaFaixa({
  pendentes,
  aplicado,
  onTrazer,
  onTirar,
}: {
  pendentes: number;
  aplicado: boolean;
  onTrazer: () => void;
  onTirar: () => void;
}) {
  if (aplicado)
    return (
      <PedFaixa tom="ok" acoes={<PedPill onClick={onTirar}>Tirar</PedPill>}>
        <span data-testid="ped-add-aplicado">
          ADD% da tabela aplicado aos itens que têm ADD na tabela (item em promoção não recebe).
        </span>
      </PedFaixa>
    );
  if (pendentes === 0) return null;
  return (
    <PedFaixa
      tom="aviso"
      acoes={
        <PedPill cheia onClick={onTrazer} data-testid="ped-add-trazer">
          Trazer da tabela
        </PedPill>
      }
    >
      <span data-testid="ped-add-pendente">
        {pendentes === 1 ? "1 item tem" : `${pendentes} itens têm`} %ADD na tabela e ele NÃO foi
        aplicado. O cliente atingiu a meta?
      </span>
    </PedFaixa>
  );
}

/** A pergunta de antes de gravar com ADD% da tabela sem aplicar. */
function PerguntaAdd({
  pendentes,
  onAplicar,
  onSem,
  onVoltar,
}: {
  pendentes: number;
  onAplicar: () => void;
  onSem: () => void;
  onVoltar: () => void;
}) {
  return (
    <div
      className="pv1-modal"
      role="dialog"
      aria-modal="true"
      aria-label="ADD% da tabela não aplicado"
      data-testid="ped-add-pergunta"
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          onVoltar();
        }
      }}
    >
      <FinCard className="pv1-modal__cartao">
        <FinRotulo>Antes de salvar</FinRotulo>
        <h2 className="pv1-modal__titulo">O cliente atingiu a meta do ADD%?</h2>
        <p className="pv1-modal__texto">
          {pendentes === 1 ? "1 item tem" : `${pendentes} itens têm`} desconto adicional (ADD%) na
          tabela e ele não foi aplicado. Se o cliente cumpriu a meta, traga o ADD da tabela; se não,
          salve sem ele.
        </p>
        <div className="pv1-modal__botoes">
          <button type="button" className="fin-btn" onClick={onVoltar} data-testid="ped-add-voltar">
            Voltar
          </button>
          <button type="button" className="fin-btn" onClick={onSem} data-testid="ped-add-sem">
            Salvar sem ADD
          </button>
          <button
            type="button"
            className="fin-btn fin-btn--cheio"
            onClick={onAplicar}
            data-testid="ped-add-aplicar"
          >
            Trazer da tabela e salvar
          </button>
        </div>
      </FinCard>
    </div>
  );
}

/* ============================ cliente e indústria ============================ */

type Pedido = ReturnType<typeof usePedido>;

function ParteCliente({ p, bloqueado }: { p: Pedido; bloqueado: boolean }) {
  const [trocando, setTrocando] = React.useState(false);
  const [texto, setTexto] = React.useState("");
  const [opcoes, setOpcoes] = React.useState<(PedOpcaoBusca & { c: ClienteBusca })[]>([]);
  const [busca, setBusca] = React.useState(false);

  React.useEffect(() => {
    if (texto.trim().length < 2) {
      setOpcoes([]);
      return;
    }
    let vivo = true;
    setBusca(true);
    const t = window.setTimeout(() => {
      p.buscarClientes(texto.trim())
        .then((lista) => {
          if (!vivo) return;
          setOpcoes(
            lista.map((c) => ({
              chave: String(c.cli_codigo),
              principal: c.cli_nomred || c.cli_nome || String(c.cli_codigo),
              apoio: [
                c.cli_cnpj ? p.form.mascararCnpj(c.cli_cnpj) : "",
                [c.cli_cidade, c.cli_uf].filter(Boolean).join("/"),
              ]
                .filter(Boolean)
                .join(" · "),
              c,
            })),
          );
        })
        .catch(() => vivo && setOpcoes([]))
        .finally(() => vivo && setBusca(false));
    }, 250);
    return () => {
      vivo = false;
      window.clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [texto]);

  if (p.reg.cliente && !trocando) {
    return (
      <button
        type="button"
        className="ped-parte__troca"
        aria-disabled={bloqueado}
        title={bloqueado ? "O cliente não muda depois de gravado" : "Clique para trocar o cliente"}
        onClick={() => !bloqueado && setTrocando(true)}
        data-testid="ped-cliente"
      >
        <PedParte rotulo="Cliente" nome={p.reg.clienteNome}>
          {p.reg.clienteCnpj && <span className="ped-cod">{p.reg.clienteCnpj}</span>}
          <span>{p.reg.clienteCidade || `código ${p.reg.cliente}`}</span>
        </PedParte>
      </button>
    );
  }
  return (
    <PedBusca
      rotulo="Cliente"
      texto={texto}
      opcoes={opcoes}
      carregando={busca}
      placeholder="Nome, CNPJ ou código"
      aria="Buscar cliente"
      onTexto={setTexto}
      onEscolher={(o) => {
        p.escolherCliente((o as PedOpcaoBusca & { c: ClienteBusca }).c);
        setTrocando(false);
        setTexto("");
      }}
    />
  );
}

function ParteIndustria({ p, bloqueado }: { p: Pedido; bloqueado: boolean }) {
  const [trocando, setTrocando] = React.useState(false);
  const [texto, setTexto] = React.useState("");
  const [todas, setTodas] = React.useState<IndustriaBusca[]>([]);

  React.useEffect(() => {
    let vivo = true;
    p.listarIndustrias()
      .then((l) => vivo && setTodas(l))
      .catch(() => undefined);
    return () => {
      vivo = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const opcoes = React.useMemo(() => {
    const q = texto.trim().toLowerCase();
    return todas
      .filter(
        (i) =>
          !q ||
          (i.for_nomered ?? "").toLowerCase().includes(q) ||
          (i.for_nome ?? "").toLowerCase().includes(q) ||
          String(i.for_codigo) === q,
      )
      .slice(0, 8)
      .map((i) => ({
        chave: String(i.for_codigo),
        principal: i.for_nomered || i.for_nome || String(i.for_codigo),
        apoio: i.for_nome && i.for_nome !== i.for_nomered ? i.for_nome : `código ${i.for_codigo}`,
        i,
      }));
  }, [todas, texto]);

  if (p.reg.industria && !trocando) {
    return (
      <button
        type="button"
        className="ped-parte__troca"
        aria-disabled={bloqueado}
        title={
          bloqueado
            ? "A indústria não muda depois do primeiro item (use Duplicar para outra indústria)"
            : "Clique para trocar a indústria"
        }
        onClick={() => !bloqueado && setTrocando(true)}
        data-testid="ped-industria"
      >
        <PedParte rotulo="Indústria" nome={p.reg.industriaNome}>
          <span className="ped-cod">{`cód. ${p.reg.industria}`}</span>
          <span>{p.reg.tabela || "escolha a tabela"}</span>
        </PedParte>
      </button>
    );
  }
  return (
    <PedBusca
      rotulo="Indústria"
      texto={texto}
      opcoes={opcoes}
      placeholder="Nome ou código"
      aria="Buscar indústria"
      onTexto={setTexto}
      onEscolher={(o) => {
        p.escolherIndustria((o as PedOpcaoBusca & { i: IndustriaBusca }).i);
        setTrocando(false);
        setTexto("");
      }}
    />
  );
}

/* ================================== itens ================================== */

type LinhaSeq = LinhaItem & { seq: string };
const semEfeito = () => undefined;
const comSeq = (ls: LinhaItem[]): LinhaSeq[] => ls.map((l, i) => ({ ...l, seq: String(i + 1) }));
const valorOuTraco = (t: string) => (t ? t : "—");

/** «Resumo dos itens» da aba PRINC. (V1): só leitura, TUDO texto do servidor (a tela não calcula). */
function GradeResumo({ p }: { p: Pedido }) {
  const desCols: DbGridCol<LinhaSeq>[] = Array.from({ length: 9 }, (_, i) => ({
    key: `d${i + 1}`,
    label: `${i + 1}º`,
    w: 56,
    align: "right" as const,
    sortable: false,
    render: (r: LinhaSeq) => <span className="pv1-v--azul">{r.des[i] ?? ""}</span>,
  }));
  const colunas: DbGridCol<LinhaSeq>[] = [
    { key: "seq", label: "Seq", w: 48, align: "right", sortable: false },
    { key: "codigo", label: "Código", w: 104 },
    { key: "complemento", label: "Compl.", w: 84 },
    { key: "nome", label: "Descrição", w: 200, flex: true },
    { key: "qtd", label: "Quant.", w: 64, align: "right" },
    { key: "tabela", label: "Unitário", w: 92, align: "right" },
    {
      key: "descTexto",
      label: "Desc. %",
      w: 130,
      render: (r) => <span className="pv1-v--azul">{r.descTexto}</span>,
    },
    {
      key: "final",
      label: "Uni. líq.",
      w: 96,
      align: "right",
      render: (r) => <span className="pv1-v--verde">{r.final}</span>,
    },
    { key: "totbruto", label: "Tot. br.", w: 104, align: "right" },
    {
      key: "total",
      label: "Tot. líq.",
      w: 104,
      align: "right",
      render: (r) => <span className="pv1-v--verde">{r.total}</span>,
      footer: fmtDecimalTexto(p.totais?.liquido) || "—",
    },
    { key: "comImp", label: "C/ imp. (IPI+ST)", w: 128, align: "right" },
    ...desCols,
    { key: "ipi", label: "IPI %", w: 80, align: "right" },
  ];
  return (
    <DbGrid<LinhaSeq>
      cols={colunas}
      rows={comSeq(p.linhas)}
      rowKey={(r) => r.chave}
      storageKey={chaveGrade("pedido-resumo-itens-v2")}
      rowHeight={28}
      ariaLabel="Resumo dos itens"
      headerClassName="ped-grade__cab"
      footerClassName="ped-grade__rod"
      emptyText="Nenhum item ainda. Use a aba ITENS."
    />
  );
}

function SecaoItens({
  p,
  campoProduto,
  onFinalizar,
  abrirNoMix = false,
}: {
  p: Pedido;
  campoProduto: React.RefObject<HTMLInputElement | null>;
  onFinalizar: () => void;
  /** F6 do Fechamento do mês: o cartão abre em «Expandir mix» em vez do histórico. */
  abrirNoMix?: boolean;
}) {
  const [cat, setCat] = React.useState<ProdutoCatalogo[]>([]);
  const [precos, setPrecos] = React.useState<ProdutoPreco[]>([]);
  const [filtroCat, setFiltroCat] = React.useState("");
  const [textoProduto, setTextoProduto] = React.useState("");
  const [escolhido, setEscolhido] = React.useState<ProdutoCatalogo | null>(null);
  const [qtd, setQtd] = React.useState("");
  const [base, setBase] = React.useState("");
  /* raspa R2: complemento digitável na entrada (V1 IS:982, a partir de `par_qtdenter` 2) */
  const [comp, setComp] = React.useState("");
  const [editando, setEditando] = React.useState<string | null>(null);
  /* raspa R2, item 6: «Produto já lançado» (V1 IS:1456-1543) */
  const [duplicado, setDuplicado] = React.useState<Duplicado | null>(null);
  const campoQtd = React.useRef<HTMLInputElement>(null);
  const campoComp = React.useRef<HTMLInputElement>(null);
  const campoBase = React.useRef<HTMLInputElement>(null);
  /* `par_qtdenter` (V1 IS:225): 1 = código → quantidade (a quantidade é obrigatória, nada lança sozinho); 2 = código → complemento → quantidade; 3 = idem (o V2 não tem
     desconto por item digitável: a cascata é do servidor); 4 = + preço-base */
  const nivelEnter = p.prefs.qtdEnter;
  const mascaraQtd = React.useCallback((v: string) => maskQuantidadePref(v, p.prefs), [p.prefs]);

  React.useEffect(() => {
    if (!p.reg.industria) {
      setCat([]);
      return;
    }
    let vivo = true;
    p.catalogo(codigoNumerico(p.reg.industria))
      .then((l) => vivo && setCat(l))
      .catch(() => vivo && setCat([]));
    return () => {
      vivo = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.reg.industria]);

  /* preços da TABELA do pedido (só exibição no catálogo: bruto, promo, conversão, múltiplo) */
  React.useEffect(() => {
    if (!p.reg.industria || !p.reg.tabela) {
      setPrecos([]);
      return;
    }
    let vivo = true;
    catalogoPrecos(codigoNumerico(p.reg.industria), p.reg.tabela)
      .then((l) => vivo && setPrecos(l))
      .catch(() => vivo && setPrecos([]));
    return () => {
      vivo = false;
    };
  }, [p.reg.industria, p.reg.tabela]);

  /* preço RESOLVIDO pelo motor do servidor para este cliente (decisão 8): a tela só mostra; uma chamada para o catálogo todo */
  const [resolvidos, setResolvidos] = React.useState<PrecoResolvido[]>([]);
  const [refResolvido, setRefResolvido] = React.useState("");
  const [comDescontosDoPedido, setComDescontosDoPedido] = React.useState(false);
  /* os descontos do cabeçalho (D1..D9, %ADD, %Especial) em texto estável: muda a chave só quando o REP muda um deles */
  const chaveDescontos = JSON.stringify(p.form.paramsCatalogo(p.reg));
  React.useEffect(() => {
    if (!p.reg.cliente || !p.reg.industria || !p.reg.tabela) {
      setResolvidos([]);
      setComDescontosDoPedido(false);
      return;
    }
    let vivo = true;
    const ac = new AbortController();
    // espera o REP parar de digitar (uma chamada por mudança, não por tecla); a anterior é cancelada
    const t = window.setTimeout(() => {
      catalogoResolvido(
        codigoNumerico(p.reg.cliente),
        codigoNumerico(p.reg.industria),
        p.reg.tabela,
        JSON.parse(chaveDescontos) as Record<string, string>,
        ac.signal,
      )
        .then((c) => {
          if (!vivo) return;
          setResolvidos(c.itens);
          setRefResolvido(c.referencia);
          setComDescontosDoPedido(c.descontos_do_pedido);
        })
        .catch(() => vivo && setResolvidos([]));
    }, 400);
    return () => {
      vivo = false;
      window.clearTimeout(t);
      ac.abort();
    };
  }, [p.reg.cliente, p.reg.industria, p.reg.tabela, chaveDescontos]);
  const resolvidoDe = React.useMemo(
    () => new Map(resolvidos.map((x) => [x.codigo.trim().toUpperCase(), x])),
    [resolvidos],
  );

  /* histórico de compras do cliente nesta indústria (servidor: só venda P/F com itens) */
  const [hist, setHist] = React.useState<CompraDoHistorico[]>([]);
  const [histVazio, setHistVazio] = React.useState("");
  const [histCarregando, setHistCarregando] = React.useState(false);
  React.useEffect(() => {
    if (!p.reg.cliente || !p.reg.industria) {
      setHist([]);
      setHistVazio("");
      return;
    }
    let vivo = true;
    setHistCarregando(true);
    historicoDoCliente(codigoNumerico(p.reg.cliente), codigoNumerico(p.reg.industria))
      .then((h) => {
        if (!vivo) return;
        setHist(h.itens);
        setHistVazio(h.vazio);
      })
      .catch(() => {
        if (!vivo) return;
        setHist([]);
        setHistVazio("Não foi possível ler o histórico agora.");
      })
      .finally(() => vivo && setHistCarregando(false));
    return () => {
      vivo = false;
    };
  }, [p.reg.cliente, p.reg.industria]);

  /* «Expandir mix» (Onda 2, 2.4): o que a carteira compra e o cliente não; só carrega quando o REP abre a aba */
  const [abaCartao, setAbaCartao] = React.useState<"hist" | "mix">(abrirNoMix ? "mix" : "hist");
  const [mix, setMix] = React.useState<SugestaoDeMix[]>([]);
  const [mixVazio, setMixVazio] = React.useState("");
  const [mixAviso, setMixAviso] = React.useState("");
  const [mixCarregando, setMixCarregando] = React.useState(false);
  React.useEffect(() => {
    if (abaCartao !== "mix") return;
    if (!p.reg.cliente || !p.reg.industria || !p.reg.tabela) {
      setMix([]);
      setMixVazio("");
      setMixAviso("");
      return;
    }
    let vivo = true;
    const ac = new AbortController();
    setMixCarregando(true);
    expandirMixDoCliente(
      codigoNumerico(p.reg.cliente),
      codigoNumerico(p.reg.industria),
      p.reg.tabela,
      JSON.parse(chaveDescontos) as Record<string, string>,
      ac.signal,
    )
      .then((m) => {
        if (!vivo) return;
        setMix(m.itens);
        setMixVazio(m.vazio);
        setMixAviso(m.truncado ? `Mostrando as ${m.limite} primeiras sugestões.` : "");
      })
      .catch(() => {
        if (!vivo) return;
        setMix([]);
        setMixVazio("Não foi possível ler as sugestões agora.");
        setMixAviso("");
      })
      .finally(() => vivo && setMixCarregando(false));
    return () => {
      vivo = false;
      ac.abort();
    };
  }, [abaCartao, p.reg.cliente, p.reg.industria, p.reg.tabela, chaveDescontos]);

  const precoDe = React.useMemo(
    () => new Map(precos.map((x) => [x.pro_codigo.trim().toUpperCase(), x])),
    [precos],
  );

  /* `par_fmtpesquisa` (V1 IS:353-360): C = código (ou conversão) EXATO; D = contém código, conversão ou descrição */
  const pesquisavel = React.useCallback(
    (c: ProdutoCatalogo) => ({
      codigo: c.pro_codprod,
      nome: c.pro_nome,
      conversao: precoDe.get(c.pro_codprod.trim().toUpperCase())?.pro_conversao ?? null,
    }),
    [precoDe],
  );
  const opcoes = React.useMemo(() => {
    const q = textoProduto.trim();
    if (q.length < 1 || escolhido) return [];
    const casa = cat.filter((c) => produtoCasa(p.prefs.fmtPesquisa, q, pesquisavel(c)));
    // quem COMEÇA pelo que foi digitado vem antes (ordem de busca, não conta)
    casa.sort(
      (a, b) => prioridadeDeBusca(q, pesquisavel(a)) - prioridadeDeBusca(q, pesquisavel(b)),
    );
    return casa.slice(0, 8).map((c) => ({
      chave: c.pro_codprod,
      principal: c.pro_codprod,
      apoio: c.pro_nome ?? "",
      c,
    }));
  }, [cat, textoProduto, escolhido, p.prefs.fmtPesquisa, pesquisavel]);

  const linhasCat: LinhaCat[] = React.useMemo(() => {
    const q = filtroCat.trim();
    const f = q ? cat.filter((c) => produtoCasa(p.prefs.fmtPesquisa, q, pesquisavel(c))) : cat;
    return f.map((c) => {
      const pr = precoDe.get(c.pro_codprod.trim().toUpperCase());
      const rs = resolvidoDe.get(c.pro_codprod.trim().toUpperCase());
      return {
        ...c,
        // produto sem preço na tabela: dizer isso, nunca deixar a célula vazia
        preco: rs ? rs.preco_txt || "sem preço" : "",
        motivo: rs ? (rs.preco_txt ? rs.motivo : "sem preço") : "",
        camada: rs?.camada ? (CAMADA[rs.camada]?.rotulo ?? rs.camada) : "",
        conversao: pr?.pro_conversao != null ? String(pr.pro_conversao) : "",
        mult: c.pro_embalagem != null ? String(c.pro_embalagem) : "",
      };
    });
  }, [cat, filtroCat, precoDe, resolvidoDe, p.prefs.fmtPesquisa, pesquisavel]);

  const limpar = () => {
    setTextoProduto("");
    setEscolhido(null);
    setQtd("");
    setBase("");
    setComp("");
    setEditando(null);
  };

  /* lança (ou, se o código já está na lista, pergunta — V1 IS:701-710, sempre pergunta; o parâmetro só decide «Novo item») */
  const lancar = (novo: Omit<ItemDigitado, "chave">) => {
    const existente = p.produtoLancado(novo.produto);
    if (existente) {
      setDuplicado({ existente, nova: novo.quantidade, novo });
      return;
    }
    p.adicionarItem(novo);
    limpar();
    campoProduto.current?.focus();
  };

  const adicionar = () => {
    if (editando) {
      p.alterarItem(editando, { quantidade: qtd, complemento: comp });
      limpar();
      campoProduto.current?.focus();
      return;
    }
    const codigo = (escolhido?.pro_codprod ?? textoProduto).trim();
    if (!codigo || !qtd) return;
    const exato = cat.find((c) => c.pro_codprod.toLowerCase() === codigo.toLowerCase());
    lancar({
      produto: exato?.pro_codprod ?? codigo,
      nome: (escolhido ?? exato)?.pro_nome ?? undefined,
      quantidade: qtd,
      bruto: base || undefined,
      ...(comp.trim() ? { complemento: comp.trim() } : {}),
    });
  };

  /* `par_qtdenter` = 1 («Explosivo»): escolher o produto NÃO lança sozinho. O V1 lançava com a embalagem como quantidade e
     isso passava por cima de quem não conferia (RBO REP, 01/12/2026): agora o cursor vai à QUANTIDADE, vazia, e o Enter nela lança
     (a mesma validação dos outros níveis: quantidade > 0, múltiplo da embalagem e produto repetido). */
  const escolherProduto = (c: ProdutoCatalogo) => {
    setEscolhido(c);
    setTextoProduto(c.pro_codprod);
    window.setTimeout(() => (nivelEnter >= 2 ? campoComp : campoQtd).current?.focus(), 0);
  };

  const remover = (r: LinhaSeq) => (
    <button
      type="button"
      className="ped-grade__acao"
      aria-label={`Remover o item ${r.codigo}`}
      onClick={(e) => {
        e.stopPropagation();
        p.removerItem(r.chave);
        if (editando === r.chave) limpar();
      }}
    >
      <Trash2 className="h-3.5 w-3.5" aria-hidden />
    </button>
  );

  const colunas: DbGridCol<LinhaSeq>[] = [
    { key: "seq", label: "Seq", w: 48, align: "right", sortable: false },
    {
      key: "codigo",
      label: "Código",
      w: 112,
      render: (r) => <span className="ped-cod">{r.codigo}</span>,
    },
    { key: "complemento", label: "Compl.", w: 84 },
    { key: "nome", label: "Produto", w: 220, flex: true, footer: "Total do pedido" },
    { key: "qtdTxt", label: "Qtd", w: 64, align: "right" },
    { key: "tabela", label: "Unitário", w: 92, align: "right" },
    {
      key: "descTexto",
      label: "Desc. %",
      w: 130,
      render: (r) => <span className="pv1-v--azul">{r.descTexto}</span>,
    },
    {
      key: "camada",
      label: "Camada",
      w: 112,
      render: (r) => {
        const c = CAMADA[r.camada];
        return r.camada ? (
          <span className={c?.classe ?? "ped-camada"}>{c?.rotulo ?? r.camada}</span>
        ) : (
          <span className="ped-muted">—</span>
        );
      },
    },
    {
      key: "final",
      label: "Liq. unit.",
      w: 100,
      align: "right",
      render: (r) => <span className="pv1-v--verde">{r.final}</span>,
    },
    { key: "totbruto", label: "Bruto", w: 104, align: "right" },
    {
      key: "total",
      label: "Líquido",
      w: 112,
      align: "right",
      render: (r) => <span className="pv1-v--verde">{r.total}</span>,
      footer: fmtDecimalTexto(p.totais?.liquido) || "—",
    },
    { key: "liqIpi", label: "Líq. c/ IPI", w: 108, align: "right" },
    { key: "comImp", label: "C/ imp. (IPI+ST)", w: 128, align: "right" },
    {
      key: "motivo",
      label: "Motivo",
      w: 200,
      flex: true,
      sortable: false,
      render: (r) =>
        r.pendente ? (
          <span className="ped-grade__pendente">{r.pendente}</span>
        ) : (
          <span className="ped-grade__motivo" title={r.motivo}>
            {r.motivo || "—"}
          </span>
        ),
    },
    { key: "acao", label: "", w: 40, sortable: false, render: remover },
  ];

  const colunasCat: DbGridCol<LinhaCat>[] = [
    { key: "pro_codprod", label: "Código", w: 96 },
    {
      key: "preco",
      label: "Preço",
      w: 88,
      align: "right",
      render: (r) => <span title={String(r.motivo ?? "")}>{String(r.preco ?? "")}</span>,
    },
    {
      key: "camada",
      label: "Origem",
      w: 96,
      render: (r) => <span title={String(r.motivo ?? "")}>{String(r.camada ?? "")}</span>,
    },
    { key: "pro_nome", label: "Descrição", w: 160, flex: true },
    { key: "conversao", label: "Conv.", w: 56 },
    { key: "mult", label: "Mult.", w: 56, align: "right" },
  ];

  const linhasHist: LinhaHist[] = React.useMemo(() => hist.map((h) => ({ ...h })), [hist]);
  const colunasHist: DbGridCol<LinhaHist>[] = [
    {
      key: "codigo",
      label: "Código",
      w: 88,
      render: (r) => <span className="ped-cod">{r.codigo}</span>,
    },
    { key: "ultima_compra", label: "Última", w: 96 },
    { key: "quantidade_ultima", label: "Qtd", w: 60, align: "right" },
    { key: "preco_ultimo_txt", label: "Preço", w: 88, align: "right" },
    { key: "frequencia", label: "Frequência", w: 100, flex: true },
  ];
  const linhasMix: LinhaMix[] = React.useMemo(() => mix.map((m) => ({ ...m })), [mix]);
  const colunasMix: DbGridCol<LinhaMix>[] = [
    {
      key: "codigo",
      label: "Código",
      w: 88,
      render: (r) => <span className="ped-cod">{r.codigo}</span>,
    },
    { key: "quantidade", label: "Qtd", w: 52, align: "right" },
    { key: "preco_txt", label: "Preço", w: 84, align: "right" },
    {
      key: "resumo",
      label: "Carteira",
      w: 100,
      flex: true,
      render: (r) => <span title={`${r.selo}: ${r.motivo}`}>{r.resumo}</span>,
    },
  ];
  /* traz a sugestão para o pedido: escolhe o produto e já põe a quantidade sugerida pelo servidor */
  const trazerDoMix = (r: SugestaoDeMix) => {
    if (editando) return;
    const exato = cat.find((c) => c.pro_codprod.toLowerCase() === r.codigo.toLowerCase());
    setEscolhido(exato ?? null);
    setTextoProduto(exato ? exato.pro_codprod : r.codigo);
    setQtd(mascaraQtd(r.quantidade));
    window.setTimeout(() => campoQtd.current?.focus(), 0);
  };
  /* traz o item do histórico para o pedido: escolhe o produto e já põe a quantidade da última compra */
  const trazerDoHistorico = (r: CompraDoHistorico) => {
    if (editando || !r.disponivel) return;
    const exato = cat.find((c) => c.pro_codprod.toLowerCase() === r.codigo.toLowerCase());
    if (!exato) return;
    setEscolhido(exato);
    setTextoProduto(exato.pro_codprod);
    setQtd(mascaraQtd(r.quantidade_ultima));
    window.setTimeout(() => campoQtd.current?.focus(), 0);
  };

  const semIndustria = !p.reg.industria;
  const linhas = comSeq(p.linhas);
  /* valores do SERVIDOR do item em foco: o que está sendo editado (clique na grade) ou o último lançado */
  const foco = linhas.find((l) => l.chave === editando) ?? linhas[linhas.length - 1] ?? null;
  const escolhidoPreco = escolhido
    ? precoDe.get(escolhido.pro_codprod.trim().toUpperCase())
    : undefined;
  const seqEntrada = editando && foco ? foco.seq : String(linhas.length + 1);
  /* controlado (onMudar sem efeito): sem ele o PedCampo usa `defaultValue` e o campo só mostra o PRIMEIRO valor — a «Seq»
     ficava «1» com 150 itens na lista (achado da prova de tela da raspa R2) */
  const ro = (rotulo: string, valor: string, extra?: string) => (
    <PedCampo
      rotulo={rotulo}
      valor={valor}
      somenteLeitura
      onMudar={semEfeito}
      aria={`${rotulo} (calculado pelo servidor)`}
      {...(extra ? { placeholder: extra } : {})}
    />
  );

  return (
    <>
      <div className="pv1-col pv1-col--rolagem">
        {!p.leitura && (
          <div
            className="pv1-cartao"
            id="ped-itens"
            onKeyDown={(e) => {
              if (e.key === "Escape" && editando) {
                e.stopPropagation();
                limpar();
              }
            }}
          >
            <h2>
              Entrada de item · {p.itens.length} {p.itens.length === 1 ? "item" : "itens"}
            </h2>
            <div className="pv1-entrada pv1-entrada--4">
              {ro("Seq", seqEntrada)}
              <PedBusca
                rotulo={editando ? "Produto (editando)" : "Código do produto"}
                texto={textoProduto}
                opcoes={opcoes}
                desabilitado={semIndustria || !!editando}
                placeholder={semIndustria ? "Escolha a indústria primeiro" : "Código ou nome"}
                aria="Código do produto"
                inputRef={campoProduto}
                onTexto={(t) => {
                  setTextoProduto(t);
                  setEscolhido(null);
                }}
                onEscolher={(o) => escolherProduto((o as PedOpcaoBusca & { c: ProdutoCatalogo }).c)}
                onEnterSemLista={() => (nivelEnter >= 2 ? campoComp : campoQtd).current?.focus()}
              />
              <PedCampo
                rotulo="Complemento"
                valor={comp}
                onMudar={setComp}
                maxLength={100}
                inputRef={campoComp}
                somenteLeitura={nivelEnter < 2}
                aria="Complemento do item"
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    campoQtd.current?.focus();
                  }
                }}
              />
              {ro("Descrição", (editando && foco ? foco.nome : (escolhido?.pro_nome ?? "")) || "")}
              {ro("%ADD", editando && foco ? (foco.des[9] ?? "") : "")}
              <PedCampo
                rotulo="Quantidade"
                valor={qtd}
                numerico
                onMudar={setQtd}
                mascara={mascaraQtd}
                inputRef={campoQtd}
                aria="Quantidade"
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    // `par_qtdenter` 4 (V1 IS:727): o Enter da quantidade vai ao preço; abaixo de 4, lança
                    if (nivelEnter >= 4 && !editando) campoBase.current?.focus();
                    else adicionar();
                  }
                }}
              />
              <PedCampo
                rotulo="Preço-base (opcional)"
                valor={base}
                numerico
                onMudar={setBase}
                mascara={maskMoneyBR}
                somenteLeitura={!!editando}
                inputRef={campoBase}
                aria="Preço-base informado"
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    adicionar();
                  }
                }}
              />
              {ro(
                "Bruto (tabela)",
                editando && foco ? foco.tabela : fmtDecimalExibicao(escolhidoPreco?.preco_bruto),
              )}
              {ro("Liq. unit.", editando && foco ? foco.final : "")}
              {ro("Líquido", editando && foco ? foco.total : "")}
              {ro("Líq. c/ IPI", editando && foco ? foco.liqIpi : "")}
              {ro("C/ imp. (IPI+ST)", editando && foco ? foco.comImp : "")}
              <div className="pv1-entrada__acoes">
                <PedPill
                  cheia
                  onClick={adicionar}
                  disabled={semIndustria}
                  data-testid="ped-add-item"
                >
                  {editando ? "Atualizar" : "Salvar (Enter)"}
                </PedPill>
                {editando && <PedPill onClick={limpar}>Cancelar</PedPill>}
                <PedPill onClick={onFinalizar} data-testid="ped-finalizar">
                  Finalizar
                </PedPill>
                {/* V1 PM:1091-1125: «Permitir itens repetidos» vale só para este pedido (o padrão é `par_itemduplicado`) */}
                <label className="pv1-repetidos" data-testid="ped-permitir-repetidos">
                  <input
                    type="checkbox"
                    checked={p.permiteRepetido}
                    onChange={(e) => p.setRepetidoDoPedido(e.target.checked)}
                  />
                  Permitir itens repetidos
                </label>
              </div>
            </div>
          </div>
        )}
        <div className="pv1-cartao pv1-col" style={{ flex: 1, minHeight: 220 }}>
          <div className="pv1-itens__cab">
            <h2>Itens digitalizados</h2>
            {!p.leitura && <BarraProdutividade p={p} />}
          </div>
          <div className="pv1-gradeV1 pv1-gradeV1--itens">
            <DbGrid<LinhaSeq>
              cols={colunas}
              rows={linhas}
              rowKey={(r) => r.chave}
              storageKey={chaveGrade("pedido-itens-v2")}
              rowHeight={28}
              ariaLabel="Itens do pedido"
              headerClassName="ped-grade__cab"
              footerClassName="ped-grade__rod"
              emptyText="Nenhum item ainda. Digite o código do produto e a quantidade."
              selectedKey={editando}
              onRowClick={(r) => {
                setEditando(r.chave);
                setTextoProduto(r.codigo);
                setComp(r.complemento);
                setEscolhido(null);
                setQtd(r.qtd);
                window.setTimeout(() => campoQtd.current?.focus(), 0);
              }}
            />
          </div>
          <div className="pv1-total3">
            <span>
              Bruto <b>{fmtReais(p.totais?.bruto)}</b>
            </span>
            <span>
              Líquido <b>{fmtReais(p.totais?.liquido)}</b>
            </span>
            <span>
              C/ IPI <b>{fmtReais(p.totais?.com_ipi)}</b>
            </span>
            <span className="pv1-mute">
              {valorOuTraco(foco?.descTexto ?? "") !== "—" ? `Cascata: ${foco?.descTexto}` : ""}
            </span>
          </div>
        </div>
      </div>

      {!p.leitura && (
        <div className="pv1-cat">
          <div className="pv1-cartao pv1-cat" style={{ flex: 1, minHeight: 0 }}>
            <h2>
              <Package size={12} aria-hidden /> Catálogo da indústria{" "}
              <span className="pv1-mute" title={refResolvido}>
                ·{" "}
                {comDescontosDoPedido ? "com os descontos deste pedido" : "preço para este cliente"}
              </span>
            </h2>
            <input
              className="pv1-cat__filtro"
              placeholder="Filtrar por código ou descrição"
              aria-label="Filtrar catálogo"
              value={filtroCat}
              onChange={(e) => setFiltroCat(e.target.value)}
            />
            <div className="pv1-gradeV1 pv1-gradeV1--itens">
              <DbGrid<LinhaCat>
                cols={colunasCat}
                rows={linhasCat}
                rowKey={(r) => r.pro_codprod}
                storageKey={chaveGrade("pedido-catalogo-v2")}
                rowHeight={28}
                ariaLabel="Catálogo da indústria"
                headerClassName="ped-grade__cab"
                emptyText={semIndustria ? "Escolha a indústria na aba PRINC." : "Nada encontrado."}
                onRowClick={(r) => {
                  if (editando) return;
                  setEscolhido(r);
                  setTextoProduto(r.pro_codprod);
                  window.setTimeout(() => campoQtd.current?.focus(), 0);
                }}
              />
            </div>
          </div>
          <div className="pv1-cartao pv1-hist">
            <h2 className="pv1-hist__abas" role="tablist" aria-label="Histórico e sugestões">
              <button
                type="button"
                role="tab"
                aria-selected={abaCartao === "hist"}
                data-testid="ped-cartao-hist"
                className="pv1-hist__aba"
                title="Só vendas (pedido e faturado) com itens. Clique numa linha para trazer o produto e a última quantidade ao pedido."
                onClick={() => setAbaCartao("hist")}
              >
                <Package size={12} aria-hidden /> Histórico
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={abaCartao === "mix"}
                data-testid="ped-cartao-mix"
                className="pv1-hist__aba"
                title="Produtos que clientes ativos da sua carteira compram desta indústria e este cliente ainda não. Clique numa linha para trazer o produto e a quantidade sugerida."
                onClick={() => setAbaCartao("mix")}
              >
                Expandir mix
              </button>
            </h2>
            {abaCartao === "hist" ? (
              <div className="pv1-gradeV1 pv1-gradeV1--hist">
                <DbGrid<LinhaHist>
                  cols={colunasHist}
                  rows={linhasHist}
                  rowKey={(r) => r.codigo}
                  storageKey={chaveGrade("pedido-historico")}
                  rowHeight={28}
                  ariaLabel="Histórico de compras do cliente nesta indústria"
                  headerClassName="ped-grade__cab"
                  emptyText={
                    semIndustria || !p.reg.cliente
                      ? "Escolha o cliente e a indústria na aba PRINC."
                      : histCarregando
                        ? "Buscando o histórico…"
                        : histVazio || "Nenhuma compra encontrada."
                  }
                  onRowClick={trazerDoHistorico}
                />
              </div>
            ) : (
              <div className="pv1-gradeV1 pv1-gradeV1--hist" data-testid="ped-mix">
                <DbGrid<LinhaMix>
                  cols={colunasMix}
                  rows={linhasMix}
                  rowKey={(r) => r.codigo}
                  storageKey={chaveGrade("pedido-expandir-mix")}
                  rowHeight={28}
                  ariaLabel="Produtos para expandir o mix deste cliente nesta indústria"
                  headerClassName="ped-grade__cab"
                  emptyText={
                    semIndustria || !p.reg.cliente || !p.reg.tabela
                      ? "Escolha o cliente, a indústria e a tabela na aba PRINC."
                      : mixCarregando
                        ? "Buscando as sugestões…"
                        : mixVazio || "Nada a sugerir."
                  }
                  onRowClick={trazerDoMix}
                />
                {mixAviso && <span className="pv1-mute">{mixAviso}</span>}
              </div>
            )}
          </div>
        </div>
      )}
      {duplicado && (
        <DuplicadoDialog
          d={duplicado}
          permiteNovo={p.permiteRepetido}
          totalTexto={(nova) => somarQuantidades(duplicado.existente.quantidade, nova)}
          onSomar={(nova) => {
            p.somarAoItem(duplicado.existente.chave, nova);
            setDuplicado(null);
            limpar();
            campoProduto.current?.focus();
          }}
          onNovo={(nova) => {
            p.adicionarItem({ ...duplicado.novo, quantidade: nova });
            setDuplicado(null);
            limpar();
            campoProduto.current?.focus();
          }}
          onCancelar={() => {
            setDuplicado(null);
            limpar();
            campoProduto.current?.focus();
          }}
        />
      )}
    </>
  );
}

/* ================================== avisos ================================== */

function PedAvisos({ p }: { p: Pedido }) {
  const msgs = [
    ...(p.erroCalc ? [{ k: "erro", t: p.erroCalc.mensagem }] : []),
    ...(p.erroCalc?.itens ?? []).map((i, n) => ({ k: `ei${n}`, t: i.mensagem })),
    ...p.avisos.map((a, n) => ({ k: `${a.codigo}${n}`, t: a.mensagem })),
  ];
  if (msgs.length === 0) return null;
  return (
    <div
      className="ped-avisos"
      role="status"
      aria-label="Avisos do servidor"
      data-testid="ped-avisos"
    >
      {msgs.slice(0, 4).map((m) => (
        <span key={m.k} className="ped-avisos__item" title={m.t}>
          <AlertTriangle className="h-3.5 w-3.5" aria-hidden />
          {m.t.length > 120 ? `${m.t.slice(0, 117)}…` : m.t}
        </span>
      ))}
    </div>
  );
}

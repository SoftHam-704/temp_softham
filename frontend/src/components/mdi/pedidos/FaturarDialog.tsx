import * as React from "react";
import { Pencil, Trash2 } from "lucide-react";
import { DbGrid, type DbGridCol } from "@/components/mdi/DbGrid";
import { FinCard, FinRotulo } from "@/components/mdi/fin/FinKit";
import { maskMoneyBR } from "@/lib/br-format";
import { chaveGrade } from "@/lib/dbGridCore";
import type { AvisoPedido, NotaLancada, ResumoFaturamento } from "@/lib/pedido/api";
import {
  TEXTO_DESATUALIZADO,
  apresentarDesfecho,
  avisosParaExibir,
  carregarDialogo,
  conferirDeNovo,
  corpoDaEdicao,
  editarNotaDoPedido,
  mudarSaldoDoPedido,
  tomDoErro,
  criarIntencaoDeNota,
  criarUltimaRespostaVence,
  excluirNotaDoPedido,
  executarExclusao,
  executarLancamento,
  hojeLocal,
  lancarNotaFiscal,
  larguraDaBarra,
  linhaDeExcesso,
  proximoFocoPreso,
  rotuloDaOrigem,
  textoDeExcluirNota,
  textoDoPercentual,
  tomDaBarra,
  tomDoAviso,
  validarNota,
  type ResultadoLeitura,
  type ResultadoNota,
} from "@/lib/pedido/faturar";
import { fmtReaisExibicao } from "@/lib/pedido/formato";
import { ErroDeAcao } from "@/lib/pedido/ciclo";
import { dataBR, situacaoRotulo, situacaoSelo } from "./tema";

/* ============================================================
   FaturarDialog (F10d) — registrar a NF que a INDÚSTRIA emitiu, por VALOR, dentro da janela da lista (sem sair dela).
   Resumo (total líquido, faturado, saldo, %, barra) · notas lançadas · nova nota. TODO número vem do servidor: esta tela
   não soma, não compara e não conhece o limiar; o pedido vira Faturado sozinho, no servidor, e aqui só se mostra o resultado.
   Vocabulário de VENDAS: só valor de nota, nenhum percentual sobre a nota. UMA Idempotency-Key por INTENÇÃO (gerada ao abrir
   o diálogo, renovada só após um sucesso confirmado): clique duplo = uma nota. Excluir nota pede confirmação.
   Correção da rodada F10d-correcao: o selo vem do servidor (nunca da linha da lista), a última resposta vence, recusa de regra
   é âmbar (vermelho só em Excluir e em erro inesperado), foco preso no diálogo e no campo inválido.
   Raspa R3b (V1 BillingDialog/FaturamentoPedidoCard): «Este é o último faturamento deste pedido» (vira Faturado e o servidor
   encerra o saldo que sobrou), EDITAR uma nota (lápis na grade; o formulário vira edição e só o que mudou vai) e ENCERRAR /
   REABRIR o saldo a faturar com motivo. Tudo decidido no servidor; esta tela só leva a escolha e mostra o que voltou.
   ============================================================ */

export interface AlvoFaturar {
  pedido: string;
  industria: number;
  cliente: string;
  industriaNome: string;
}

type LinhaNota = { [K in keyof NotaLancada]: NotaLancada[K] };
type Mensagem = { texto: string; tom: "regra" | "erro"; conferir?: boolean };
type CampoNota = "nf" | "data" | "valor" | "obs";

const ID_MENSAGEM = "ped-faturar-mensagem";
const FOCAVEIS =
  'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [href], [tabindex]:not([tabindex="-1"])';

export function FaturarDialog({
  alvo,
  onFechar,
  onAlterado,
}: {
  alvo: AlvoFaturar;
  onFechar: () => void;
  /** depois de lançar/excluir: a lista e o detalhe se atualizam */
  onAlterado: () => void;
}) {
  const [resumo, setResumo] = React.useState<ResumoFaturamento | null>(null);
  const [carregando, setCarregando] = React.useState(true);
  const [erroCarga, setErroCarga] = React.useState("");
  /* a última leitura do servidor falhou: o selo e a lista na tela podem estar velhos */
  const [leituraFalhou, setLeituraFalhou] = React.useState(false);
  /* a situação vem SEMPRE do servidor (lida ao abrir e após cada gravação/exclusão); a linha da lista pode estar velha */
  const [situacao, setSituacao] = React.useState<string | null>(null);
  const [nf, setNf] = React.useState("");
  const [data, setData] = React.useState(() => hojeLocal());
  const [valor, setValor] = React.useState("");
  const [obs, setObs] = React.useState("");
  const [emVoo, setEmVoo] = React.useState(false);
  const [mensagem, setMensagem] = React.useState<Mensagem | null>(null);
  const [campoInvalido, setCampoInvalido] = React.useState<CampoNota | null>(null);
  const [avisos, setAvisos] = React.useState<AvisoPedido[]>([]);
  const [excluindo, setExcluindo] = React.useState<NotaLancada | null>(null);
  /* raspa R3b: último faturamento, edição de nota e encerramento (estado da tela) */
  const [ultimo, setUltimo] = React.useState(false);
  const [editando, setEditando] = React.useState<NotaLancada | null>(null);
  const [encerrando, setEncerrando] = React.useState(false);
  const [motivoEnc, setMotivoEnc] = React.useState("");
  const [obsEnc, setObsEnc] = React.useState("");
  /* UMA chave por intenção (gerada ao abrir; renovada só após sucesso); erro ambíguo + conteúdo mudado = reler antes de enviar */
  const [intencao] = React.useState(() => criarIntencaoDeNota());
  /* "última resposta vence": a leitura em voo mais antiga nunca sobrescreve a mais nova */
  const [ultima] = React.useState(() => criarUltimaRespostaVence());
  const guarda = React.useRef(false);
  const raiz = React.useRef<HTMLDivElement>(null);
  const campos: Record<CampoNota, React.RefObject<HTMLInputElement | null>> = {
    nf: React.useRef<HTMLInputElement>(null),
    data: React.useRef<HTMLInputElement>(null),
    valor: React.useRef<HTMLInputElement>(null),
    obs: React.useRef<HTMLInputElement>(null),
  };
  const alvoReq = React.useMemo(
    () => ({ pedido: alvo.pedido, industria: alvo.industria }),
    [alvo.pedido, alvo.industria],
  );

  const recarregar = React.useCallback(async (): Promise<ResultadoLeitura> => {
    const vigente = ultima.iniciar();
    try {
      const d = await carregarDialogo(alvoReq);
      if (!vigente()) return "descartada";
      setResumo(d.resumo);
      setSituacao(d.situacao);
      setErroCarga("");
      setLeituraFalhou(false);
      return "ok";
    } catch (e) {
      if (!vigente()) return "descartada";
      setErroCarga(e instanceof Error ? e.message : "Não foi possível concluir agora.");
      setLeituraFalhou(true);
      return "falhou";
    } finally {
      if (vigente()) setCarregando(false);
    }
  }, [alvoReq, ultima]);

  React.useEffect(() => {
    void recarregar();
    return () => ultima.invalidar(); // fechou: nenhuma resposta atrasada grava numa tela que já não existe
  }, [recarregar, ultima]);

  /* o foco volta a quem abriu o diálogo */
  React.useEffect(() => {
    const quemAbriu = document.activeElement as HTMLElement | null;
    return () => quemAbriu?.focus?.();
  }, []);

  /* o foco nasce no diálogo (Esc já fecha enquanto carrega) e, assim que o formulário existe, vai para a NF */
  const pronto = resumo !== null;
  React.useEffect(() => {
    if (pronto) campos.nf.current?.focus();
    else raiz.current?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pronto]);

  /* a confirmação de exclusão fechou (Cancelar, sucesso ou erro): o foco volta para o formulário, não para o corpo da página */
  React.useEffect(() => {
    if (!excluindo) campos.nf.current?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [excluindo]);

  const envio = React.useMemo(() => ({ intencao, recarregar }), [intencao, recarregar]);

  /* a releitura falhou depois de uma gravação: a resposta do servidor é o que há de mais novo, então ela mantém selo e resumo */
  const aplicarResposta = (r: ResultadoNota, leitura: ResultadoLeitura) => {
    if (leitura === "ok") return;
    setSituacao(r.pedido.ped_situacao);
    if (r.resumo) setResumo(r.resumo);
  };

  /* raspa R3b: limpa o formulário e sai do modo edição */
  const limparFormulario = () => {
    setNf("");
    setValor("");
    setObs("");
    setData(hojeLocal());
    setUltimo(false);
    setEditando(null);
  };

  /* raspa R3b: ação simples com releitura (editar nota, encerrar/reabrir saldo): mesma trava síncrona do lançar */
  const agirSimples = async (f: () => Promise<ResultadoNota>, aoOk?: () => void) => {
    if (guarda.current) return;
    guarda.current = true;
    setEmVoo(true);
    setMensagem(null);
    setAvisos([]);
    try {
      const r = await f();
      ultima.invalidar();
      setAvisos(r.avisos);
      aplicarResposta(r, await recarregar());
      aoOk?.();
      onAlterado();
    } catch (e) {
      const er =
        e instanceof ErroDeAcao ? e : new ErroDeAcao("ERRO", "Não foi possível concluir agora.", 0);
      setMensagem({ texto: er.message, tom: tomDoErro(er), conferir: er.ambiguo });
      void recarregar();
    } finally {
      guarda.current = false;
      setEmVoo(false);
    }
  };

  const editarNota = (n: NotaLancada) => {
    setMensagem(null);
    setAvisos([]);
    setCampoInvalido(null);
    setEncerrando(false);
    setEditando(n);
    setNf(n.nf ?? "");
    setData(n.data ?? hojeLocal());
    setValor(n.valor ? maskMoneyBR(n.valor) : "");
    setObs(n.obs ?? "");
    setUltimo(false);
    campos.nf.current?.focus();
  };

  const lancar = async (ev?: React.FormEvent) => {
    ev?.preventDefault();
    if (guarda.current) return; // clique duplo no mesmo tique: a segunda chamada nem sai
    if (editando) {
      const e = corpoDaEdicao(editando, { nf, data, valorMascara: valor, obs });
      if (!e.ok) {
        setMensagem({ texto: e.mensagem, tom: "regra" });
        setCampoInvalido(e.campo);
        campos[e.campo].current?.focus();
        return;
      }
      if (e.corpo === null) {
        setMensagem({ texto: "Nada foi alterado nesta nota.", tom: "regra" });
        return;
      }
      const corpo = e.corpo;
      const lancto = editando.fat_lancto;
      await agirSimples(() => editarNotaDoPedido(alvoReq, lancto, corpo), limparFormulario);
      return;
    }
    const v = validarNota({ nf, data, valorMascara: valor, obs });
    if (!v.ok) {
      setMensagem({ texto: v.mensagem, tom: "regra" });
      setCampoInvalido(v.campo);
      setAvisos([]);
      campos[v.campo].current?.focus();
      return;
    }
    guarda.current = true;
    setEmVoo(true);
    setCampoInvalido(null);
    setMensagem(null);
    setAvisos([]);
    try {
      /* o envio, a releitura do servidor (SEMPRE antes de contar o resultado) e a troca de chave moram em executarLancamento */
      const desfecho = await executarLancamento(
        ultimo ? { ...v.corpo, ultimo_faturamento: true } : v.corpo,
        async (corpo, chave) => {
          const r = await lancarNotaFiscal(alvoReq, corpo, chave);
          ultima.invalidar(); // a resposta do servidor é a mais nova: leitura em voo mais antiga fica descartada
          return r;
        },
        envio,
      );
      const ap = apresentarDesfecho(desfecho);
      setMensagem(ap.mensagem);
      if (desfecho.tipo === "sucesso" || desfecho.tipo === "replay") {
        if (desfecho.tipo === "sucesso") aplicarResposta(desfecho.resultado, desfecho.leitura);
        if (ap.mostrarAvisos) setAvisos(desfecho.resultado.avisos);
        onAlterado();
      }
      if (ap.limparFormulario) {
        setNf("");
        setValor("");
        setObs("");
        setUltimo(false);
      }
      campos.nf.current?.focus(); // o botão desabilitado em voo perdeu o foco: volta para o formulário
    } finally {
      guarda.current = false;
      setEmVoo(false);
    }
  };

  /* «Conferir de novo»: relê o resumo; só uma leitura que DEU CERTO libera o envio de dados diferentes */
  const conferir = async () => {
    if (guarda.current) return;
    guarda.current = true;
    setEmVoo(true);
    try {
      setMensagem(apresentarDesfecho(await conferirDeNovo(envio)).mensagem);
      campos.nf.current?.focus();
    } finally {
      guarda.current = false;
      setEmVoo(false);
    }
  };

  const excluir = async () => {
    if (!excluindo || guarda.current) return;
    guarda.current = true;
    setEmVoo(true);
    setMensagem(null);
    setAvisos([]);
    try {
      const desfecho = await executarExclusao(async () => {
        const r = await excluirNotaDoPedido(alvoReq, excluindo.fat_lancto);
        ultima.invalidar();
        return r;
      }, envio);
      const ap = apresentarDesfecho(desfecho);
      setMensagem(ap.mensagem);
      if (desfecho.tipo === "sucesso") {
        aplicarResposta(desfecho.resultado, desfecho.leitura);
        setAvisos(desfecho.resultado.avisos);
        onAlterado();
      }
      setExcluindo(null); // erro: o texto do servidor fica visível e a nota continua lançada (o resumo relido diz)
    } finally {
      guarda.current = false;
      setEmVoo(false);
    }
  };

  /* foco PRESO no diálogo: Tab/Shift+Tab dão a volta dentro dele; nada da janela de trás recebe foco */
  const prenderFoco = (e: React.KeyboardEvent) => {
    const lista = [...(raiz.current?.querySelectorAll<HTMLElement>(FOCAVEIS) ?? [])];
    const proximo = proximoFocoPreso(
      lista.length,
      lista.indexOf(document.activeElement as HTMLElement),
      e.shiftKey,
    );
    if (proximo < 0) {
      e.preventDefault();
      raiz.current?.focus();
      return;
    }
    e.preventDefault();
    lista[proximo]?.focus();
  };

  const tom = resumo ? tomDaBarra(resumo) : "neutro";
  const excesso = resumo ? linhaDeExcesso(resumo) : null;
  const avisosVisiveis = avisosParaExibir(avisos, resumo);
  const marca = (c: CampoNota) =>
    campoInvalido === c ? { "aria-invalid": true, "aria-describedby": ID_MENSAGEM } : {};

  const linhas = React.useMemo<LinhaNota[]>(
    () => (resumo?.notas ?? []).map((n) => ({ ...n })),
    [resumo],
  );
  const colunas = React.useMemo<DbGridCol<LinhaNota>[]>(
    () => [
      {
        key: "nf",
        label: "NF",
        w: 90,
        render: (n) => (
          <b className="pv1-fat__num" data-testid="ped-faturar-nota">
            {n.nf ?? "—"}
          </b>
        ),
      },
      {
        key: "data",
        label: "Data",
        w: 100,
        sortVal: (n) => n.data ?? "",
        render: (n) => <span className="pv1-fat__num">{dataBR(n.data)}</span>,
      },
      {
        key: "valor",
        label: "Valor",
        w: 120,
        sortable: false,
        render: (n) => <b className="pv1-fat__num">{fmtReaisExibicao(n.valor)}</b>,
      },
      {
        key: "origem",
        label: "Origem",
        w: 120,
        sortVal: (n) => rotuloDaOrigem(n.origem),
        render: (n) => <span className="pv1-mute">{rotuloDaOrigem(n.origem)}</span>,
      },
      {
        key: "lancada_por",
        label: "Lançada por",
        w: 110,
        sortVal: (n) => n.lancada_por ?? "",
        render: (n) => <span className="pv1-mute">{n.lancada_por ?? "—"}</span>,
      },
      {
        key: "obs",
        label: "Observação",
        w: 100,
        flex: true,
        sortVal: (n) => n.obs ?? "",
        render: (n) => (
          <span className="pv1-mute" title={n.obs ?? ""}>
            {n.obs ?? ""}
          </span>
        ),
      },
      {
        key: "editar",
        label: "Editar",
        w: 62,
        align: "center",
        sortable: false,
        render: (n) => (
          <button
            type="button"
            className="pv1-icone"
            aria-label={`Editar a nota ${n.nf ?? ""}`}
            title="Editar nota"
            data-testid="ped-faturar-editar"
            disabled={emVoo}
            onClick={() => editarNota(n)}
          >
            <Pencil size={14} aria-hidden />
          </button>
        ),
      },
      {
        key: "acoes",
        label: "Excluir",
        w: 70,
        align: "center",
        sortable: false,
        render: (n) => (
          <button
            type="button"
            className="pv1-icone pv1-fat__excluir"
            aria-label={`Excluir a nota ${n.nf ?? ""}`}
            title="Excluir nota"
            data-testid="ped-faturar-excluir"
            disabled={emVoo}
            onClick={() => {
              setMensagem(null);
              setAvisos([]);
              setExcluindo(n);
            }}
          >
            <Trash2 size={14} aria-hidden />
          </button>
        ),
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [emVoo],
  );

  return (
    <div
      ref={raiz}
      tabIndex={-1}
      className="pv1-modal"
      role="dialog"
      aria-modal="true"
      aria-label={`Faturamento do pedido ${alvo.pedido}`}
      data-testid="ped-faturar-dialogo"
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          if (excluindo) setExcluindo(null);
          else if (!emVoo) onFechar();
        } else if (e.key === "Tab") prenderFoco(e);
      }}
    >
      <FinCard className="pv1-modal__cartao pv1-fat">
        <div className="pv1-fat__cab">
          <div>
            <FinRotulo>Pedido {alvo.pedido}</FinRotulo>
            <h2 className="pv1-modal__titulo">Faturamento do pedido #{alvo.pedido}</h2>
          </div>
          {situacao ? (
            <span
              className={`fin-selo ${situacaoSelo(situacao)}`}
              data-testid="ped-faturar-situacao"
            >
              {situacaoRotulo(situacao)}
            </span>
          ) : (
            <span className="fin-selo fin-selo--cancelado" data-testid="ped-faturar-situacao">
              {carregando ? "Conferindo…" : "—"}
            </span>
          )}
        </div>
        <p className="pv1-fat__quem">
          <b>{alvo.cliente}</b>
          {alvo.industriaNome ? <span className="pv1-mute"> · {alvo.industriaNome}</span> : null}
        </p>

        {/* ── resumo: tudo vem do servidor ── */}
        {carregando ? (
          <p className="pv1-modal__texto" role="status">
            Carregando o faturamento…
          </p>
        ) : erroCarga && !resumo ? (
          <p className="pv1-modal__erro" role="alert" data-testid="ped-faturar-erro-carga">
            {erroCarga}
          </p>
        ) : resumo ? (
          <div className="pv1-fat__resumo" data-testid="ped-faturar-resumo">
            <div className="pv1-fat__cel">
              <span className="pv1-fat__rot">Total líquido</span>
              <b className="pv1-fat__num" data-testid="ped-faturar-total">
                {fmtReaisExibicao(resumo.total_liquido)}
              </b>
            </div>
            <div className="pv1-fat__cel">
              <span className="pv1-fat__rot">Faturado</span>
              <b className="pv1-fat__num" data-testid="ped-faturar-faturado">
                {fmtReaisExibicao(resumo.faturado)}
              </b>
            </div>
            <div className="pv1-fat__cel">
              <span className="pv1-fat__rot">Saldo a faturar</span>
              <b className="pv1-fat__num" data-testid="ped-faturar-saldo">
                {fmtReaisExibicao(resumo.saldo)}
              </b>
            </div>
            <div className="pv1-fat__cel">
              <span className="pv1-fat__rot">% faturado</span>
              <b className="pv1-fat__num" data-testid="ped-faturar-percentual">
                {textoDoPercentual(resumo.percentual)}
              </b>
            </div>
            <div
              className={`pv1-fat__barra pv1-fat__barra--${tom}`}
              data-testid="ped-faturar-barra"
              data-tom={tom}
              role="img"
              aria-label={`Faturado: ${textoDoPercentual(resumo.percentual)} do pedido`}
            >
              <i style={{ width: larguraDaBarra(resumo.percentual) }} />
            </div>
            {excesso && (
              <p className="pv1-fat__aviso pv1-fat__aviso--aviso" data-testid="ped-faturar-excesso">
                {excesso}
              </p>
            )}
            {resumo.notas_sem_industria > 0 && (
              <p className="pv1-fat__aviso pv1-fat__aviso--aviso">
                Há {resumo.notas_sem_industria} nota(s) sem indústria informada: ficam fora da soma
                e desta lista.
              </p>
            )}
            {resumo.notas_anomalas > 0 && (
              <p className="pv1-fat__aviso pv1-fat__aviso--aviso">
                Há {resumo.notas_anomalas} nota(s) com valor inválido no histórico: ficam fora da
                soma.
              </p>
            )}
            {resumo.saldo_encerrado ? (
              <div className="pv1-fat__saldo" data-testid="ped-faturar-encerrado">
                <span>
                  <b>Saldo encerrado</b> · {resumo.saldo_encerrado.motivo_rotulo}
                  {resumo.saldo_encerrado.saldo
                    ? ` · ${fmtReaisExibicao(resumo.saldo_encerrado.saldo)}`
                    : ""}
                  {resumo.saldo_encerrado.por ? ` · ${resumo.saldo_encerrado.por}` : ""}
                  {` · ${dataBR(resumo.saldo_encerrado.em.slice(0, 10))}`}
                  {resumo.saldo_encerrado.observacao
                    ? ` — ${resumo.saldo_encerrado.observacao}`
                    : ""}
                </span>
                <button
                  type="button"
                  className="fin-btn"
                  disabled={emVoo}
                  data-testid="ped-faturar-reabrir-saldo"
                  onClick={() =>
                    void agirSimples(() => mudarSaldoDoPedido(alvoReq, { tipo: "reabrir" }))
                  }
                >
                  Reabrir saldo
                </button>
              </div>
            ) : resumo.encerrar_saldo?.disponivel && !encerrando ? (
              <div className="pv1-fat__saldo">
                <span className="pv1-mute">
                  O que falta não vai ser faturado (corte, outro pedido, cancelamento)?
                </span>
                <button
                  type="button"
                  className="fin-btn"
                  disabled={emVoo}
                  data-testid="ped-faturar-encerrar-saldo"
                  onClick={() => {
                    setEditando(null);
                    setMensagem(null);
                    setMotivoEnc("");
                    setObsEnc("");
                    setEncerrando(true);
                  }}
                >
                  Encerrar saldo
                </button>
              </div>
            ) : null}
            {encerrando && !resumo.saldo_encerrado && (
              <div className="pv1-fat__encerrar" data-testid="ped-faturar-encerrar-form">
                <label className="pv1-modal__campo">
                  <span>Motivo</span>
                  <select
                    value={motivoEnc}
                    onChange={(e) => setMotivoEnc(e.target.value)}
                    data-testid="ped-faturar-encerrar-motivo"
                  >
                    <option value="">Escolha…</option>
                    {(resumo.encerrar_saldo?.motivos ?? []).map((m) => (
                      <option key={m.chave} value={m.chave}>
                        {m.rotulo}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="pv1-modal__campo">
                  <span>Observação{motivoEnc === "outro" ? "" : " (opcional)"}</span>
                  <input
                    value={obsEnc}
                    maxLength={500}
                    onChange={(e) => setObsEnc(e.target.value)}
                    data-testid="ped-faturar-encerrar-obs"
                  />
                </label>
                <button type="button" className="fin-btn" onClick={() => setEncerrando(false)}>
                  Cancelar
                </button>
                <button
                  type="button"
                  className="fin-btn fin-btn--cheio"
                  disabled={emVoo || !motivoEnc}
                  data-testid="ped-faturar-encerrar-confirmar"
                  onClick={() =>
                    void agirSimples(
                      () =>
                        mudarSaldoDoPedido(alvoReq, {
                          tipo: "encerrar",
                          motivo: motivoEnc,
                          observacao: obsEnc,
                        }),
                      () => setEncerrando(false),
                    )
                  }
                >
                  Encerrar
                </button>
              </div>
            )}
          </div>
        ) : null}

        {/* ── notas lançadas (DbGrid: larguras e ordem lembradas) ── */}
        {resumo && (
          <div className="pv1-fat__notas" data-testid="ped-faturar-notas">
            {linhas.length === 0 ? (
              <p className="pv1-fat__vazio" data-testid="ped-faturar-vazio">
                Nenhuma nota lançada neste pedido.
              </p>
            ) : (
              <div className="fin-grade pv1-fat__grade">
                <DbGrid<LinhaNota>
                  cols={colunas}
                  rows={linhas}
                  rowKey={(n) => String(n.fat_lancto)}
                  storageKey={chaveGrade("pedido-faturar-notas")}
                  rowHeight={34}
                  headerClassName="fin-grade__cab"
                  ariaLabel="Notas lançadas neste pedido"
                />
              </div>
            )}
          </div>
        )}

        {/* ── confirmação de exclusão OU nova nota ── */}
        {excluindo ? (
          <div className="pv1-fat__confirma" role="alertdialog" data-testid="ped-faturar-confirma">
            {textoDeExcluirNota(excluindo).map((t, i) => (
              <p key={i} className="pv1-modal__texto">
                {t}
              </p>
            ))}
            <div className="pv1-modal__botoes">
              <button
                type="button"
                className="fin-btn"
                onClick={() => setExcluindo(null)}
                disabled={emVoo}
                data-testid="ped-faturar-excluir-cancelar"
                autoFocus
              >
                Cancelar
              </button>
              <button
                type="button"
                className="fin-btn pv1-m--vermelho pv1-acao"
                onClick={() => void excluir()}
                disabled={emVoo}
                data-testid="ped-faturar-excluir-confirmar"
              >
                {emVoo ? "Aguarde…" : "Excluir nota"}
              </button>
            </div>
          </div>
        ) : (
          resumo && (
            <form
              className="pv1-fat__form"
              onSubmit={(e) => void lancar(e)}
              data-testid="ped-faturar-form"
              noValidate
            >
              <label className="pv1-modal__campo">
                <span>NF</span>
                <input
                  ref={campos.nf}
                  value={nf}
                  onChange={(e) => {
                    setNf(e.target.value);
                    setCampoInvalido(null);
                  }}
                  maxLength={10}
                  inputMode="numeric"
                  autoComplete="off"
                  data-testid="ped-faturar-nf"
                  {...marca("nf")}
                />
              </label>
              <label className="pv1-modal__campo">
                <span>Data</span>
                <input
                  ref={campos.data}
                  type="date"
                  value={data}
                  max={hojeLocal()}
                  onChange={(e) => {
                    setData(e.target.value);
                    setCampoInvalido(null);
                  }}
                  data-testid="ped-faturar-data"
                  {...marca("data")}
                />
              </label>
              <label className="pv1-modal__campo">
                <span>Valor (R$)</span>
                <input
                  ref={campos.valor}
                  value={valor}
                  onChange={(e) => {
                    setValor(maskMoneyBR(e.target.value));
                    setCampoInvalido(null);
                  }}
                  inputMode="numeric"
                  placeholder="0,00"
                  autoComplete="off"
                  data-testid="ped-faturar-valor"
                  {...marca("valor")}
                />
              </label>
              <label className="pv1-modal__campo pv1-fat__campo-obs">
                <span>Observação (opcional)</span>
                <input
                  ref={campos.obs}
                  value={obs}
                  onChange={(e) => {
                    setObs(e.target.value);
                    setCampoInvalido(null);
                  }}
                  maxLength={100}
                  autoComplete="off"
                  data-testid="ped-faturar-obs"
                  {...marca("obs")}
                />
              </label>
              <button
                type="submit"
                className="fin-btn fin-btn--cheio pv1-fat__lancar"
                disabled={emVoo}
                data-testid="ped-faturar-lancar"
              >
                {emVoo ? "Aguarde…" : editando ? "Gravar alteração" : "Lançar nota"}
              </button>
              {editando ? (
                <p className="pv1-fat__extra" data-testid="ped-faturar-editando">
                  Editando a nota <b>{editando.nf ?? "—"}</b>: só o que você mudar é gravado.{" "}
                  <button
                    type="button"
                    className="fin-btn"
                    disabled={emVoo}
                    onClick={limparFormulario}
                    data-testid="ped-faturar-cancelar-edicao"
                  >
                    Cancelar edição
                  </button>
                </p>
              ) : (
                <label className="pv1-fat__extra pv1-fat__ultimo">
                  <input
                    type="checkbox"
                    checked={ultimo}
                    onChange={(e) => setUltimo(e.target.checked)}
                    data-testid="ped-faturar-ultimo"
                  />{" "}
                  Este é o último faturamento deste pedido (vira Faturado e o saldo que sobrar é
                  encerrado)
                </label>
              )}
            </form>
          )
        )}

        {mensagem && (
          <p
            id={ID_MENSAGEM}
            className={mensagem.tom === "erro" ? "pv1-modal__erro" : "pv1-fat__recusa"}
            role="alert"
            data-testid="ped-faturar-erro"
            data-tom={mensagem.tom}
          >
            {mensagem.texto}
            {mensagem.conferir && (
              <>
                {" "}
                <button
                  type="button"
                  className="fin-btn"
                  onClick={() => void conferir()}
                  disabled={emVoo}
                  data-testid="ped-faturar-conferir"
                >
                  Conferir de novo
                </button>
              </>
            )}
          </p>
        )}
        {leituraFalhou && resumo && (
          <p className="pv1-fat__recusa" role="status" data-testid="ped-faturar-desatualizado">
            {TEXTO_DESATUALIZADO}
          </p>
        )}
        {avisosVisiveis.length > 0 && (
          <div className="pv1-fat__avisos" role="status" data-testid="ped-faturar-avisos">
            {avisosVisiveis.map((a, i) => (
              <p
                key={`${a.codigo}-${i}`}
                className={`pv1-fat__aviso pv1-fat__aviso--${tomDoAviso(a.codigo)}`}
                data-codigo={a.codigo}
              >
                {a.mensagem}
              </p>
            ))}
          </div>
        )}

        <div className="pv1-modal__botoes">
          <button
            type="button"
            className="fin-btn"
            onClick={onFechar}
            disabled={emVoo}
            data-testid="ped-faturar-fechar"
          >
            Fechar
          </button>
        </div>
      </FinCard>
    </div>
  );
}

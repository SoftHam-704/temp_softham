import { emailLigado, useAuthStore } from "@/stores/useAuthStore";
import * as React from "react";
import { AlertTriangle, CheckCircle2, FileText, Mail, MessageCircle, Send, X } from "lucide-react";
import { FinCard, FinRotulo } from "@/components/mdi/fin/FinKit";
import { useMdi } from "@/lib/mdi";
import {
  CANAIS_TRANSMISSAO,
  ErroDoPdf,
  baixarPdfDoPedido,
  confirmarEnvioIncerto,
  enviarPorEmail,
  lerDocumento,
  normalizarErro,
  registrarEnvioPorFora,
  type CanalTransmissao,
  type DocumentoParaEnvio,
  type ErroPedidoApi,
  type ResultadoDoEnvio,
} from "@/lib/pedido/api";
import {
  CANAIS_DO_OUTRO_MEIO,
  conferirEnderecos,
  exigeObservacaoDeConferencia,
  criarIntencaoDeEnvio,
  habilitacaoDoEmail,
  lerDesfecho,
  lerErroDoEnvio,
  pedeConfirmacaoDaVersaoAnterior,
  reconciliarTexto,
  type TextoDoEmail,
  separarEnderecos,
  type AcaoDoDesfecho,
  type Desfecho,
} from "@/lib/pedido/envio-industria";
import { proximoFocoPreso } from "@/lib/pedido/faturar";

/* ============================================================
   EnviarIndustriaDialog (F10e-4) — UM diálogo, TRÊS caminhos em cartões (spec §2.2): «Por e-mail» (o sistema envia e anota),
   «Por WhatsApp» (você envia; o sistema anota quando você confirmar) e «Outro meio» (só anotar). Tudo o que aparece vem do
   `GET …/documento` (destinatários, remetente, textos, avisos, histórico): esta tela não formata dinheiro nem monta mensagem.
   Desfecho (aceito · recusado · incerto · pedido mudou) fica NO diálogo até o REP fechar: nenhum toast que some sozinho.
   UMA Idempotency-Key por intenção (`criarIntencaoDeEnvio`). O PDF vem com o cabeçalho de autenticação, nunca com token na URL.
   ============================================================ */

export interface AlvoEnvio {
  pedido: string;
  industria: number;
  cliente: string;
  industriaNome: string;
}

const FOCAVEIS =
  'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [href], [tabindex]:not([tabindex="-1"])';

const ROTULO_OUTRO = Object.fromEntries(
  CANAIS_TRANSMISSAO.map((c) => [c.valor, c.rotulo]),
) as Record<string, string>;

/** o histórico do diálogo mostra os 3 mais recentes + «e mais N envios» (cabe com folga no piso 1366x768) */
const ENVIOS_VISIVEIS = 3;

type Passo = "carregando" | "pronto" | "falha";

export function EnviarIndustriaDialog({
  alvo,
  onFechar,
  onAlterado,
}: {
  alvo: AlvoEnvio;
  onFechar: () => void;
  /** depois de qualquer desfecho que muda o pedido (envio aceito, registro): a lista relê */
  onAlterado: () => void;
}) {
  const comEmail = useAuthStore((st) => emailLigado(st.user));
  const { openWindow } = useMdi();
  const raiz = React.useRef<HTMLDivElement>(null);
  const guarda = React.useRef(false);
  const intencao = React.useRef(criarIntencaoDeEnvio());
  const [passo, setPasso] = React.useState<Passo>("carregando");
  const [doc, setDoc] = React.useState<DocumentoParaEnvio | null>(null);
  const [falha, setFalha] = React.useState("");
  const [emVoo, setEmVoo] = React.useState(false);
  const [desfecho, setDesfecho] = React.useState<Desfecho | null>(null);
  const [incertoId, setIncertoId] = React.useState<string | null>(null);
  const [pedeAnterior, setPedeAnterior] = React.useState(false);
  const [feito, setFeito] = React.useState(false);
  /* relendo o servidor depois de um desfecho: o histórico diz «Atualizando…» em vez de mostrar o estado velho */
  const [relendo, setRelendo] = React.useState(false);
  /* B-1: o REP mexeu em assunto/mensagem? (sem edição, TODA releitura troca pelo texto do servidor) */
  const editou = React.useRef(false);
  const docAnterior = React.useRef<string | null>(null);
  const textoAtual = React.useRef<TextoDoEmail>({ assunto: "", mensagem: "" });
  const [textoPendente, setTextoPendente] = React.useState<TextoDoEmail | null>(null);
  /* ressalva 4: o REP escolheu «Manter o meu texto» com o documento já mudado: a linha âmbar fica até o envio */
  const [textoMantido, setTextoMantido] = React.useState(false);

  // e-mail
  const [marcados, setMarcados] = React.useState<Record<string, boolean>>({});
  const [extra, setExtra] = React.useState("");
  const [copiaParaMim, setCopiaParaMim] = React.useState(true);
  /* Raspa R2: «Enviar cópia ao cliente» — DESLIGADA por padrão; o endereço nasce do cadastro (servidor) e é editável só aqui */
  const [copiaCliente, setCopiaCliente] = React.useState(false);
  const [emailCliente, setEmailCliente] = React.useState("");
  const emailClienteTocado = React.useRef(false);
  const [assunto, setAssunto] = React.useState("");
  const [mensagem, setMensagem] = React.useState("");
  const [erroEnd, setErroEnd] = React.useState<string | null>(null);
  // WhatsApp
  const [contatoWa, setContatoWa] = React.useState("");
  const [abriuWa, setAbriuWa] = React.useState(false);
  const [baixou, setBaixou] = React.useState(false);
  /* I-c: a conferência do PDF que o REP BAIXOU (o rodapé do arquivo): é ela que o registro do WhatsApp leva */
  const [pdfBaixado, setPdfBaixado] = React.useState<{ conferencia: string | null } | null>(null);
  const [obsWa, setObsWa] = React.useState("");
  const [confOutro, setConfOutro] = React.useState<string | null>(null);
  // outro meio
  const [canal, setCanal] = React.useState<CanalTransmissao>("portal_industria");
  const [obs, setObs] = React.useState("");
  const [msgOutro, setMsgOutro] = React.useState("");

  const carregar = React.useCallback(async () => {
    setPasso((p) => (p === "pronto" ? p : "carregando"));
    setRelendo(true);
    try {
      const d = await lerDocumento(alvo.pedido, alvo.industria);
      setDoc(d);
      setMarcados((m) => {
        const novo: Record<string, boolean> = {};
        for (const e of d.envio.destinatarios.industria) novo[e] = m[e] ?? true;
        for (const c of d.envio.destinatarios.contatos_email) novo[c.email] = m[c.email] ?? false;
        return novo;
      });
      const rec = reconciliarTexto({
        editou: editou.current,
        atual: textoAtual.current,
        novo: d.envio.email,
        confAnterior: docAnterior.current,
        confNova: d.conferencia,
      });
      if (!emailClienteTocado.current) setEmailCliente(d.envio.cliente?.email ?? "");
      docAnterior.current = d.conferencia;
      textoAtual.current = rec.texto;
      setAssunto(rec.texto.assunto);
      setMensagem(rec.texto.mensagem);
      setTextoPendente(rec.pendente);
      setPasso("pronto");
    } catch (e) {
      setFalha(normalizarErro(e).mensagem);
      setPasso("falha");
    } finally {
      setRelendo(false);
    }
  }, [alvo.pedido, alvo.industria]);

  React.useEffect(() => {
    void carregar();
  }, [carregar]);
  React.useEffect(() => {
    raiz.current?.focus();
  }, []);

  const enderecosExtras = React.useMemo(() => separarEnderecos(extra), [extra]);
  const para = React.useMemo(
    () => [...Object.keys(marcados).filter((k) => marcados[k]), ...enderecosExtras],
    [marcados, enderecosExtras],
  );
  const enderecoCopia = emailCliente.trim().toLowerCase();
  const erroCopia = !copiaCliente
    ? null
    : enderecoCopia === ""
      ? "Informe o e-mail do cliente para a cópia, ou desligue a opção."
      : conferirEnderecos([enderecoCopia]) ||
        (separarEnderecos(enderecoCopia).length > 1 ? "Informe um só e-mail para a cópia." : null);
  const habBase = doc ? habilitacaoDoEmail(doc, para) : { ok: false, motivo: "" };
  const habEmail = habBase.ok && erroCopia ? { ok: false, motivo: erroCopia } : habBase;

  const comGuarda = async (fn: () => Promise<void>) => {
    if (guarda.current) return;
    guarda.current = true;
    setEmVoo(true);
    try {
      await fn();
    } finally {
      guarda.current = false;
      setEmVoo(false);
    }
  };

  const mostrarErro = (e: ErroPedidoApi) => {
    setDesfecho(lerErroDoEnvio(e));
    if (e.status === 409) void carregar();
  };

  const aplicar = (r: ResultadoDoEnvio) => {
    const d = lerDesfecho(r);
    setDesfecho(d);
    setIncertoId(r.envio.estado === "incerto" ? r.envio.id : null);
    if (d.conferido) intencao.current.renovar();
    if (d.releitura) {
      void carregar();
      if (r.envio.estado === "aceito" || r.envio.estado === "registrado") {
        setFeito(true);
        onAlterado();
      }
    }
  };

  const enviarEmail = () =>
    comGuarda(async () => {
      if (!doc) return;
      const erro = conferirEnderecos(para);
      setErroEnd(erro);
      if (erro) return;
      const corpo = {
        para,
        copia_para_mim: copiaParaMim,
        assunto,
        mensagem,
        conferencia: doc.conferencia,
        ...(copiaCliente ? { copia_cliente: true, copia_cliente_para: enderecoCopia } : {}),
      };
      setDesfecho(null);
      try {
        aplicar(
          await enviarPorEmail(
            alvo.pedido,
            alvo.industria,
            doc.versao,
            corpo,
            intencao.current.chaveDe(corpo),
          ),
        );
      } catch (e) {
        mostrarErro(normalizarErro(e));
      }
    });

  const registrar = (
    c: CanalTransmissao,
    destinatarios: string[],
    observacao: string,
    conferenciaInformada?: string | null,
  ) =>
    comGuarda(async () => {
      if (!doc) return;
      setDesfecho(null);
      try {
        aplicar(
          await registrarEnvioPorFora(alvo.pedido, alvo.industria, doc.versao, {
            canal: c,
            destinatarios,
            observacao,
            conferencia: conferenciaInformada ?? doc.conferencia,
          }),
        );
      } catch (e) {
        mostrarErro(normalizarErro(e));
      }
    });

  const confirmarIncerto = (saiu: boolean, confirmoAnterior = false) =>
    comGuarda(async () => {
      if (!incertoId) return;
      try {
        const atual = await lerDocumento(alvo.pedido, alvo.industria); // a versão de AGORA (If-Match)
        const r = await confirmarEnvioIncerto(
          alvo.pedido,
          alvo.industria,
          incertoId,
          atual.versao,
          {
            saiu,
            ...(confirmoAnterior ? { confirmoVersaoAnterior: true } : {}),
          },
        );
        setPedeAnterior(false);
        if (!saiu) {
          setIncertoId(null);
          setDesfecho({
            tom: "regra",
            titulo: "Anotado: o e-mail não saiu",
            texto: "Nada foi registrado como enviado. Você pode ajustar e enviar de novo.",
            releitura: false,
            conferido: true,
            acoes: ["ajustar"],
            avisos: [],
          });
          void carregar();
          return;
        }
        aplicar(r);
      } catch (e) {
        const er = normalizarErro(e);
        if (pedeConfirmacaoDaVersaoAnterior(er)) {
          setPedeAnterior(true);
          setDesfecho({
            tom: "regra",
            titulo: "O documento mudou depois do envio",
            texto: er.mensagem,
            releitura: false,
            conferido: false,
            acoes: [],
            avisos: [],
          });
          return;
        }
        mostrarErro(er);
      }
    });

  const baixarPdf = () =>
    comGuarda(async () => {
      try {
        const pdf = await baixarPdfDoPedido(alvo.pedido, alvo.industria);
        const url = URL.createObjectURL(pdf.blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = pdf.nome;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 60_000);
        setBaixou(true);
        setPdfBaixado({ conferencia: pdf.conferencia });
        setObsWa("");
      } catch (e) {
        if (e instanceof ErroDoPdf) {
          setDesfecho({
            tom: "regra",
            titulo: "Não foi possível baixar o PDF",
            texto: e.message,
            releitura: false,
            conferido: false,
            acoes: ["ajustar"],
            avisos: [],
          });
        } else mostrarErro(normalizarErro(e));
      }
    });

  const abrirWhatsApp = () => {
    if (!doc) return;
    const c = doc.envio.destinatarios.contatos_whatsapp.find((x) => x.celular === contatoWa);
    window.open(c ? c.link : doc.envio.whatsapp.link_sem_numero, "_blank", "noopener");
    setAbriuWa(true);
  };

  const abrirPdf = () =>
    openWindow("pedido-pdf", {
      ctx: { pedido: alvo.pedido, industria: alvo.industria, abrirEm: Date.now() },
    });
  const abrirFicha = () =>
    openWindow("industrias-crud", {
      ctx: { abrirCodigo: String(alvo.industria), abrirEm: Date.now() },
    });

  const acaoDoDesfecho = (a: AcaoDoDesfecho) => {
    switch (a) {
      case "fechar":
        return onFechar();
      case "ajustar":
      case "conferir-pdf":
        setDesfecho(null);
        if (a === "conferir-pdf") abrirPdf();
        return;
      case "parametros":
        return openWindow("parametros");
      case "outro-caminho":
        setDesfecho(null);
        return;
      case "confirmar-saiu":
        return void confirmarIncerto(true);
      case "nao-saiu":
        return void confirmarIncerto(false);
    }
  };
  const rotuloDaAcao: Record<AcaoDoDesfecho, string> = {
    fechar: "Fechar",
    ajustar: "Ajustar e tentar de novo",
    "confirmar-saiu": "Confirmei: saiu",
    "nao-saiu": "Não saiu: enviar de novo",
    parametros: "Abrir Parâmetros",
    "conferir-pdf": "Conferir o PDF",
    "outro-caminho": "Usar outro caminho",
  };

  const prenderFoco = (e: React.KeyboardEvent) => {
    const lista = [...(raiz.current?.querySelectorAll<HTMLElement>(FOCAVEIS) ?? [])];
    const proximo = proximoFocoPreso(
      lista.length,
      lista.indexOf(document.activeElement as HTMLElement),
      e.shiftKey,
    );
    e.preventDefault();
    if (proximo < 0) raiz.current?.focus();
    else lista[proximo]?.focus();
  };

  const e = doc?.envio;
  const semEmailInd = comEmail && !!e && e.destinatarios.industria.length === 0;
  const outrosAvisos = (doc?.avisos ?? []).filter((a) => a.codigo !== "INDUSTRIA_SEM_EMAIL");
  const obsObrigatoria = canal === "outro";
  const waDivergente =
    !!doc &&
    !!pdfBaixado?.conferencia &&
    exigeObservacaoDeConferencia(pdfBaixado.conferencia, doc.conferencia);

  return (
    <div
      className="pv1-modal"
      role="dialog"
      aria-modal="true"
      aria-label={`Enviar o pedido ${alvo.pedido} à indústria`}
      data-testid="ped-env-dialogo"
    >
      <div
        ref={raiz}
        tabIndex={-1}
        onKeyDown={(ev) => {
          if (ev.key === "Escape" && !emVoo) {
            ev.stopPropagation();
            onFechar();
          } else if (ev.key === "Tab") prenderFoco(ev);
        }}
        style={{ outline: "none" }}
      >
        <FinCard className="pv1-modal__cartao pv1-env">
          <header className="pv1-env__cab">
            <div>
              <FinRotulo>
                Pedido {alvo.pedido} · {alvo.cliente}
              </FinRotulo>
              <h2 className="pv1-modal__titulo">Enviar à indústria {alvo.industriaNome}</h2>
            </div>
            <button
              type="button"
              className="fin-btn"
              onClick={onFechar}
              disabled={emVoo}
              aria-label="Fechar"
              data-testid="ped-env-fechar"
            >
              <X size={15} aria-hidden /> Fechar
            </button>
          </header>

          {passo === "carregando" && <p className="pv1-mute">Conferindo o pedido gravado…</p>}
          {passo === "falha" && (
            <p className="pv1-modal__erro" role="alert" data-testid="ped-env-falha">
              {falha}
            </p>
          )}

          {doc && e && (
            <>
              <div className="pv1-env__doc" data-testid="ped-env-doc">
                <FileText size={16} aria-hidden />
                <span>
                  Documento gerado do pedido gravado em <b>{doc.gerado_em}</b> · formato{" "}
                  <b>{doc.formato.nome}</b> · conferência{" "}
                  <b className="pv1-mono" data-testid="ped-env-conferencia">
                    {doc.conferencia}
                  </b>
                </span>
                <button
                  type="button"
                  className="fin-btn"
                  onClick={abrirPdf}
                  data-testid="ped-env-abrir-pdf"
                >
                  Abrir PDF
                </button>
              </div>

              {semEmailInd && (
                <div
                  className="pv1-env__aviso pv1-env__aviso--ambar"
                  role="status"
                  data-testid="ped-env-sem-email"
                >
                  <AlertTriangle size={15} aria-hidden />
                  <span>
                    A indústria <b>{e.industria_nome}</b> não tem e-mail no cadastro.
                  </span>
                  <button
                    type="button"
                    className="fin-btn"
                    onClick={abrirFicha}
                    data-testid="ped-env-completar"
                  >
                    Completar o cadastro
                  </button>
                  {e.destinatarios.contatos_email.length > 0 && (
                    <span className="pv1-mute">Ou use um contato da indústria, abaixo.</span>
                  )}
                  <button
                    type="button"
                    className="fin-btn"
                    onClick={() => void carregar()}
                    disabled={emVoo}
                    data-testid="ped-env-reconferir"
                  >
                    Já completei, conferir de novo
                  </button>
                </div>
              )}
              {outrosAvisos.length > 0 && (
                <div
                  className="pv1-env__aviso pv1-env__aviso--ambar pv1-env__aviso--lista"
                  role="status"
                  data-testid="ped-env-avisos"
                >
                  {outrosAvisos.map((a, i) => (
                    <span
                      key={`${a.codigo}-${i}`}
                      className="pv1-env__aviso-linha"
                      data-testid={`ped-env-aviso-${a.codigo}`}
                    >
                      <AlertTriangle size={14} aria-hidden /> {a.mensagem}
                    </span>
                  ))}
                </div>
              )}

              {desfecho && (
                <div
                  className={`pv1-env__desfecho pv1-env__desfecho--${desfecho.tom}${desfecho.tom === "erro" ? " pv1-modal__erro" : ""}`}
                  role="alert"
                  data-testid="ped-env-desfecho"
                  data-tom={desfecho.tom}
                >
                  <div className="pv1-env__desfecho-tit">
                    {desfecho.tom === "ok" ? (
                      <CheckCircle2 size={16} aria-hidden />
                    ) : (
                      <AlertTriangle size={16} aria-hidden />
                    )}
                    <b>{desfecho.titulo}</b>
                  </div>
                  <p>{desfecho.texto}</p>
                  {desfecho.copia && (
                    <p data-testid="ped-env-desfecho-copia" data-tom={desfecho.copia.tom}>
                      {desfecho.copia.texto}
                    </p>
                  )}
                  {desfecho.avisos
                    .filter((a) => !doc.avisos.some((d) => d.codigo === a.codigo))
                    .map((a, i) => (
                      <p
                        key={`${a.codigo}-${i}`}
                        className="pv1-env__desfecho-aviso"
                        data-testid={`ped-env-desfecho-aviso-${a.codigo}`}
                      >
                        {a.mensagem}
                      </p>
                    ))}
                  <div className="pv1-modal__botoes">
                    {pedeAnterior && (
                      <button
                        type="button"
                        className="fin-btn"
                        onClick={() => void confirmarIncerto(true, true)}
                        disabled={emVoo}
                        data-testid="ped-env-confirmar-anterior"
                      >
                        Confirmar mesmo assim
                      </button>
                    )}
                    {desfecho.acoes.map((a) => (
                      <button
                        key={a}
                        type="button"
                        className={`fin-btn${a === "fechar" || a === "confirmar-saiu" ? " fin-btn--cheio" : ""}`}
                        onClick={() => acaoDoDesfecho(a)}
                        disabled={emVoo}
                        data-testid={`ped-env-acao-${a}`}
                      >
                        {rotuloDaAcao[a]}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div
                className="pv1-env__cartoes"
                data-cards={
                  !feito && !e.historico_indisponivel && !(desfecho && desfecho.tom === "incerto")
                    ? "1"
                    : "0"
                }
              >
                {!feito &&
                  !e.historico_indisponivel &&
                  !(desfecho && desfecho.tom === "incerto") && (
                    <>
                      {/* ── Por e-mail ── */}
                      {comEmail && (
                        <section
                          className="pv1-env__cartao"
                          aria-label="Por e-mail"
                          data-testid="ped-env-email"
                        >
                          <h3>
                            <Mail size={15} aria-hidden /> Por e-mail
                          </h3>
                          <p className="pv1-mute">
                            O sistema envia e anota. O pedido fica travado para edição.
                          </p>
                          <p className="pv1-env__de" data-testid="ped-env-de">
                            Sai de: <b>{e.remetente.endereco ?? "—"}</b>
                            {!e.remetente.configurado && (
                              <button
                                type="button"
                                className="pv1-env__link"
                                onClick={() => openWindow("parametros")}
                              >
                                Parâmetros
                              </button>
                            )}
                          </p>
                          <div className="pv1-env__para" data-testid="ped-env-para">
                            {Object.keys(marcados).map((m) => (
                              <label key={m} className="pv1-env__chk">
                                <input
                                  type="checkbox"
                                  checked={!!marcados[m]}
                                  onChange={(ev) =>
                                    setMarcados((x) => ({ ...x, [m]: ev.target.checked }))
                                  }
                                />
                                <span>
                                  {m}
                                  {e.destinatarios.contatos_email.find((c) => c.email === m)?.nome
                                    ? ` (${e.destinatarios.contatos_email.find((c) => c.email === m)?.nome})`
                                    : ""}
                                </span>
                              </label>
                            ))}
                          </div>
                          <label className="pv1-modal__campo">
                            <span>Outro e-mail (só para este envio)</span>
                            <input
                              value={extra}
                              onChange={(ev) => setExtra(ev.target.value)}
                              placeholder="nome@industria.com.br"
                              data-testid="ped-env-extra"
                            />
                          </label>
                          {erroEnd && (
                            <p
                              className="pv1-env__erro"
                              role="alert"
                              data-testid="ped-env-erro-end"
                            >
                              {erroEnd}
                            </p>
                          )}
                          <label className="pv1-env__chk">
                            <input
                              type="checkbox"
                              checked={copiaParaMim}
                              onChange={(ev) => setCopiaParaMim(ev.target.checked)}
                            />
                            <span>Cópia para mim (Cco)</span>
                          </label>
                          <label
                            className="pv1-env__chk"
                            title="Outro e-mail, só depois de a indústria aceitar o pedido"
                          >
                            <input
                              type="checkbox"
                              checked={copiaCliente}
                              onChange={(ev) => setCopiaCliente(ev.target.checked)}
                              data-testid="ped-env-copia-cliente"
                            />
                            <span>Enviar cópia ao cliente</span>
                          </label>
                          {copiaCliente && (
                            <label className="pv1-modal__campo">
                              <span>
                                E-mail do cliente{e.cliente?.nome ? ` (${e.cliente.nome})` : ""} —
                                só para este envio
                              </span>
                              <input
                                value={emailCliente}
                                onChange={(ev) => {
                                  emailClienteTocado.current = true;
                                  setEmailCliente(ev.target.value);
                                }}
                                placeholder="compras@cliente.com.br"
                                inputMode="email"
                                data-testid="ped-env-copia-cliente-email"
                              />
                            </label>
                          )}
                          <label className="pv1-modal__campo">
                            <span>Assunto</span>
                            <input
                              value={assunto}
                              onChange={(ev) => {
                                editou.current = true;
                                textoAtual.current = {
                                  ...textoAtual.current,
                                  assunto: ev.target.value,
                                };
                                setAssunto(ev.target.value);
                              }}
                              maxLength={200}
                              data-testid="ped-env-assunto"
                            />
                          </label>
                          <label className="pv1-modal__campo">
                            <span>Mensagem</span>
                            <textarea
                              className="pv1-env__texto"
                              value={mensagem}
                              onChange={(ev) => {
                                editou.current = true;
                                textoAtual.current = {
                                  ...textoAtual.current,
                                  mensagem: ev.target.value,
                                };
                                setMensagem(ev.target.value);
                              }}
                              rows={2}
                              data-testid="ped-env-mensagem"
                            />
                          </label>
                          {textoPendente && (
                            <div
                              className="pv1-env__aviso pv1-env__aviso--ambar"
                              role="alert"
                              data-testid="ped-env-texto-pendente"
                            >
                              <AlertTriangle size={15} aria-hidden />
                              <span>
                                O pedido mudou e o texto do e-mail que você editou ficou
                                desatualizado (número, total, conferência).
                              </span>
                              <button
                                type="button"
                                className="fin-btn"
                                data-testid="ped-env-usar-texto"
                                onClick={() => {
                                  editou.current = false;
                                  textoAtual.current = textoPendente;
                                  setAssunto(textoPendente.assunto);
                                  setMensagem(textoPendente.mensagem);
                                  setTextoPendente(null);
                                  setTextoMantido(false);
                                }}
                              >
                                Usar o texto atualizado
                              </button>
                              <button
                                type="button"
                                className="fin-btn"
                                data-testid="ped-env-manter-texto"
                                onClick={() => {
                                  setTextoPendente(null);
                                  setTextoMantido(true);
                                }}
                              >
                                Manter o meu texto
                              </button>
                            </div>
                          )}
                          {textoMantido && !textoPendente && (
                            <p
                              className="pv1-env__erro"
                              role="status"
                              data-testid="ped-env-texto-mantido"
                            >
                              O texto mantido cita o total e a conferência anteriores ao PDF
                              anexado.
                            </p>
                          )}
                          {!habEmail.ok && habEmail.motivo && (
                            <p className="pv1-mute" data-testid="ped-env-motivo-email">
                              {habEmail.motivo}
                            </p>
                          )}
                          <button
                            type="button"
                            className="fin-btn fin-btn--cheio"
                            onClick={() => void enviarEmail()}
                            disabled={!habEmail.ok || emVoo || textoPendente !== null}
                            data-testid="ped-env-enviar-email"
                          >
                            <Send size={14} aria-hidden />{" "}
                            {emVoo ? "Enviando…" : "Enviar por e-mail"}
                          </button>
                        </section>
                      )}

                      {/* ── Por WhatsApp ── */}
                      <section
                        className="pv1-env__cartao"
                        aria-label="Por WhatsApp"
                        data-testid="ped-env-whatsapp"
                      >
                        <h3>
                          <MessageCircle size={15} aria-hidden /> Por WhatsApp
                        </h3>
                        <p className="pv1-mute">
                          Você envia pelo seu WhatsApp; o sistema anota quando você confirmar.
                        </p>
                        <label className="pv1-modal__campo">
                          <span>Contato da indústria</span>
                          <select
                            value={contatoWa}
                            onChange={(ev) => setContatoWa(ev.target.value)}
                            data-testid="ped-env-contato-wa"
                          >
                            <option value="">Escolher no WhatsApp</option>
                            {e.destinatarios.contatos_whatsapp.map((c) => (
                              <option key={c.celular} value={c.celular}>
                                {c.nome} · {c.celular}
                              </option>
                            ))}
                          </select>
                        </label>
                        <ol className="pv1-env__passos">
                          <li>
                            <button
                              type="button"
                              className="fin-btn"
                              onClick={() => void baixarPdf()}
                              disabled={emVoo}
                              data-testid="ped-env-baixar-pdf"
                            >
                              1. Baixar o PDF
                            </button>
                          </li>
                          <li>
                            <button
                              type="button"
                              className="fin-btn"
                              onClick={abrirWhatsApp}
                              data-testid="ped-env-abrir-wa"
                            >
                              2. Abrir o WhatsApp
                            </button>
                            <span className="pv1-mute"> com o texto pronto; anexe o PDF lá.</span>
                          </li>
                        </ol>
                        {abriuWa && (
                          <div className="pv1-env__confirma" data-testid="ped-env-wa-pergunta">
                            <b>Você enviou o pedido pelo WhatsApp?</b>
                            {waDivergente && (
                              <label
                                className="pv1-modal__campo"
                                data-testid="ped-env-wa-divergente"
                              >
                                <span>
                                  O PDF que você baixou (conferência {pdfBaixado?.conferencia}) não
                                  é o do pedido de agora ({doc.conferencia}). Explique:
                                </span>
                                <input
                                  value={obsWa}
                                  onChange={(ev) => setObsWa(ev.target.value)}
                                  maxLength={500}
                                  data-testid="ped-env-wa-obs"
                                />
                              </label>
                            )}
                            <div className="pv1-modal__botoes">
                              <button
                                type="button"
                                className="fin-btn"
                                onClick={() => setAbriuWa(false)}
                                data-testid="ped-env-wa-ainda-nao"
                              >
                                Ainda não
                              </button>
                              <button
                                type="button"
                                className="fin-btn fin-btn--cheio"
                                disabled={emVoo || (waDivergente && !obsWa.trim())}
                                onClick={() => {
                                  const c = e.destinatarios.contatos_whatsapp.find(
                                    (x) => x.celular === contatoWa,
                                  );
                                  void registrar(
                                    "whatsapp",
                                    c ? [`${c.nome} ${c.celular}`.trim()] : [],
                                    waDivergente
                                      ? obsWa.trim()
                                      : baixou
                                        ? ""
                                        : "PDF não baixado por aqui",
                                    pdfBaixado?.conferencia ?? null,
                                  );
                                }}
                                data-testid="ped-env-wa-sim"
                              >
                                Sim, registrar envio
                              </button>
                            </div>
                          </div>
                        )}
                      </section>

                      {/* ── Outro meio ── */}
                      <section
                        className="pv1-env__cartao"
                        aria-label="Outro meio"
                        data-testid="ped-env-outro"
                      >
                        <h3>
                          <Send size={15} aria-hidden /> Outro meio
                        </h3>
                        <p className="pv1-mute">
                          Portal, arquivo, telefone ou e-mail por fora: só anotar.
                        </p>
                        <p className="pv1-env__de">
                          Conteúdo atual: conferência <b className="pv1-mono">{doc.conferencia}</b>.
                          Confira que o que você mandou tem o mesmo código.
                        </p>
                        <label className="pv1-modal__campo">
                          <span>Como você enviou</span>
                          <select
                            value={canal}
                            onChange={(ev) => setCanal(ev.target.value as CanalTransmissao)}
                            data-testid="ped-env-canal"
                          >
                            {CANAIS_DO_OUTRO_MEIO.map((c) => (
                              <option key={c} value={c}>
                                {ROTULO_OUTRO[c]}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label className="pv1-modal__campo">
                          <span>
                            Observação
                            {obsObrigatoria ? " (obrigatória para «Outro»)" : " (opcional)"}
                          </span>
                          <input
                            value={obs}
                            onChange={(ev) => setObs(ev.target.value)}
                            maxLength={500}
                            data-testid="ped-env-obs"
                          />
                        </label>
                        <label className="pv1-modal__campo">
                          <span>Conferência do que você mandou</span>
                          <input
                            value={confOutro ?? doc.conferencia}
                            onChange={(ev) => setConfOutro(ev.target.value.toUpperCase())}
                            maxLength={8}
                            className="pv1-mono"
                            data-testid="ped-env-conf-outro"
                          />
                        </label>
                        {msgOutro && (
                          <p className="pv1-env__erro" role="alert">
                            {msgOutro}
                          </p>
                        )}
                        <button
                          type="button"
                          className="fin-btn fin-btn--cheio"
                          disabled={emVoo}
                          onClick={() => {
                            const informada = (confOutro ?? doc.conferencia).trim().toUpperCase();
                            if (!/^[0-9A-F]{8}$/.test(informada)) {
                              setMsgOutro(
                                "A conferência tem 8 letras/dígitos (está no rodapé do PDF).",
                              );
                              return;
                            }
                            if (obsObrigatoria && !obs.trim()) {
                              setMsgOutro("Descreva como enviou.");
                              return;
                            }
                            if (
                              exigeObservacaoDeConferencia(informada, doc.conferencia) &&
                              !obs.trim()
                            ) {
                              setMsgOutro(
                                `A conferência que você informou (${informada}) não é a do pedido de agora (${doc.conferencia}): explique na observação.`,
                              );
                              return;
                            }
                            setMsgOutro("");
                            void registrar(canal, [], obs.trim(), informada);
                          }}
                          data-testid="ped-env-registrar"
                        >
                          Registrar envio
                        </button>
                      </section>
                    </>
                  )}

                <div className="pv1-env__hist" data-testid="ped-env-historico">
                  <h3>Envios deste pedido</h3>
                  {relendo && feito ? (
                    <p className="pv1-mute" data-testid="ped-env-hist-atualizando">
                      Atualizando…
                    </p>
                  ) : e.historico_indisponivel ? (
                    <p
                      className="pv1-env__erro"
                      role="alert"
                      data-testid="ped-env-hist-indisponivel"
                    >
                      Histórico de envios indisponível agora; tente de novo.{" "}
                      <button
                        type="button"
                        className="fin-btn"
                        onClick={() => void carregar()}
                        disabled={emVoo}
                        data-testid="ped-env-tentar-de-novo"
                      >
                        Tentar de novo
                      </button>
                    </p>
                  ) : e.envios.length === 0 ? (
                    <p className="pv1-mute">Sem registro de envio.</p>
                  ) : (
                    <ul>
                      {e.envios.slice(0, ENVIOS_VISIVEIS).map((h, i) => (
                        <li key={`${h.id ?? "m"}-${i}`} data-testid="ped-env-hist-item">
                          <span className="pv1-mono">{h.quando}</span>
                          <span>{h.por}</span>
                          <span>{h.canal}</span>
                          <span className="pv1-mute">{h.para.join(", ") || "—"}</span>
                          {h.nao_conferidos && (
                            <span
                              className="pv1-env__erro"
                              data-testid="ped-env-hist-nao-conferidos"
                            >
                              destinatários não conferidos
                            </span>
                          )}
                          {h.recusados.length > 0 && (
                            <span className="pv1-env__erro" data-testid="ped-env-hist-recusados">
                              recusado: {h.recusados.join(", ")}
                            </span>
                          )}
                          <b>
                            {h.simulado ? "simulado · " : ""}
                            {h.estado}
                          </b>
                          <span className="pv1-mute">
                            {h.conteudo === "igual"
                              ? "conteúdo igual ao atual"
                              : h.conteudo === "diferente"
                                ? "conteúdo diferente do atual"
                                : ""}
                          </span>
                        </li>
                      ))}
                      {e.envios.length > ENVIOS_VISIVEIS && (
                        <li className="pv1-mute" data-testid="ped-env-hist-mais">
                          e mais {e.envios.length - ENVIOS_VISIVEIS}{" "}
                          {e.envios.length - ENVIOS_VISIVEIS === 1 ? "envio" : "envios"}
                        </li>
                      )}
                    </ul>
                  )}
                </div>
              </div>
            </>
          )}
        </FinCard>
      </div>
    </div>
  );
}

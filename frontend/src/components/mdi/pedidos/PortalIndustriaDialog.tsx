import * as React from "react";
import { AlertTriangle, CheckCircle2, Download, Globe, OctagonX } from "lucide-react";
import { FinCard, FinRotulo } from "@/components/mdi/fin/FinKit";
import { normalizarErro, registrarEnvioPorFora } from "@/lib/pedido/api";
import {
  baixarArquivoDoPortal,
  lerInfoDoPortal,
  type InfoDoPortal,
} from "@/lib/pedido/portalIndustria";

/* ============================================================
   PortalIndustriaDialog — «Portais» da lista de pedidos (onda R4, A1). O servidor reconhece o formato da indústria do
   pedido (as 11 marcas do V1), monta o arquivo e diz o que conferir; aqui só se mostra e se baixa. Depois do download, a
   pergunta «Você enviou pelo portal?» registra o envio pelo canal `arquivo_portal` (a rota de envio que já existe; ela só
   grava com a escrita de pedido ligada — se estiver desligada, o texto do servidor diz). Cabe no piso 1366x768.
   ============================================================ */

export interface AlvoDoPortal {
  pedido: string;
  industria: number;
  cliente: string;
}

type Etapa =
  { tipo: "lendo" } | { tipo: "erro"; texto: string } | { tipo: "pronto"; info: InfoDoPortal };

export function PortalIndustriaDialog({
  alvo,
  onFechar,
  onRegistrado,
}: {
  alvo: AlvoDoPortal;
  onFechar: () => void;
  /** o envio foi registrado: a lista e o detalhe se atualizam */
  onRegistrado?: () => void;
}) {
  const [etapa, setEtapa] = React.useState<Etapa>({ tipo: "lendo" });
  const [ocupado, setOcupado] = React.useState(false);
  const [baixado, setBaixado] = React.useState(false);
  const [resultado, setResultado] = React.useState<{ ok: boolean; texto: string } | null>(null);
  const fechar = React.useRef<HTMLButtonElement>(null);

  React.useEffect(() => {
    let vivo = true;
    lerInfoDoPortal(alvo.pedido, alvo.industria)
      .then((info) => vivo && setEtapa({ tipo: "pronto", info }))
      .catch((e) => vivo && setEtapa({ tipo: "erro", texto: normalizarErro(e).mensagem }));
    fechar.current?.focus();
    return () => {
      vivo = false;
    };
  }, [alvo.pedido, alvo.industria]);

  const info = etapa.tipo === "pronto" ? etapa.info : null;

  const baixar = async () => {
    if (!info?.pode_baixar || !info.arquivo) return;
    setOcupado(true);
    setResultado(null);
    try {
      await baixarArquivoDoPortal(alvo.pedido, alvo.industria, info.arquivo);
      setBaixado(true);
    } catch (e) {
      setResultado({ ok: false, texto: (e as Error).message });
    } finally {
      setOcupado(false);
    }
  };

  const registrar = async () => {
    if (!info?.formato || !info.arquivo) return;
    setOcupado(true);
    try {
      await registrarEnvioPorFora(alvo.pedido, alvo.industria, info.versao, {
        canal: "arquivo_portal",
        observacao: `Arquivo ${info.arquivo} baixado do RepOne e enviado pelo portal da ${info.formato.rotulo}.`,
      });
      setResultado({
        ok: true,
        texto: `Envio registrado: arquivo ${info.arquivo} pelo portal da ${info.formato.rotulo}.`,
      });
      setBaixado(false);
      onRegistrado?.();
    } catch (e) {
      setResultado({ ok: false, texto: normalizarErro(e).mensagem });
    } finally {
      setOcupado(false);
    }
  };

  const titulo = info?.formato
    ? `Arquivo para o portal da ${info.formato.rotulo}`
    : "Arquivo para o portal da indústria";

  return (
    <div
      className="pv1-modal"
      role="dialog"
      aria-modal="true"
      aria-label={titulo}
      data-testid="ped-portais-dialogo"
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          onFechar();
        }
      }}
    >
      <FinCard className="pv1-modal__cartao pv1-pti">
        <FinRotulo>
          Pedido {alvo.pedido} · {alvo.cliente}
        </FinRotulo>
        <h2 className="pv1-modal__titulo">
          <Globe size={17} aria-hidden /> {titulo}
        </h2>

        {etapa.tipo === "lendo" && <p className="pv1-modal__texto">Lendo o pedido…</p>}
        {etapa.tipo === "erro" && (
          <p className="pv1-pti__erro" role="alert">
            {etapa.texto}
          </p>
        )}

        {info && (
          <>
            <p className="pv1-modal__texto" data-testid="ped-portais-mensagem">
              {info.mensagem}
            </p>
            {info.formato && info.arquivo && (
              <dl className="pv1-pti__dados">
                <div>
                  <dt>Arquivo</dt>
                  <dd className="pv1-mono" data-testid="ped-portais-arquivo">
                    {info.arquivo}
                  </dd>
                </div>
                <div>
                  <dt>Itens</dt>
                  <dd className="pv1-mono">{info.itens}</dd>
                </div>
              </dl>
            )}
            {info.avisos.length > 0 && (
              <ul className="pv1-pti__avisos" data-testid="ped-portais-avisos">
                {info.avisos.map((a, i) => (
                  <li
                    key={`${a.codigo}-${i}`}
                    className={a.bloqueia ? "pv1-pti__aviso--bloqueia" : undefined}
                    data-bloqueia={a.bloqueia ? "sim" : undefined}
                  >
                    {a.bloqueia ? (
                      <OctagonX size={14} aria-hidden />
                    ) : (
                      <AlertTriangle size={14} aria-hidden />
                    )}
                    <span>{a.mensagem}</span>
                  </li>
                ))}
              </ul>
            )}
            {info.formato && <p className="pv1-pti__nota">{info.formato.conferido_txt}</p>}
          </>
        )}

        {baixado && info?.formato && (
          <div className="pv1-pti__pergunta" data-testid="ped-portais-pergunta">
            <p>Arquivo baixado. Você já subiu este arquivo no portal da {info.formato.rotulo}?</p>
            <div className="pv1-pti__pergunta-botoes">
              <button
                type="button"
                className="fin-btn"
                disabled={ocupado}
                onClick={() => setBaixado(false)}
                data-testid="ped-portais-ainda-nao"
              >
                Ainda não
              </button>
              <button
                type="button"
                className="fin-btn fin-btn--cheio"
                disabled={ocupado}
                onClick={() => void registrar()}
                data-testid="ped-portais-registrar"
              >
                <CheckCircle2 size={14} aria-hidden /> Sim, registrar o envio
              </button>
            </div>
          </div>
        )}

        {resultado && (
          <p
            className={resultado.ok ? "pv1-pti__ok" : "pv1-pti__erro"}
            role={resultado.ok ? "status" : "alert"}
            data-testid="ped-portais-resultado"
          >
            {resultado.texto}
          </p>
        )}

        <div className="pv1-modal__botoes">
          <button
            ref={fechar}
            type="button"
            className="fin-btn"
            onClick={onFechar}
            data-testid="ped-portais-fechar"
          >
            Fechar
          </button>
          {info?.formato && (
            <button
              type="button"
              className="fin-btn fin-btn--cheio"
              disabled={!info.pode_baixar || ocupado}
              title={info.pode_baixar ? `Baixar ${info.arquivo}` : info.mensagem}
              onClick={() => void baixar()}
              data-testid="ped-portais-baixar"
            >
              <Download size={14} aria-hidden /> Baixar arquivo
            </button>
          )}
        </div>
      </FinCard>
    </div>
  );
}

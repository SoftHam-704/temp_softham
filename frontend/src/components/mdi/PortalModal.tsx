import * as React from "react";
import {
  Share2,
  Copy,
  MessageCircle,
  Check,
  RefreshCw,
  Ban,
  Loader2,
  AlertTriangle,
  Clock,
} from "lucide-react";
import {
  gerarPortalLink,
  lerPortalLink,
  linkAbsoluto,
  revogarPortalLink,
  textoWhatsapp,
  type PortalLinkEstado,
} from "@/lib/portalLink";

/* ============================================================
   Portal do Lojista, lado do REP (F4 do war game portal-lojista, D-PL-02).
   O link vale por um tempo, «Gerar novo» troca o anterior (que para de funcionar na hora) e «Revogar» o encerra.
   O servidor guarda só o resumo do link: o endereço aparece UMA vez, logo depois de gerar. Todo texto de estado e de
   validade vem pronto do servidor; esta tela só exibe. Candidata a tool da IRIS executora: gerar_link_portal.
   ============================================================ */

type Confirmando = "gerar" | "revogar" | null;

const BOTAO =
  "inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-md border px-3 text-[13px] font-semibold focus:outline-none focus:ring-2 focus:ring-white/30 disabled:cursor-not-allowed disabled:opacity-40";
const NEUTRO = `${BOTAO} border-white/15 bg-white/[0.04] text-foreground hover:bg-white/[0.08]`;

export function PortalModal({
  clienteId,
  onClose,
  soRevogar = false,
}: {
  clienteId: string;
  onClose: () => void;
  /** Portal desligado neste ambiente: não dá para ver o estado nem gerar, só encerrar o link (ação de segurança). */
  soRevogar?: boolean;
}) {
  const [estado, setEstado] = React.useState<PortalLinkEstado | null>(null);
  const [carregando, setCarregando] = React.useState(!soRevogar);
  const [ocupado, setOcupado] = React.useState(false);
  const [erro, setErro] = React.useState<string | null>(null);
  /* O endereço só existe aqui, na memória, até fechar: o servidor não o guarda. */
  const [gerado, setGerado] = React.useState<{ link: string; aviso: string } | null>(null);
  const [confirmando, setConfirmando] = React.useState<Confirmando>(null);
  const [copiado, setCopiado] = React.useState(false);

  React.useEffect(() => {
    let vivo = true;
    setEstado(null);
    setGerado(null);
    setConfirmando(null);
    setErro(null);
    if (soRevogar) {
      setCarregando(false);
      return;
    }
    setCarregando(true);
    lerPortalLink(clienteId)
      .then((e) => vivo && setEstado(e))
      .catch(() => vivo && setErro("Não foi possível ler o link deste cliente agora."))
      .finally(() => vivo && setCarregando(false));
    return () => {
      vivo = false;
    };
  }, [clienteId, soRevogar]);

  async function gerar() {
    setOcupado(true);
    setErro(null);
    setConfirmando(null);
    try {
      const g = await gerarPortalLink(clienteId);
      setGerado({ link: linkAbsoluto(g.link), aviso: g.texto });
      setEstado(g.estado);
    } catch {
      setErro("Não foi possível gerar o link agora. Tente de novo.");
    } finally {
      setOcupado(false);
    }
  }

  async function revogar() {
    setOcupado(true);
    setErro(null);
    setConfirmando(null);
    try {
      setEstado(await revogarPortalLink(clienteId));
      setGerado(null);
    } catch {
      setErro("Não foi possível revogar o link agora. Tente de novo.");
    } finally {
      setOcupado(false);
    }
  }

  function copiar() {
    if (!gerado) return;
    void navigator.clipboard.writeText(gerado.link);
    setCopiado(true);
    setTimeout(() => setCopiado(false), 2000);
  }

  function whatsapp() {
    if (!gerado) return;
    window.open(`https://wa.me/?text=${encodeURIComponent(textoWhatsapp(gerado.link))}`, "_blank");
  }

  const ativo = estado?.estado === "ativo";
  const semAcesso = estado !== null && estado.estado !== "ativo";

  return (
    <div
      className="fixed inset-0 z-[600] flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Portal do Lojista"
        className="w-full max-w-md rounded-lg border border-white/15 bg-[oklch(0.16_0.02_220)] p-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        data-testid="portal-modal"
      >
        <div className="flex items-center gap-2">
          <Share2 className="h-4 w-4 text-sh-red" aria-hidden />
          <h3 className="text-[15px] font-semibold">Portal do Lojista</h3>
        </div>
        <p className="mt-1.5 text-[12.5px] text-foreground/65">
          Link de acesso do cliente aos pedidos dele. O pedido que ele enviar chega a você para
          conferir antes de virar venda.
        </p>

        {/* Estado do link (texto do servidor) */}
        <div
          className="mt-4 rounded-md border border-white/15 bg-white/[0.04] px-3 py-2.5 text-[13px] text-foreground/90"
          data-testid="portal-estado"
          aria-live="polite"
        >
          {carregando ? (
            <span className="inline-flex items-center gap-2 text-foreground/70">
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Lendo o link…
            </span>
          ) : soRevogar && !estado ? (
            <p data-testid="portal-desligado">
              O portal do lojista está desligado neste ambiente: o cliente não consegue abrir nenhum
              link agora. Se um link deste cliente vazou ou não deve voltar, revogue-o aqui;
              revogado, ele não volta a abrir nem quando o portal for ligado de novo.
            </p>
          ) : estado ? (
            <>
              <p
                className={semAcesso && estado.estado !== "sem_link" ? "text-amber-300" : undefined}
              >
                {estado.texto}
              </p>
              {/* F6 (achado 4): o servidor diz o que mede (último uso, inclusive consultas; pedidos «desde sempre») */}
              {estado.uso_txt && (
                <p className="mt-1 inline-flex items-center gap-1.5 text-[12.5px] text-foreground/65">
                  <Clock className="h-3.5 w-3.5" aria-hidden />
                  {estado.uso_txt}
                </p>
              )}
            </>
          ) : null}
        </div>

        {/* Endereço: aparece só logo depois de gerar */}
        {gerado && (
          <div className="mt-3" data-testid="portal-link-gerado">
            <p className="text-[12.5px] text-foreground/75">{gerado.aviso}</p>
            <div className="mt-2 min-h-11 break-all rounded-md border border-white/15 bg-white/[0.04] px-3 py-2.5 font-mono text-[12px] text-foreground/85">
              {gerado.link}
            </div>
            <p className="mt-1.5 text-[12.5px] text-foreground/65">
              Copie ou envie agora: por segurança o endereço não fica guardado. Para reenviar
              depois, gere um novo.
            </p>
          </div>
        )}

        {erro && (
          <p className="mt-3 text-[12.5px] text-risk" role="alert" data-testid="portal-erro">
            {erro}
          </p>
        )}

        {/* Confirmações (o que acontece com o link antigo) */}
        {confirmando && (
          <div
            className="mt-3 flex items-start gap-2 rounded-md border border-amber-400/40 bg-amber-400/10 px-3 py-2.5 text-[12.5px] text-foreground/90"
            role="alertdialog"
            aria-label="Confirmar"
            data-testid="portal-confirmar"
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" aria-hidden />
            <div className="flex-1">
              <p>
                {confirmando === "gerar"
                  ? "O link anterior para de funcionar na hora. Quem guardou o endereço antigo não consegue mais abrir e vai precisar do novo."
                  : "O cliente não consegue mais abrir este link. Para liberar de novo, gere um novo."}
              </p>
              <div className="mt-2 flex items-center gap-2">
                <button
                  type="button"
                  onClick={confirmando === "gerar" ? gerar : revogar}
                  disabled={ocupado}
                  className={`${BOTAO} border-amber-400/50 bg-amber-400/15 text-amber-200 hover:bg-amber-400/25`}
                  data-testid="portal-confirmar-sim"
                >
                  {confirmando === "gerar" ? "Gerar novo link" : "Revogar link"}
                </button>
                <button type="button" onClick={() => setConfirmando(null)} className={NEUTRO}>
                  Cancelar
                </button>
              </div>
            </div>
          </div>
        )}

        <div className="mt-4 flex flex-wrap items-center justify-end gap-2">
          <button type="button" onClick={onClose} className={NEUTRO}>
            Fechar
          </button>
          {((ativo && !gerado) || (soRevogar && !estado)) && (
            <button
              type="button"
              onClick={() => setConfirmando("revogar")}
              disabled={ocupado || carregando}
              className={`${BOTAO} border-risk/40 bg-risk/10 text-risk hover:bg-risk/20`}
              data-testid="portal-revogar"
            >
              <Ban className="h-4 w-4" aria-hidden /> Revogar
            </button>
          )}
          {gerado && (
            <>
              <button
                type="button"
                onClick={whatsapp}
                className={`${BOTAO} border-iris/40 bg-iris/15 text-iris hover:bg-iris/25`}
                data-testid="portal-whatsapp"
              >
                <MessageCircle className="h-4 w-4" aria-hidden /> WhatsApp
              </button>
              <button
                type="button"
                onClick={copiar}
                className={`${BOTAO} border-transparent bg-sh-red text-white hover:brightness-110`}
                data-testid="portal-copiar"
              >
                {copiado ? (
                  <Check className="h-4 w-4" aria-hidden />
                ) : (
                  <Copy className="h-4 w-4" aria-hidden />
                )}
                {copiado ? "Copiado!" : "Copiar link"}
              </button>
            </>
          )}
          {!gerado && estado && !soRevogar && (
            <button
              type="button"
              onClick={() => (ativo ? setConfirmando("gerar") : void gerar())}
              disabled={ocupado || carregando}
              className={`${BOTAO} border-transparent bg-sh-red text-white hover:brightness-110`}
              data-testid="portal-gerar"
            >
              {ocupado ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
              ) : (
                <RefreshCw className="h-4 w-4" aria-hidden />
              )}
              {ativo ? "Gerar novo link" : "Gerar link"}
            </button>
          )}
          {gerado && (
            <button
              type="button"
              onClick={() => setConfirmando("gerar")}
              disabled={ocupado}
              className={NEUTRO}
              data-testid="portal-gerar-outro"
            >
              <RefreshCw className="h-4 w-4" aria-hidden /> Gerar outro
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

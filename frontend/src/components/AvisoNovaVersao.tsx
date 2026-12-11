import { RefreshCw } from "lucide-react";
import { toast } from "sonner";

/**
 * Mensagem de versão nova (Hamilton, 07/12/2026: «tem que ser uma mensagem» — o selo da statusbar passava batido).
 * Cartão no alto da tela, nas cores do chassi, com âmbar de ALERTA. Fica até o REP decidir e nunca recarrega sozinho
 * (ele pode estar digitando um pedido). O selo da statusbar continua para quem escolheu «Depois».
 */
export function AvisoNovaVersao({ id }: { id: string | number }) {
  return (
    <div
      role="alertdialog"
      aria-labelledby="aviso-versao-titulo"
      aria-describedby="aviso-versao-texto"
      className="w-[440px] max-w-[calc(100vw-2rem)] rounded-xl border border-chassis-border border-l-4 border-l-amber-glow bg-chassis p-4 text-chassis-text shadow-2xl"
    >
      <div className="flex items-start gap-3">
        <RefreshCw size={20} className="mt-0.5 shrink-0 text-amber-glow" aria-hidden />
        <div className="min-w-0">
          <p id="aviso-versao-titulo" className="text-[15px] font-semibold leading-snug">
            Há uma versão nova do RepOne
          </p>
          <p id="aviso-versao-texto" className="mt-1 text-[13px] leading-snug text-chassis-muted">
            A página vai recarregar: salve antes o que estiver digitando e atualize quando puder.
          </p>
        </div>
      </div>
      <div className="mt-4 flex justify-end gap-2">
        <button
          type="button"
          onClick={() => toast.dismiss(id)}
          className="h-9 cursor-pointer rounded-lg px-4 text-[13px] font-medium text-chassis-muted transition-colors hover:bg-chassis-border/60 hover:text-chassis-text"
        >
          Depois
        </button>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="h-9 cursor-pointer rounded-lg bg-amber-glow px-4 text-[13px] font-semibold text-chassis transition-opacity hover:opacity-90"
        >
          Atualizar agora
        </button>
      </div>
    </div>
  );
}

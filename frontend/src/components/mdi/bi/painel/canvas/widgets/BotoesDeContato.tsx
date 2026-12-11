import React from "react";
import { MessageCircle, Phone } from "lucide-react";
import { formatarParaTooltip, linkLigar, linkWhatsApp } from "../../rotinas/contato";

interface Props {
  /** Nome do cliente (vai no aria-label; o número nunca vai ao texto da linha). */
  nome: string;
  /** Telefone normalizado (dígitos com 55) do Ligar; null = sem número válido. */
  ligar: string | null;
  /** Telefone normalizado (dígitos com 55) do WhatsApp; null = sem número válido. */
  whats: string | null;
}

const BASE =
  "flex h-7 w-7 items-center justify-center rounded border border-[var(--bi-line)] transition-colors";
const ATIVO =
  "text-[var(--bi-muted-foreground)] hover:border-[var(--bi-primary)] hover:text-[var(--bi-foreground)]";
const DESLIGADO = "text-[var(--bi-soft-foreground)] opacity-40 cursor-not-allowed";

/** Ícones Ligar (fone1) e WhatsApp (fone3). Sem número válido o botão fica desabilitado, com o motivo no tooltip. */
export const BotoesDeContato: React.FC<Props> = ({ nome, ligar, whats }) => {
  const hrefLigar = linkLigar(ligar);
  const hrefWhats = linkWhatsApp(whats);
  return (
    <>
      {hrefWhats && whats ? (
        <a
          href={hrefWhats}
          target="_blank"
          rel="noopener noreferrer"
          title={`WhatsApp: ${formatarParaTooltip(whats)}`}
          aria-label={`Abrir WhatsApp de ${nome}`}
          className={`${BASE} ${ATIVO}`}
        >
          <MessageCircle size={13} />
        </a>
      ) : (
        <button
          type="button"
          disabled
          title="sem WhatsApp cadastrado"
          aria-label={`WhatsApp de ${nome}: sem WhatsApp cadastrado`}
          className={`${BASE} ${DESLIGADO}`}
        >
          <MessageCircle size={13} />
        </button>
      )}
      {hrefLigar && ligar ? (
        <a
          href={hrefLigar}
          target="_blank"
          rel="noopener noreferrer"
          title={`Ligar: ${formatarParaTooltip(ligar)}`}
          aria-label={`Ligar para ${nome}`}
          className={`${BASE} ${ATIVO}`}
        >
          <Phone size={13} />
        </a>
      ) : (
        <button
          type="button"
          disabled
          title="sem telefone cadastrado"
          aria-label={`Ligar para ${nome}: sem telefone cadastrado`}
          className={`${BASE} ${DESLIGADO}`}
        >
          <Phone size={13} />
        </button>
      )}
    </>
  );
};

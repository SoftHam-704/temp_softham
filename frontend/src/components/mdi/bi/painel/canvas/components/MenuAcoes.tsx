import React, { useEffect, useRef, useState } from "react";
import { ChevronsDown, ExternalLink, MoreVertical, Sparkles } from "lucide-react";
import { T } from "../tokens";

interface Props {
  /** Ausente = o cartão não nasce de um gráfico: a opção fica desligada, com o porquê. */
  onAbrirConstrutor?: () => void;
  onPedirVariacao?: () => void;
  /** "Detalhar por …": cada item abre o gráfico da próxima dimensão da hierarquia (só em gráficos que detalham). */
  detalhes?: Array<{ rotulo: string; onClick: () => void }>;
  /** Quando true, fica escondido até o hover do cartão. */
  discreto?: boolean;
}

/** Menu de ações do cartão: abrir no construtor ou pedir variação. */
export const MenuAcoes: React.FC<Props> = ({
  onPedirVariacao,
  onAbrirConstrutor,
  detalhes,
  discreto,
}) => {
  const [aberto, setAberto] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!aberto) return;
    const fora = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setAberto(false);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setAberto(false);
    document.addEventListener("mousedown", fora);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", fora);
      document.removeEventListener("keydown", esc);
    };
  }, [aberto]);

  return (
    <div ref={ref} className="relative shrink-0" data-exclude-from-export="true">
      <button
        onClick={() => setAberto((m) => !m)}
        className={`hover:bg-[color:var(--bi-line)] flex h-8 w-8 cursor-pointer items-center justify-center rounded-md transition-all focus-visible:opacity-100 ${
          discreto && !aberto ? "opacity-0 group-hover:opacity-100" : ""
        }`}
        style={{ color: aberto ? T.branco : T.textoFraco }}
        title="Ações do cartão"
        aria-label="Ações do cartão"
        aria-expanded={aberto}
      >
        <MoreVertical size={17} />
      </button>

      {aberto && (
        <div
          className="absolute top-9 right-0 z-30 w-[220px] rounded-lg border py-1 shadow-2xl"
          style={{ background: T.cardAtivo, borderColor: T.borda }}
          role="menu"
        >
          {detalhes?.map((d) => (
            <button
              key={d.rotulo}
              role="menuitem"
              onClick={() => {
                setAberto(false);
                d.onClick();
              }}
              className="hover:bg-[color:var(--bi-line)] flex w-full cursor-pointer items-center gap-2 px-3 py-2 text-left text-[13.5px]"
              style={{ color: T.texto }}
            >
              <ChevronsDown size={15} style={{ color: T.textoFraco }} />
              {d.rotulo}
            </button>
          ))}
          <button
            role="menuitem"
            disabled={!onAbrirConstrutor}
            title={onAbrirConstrutor ? undefined : "Este cartão não nasce de um gráfico montável"}
            onClick={() => {
              setAberto(false);
              onAbrirConstrutor?.();
            }}
            className="hover:bg-[color:var(--bi-line)] flex w-full cursor-pointer items-center gap-2 px-3 py-2 text-left text-[13.5px] disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-transparent"
            style={{ color: T.texto }}
          >
            <ExternalLink size={15} style={{ color: T.textoFraco }} />
            Abrir no construtor
          </button>
          <button
            role="menuitem"
            onClick={() => {
              setAberto(false);
              onPedirVariacao?.();
            }}
            className="hover:bg-[color:var(--bi-line)] flex w-full cursor-pointer items-center gap-2 px-3 py-2 text-left text-[13.5px]"
            style={{ color: T.texto }}
          >
            <Sparkles size={15} style={{ color: T.textoFraco }} />
            Pedir variação
          </button>
        </div>
      )}
    </div>
  );
};

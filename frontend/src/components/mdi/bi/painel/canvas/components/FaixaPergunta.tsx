import React, { useEffect, useRef, useState } from "react";
import { ChevronDown, History, Star, X } from "lucide-react";
import { MONO, mix, T, tinta } from "../tokens";
import type { Entrada } from "../mapeamento";

/** Menu "Histórico": as perguntas da sessão; cada uma guarda a sua resposta e reabre sem nova consulta. */
export const HistoricoMenu: React.FC<{
  historico: Entrada[];
  ativaId: number | null;
  onReabrir: (id: number) => void;
  /** Só o ícone e a contagem (barra do topo em janela estreita); o rótulo vai para o tooltip e o leitor de tela. */
  compacto?: boolean;
}> = ({ historico, ativaId, onReabrir, compacto }) => {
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
    <div ref={ref} className="relative">
      <button
        onClick={() => setAberto((a) => !a)}
        aria-expanded={aberto}
        aria-label="Histórico"
        title="Histórico: perguntas desta sessão"
        className="flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 text-[13px] transition-colors"
        style={{
          borderColor: T.borda,
          color: T.texto,
          background: aberto ? T.cardAtivo : "transparent",
        }}
      >
        <History size={14} />
        <span className={compacto ? "hidden @min-[1150px]:inline" : undefined}>Histórico</span>
        {historico.length > 0 && (
          <span className="tabular-nums" style={{ fontFamily: MONO, color: T.terracottaClaro }}>
            {historico.length}
          </span>
        )}
        <ChevronDown size={13} style={{ transform: aberto ? "rotate(180deg)" : undefined }} />
      </button>

      {aberto && (
        <div
          className="absolute top-10 right-0 z-40 max-h-[360px] w-[420px] overflow-y-auto rounded-lg border py-1.5 shadow-2xl"
          style={{ background: T.cardAtivo, borderColor: T.borda }}
          role="menu"
        >
          <div className="px-3 py-1.5 text-[13px] font-semibold" style={{ color: T.textoFraco }}>
            Perguntas desta sessão
          </div>
          {historico.length === 0 && (
            <div className="px-3 py-2 text-[13.5px]" style={{ color: T.textoFraco }}>
              Nenhuma pergunta ainda.
            </div>
          )}
          {historico.map((h) => (
            <button
              key={h.id}
              role="menuitem"
              onClick={() => {
                setAberto(false);
                onReabrir(h.id);
              }}
              className="hover:bg-[color:var(--bi-line)] w-full cursor-pointer px-3 py-2 text-left text-[13.5px] leading-snug"
              style={{ color: h.id === ativaId ? T.terracottaClaro : T.texto }}
              title={h.pergunta}
            >
              {h.pergunta}
              {h.estado === "carregando" && (
                <span className="ml-2 text-[13px]" style={{ color: T.textoFraco }}>
                  (consultando…)
                </span>
              )}
              {h.estado === "erro" && (
                <span className="ml-2 text-[13px]" style={{ color: T.vermelhoClaro }}>
                  (falhou)
                </span>
              )}
            </button>
          ))}
        </div>
      )}
    </div>
  );
};

interface Props {
  pergunta: string;
  historico: Entrada[];
  ativaId: number | null;
  fixada: boolean;
  /** Só dá para fixar a resposta que nasceu de uma especificação (tem gráfico por trás). */
  podeFixar: boolean;
  onFixar: () => void;
  onReabrir: (id: number) => void;
  onLimpar: () => void;
}

/** Faixa "Você perguntou": a pergunta vira o cabeçalho da tela, não um balão de chat. */
export const FaixaPergunta: React.FC<Props> = ({
  pergunta,
  historico,
  ativaId,
  fixada,
  podeFixar,
  onFixar,
  onReabrir,
  onLimpar,
}) => (
  <div
    className="flex h-[46px] shrink-0 items-center gap-3 border-b px-3.5"
    style={{ background: T.painel, borderColor: T.borda }}
    data-area="faixa-pergunta"
  >
    <span
      className="shrink-0 text-[13px] font-bold tracking-[0.06em] uppercase"
      style={{ color: T.terracottaClaro }}
    >
      Você perguntou
    </span>

    <span
      className="truncate text-[15px] font-semibold"
      style={{ color: T.branco }}
      title={pergunta}
    >
      {pergunta}
    </span>

    <div className="ml-auto flex shrink-0 items-center gap-1.5">
      <button
        onClick={onFixar}
        disabled={!podeFixar && !fixada}
        title={
          fixada
            ? 'Tirar de "Meus gráficos"'
            : podeFixar
              ? 'Guardar em "Meus gráficos"'
              : "Esta resposta não tem um gráfico para guardar"
        }
        className="flex h-7 cursor-pointer items-center gap-1.5 rounded-md border px-2.5 text-[13px] transition-colors disabled:cursor-not-allowed disabled:opacity-50"
        style={{
          borderColor: fixada ? mix(T.ambarClaro, 53) : T.borda,
          background: fixada ? tinta(T.ambarClaro) : "transparent",
          color: fixada ? T.ambarClaro : T.texto,
        }}
      >
        <Star size={14} fill={fixada ? T.ambarClaro : "none"} />
        {fixada ? "Fixada" : "Fixar"}
      </button>

      <HistoricoMenu historico={historico} ativaId={ativaId} onReabrir={onReabrir} />

      <button
        onClick={onLimpar}
        title="Nova pergunta (volta ao canvas vazio)"
        aria-label="Nova pergunta"
        className="hover:bg-[color:var(--bi-line)] flex h-7 w-7 cursor-pointer items-center justify-center rounded-md transition-colors"
        style={{ color: T.textoFraco }}
      >
        <X size={15} />
      </button>
    </div>
  </div>
);

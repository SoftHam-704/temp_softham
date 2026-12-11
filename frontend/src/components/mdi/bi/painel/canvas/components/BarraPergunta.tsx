import React, { useEffect, useId, useRef, useState } from "react";
import { ArrowUp, Loader2, Sparkles } from "lucide-react";
import type { Sugestao } from "../../chart/sugestoes";
import { MONO, mix, T } from "../tokens";

/** Pedido que preenche a barra sem enviar ("Pedir variação"); `n` muda a cada pedido para repetir a mesma frase. */
export interface PedidoDaBarra {
  texto: string;
  n: number;
}

interface Props {
  sugestoes: Sugestao[];
  pedido: PedidoDaBarra;
  /** Há uma resposta em voo: o envio fica parado até ela chegar. */
  ocupado: boolean;
  /** Sem fonte de dados pronta (carregando/erro): não há como perguntar. */
  desligada?: boolean;
  /**
   * "Peça em português" desligado (gancho da F4, atrás de `BI_PECA_EM_PORTUGUES`): o campo não aceita texto livre, mas as
   * sugestões continuam abrindo as análises prontas.
   */
  semTexto?: boolean;
  onPerguntar: (q: string) => void;
  onSugestao: (s: Sugestao) => void;
}

/**
 * Barra fixa de pergunta, sempre no mesmo lugar e a única coisa da linha: é a porta principal do BI, então é maior e tem
 * acento (borda e brilho terracota). As sugestões vivem num popover logo acima do campo, aberto quando ele recebe foco
 * (combobox: setas navegam, Enter escolhe, Esc fecha; o foco nunca sai do campo).
 */
export const BarraPergunta: React.FC<Props> = ({
  sugestoes,
  pedido,
  ocupado,
  desligada,
  semTexto,
  onPerguntar,
  onSugestao,
}) => {
  const [texto, setTexto] = useState("");
  const [foco, setFoco] = useState(false);
  const [aberto, setAberto] = useState(false);
  const [indice, setIndice] = useState(-1);
  const inputRef = useRef<HTMLInputElement>(null);
  const listaId = useId();

  // "Pedir variação" preenche a barra em vez de disparar direto
  useEffect(() => {
    if (pedido.texto) {
      setTexto(pedido.texto);
      inputRef.current?.focus();
    }
  }, [pedido]);

  const mostrar = aberto && foco && !texto.trim() && sugestoes.length > 0 && !desligada;

  const fechar = () => {
    setAberto(false);
    setIndice(-1);
  };

  const enviar = (e?: React.FormEvent) => {
    e?.preventDefault();
    const q = texto.trim();
    if (!q || ocupado || desligada || semTexto) return;
    onPerguntar(q);
    setTexto("");
    fechar();
  };

  const escolher = (s: Sugestao) => {
    if (ocupado) return;
    onSugestao(s);
    setTexto("");
    fechar();
  };

  const aoTeclar = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Escape" && aberto) {
      e.preventDefault();
      fechar();
      return;
    }
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      if (sugestoes.length === 0 || texto.trim()) return;
      e.preventDefault();
      if (!mostrar) {
        setAberto(true);
        return;
      }
      const n = Math.min(sugestoes.length, 6);
      setIndice((i) => (e.key === "ArrowDown" ? (i + 1) % n : i <= 0 ? n - 1 : i - 1));
      return;
    }
    if (e.key === "Enter" && mostrar && indice >= 0) {
      e.preventDefault();
      const s = sugestoes[indice];
      if (s) escolher(s);
    }
  };

  const pode = !!texto.trim() && !ocupado && !desligada && !semTexto;
  const idOpcao = (i: number) => `${listaId}-${i}`;

  return (
    <div
      data-barra-pergunta
      className="relative z-20 flex h-[72px] shrink-0 items-center justify-center gap-3 border-t px-3.5"
      style={{ background: T.painel, borderColor: T.borda }}
    >
      <form onSubmit={enviar} className="relative w-full max-w-[760px] min-w-[260px]">
        {mostrar && (
          <ul
            id={listaId}
            role="listbox"
            aria-label="Sugestões de pergunta"
            data-sugestoes
            className="absolute right-0 bottom-[calc(100%+8px)] left-0 m-0 flex list-none flex-col gap-0.5 rounded-xl border p-1.5 shadow-2xl"
            style={{ background: T.cardAtivo, borderColor: mix(T.terracotta, 40) }}
          >
            {sugestoes.slice(0, 6).map((s, i) => (
              <li
                key={s.rotulo}
                id={idOpcao(i)}
                role="option"
                aria-selected={i === indice}
                aria-disabled={ocupado}
                title={s.rotulo}
                // mousedown não tira o foco do campo: o popover só fecha por escolha, Esc ou blur de verdade
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => escolher(s)}
                onMouseEnter={() => setIndice(i)}
                className="flex h-8 cursor-pointer items-center gap-2 rounded-lg px-2.5 text-[14px] transition-colors motion-reduce:transition-none"
                style={{
                  background: i === indice ? T.card : undefined,
                  color: i === indice ? T.branco : T.texto,
                  opacity: ocupado ? 0.6 : 1,
                }}
              >
                <Sparkles
                  size={14}
                  aria-hidden
                  style={{ color: i === indice ? T.terracottaClaro : T.textoFraco }}
                  className="shrink-0"
                />
                <span className="truncate">{s.rotulo}</span>
              </li>
            ))}
          </ul>
        )}
        <div
          className="flex h-12 items-center gap-3 rounded-2xl border px-3.5 transition-[box-shadow,border-color] duration-200 motion-reduce:transition-none"
          style={{
            background: T.card,
            borderColor: foco ? T.terracottaClaro : mix(T.terracotta, 55),
            // o brilho é efeito decorativo: só com <html data-efeitos="on"> (--bi-glow-foco); o anel de foco é sempre
            boxShadow: foco
              ? `0 0 0 3px ${mix(T.terracotta, 28)}, var(--bi-glow-foco)`
              : "var(--bi-glow-foco)",
          }}
        >
          <Sparkles
            size={18}
            aria-hidden
            style={{ color: T.terracottaClaro }}
            className="shrink-0"
          />
          <input
            ref={inputRef}
            type="text"
            role="combobox"
            aria-expanded={mostrar}
            aria-controls={mostrar ? listaId : undefined}
            aria-autocomplete="none"
            aria-activedescendant={mostrar && indice >= 0 ? idOpcao(indice) : undefined}
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            onFocus={() => {
              setFoco(true);
              setAberto(true);
            }}
            onClick={() => setAberto(true)}
            onBlur={() => {
              setFoco(false);
              fechar();
            }}
            onKeyDown={aoTeclar}
            placeholder={
              desligada
                ? "Conectando aos dados de vendas…"
                : semTexto
                  ? "A pergunta em português chega em breve. Use as sugestões."
                  : "Pergunte ao BI em português…"
            }
            readOnly={!!semTexto}
            aria-label="Pergunte à IRIS"
            disabled={desligada}
            className="placeholder:text-[color:var(--bi-steel)] min-w-0 flex-1 bg-transparent text-[16px] outline-none"
            style={{ color: T.branco }}
          />
          <button
            type="submit"
            disabled={!pode}
            className="flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-xl px-3.5 text-[14px] font-bold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--bi-cyan)] disabled:cursor-not-allowed motion-reduce:transition-none"
            style={{
              background: pode ? T.terracotta : T.borda,
              color: pode ? "var(--bi-primary-foreground)" : T.textoFraco,
            }}
          >
            {ocupado ? (
              <Loader2 size={15} aria-hidden className="animate-spin motion-reduce:animate-none" />
            ) : (
              <ArrowUp size={15} aria-hidden />
            )}
            {ocupado ? "Pensando" : "Perguntar"}
          </button>
        </div>
      </form>
    </div>
  );
};

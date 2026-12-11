import React, { useEffect, useId, useRef, useState } from "react";
import { ChevronDown, Lightbulb, TriangleAlert } from "lucide-react";

import type { FiltroGlobal } from "../../filtros/tipos";
import type { Narrativa } from "../../rotinas/tipos";
import { seloDaAplicacao } from "../filtros/selo";
import { MONO, T } from "../tokens";
import { motivoDoCartao } from "../metricaDosCartoes";
import { SeloDeMetrica } from "./SeloDeMetrica";

/**
 * FAIXA DE NARRATIVAS (F10): UMA linha de 32 px no topo do conteúdo rolável de cada aba de dados, com até 2 frases e o "+N"
 * que abre o popover com TODAS (origem e filtros de cada uma). Sem frase nenhuma a faixa nem existe. Âmbar só na atenção,
 * nunca vermelho; terracota só no número em destaque; tudo em variáveis do tema (projetor incluso).
 */
const NUMERO = /([+−-]?(?:R\$\s)?\d[\d.,]*(?:%|\sp\.p\.)?)/g;

export const Destaque: React.FC<{ texto: string }> = ({ texto }) => (
  <>
    {texto.split(NUMERO).map((parte, i) =>
      i % 2 === 1 ? (
        <span
          key={i}
          data-destaque=""
          className="tabular-nums"
          style={{ fontFamily: MONO, color: T.terracottaClaro }}
        >
          {parte}
        </span>
      ) : (
        <React.Fragment key={i}>{parte}</React.Fragment>
      ),
    )}
  </>
);

export const IconeDaNarrativa: React.FC<{ gravidade: Narrativa["gravidade"] }> = ({ gravidade }) =>
  gravidade === "atencao" ? (
    <TriangleAlert
      size={14}
      aria-label="Atenção"
      role="img"
      style={{ color: T.ambarClaro, flexShrink: 0 }}
    />
  ) : (
    <Lightbulb
      size={14}
      aria-label="Informação"
      role="img"
      style={{ color: T.textoFraco, flexShrink: 0 }}
    />
  );

interface Props {
  narrativas: Narrativa[] | undefined;
  filtro: FiltroGlobal;
  /** Quantas frases cabem na linha (2; 1 em janela estreita). */
  visiveis?: number;
}

export const FaixaDeNarrativas: React.FC<Props> = ({ narrativas, filtro, visiveis = 2 }) => {
  const [aberto, setAberto] = useState(false);
  const raiz = useRef<HTMLElement>(null);
  const botao = useRef<HTMLButtonElement>(null);
  const painel = useRef<HTMLDivElement>(null);
  const id = useId();
  const total = narrativas?.length ?? 0;

  useEffect(() => {
    if (!aberto) return;
    painel.current?.focus();
    const fora = (e: MouseEvent) => {
      if (!raiz.current?.contains(e.target as Node)) setAberto(false);
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setAberto(false);
      botao.current?.focus();
    };
    document.addEventListener("mousedown", fora);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", fora);
      document.removeEventListener("keydown", esc);
    };
  }, [aberto]);

  useEffect(() => {
    if (total === 0) setAberto(false);
  }, [total]);

  if (!narrativas || total === 0) return null;
  const naLinha = narrativas.slice(0, visiveis);
  const sobra = total - naLinha.length;
  // As frases são sempre em valores: com a chave em peças/pedidos o servidor o declara e a faixa mostra UM selo.
  const seloDaMetrica = motivoDoCartao(narrativas.find((n) => n.metricaMotivo) ?? {});

  return (
    <section
      ref={raiz}
      aria-label="O que você talvez não esteja vendo"
      data-area="narrativas"
      className="relative z-20 flex h-8 items-center gap-3 rounded-lg border px-3"
      style={{ background: T.card, borderColor: T.borda }}
    >
      <ul className="flex min-w-0 flex-1 items-center gap-4">
        {naLinha.map((n) => (
          <li
            key={n.id}
            data-gravidade={n.gravidade}
            title={n.texto}
            className="flex min-w-0 flex-1 items-center gap-1.5 text-[13px] leading-none"
            style={{ color: T.texto }}
          >
            <IconeDaNarrativa gravidade={n.gravidade} />
            <span className="truncate">
              <Destaque texto={n.texto} />
            </span>
          </li>
        ))}
      </ul>
      <SeloDeMetrica selo={seloDaMetrica} />
      <button
        ref={botao}
        type="button"
        onClick={() => setAberto((a) => !a)}
        aria-expanded={aberto}
        aria-haspopup="dialog"
        aria-controls={`${id}-popover`}
        aria-label={
          sobra > 0
            ? `Mais ${sobra} ${sobra === 1 ? "frase" : "frases"}, com origem e filtros`
            : "Origem e filtros das frases"
        }
        title="Origem e filtros de cada frase"
        className="inline-flex h-6 shrink-0 cursor-pointer items-center gap-1 rounded-md px-1.5 text-[13px] font-semibold"
        style={{ color: T.terracottaClaro }}
      >
        {sobra > 0 ? `+${sobra}` : "Origem"}
        <ChevronDown size={13} style={{ transform: aberto ? "rotate(180deg)" : undefined }} />
      </button>

      {aberto && (
        <div
          ref={painel}
          id={`${id}-popover`}
          role="dialog"
          aria-label="Frases, origem e filtros"
          tabIndex={-1}
          className="absolute top-9 right-0 z-30 max-h-[min(320px,50vh)] w-[560px] max-w-[92vw] overflow-y-auto rounded-lg border p-3 shadow-2xl outline-none"
          style={{ background: T.cardAtivo, borderColor: T.borda }}
        >
          <ul className="space-y-3">
            {narrativas.map((n) => {
              const selo = seloDaAplicacao(n.aplicacao, filtro);
              return (
                <li key={n.id} data-gravidade={n.gravidade} className="space-y-0.5">
                  <p
                    className="flex items-start gap-1.5 text-[14px] leading-snug"
                    style={{ color: T.branco }}
                  >
                    <span className="mt-[3px]">
                      <IconeDaNarrativa gravidade={n.gravidade} />
                    </span>
                    <span>
                      <Destaque texto={n.texto} />
                    </span>
                  </p>
                  <p
                    className="pl-5 text-[13px] leading-snug break-words"
                    style={{ color: T.textoFraco }}
                  >
                    {n.origem}
                  </p>
                  <p
                    className="pl-5 text-[13px] leading-snug"
                    style={{ color: T.textoFraco }}
                    title={selo?.dica}
                  >
                    {n.aplicacao.rotuloPeriodo
                      ? `${n.aplicacao.periodo === "janela fixa" ? "Janela" : "Recorte"}: ${n.aplicacao.rotuloPeriodo}`
                      : "Sem período"}
                    {" · "}
                    {selo ? selo.texto : "Sem filtros ativos"}
                  </p>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </section>
  );
};

import React from "react";
import { TriangleAlert } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "../../ui/popover";
import type { LinhaDeAviso } from "../mapeamento";
import { T, mix } from "../tokens";
import { Linha } from "./blocos";

/**
 * O item ⚠ do rodapé da barra lateral (no trilho: só ícone + contador em badge): UM botão no lugar das faixas âmbar empilhadas. Lista cada aviso que muda o número ou o recorte (e,
 * na resposta a uma pergunta, o que o pipeline entendeu e as dúvidas) UMA vez, com o texto inteiro. Sem aviso, não existe.
 */
export const SeloDeAvisos: React.FC<{ linhas: LinhaDeAviso[]; recolhida?: boolean }> = ({
  linhas,
  recolhida,
}) => {
  if (linhas.length === 0) return null;
  const n = linhas.length;
  const rotulo = `${n} ${n === 1 ? "aviso" : "avisos"}`;
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          data-selo-avisos
          aria-label={`${rotulo} que mudam o número ou o recorte`}
          title={`${rotulo}: mudam o número ou o recorte`}
          className={`relative flex h-9 w-full shrink-0 cursor-pointer items-center gap-2 rounded-lg border text-[13px] font-semibold whitespace-nowrap transition-colors hover:bg-[var(--bi-card-active)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--bi-cyan)] motion-reduce:transition-none ${
            recolhida ? "justify-center px-0" : "px-2"
          }`}
          style={{
            background: mix(T.ambarClaro, 10),
            borderColor: mix(T.ambarClaro, 40),
            color: T.ambarClaro,
          }}
        >
          <TriangleAlert size={18} aria-hidden className="shrink-0" />
          {recolhida ? (
            <span
              data-badge-avisos
              aria-hidden
              className="absolute -top-1 -right-1 flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[12px] leading-none font-bold tabular-nums"
              style={{ background: T.ambarClaro, color: "var(--bi-primary-foreground)" }}
            >
              {n}
            </span>
          ) : (
            rotulo
          )}
        </button>
      </PopoverTrigger>
      <PopoverContent
        side="right"
        align="end"
        collisionPadding={8}
        data-area="avisos"
        aria-label="Avisos que mudam o número"
        className="max-h-[min(360px,60vh)] w-[460px] max-w-[92vw] overflow-y-auto border p-3"
        style={{ background: T.cardAtivo, borderColor: T.borda }}
      >
        <ul className="space-y-1.5">
          {linhas.map((l) => (
            <Linha key={`${l.tipo}-${l.texto}`} {...l} />
          ))}
        </ul>
      </PopoverContent>
    </Popover>
  );
};

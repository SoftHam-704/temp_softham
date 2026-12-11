import * as React from "react";
import { barraDoRitmo, faixaUrgencia, frasePorExtenso, type TomDoRitmo } from "@/lib/radarVendas";
import { Dica } from "./Dica";

/* Peças visuais pequenas do Radar de Vendas que a grade e o painel lateral dividem. */

const COR_DA_BARRA: Record<TomDoRitmo, string> = {
  ok: "bg-bi-ok",
  attention: "bg-bi-amber",
  risk: "bg-bi-danger",
  none: "bg-bi-soft/50",
};
const COR_DO_TEXTO: Record<TomDoRitmo, string> = {
  ok: "text-bi-ok",
  attention: "text-bi-amber",
  risk: "text-bi-danger",
  none: "text-bi-muted",
};

/** A barra do ritmo: cheia em 3× o ritmo, com a risca do 1×. Cor = sinal (teal dentro do ritmo, âmbar passou, vermelho 2× ou mais). */
export function BarraDoRitmo({
  dias,
  freq,
  razao,
  grossa,
}: {
  dias: number;
  freq: number | null | undefined;
  /** `razao_ritmo` medida pelo servidor */
  razao: number | null | undefined;
  grossa?: boolean;
}) {
  const b = barraDoRitmo(razao);
  return (
    <div
      role="img"
      aria-label={frasePorExtenso(dias, freq, razao)}
      className={`relative w-full rounded-full bg-bi-active ${grossa ? "h-2" : "h-1.5"}`}
    >
      <div
        className={`h-full rounded-full ${COR_DA_BARRA[b.tom]}`}
        style={{ width: `${Math.round(b.pct * 100)}%` }}
      />
      {b.razao != null && (
        <span
          aria-hidden
          className="absolute -bottom-[2px] -top-[2px] w-px bg-bi-foreground/70"
          style={{ left: `${b.marco * 100}%` }}
        />
      )}
    </div>
  );
}

/** Dias parado + razão do ritmo + barra, para a célula da grade. O balão explica em palavras. */
export function CelulaParado({
  dias,
  freq,
  razao,
}: {
  dias: number;
  freq: number | null | undefined;
  razao: number | null | undefined;
}) {
  const b = barraDoRitmo(razao);
  const critico = faixaUrgencia(dias) === "critico";
  return (
    <Dica texto={frasePorExtenso(dias, freq, razao)} lado="top">
      <div className="flex flex-col justify-center gap-1">
        <div className="flex items-baseline justify-between gap-2 leading-none">
          <span className="inline-flex items-center gap-1.5 font-mono text-[13px] font-semibold tabular-nums text-bi-foreground">
            <span
              className={`h-2 w-2 shrink-0 rounded-full ${critico ? "bg-bi-danger" : "bg-bi-amber"}`}
              aria-label={critico ? "parado há 240 dias ou mais" : "parado de 120 a 239 dias"}
            />
            {dias} dias
          </span>
          <span className={`text-[12px] tabular-nums ${COR_DO_TEXTO[b.tom]}`}>{b.texto}</span>
        </div>
        <BarraDoRitmo dias={dias} freq={freq} razao={razao} />
      </div>
    </Dica>
  );
}

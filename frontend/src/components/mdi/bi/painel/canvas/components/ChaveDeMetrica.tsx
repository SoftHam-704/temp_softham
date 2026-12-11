import React from "react";
import { Boxes, CircleDollarSign, ReceiptText, type LucideIcon } from "lucide-react";
import { MONO, T, mix } from "../tokens";
import { useMetrica } from "../metrica";
import { METRICAS, type Metrica } from "../../rotinas/tipos";

/** O que cada posição diz ao mouse e ao leitor de tela (a palavra curta fica no botão). */
const DICA_DA_METRICA: Record<Metrica, string> = {
  valores: "valores em R$",
  pecas: "peças pedidas (soma das quantidades dos pedidos)",
  pedidos: "quantidade de pedidos",
};
const ROTULO: Record<Metrica, string> = { valores: "Valores", pecas: "Peças", pedidos: "Pedidos" };
const ICONE: Record<Metrica, LucideIcon> = {
  valores: CircleDollarSign,
  pecas: Boxes,
  pedidos: ReceiptText,
};

/**
 * A chave Valores · Peças · Pedidos (D-BI-07): controle segmentado de 3 posições na barra do topo, ao lado do tema. Vale
 * para as 8 abas e fica lembrada (`metrica.ts`). Sem atalho de teclado novo: o foco anda pelas setas dentro do grupo.
 */
export function ChaveDeMetrica() {
  const { metrica, escolher } = useMetrica();
  const mover = (e: React.KeyboardEvent, i: number) => {
    const d =
      e.key === "ArrowRight" || e.key === "ArrowDown"
        ? 1
        : e.key === "ArrowLeft" || e.key === "ArrowUp"
          ? -1
          : 0;
    if (!d) return;
    e.preventDefault();
    const m = METRICAS[(i + d + METRICAS.length) % METRICAS.length]!;
    escolher(m);
    (
      e.currentTarget.parentElement?.querySelector(`[data-metrica="${m}"]`) as HTMLElement | null
    )?.focus();
  };
  return (
    <div
      role="radiogroup"
      aria-label="Métricas"
      title="Métricas"
      data-chave-metrica
      className="flex h-7 shrink-0 items-center rounded-md border p-px"
      style={{ borderColor: T.borda }}
    >
      {METRICAS.map((m, i) => {
        const ligado = metrica === m;
        const Icone = ICONE[m];
        return (
          <button
            key={m}
            type="button"
            role="radio"
            aria-checked={ligado}
            aria-label={`${ROTULO[m]}: ${DICA_DA_METRICA[m]}`}
            title={DICA_DA_METRICA[m]}
            tabIndex={ligado ? 0 : -1}
            data-metrica={m}
            onClick={() => escolher(m)}
            onKeyDown={(e) => mover(e, i)}
            className="flex h-[26px] cursor-pointer items-center gap-1 rounded-[5px] px-2 text-[13px] whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--bi-cyan)] motion-reduce:transition-none"
            style={{
              background: ligado ? mix(T.terracotta, 18) : "transparent",
              color: ligado ? T.terracottaClaro : T.textoFraco,
              fontFamily: MONO,
              fontWeight: ligado ? 600 : 500,
            }}
          >
            <Icone size={13} aria-hidden className="@max-[1399px]:hidden" />
            {ROTULO[m]}
          </button>
        );
      })}
    </div>
  );
}

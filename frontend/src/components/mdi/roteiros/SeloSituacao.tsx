import { ajudaSituacao, rotuloSituacao } from "@/lib/filaRisco";

/**
 * A situação do cliente com as MESMAS palavras da Carteira em risco e da IRIS (`lib/filaRisco.ts`).
 * 🔴 Correção de 04/12/2026: o roteiro mostrava SANGRANDO como «encolhendo» e ENCOLHENDO, ATRASADO e PERDIDO como
 * «em risco» — um cliente parado há mais de 180 dias se lia como ainda em risco.
 * Vermelho = perdido/sangrando; âmbar = atrasado/encolhendo; neutro = fora do risco.
 */
export function SeloSituacao({ estado }: { estado: string }) {
  const grave = estado === "PERDIDO" || estado === "SANGRANDO";
  const alerta = estado === "ATRASADO" || estado === "ENCOLHENDO";
  const cor = grave
    ? "bg-risk/15 text-risk"
    : alerta
      ? "bg-attention/15 text-attention"
      : "bg-white/[0.06] text-foreground/60";
  return (
    <span
      className={`shrink-0 rounded px-1.5 py-px text-[12px] font-semibold ${cor}`}
      title={ajudaSituacao(estado)}
    >
      {rotuloSituacao(estado)}
    </span>
  );
}

import * as React from "react";
import { Info } from "lucide-react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

/* ============================================================
   Dica — o balão de explicação do Radar de Vendas (tema base IRIS: chassi escuro,
   texto ≥ 12px, sem animação além da entrada curta). Aparece ao passar o mouse e
   também por TECLADO quando o gatilho recebe foco (ⓘ). O texto vem de
   `lib/radarDicas.ts`, em português simples.
   Precisa de um <TooltipProvider> acima (a janela do Radar o põe).
   ============================================================ */

const CAIXA =
  "z-[80] max-w-[300px] rounded-md border border-white/15 bg-[oklch(0.2_0.012_250)] px-3 py-2 text-[12.5px] font-normal normal-case leading-snug tracking-normal text-foreground shadow-[0_12px_32px_rgba(0,0,0,0.55)]";

/** Envolve qualquer elemento (que aceite ref) com o balão. Sem tabIndex: o gatilho já é o que o chamador passar. */
export function Dica({
  texto,
  children,
  lado = "top",
}: {
  texto: string;
  children: React.ReactElement;
  lado?: "top" | "bottom" | "left" | "right";
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent side={lado} className={CAIXA}>
        {texto}
      </TooltipContent>
    </Tooltip>
  );
}

/** O ⓘ: pequeno, focável por teclado, com nome acessível. `sobre` diz do que é a explicação. */
export function DicaInfo({
  texto,
  sobre,
  lado = "top",
}: {
  texto: string;
  sobre: string;
  lado?: "top" | "bottom" | "left" | "right";
}) {
  return (
    <Dica texto={texto} lado={lado}>
      <span
        tabIndex={0}
        role="img"
        aria-label={`Explicação: ${sobre}. ${texto}`}
        data-dica
        className="inline-flex shrink-0 cursor-help items-center rounded-sm align-middle text-foreground/55 outline-none hover:text-foreground focus-visible:text-foreground focus-visible:ring-1 focus-visible:ring-iris/70"
      >
        <Info className="h-3.5 w-3.5" aria-hidden />
      </span>
    </Dica>
  );
}

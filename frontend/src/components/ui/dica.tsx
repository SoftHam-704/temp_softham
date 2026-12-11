/**
 * Dica — tooltip da casa para ajudar a LER uma tela (texto curto, em português do dia a dia).
 *
 * Sobre o `Tooltip` do shadcn (Radix): abre ao passar o mouse OU ao focar pelo teclado, fecha com Esc. Diferenças
 * deliberadas do padrão: aparece rápido (o REP não espera), tem fundo escuro com borda (legível sobre qualquer janela)
 * e `z-index` ACIMA das janelas do MDI (o z-index delas só cresce a cada foco e passaria o do tooltip padrão).
 * Precisa de um `TooltipProvider` acima na árvore (a janela que usa Dica o põe na raiz).
 */
import * as React from "react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

export function Dica({
  texto,
  children,
  lado = "top",
}: {
  texto: React.ReactNode;
  /** Um único elemento (recebe o foco/hover). */
  children: React.ReactElement;
  lado?: "top" | "bottom" | "left" | "right";
}) {
  return (
    <Tooltip delayDuration={120} disableHoverableContent>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent
        side={lado}
        collisionPadding={12}
        className="z-[100000] max-w-[320px] rounded-md border border-hair bg-[oklch(0.24_0.012_250)] px-3 py-2 text-[12.5px] leading-snug text-foreground shadow-lg"
      >
        {texto}
      </TooltipContent>
    </Tooltip>
  );
}

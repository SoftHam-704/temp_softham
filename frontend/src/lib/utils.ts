import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/** Checa a preferência de movimento reduzido do SO/navegador — helper
    canônico (2ª ocorrência no app; a 1ª segue local em CaptureSheet.tsx
    por não fazer parte desta rodada). Usar aqui em diante nos novos
    efeitos com JS (mouse-tracking, glow etc.) — CSS puro já tem o
    @media global em styles.css. */
export function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

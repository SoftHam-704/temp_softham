import { Loader2 } from "lucide-react";

/** Enquanto o pacote do painel do BI desce (primeira abertura). */
export function BiPainelCarregando() {
  return (
    <div className="flex h-full w-full items-center justify-center gap-2 text-[13px] text-muted-foreground">
      <Loader2 size={16} aria-hidden className="animate-spin" />
      Abrindo o BI…
    </div>
  );
}

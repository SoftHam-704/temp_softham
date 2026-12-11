import { Monitor } from "lucide-react";
import { MONO, T } from "../tokens";
import { useTema } from "../tema";

/** Liga/desliga o tema de alto contraste para projetor. */
export function InterruptorTema() {
  const { tema, alternar } = useTema();
  const ligado = tema === "projetor";
  return (
    <button
      type="button"
      onClick={alternar}
      aria-label="Tema para projetor"
      aria-pressed={ligado}
      title="Tema para projetor (alto contraste)"
      data-tema-interruptor
      className="flex h-7 w-7 items-center justify-center rounded-md border"
      style={{
        borderColor: ligado ? T.terracotta : T.borda,
        color: ligado ? T.terracotta : T.textoFraco,
        fontFamily: MONO,
      }}
    >
      <Monitor size={14} aria-hidden />
    </button>
  );
}

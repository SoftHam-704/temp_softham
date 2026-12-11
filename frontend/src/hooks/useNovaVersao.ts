import { useEffect, useState } from "react";
import { haVersaoNova, lerVersaoPublicada } from "@/lib/versao";

const A_CADA_MS = 10 * 60 * 1000;

/** Pergunta ao servidor qual versão está no ar: ao abrir, ao voltar para a aba e a cada 10 min. Falha de rede = silêncio. */
export function useNovaVersao(): boolean {
  const [nova, setNova] = useState(false);
  useEffect(() => {
    let vivo = true;
    const conferir = async () => {
      try {
        const r = await fetch(`/api/health?t=${Date.now()}`, { cache: "no-store" });
        if (!r.ok) return;
        const publicada = lerVersaoPublicada(await r.json());
        if (vivo) setNova(haVersaoNova(publicada));
      } catch {
        /* sem rede ou resposta que não é JSON: não sabemos, não avisamos */
      }
    };
    void conferir();
    const t = setInterval(conferir, A_CADA_MS);
    const aoVoltar = () => {
      if (document.visibilityState === "visible") void conferir();
    };
    document.addEventListener("visibilitychange", aoVoltar);
    return () => {
      vivo = false;
      clearInterval(t);
      document.removeEventListener("visibilitychange", aoVoltar);
    };
  }, []);
  return nova;
}

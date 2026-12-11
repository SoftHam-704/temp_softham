import { useEffect, useSyncExternalStore } from "react";

/** Tema de ALTO CONTRASTE para projetor (F11). Os valores vivem em `bi-painel.css`, no bloco `.bi-raiz[data-tema="projetor"]`. */
export type Tema = "padrao" | "projetor";

export const CHAVE_TEMA = "repone:bi:tema";

/** Preferência salva; `null` se não há, se o valor é estranho ou se o storage está indisponível. */
export function lerTemaSalvo(): Tema | null {
  try {
    const v = window.localStorage.getItem(CHAVE_TEMA);
    return v === "projetor" || v === "padrao" ? v : null;
  } catch {
    return null;
  }
}

function gravarTema(t: Tema) {
  try {
    window.localStorage.setItem(CHAVE_TEMA, t);
  } catch {
    /* sem storage a página renderiza igual; só não lembra a escolha */
  }
}

/** Sem preferência salva, quem pede mais contraste ao sistema operacional já começa no projetor. */
export function temaInicial(): Tema {
  if (typeof window === "undefined") return "padrao";
  const salvo = lerTemaSalvo();
  if (salvo) return salvo;
  try {
    return window.matchMedia?.("(prefers-contrast: more)").matches ? "projetor" : "padrao";
  } catch {
    return "padrao";
  }
}

/** O atributo vai em todo `.bi-raiz` (a janela e o portal dos popovers): o tema NUNCA toca o <html> do RepOne. */
export function aplicarTema(t: Tema) {
  document.querySelectorAll(".bi-raiz").forEach((el) => el.setAttribute("data-tema", t));
}

/* STORE COMPARTILHADO (BI rodada 2, R1): o painel e as janelas do BI (Radar, Briefing, Evolução) leem o MESMO tema.
   Antes cada `useTema` tinha o próprio useState e uma janela aberta depois do painel nascia fora do tema. Agora há um
   valor de módulo, avisado por listeners; o evento `storage` sincroniza outra aba do navegador. */
const ouvintes = new Set<() => void>();
let atual: Tema | null = null;

export function lerTemaAtual(): Tema {
  if (atual === null) atual = temaInicial();
  return atual;
}

function definir(t: Tema) {
  if (atual === t) return;
  atual = t;
  ouvintes.forEach((f) => f());
}

export function assinarTema(f: () => void) {
  ouvintes.add(f);
  const aoMudarStorage = (e: StorageEvent) => {
    if (e.key !== CHAVE_TEMA) return;
    definir(lerTemaSalvo() ?? temaInicial());
  };
  window.addEventListener("storage", aoMudarStorage);
  return () => {
    ouvintes.delete(f);
    window.removeEventListener("storage", aoMudarStorage);
  };
}

/** Alterna padrão ↔ projetor, grava a escolha e avisa TODA instância de `useTema` (painel e janelas). */
export function alternarTema() {
  const novo: Tema = lerTemaAtual() === "projetor" ? "padrao" : "projetor";
  gravarTema(novo);
  definir(novo);
}

/** Só para teste: esquece o valor em memória (a próxima leitura volta ao storage). */
export function reiniciarStoreDoTema() {
  atual = null;
  ouvintes.clear();
}

export function useTema() {
  const tema = useSyncExternalStore(assinarTema, lerTemaAtual, () => "padrao" as Tema);
  useEffect(() => {
    aplicarTema(tema);
    // o portal dos popovers nasce depois da janela: reaplica quando ele entra no documento
    const obs = new MutationObserver(() => aplicarTema(tema));
    obs.observe(document.body, { childList: true });
    return () => obs.disconnect();
  }, [tema]);
  return { tema, alternar: alternarTema };
}

import { useSyncExternalStore } from "react";
import { ehMetrica, METRICA_PADRAO, type Metrica } from "../rotinas/tipos";

/**
 * A chave "Valores · Peças · Pedidos" do painel (D-BI-07): UMA só, vale para as 8 abas e fica lembrada. Mesmo padrão do
 * tema (`tema.ts`): um valor de módulo avisado por listeners (todo `useMetrica` lê o mesmo) e o evento `storage`
 * sincroniza outra aba do navegador. O servidor é quem dá o formato do número; aqui só se guarda a escolha.
 */
export const CHAVE_METRICA = "repone:bi:metrica";

/** Preferência salva; `null` se não há, se o valor é estranho ou se o storage está indisponível. */
export function lerMetricaSalva(): Metrica | null {
  try {
    const v = window.localStorage.getItem(CHAVE_METRICA);
    return ehMetrica(v) ? v : null;
  } catch {
    return null;
  }
}

function gravarMetrica(m: Metrica) {
  try {
    window.localStorage.setItem(CHAVE_METRICA, m);
  } catch {
    /* sem storage a página renderiza igual; só não lembra a escolha */
  }
}

const ouvintes = new Set<() => void>();
let atual: Metrica | null = null;

export function lerMetricaAtual(): Metrica {
  if (atual === null)
    atual = typeof window === "undefined" ? METRICA_PADRAO : (lerMetricaSalva() ?? METRICA_PADRAO);
  return atual;
}

function definir(m: Metrica) {
  if (atual === m) return;
  atual = m;
  ouvintes.forEach((f) => f());
}

export function assinarMetrica(f: () => void) {
  ouvintes.add(f);
  const aoMudarStorage = (e: StorageEvent) => {
    if (e.key !== CHAVE_METRICA) return;
    definir(lerMetricaSalva() ?? METRICA_PADRAO);
  };
  window.addEventListener("storage", aoMudarStorage);
  return () => {
    ouvintes.delete(f);
    window.removeEventListener("storage", aoMudarStorage);
  };
}

/** Escolhe a métrica, grava e avisa TODA instância de `useMetrica` (painel e janelas). */
export function escolherMetrica(m: Metrica) {
  if (!ehMetrica(m)) return;
  gravarMetrica(m);
  definir(m);
}

/** Só para teste: esquece o valor em memória (a próxima leitura volta ao storage). */
export function reiniciarStoreDaMetrica() {
  atual = null;
  ouvintes.clear();
}

export function useMetrica() {
  const metrica = useSyncExternalStore(
    assinarMetrica,
    lerMetricaAtual,
    () => METRICA_PADRAO as Metrica,
  );
  return { metrica, escolher: escolherMetrica };
}

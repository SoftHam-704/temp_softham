/**
 * "Letra maior" (A+) do Modo simples: o REP mais velho amplia a janela inteira com um clique, e a escolha fica
 * lembrada neste navegador. Sem storage (janela anônima, bloqueado) a janela abre no tamanho normal e nada quebra.
 */
import * as React from "react";

export const CHAVE_LETRA_MAIOR = "repone.vendas.letra-maior";
/** 12 px viram 15 px; ainda cabe em 1366×768 (a rolagem funciona, só o trilho não aparece). */
export const ESCALA_LETRA_MAIOR = 1.25;

type Armazem = Pick<Storage, "getItem" | "setItem">;

export function lerLetraMaior(armazem: Armazem | null | undefined): boolean {
  try {
    return armazem?.getItem(CHAVE_LETRA_MAIOR) === "1";
  } catch {
    return false;
  }
}

export function gravarLetraMaior(armazem: Armazem | null | undefined, ligada: boolean): void {
  try {
    armazem?.setItem(CHAVE_LETRA_MAIOR, ligada ? "1" : "0");
  } catch {
    /* sem storage: a escolha vale só nesta abertura */
  }
}

/**
 * Estilo da raiz da janela: só o `zoom`. NÃO compensar largura/altura: o `zoom` resolve as porcentagens no espaço do
 * pai, então `h-full`/`w-full` continuam enchendo a janela e o conteúdo se reorganiza no que sobra (medido no Chrome em
 * 1366×768: dividir o tamanho pela escala deixava a janela com 80% da área útil).
 */
export function estiloLetraMaior(escala: number): React.CSSProperties | undefined {
  if (!(escala > 1)) return undefined;
  return { zoom: escala };
}

export function useLetraMaior(): [boolean, () => void] {
  const [ligada, setLigada] = React.useState(false);
  React.useEffect(() => {
    setLigada(lerLetraMaior(typeof window === "undefined" ? null : window.localStorage));
  }, []);
  const alternar = React.useCallback(() => {
    setLigada((v) => {
      const novo = !v;
      gravarLetraMaior(typeof window === "undefined" ? null : window.localStorage, novo);
      return novo;
    });
  }, []);
  return [ligada, alternar];
}

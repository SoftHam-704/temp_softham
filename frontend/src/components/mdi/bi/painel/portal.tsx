import * as React from "react";

/**
 * O container de portal do BI. Popovers e modais do painel saem da janela (a janela tem `overflow-hidden`), então o
 * portal vai para o <body> — mas dentro de um `div.bi-raiz.bi-portal` que carrega os tokens `--bi-*` e o tema. Criado
 * ao montar o painel, removido ao fechá-lo: nada fica no documento depois que a janela fecha.
 */
const Ctx = React.createContext<HTMLElement | null>(null);

export function PortalBiProvider({ children }: { children: React.ReactNode }) {
  const [el, setEl] = React.useState<HTMLElement | null>(null);
  React.useEffect(() => {
    const d = document.createElement("div");
    d.className = "bi-raiz bi-portal";
    document.body.appendChild(d);
    setEl(d);
    return () => {
      d.remove();
      setEl(null);
    };
  }, []);
  return <Ctx.Provider value={el}>{children}</Ctx.Provider>;
}

export const usePortalBi = () => React.useContext(Ctx);

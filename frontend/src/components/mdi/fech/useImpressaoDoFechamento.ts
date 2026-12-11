import * as React from "react";

/** Folga para as grades da folha medirem a altura e mostrarem TODAS as linhas antes do diálogo de impressão. */
const FOLGA_DAS_GRADES_MS = 300;

/**
 * IMPRIMIR no padrão do Financeiro (`fin/FinImpressao.tsx`): o documento inteiro vai num portal FILHO DIRETO de <body>
 * em modo papel (`.fech-papel`, `FechFolha`), e `<html data-fin-imprime>` — o mecanismo de impressão da casa — faz o
 * `@media print` esconder o resto do app (a folha também leva `fin-impressao`, a marca que esse mecanismo poupa). Na
 * tela a folha fica fora da vista (com leiaute, para as grades medirem) e só existe enquanto imprime. Sem busca de dado:
 * a folha recebe o MESMO documento da janela.
 */
export function useImpressaoDoFechamento() {
  const [imprimindo, setImprimindo] = React.useState(false);
  React.useEffect(() => {
    if (!imprimindo) return;
    const raiz = document.documentElement;
    raiz.setAttribute("data-fin-imprime", "1");
    const fim = () => setImprimindo(false);
    window.addEventListener("afterprint", fim);
    let espera = 0;
    const id = requestAnimationFrame(() => {
      espera = window.setTimeout(() => window.print(), FOLGA_DAS_GRADES_MS);
    });
    return () => {
      cancelAnimationFrame(id);
      window.clearTimeout(espera);
      window.removeEventListener("afterprint", fim);
      raiz.removeAttribute("data-fin-imprime");
    };
  }, [imprimindo]);
  const imprimir = React.useCallback(() => setImprimindo(true), []);
  return { imprimindo, imprimir };
}

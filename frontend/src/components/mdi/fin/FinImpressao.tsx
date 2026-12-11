import * as React from "react";
import { createPortal } from "react-dom";
import { FinRotulo, FinTitulo } from "./FinKit";
import { rotuloEmissao } from "./finLogica";
import { LOGO_MAX_H, LOGO_MAX_W, linhasCabecalho, useEmpresaCabecalho } from "./finCabecalho";

/* ============================================================
   FinImpressao — modo PAPEL do Financeiro (fase 4, 03/11/2026): o que o REP/gestor vê ao IMPRIMIR ou gerar PDF.
   Fundo #f8f8f8, cartões brancos, texto petróleo escuro (tokens `.fin-papel`), sem textura, sem cromo do app.
   Como funciona: o botão chama `imprimir()`; o documento (mesmos dados, mesmos cálculos da tela) é montado num portal
   FILHO DIRETO de <body> e `<html data-fin-imprime>` faz o `@media print` (fin-raiz.css) esconder o resto da página.
   Na tela o portal é `display:none` e só existe enquanto imprime. Ctrl+P direto no navegador NÃO usa este caminho
   (imprimiria o app inteiro): o botão "Imprimir / PDF" da janela é o caminho oficial.
   ============================================================ */

/** `imprimindo` liga o portal; `imprimir()` monta o documento, espera o pintar e abre o diálogo do navegador.
 *  O cabeçalho da empresa (nome, CNPJ, logotipo) é buscado ao abrir a janela (1x, em cache); o diálogo só abre depois
 *  que ele chegou (ou falhou) e que o logotipo foi decodificado, para a imagem não sair em branco. */
export function useImpressao() {
  const [imprimindo, setImprimindo] = React.useState(false);
  const { empresa, pronto } = useEmpresaCabecalho();
  const logo = empresa?.logotipo ?? null;
  React.useEffect(() => {
    if (!imprimindo || !pronto) return;
    const raiz = document.documentElement;
    raiz.setAttribute("data-fin-imprime", "1");
    const fim = () => setImprimindo(false);
    window.addEventListener("afterprint", fim);
    let id = 0;
    let cancelado = false;
    const abrir = () => {
      if (cancelado) return;
      id = requestAnimationFrame(() => requestAnimationFrame(() => window.print()));
    };
    if (logo) {
      const img = new Image();
      img.src = logo;
      img.decode().then(abrir, abrir);
    } else abrir();
    return () => {
      cancelado = true;
      cancelAnimationFrame(id);
      window.removeEventListener("afterprint", fim);
      raiz.removeAttribute("data-fin-imprime");
    };
  }, [imprimindo, pronto, logo]);
  const imprimir = React.useCallback(() => setImprimindo(true), []);
  return { imprimindo, imprimir, empresa };
}

/** Folha em modo papel: cabeçalho (título, subtítulo, período, emissão) + o conteúdo do relatório. */
export function FinImpressao({
  titulo,
  subtitulo,
  periodo,
  rotulo = "Financeiro",
  children,
}: {
  titulo: string;
  subtitulo: string;
  periodo: string;
  /** F9a (aditivo): sobrescrito do cabeçalho; o padrão segue sendo «Financeiro» (as janelas do Financeiro não mudam) */
  rotulo?: string;
  children: React.ReactNode;
}) {
  const { empresa } = useEmpresaCabecalho();
  if (typeof document === "undefined") return null;
  const dadosEmpresa = linhasCabecalho(empresa);
  return createPortal(
    <div className="fin-raiz fin-papel fin-impressao" data-fin-impressao>
      <header className="fin-doc__cab">
        {(empresa?.logotipo || dadosEmpresa.length > 0) && (
          <div className="fin-doc__empresa" data-fin-empresa>
            {empresa?.logotipo && (
              <img
                src={empresa.logotipo}
                alt=""
                className="fin-doc__logo"
                style={{ maxWidth: LOGO_MAX_W, maxHeight: LOGO_MAX_H }}
              />
            )}
            {dadosEmpresa.length > 0 && (
              <div className="fin-doc__empresa-txt">
                {dadosEmpresa.map((l, i) => (
                  <p
                    key={i}
                    className={i === 0 ? "fin-doc__empresa-nome" : "fin-doc__empresa-cnpj"}
                  >
                    {l}
                  </p>
                ))}
              </div>
            )}
          </div>
        )}
        <FinRotulo>{rotulo}</FinRotulo>
        <FinTitulo as="h1" texto={titulo} className="mt-1 text-[24px]" />
        <p className="fin-t2 mt-1 text-[13px]">{subtitulo}</p>
        <p className="fin-doc__meta">
          {periodo} · {rotuloEmissao(new Date())}
        </p>
      </header>
      {children}
    </div>,
    document.body,
  );
}

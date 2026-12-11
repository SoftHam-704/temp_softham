import { Component, type ErrorInfo, type ReactNode } from "react";

import { reportLovableError } from "../lib/lovable-error-reporting";

/* ============================================================
   LIMITE DE ERRO SILENCIOSO (F6 do war game portal-lojista, achado 11 do revisor).
   Envolve uma peça ACESSÓRIA que entra por import preguiçoso (hoje, a casca da IRIS na raiz): se o chunk dela não chegar
   (rede ruim, deploy trocando os nomes dos arquivos entre o HTML e o chunk) ou ela quebrar ao montar, a peça some e o
   erro é registrado — o resto do app do REP segue de pé. Sem este limite, o erro subia até o `errorComponent` da raiz e o
   REP via «This page didn't load» no lugar do sistema inteiro.
   ============================================================ */
interface Props {
  /** nome da peça, para o registro do erro */
  nome: string;
  children: ReactNode;
}

interface Estado {
  falhou: boolean;
}

export class LimiteSilencioso extends Component<Props, Estado> {
  state: Estado = { falhou: false };

  static getDerivedStateFromError(): Estado {
    return { falhou: true };
  }

  componentDidCatch(error: unknown, info: ErrorInfo): void {
    console.error(`[${this.props.nome}] não carregou; o app segue sem ela.`, error);
    reportLovableError(error, {
      boundary: `limite_silencioso:${this.props.nome}`,
      componentStack: info.componentStack ?? undefined,
    });
  }

  render(): ReactNode {
    return this.state.falhou ? null : this.props.children;
  }
}

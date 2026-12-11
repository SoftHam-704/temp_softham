// Exportações de resposta (PNG 2x e PDF A4): GANCHO. As bibliotecas de captura de imagem e de PDF NÃO fazem parte do
// RepOne hoje, e instalar dependência é decisão do Hamilton (F3, war game bi-janela-mdi). Enquanto isso o botão fica
// escondido (`EXPORTACAO_DISPONIVEL`) e as funções recusam com uma frase de produto, sem puxar nada para o pacote.
export interface ExportMeta {
  title: string;
  layer: string;
  footnote?: string;
}

export const EXPORTACAO_DISPONIVEL = false;

const RECUSA = "A exportação em imagem e PDF ainda não está disponível.";

export async function exportPng(_el: HTMLElement, _layer: string): Promise<void> {
  throw new Error(RECUSA);
}

export async function exportPdf(_el: HTMLElement, _meta: ExportMeta): Promise<void> {
  throw new Error(RECUSA);
}

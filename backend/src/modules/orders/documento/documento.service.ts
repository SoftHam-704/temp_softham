/**
 * SERVIÇO DO DOCUMENTO DO PEDIDO (F10e-1): leitor (gravado) -> fotografia (textos) -> código de conferência -> PDF.
 * Sem efeito colateral: nada é gravado, nenhum evento, nenhuma versão.
 */
import type { Request } from "express";
import { lerDocumentoDoPedido, type DadosDocumento } from "./documento.leitor";
import { montarDocumento, type DocumentoMontado } from "./documento.fotografia";
import {
  resolverFormato,
  PRESETS,
  type FormatoResolvido,
} from "./documento.formato";
import { gerarPdf } from "./documento.gerador";
import { dataHoraBR } from "./documento.formatacao";

export interface DocumentoDoPedido {
  montado: DocumentoMontado;
  /** o que foi lido (para refazer o documento sem logotipos se a imagem derrubar o PDF). */
  dados: DadosDocumento;
  formato: FormatoResolvido;
  versao: number;
  /** instante da leitura (vai ao rodapé; NÃO entra no código de conferência). */
  geradoEm: Date;
}

export async function documentoDoPedido(
  req: Request,
  chave: { pedido: string; industria: string },
  query: Record<string, unknown>,
): Promise<DocumentoDoPedido> {
  const formato = resolverFormato(query); // 400 antes de abrir transação
  const dados = await lerDocumentoDoPedido(req, chave);
  const montado = montarDocumento(dados, formato.formato);
  return {
    montado,
    dados,
    formato,
    versao: Number.parseInt(dados.cab.ped_versao ?? "0", 10),
    geradoEm: new Date(),
  };
}

/** O `pdfmake`/`pdfkit` recusa imagem com «Invalid image: …» (ou «Unknown image format»): só ESTE erro refaz sem logo. */
export const ehErroDeImagem = (e: unknown): boolean =>
  e instanceof Error &&
  /^Invalid image|Unknown image format|Images dictionary should contain/i.test(
    e.message,
  );

export async function pdfDoPedido(d: DocumentoDoPedido): Promise<Buffer> {
  const gerar = (): Promise<Buffer> =>
    gerarPdf(d.montado.fotografia, d.montado.imagens, d.montado.formato, {
      geradoEm: d.geradoEm,
      conferencia: d.montado.conferencia,
    });
  try {
    return await gerar();
  } catch (e) {
    // SÓ erro de IMAGEM refaz sem logotipos (aviso LOGO_INVALIDO; a conferência do PDF e o `X-Conferencia` passam a ser as
    // do documento sem logo, coerentes entre si). Qualquer outro erro sobe: refazer esconderia defeito de verdade.
    const temImagem = d.montado.imagens.rep || d.montado.imagens.industria;
    if (!temImagem || !ehErroDeImagem(e)) throw e;
    d.montado = montarDocumento(d.dados, d.formato.formato, { semLogos: true });
    return gerar();
  }
}

/** Corpo do `GET …/documento`: o que vai no PDF (só texto), o formato efetivo e os avisos. */
export function corpoDoDocumento(
  d: DocumentoDoPedido,
): Record<string, unknown> {
  return {
    conferencia: d.montado.conferencia,
    versao: d.versao,
    gerado_em: dataHoraBR(d.geradoEm),
    formato: {
      preset: d.formato.preset,
      nome: PRESETS[d.formato.preset],
      ajustado: d.formato.ajustado,
      parametros: d.montado.formato,
    },
    avisos: d.montado.avisos,
    fotografia: d.montado.fotografia,
    presets: Object.entries(PRESETS).map(([id, nome]) => ({ id, nome })),
  };
}

/** Nome do arquivo sem acento nem espaço. */
export function nomeDoArquivo(d: DocumentoDoPedido): string {
  const limpo = (t: string): string =>
    t
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^A-Za-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "");
  return `Pedido-${limpo(d.montado.fotografia.numero)}-${limpo(d.montado.fotografia.industria.nome)}.pdf`;
}

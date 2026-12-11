import { api } from "@/lib/api";
import { mensagemDoErroDoPdf } from "./documento";

/**
 * Onda R4 (A1): o ARQUIVO PARA O PORTAL DA INDÚSTRIA (as 11 marcas do V1: IGUAÇU, STAHL, POLO, OSPINA, SINALSUL, PHINIA, BORG, TSA, VIEMAR, SAMPEL e PERFECT). O servidor reconhece o
 * formato pela indústria do pedido, monta o arquivo e diz o que conferir; a tela só mostra e baixa. O arquivo vem com o
 * cabeçalho de autenticação (blob), nunca com token na URL. Depois de baixar, o «enviei pelo portal» usa o registro de envio
 * que já existe (canal `arquivo_portal`).
 */

export interface AvisoDoPortal {
  codigo: string;
  mensagem: string;
  /** o arquivo não sai enquanto o pedido não for corrigido */
  bloqueia: boolean;
}

/** `GET /orders/:p/:i/portal/info`: textos prontos do servidor. */
export interface InfoDoPortal {
  formato: { id: string; rotulo: string; extensao: string; conferido_txt: string } | null;
  mensagem: string;
  arquivo: string | null;
  pode_baixar: boolean;
  avisos: AvisoDoPortal[];
  itens: number;
  /** a versão do pedido lida junto (If-Match do registro do envio) */
  versao: number;
}

/** O que o servidor disse do portal da indústria do pedido selecionado (`null` = ainda lendo). */
export type EstadoDoPortal = { info: InfoDoPortal | null; erro: boolean } | null;

/** «Portais» (onda R4, A1): só liga quando o servidor reconheceu o formato da indústria do pedido; o título diz por quê. */
export function botaoPortais(
  selecionado: boolean,
  p: EstadoDoPortal,
): { ativa: boolean; titulo: string } {
  if (!selecionado)
    return { ativa: false, titulo: "Selecione um pedido para gerar o arquivo do portal" };
  if (!p) return { ativa: false, titulo: "Conferindo o portal da indústria…" };
  if (p.erro || !p.info)
    return { ativa: false, titulo: "Não foi possível conferir o portal da indústria agora." };
  if (!p.info.formato) return { ativa: false, titulo: p.info.mensagem };
  return { ativa: true, titulo: `Arquivo para o portal da ${p.info.formato.rotulo}` };
}

export const MSG_PORTAL_FALHOU = "Não foi possível gerar o arquivo do portal agora.";

const rotaDoPortal = (pedido: string, industria: number, resto = "") =>
  `/orders/${encodeURIComponent(pedido)}/${industria}/portal${resto}`;

export async function lerInfoDoPortal(pedido: string, industria: number): Promise<InfoDoPortal> {
  const r = await api.get(rotaDoPortal(pedido, industria, "/info"));
  return r.data.data as InfoDoPortal;
}

export class ErroDoPortal extends Error {
  constructor(mensagem: string) {
    super(mensagem);
    this.name = "ErroDoPortal";
  }
}

/** Baixa o arquivo (o nome vem da info do servidor). Erro = o texto do SERVIDOR (lido do blob), nunca «Request failed…». */
export async function baixarArquivoDoPortal(
  pedido: string,
  industria: number,
  nome: string,
): Promise<void> {
  let blob: Blob;
  try {
    const r = await api.get<Blob>(rotaDoPortal(pedido, industria), { responseType: "blob" });
    blob = r.data; /* o tipo (xml, csv, txt, xlsx) vem do servidor */
  } catch (e) {
    throw new ErroDoPortal(await mensagemDoErroDoPdf(e, MSG_PORTAL_FALHOU));
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = /^[A-Za-z0-9._-]+$/.test(nome)
    ? nome
    : `${pedido.replace(/[^A-Za-z0-9._-]+/g, "_")}.${
        nome
          .split(".")
          .pop()
          ?.replace(/[^a-z0-9]/gi, "") || "txt"
      }`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

import {
  aceitarPortal,
  converterCotacao,
  duplicarPedido,
  excluirPedido,
  ler,
  mensagemDoErro,
  normalizarErro,
  reabrirTransmissao,
  situacaoPara,
  transmitirPedido,
  type AvisoPedido,
  type CanalTransmissao,
  type ErroPedidoApi,
  type PedidoGravado,
  type TransmissaoDoPedido,
} from "./api";

/* ============================================================
   Ciclo de vida do pedido no FRONT (F9b): UM executor para Duplicar, Excluir, Restaurar, Converter, Aceitar do portal,
   Transmitir e Reabrir transmissão. O servidor é dono de TODA a regra (situação permitida, versão, permissão, avisos); aqui só:
   (1) habilita/desabilita o botão por situação (`habilitacao`, com o motivo para o tooltip), (2) lê o pedido para pegar a versão
   (If-Match) e conferir de novo a situação, (3) chama a rota, (4) devolve os AVISOS do servidor, (5) traduz o erro em português.
   Nada é calculado e NADA é apagado: «excluir» é a transição para E (reversível).
   ============================================================ */

export type AcaoCiclo =
  | "duplicar"
  | "excluir"
  | "restaurar"
  | "converter"
  | "aceitar-portal"
  | "transmitir"
  | "reabrir"
  | "faturar";

/** As ações que passam pelo executor único e pela confirmação padrão. «faturar» tem diálogo e fluxo próprios (lib/pedido/faturar.ts). */
export type AcaoExecutavel = Exclude<AcaoCiclo, "faturar">;

/** Rótulos dos botões (os termos do backend/evento; «Reabrir transmissão» e não «Reabrir»: o V1 tem três «reabrir», D-CV-07 pendente). */
export const ROTULO_ACAO: Record<AcaoCiclo, string> = {
  duplicar: "Duplicar",
  excluir: "Excluir",
  restaurar: "Restaurar",
  converter: "Converter em pedido",
  "aceitar-portal": "Aceitar do portal",
  transmitir: "Transmitir",
  reabrir: "Reabrir transmissão",
  faturar: "Faturar",
};

const EXCLUIDAS = ["E", "X"];
const norm = (s: string | null | undefined) => (s ?? "").trim().toUpperCase();

export interface Habilitacao {
  ok: boolean;
  /** quando `ok = false`: a frase do tooltip */
  motivo?: string;
}

/**
 * Habilita o botão por SITUAÇÃO. É só conveniência de tela: quem decide é o servidor (que repete a conferência e responde 422).
 * `transmissao` desconhecida (ainda carregando) desabilita «Reabrir transmissão».
 */
export function habilitacao(
  acao: AcaoCiclo,
  situacao: string,
  transmissao?: TransmissaoDoPedido | null,
): Habilitacao {
  const s = norm(situacao);
  const excluido = EXCLUIDAS.includes(s);
  switch (acao) {
    case "duplicar":
      return excluido
        ? { ok: false, motivo: "Um pedido excluído não se duplica: restaure-o antes." }
        : { ok: true };
    case "excluir":
      return excluido ? { ok: false, motivo: "O pedido já está excluído." } : { ok: true };
    case "restaurar":
      return excluido
        ? { ok: true }
        : { ok: false, motivo: "Só um pedido excluído pode ser restaurado." };
    case "converter":
      return s === "C" || s === "A" || s === "CC"
        ? { ok: true }
        : { ok: false, motivo: "Só uma cotação (ou cotação confirmada) vira pedido." };
    case "aceitar-portal":
      return s === "J"
        ? { ok: true }
        : { ok: false, motivo: "Só um pedido do portal (WhatsApp) pode ser aceito por aqui." };
    case "transmitir":
      return excluido
        ? { ok: false, motivo: "Um pedido excluído não se transmite." }
        : { ok: true };
    case "faturar":
      /* F10d: nota só em Pedido, Faturado e Legado (D-CV-03). Conveniência de tela: quem decide é o servidor. */
      if (s === "P" || s === "F" || s === "L") return { ok: true };
      if (s === "C" || s === "A" || s === "CC")
        return { ok: false, motivo: "Cotação não recebe nota: converta em pedido antes." };
      if (s === "J") return { ok: false, motivo: "Aceite o pedido do portal antes." };
      if (excluido) return { ok: false, motivo: "Pedido excluído não recebe nota." };
      return { ok: false, motivo: "Esta situação não recebe nota fiscal." };
    case "reabrir":
      if (!transmissao) return { ok: false, motivo: "Conferindo o registro de envio…" };
      return transmissao.estado === "transmitido"
        ? { ok: true }
        : transmissao.estado === "reaberto_precisa_retransmitir"
          ? {
              ok: false,
              motivo: "A transmissão já está reaberta: altere o pedido e envie de novo.",
            }
          : { ok: false, motivo: "Este pedido não tem registro de envio; não há o que reabrir." };
  }
}

/** Erro já traduzido para a tela (`mensagem` em português, `codigo` do servidor, `http` 0 = sem rede). */
export class ErroDeAcao extends Error {
  constructor(
    readonly codigo: string,
    mensagem: string,
    readonly http: number,
    /** 409 por versão: a tela deve recarregar o pedido */
    readonly recarregar = false,
    /** a requisição saiu e a resposta se perdeu (sem rede, tempo esgotado, 5xx): NÃO se sabe se gravou */
    readonly ambiguo = false,
  ) {
    super(mensagem);
    this.name = "ErroDeAcao";
  }
}

const VERBO: Record<AcaoCiclo, string> = {
  duplicar: "duplicar o pedido",
  excluir: "excluir o pedido",
  restaurar: "restaurar o pedido",
  converter: "converter a cotação em pedido",
  "aceitar-portal": "aceitar o pedido do portal",
  transmitir: "registrar o envio do pedido",
  reabrir: "reabrir a transmissão do pedido",
  faturar: "lançar a nota fiscal",
};

/** Tradução do erro do servidor para a frase do REP. Nunca devolve vazio e nunca engole o erro. */
export function mensagemDaAcao(acao: AcaoCiclo, e: ErroPedidoApi): ErroDeAcao {
  // VR-4: interruptor geral de escrita de pedido desligado no servidor — a frase do servidor é a honesta (não é permissão).
  if (e.codigo === "ESCRITA_DE_PEDIDO_DESLIGADA") {
    return new ErroDeAcao(
      e.codigo,
      e.mensagem || "A gravação de pedidos está desligada neste momento. Nada foi gravado.",
      e.status,
    );
  }
  if (e.codigo === "TENANT_NAO_AUTORIZADO") {
    return new ErroDeAcao(
      e.codigo,
      "Gravação ainda não liberada neste ambiente. Nada foi alterado.",
      e.status,
    );
  }
  if (e.status === 403) {
    return new ErroDeAcao(
      e.codigo,
      `Você não tem permissão para ${VERBO[acao]}. Peça a liberação ao administrador do escritório.`,
      403,
    );
  }
  if (e.status === 409 || e.codigo === "PEDIDO_ALTERADO") {
    return new ErroDeAcao(
      e.codigo,
      "Este pedido foi alterado por outra pessoa (ou em outra janela) depois que você o abriu. Nada foi feito: confira a versão atual e tente de novo.",
      409,
      true,
    );
  }
  if (e.status === 428) {
    return new ErroDeAcao(
      e.codigo,
      "Faltou a versão do pedido. Atualize a lista e tente de novo.",
      428,
      true,
    );
  }
  if (e.status === 0) return new ErroDeAcao(e.codigo, mensagemDoErro(e), 0);
  if (e.status === 422 || e.status === 400) {
    return new ErroDeAcao(e.codigo, e.mensagem || `Não foi possível ${VERBO[acao]}.`, e.status);
  }
  return new ErroDeAcao(e.codigo, e.mensagem || `Não foi possível ${VERBO[acao]} agora.`, e.status);
}

/** O que o executor precisa de fora (injetável: os testes trocam o HTTP). */
export interface DepsCiclo {
  ler: typeof ler;
  situacaoPara: typeof situacaoPara;
  excluirPedido: typeof excluirPedido;
  converterCotacao: typeof converterCotacao;
  aceitarPortal: typeof aceitarPortal;
  transmitirPedido: typeof transmitirPedido;
  reabrirTransmissao: typeof reabrirTransmissao;
  duplicarPedido: typeof duplicarPedido;
}

export const DEPS_HTTP: DepsCiclo = {
  ler,
  situacaoPara,
  excluirPedido,
  converterCotacao,
  aceitarPortal,
  transmitirPedido,
  reabrirTransmissao,
  duplicarPedido,
};

export interface PedidoAlvo {
  pedido: string;
  industria: number;
}

export interface OpcoesAcao {
  motivo?: string;
  /** restaurar: a situação em que o pedido volta (o servidor não guarda a de antes da exclusão) */
  para?: string;
  envio?: { canal: CanalTransmissao; destinatarios?: string[]; observacao?: string };
  /** duplicar: UMA chave por confirmação (clique duplo = um pedido só) */
  chave?: string;
}

export interface ResultadoAcao {
  /** o pedido como o servidor o devolveu (para duplicar: o NOVO) */
  pedido: PedidoGravado;
  avisos: AvisoPedido[];
}

/**
 * Executa UMA ação do ciclo. Lê o pedido (versão + situação atual), recusa localmente se a situação mudou desde que o botão foi
 * habilitado, chama a rota certa e devolve o que o servidor respondeu (com os avisos). Lança `ErroDeAcao` (português) em qualquer falha.
 */
export async function executarAcao(
  acao: AcaoExecutavel,
  alvo: PedidoAlvo,
  opcoes: OpcoesAcao = {},
  deps: DepsCiclo = DEPS_HTTP,
): Promise<ResultadoAcao> {
  try {
    const atual = await deps.ler(alvo.pedido, alvo.industria);
    const h = habilitacao(acao, atual.ped_situacao, atual.transmissao ?? null);
    if (!h.ok && !(acao === "reabrir" && !atual.transmissao)) {
      throw new ErroDeAcao(
        "SITUACAO_MUDOU",
        `O pedido mudou desde que a lista foi carregada. ${h.motivo ?? ""} Atualize a lista.`.trim(),
        409,
        true,
      );
    }
    const v = atual.versao;
    let p: PedidoGravado;
    switch (acao) {
      case "duplicar":
        if (!opcoes.chave)
          throw new ErroDeAcao("CHAVE_AUSENTE", "Faltou a chave da confirmação; tente de novo.", 0);
        p = await deps.duplicarPedido(alvo.pedido, alvo.industria, opcoes.chave);
        break;
      case "excluir":
        p = await deps.excluirPedido(alvo.pedido, alvo.industria, v, opcoes.motivo);
        break;
      case "restaurar":
        p = await deps.situacaoPara(
          alvo.pedido,
          alvo.industria,
          v,
          opcoes.para ?? "C",
          opcoes.motivo,
        );
        break;
      case "converter":
        p = await deps.converterCotacao(alvo.pedido, alvo.industria, v, opcoes.motivo);
        break;
      case "aceitar-portal":
        p = await deps.aceitarPortal(alvo.pedido, alvo.industria, v, opcoes.motivo);
        break;
      case "transmitir":
        if (!opcoes.envio) throw new ErroDeAcao("CANAL_AUSENTE", "Escolha o canal do envio.", 0);
        p = await deps.transmitirPedido(alvo.pedido, alvo.industria, v, opcoes.envio);
        break;
      case "reabrir":
        p = await deps.reabrirTransmissao(alvo.pedido, alvo.industria, v, opcoes.motivo);
        break;
    }
    return { pedido: p, avisos: p.avisos ?? [] };
  } catch (e) {
    if (e instanceof ErroDeAcao) throw e;
    throw mensagemDaAcao(acao, normalizarErro(e));
  }
}

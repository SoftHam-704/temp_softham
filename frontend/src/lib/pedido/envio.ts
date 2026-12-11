/* ============================================================
   Envio do pedido NOVO (Idempotency-Key, RN-55). DESENHO (3ª revisão da F7.1: B-1c, I-4, I-5):

     A proteção contra pedido duplicado mora no SERVIDOR: pedido + rascunho `gravado` na mesma transação, 409
     `RASCUNHO_JA_GRAVADO` para outro conteúdo no mesmo rascunho, replay para o mesmo. Isso só existe quando o envio leva um
     `rascunho_id`. Por isso a criação NUNCA sai sem rascunho: a janela garante um rascunho no servidor ANTES do POST (e, se
     não conseguir, não envia e avisa «nada foi gravado»). Não existe mais variante «sem rascunho», «sem vínculo» nem memória
     que dependa de a janela continuar aberta: fechar a janela, mudar o conteúdo ou trocar de aba não perde a proteção.

   A chave de idempotência é a do CORPO COMPLETO (conteúdo + rascunho_id): o mesmo envio repetido reaproveita a chave; o
   servidor confere o hash e responde replay. Pura (sem React, sem rede): testável sem tela.
   ============================================================ */

/** Erro de INVARIANTE: tentou-se montar/enviar uma criação sem rascunho. Nunca deve acontecer; se acontecer, nada é enviado. */
export class CriacaoSemRascunhoError extends Error {
  constructor() {
    super("Criação de pedido sem rascunho_id: o envio foi barrado (invariante da F7.1).");
    this.name = "CriacaoSemRascunhoError";
  }
}

/** O corpo de criação: o conteúdo do pedido + o rascunho que o servidor vai consumir na mesma transação. */
export function montarCorpoDeCriacao(
  conteudo: Record<string, unknown>,
  rascunhoId: string | null | undefined,
): Record<string, unknown> {
  if (typeof rascunhoId !== "string" || rascunhoId.trim() === "")
    throw new CriacaoSemRascunhoError();
  return { ...conteudo, rascunho_id: rascunhoId };
}

export interface MemoriaDeChaves {
  /** A chave deste corpo: a mesma de antes se já foi enviado; nova só na primeira vez. */
  chaveDe(corpo: unknown): string;
  /** Esquece tudo (depois de uma gravação confirmada: o próximo envio é outro pedido/outra versão). */
  limpar(): void;
}

export function criarMemoriaDeChaves(
  gerar: () => string = () => crypto.randomUUID(),
): MemoriaDeChaves {
  const mapa = new Map<string, string>();
  return {
    chaveDe(corpo) {
      const texto = JSON.stringify(corpo);
      let chave = mapa.get(texto);
      if (chave === undefined) {
        chave = gerar();
        mapa.set(texto, chave);
      }
      return chave;
    },
    limpar() {
      mapa.clear();
    },
  };
}

/* ============================================================
   UMA INTENÇÃO DO USUÁRIO = UM ID, gerado NO CLIENTE e reutilizado em toda tentativa até o servidor confirmar (4ª revisão:
   I-6, I-7, B-1d). Perder a resposta, estourar o tempo ou «tentar de novo» NUNCA cria um 2º id. O servidor aceita o id do
   cliente na criação do rascunho (criar de novo com o mesmo id devolve o mesmo rascunho), por isso não existe rascunho órfão.
   ============================================================ */
export interface Intencoes {
  /** Id do rascunho que a janela ainda precisa criar. O MESMO em toda tentativa (autosave, Gravar, retry) até `rascunhoCriado()`. */
  idParaRascunho(): string;
  rascunhoCriado(): void;
  /** O servidor recusou esse id (em uso por outro dono, encerrado): a próxima tentativa nasce com id novo. */
  soltarPendente(): void;
  /** «Gravar como NOVO»: o rascunho novo é decidido UMA vez por confirmação e reutilizado até o desfecho. */
  comoNovoId(): string | null;
  iniciarComoNovo(): string;
  concluirComoNovo(): void;
}

export function criarIntencoes(gerar: () => string = () => crypto.randomUUID()): Intencoes {
  let pendente: string | null = null;
  let comoNovo: string | null = null;
  return {
    idParaRascunho() {
      pendente ??= gerar();
      return pendente;
    },
    rascunhoCriado() {
      pendente = null;
    },
    soltarPendente() {
      pendente = null;
    },
    comoNovoId() {
      return comoNovo;
    },
    iniciarComoNovo() {
      comoNovo ??= gerar();
      return comoNovo;
    },
    concluirComoNovo() {
      comoNovo = null;
    },
  };
}

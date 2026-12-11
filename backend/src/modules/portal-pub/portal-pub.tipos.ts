/**
 * Tipos e erros do módulo público do portal. Toda resposta de erro tem a MESMA forma `{ codigo, mensagem }` e mensagem
 * FIXA por código: nunca texto de exceção, nunca o que o banco disse (a rota é pública).
 */
export type CodigoDeErroPortal =
  | "LINK_INVALIDO"
  | "NAO_ENCONTRADO"
  | "PARAMETRO_INVALIDO"
  | "MUITAS_REQUISICOES"
  | "OCUPADO"
  | "ERRO_INTERNO"
  /* F3: cotação e envio */
  | "LINHAS_DEMAIS"
  | "CORPO_GRANDE"
  | "CHAVE_OBRIGATORIA"
  | "ESCRITA_DESLIGADA"
  | "PREVIA_MUDOU"
  | "SEM_ITENS_VALIDOS"
  | "CHAVE_REUTILIZADA"
  | "ENVIO_EM_ANDAMENTO"
  | "INDISPONIVEL";

const MENSAGEM: Record<CodigoDeErroPortal, string> = {
  LINK_INVALIDO:
    "Este link não está mais válido. Peça um novo ao seu representante.",
  NAO_ENCONTRADO: "Não encontrado.",
  PARAMETRO_INVALIDO: "Parâmetros inválidos.",
  MUITAS_REQUISICOES: "Muitas consultas seguidas. Aguarde um instante.",
  OCUPADO: "O portal está ocupado agora. Tente novamente em instantes.",
  ERRO_INTERNO: "Não foi possível concluir agora. Tente novamente.",
  LINHAS_DEMAIS: "Produtos demais numa cotação só. Divida em duas.",
  CORPO_GRANDE: "A cotação é grande demais. Divida em duas.",
  CHAVE_OBRIGATORIA:
    "Falta a identificação do envio. Recarregue a página e envie de novo.",
  ESCRITA_DESLIGADA:
    "Não foi possível enviar agora. Fale com o seu representante.",
  PREVIA_MUDOU:
    "Os preços ou os produtos mudaram desde a prévia. Confira a prévia nova e envie de novo.",
  SEM_ITENS_VALIDOS:
    "Nenhum produto desta cotação pode ser enviado. Confira os códigos.",
  CHAVE_REUTILIZADA:
    "Este envio já foi usado com outra cotação. Recarregue a página e envie de novo.",
  ENVIO_EM_ANDAMENTO:
    "Esta cotação já está sendo enviada. Aguarde um instante e confira os seus pedidos.",
  INDISPONIVEL:
    "Não foi possível enviar agora. Tente de novo em instantes: o mesmo envio não vira dois pedidos.",
};

const STATUS: Record<CodigoDeErroPortal, number> = {
  LINK_INVALIDO: 410, // inexistente, vencido e revogado: o MESMO 410 e o MESMO corpo (não vaza qual)
  NAO_ENCONTRADO: 404, // inexistente e fora do escopo do link: o MESMO 404
  PARAMETRO_INVALIDO: 400,
  MUITAS_REQUISICOES: 429,
  OCUPADO: 503,
  ERRO_INTERNO: 500,
  LINHAS_DEMAIS: 400,
  CORPO_GRANDE: 413,
  CHAVE_OBRIGATORIA: 400,
  ESCRITA_DESLIGADA: 403, // escrita de pedido desligada OU tenant fora da lista: o MESMO 403 (NP-7)
  PREVIA_MUDOU: 409, // leva a prévia NOVA no corpo
  SEM_ITENS_VALIDOS: 422,
  CHAVE_REUTILIZADA: 422,
  ENVIO_EM_ANDAMENTO: 409,
  INDISPONIVEL: 503,
};

export class ErroPortal extends Error {
  readonly status: number;
  constructor(
    readonly codigo: CodigoDeErroPortal,
    readonly esperarSegundos?: number,
    /** Dado PRONTO do servidor que acompanha o erro (F3: a prévia nova do `PREVIA_MUDOU`); nunca texto de exceção. */
    readonly extra?: Record<string, unknown>,
  ) {
    super(codigo);
    this.status = STATUS[codigo];
  }
  corpo(): { codigo: CodigoDeErroPortal; mensagem: string } & Record<
    string,
    unknown
  > {
    return {
      ...this.extra,
      codigo: this.codigo,
      mensagem: MENSAGEM[this.codigo],
    };
  }
}

export interface IndustriaDoLink {
  id: number;
  nome: string;
  /** só quando a indústria deixa o catálogo público (`for_catalogo_publico`) */
  catalogoUrl: string | null;
}

/** O que o link sabe: quem é o cliente e as indústrias que ele pode ver. NADA além disto vale numa rota. */
export interface ContextoDoLink {
  linkId: number;
  /** o resumo SHA-256 do token que abriu (F6, achado 6: a escrita do uso exige o MESMO resumo). Nunca vai a resposta. */
  tokenResumo: string;
  cliente: number;
  clienteNome: string;
  cidade: string | null;
  uf: string | null;
  validoAte: string;
  industrias: IndustriaDoLink[];
}

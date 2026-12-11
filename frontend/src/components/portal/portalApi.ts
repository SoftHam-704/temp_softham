/* ============================================================
   Cliente HTTP do PORTAL DO LOJISTA (F5 do war game portal-lojista).
   Próprio, de propósito: `fetch` simples, SEM `Authorization`, SEM o interceptor de 401 do REP, SEM o axios do app e SEM o
   auth store do REP. O link é a única credencial: o token vive no FRAGMENTO da URL (`/portal#<token>`, que não vai ao servidor
   nem ao Referer) e só sai no cabeçalho `X-Portal-Token` — nunca na query.
   Nenhum texto de exceção do servidor chega à tela: cada código tem a frase da casa aqui.
   ============================================================ */

/** Mesma origem SEMPRE (o servidor do portal recusa CORS): em dev o proxy do vite, em produção o nginx. */
const BASE = "/api/portal-pub";

const FORMATO_DO_TOKEN = /^[A-Za-z0-9_-]{16,200}$/;

/**
 * Lê o token do link: `/portal#<token>` (formato novo), `/portal#t=<token>` e, para links antigos, `?t=<token>` — que é
 * MOVIDO para o fragmento na hora (`history.replaceState`) para não ficar na barra, no histórico nem no Referer.
 * `null` = não há link (ou ele tem cara de lixo): a tela mostra «link inválido» sem chamar o servidor.
 */
export function lerTokenDoLink(): string | null {
  const url = new URL(window.location.href);
  let bruto = url.hash.replace(/^#/, "");
  try {
    bruto = decodeURIComponent(bruto);
  } catch {
    /* fragmento malformado: segue cru e cai no teste de formato */
  }
  if (bruto.startsWith("t=")) bruto = bruto.slice(2);
  const antigo = url.searchParams.get("t");
  if (!bruto && antigo) {
    bruto = antigo;
    window.history.replaceState(null, "", `${url.pathname}#${encodeURIComponent(antigo)}`);
  } else if (antigo !== null || url.searchParams.has("s")) {
    url.searchParams.delete("t");
    url.searchParams.delete("s");
    const resto = url.searchParams.toString();
    window.history.replaceState(null, "", `${url.pathname}${resto ? `?${resto}` : ""}${url.hash}`);
  }
  return FORMATO_DO_TOKEN.test(bruto) ? bruto : null;
}

/** O que a tela precisa saber de um erro: nunca o texto que o servidor mandou. */
export type TipoDeErro =
  | "link" // 410: vencido, cancelado ou inexistente
  | "instantes" // 429/503: tente de novo em instantes
  | "escrita_desligada" // 403: o envio está fechado
  | "previa_mudou" // 409: a prévia nova vem junto
  | "sem_conexao"
  | "outro";

export class ErroDoPortal extends Error {
  constructor(
    readonly tipo: TipoDeErro,
    readonly texto: string,
    /** a prévia nova do 409 `PREVIA_MUDOU` (dado pronto do servidor) */
    readonly previa?: unknown,
  ) {
    super(texto);
  }
}

export const TEXTO_LINK_VENCIDO = "Link vencido ou cancelado: peça outro ao seu representante.";

/** Frases da casa por código do servidor (a mensagem do servidor é ignorada). */
const POR_CODIGO: Record<string, string> = {
  NAO_ENCONTRADO: "Não encontramos o que você pediu.",
  PARAMETRO_INVALIDO: "Confira o que foi digitado e tente de novo.",
  LINHAS_DEMAIS: "Produtos demais numa cotação só. Divida em duas.",
  CORPO_GRANDE: "A cotação é grande demais. Divida em duas.",
  CHAVE_OBRIGATORIA: "Recarregue a página e envie de novo.",
  CHAVE_REUTILIZADA: "Recarregue a página e envie de novo.",
  SEM_ITENS_VALIDOS: "Nenhum produto desta cotação pode ser enviado. Confira os códigos.",
  ENVIO_EM_ANDAMENTO:
    "Esta cotação já está sendo enviada. Aguarde um instante e confira os seus pedidos.",
};

const TEXTO_GENERICO = "Não foi possível concluir agora. Tente de novo.";

function erroDe(status: number, corpo: unknown): ErroDoPortal {
  const c = (corpo && typeof corpo === "object" ? corpo : {}) as Record<string, unknown>;
  const codigo = typeof c["codigo"] === "string" ? c["codigo"] : "";
  if (status === 410) return new ErroDoPortal("link", TEXTO_LINK_VENCIDO);
  if (status === 429 || status === 503) {
    return new ErroDoPortal(
      "instantes",
      "Muitas consultas ou o portal está ocupado. Tente de novo em instantes.",
    );
  }
  if (status === 403 && codigo === "ESCRITA_DESLIGADA") {
    return new ErroDoPortal(
      "escrita_desligada",
      "Não foi possível enviar agora. Fale com o seu representante.",
    );
  }
  if (status === 409 && codigo === "PREVIA_MUDOU") {
    return new ErroDoPortal(
      "previa_mudou",
      "Os preços ou os produtos mudaram. Confira a cotação atualizada e envie de novo.",
      c["previa"],
    );
  }
  return new ErroDoPortal("outro", POR_CODIGO[codigo] ?? TEXTO_GENERICO);
}

export interface OpcoesDaChamada {
  corpo?: unknown;
  cabecalhos?: Record<string, string>;
  sinal?: AbortSignal;
}

/** Uma chamada ao portal. `caminho` já com a query (`/pedidos?industria=8`); o token vai SÓ no cabeçalho. */
export async function chamarPortal<T>(
  token: string,
  metodo: "GET" | "POST",
  caminho: string,
  opcoes: OpcoesDaChamada = {},
): Promise<{ status: number; dados: T }> {
  let resposta: Response;
  try {
    resposta = await fetch(`${BASE}${caminho}`, {
      method: metodo,
      headers: {
        Accept: "application/json",
        "X-Portal-Token": token,
        ...(opcoes.corpo !== undefined ? { "Content-Type": "application/json" } : {}),
        ...opcoes.cabecalhos,
      },
      ...(opcoes.corpo !== undefined ? { body: JSON.stringify(opcoes.corpo) } : {}),
      cache: "no-store",
      credentials: "omit",
      referrerPolicy: "no-referrer",
      ...(opcoes.sinal ? { signal: opcoes.sinal } : {}),
    });
  } catch (e) {
    if (e instanceof DOMException && e.name === "AbortError") throw e;
    throw new ErroDoPortal(
      "sem_conexao",
      "Sem conexão com o portal. Confira a internet e tente de novo.",
    );
  }
  let corpo: unknown = null;
  try {
    corpo = await resposta.json();
  } catch {
    /* corpo que não é JSON: o status basta */
  }
  if (!resposta.ok) throw erroDe(resposta.status, corpo);
  return { status: resposta.status, dados: corpo as T };
}

/** UUID v4 para a `Idempotency-Key` (um por prévia: o mesmo envio repetido é o MESMO pedido). */
export function novaChaveDeEnvio(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  const b = new Uint8Array(16);
  crypto.getRandomValues(b);
  b[6] = (b[6]! & 0x0f) | 0x40;
  b[8] = (b[8]! & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/* ================= formatos das respostas (só o que a tela usa; textos prontos do servidor) ================= */

export interface IndustriaDoPortal {
  id: number;
  nome: string;
  catalogo_url: string | null;
}

export interface Validacao {
  cliente: { nome: string; cidade: string | null; uf: string | null };
  industrias: IndustriaDoPortal[];
  stats: { total_pedidos: number; total_faturado_txt: string };
}

export interface PedidoDoPortal {
  pedido: string;
  oc: string | null;
  data: string;
  situacao: string;
  situacao_txt: string;
  industria: { id: number; nome: string };
  total_txt: string;
}

export interface ListaDePedidos {
  pedidos: PedidoDoPortal[];
  paginacao: { total: number; pagina: number; por_pagina: number };
}

export interface Politica {
  industria: { id: number; nome: string };
  politica: {
    tabela: string | null;
    comprador: string | null;
    frete: string | null;
    prazo: string | null;
    transportadora: string | null;
    descontos: string[];
  } | null;
}

export interface ProdutoDoCatalogo {
  codigo: string;
  nome: string | null;
  categoria: { id: number; nome: string } | null;
  embalagem: number | null;
  preco_txt: string;
}

export interface ListaDeProdutos {
  total: number;
  limite: number;
  deslocamento: number;
  produtos: ProdutoDoCatalogo[];
  categorias: { id: number; nome: string }[];
}

export interface CurvaAbc {
  resumo: {
    total_valor_txt: string;
    total_produtos: number;
    quantidade_a: number;
    quantidade_b: number;
    quantidade_c: number;
  };
  truncado: boolean;
  itens: {
    codigo: string;
    nome: string | null;
    quantidade_txt: string;
    valor_txt: string;
    pedidos: number;
    ultima_compra: string;
    pct_txt: string;
    pct_acumulado_txt: string;
    classe: string;
  }[];
}

export interface Recompra {
  itens: {
    codigo: string;
    nome: string | null;
    compras: number;
    ultima_compra: string;
    quantidade_media_txt: string;
    intervalo_dias: number;
    dias_desde_ultima: number;
    atraso_dias: number;
  }[];
}

export interface Painel {
  mensal: { mes: string; total_txt: string }[];
  esquecidos: { codigo: string; nome: string | null; ultima_compra: string }[];
  top_produtos: { codigo: string; nome: string | null; total_comprado_txt: string }[];
  sugestoes: { codigo: string; nome: string | null }[];
  ultimo_pedido: {
    dias: number;
    itens: { codigo: string; nome: string | null; quantidade_txt: string }[];
  } | null;
}

export type SituacaoDaLinha =
  | "ok"
  | "nao_encontrado"
  | "ambiguo"
  | "sem_preco"
  | "quantidade_invalida"
  | "codigo_invalido"
  | "nao_calculado";

export interface LinhaDaPrevia {
  linha: number;
  digitado: string;
  situacao: SituacaoDaLinha;
  situacao_txt: string;
  codigo: string | null;
  produto: string | null;
  quantidade_digitada_txt: string | null;
  quantidade_txt: string | null;
  arredondada: boolean;
  aviso_txt: string | null;
  preco_txt: string | null;
  total_txt: string | null;
}

export interface PreviaDaCotacao {
  previa_id: string;
  industria: { id: number; nome: string };
  tabela: string | null;
  pode_enviar: boolean;
  linhas: LinhaDaPrevia[];
  totais: {
    itens: number;
    fora: number;
    bruto_txt: string;
    liquido_txt: string;
    com_ipi_txt: string;
  };
}

export interface PedidoEnviado {
  pedido: string;
  situacao: string;
  situacao_txt: string;
  data_txt: string;
  itens: number;
  liquido_txt: string;
  com_ipi_txt: string;
  reenvio: boolean;
}

export interface TabelaDePrecos {
  representante: {
    nome: string | null;
    cnpj: string | null;
    endereco: string | null;
    bairro: string | null;
    cidade: string | null;
    uf: string | null;
    cep: string | null;
    fones: string | null;
    logotipo: string | null;
  } | null;
  cliente: { nome: string; cnpj: string | null; cidade: string | null; uf: string | null } | null;
  industria: {
    id: number;
    nome: string;
    razao_social: string | null;
    cnpj: string | null;
    logotipo: string | null;
  };
  politica: { tabela: string | null; descontos: string[] };
  itens: {
    codigo: string;
    nome: string | null;
    grupo: string;
    embalagem: number | null;
    lista_txt: string;
    preco_txt: string;
  }[];
  sem_preco: number;
  truncado: boolean;
  gerado_em: string;
}

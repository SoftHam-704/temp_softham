/**
 * FORMATO DO DOCUMENTO DO PEDIDO (F10e-1, RN-ENV-P5): um desenho, um conjunto FECHADO de parâmetros e presets com NOME.
 * Nenhum "modelo nº". Parâmetro fora da lista = 400 (`FORMATO_INVALIDO`); nada do formato escolhe coluna do banco.
 *
 * Vocabulário (lei VENDAS): nenhum parâmetro, rótulo ou preset fala de comissão.
 */
import { ErroPedido } from "../pedido.tipos";

export type Orientacao = "retrato" | "paisagem";
export type Precos = "liquido" | "bruto_liquido" | "lista_liquido";
export type Impostos = "nenhum" | "ipi" | "ipi_st";
export type Agrupar = "nenhum" | "desconto" | "grupo" | "regra_preco";
export type Ordem = "digitacao" | "codigo" | "descricao";

export const IDENTIFICACAO = [
  "complemento",
  "codigo_original",
  "conversao",
  "oc_por_linha",
] as const;
export const TOTAIS_EXTRA = ["pecas", "caixas", "peso"] as const;
export const SECOES = [
  "cobranca",
  "transportadora",
  "assinatura",
  "nao_recibo",
] as const;
export const LOGOS = ["rep", "industria"] as const;

export interface FormatoDocumento {
  orientacao: Orientacao;
  precos: Precos;
  impostos: Impostos;
  preco_com_ipi: boolean;
  identificacao: (typeof IDENTIFICACAO)[number][];
  agrupar: Agrupar;
  ordem: Ordem;
  totais_extra: (typeof TOTAIS_EXTRA)[number][];
  secoes: (typeof SECOES)[number][];
  logos: (typeof LOGOS)[number][];
  numerar_linhas: boolean;
}

/** Nomes dos presets (o Hamilton aprova os nomes nesta fase, D-ENV-02). */
export const PRESETS = {
  completo: "Completo",
  com_ipi: "Com IPI",
  sem_impostos: "Sem impostos",
  so_liquido: "Só líquido",
  por_regra_de_preco: "Por regra de preço",
} as const;
export type NomePreset = keyof typeof PRESETS;
export const PRESET_PADRAO: NomePreset = "completo";

const BASE: FormatoDocumento = {
  orientacao: "retrato",
  precos: "bruto_liquido",
  impostos: "nenhum",
  preco_com_ipi: false,
  identificacao: [],
  agrupar: "nenhum",
  ordem: "digitacao",
  totais_extra: ["pecas"],
  secoes: ["transportadora", "cobranca"],
  logos: ["rep", "industria"],
  numerar_linhas: true,
};

const DEFINICAO: Record<NomePreset, FormatoDocumento> = {
  // ≈ modelo 13 do V1 (7 dos 9 usuários do lab): paisagem, bruto + desconto + líquido, IPI e ST, complemento e OC por linha.
  completo: {
    ...BASE,
    orientacao: "paisagem",
    impostos: "ipi_st",
    identificacao: ["complemento", "oc_por_linha"],
    agrupar: "desconto",
  },
  // ≈ modelos 1/11
  com_ipi: {
    ...BASE,
    impostos: "ipi",
    preco_com_ipi: true,
    identificacao: ["codigo_original"],
    agrupar: "desconto",
  },
  // ≈ modelos 22/25
  sem_impostos: {
    ...BASE,
    identificacao: ["complemento"],
    secoes: ["transportadora", "cobranca", "assinatura"],
  },
  // ≈ modelos 4/10
  so_liquido: {
    ...BASE,
    precos: "liquido",
    identificacao: ["complemento", "conversao"],
  },
  // ≈ modelo 21: itens em blocos pela regra de preço que VALEU (só indústria com menor preço)
  por_regra_de_preco: {
    ...BASE,
    impostos: "ipi",
    agrupar: "regra_preco",
  },
};

/** Cópia do preset (o chamador pode alterar sem afetar a tabela). */
export const presetDe = (n: NomePreset): FormatoDocumento => {
  const f = DEFINICAO[n];
  return {
    ...f,
    identificacao: [...f.identificacao],
    totais_extra: [...f.totais_extra],
    secoes: [...f.secoes],
    logos: [...f.logos],
  };
};

const erro = (mensagem: string, campo: string): ErroPedido =>
  new ErroPedido("FORMATO_INVALIDO", mensagem, 400, {
    campos: [{ campo, mensagem }],
  });

const unico = (v: unknown, campo: string): string => {
  if (Array.isArray(v) || (v !== undefined && typeof v !== "string")) {
    throw erro(
      `O parâmetro «${campo}» deve vir uma vez só, como texto.`,
      campo,
    );
  }
  return String(v ?? "")
    .trim()
    .toLowerCase();
};

function escolha<T extends string>(
  v: unknown,
  campo: string,
  validos: readonly T[],
  atual: T,
): T {
  if (v === undefined) return atual;
  const s = unico(v, campo);
  if (!(validos as readonly string[]).includes(s)) {
    throw erro(
      `Valor inválido em «${campo}». Use: ${validos.join(", ")}.`,
      campo,
    );
  }
  return s as T;
}

function simNao(v: unknown, campo: string, atual: boolean): boolean {
  if (v === undefined) return atual;
  const s = unico(v, campo);
  if (s === "sim" || s === "true" || s === "1") return true;
  if (s === "nao" || s === "false" || s === "0") return false;
  throw erro(`Valor inválido em «${campo}». Use: sim, nao.`, campo);
}

function lista<T extends string>(
  v: unknown,
  campo: string,
  validos: readonly T[],
  atual: T[],
): T[] {
  if (v === undefined) return atual;
  const s = unico(v, campo);
  if (s === "") return [];
  const itens = s.split(",").map((x) => x.trim());
  for (const i of itens) {
    if (!(validos as readonly string[]).includes(i)) {
      throw erro(
        `Valor inválido em «${campo}»: ${i}. Use: ${validos.join(", ")}.`,
        campo,
      );
    }
  }
  return validos.filter((x) => itens.includes(x)); // ordem canônica, sem repetição
}

const CHAVES = new Set([
  "formato",
  "orientacao",
  "precos",
  "impostos",
  "preco_com_ipi",
  "identificacao",
  "agrupar",
  "ordem",
  "totais_extra",
  "secoes",
  "logos",
  "numerar_linhas",
]);

export interface FormatoResolvido {
  preset: NomePreset;
  /** Ajustes sobre o preset (vazio = o preset puro). */
  ajustado: boolean;
  formato: FormatoDocumento;
}

/**
 * Query -> formato efetivo. `formato=<preset>` (padrão `completo`) + ajustes pontuais por parâmetro. Qualquer chave fora
 * da lista = 400 (nada de parâmetro "solto" mudando o documento).
 */
export function resolverFormato(
  query: Record<string, unknown>,
  padrao: NomePreset = PRESET_PADRAO,
): FormatoResolvido {
  for (const k of Object.keys(query)) {
    if (!CHAVES.has(k)) throw erro(`Parâmetro desconhecido: «${k}».`, k);
  }
  const nome =
    query.formato === undefined ? padrao : unico(query.formato, "formato");
  if (!Object.prototype.hasOwnProperty.call(PRESETS, nome)) {
    throw erro(
      `Formato desconhecido. Use: ${Object.keys(PRESETS).join(", ")}.`,
      "formato",
    );
  }
  const preset = nome as NomePreset;
  const p = presetDe(preset);
  const f: FormatoDocumento = {
    orientacao: escolha(
      query.orientacao,
      "orientacao",
      ["retrato", "paisagem"],
      p.orientacao,
    ),
    precos: escolha(
      query.precos,
      "precos",
      ["liquido", "bruto_liquido", "lista_liquido"],
      p.precos,
    ),
    impostos: escolha(
      query.impostos,
      "impostos",
      ["nenhum", "ipi", "ipi_st"],
      p.impostos,
    ),
    preco_com_ipi: simNao(
      query.preco_com_ipi,
      "preco_com_ipi",
      p.preco_com_ipi,
    ),
    identificacao: lista(
      query.identificacao,
      "identificacao",
      IDENTIFICACAO,
      p.identificacao,
    ),
    agrupar: escolha(
      query.agrupar,
      "agrupar",
      ["nenhum", "desconto", "grupo", "regra_preco"],
      p.agrupar,
    ),
    ordem: escolha(
      query.ordem,
      "ordem",
      ["digitacao", "codigo", "descricao"],
      p.ordem,
    ),
    totais_extra: lista(
      query.totais_extra,
      "totais_extra",
      TOTAIS_EXTRA,
      p.totais_extra,
    ),
    secoes: lista(query.secoes, "secoes", SECOES, p.secoes),
    logos: lista(query.logos, "logos", LOGOS, p.logos),
    numerar_linhas: simNao(
      query.numerar_linhas,
      "numerar_linhas",
      p.numerar_linhas,
    ),
  };
  const ajustado = JSON.stringify(f) !== JSON.stringify(p);
  return { preset, ajustado, formato: f };
}

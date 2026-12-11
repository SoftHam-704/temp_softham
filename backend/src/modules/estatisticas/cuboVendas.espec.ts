/**
 * Validação do PEDIDO do pivot de Vendas.
 *
 * Tudo que vem do cliente passa por aqui e sai tipado ou é recusado com mensagem. Dimensão, medida e filtro só
 * valem se estiverem na LISTA BRANCA; valores de filtro são validados por tipo (inteiros, UF, data real) antes de
 * irem para o banco — e vão SEMPRE por parâmetro. Nenhum texto do cliente vira SQL.
 */
import { LISTA_BRANCA } from "./cuboVendas.listaBranca";

export class ErroDeEspec extends Error {
  constructor(
    mensagem: string,
    readonly status: 400 | 422 = 400,
  ) {
    super(mensagem);
    this.name = "ErroDeEspec";
  }
}

/** Ids de medida que o CLIENTE usa (os do motor do front). `ticket` é razão e `ultimaCompra` é camelCase. */
export const MEDIDAS_DO_CLIENTE = [
  "valor",
  "qtd",
  "pedidos",
  "clientes",
  "ultimaCompra",
  "ticket",
] as const;
export type MedidaCliente = (typeof MEDIDAS_DO_CLIENTE)[number];

/** Situações aceitas no FILTRO (o padrão da casa é só P e F — venda).
 * 🔴 COTAÇÕES (C, A, CC) NUNCA entram em mapa, de nenhum tipo (Hamilton, 2026-10-19:
 * "nunca inclua COTAÇÕES em mapas, seja qual tipo for") — cotação não é venda e inflaria
 * o número que o REP confere contra o painel. Por isso não estão na lista branca: a API
 * recusa, e não só a tela esconde.
 * L e J também ficam FORA (Hamilton, 2026-10-20: "sempre considere apenas o P e F"). */
export const SITUACOES_VALIDAS = ["P", "F"] as const;

export const LIMITES_ESPEC = {
  maxLinhas: 4,
  maxColunas: 2,
  maxDimensoes: 5,
  maxValoresPorFiltro: 500,
} as const;

export interface FiltrosCubo {
  situacoes: string[];
  data_ini?: string;
  data_fim?: string;
  /** Mesmo trecho do ano (dia-mês de data_ini a data_fim) em TODOS os anos do período: comparação justa (YTD alinhado). */
  mesmo_periodo?: boolean;
  industria?: number[];
  cliente?: number[];
  uf?: string[];
  grupo_produto?: number[];
  vendedor_autoria?: number[];
  vendedor_carteira?: number[];
  /** Filtros de TEXTO do detalhamento (drill): descer de uma rede, de uma raiz de CNPJ ou de um pedido. */
  rede?: string[];
  raiz_cnpj?: string[];
  pedido?: string[];
}

export interface EspecCubo {
  linhas: string[];
  colunas: string[];
  medidas: MedidaCliente[];
  filtros: FiltrosCubo;
}

const DIMS = new Map(LISTA_BRANCA.dimensoes.map((d) => [d.id, d]));
/** Filtros de texto livre (drill). Valor = o MESMO texto que a dimensão devolve; sempre como parâmetro, nunca no SQL. */
const FILTROS_TEXTO = ["rede", "raiz_cnpj", "pedido"] as const;
const FILTROS_INTEIROS = [
  "industria",
  "cliente",
  "grupo_produto",
  "vendedor_autoria",
  "vendedor_carteira",
] as const;
const DATA_ISO = /^\d{4}-\d{2}-\d{2}$/;

function dataReal(v: unknown, campo: string): string {
  if (typeof v !== "string" || !DATA_ISO.test(v)) {
    throw new ErroDeEspec(`"${campo}" deve ser uma data AAAA-MM-DD.`);
  }
  const d = new Date(v + "T00:00:00Z");
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v) {
    throw new ErroDeEspec(`"${campo}" não é uma data válida: ${v}.`);
  }
  return v;
}

function listaDeIds(v: unknown, campo: string): string[] {
  if (!Array.isArray(v) || v.some((x) => typeof x !== "string")) {
    throw new ErroDeEspec(`"${campo}" deve ser uma lista de ids.`);
  }
  return v as string[];
}

/** Lê e valida o corpo da requisição. Lança `ErroDeEspec` (400) em qualquer desvio. */
export function lerEspec(corpo: unknown): EspecCubo {
  if (corpo === null || typeof corpo !== "object" || Array.isArray(corpo)) {
    throw new ErroDeEspec(
      "Corpo inválido: envie um objeto com linhas, colunas, medidas e filtros.",
    );
  }
  const c = corpo as Record<string, unknown>;

  const linhas = listaDeIds(c.linhas ?? [], "linhas");
  const colunas = listaDeIds(c.colunas ?? [], "colunas");
  for (const id of [...linhas, ...colunas]) {
    if (!DIMS.has(id)) throw new ErroDeEspec(`Dimensão desconhecida: "${id}".`);
  }
  const todas = [...linhas, ...colunas];
  if (new Set(todas).size !== todas.length) {
    throw new ErroDeEspec(
      "Uma dimensão não pode aparecer duas vezes (nem em linhas e colunas ao mesmo tempo).",
    );
  }
  if (linhas.length > LIMITES_ESPEC.maxLinhas) {
    throw new ErroDeEspec(
      `No máximo ${LIMITES_ESPEC.maxLinhas} dimensões nas linhas.`,
    );
  }
  if (colunas.length > LIMITES_ESPEC.maxColunas) {
    throw new ErroDeEspec(
      `No máximo ${LIMITES_ESPEC.maxColunas} dimensões nas colunas.`,
    );
  }
  if (todas.length > LIMITES_ESPEC.maxDimensoes) {
    throw new ErroDeEspec(
      `No máximo ${LIMITES_ESPEC.maxDimensoes} dimensões no total.`,
    );
  }
  if (colunas.includes("produto")) {
    throw new ErroDeEspec(
      "Produto só pode ficar nas LINHAS (milhares de colunas não são uma tela).",
    );
  }

  const medidas = listaDeIds(c.medidas, "medidas");
  if (medidas.length === 0)
    throw new ErroDeEspec("Escolha ao menos uma medida.");
  for (const m of medidas) {
    if (!(MEDIDAS_DO_CLIENTE as readonly string[]).includes(m)) {
      throw new ErroDeEspec(`Medida desconhecida: "${m}".`);
    }
  }
  if (new Set(medidas).size !== medidas.length)
    throw new ErroDeEspec("Medida repetida.");

  /* ── filtros ─────────────────────────────────────────────────────────── */
  const bruto = c.filtros ?? {};
  if (bruto === null || typeof bruto !== "object" || Array.isArray(bruto)) {
    throw new ErroDeEspec('"filtros" deve ser um objeto.');
  }
  const f = bruto as Record<string, unknown>;
  const permitidos = new Set<string>([
    "situacoes",
    "data_ini",
    "data_fim",
    // OBSOLETO (Hamilton, 22/10/2026): o corte de "cargas históricas" deixou de existir. Consultas salvas e specs
    // antigas ainda trazem o campo: é ACEITO e IGNORADO (nunca recusado).
    "incluir_cargas",
    "mesmo_periodo",
    ...FILTROS_INTEIROS,
    "uf",
    ...FILTROS_TEXTO,
  ]);
  for (const k of Object.keys(f)) {
    if (!permitidos.has(k))
      throw new ErroDeEspec(`Filtro desconhecido: "${k}".`);
  }

  const filtros: FiltrosCubo = { situacoes: ["P", "F"] };
  if (f.situacoes !== undefined) {
    const s = listaDeIds(f.situacoes, "situacoes");
    if (s.length === 0)
      throw new ErroDeEspec("Escolha ao menos uma situação de pedido.");
    for (const x of s) {
      if (!(SITUACOES_VALIDAS as readonly string[]).includes(x)) {
        throw new ErroDeEspec(`Situação de pedido desconhecida: "${x}".`);
      }
    }
    filtros.situacoes = [...new Set(s)];
  }
  if (f.data_ini !== undefined)
    filtros.data_ini = dataReal(f.data_ini, "data_ini");
  if (f.data_fim !== undefined)
    filtros.data_fim = dataReal(f.data_fim, "data_fim");
  if (
    filtros.data_ini &&
    filtros.data_fim &&
    filtros.data_ini > filtros.data_fim
  ) {
    throw new ErroDeEspec(
      "O período está invertido: data_ini é depois de data_fim.",
    );
  }
  if (f.mesmo_periodo !== undefined) {
    if (typeof f.mesmo_periodo !== "boolean")
      throw new ErroDeEspec('"mesmo_periodo" deve ser verdadeiro ou falso.');
    if (f.mesmo_periodo) {
      if (!(filtros.data_ini && filtros.data_fim))
        throw new ErroDeEspec(
          '"Mesmo período em todos os anos" exige período (data_ini e data_fim).',
          422,
        );
      if (filtros.data_ini.slice(5) > filtros.data_fim.slice(5))
        throw new ErroDeEspec(
          "O período cruza a virada do ano (ex.: 01/11 a 31/03): não dá para alinhar o mesmo trecho em cada ano.",
          422,
        );
      filtros.mesmo_periodo = true;
    }
  }
  for (const campo of FILTROS_INTEIROS) {
    const v = f[campo];
    if (v === undefined) continue;
    if (
      !Array.isArray(v) ||
      v.length === 0 ||
      v.length > LIMITES_ESPEC.maxValoresPorFiltro
    ) {
      throw new ErroDeEspec(
        `"${campo}" deve ser uma lista de 1 a ${LIMITES_ESPEC.maxValoresPorFiltro} números.`,
      );
    }
    if (v.some((x) => !Number.isSafeInteger(x))) {
      throw new ErroDeEspec(`"${campo}" aceita só números inteiros.`);
    }
    filtros[campo] = [...new Set(v as number[])];
  }
  if (f.uf !== undefined) {
    const v = f.uf;
    if (!Array.isArray(v) || v.length === 0 || v.length > 40) {
      throw new ErroDeEspec('"uf" deve ser uma lista de 1 a 40 siglas.');
    }
    if (v.some((x) => typeof x !== "string" || !/^[A-Za-z]{2}$/.test(x))) {
      throw new ErroDeEspec('"uf" aceita só siglas de duas letras.');
    }
    filtros.uf = [...new Set((v as string[]).map((x) => x.toUpperCase()))];
  }

  for (const campo of FILTROS_TEXTO) {
    const v = f[campo];
    if (v === undefined) continue;
    if (
      !Array.isArray(v) ||
      v.length === 0 ||
      v.length > LIMITES_ESPEC.maxValoresPorFiltro
    ) {
      throw new ErroDeEspec(
        `"${campo}" deve ser uma lista de 1 a ${LIMITES_ESPEC.maxValoresPorFiltro} textos.`,
      );
    }
    if (
      v.some((x) => typeof x !== "string" || x.length === 0 || x.length > 120)
    ) {
      throw new ErroDeEspec(
        `"${campo}" aceita só textos de 1 a 120 caracteres.`,
      );
    }
    filtros[campo] = [...new Set(v as string[])];
  }

  /* ── requisitos de cada dimensão (ex.: produto exige indústria e período) ── */
  for (const id of todas) {
    const req = DIMS.get(id)!.requer;
    if (!req) continue;
    for (const r of req.filtros) {
      if (r === "periodo" && !(filtros.data_ini && filtros.data_fim)) {
        throw new ErroDeEspec(
          `"${DIMS.get(id)!.rotulo}" exige período (data_ini e data_fim).`,
          422,
        );
      }
      if (r === "industria" && !filtros.industria) {
        throw new ErroDeEspec(
          `"${DIMS.get(id)!.rotulo}" exige filtrar por indústria.`,
          422,
        );
      }
    }
  }

  return { linhas, colunas, medidas: medidas as MedidaCliente[], filtros };
}

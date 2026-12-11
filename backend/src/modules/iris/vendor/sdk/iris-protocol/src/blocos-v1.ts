/**
 * Validador **estrito** do evento `blocos_v1` (contrato rev. 3, §2.2 a §2.6).
 *
 * Duas regras de projeto, herdadas do validador do protocolo antigo:
 *
 * 1. **Nunca devolve nem registra conteúdo do payload.** A recusa carrega só o
 *    código (`{ ok: false, error: { code } }`), para que o chamador correlacione
 *    a falha sem que dado de cliente entre em log (§2.6).
 * 2. **Chave a mais reprova.** É o que barra `accent`, `icon`, `weight` e
 *    `fading` vindos do produtor: aparência não é do fio (D-26, D-29).
 *
 * O que este arquivo **não** faz, de propósito: não julga se `nota` afirma
 * número de dado (D-25). Um texto de nota pode citar a pergunta do REP com um
 * número dentro, então dígito em `nota` não reprova aqui — essa regra é do
 * servidor do V2 e da conformidade da casca.
 */
import {
  IRIS_BLOCOS_CARTEIRAS,
  IRIS_BLOCOS_EIXOS,
  IRIS_BLOCOS_FORMAS_PEDIDAS,
  IRIS_BLOCOS_FORMAS_PEDIDAS_MEDIDOR,
  IRIS_BLOCOS_FORMATOS,
  IRIS_BLOCOS_IMPORTANCIAS,
  IRIS_BLOCOS_MODOS_FONTE,
  IRIS_BLOCOS_NATUREZAS,
  IRIS_BLOCOS_PAPEIS_COLUNA,
  IRIS_BLOCOS_PEDIDOS,
  IRIS_BLOCOS_SENTIDOS,
  IRIS_BLOCOS_TIPOS,
  IRIS_BLOCOS_TONS,
  IRIS_BLOCOS_VERSAO,
} from "../../iris-contracts/src/index.js";
import type {
  Bloco,
  Carteira,
  ColunaRelacao,
  DadosGap,
  DadosGrafico,
  DadosGraficoMedidor,
  DadosGraficoSeries,
  DadosLista,
  DadosMetrica,
  DadosNota,
  DadosRelacao,
  Eixo,
  EscopoFonte,
  FormaPedida,
  FormaPedidaMedidor,
  Fonte,
  FormatoValor,
  ImpactoGap,
  Importancia,
  IrisBlocosV1Evento,
  ItemLista,
  MedidaGap,
  Medidor,
  ModoFonte,
  Natureza,
  PapelColuna,
  Pedido,
  Periodo,
  Ressalva,
  Sentido,
  SerieGrafico,
  Situacao,
  TipoBloco,
  Tom,
  Valor,
  Variacao,
} from "../../iris-contracts/src/index.js";
import {
  hasOnlyKeys,
  isCalendarDate,
  isExactRecord,
  isIsoDate,
  isRecord,
  isSafeText,
  isStringIn,
} from "./comum.js";

/** Códigos de recusa. Nenhum carrega conteúdo: só o código viaja. */
export type IrisBlocosErro =
  | "envelope_invalido"
  | "versao_nao_suportada"
  | "bloco_invalido"
  | "dados_invalidos"
  | "fonte_invalida"
  | "fonte_inexistente"
  | "id_duplicado"
  | "mais_de_um_principal"
  | "conteudo_inseguro";

export type IrisBlocosV1Resultado =
  | { readonly ok: true; readonly value: IrisBlocosV1Evento }
  | { readonly ok: false; readonly error: { readonly code: IrisBlocosErro } };

const tipos = new Set<TipoBloco>(IRIS_BLOCOS_TIPOS);
const formatos = new Set<FormatoValor>(IRIS_BLOCOS_FORMATOS);
const tons = new Set<Tom>(IRIS_BLOCOS_TONS);
const importancias = new Set<Importancia>(IRIS_BLOCOS_IMPORTANCIAS);
const naturezas = new Set<Natureza>(IRIS_BLOCOS_NATUREZAS);
const pedidos = new Set<Pedido>(IRIS_BLOCOS_PEDIDOS);
const eixos = new Set<Eixo>(IRIS_BLOCOS_EIXOS);
const formasPedidas = new Set<FormaPedida>(IRIS_BLOCOS_FORMAS_PEDIDAS);
const formasPedidasMedidor = new Set<FormaPedidaMedidor>(IRIS_BLOCOS_FORMAS_PEDIDAS_MEDIDOR);
const modosFonte = new Set<ModoFonte>(IRIS_BLOCOS_MODOS_FONTE);
const carteiras = new Set<Carteira>(IRIS_BLOCOS_CARTEIRAS);
const papeis = new Set<PapelColuna>(IRIS_BLOCOS_PAPEIS_COLUNA);
const sentidos = new Set<Sentido>(IRIS_BLOCOS_SENTIDOS);

/** Chaves do bloco: 8 obrigatórias + 3 opcionais. Qualquer outra reprova (R3). */
const CHAVES_BLOCO = [
  "id", "tipo", "titulo", "subtitulo", "importancia", "fonte",
  "natureza", "pedido", "ressalva", "situacao", "dados",
] as const;
const CHAVES_BLOCO_OBRIGATORIAS = ["id", "tipo", "titulo", "importancia", "fonte", "natureza", "pedido", "dados"] as const;

/** Chaves da fonte: 8 obrigatórias + 2 opcionais (R11). */
const CHAVES_FONTE = [
  "id", "modo", "origem", "ferramentas", "medido_em", "dados_ate",
  "periodo", "escopo", "linhagem", "limitacao",
] as const;
const CHAVES_FONTE_OBRIGATORIAS = ["id", "modo", "origem", "ferramentas", "medido_em", "periodo", "escopo", "linhagem"] as const;

/** Campos do envelope que todo bloco repete, independentes do `tipo`. */
interface CamposComuns {
  readonly id: string;
  readonly titulo: string;
  readonly subtitulo?: string;
  readonly importancia: Importancia;
  readonly fonte: string;
  readonly natureza: Natureza;
  readonly pedido: Pedido;
  readonly ressalva?: Ressalva;
  readonly situacao?: Situacao;
}

/** Leitura interna: ou o valor lido, ou o código que a recusa carrega. */
type Leitura<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly code: IrisBlocosErro };

/**
 * Valida um evento `blocos_v1` completo: envelope, versão, fontes, blocos,
 * ligação bloco→fonte, unicidade de `id` e o teto de um `principal` por turno.
 */
export function parseIrisBlocosV1(input: unknown): IrisBlocosV1Resultado {
  // R1 — envelope com chaves exatas; `blocos` e `fontes` são arrays.
  if (!isExactRecord(input, ["versao", "blocos", "fontes"])) return recusa("envelope_invalido");
  if (!Array.isArray(input.blocos) || !Array.isArray(input.fontes)) return recusa("envelope_invalido");

  // F2 (§2.3.2) — evento sem bloco não sai: sem bloco, o servidor não emite o evento.
  if (input.blocos.length === 0) return recusa("envelope_invalido");

  // R2 — versão suportada.
  if (input.versao !== IRIS_BLOCOS_VERSAO) return recusa("versao_nao_suportada");

  // R11 — cada fonte, com chaves exatas e campos fechados.
  const fontes: Fonte[] = [];
  for (const bruta of input.fontes) {
    const lida = lerFonte(bruta);
    if (!lida.ok) return recusa(lida.code);
    fontes.push(lida.value);
  }

  // R3–R10 e R15 — cada bloco.
  const blocos: Bloco[] = [];
  for (const bruto of input.blocos) {
    const lido = lerBloco(bruto);
    if (!lido.ok) return recusa(lido.code);
    blocos.push(lido.value);
  }

  // R13 — `id` único entre os blocos e entre as fontes.
  if (temIdRepetido(blocos.map((b) => b.id)) || temIdRepetido(fontes.map((f) => f.id))) return recusa("id_duplicado");

  // R12 — todo `bloco.fonte` aponta para uma fonte do mesmo evento.
  const idsDeFonte = new Set(fontes.map((f) => f.id));
  if (blocos.some((b) => !idsDeFonte.has(b.fonte))) return recusa("fonte_inexistente");

  // R14 — no máximo um `principal` por turno.
  if (blocos.filter((b) => b.importancia === "principal").length > 1) return recusa("mais_de_um_principal");

  return { ok: true, value: { versao: IRIS_BLOCOS_VERSAO, blocos, fontes } };
}

function lerBloco(input: unknown): Leitura<Bloco> {
  // R3 — chaves exatas: as 8 obrigatórias presentes, nenhuma a mais que as 11.
  if (!isRecord(input)) return falha("bloco_invalido");
  if (!hasOnlyKeys(input, CHAVES_BLOCO)) return falha("bloco_invalido");
  for (const chave of CHAVES_BLOCO_OBRIGATORIAS) {
    if (!(chave in input)) return falha("bloco_invalido");
  }

  // R4 — `tipo` é valor fechado; sem ele não há como escolher o `dados`.
  if (!isStringIn(input.tipo, tipos)) return falha("bloco_invalido");
  const tipo = input.tipo;

  // R4, R15 — os campos comuns ao envelope de todo bloco.
  const comuns = lerCamposComuns(input);
  if (!comuns.ok) return comuns;
  const c = comuns.value;

  // R5 a R10 e R15 — o `dados` do tipo, com chaves exatas do seu tipo.
  switch (tipo) {
    case "metrica": {
      const dados = lerDadosMetrica(input.dados);
      return dados.ok ? ok({ ...c, tipo, dados: dados.value }) : dados;
    }
    case "lista": {
      const dados = lerDadosLista(input.dados);
      return dados.ok ? ok({ ...c, tipo, dados: dados.value }) : dados;
    }
    case "grafico": {
      const dados = lerDadosGrafico(input.dados);
      return dados.ok ? ok({ ...c, tipo, dados: dados.value }) : dados;
    }
    case "relacao": {
      const dados = lerDadosRelacao(input.dados);
      return dados.ok ? ok({ ...c, tipo, dados: dados.value }) : dados;
    }
    case "gap": {
      const dados = lerDadosGap(input.dados);
      return dados.ok ? ok({ ...c, tipo, dados: dados.value }) : dados;
    }
    case "nota": {
      const dados = lerDadosNota(input.dados);
      return dados.ok ? ok({ ...c, tipo, dados: dados.value }) : dados;
    }
  }
}

function lerCamposComuns(input: Record<string, unknown>): Leitura<CamposComuns> {
  // R4 — valores fechados de `importancia`, `natureza` e `pedido`.
  if (!isStringIn(input.importancia, importancias)) return falha("bloco_invalido");
  if (!isStringIn(input.natureza, naturezas)) return falha("bloco_invalido");
  if (!isStringIn(input.pedido, pedidos)) return falha("bloco_invalido");

  // R15 — todo texto passa pela regra de texto seguro.
  if (typeof input.id !== "string" || typeof input.titulo !== "string" || typeof input.fonte !== "string") return falha("bloco_invalido");
  if (!isSafeText(input.id) || !isSafeText(input.titulo) || !isSafeText(input.fonte)) return falha("conteudo_inseguro");

  let subtitulo: string | undefined;
  if (input.subtitulo !== undefined) {
    if (typeof input.subtitulo !== "string") return falha("bloco_invalido");
    if (!isSafeText(input.subtitulo)) return falha("conteudo_inseguro");
    subtitulo = input.subtitulo;
  }

  let ressalva: Ressalva | undefined;
  if (input.ressalva !== undefined) {
    const lida = lerRessalva(input.ressalva);
    if (!lida.ok) return lida;
    ressalva = lida.value;
  }

  // R4 — `situacao.tone` é valor fechado.
  let situacao: Situacao | undefined;
  if (input.situacao !== undefined) {
    const lida = lerSituacao(input.situacao);
    if (!lida.ok) return lida;
    situacao = lida.value;
  }

  return ok({
    id: input.id,
    titulo: input.titulo,
    importancia: input.importancia,
    fonte: input.fonte,
    natureza: input.natureza,
    pedido: input.pedido,
    ...(subtitulo === undefined ? {} : { subtitulo }),
    ...(ressalva === undefined ? {} : { ressalva }),
    ...(situacao === undefined ? {} : { situacao }),
  });
}

function lerSituacao(input: unknown): Leitura<Situacao> {
  if (!isExactRecord(input, ["code", "label", "tone"])) return falha("bloco_invalido");
  if (typeof input.code !== "string" || typeof input.label !== "string") return falha("bloco_invalido");
  if (!isSafeText(input.code) || !isSafeText(input.label)) return falha("conteudo_inseguro");
  if (!isStringIn(input.tone, tons)) return falha("bloco_invalido");
  return ok({ code: input.code, label: input.label, tone: input.tone });
}

function lerRessalva(input: unknown): Leitura<Ressalva> {
  if (!isRecord(input)) return falha("bloco_invalido");
  if (!hasOnlyKeys(input, ["scope", "caveat"])) return falha("bloco_invalido");
  // F4 (§2.3.2) — `ressalva` tem pelo menos um campo. Sem nenhum, o servidor não manda a chave.
  if (input.scope === undefined && input.caveat === undefined) return falha("bloco_invalido");
  let scope: string | undefined;
  if (input.scope !== undefined) {
    if (typeof input.scope !== "string") return falha("bloco_invalido");
    if (!isSafeText(input.scope)) return falha("conteudo_inseguro");
    scope = input.scope;
  }
  let caveat: string | undefined;
  if (input.caveat !== undefined) {
    if (typeof input.caveat !== "string") return falha("bloco_invalido");
    if (!isSafeText(input.caveat)) return falha("conteudo_inseguro");
    caveat = input.caveat;
  }
  return ok({ ...(scope === undefined ? {} : { scope }), ...(caveat === undefined ? {} : { caveat }) });
}

/** R6 — `Valor` é `{ numero, formato }`, com `numero` finito. Número em texto reprova (D-18). */
function lerValor(input: unknown): Leitura<Valor> {
  if (!isExactRecord(input, ["numero", "formato"])) return falha("dados_invalidos");
  if (typeof input.numero !== "number" || !Number.isFinite(input.numero)) return falha("dados_invalidos");
  if (!isStringIn(input.formato, formatos)) return falha("dados_invalidos");
  return ok({ numero: input.numero, formato: input.formato });
}

function lerDadosMetrica(input: unknown): Leitura<DadosMetrica> {
  if (!isRecord(input)) return falha("dados_invalidos");
  if (!hasOnlyKeys(input, ["valor", "variacao", "serie"])) return falha("dados_invalidos");
  if (!("valor" in input)) return falha("dados_invalidos");

  const valor = lerValor(input.valor);
  if (!valor.ok) return valor;

  // R7 — `variacao.sentido` é `alta`/`baixa`.
  let variacao: Variacao | undefined;
  if (input.variacao !== undefined) {
    const lida = lerVariacao(input.variacao);
    if (!lida.ok) return lida;
    variacao = lida.value;
  }

  let serie: number[] | undefined;
  if (input.serie !== undefined) {
    if (!Array.isArray(input.serie)) return falha("dados_invalidos");
    const numeros: number[] = [];
    for (const n of input.serie) {
      if (typeof n !== "number" || !Number.isFinite(n)) return falha("dados_invalidos");
      numeros.push(n);
    }
    serie = numeros;
  }

  return ok({
    valor: valor.value,
    ...(variacao === undefined ? {} : { variacao }),
    ...(serie === undefined ? {} : { serie }),
  });
}

function lerVariacao(input: unknown): Leitura<Variacao> {
  if (!isExactRecord(input, ["numero", "formato", "sentido"])) return falha("dados_invalidos");
  if (typeof input.numero !== "number" || !Number.isFinite(input.numero)) return falha("dados_invalidos");
  if (!isStringIn(input.formato, formatos)) return falha("dados_invalidos");
  if (!isStringIn(input.sentido, sentidos)) return falha("dados_invalidos");
  return ok({ numero: input.numero, formato: input.formato, sentido: input.sentido });
}

function lerDadosLista(input: unknown): Leitura<DadosLista> {
  if (!isExactRecord(input, ["itens"])) return falha("dados_invalidos");
  if (!Array.isArray(input.itens)) return falha("dados_invalidos");

  const itens: ItemLista[] = [];
  for (const bruto of input.itens) {
    if (!isRecord(bruto)) return falha("dados_invalidos");
    if (!hasOnlyKeys(bruto, ["rotulo", "detalhe", "situacao"])) return falha("dados_invalidos");
    if (!("rotulo" in bruto) || !("detalhe" in bruto)) return falha("dados_invalidos");
    if (typeof bruto.rotulo !== "string" || typeof bruto.detalhe !== "string") return falha("dados_invalidos");
    if (!isSafeText(bruto.rotulo) || !isSafeText(bruto.detalhe)) return falha("conteudo_inseguro");
    // R7 — a situação do item usa o mesmo `Tom` dos blocos (D-21).
    let situacao: Tom | undefined;
    if (bruto.situacao !== undefined) {
      if (!isStringIn(bruto.situacao, tons)) return falha("dados_invalidos");
      situacao = bruto.situacao;
    }
    itens.push({ rotulo: bruto.rotulo, detalhe: bruto.detalhe, ...(situacao === undefined ? {} : { situacao }) });
  }
  // F3 (§2.3.2) — nada vazio dentro do bloco: lista com pelo menos 1 item.
  if (itens.length === 0) return falha("dados_invalidos");
  return ok({ itens });
}

/**
 * Duas formas, distinguidas pelas chaves (§2.3.1 rev. 3.2): com `medidor` é a
 * forma de medidor; sem ele, a de séries. Misturar as duas reprova sozinho,
 * porque as chaves exatas de cada forma não aceitam as da outra.
 */
function lerDadosGrafico(input: unknown): Leitura<DadosGrafico> {
  if (!isRecord(input)) return falha("dados_invalidos");
  if ("medidor" in input) return lerGraficoMedidor(input);
  return lerGraficoSeries(input);
}

/** Forma de séries: `eixo`, `categorias` e `series`, com `formaPedida` opcional. */
function lerGraficoSeries(input: Record<string, unknown>): Leitura<DadosGraficoSeries> {
  if (!hasOnlyKeys(input, ["eixo", "formaPedida", "categorias", "series"])) return falha("dados_invalidos");
  if (!("eixo" in input) || !("categorias" in input) || !("series" in input)) return falha("dados_invalidos");

  // R8 — `eixo` e `formaPedida` são valores fechados. `medidor` não é forma pedida aqui (rev. 3.2).
  if (!isStringIn(input.eixo, eixos)) return falha("dados_invalidos");
  const eixo = input.eixo;

  let formaPedida: FormaPedida | undefined;
  if (input.formaPedida !== undefined) {
    if (!isStringIn(input.formaPedida, formasPedidas)) return falha("dados_invalidos");
    formaPedida = input.formaPedida;
  }

  if (!Array.isArray(input.categorias)) return falha("dados_invalidos");
  const categorias: string[] = [];
  for (const categoria of input.categorias) {
    if (typeof categoria !== "string") return falha("dados_invalidos");
    if (!isSafeText(categoria)) return falha("conteudo_inseguro");
    categorias.push(categoria);
  }
  // F3 (§2.3.2) — nada vazio dentro do bloco: gráfico de séries com pelo menos 1 categoria.
  if (categorias.length === 0) return falha("dados_invalidos");

  if (!Array.isArray(input.series)) return falha("dados_invalidos");
  const series: SerieGrafico[] = [];
  for (const bruta of input.series) {
    if (!isExactRecord(bruta, ["rotulo", "valores", "formato"])) return falha("dados_invalidos");
    if (typeof bruta.rotulo !== "string") return falha("dados_invalidos");
    if (!isSafeText(bruta.rotulo)) return falha("conteudo_inseguro");
    if (!Array.isArray(bruta.valores)) return falha("dados_invalidos");
    const valores: number[] = [];
    for (const n of bruta.valores) {
      if (typeof n !== "number" || !Number.isFinite(n)) return falha("dados_invalidos");
      valores.push(n);
    }
    // R8 — cada série tem tantos valores quantas categorias.
    if (valores.length !== categorias.length) return falha("dados_invalidos");
    if (!isStringIn(bruta.formato, formatos)) return falha("dados_invalidos");
    series.push({ rotulo: bruta.rotulo, valores, formato: bruta.formato });
  }
  // F3 (§2.3.2) — nada vazio dentro do bloco: gráfico de séries com pelo menos 1 série.
  if (series.length === 0) return falha("dados_invalidos");

  return ok({
    eixo,
    categorias,
    series,
    ...(formaPedida === undefined ? {} : { formaPedida }),
  });
}

/**
 * Forma de medidor: o número mora no `medidor`, sem categoria nem série duplicando
 * o valor (rev. 3.2). `formaPedida`, se vier, só pode ser `"medidor"`.
 */
function lerGraficoMedidor(input: Record<string, unknown>): Leitura<DadosGraficoMedidor> {
  if (!hasOnlyKeys(input, ["medidor", "formaPedida"])) return falha("dados_invalidos");

  let formaPedida: FormaPedidaMedidor | undefined;
  if (input.formaPedida !== undefined) {
    if (!isStringIn(input.formaPedida, formasPedidasMedidor)) return falha("dados_invalidos");
    formaPedida = input.formaPedida;
  }

  const medidor = lerMedidor(input.medidor);
  if (!medidor.ok) return medidor;

  return ok({
    medidor: medidor.value,
    ...(formaPedida === undefined ? {} : { formaPedida }),
  });
}

/** R8 — `medidor` com `min < max`. */
function lerMedidor(input: unknown): Leitura<Medidor> {
  if (!isRecord(input)) return falha("dados_invalidos");
  if (!hasOnlyKeys(input, ["min", "max", "valor", "alvo", "formato"])) return falha("dados_invalidos");
  if (!("min" in input) || !("max" in input) || !("valor" in input) || !("formato" in input)) return falha("dados_invalidos");
  if (typeof input.min !== "number" || !Number.isFinite(input.min)) return falha("dados_invalidos");
  if (typeof input.max !== "number" || !Number.isFinite(input.max)) return falha("dados_invalidos");
  if (!(input.min < input.max)) return falha("dados_invalidos");
  if (typeof input.valor !== "number" || !Number.isFinite(input.valor)) return falha("dados_invalidos");
  if (!isStringIn(input.formato, formatos)) return falha("dados_invalidos");

  let alvo: number | undefined;
  if (input.alvo !== undefined) {
    if (typeof input.alvo !== "number" || !Number.isFinite(input.alvo)) return falha("dados_invalidos");
    alvo = input.alvo;
  }
  return ok({
    min: input.min,
    max: input.max,
    valor: input.valor,
    formato: input.formato,
    ...(alvo === undefined ? {} : { alvo }),
  });
}

function lerDadosRelacao(input: unknown): Leitura<DadosRelacao> {
  if (!isRecord(input)) return falha("dados_invalidos");
  if (!hasOnlyKeys(input, ["colunas", "linhas", "total"])) return falha("dados_invalidos");
  if (!("colunas" in input) || !("linhas" in input) || !("total" in input)) return falha("dados_invalidos");

  if (!Array.isArray(input.colunas)) return falha("dados_invalidos");
  const colunas: ColunaRelacao[] = [];
  const formatoPorChave = new Map<string, FormatoValor>();
  for (const bruta of input.colunas) {
    if (!isRecord(bruta)) return falha("dados_invalidos");
    if (!hasOnlyKeys(bruta, ["chave", "rotulo", "formato", "papel"])) return falha("dados_invalidos");
    if (!("chave" in bruta) || !("rotulo" in bruta) || !("formato" in bruta)) return falha("dados_invalidos");
    if (typeof bruta.chave !== "string" || typeof bruta.rotulo !== "string") return falha("dados_invalidos");
    if (!isSafeText(bruta.chave) || !isSafeText(bruta.rotulo)) return falha("conteudo_inseguro");
    if (!isStringIn(bruta.formato, formatos)) return falha("dados_invalidos");
    // R9 — `chave` de coluna única.
    if (formatoPorChave.has(bruta.chave)) return falha("dados_invalidos");
    formatoPorChave.set(bruta.chave, bruta.formato);
    let papel: PapelColuna | undefined;
    if (bruta.papel !== undefined) {
      if (!isStringIn(bruta.papel, papeis)) return falha("dados_invalidos");
      papel = bruta.papel;
    }
    colunas.push({
      chave: bruta.chave,
      rotulo: bruta.rotulo,
      formato: bruta.formato,
      ...(papel === undefined ? {} : { papel }),
    });
  }

  // F3 (§2.3.2) — nada vazio dentro do bloco: relação com pelo menos 1 coluna.
  if (colunas.length === 0) return falha("dados_invalidos");

  if (!Array.isArray(input.linhas)) return falha("dados_invalidos");
  const linhas: Record<string, string | number | null>[] = [];
  for (const bruta of input.linhas) {
    if (!isRecord(bruta)) return falha("dados_invalidos");
    // F5 (§2.3.2) — a linha traz exatamente as chaves das colunas. Omitir não é o
    // mesmo que «sem valor»: ausente vai como `null`. Chave a mais também reprova.
    if (Object.keys(bruta).length !== formatoPorChave.size) return falha("dados_invalidos");
    const linha: Record<string, string | number | null> = {};
    for (const [chave, formato] of formatoPorChave) {
      if (!(chave in bruta)) return falha("dados_invalidos");
      const celula = lerCelula(bruta[chave], formato);
      if (!celula.ok) return celula;
      linha[chave] = celula.value;
    }
    linhas.push(linha);
  }

  // R9 — `total` inteiro ≥ `linhas.length` (D-24).
  if (typeof input.total !== "number" || !Number.isSafeInteger(input.total)) return falha("dados_invalidos");
  if (input.total < linhas.length) return falha("dados_invalidos");
  // F3 (§2.3.2) — zero linhas é permitido (resposta «nenhum») e, nesse caso, `total` é 0.
  if (linhas.length === 0 && input.total !== 0) return falha("dados_invalidos");

  return ok({ colunas, linhas, total: input.total });
}

/** R9 — célula compatível com o `formato` da coluna. F5: `null` = sem valor, em qualquer formato. */
function lerCelula(valor: unknown, formato: FormatoValor): Leitura<string | number | null> {
  if (valor === null) return ok(null);
  switch (formato) {
    case "data":
      return isCalendarDate(valor) ? ok(valor) : falha("dados_invalidos");
    case "inteiro":
      return typeof valor === "number" && Number.isSafeInteger(valor) ? ok(valor) : falha("dados_invalidos");
    case "decimal":
    case "moeda_brl":
    case "percentual":
      return typeof valor === "number" && Number.isFinite(valor) ? ok(valor) : falha("dados_invalidos");
    case "texto":
      if (typeof valor !== "string") return falha("dados_invalidos");
      return isSafeText(valor) ? ok(valor) : falha("conteudo_inseguro");
  }
}

function lerDadosGap(input: unknown): Leitura<DadosGap> {
  if (!isRecord(input)) return falha("dados_invalidos");
  if (!hasOnlyKeys(input, ["observado", "esperado", "impacto"])) return falha("dados_invalidos");
  // R10 — `observado` e `esperado` são obrigatórios.
  if (!("observado" in input) || !("esperado" in input)) return falha("dados_invalidos");

  const observado = lerMedidaGap(input.observado);
  if (!observado.ok) return observado;
  const esperado = lerMedidaGap(input.esperado);
  if (!esperado.ok) return esperado;

  let impacto: ImpactoGap | undefined;
  if (input.impacto !== undefined) {
    const lido = lerImpactoGap(input.impacto);
    if (!lido.ok) return lido;
    impacto = lido.value;
  }

  return ok({
    observado: observado.value,
    esperado: esperado.value,
    ...(impacto === undefined ? {} : { impacto }),
  });
}

/** R10 — cada medida tem `valor` e `rotulo`; `de` (o denominador) é opcional. */
function lerMedidaGap(input: unknown): Leitura<MedidaGap> {
  if (!isRecord(input)) return falha("dados_invalidos");
  if (!hasOnlyKeys(input, ["valor", "de", "rotulo"])) return falha("dados_invalidos");
  if (!("valor" in input) || !("rotulo" in input)) return falha("dados_invalidos");

  const valor = lerValor(input.valor);
  if (!valor.ok) return valor;
  if (typeof input.rotulo !== "string") return falha("dados_invalidos");
  if (!isSafeText(input.rotulo)) return falha("conteudo_inseguro");

  let de: Valor | undefined;
  if (input.de !== undefined) {
    const lido = lerValor(input.de);
    if (!lido.ok) return lido;
    de = lido.value;
  }
  return ok({ valor: valor.value, rotulo: input.rotulo, ...(de === undefined ? {} : { de }) });
}

function lerImpactoGap(input: unknown): Leitura<ImpactoGap> {
  if (!isRecord(input)) return falha("dados_invalidos");
  if (!hasOnlyKeys(input, ["valor", "rotulo"])) return falha("dados_invalidos");
  if (!("valor" in input)) return falha("dados_invalidos");
  const valor = lerValor(input.valor);
  if (!valor.ok) return valor;
  let rotulo: string | undefined;
  if (input.rotulo !== undefined) {
    if (typeof input.rotulo !== "string") return falha("dados_invalidos");
    if (!isSafeText(input.rotulo)) return falha("conteudo_inseguro");
    rotulo = input.rotulo;
  }
  return ok({ valor: valor.value, ...(rotulo === undefined ? {} : { rotulo }) });
}

/**
 * R15 — `nota` é texto do servidor. Passa pela regra de texto seguro, mas
 * dígito não reprova: a nota pode citar a pergunta do REP com número dentro.
 */
function lerDadosNota(input: unknown): Leitura<DadosNota> {
  if (!isExactRecord(input, ["texto"])) return falha("dados_invalidos");
  if (typeof input.texto !== "string") return falha("dados_invalidos");
  if (!isSafeText(input.texto)) return falha("conteudo_inseguro");
  return ok({ texto: input.texto });
}

/** R11 — `Fonte` com chaves exatas e campos fechados. */
function lerFonte(input: unknown): Leitura<Fonte> {
  if (!isRecord(input)) return falha("fonte_invalida");
  if (!hasOnlyKeys(input, CHAVES_FONTE)) return falha("fonte_invalida");
  for (const chave of CHAVES_FONTE_OBRIGATORIAS) {
    if (!(chave in input)) return falha("fonte_invalida");
  }

  if (typeof input.id !== "string" || typeof input.origem !== "string" || typeof input.linhagem !== "string") return falha("fonte_invalida");
  if (!isSafeText(input.id) || !isSafeText(input.origem) || !isSafeText(input.linhagem)) return falha("conteudo_inseguro");
  if (!isStringIn(input.modo, modosFonte)) return falha("fonte_invalida");

  // R11 — `ferramentas` não vazia.
  if (!Array.isArray(input.ferramentas) || input.ferramentas.length === 0) return falha("fonte_invalida");
  const ferramentas: string[] = [];
  for (const ferramenta of input.ferramentas) {
    if (typeof ferramenta !== "string") return falha("fonte_invalida");
    if (!isSafeText(ferramenta)) return falha("conteudo_inseguro");
    ferramentas.push(ferramenta);
  }

  // R11 — `medido_em` ISO; `dados_ate` opcional `AAAA-MM-DD`.
  // F1 (§2.3.2) — só UTC com `Z`; deslocamento como `-03:00` reprova. Quem garante é o `isIsoDate`.
  if (!isIsoDate(input.medido_em)) return falha("fonte_invalida");
  let dadosAte: string | undefined;
  if (input.dados_ate !== undefined) {
    if (!isCalendarDate(input.dados_ate)) return falha("fonte_invalida");
    dadosAte = input.dados_ate;
  }

  const periodo = lerPeriodo(input.periodo);
  if (!periodo.ok) return periodo;
  const escopo = lerEscopo(input.escopo);
  if (!escopo.ok) return escopo;

  let limitacao: string | undefined;
  if (input.limitacao !== undefined) {
    if (typeof input.limitacao !== "string") return falha("fonte_invalida");
    if (!isSafeText(input.limitacao)) return falha("conteudo_inseguro");
    limitacao = input.limitacao;
  }

  return ok({
    id: input.id,
    modo: input.modo,
    origem: input.origem,
    ferramentas,
    medido_em: input.medido_em,
    periodo: periodo.value,
    escopo: escopo.value,
    linhagem: input.linhagem,
    ...(dadosAte === undefined ? {} : { dados_ate: dadosAte }),
    ...(limitacao === undefined ? {} : { limitacao }),
  });
}

/** R11 — `periodo` é `{de, ate, fuso}` com `de ≤ ate`, ou `{em}`. */
function lerPeriodo(input: unknown): Leitura<Periodo> {
  if (!isRecord(input)) return falha("fonte_invalida");
  if ("em" in input) {
    if (!isExactRecord(input, ["em"])) return falha("fonte_invalida");
    return isIsoDate(input.em) ? ok({ em: input.em }) : falha("fonte_invalida");
  }
  if (!isExactRecord(input, ["de", "ate", "fuso"])) return falha("fonte_invalida");
  if (!isCalendarDate(input.de) || !isCalendarDate(input.ate)) return falha("fonte_invalida");
  // `AAAA-MM-DD` compara em ordem lexicográfica igual à cronológica.
  if (input.de > input.ate) return falha("fonte_invalida");
  if (typeof input.fuso !== "string") return falha("fonte_invalida");
  if (!isSafeText(input.fuso)) return falha("conteudo_inseguro");
  return ok({ de: input.de, ate: input.ate, fuso: input.fuso });
}

function lerEscopo(input: unknown): Leitura<EscopoFonte> {
  if (!isExactRecord(input, ["carteira", "ref"])) return falha("fonte_invalida");
  if (!isStringIn(input.carteira, carteiras)) return falha("fonte_invalida");
  if (typeof input.ref !== "string") return falha("fonte_invalida");
  if (!isSafeText(input.ref)) return falha("conteudo_inseguro");
  return ok({ carteira: input.carteira, ref: input.ref });
}

function temIdRepetido(ids: readonly string[]): boolean {
  return new Set(ids).size !== ids.length;
}

function ok<T>(value: T): Leitura<T> {
  return { ok: true, value };
}

function falha<T>(code: IrisBlocosErro): Leitura<T> {
  return { ok: false, code };
}

function recusa(code: IrisBlocosErro): IrisBlocosV1Resultado {
  return { ok: false, error: { code } };
}

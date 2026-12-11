/**
 * `blocos_v1` — o formato do fio aprovado no contrato rev. 3 do V2
 * (`docs/contratos/blocos_v1_PROPOSTA.md`, seções 2.2, 2.3, 2.3.1 e 2.4).
 *
 * **Significado, não aparência.** O produtor não envia cor (`accent`), ícone
 * (`icon`), peso numérico (`weight`), `fading` nem composição: a casca deriva
 * aparência de `tipo` + `situacao.tone` (D-26, D-29) e converte `importancia`
 * em peso (D-28).
 *
 * Estes tipos convivem com `IrisContentBlock` (o formato antigo) e **não** o
 * substituem. Quem decide se um objeto vindo do fio é um evento `blocos` válido
 * é `parseIrisBlocosV1`, em `@softham/iris-protocol` — estes tipos descrevem a
 * forma, não autorizam nada.
 */

/** Versão do envelope `blocos`. Evento de outra versão é recusado (§2.2). */
export const IRIS_BLOCOS_VERSAO = 1 as const;
export type IrisBlocosVersao = typeof IRIS_BLOCOS_VERSAO;

/** Os 6 tipos de bloco. `nota` é o sexto, criado na rev. 3 (D-25). */
export const IRIS_BLOCOS_TIPOS = ["metrica", "relacao", "grafico", "lista", "gap", "nota"] as const;
export type TipoBloco = typeof IRIS_BLOCOS_TIPOS[number];

/** Um vocabulário só de formato (D-23): série, coluna, medidor e métrica usam este. */
export const IRIS_BLOCOS_FORMATOS = ["texto", "inteiro", "decimal", "moeda_brl", "percentual", "data"] as const;
export type FormatoValor = typeof IRIS_BLOCOS_FORMATOS[number];

/** Um vocabulário só de tom (D-21): substitui `severity` e `deltaPositive`. */
export const IRIS_BLOCOS_TONS = ["neutral", "positive", "attention", "risk"] as const;
export type Tom = typeof IRIS_BLOCOS_TONS[number];

/** Importância em três degraus. A casca converte em peso 0–1 (D-28). */
export const IRIS_BLOCOS_IMPORTANCIAS = ["principal", "apoio", "detalhe"] as const;
export type Importancia = typeof IRIS_BLOCOS_IMPORTANCIAS[number];

/** De onde vem o que o bloco mostra. Bloco misto declara a parte mais fraca. */
export const IRIS_BLOCOS_NATUREZAS = ["dado", "calculo", "referencia", "projecao", "estimativa", "inferencia"] as const;
export type Natureza = typeof IRIS_BLOCOS_NATUREZAS[number];

/** O REP pediu aquele bloco, ou o servidor o antecipou. Nunca vem do modelo (D-27). */
export const IRIS_BLOCOS_PEDIDOS = ["pedido", "antecipado"] as const;
export type Pedido = typeof IRIS_BLOCOS_PEDIDOS[number];

/** O eixo diz o significado da forma; a forma concreta a casca escolhe (D-22). */
export const IRIS_BLOCOS_EIXOS = ["tempo", "categoria"] as const;
export type Eixo = typeof IRIS_BLOCOS_EIXOS[number];

/** Forma só quando o REP pediu. Ausente = a casca escolhe pelo dado. */
export const IRIS_BLOCOS_FORMAS_PEDIDAS = ["linha", "barra", "barra-horizontal", "pizza", "mapa-de-calor"] as const;
export type FormaPedida = typeof IRIS_BLOCOS_FORMAS_PEDIDAS[number];

/** O medidor é forma própria (rev. 3.2): pedir «medidor» só vale na forma de medidor. */
export const IRIS_BLOCOS_FORMAS_PEDIDAS_MEDIDOR = ["medidor"] as const;
export type FormaPedidaMedidor = typeof IRIS_BLOCOS_FORMAS_PEDIDAS_MEDIDOR[number];

/** Modo da fonte: fato medido, ou leitura de especialista. */
export const IRIS_BLOCOS_MODOS_FONTE = ["FATO", "ESPECIALISTA"] as const;
export type ModoFonte = typeof IRIS_BLOCOS_MODOS_FONTE[number];

/** Escopo do dado: a carteira toda (`empresa`) ou a de um vendedor (`propria`). */
export const IRIS_BLOCOS_CARTEIRAS = ["propria", "empresa"] as const;
export type Carteira = typeof IRIS_BLOCOS_CARTEIRAS[number];

/** Coluna que é dado para o REP, ou coluna interna que não deve aparecer (D-31). */
export const IRIS_BLOCOS_PAPEIS_COLUNA = ["dado", "interno"] as const;
export type PapelColuna = typeof IRIS_BLOCOS_PAPEIS_COLUNA[number];

/** Direção da variação. É dado; se isso é bom, quem diz é `situacao.tone` (D-19, D-20). */
export const IRIS_BLOCOS_SENTIDOS = ["alta", "baixa"] as const;
export type Sentido = typeof IRIS_BLOCOS_SENTIDOS[number];

/**
 * Um número com a sua forma de leitura (D-18). Substitui número-em-texto:
 * `{ numero: 1234.56, formato: "moeda_brl" }`, nunca `"R$ 1.234,56"`.
 */
export interface Valor {
  readonly numero: number;
  readonly formato: FormatoValor;
}

export interface Variacao {
  readonly numero: number;
  readonly formato: FormatoValor;
  readonly sentido: Sentido;
}

/** `metrica` — também absorve a antiga `comparacao` (D-25). */
export interface DadosMetrica {
  readonly valor: Valor;
  readonly variacao?: Variacao;
  /** O `spark` do formato antigo. */
  readonly serie?: readonly number[];
}

export interface ItemLista {
  readonly rotulo: string;
  readonly detalhe: string;
  /** Era `severity`, com outro vocabulário. Agora é o mesmo `Tom` (D-21). */
  readonly situacao?: Tom;
}

export interface DadosLista {
  readonly itens: readonly ItemLista[];
}

export interface SerieGrafico {
  readonly rotulo: string;
  readonly valores: readonly number[];
  readonly formato: FormatoValor;
}

export interface Medidor {
  readonly min: number;
  readonly max: number;
  readonly valor: number;
  readonly alvo?: number;
  readonly formato: FormatoValor;
}

/** `grafico` de séries — também absorve o antigo `fluxo` (D-25), em ordem pelo array. */
export interface DadosGraficoSeries {
  readonly eixo: Eixo;
  readonly formaPedida?: FormaPedida;
  readonly categorias: readonly string[];
  readonly series: readonly SerieGrafico[];
}

/** `grafico` de medidor (rev. 3.2) — o número mora no `medidor`, sem série duplicando o valor. */
export interface DadosGraficoMedidor {
  readonly medidor: Medidor;
  readonly formaPedida?: FormaPedidaMedidor;
}

/**
 * `grafico` tem duas formas, e **as chaves distinguem** qual é qual (§2.3.1 rev. 3.2):
 * com `medidor` é a de medidor; sem ele, a de séries. Misturar as duas não é válido —
 * o número fica num lugar só.
 */
export type DadosGrafico = DadosGraficoSeries | DadosGraficoMedidor;

export interface ColunaRelacao {
  readonly chave: string;
  readonly rotulo: string;
  readonly formato: FormatoValor;
  readonly papel?: PapelColuna;
}

/** `relacao` — o V2 corta e declara o total; a casca deriva o resto (D-24). */
export interface DadosRelacao {
  readonly colunas: readonly ColunaRelacao[];
  readonly linhas: readonly Readonly<Record<string, string | number | null>>[];
  readonly total: number;
}

export interface MedidaGap {
  readonly valor: Valor;
  /** Denominador do caso composto: «120 de 340». */
  readonly de?: Valor;
  readonly rotulo: string;
}

export interface ImpactoGap {
  readonly valor: Valor;
  readonly rotulo?: string;
}

/** `gap` — afirma número, então exige fonte como os outros (D-32). */
export interface DadosGap {
  readonly observado: MedidaGap;
  readonly esperado: MedidaGap;
  readonly impacto?: ImpactoGap;
}

/** `nota` — texto do servidor: metodologia, aviso, limitação. Nunca do modelo (D-25). */
export interface DadosNota {
  readonly texto: string;
}

/** Recorte (`scope`) e ressalva (`caveat`). Nomes do contrato, em inglês. */
export interface Ressalva {
  readonly scope?: string;
  readonly caveat?: string;
}

/** O produto diz se aquilo é bom, ruim ou neutro. A casca não decide. */
export interface Situacao {
  readonly code: string;
  readonly label: string;
  readonly tone: Tom;
}

/**
 * O envelope comum de todo bloco. `tipo` é o discriminante e `dados` muda com
 * ele — é o que `Bloco` amarra abaixo.
 */
export interface BlocoBase<T extends TipoBloco, D> {
  readonly id: string;
  readonly tipo: T;
  readonly titulo: string;
  readonly subtitulo?: string;
  readonly importancia: Importancia;
  /** `id` de uma `Fonte` do **mesmo** evento (§2.6). */
  readonly fonte: string;
  readonly natureza: Natureza;
  readonly pedido: Pedido;
  readonly ressalva?: Ressalva;
  readonly situacao?: Situacao;
  readonly dados: D;
}

/**
 * Um bloco de `blocos_v1`, união discriminada por `tipo`: com `tipo: "metrica"`,
 * `dados` é `DadosMetrica`; com `tipo: "lista"`, `DadosLista`; e assim por diante.
 *
 * Não existe campo de aparência: `accent`, `icon`, `weight` e `fading` ficam de
 * fora de propósito, e o validador reprova quem os enviar (D-26, D-29).
 */
export type Bloco =
  | BlocoBase<"metrica", DadosMetrica>
  | BlocoBase<"relacao", DadosRelacao>
  | BlocoBase<"grafico", DadosGrafico>
  | BlocoBase<"lista", DadosLista>
  | BlocoBase<"gap", DadosGap>
  | BlocoBase<"nota", DadosNota>;

/** Intervalo inclusivo nas duas pontas, com o fuso em que foi lido (§2.4). */
export interface PeriodoIntervalo {
  readonly de: string;
  readonly ate: string;
  readonly fuso: string;
}

/** Fato de estado («clientes ativos»): um instante, não um intervalo (§2.4). */
export interface PeriodoInstante {
  readonly em: string;
}

export type Periodo = PeriodoIntervalo | PeriodoInstante;

/** Escopo efetivo do dado. `ref` é opaco, serve para rastrear, nunca para autorizar. */
export interface EscopoFonte {
  readonly carteira: Carteira;
  readonly ref: string;
}

/**
 * A fonte de um bloco (§2.4). `medido_em` é quando a consulta rodou; `dados_ate`
 * é o último dia que a base tem — as duas datas, dois sentidos.
 */
export interface Fonte {
  readonly id: string;
  readonly modo: ModoFonte;
  /** Rótulo para o REP, sem nome de ferramenta. */
  readonly origem: string;
  readonly ferramentas: readonly string[];
  readonly medido_em: string;
  readonly dados_ate?: string;
  readonly periodo: Periodo;
  readonly escopo: EscopoFonte;
  readonly linhagem: string;
  /** O que o cálculo não faz. */
  readonly limitacao?: string;
}

/** O evento `blocos` — um por turno (§2.2). */
export interface IrisBlocosV1Evento {
  readonly versao: IrisBlocosVersao;
  readonly blocos: readonly Bloco[];
  readonly fontes: readonly Fonte[];
}

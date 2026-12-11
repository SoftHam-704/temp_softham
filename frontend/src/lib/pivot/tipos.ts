/**
 * Motor de PIVOT do V2 — tipos.
 *
 * Contrato com o servidor (`PIVOT-MOTOR-V2-DESENHO.md`): o PostgreSQL agrega com `GROUPING SETS` e devolve
 * linhas PLANAS, cada uma com a MÁSCARA de agrupamento (`GROUPING(...)`). O `pivotize` só ORGANIZA essas
 * células em linhas × colunas — não recalcula agregado nenhum, porque medida não aditiva (contagem distinta,
 * razão de agregados, mediana…) só fica correta calculada sobre o dado bruto. É a lição do V1, que somava
 * "clientes" entre células e contava o mesmo cliente 2×.
 */

/** Valor de uma dimensão numa linha (`null` = o membro "vazio", ex.: cliente sem rede). */
export type ValorDim = string | number | null;

/**
 * Como UMA medida se compõe quando se sobe de nível (célula → subtotal → total):
 *   · `soma`  — aditiva (valor, quantidade): o motor PODE completar subtotal ausente somando os filhos;
 *   · `max`/`min` — compõe por máximo/mínimo (última compra);
 *   · `nenhuma` — NÃO compõe (contagem distinta, mediana): só vale o que o servidor entregou. O motor
 *     jamais soma isto; se o subtotal não veio, a célula fica `null` e sai um aviso.
 */
export type Composicao = "soma" | "max" | "min" | "nenhuma";

export type FormatoMedida = "moeda" | "inteiro" | "decimal" | "percentual" | "data";

export interface DefMedida {
  id: string;
  rotulo: string;
  formato: FormatoMedida;
  composicao: Composicao;
  /** Medida DERIVADA por razão de agregados (ticket = valor ÷ pedidos). Calculada por célula, no nível dela. */
  razao?: { num: string; den: string };
}

/** Uma linha do cubo, como o servidor entrega. */
export interface LinhaCubo {
  /** Valores das dimensões PRESENTES (as agregadas podem faltar ou vir `null` — a máscara é quem manda). */
  d: Record<string, ValorDim>;
  /**
   * Máscara `GROUPING(...)` do PostgreSQL sobre `[...spec.linhas, ...spec.colunas]`: o 1º argumento é o bit
   * MAIS significativo; bit 1 = a dimensão está AGREGADA (subtotal). 0 = folha.
   */
  g: number;
  /** Medidas BASE agregadas neste nível. */
  m: Record<string, number | string | null>;
  /**
   * RÓTULOS de exibição por dimensão (opcional). A IDENTIDADE do membro é sempre o valor em `d` (a chave);
   * o rótulo só decide o texto e a ordem. Separar os dois evita o defeito do V1, que agrupava cliente pelo
   * NOME e fundia homônimos (dois clientes com o mesmo nome reduzido viravam uma linha só).
   */
  r?: Record<string, string | null>;
}

export interface SpecPivot {
  linhas: string[];
  colunas: string[];
  medidas: string[];
  /** Subtotais depois (padrão) ou antes dos filhos. O total geral é sempre o último. */
  posSubtotal?: "depois" | "antes";
  /** Ordenação dos membros irmãos. Padrão: pelo rótulo, "vazio" por último. */
  ordenarLinhas?: Ordenacao;
  ordenarColunas?: Ordenacao;
  /** Se `false`, o motor NÃO completa subtotais ausentes (mesmo os aditivos). Padrão `true`. */
  completarAditivos?: boolean;
}

export type Ordenacao =
  | "rotulo"
  | {
      medida: string;
      direcao: "asc" | "desc";
      /** coluna de referência; omitido = o total geral */ coluna?: string;
    };

export type TipoCabecalho = "folha" | "subtotal" | "total";

export interface Cabecalho {
  /** Identidade estável (caminho de valores). O total geral é `"∑"`. */
  id: string;
  /** Valores do caminho, do nível mais alto até este. */
  caminho: ValorDim[];
  /** Quantas dimensões o caminho tem (0 = total geral). */
  nivel: number;
  tipo: TipoCabecalho;
  /** Texto do último membro (ou "Total"). */
  rotulo: string;
  /** Id do cabeçalho-pai (para colapsar), `null` na raiz. */
  pai: string | null;
}

export type CelulaPivot = Record<string, number | string | null>;

export interface ResultadoPivot {
  linhas: Cabecalho[];
  colunas: Cabecalho[];
  /** `null` = a célula não existe nos dados (≠ zero). */
  celula(linhaId: string, colunaId: string): CelulaPivot | null;
  /** Avisos que o chamador PRECISA mostrar (linha ignorada, subtotal não composto…). */
  avisos: string[];
}

export const ID_TOTAL = "∑";

/**
 * Coluna DERIVADA por linha, desenhada ao lado do rótulo (Curva ABC, Δ entre períodos). É só TEXTO já formatado:
 * quem calcula é `derivadas.ts` (sobre o resultado do `pivotize`); a grade e o Excel apenas mostram — por isso
 * as duas saídas nunca divergem.
 */
export interface ColunaExtra {
  id: string;
  rotulo: string;
  largura: number;
  /** Texto por id de linha; linha ausente = célula vazia. */
  valores: Map<string, string>;
  /** Cor semântica opcional por linha (nunca é a única pista: o texto já traz o sinal/classe). */
  tom?: Map<string, "bom" | "ruim" | "forte" | "fraco">;
}

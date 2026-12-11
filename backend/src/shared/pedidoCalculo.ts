/**
 * `pedidoCalculo` — O MOTOR ÚNICO DE PREÇO E TOTAL DO PEDIDO (F2a do war game
 * `war-games/pedido-insert-edit/`, SPEC-PEDIDO-v5, §2, RN-10..RN-22 e RN-71).
 *
 * ══════════════════════════════════════════════════════════════════════════
 * FUNÇÃO PURA: sem banco, sem relógio, sem rede, sem ponto flutuante (RN-10/RN-11).
 * ══════════════════════════════════════════════════════════════════════════
 * - Dinheiro e percentual entram como TEXTO DECIMAL (no serviço: `coluna::numeric::text`).
 *   Nunca se converte a coluna `double` para número de JavaScript: o binário de 208,065 vale
 *   208,06499999999999773 e arredondá-lo daria 208,06 (RN-11).
 * - Toda conta é feita com fração exata em `BigInt`. Há UM único arredondamento por resultado,
 *   meio para cima afastando do zero (1,005 → 1,01 · −1,005 → −1,01, RN-12), e só nos pontos
 *   que a spec lista: preço líquido unitário, `ite_totbruto`, `ite_totliquido`, imposto e a
 *   base por peso. O centavo nunca é redistribuído entre itens.
 * - Este arquivo NÃO substitui `precoResolver.ts` (a produção continua com ele até a F7). As
 *   correções abaixo valem só aqui: bruto 0 não é candidato no menor-preço (RN-19), desconto
 *   negativo entra como fator > 1 e só o zero é pulado (RN-10 ii), o ADD vem da TABELA e
 *   `cli_desc10/11` nunca entram sozinhos (RN-15, D-13), prio 3 é o cabeçalho (RN-14).
 *
 * O que ficou FORA da F2a está marcado `FORA DA F2a: <RN/D>` e listado em
 * `outputs/fases/F2a.md`. Onde a spec manda parar (decisão pendente), a função lança erro
 * em vez de adivinhar.
 */

/* ============================== tipos públicos ============================== */

/** Texto decimal vindo de `::numeric::text` (ou `null` quando a coluna é NULL). */
export type TextoDecimal = string | null | undefined;

/** `L` existe só no histórico gravado (item legado); o motor NUNCA a produz. */
export type Camada = "B" | "E" | "P" | "PC" | "M" | "L";

export type ChaveDesconto =
  "d1" | "d2" | "d3" | "d4" | "d5" | "d6" | "d7" | "d8" | "d9" | "d10" | "d11";

const CHAVES: readonly ChaveDesconto[] = [
  "d1",
  "d2",
  "d3",
  "d4",
  "d5",
  "d6",
  "d7",
  "d8",
  "d9",
  "d10",
  "d11",
];

/**
 * Os OITO interruptores da F2 (§15). O padrão é a decisão aprovada pelo Hamilton em 04/11/2026.
 * O nono (`ordem_camadas`, D-12) foi SUBSTITUÍDO pelo parâmetro por cliente × indústria
 * `PoliticaPreco.precoEscolhido` (D-12 FECHADA, 04/11/2026): não é interruptor do motor, é dado do cadastro.
 */
export interface OpcoesMotor {
  /** D-27 (a): arredonda a 2 casas o preço de tabela e a base `ite_puni` gravada. */
  arredondar_base: boolean;
  /** D-18 (a): a ST incide sobre o valor já com IPI. */
  st_sobre_ipi: boolean;
  /** D-53 (a): o promo% do item existente vem do GRAVADO (`vigente` = como o V1). */
  promo_origem: "gravado" | "vigente";
  /** D-53b (a): no Forçar, promo líquida do cliente fica seca. FORA DA F2a (só validado). */
  forcar_promo_liquida: "seca" | "aplica";
  /** D-54 (a): unitário de referência = total ÷ quantidade (false = D-47 literal, o líquido gravado). */
  u_pelo_total: boolean;
  /** D-56 (c)/D-57: aceita "Corrigir o preço deste item" em item legado. FORA DA F2a (E3 em legado). */
  legado_aceita_preco_final: boolean;
  /** D-40 (a): o peso substitui o bruto ANTES da disputa do menor-preço. */
  peso_no_menor_preco: boolean;
  /** D-45 (a): casas da quantidade (0 a 3). */
  casas_quantidade: number;
}

export const OPCOES_PADRAO: Readonly<OpcoesMotor> = Object.freeze({
  arredondar_base: true,
  st_sobre_ipi: true,
  promo_origem: "gravado",
  forcar_promo_liquida: "seca",
  u_pelo_total: true,
  legado_aceita_preco_final: true,
  peso_no_menor_preco: true,
  casas_quantidade: 3,
});

export interface Aviso {
  codigo: string;
  mensagem: string;
  dados?: Record<string, string>;
}

export interface ErroCalculo {
  codigo: string;
  mensagem: string;
  http: 400 | 422;
}

export type Resultado<T> =
  { ok: true; valor: T } | { ok: false; erro: ErroCalculo };

/** Entradas do REP para UM item (RN-05). Todas as de preço são PARCIAIS. */
export interface EntradaItem {
  /** Item novo: obrigatória. Item existente: a quantidade NOVA (toque b). */
  quantidade?: TextoDecimal;
  bruto_informado?: TextoDecimal;
  /** Mapa parcial: ausente/null = não informado; "0" = zero EXPLÍCITO. */
  descontos_informados?: Partial<Record<ChaveDesconto, TextoDecimal>> | null;
  liquido_informado?: TextoDecimal;
  promocao?: "usar" | "recusar";
  forcar_descontos?: boolean;
  /** Toque (e): só complemento (não monetário). */
  complemento?: string | null;
  /** Aplica a ESTE item o ADD da tabela (D10) mesmo com a empresa em «só por ação do representante». Substitui, nunca soma. */
  add_da_tabela?: boolean;
  /**
   * IPI/ST MANUAL (raspa R3b; V1 Conferência «5 · IPI/ST», `ConferenciaSection.tsx:296-345,907-924`): percentual que o REP
   * digitou e que vale no lugar do da tabela (item novo) ou do gravado (item existente). Ausente/vazio = mantém (em branco
   * preserva); "0" = zero EXPLÍCITO. Cliente SUFRAMA: sempre 0 (o informado não vale, com aviso).
   */
  impostos_informados?: { ipi?: TextoDecimal; st?: TextoDecimal } | null;
}

export interface LinhaTabela {
  bruto?: TextoDecimal;
  promo?: TextoDecimal;
  especial?: TextoDecimal;
  precoPeso?: TextoDecimal;
  pesoProduto?: TextoDecimal;
  /** `itab_descontoadd` = D10 (RN-15). */
  descontoAdd?: TextoDecimal;
  /**
   * A empresa só aplica o ADD da tabela por AÇÃO do representante (`empresa_status.emp_add_so_manual`, RBO REP, 01/12/2026:
   * «só o representante sabe qual é a meta»). Ligado: o `descontoAdd` NÃO entra sozinho como D10; entra só no item com
   * `add_da_tabela` (botão «% Adicional → Trazer da tabela»), e o item sem ele recebe o aviso `ADD_DA_TABELA_NAO_APLICADO`.
   */
  addSoManual?: boolean;
  ipi?: TextoDecimal;
  st?: TextoDecimal;
}

/** Preço escolhido no cadastro do cliente × indústria (D-12 FECHADA): 1 = bruto, 2 = líquido/promoção, 3 = especial. */
export type PrecoEscolhido = 1 | 2 | 3;

export interface PoliticaPreco {
  /**
   * D-12 FECHADA (Hamilton, 04/11/2026): o preço que o usuário escolheu no combobox do cliente ×
   * indústria. O motor OBEDECE a escolha, mesmo com promoção no produto. Padrão (ausente) = 2.
   */
  precoEscolhido?: PrecoEscolhido | "1" | "2" | "3" | null;
  /**
   * ENTRADA LEGADA (`cli_ind.cli_canal`) enquanto o schema não tem o campo de preço escolhido:
   * distribuidor → 3, varejo (ou ausente) → 2. Ignorada quando `precoEscolhido` vem informado.
   */
  canal?: "varejo" | "distribuidor";
  /** `fornecedores.for_usa_menor_preco` DAQUELA indústria. */
  usaMenorPreco: boolean;
  /** Prio 1: `cli_descpro` do cliente para o `pro_grupo` do produto (já resolvida). */
  cascataGrupoCliente?: readonly TextoDecimal[] | null;
  /** Prio 2: `grupo_desc` da linha da tabela (já resolvida; a chave gid × gde_id é do serviço). */
  cascataGrupoTabela?: readonly TextoDecimal[] | null;
  /** Prio 3: D1..D9 do CABEÇALHO do pedido (RN-14, corrige `precoResolver.ts:353-367`). */
  cabecalho: readonly TextoDecimal[];
  /** Promo do cliente vigente: líquido XOR pct (o líquido vence se vierem os dois). */
  promoCliente?: { liquido?: TextoDecimal; pct?: TextoDecimal } | null;
  /** `cli_desc10/11` do `cli_ind`: NUNCA entram no preço; só geram o aviso da D-48. */
  cliDesc10?: TextoDecimal;
  cliDesc11?: TextoDecimal;
}

export interface ContextoItemNovo {
  /** Código do produto (RN-06: toda mensagem cita o código). */
  produto?: string;
  /** Nome da tabela de preços (entra na mensagem `SEM_PRECO`, RN-91). */
  tabelaNome?: string;
  tabela: LinhaTabela;
  politica: PoliticaPreco;
  /** Cliente SUFRAMA (RN-16): IPI = ST = 0. Ver `clienteEhSuframa`. */
  suframa?: boolean;
}

export interface ItemCalculado {
  quantidade: string;
  puni: string;
  /** D1..D11 EFETIVOS (0 quando o preço é fechado). */
  des: string[];
  desc_promo_cliente: string;
  puniliq: string;
  totbruto: string;
  totliquido: string;
  ipi: string | null;
  st: string | null;
  valcomipi: string;
  valcomst: string;
  promocao: "S" | "N";
  camada: Camada;
  motivo: string;
  /** Marcador "forçado" (coluna nova): item fechado que recebeu desconto de propósito. */
  forcado: boolean;
  /** RN-71.6: texto da cascata efetiva (`"60.00% + 10.00%"`; vetor todo 0 = vazio). */
  descontos_texto: string;
  avisos: Aviso[];
}

/** Linha GRAVADA de um item existente (tudo como `::numeric::text`). */
export interface LinhaGravada {
  quantidade: string;
  puni: TextoDecimal;
  puniliq: TextoDecimal;
  totbruto: TextoDecimal;
  totliquido: TextoDecimal;
  /** `ite_des1..ite_des11` (NULL = 0). */
  des: readonly TextoDecimal[];
  ipi: TextoDecimal;
  st: TextoDecimal;
  valcomipi: TextoDecimal;
  valcomst: TextoDecimal;
  promocao: "S" | "N" | null;
  /** Coluna nova `desc_promo_cliente`; histórico não tem. */
  desc_promo_cliente?: TextoDecimal;
  /** Marcador "forçado" gravado. */
  forcado?: boolean;
}

export interface ContextoItemExistente {
  produto?: string;
  gravado: LinhaGravada;
  /** Promo% vigente na data (só lido com `promo_origem = 'vigente'`; FORA DA F2a: D-53). */
  promoPctVigente?: TextoDecimal;
  /** Cliente SUFRAMA (RN-16): o IPI/ST informado vira 0 (a trigger do banco faz o mesmo). Só pesa com `impostos_informados`. */
  suframa?: boolean;
}

export type ClasseItem = "reproduzivel" | "legado";

export interface EscritaItem {
  quantidade: string;
  /** Presentes só nos toques de preço (c): E3/E4. */
  puni?: string;
  puniliq?: string;
  des?: string[];
  desc_promo_cliente?: string;
  promocao?: "S" | "N";
  camada?: Camada;
  forcado?: boolean;
  descontos_texto?: string;
  motivo?: string;
  /** `null` = continua NULL (RN-71.2). */
  totbruto: string | null;
  totliquido: string;
  valcomipi: string | null;
  valcomst: string | null;
  /** IPI/ST manual (raspa R3b): presentes só quando o REP informou o percentual (SUFRAMA: os dois "0.00"). */
  ipi?: string;
  st?: string;
}

export interface DeltasCabecalho {
  /** Variação EXATA (novo − antigo) de cada coluna do cabeçalho; `null` = coluna sem variação (não escrita). */
  totliq: string | null;
  totbruto: string | null;
  totalipi: string | null;
}

export interface ItemExistenteCalculado {
  /** `EI` (raspa R3b): só o IPI/ST informado mudou — quantidade e preço intactos, só os valores com imposto mudam. */
  tipo: "E1" | "E2" | "E3" | "E4" | "EI";
  classe: ClasseItem;
  /** `null` no E1: NENHUMA coluna de dinheiro é escrita (RN-71.1). */
  escreve: EscritaItem | null;
  deltas: DeltasCabecalho | null;
  avisos: Aviso[];
}

/* ============================ aritmética exata ============================== */

/** Fração exata: valor = n / d, com d > 0. */
interface Rac {
  readonly n: bigint;
  readonly d: bigint;
}

const rac = (n: bigint, d: bigint = 1n): Rac =>
  d < 0n ? { n: -n, d: -d } : { n, d };
const mul = (a: Rac, b: Rac): Rac => rac(a.n * b.n, a.d * b.d);
const add = (a: Rac, b: Rac): Rac => rac(a.n * b.d + b.n * a.d, a.d * b.d);
const sub = (a: Rac, b: Rac): Rac => rac(a.n * b.d - b.n * a.d, a.d * b.d);
const div = (a: Rac, b: Rac): Rac => rac(a.n * b.d, a.d * b.n);
const cmp = (a: Rac, b: Rac): number => {
  const x = a.n * b.d - b.n * a.d;
  return x < 0n ? -1 : x > 0n ? 1 : 0;
};
const absR = (a: Rac): Rac => (a.n < 0n ? { n: -a.n, d: a.d } : a);
const ZERO: Rac = { n: 0n, d: 1n };

/** n/d (d > 0) arredondado para inteiro: resto ≥ metade sobe, afastando do zero (RN-12). */
function divArred(n: bigint, d: bigint): bigint {
  const neg = n < 0n;
  const a = neg ? -n : n;
  let q = a / d;
  if (2n * (a % d) >= d) q += 1n;
  return neg ? -q : q;
}

/** O ÚNICO arredondamento: fração exata → centavos inteiros. */
const arredCent = (r: Rac): bigint => divArred(r.n * 100n, r.d);

class EntradaInvalida extends Error {
  constructor(
    readonly codigo: string,
    mensagem: string,
    readonly http: 400 | 422 = 400,
  ) {
    super(mensagem);
    this.name = "EntradaInvalida";
  }
}

const RE_DEC = /^(-?)(\d+)(?:\.(\d+))?$/;

function lerDec(texto: string): Rac {
  const m = RE_DEC.exec(texto.trim());
  if (!m) {
    throw new EntradaInvalida(
      "ENTRADA_INVALIDA",
      `Valor decimal inválido: "${texto}".`,
    );
  }
  const frac = m[3] ?? "";
  const n = BigInt(m[2] + frac) * (m[1] === "-" ? -1n : 1n);
  return rac(n, 10n ** BigInt(frac.length));
}

const vazio = (t: TextoDecimal): boolean =>
  t === null || t === undefined || t.trim() === "";

/** `null` quando NULL/vazio. */
function lerOpc(t: TextoDecimal): Rac | null {
  return vazio(t) ? null : lerDec(t as string);
}

/** RN-13: preço ≤ 0 ou NULL é AUSENTE (nunca COALESCE). */
function lerPositivo(t: TextoDecimal): Rac | null {
  const r = lerOpc(t);
  return r !== null && r.n > 0n ? r : null;
}

/** O valor cabe em `casas` casas decimais exatas? */
const cabeEmCasas = (r: Rac, casas: number): boolean =>
  (r.n * 10n ** BigInt(casas)) % r.d === 0n;

/** Percentual em centésimos de ponto (46,99% → 4699); dado de BANCO é arredondado a 2 casas (RN-12). */
const pctBp = (t: TextoDecimal): bigint => {
  const r = lerOpc(t);
  return r === null ? 0n : divArred(r.n * 100n, r.d);
};

const centRac = (c: bigint): Rac => rac(c, 100n);

function centTexto(c: bigint): string {
  const neg = c < 0n;
  const a = neg ? -c : c;
  return `${neg ? "-" : ""}${a / 100n}.${String(a % 100n).padStart(2, "0")}`;
}

function bpTexto(bp: bigint): string {
  return centTexto(bp);
}

/** Fração terminante → texto decimal com pelo menos 2 casas. */
function racTexto(r: Rac): string {
  let k = 0;
  while (k < 60 && (r.n * 10n ** BigInt(k)) % r.d !== 0n) k++;
  if (k >= 60) {
    throw new Error("racTexto: fração não terminante (defeito do motor)");
  }
  const casas = Math.max(k, 2);
  const esc = (r.n * 10n ** BigInt(casas)) / r.d;
  const neg = esc < 0n;
  const a = neg ? -esc : esc;
  const s = a.toString().padStart(casas + 1, "0");
  return `${neg ? "-" : ""}${s.slice(0, s.length - casas)}.${s.slice(s.length - casas)}`;
}

const brl = (c: bigint): string => {
  const neg = c < 0n;
  const a = neg ? -c : c;
  const int = (a / 100n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `R$ ${neg ? "-" : ""}${int},${String(a % 100n).padStart(2, "0")}`;
};

/** Arredonda um texto decimal a 2 casas (RN-12): "1.005" → "1.01". Exposto para teste e serviço. */
export function arredondar2(texto: string): string {
  return centTexto(arredCent(lerDec(texto)));
}

/** Fator Π(1 − p/100) sobre `base`, pulando só o ZERO (negativo vira fator > 1, RN-10 ii). */
function aplicarFatores(base: Rac, bps: readonly bigint[]): Rac {
  let r = base;
  for (const bp of bps) {
    if (bp === 0n) continue;
    r = mul(r, rac(10000n - bp, 10000n));
  }
  return r;
}

/* ================================= opções ================================== */

/** Completa e valida as opções (as 9 chaves). */
export function normalizarOpcoes(
  parcial: Partial<OpcoesMotor> = {},
): OpcoesMotor {
  const o: OpcoesMotor = { ...OPCOES_PADRAO, ...parcial };
  if (o.promo_origem !== "gravado" && o.promo_origem !== "vigente") {
    throw new Error(`promo_origem inválida: ${String(o.promo_origem)}`);
  }
  if (
    o.forcar_promo_liquida !== "seca" &&
    o.forcar_promo_liquida !== "aplica"
  ) {
    throw new Error(
      `forcar_promo_liquida inválida: ${String(o.forcar_promo_liquida)}`,
    );
  }
  if (
    !Number.isInteger(o.casas_quantidade) ||
    o.casas_quantidade < 0 ||
    o.casas_quantidade > 3
  ) {
    throw new Error(`casas_quantidade inválida: ${String(o.casas_quantidade)}`);
  }
  for (const k of [
    "arredondar_base",
    "st_sobre_ipi",
    "u_pelo_total",
    "legado_aceita_preco_final",
    "peso_no_menor_preco",
  ] as const) {
    if (typeof o[k] !== "boolean") throw new Error(`${k} inválida`);
  }
  return o;
}

/* ============================== validação (RN-05) ============================ */

function validarQuantidade(
  t: TextoDecimal,
  op: OpcoesMotor,
  produto?: string,
): Rac {
  if (vazio(t)) {
    throw new EntradaInvalida(
      "ENTRADA_INVALIDA",
      `${pre(produto)}informe a quantidade.`,
    );
  }
  const q = lerDec(t as string);
  if (q.n <= 0n) {
    throw new EntradaInvalida(
      "QUANTIDADE_INVALIDA",
      `${pre(produto)}a quantidade deve ser maior que zero.`,
      422,
    );
  }
  if (!cabeEmCasas(q, op.casas_quantidade)) {
    throw new EntradaInvalida(
      "ENTRADA_INVALIDA",
      `${pre(produto)}a quantidade aceita no máximo ${op.casas_quantidade} casa(s) decimal(is).`,
    );
  }
  return q;
}

/**
 * Valor monetário informado: no máximo 2 casas e NÃO negativo (RN-05; I3). O zero é aceito (D-17 a:
 * preço 0 em B/D/G); exigir preço > 0 por situação é do serviço da F5, não do motor.
 */
function validarDinheiroInformado(t: TextoDecimal, nome: string): Rac | null {
  if (vazio(t)) return null;
  const r = lerDec(t as string);
  if (!cabeEmCasas(r, 2)) {
    throw new EntradaInvalida(
      "ENTRADA_INVALIDA",
      `${nome}: informe o valor com no máximo 2 casas decimais.`,
    );
  }
  if (r.n < 0n) {
    throw new EntradaInvalida(
      "ENTRADA_INVALIDA",
      `${nome}: o valor não pode ser negativo.`,
    );
  }
  return r;
}

/** D1..D9: 0 a 100; D10/D11: −100 a 100 (acréscimo = "% Adicional" do V1). Devolve centésimos. */
function validarDescontosInformados(
  mapa: EntradaItem["descontos_informados"],
): Map<number, bigint> {
  const out = new Map<number, bigint>();
  if (!mapa) return out;
  for (const chave of Object.keys(mapa)) {
    const idx = CHAVES.indexOf(chave as ChaveDesconto);
    if (idx < 0) {
      throw new EntradaInvalida(
        "ENTRADA_INVALIDA",
        `Desconto desconhecido: "${chave}".`,
      );
    }
    const t = mapa[chave as ChaveDesconto];
    if (vazio(t)) continue;
    const r = lerDec(t as string);
    if (!cabeEmCasas(r, 2)) {
      throw new EntradaInvalida(
        "ENTRADA_INVALIDA",
        `${chave.toUpperCase()}: informe o percentual com no máximo 2 casas decimais.`,
      );
    }
    const bp = divArred(r.n * 100n, r.d);
    const minimo = idx >= 9 ? -10000n : 0n;
    if (bp < minimo || bp > 10000n) {
      throw new EntradaInvalida(
        "ENTRADA_INVALIDA",
        `${chave.toUpperCase()}: percentual fora da faixa permitida.`,
      );
    }
    out.set(idx, bp);
  }
  return out;
}

/* ================================ impostos ================================== */

/** SUFRAMA (RN-16): só dígitos, ao menos 8, e não só zeros. */
export function clienteEhSuframa(
  cliSuframa: string | null | undefined,
): boolean {
  const dig = (cliSuframa ?? "").replace(/\D/g, "");
  return dig.length >= 8 && /[1-9]/.test(dig);
}

/** RN-16: valcomipi = arred(totliq × (1+ipi)); valcomst sobre o valor com IPI (D-18 a) ou sobre o líquido. */
function impostosFormula(
  totC: bigint,
  ipiBp: bigint,
  stBp: bigint,
  op: OpcoesMotor,
): { vi: bigint; vs: bigint } {
  const vi = divArred(totC * (10000n + ipiBp), 10000n);
  const baseSt = op.st_sobre_ipi ? vi : totC;
  const vs = divArred(baseSt * (10000n + stBp), 10000n);
  return { vi, vs };
}

/** IPI/ST informados pelo REP, em centésimos de ponto (`null` = não informado: mantém). */
export interface ImpostosInformados {
  ipi: bigint | null;
  st: bigint | null;
}

/**
 * Raspa R3b: valida o IPI/ST manual. Vazio = não informado (em branco preserva); até 2 casas; 0 a 100% (a maior alíquota
 * gravada no clone é 32,32% de IPI e 37,33% de ST, medido em 30/11/2026 — 100% barra o «1500 que era 15,00»).
 */
function validarImpostosInformados(
  mapa: EntradaItem["impostos_informados"],
): ImpostosInformados {
  const out: ImpostosInformados = { ipi: null, st: null };
  if (!mapa) return out;
  for (const chave of Object.keys(mapa)) {
    if (chave !== "ipi" && chave !== "st") {
      throw new EntradaInvalida(
        "ENTRADA_INVALIDA",
        `Imposto desconhecido: "${chave}".`,
      );
    }
    const t = mapa[chave];
    if (vazio(t)) continue;
    const rotulo = chave.toUpperCase();
    const r = lerDec(t as string);
    if (!cabeEmCasas(r, 2)) {
      throw new EntradaInvalida(
        "ENTRADA_INVALIDA",
        `${rotulo}: informe o percentual com no máximo 2 casas decimais.`,
      );
    }
    const bp = divArred(r.n * 100n, r.d);
    if (bp < 0n || bp > 10000n) {
      throw new EntradaInvalida(
        "ENTRADA_INVALIDA",
        `${rotulo}: percentual fora da faixa permitida (0 a 100%).`,
      );
    }
    out[chave] = bp;
  }
  return out;
}

const temImpostos = (i: ImpostosInformados): boolean =>
  i.ipi !== null || i.st !== null;

/** Aviso quando o cliente SUFRAMA recebe IPI/ST informado diferente de 0 (fica isento: o informado não vale). */
function avisoImpostoSuframa(
  inf: ImpostosInformados,
  produto?: string,
): Aviso[] {
  return (inf.ipi ?? 0n) > 0n || (inf.st ?? 0n) > 0n
    ? [
        {
          codigo: "IMPOSTO_SUFRAMA",
          mensagem: `${pre(produto)}cliente SUFRAMA é isento: IPI e ST ficam em 0; o percentual informado não foi aplicado.`,
        },
      ]
    : [];
}

/* ============================ montagem do item ============================== */

const pre = (produto?: string): string =>
  produto ? `Produto ${produto}: ` : "";

/** RN-71.6: cada Dn > 0 como `NN.NN%`, unidos por " + ". */
function textoDescontos(vetor: readonly bigint[]): string {
  return vetor
    .filter((bp) => bp > 0n)
    .map((bp) => `${bpTexto(bp)}%`)
    .join(" + ");
}

interface Decisao {
  base: Rac;
  vetor: bigint[]; // 11 posições, centésimos
  pct: bigint;
  finalC: bigint;
  promocao: "S" | "N";
  camada: Camada;
  motivo: string;
  forcado: boolean;
  avisos: Aviso[];
}

function finalDe(base: Rac, vetor: readonly bigint[], pct: bigint): bigint {
  return arredCent(aplicarFatores(base, [...vetor, pct]));
}

function montarItemNovo(
  d: Decisao,
  qtd: Rac,
  tab: LinhaTabela,
  suframa: boolean,
  op: OpcoesMotor,
): ItemCalculado {
  if (d.finalC < 0n) {
    // I5: nunca devolve sucesso com preço negativo (cadastro/tabela inconsistente).
    throw new EntradaInvalida(
      "ENTRADA_INVALIDA",
      "O preço calculado ficou negativo; confira os descontos do cadastro e da tabela.",
    );
  }
  const totC = divArred(d.finalC * qtd.n, qtd.d);
  const brutoC = arredCent(mul(d.base, qtd));
  const ipiBp = suframa ? 0n : pctBp(tab.ipi);
  const stBp = suframa ? 0n : pctBp(tab.st);
  const { vi, vs } = impostosFormula(totC, ipiBp, stBp, op);
  return {
    quantidade: racTexto(qtd),
    puni: racTexto(d.base),
    des: d.vetor.map(bpTexto),
    desc_promo_cliente: bpTexto(d.pct),
    puniliq: centTexto(d.finalC),
    totbruto: centTexto(brutoC),
    totliquido: centTexto(totC),
    ipi: suframa || !vazio(tab.ipi) ? bpTexto(ipiBp) : null,
    st: suframa || !vazio(tab.st) ? bpTexto(stBp) : null,
    valcomipi: centTexto(vi),
    valcomst: centTexto(vs),
    promocao: d.promocao,
    camada: d.camada,
    motivo: d.motivo,
    forcado: d.forcado,
    descontos_texto: textoDescontos(d.vetor),
    avisos: d.avisos,
  };
}

/**
 * Caminho FORA DA F2a: devolve erro estruturado (`NAO_IMPLEMENTADO_F2A`, 422) em vez de lançar, para o
 * serviço da F5 nunca virar 500. O rótulo `FORA DA F2a` fica na mensagem e no código que chama.
 */
function foraDaF2a(o_que: string): never {
  throw new EntradaInvalida(
    "NAO_IMPLEMENTADO_F2A",
    `Esta operação ainda não está disponível (${o_que}).`,
    422,
  );
}

/** Converte a exceção interna de entrada em `Resultado`; qualquer outra sobe (nunca é engolida). */
function guardar<T>(f: () => T): Resultado<T> {
  try {
    return { ok: true, valor: f() };
  } catch (e) {
    if (e instanceof EntradaInvalida) {
      return {
        ok: false,
        erro: { codigo: e.codigo, mensagem: e.message, http: e.http },
      };
    }
    throw e;
  }
}

/* ============================ preços da tabela (P0) ========================== */

/**
 * P0 / RN-12 (a) — D-27: preço de tabela entra arredondado a 2 casas quando o interruptor está
 * ligado. Preço ≤ 0 (depois do arredondamento) ou NULL = ausente (RN-13).
 */
function precoTabela(t: TextoDecimal, op: OpcoesMotor): Rac | null {
  const r = lerPositivo(t);
  if (r === null) return null;
  if (!op.arredondar_base) return r;
  const c = arredCent(r);
  return c > 0n ? centRac(c) : null;
}

/** RN-12 (c) — D-27: base `ite_puni` GRAVADA; ligado arredonda a 2 casas, desligado usa o valor cru. */
function baseGravada(puni: Rac, op: OpcoesMotor): Rac {
  return op.arredondar_base ? centRac(arredCent(puni)) : puni;
}

/** P6.3 / RN-12 (b): base por peso = arred(preco_peso × peso_produto). */
function basePeso(tab: LinhaTabela): Rac | null {
  const pp = lerPositivo(tab.precoPeso);
  const kg = lerPositivo(tab.pesoProduto);
  if (pp === null || kg === null) return null;
  return centRac(arredCent(mul(pp, kg)));
}

/* =============================== cascata (N1) ================================ */

/** RN-14: prio 1 → prio 2 → prio 3 (cabeçalho). Cascata só de zeros não conta. */
function cascataResolvida(pol: PoliticaPreco): {
  bps: bigint[];
  origem: string;
} {
  const toBps = (l: readonly TextoDecimal[]): bigint[] => {
    const v: bigint[] = [];
    for (let i = 0; i < 9; i++) v.push(pctBp(l[i]));
    return v;
  };
  const temAlgum = (
    l?: readonly TextoDecimal[] | null,
  ): l is readonly TextoDecimal[] => !!l && toBps(l).some((b) => b > 0n);
  if (temAlgum(pol.cascataGrupoCliente)) {
    return { bps: toBps(pol.cascataGrupoCliente), origem: "cli_descpro" };
  }
  if (temAlgum(pol.cascataGrupoTabela)) {
    return { bps: toBps(pol.cascataGrupoTabela), origem: "grupo_desc" };
  }
  return { bps: toBps(pol.cabecalho), origem: "cabecalho" };
}

/** Vetor da POLÍTICA: C (D1..D9) + D10 = ADD da tabela + D11 = 0 (RN-15, D-13). */
function vetorPolitica(
  pol: PoliticaPreco,
  tab: LinhaTabela,
  addDaTabela = false,
): { v: bigint[]; origem: string } {
  const c = cascataResolvida(pol);
  /* D10 é UM só: o ADD da tabela entra uma vez (nunca somado ao digitado: o informado SUBSTITUI o D10 em `aplicarInformados`) */
  const add = tab.addSoManual && !addDaTabela ? 0n : pctBp(tab.descontoAdd);
  const v = [...c.bps, add, 0n];
  return { v, origem: c.origem };
}

function aplicarInformados(
  v: readonly bigint[],
  inf: Map<number, bigint>,
): bigint[] {
  const out = [...v];
  for (const [i, bp] of inf) out[i] = bp;
  return out;
}

/* ============================ item NOVO (N1..N5, P6) ========================= */

function pctClienteBp(
  pol: PoliticaPreco,
  promocao: "usar" | "recusar",
): bigint {
  if (promocao === "recusar") return 0n;
  const liq = lerPositivo(pol.promoCliente?.liquido);
  if (liq !== null) return 0n; // o líquido vence (XOR)
  return pctBp(pol.promoCliente?.pct);
}

function avisoAddCadastro(pol: PoliticaPreco): Aviso[] {
  const x =
    pctBp(pol.cliDesc10) > 0n ? pctBp(pol.cliDesc10) : pctBp(pol.cliDesc11);
  if (x > 0n) {
    return [
      {
        codigo: "ADD_DO_CADASTRO_NAO_APLICADO",
        mensagem: `Este cliente tem %ADD de ${bpTexto(x).replace(".", ",")}% no cadastro, que não entra sozinho no pedido. Informe no item se quiser.`,
        dados: { adicional: bpTexto(x) },
      },
    ];
  }
  return [];
}

/**
 * Empresa em «ADD só por ação do representante»: o item tem ADD% na tabela e ele NÃO foi aplicado (nem pelo botão, nem
 * digitado). É o aviso que impede o esquecimento: a tela o mostra e pergunta antes de gravar.
 */
function avisoAddDaTabela(
  tab: LinhaTabela,
  aplicadoPeloBotao: boolean,
  digitado: boolean,
  produto?: string,
): Aviso[] {
  if (!tab.addSoManual || aplicadoPeloBotao || digitado) return [];
  const bp = pctBp(tab.descontoAdd);
  if (bp <= 0n) return [];
  return [
    {
      codigo: "ADD_DA_TABELA_NAO_APLICADO",
      mensagem: `${pre(produto)}tem %ADD de ${bpTexto(bp).replace(".", ",")}% na tabela e ele NÃO foi aplicado. Se o cliente atingiu a meta, use «% Adicional → Trazer da tabela».`,
      dados: { adicional: bpTexto(bp) },
    },
  ];
}

/** I5 — desconto vindo da POLÍTICA fora da faixa nunca vira sucesso (catálogo RN-91: `ENTRADA_INVALIDA`). */
function validarVetorPolitica(
  v: readonly bigint[],
  pct: bigint,
  produto?: string,
): void {
  const fora = (bp: bigint, idx: number): boolean =>
    bp > 10000n || bp < (idx >= 9 ? -10000n : 0n);
  const i = v.findIndex(fora);
  if (i >= 0 || pct > 10000n || pct < 0n) {
    const nome = i >= 0 ? `Desconto ${i + 1}` : "Promoção do cliente";
    throw new EntradaInvalida(
      "ENTRADA_INVALIDA",
      `${pre(produto)}${nome.toLowerCase()} do cadastro/tabela está fora da faixa permitida (${i >= 9 ? "-100,00% a 100,00%" : "0,00% a 100,00%"}); corrija o cadastro.`,
    );
  }
}

interface Candidato {
  nome: "bruto" | "promo" | "especial";
  c: bigint; // valor de 2 casas que disputa
  puni: Rac; // ite_puni se vencer
}

/** RN-19 — menor preço. Bruto ausente/zero NÃO é candidato. Empate: bruto > promo > especial. */
function menorPreco(
  tab: LinhaTabela,
  vetor: readonly bigint[],
  pct: bigint,
  promocao: "usar" | "recusar",
  op: OpcoesMotor,
): Decisao | null {
  const cands: Candidato[] = [];
  const pesoBase = op.peso_no_menor_preco ? basePeso(tab) : null; // D-40
  const brutoBase = pesoBase ?? precoTabela(tab.bruto, op);
  if (brutoBase !== null) {
    cands.push({
      nome: "bruto",
      c: arredCent(aplicarFatores(brutoBase, vetor)),
      puni: brutoBase,
    });
  }
  const promo = promocao === "usar" ? precoTabela(tab.promo, op) : null;
  if (promo !== null)
    cands.push({ nome: "promo", c: arredCent(promo), puni: promo });
  const esp = precoTabela(tab.especial, op); // CRU, sem checar canal (D-11)
  if (esp !== null)
    cands.push({ nome: "especial", c: arredCent(esp), puni: esp });
  if (cands.length === 0) return null;

  let venc = cands[0];
  for (const c of cands.slice(1)) if (c.c < venc.c) venc = c; // empate fica com o anterior
  const zeros = vetor.map(() => 0n);
  if (venc.nome === "bruto") {
    return {
      base: venc.puni,
      vetor: [...vetor],
      pct,
      finalC: finalDe(venc.puni, vetor, pct),
      promocao: "N",
      camada: "B",
      motivo: `menor preço: bruto com cascata (${brl(venc.c)}) venceu`,
      forcado: false,
      avisos: [],
    };
  }
  return {
    base: venc.puni,
    vetor: zeros,
    pct,
    finalC: finalDe(venc.puni, zeros, pct),
    promocao: "S",
    camada: venc.nome === "promo" ? "P" : "E",
    motivo: `menor preço: ${venc.nome} (${brl(venc.c)}) venceu`,
    forcado: false,
    avisos: [],
  };
}

/** Preço escolhido efetivo: `precoEscolhido`, senão o `canal` legado mapeado (distribuidor→3, varejo→2), senão 2. */
export function precoEscolhidoEfetivo(pol: PoliticaPreco): PrecoEscolhido {
  const e = pol.precoEscolhido;
  // null/undefined = valor inicial do combobox (preço 2), pelo `canal` legado se ele vier
  if (e === undefined || e === null) return canalParaPreco(pol.canal);
  // aceita número 1|2|3 e a coluna char do cadastro ("1"|"2"|"3"); qualquer outra coisa é 400
  if (e === 1 || e === "1") return 1;
  if (e === 2 || e === "2") return 2;
  if (e === 3 || e === "3") return 3;
  throw new EntradaInvalida(
    "ENTRADA_INVALIDA",
    "O preço escolhido deve ser 1, 2 ou 3.",
  );
}

/** Canal LEGADO -> preço: distribuidor 3, varejo/ausente 2. */
function canalParaPreco(canal: PoliticaPreco["canal"]): PrecoEscolhido {
  return canal === "distribuidor" ? 3 : 2;
}

/**
 * Canal legado E preço escolhido juntos e DIVERGENTES: a escolha vence, mas o conflito não pode
 * ficar escondido pela migração. Aviso não bloqueante [PROVISÓRIO, errata]: o serviço da F5 deve
 * passar só um dos dois.
 */
function avisoCanalDiverge(pol: PoliticaPreco, produto?: string): Aviso[] {
  if (pol.canal === undefined || pol.precoEscolhido == null) return [];
  const escolha = precoEscolhidoEfetivo(pol);
  const doCanal = canalParaPreco(pol.canal);
  if (escolha === doCanal) return [];
  return [
    {
      codigo: "CANAL_LEGADO_DIVERGE_DA_ESCOLHA",
      mensagem: `${pre(produto)}o canal antigo do cliente (${pol.canal}) corresponde ao preço ${doCanal}, mas o preço escolhido é o ${escolha}; vale o preço escolhido.`,
      dados: {
        canal: pol.canal,
        preco_do_canal: String(doCanal),
        preco_escolhido: String(escolha),
      },
    },
  ];
}

/**
 * D-12 FECHADA: cadeia de preços. O escolhido vem primeiro; só se estiver ZERADO (0 ou vazio) vale
 * "2 e depois 1", excluindo o próprio escolhido: 3 → 2 → 1 · 2 → 1 · 1 → 2.
 */
const CADEIA: Record<PrecoEscolhido, readonly PrecoEscolhido[]> = {
  1: [1, 2],
  2: [2, 1],
  3: [3, 2, 1],
};

/**
 * Primeiro preço da cadeia que não está zerado. `soAbertos` tira o preço 2 (fechado) da disputa:
 * é a "base aberta" do N3 (o REP digitou desconto, a promoção não se aplica). `promocao: 'recusar'`
 * zera o preço 2. `null` = todos zerados.
 */
function escolherPreco(
  tab: LinhaTabela,
  pol: PoliticaPreco,
  promocao: "usar" | "recusar",
  op: OpcoesMotor,
  soAbertos: boolean,
): { preco: PrecoEscolhido; valor: Rac } | null {
  // Leitura PREGUIÇOSA: só se lê (e valida) o preço que a cadeia realmente consulta; um valor ruim
  // num preço que não é usado não derruba o item.
  const ler = (k: PrecoEscolhido): Rac | null =>
    k === 1
      ? precoTabela(tab.bruto, op)
      : k === 2
        ? promocao === "usar"
          ? precoTabela(tab.promo, op)
          : null
        : precoTabela(tab.especial, op);
  for (const k of CADEIA[precoEscolhidoEfetivo(pol)]) {
    if (soAbertos && k === 2) continue;
    const v = ler(k);
    if (v !== null) return { preco: k, valor: v };
  }
  return null;
}

/**
 * Base ABERTA (preços 1 e 3, que aceitam cascata) + P6.3 (peso). Preço 2 já foi tratado antes como
 * preço fechado. Sem nenhum preço de tabela, o preço por peso ainda vale como preço 1.
 * `null` = sem base (P7).
 */
function baseAberta(
  tab: LinhaTabela,
  pol: PoliticaPreco,
  op: OpcoesMotor,
  promocao: "usar" | "recusar" = "usar",
): { base: Rac; camada: Camada; motivo: string } | null {
  const esc = escolherPreco(tab, pol, promocao, op, true);
  // PENDENTE Hamilton P-2: escolha 3 + preço por peso cadastrado: hoje o peso substitui a base do
  // preço 3 (e do 1); aguarda a decisão.
  const peso = basePeso(tab);
  if (peso !== null) {
    return { base: peso, camada: "B", motivo: "base por peso" };
  }
  if (esc === null) return null;
  return esc.preco === 3
    ? { base: esc.valor, camada: "E", motivo: "preço 3 (especial)" }
    : { base: esc.valor, camada: "B", motivo: "preço 1 (bruto)" };
}

/**
 * N3 sem `bruto_informado`: "base aberta" (SPEC §2.1 N3 e EX-24a: bruto 88,51). Em indústria de MENOR
 * PREÇO a base aberta é o BRUTO, sem condição de canal (leitura literal; errata F2a nº 1); o peso só
 * entra se `peso_no_menor_preco` (D-40). Fora do menor preço vale a P6.2 (a) + P6.3.
 */
function baseAbertaN3(
  tab: LinhaTabela,
  pol: PoliticaPreco,
  op: OpcoesMotor,
): { base: Rac; camada: Camada; motivo: string } | null {
  if (!pol.usaMenorPreco) return baseAberta(tab, pol, op);
  const peso = op.peso_no_menor_preco ? basePeso(tab) : null;
  if (peso !== null)
    return { base: peso, camada: "B", motivo: "base por peso" };
  const bruto = precoTabela(tab.bruto, op);
  return bruto === null
    ? null
    : { base: bruto, camada: "B", motivo: "bruto (menor preço)" };
}

/** Preço FECHADO que a política daria (N4 → N5 → P6.1), ou `null` se a política não fecha o preço. */
function precoFechadoDaPolitica(
  tab: LinhaTabela,
  pol: PoliticaPreco,
  vetor: readonly bigint[],
  promocao: "usar" | "recusar",
  op: OpcoesMotor,
): Decisao | null {
  const zeros = vetor.map(() => 0n);
  const liq =
    promocao === "usar" ? precoTabela(pol.promoCliente?.liquido, op) : null;
  if (liq !== null) {
    return {
      base: liq,
      vetor: zeros,
      pct: 0n,
      finalC: arredCent(liq),
      promocao: "S",
      camada: "PC",
      motivo: "promo do cliente (líquido)",
      forcado: false,
      avisos: [],
    };
  }
  // PENDENTE Hamilton P-1: com `for_usa_menor_preco` ligado a escolha do combobox é IGNORADA
  // (calcula os 3 finais e vence o menor, como o V1); aguarda a decisão.
  if (pol.usaMenorPreco) {
    const m = menorPreco(tab, vetor, pctClienteBp(pol, promocao), promocao, op);
    return m !== null && m.promocao === "S" ? m : null;
  }
  // D-12 FECHADA: a promoção da tabela (preço 2) só vale se o preço 2 é o que a cadeia escolhe.
  const esc = escolherPreco(tab, pol, promocao, op, false);
  if (esc !== null && esc.preco === 2) {
    const promo = esc.valor;
    return {
      base: promo,
      vetor: zeros,
      pct: 0n,
      finalC: arredCent(promo),
      promocao: "S",
      camada: "P",
      motivo: "preço 2 (líquido/promoção, fechado)",
      forcado: false,
      avisos: [],
    };
  }
  return null;
}

/**
 * O preço que a REGRA daria SEM a digitação do REP (escolha + cadeia + cascata + promo% do cliente),
 * fora do menor preço e da promoção líquida do cliente. `camada`: P = preço 2 (fechado), E = 3, B = 1.
 */
function precoDaRegra(
  tab: LinhaTabela,
  pol: PoliticaPreco,
  vetorPol: readonly bigint[],
  pct: bigint,
  promocao: "usar" | "recusar",
  op: OpcoesMotor,
): { finalC: bigint; camada: Camada } | null {
  const f = precoFechadoDaPolitica(tab, pol, vetorPol, promocao, op);
  if (f !== null) return { finalC: f.finalC, camada: f.camada };
  const a = baseAberta(tab, pol, op, promocao);
  return a === null
    ? null
    : { finalC: finalDe(a.base, vetorPol, pct), camada: a.camada };
}

/**
 * N3: UM aviso por candidato que daria preço MENOR que o digitado (D-49, RN-92): promoção do
 * cliente, promoção da tabela e, em indústria de menor preço, o especial e o bruto com a cascata
 * da política. Nunca bloqueia.
 */
function avisosIgnorados(
  tab: LinhaTabela,
  pol: PoliticaPreco,
  vetorPol: readonly bigint[],
  pct: bigint,
  finalC: bigint,
  promocao: "usar" | "recusar",
  op: OpcoesMotor,
  produto?: string,
): Aviso[] {
  const avisos: Aviso[] = [];
  const dif = (menor: bigint): string => brl(finalC - menor);
  const dados = (c: bigint): Record<string, string> => ({
    valor: centTexto(c),
    diferenca: centTexto(finalC - c),
  });
  if (promocao === "usar") {
    const liq = precoTabela(pol.promoCliente?.liquido, op);
    if (liq !== null && arredCent(liq) < finalC) {
      const c = arredCent(liq);
      avisos.push({
        codigo: "PROMO_CLIENTE_IGNORADA",
        mensagem: `${pre(produto)}havia promoção do cliente (${brl(c)}), que sairia ${dif(c)} mais barata; vale o preço que você informou.`,
        dados: dados(c),
      });
    }
  }
  if (
    !pol.usaMenorPreco &&
    !(
      promocao === "usar" && precoTabela(pol.promoCliente?.liquido, op) !== null
    )
  ) {
    // I-3: compara com o preço que a REGRA daria sem a digitação (escolha + cadeia + cascata), não
    // com a promoção da tabela (que só é o preço da regra quando a cadeia cai no 2).
    const regra = precoDaRegra(tab, pol, vetorPol, pct, promocao, op);
    if (regra !== null && regra.finalC < finalC) {
      const c = regra.finalC;
      const doPromo = regra.camada === "P";
      avisos.push({
        codigo: doPromo ? "PROMO_TABELA_IGNORADA" : "PRECO_ESCOLHIDO_IGNORADO",
        mensagem: doPromo
          ? `${pre(produto)}a promoção da tabela (${brl(c)}) sairia ${dif(c)} mais barata; vale o preço que você informou.`
          : `${pre(produto)}o preço ${regra.camada === "E" ? "3 (especial)" : "1 (bruto)"} com os descontos da política (${brl(c)}) sairia ${dif(c)} mais barato; vale o preço que você informou.`,
        dados: {
          ...dados(c),
          preco: regra.camada === "P" ? "2" : regra.camada === "E" ? "3" : "1",
        },
      });
    }
  }
  if (promocao === "usar" && pol.usaMenorPreco) {
    // PENDENTE Hamilton P-1: com menor preço ligado a escolha do combobox é IGNORADA (comportamento
    // atual mantido); a promoção da tabela continua candidata do menor preço.
    const promo = precoTabela(tab.promo, op);
    if (promo !== null && arredCent(promo) < finalC) {
      const c = arredCent(promo);
      avisos.push({
        codigo: "PROMO_TABELA_IGNORADA",
        mensagem: `${pre(produto)}a promoção da tabela (${brl(c)}) sairia ${dif(c)} mais barata; vale o preço que você informou.`,
        dados: dados(c),
      });
    }
  }
  if (pol.usaMenorPreco) {
    const esp = precoTabela(tab.especial, op);
    if (esp !== null && arredCent(esp) < finalC) {
      const c = arredCent(esp);
      avisos.push({
        codigo: "MENOR_PRECO_IGNORADO",
        mensagem: `${pre(produto)}o especial de ${brl(c)} sairia ${dif(c)} mais barato; vale o preço que você informou.`,
        dados: { ...dados(c), candidato: "especial" },
      });
    }
    const brutoBase =
      (op.peso_no_menor_preco ? basePeso(tab) : null) ??
      precoTabela(tab.bruto, op);
    if (brutoBase !== null) {
      const c = arredCent(aplicarFatores(brutoBase, vetorPol));
      if (c < finalC) {
        avisos.push({
          codigo: "MENOR_PRECO_IGNORADO",
          mensagem: `${pre(produto)}o bruto com os descontos da política de ${brl(c)} sairia ${dif(c)} mais barato; vale o preço que você informou.`,
          dados: { ...dados(c), candidato: "bruto" },
        });
      }
    }
  }
  return avisos;
}

/**
 * Calcula um item NOVO (sem `ite_lancto`): N1..N5 e P6/P7 da §2.1.
 * Erros de entrada (400) e de preço (422 `SEM_PRECO`) voltam em `Resultado`.
 */
export function calcularItemNovo(
  entrada: EntradaItem,
  ctx: ContextoItemNovo,
  opcoes: Partial<OpcoesMotor> = {},
): Resultado<ItemCalculado> {
  const inf = guardar(() =>
    validarImpostosInformados(entrada.impostos_informados),
  );
  if (!inf.ok) return inf;
  const r = calcularItemNovoPelaTabela(entrada, ctx, opcoes);
  if (!r.ok || !temImpostos(inf.valor)) return r;
  const op = normalizarOpcoes(opcoes);
  return guardar(() =>
    comImpostosInformados(
      r.valor,
      inf.valor,
      ctx.suframa === true,
      op,
      ctx.produto,
    ),
  );
}

/**
 * Raspa R3b — item NOVO com IPI/ST informado: o preço é o do motor (nada muda nele); o percentual informado substitui o da
 * tabela e os valores com IPI/ST são refeitos pela MESMA fórmula (RN-16). SUFRAMA: 0 e aviso. O motivo registra a troca.
 */
function comImpostosInformados(
  item: ItemCalculado,
  inf: ImpostosInformados,
  suframa: boolean,
  op: OpcoesMotor,
  produto?: string,
): ItemCalculado {
  if (suframa) {
    return {
      ...item,
      avisos: [...item.avisos, ...avisoImpostoSuframa(inf, produto)],
    };
  }
  const totC = arredCent(lerDec(item.totliquido));
  const ipiBp = inf.ipi ?? pctBp(item.ipi);
  const stBp = inf.st ?? pctBp(item.st);
  const { vi, vs } = impostosFormula(totC, ipiBp, stBp, op);
  return {
    ...item,
    ipi: inf.ipi !== null ? bpTexto(inf.ipi) : item.ipi,
    st: inf.st !== null ? bpTexto(inf.st) : item.st,
    valcomipi: centTexto(vi),
    valcomst: centTexto(vs),
    motivo: `${item.motivo}; IPI/ST informados`,
  };
}

function calcularItemNovoPelaTabela(
  entrada: EntradaItem,
  ctx: ContextoItemNovo,
  opcoes: Partial<OpcoesMotor> = {},
): Resultado<ItemCalculado> {
  const op = normalizarOpcoes(opcoes);
  return guardar<ItemCalculado>(() => {
    const { tabela: tab, politica: pol, produto } = ctx;
    const suframa = ctx.suframa === true;
    const promocao = entrada.promocao ?? "usar";
    const qtd = validarQuantidade(entrada.quantidade, op, produto);
    const liquido = validarDinheiroInformado(
      entrada.liquido_informado,
      "Preço final",
    );
    const bruto = validarDinheiroInformado(
      entrada.bruto_informado,
      "Preço-base",
    );
    const inf = validarDescontosInformados(entrada.descontos_informados);
    if (liquido !== null && (bruto !== null || inf.size > 0)) {
      throw new EntradaInvalida(
        "ENTRADA_INVALIDA",
        `${pre(produto)}o preço final não pode vir junto de preço-base ou descontos.`,
      );
    }
    const avisosAdd = [
      ...avisoAddCadastro(pol),
      ...avisoCanalDiverge(pol, produto),
      ...avisoAddDaTabela(tab, entrada.add_da_tabela === true, inf.has(9), produto),
    ];
    const zeros = CHAVES.map(() => 0n);

    // N2 — preço final informado: D = 0, 'S', camada M.
    if (liquido !== null) {
      const finalC = arredCent(liquido);
      return montarItemNovo(
        {
          base: liquido,
          vetor: zeros,
          pct: 0n,
          finalC,
          promocao: "S",
          camada: "M",
          motivo: "preço final informado",
          forcado: false,
          avisos: avisosAdd,
        },
        qtd,
        tab,
        suframa,
        op,
      );
    }

    const pol0 = vetorPolitica(pol, tab, entrada.add_da_tabela === true);
    const pct = pctClienteBp(pol, promocao);
    validarVetorPolitica(pol0.v, pct, produto);

    // N3 — preço-base e/ou descontos informados: o digitado prevalece, COM AVISO (D-49).
    if (bruto !== null || inf.size > 0) {
      const forcar = entrada.forcar_descontos === true && bruto === null;
      const fechado = forcar
        ? precoFechadoDaPolitica(tab, pol, pol0.v, promocao, op)
        : null;
      if (fechado !== null) {
        // Passo F2 do Forçar (D-53b): promo LÍQUIDA do cliente (camada PC) fica SECA, com aviso, no
        // padrão `seca`; com `aplica` recebe os descontos informados. N4 não é preço fechado
        // "forçável" como os demais (errata F2a nº 2).
        if (fechado.camada === "PC" && op.forcar_promo_liquida === "seca") {
          return montarItemNovo(
            {
              ...fechado,
              forcado: false,
              avisos: [
                ...avisosAdd,
                {
                  codigo: "FORCAR_SEM_EFEITO_PROMO_LIQUIDA",
                  mensagem: `${pre(produto)}está na promoção líquida do cliente (${brl(fechado.finalC)}); os descontos do pedido não se aplicam a ele.`,
                  dados: { valor: centTexto(fechado.finalC) },
                },
              ],
            },
            qtd,
            tab,
            suframa,
            op,
          );
        }
        // Forçar sobre o preço fechado que a política daria: vetor-base 0 + só os informados (EX-24b).
        const vetor = aplicarInformados(zeros, inf);
        return montarItemNovo(
          {
            base: fechado.base,
            vetor,
            pct: 0n,
            finalC: finalDe(fechado.base, vetor, 0n),
            promocao: "S",
            camada: "M",
            motivo: `${fechado.motivo}, com descontos forçados`,
            forcado: true,
            avisos: avisosAdd,
          },
          qtd,
          tab,
          suframa,
          op,
        );
      }
      let base: Rac;
      let camada: Camada;
      let motivo: string;
      if (bruto !== null) {
        base = centRac(arredCent(bruto));
        camada = "M";
        motivo = "preço-base informado";
      } else {
        const aberta = baseAbertaN3(tab, pol, op);
        if (aberta === null) return semPreco(produto, ctx.tabelaNome);
        base = aberta.base;
        camada = aberta.camada;
        motivo = aberta.motivo;
      }
      const vetor = aplicarInformados(pol0.v, inf);
      const finalC = finalDe(base, vetor, pct);
      return montarItemNovo(
        {
          base,
          vetor,
          pct,
          finalC,
          promocao: "N",
          camada,
          motivo: `${motivo}, descontos informados`,
          forcado: false,
          avisos: [
            ...avisosAdd,
            ...avisosIgnorados(
              tab,
              pol,
              pol0.v,
              pct,
              finalC,
              promocao,
              op,
              produto,
            ),
          ],
        },
        qtd,
        tab,
        suframa,
        op,
      );
    }

    // N4 — promo líquida do cliente.
    // N5 — menor preço.
    // P6.1 — promo da tabela.
    const fechado = precoFechadoDaPolitica(tab, pol, pol0.v, promocao, op);
    if (fechado !== null) {
      return montarItemNovo(
        { ...fechado, avisos: avisosAdd },
        qtd,
        tab,
        suframa,
        op,
      );
    }
    if (pol.usaMenorPreco) {
      const m = menorPreco(tab, pol0.v, pct, promocao, op);
      if (m === null) return semPreco(produto, ctx.tabelaNome);
      return montarItemNovo({ ...m, avisos: avisosAdd }, qtd, tab, suframa, op);
    }
    // P6.2 + P6.3 + P6.4 (preço escolhido 1 ou 3, com cascata)
    const aberta = baseAberta(tab, pol, op, promocao);
    if (aberta === null) return semPreco(produto, ctx.tabelaNome);
    return montarItemNovo(
      {
        base: aberta.base,
        vetor: pol0.v,
        pct,
        finalC: finalDe(aberta.base, pol0.v, pct),
        promocao: "N",
        camada: aberta.camada,
        motivo: `${aberta.motivo} × cascata (${pol0.origem})`,
        forcado: false,
        avisos: avisosAdd,
      },
      qtd,
      tab,
      suframa,
      op,
    );
  });
}

/** P7 — nenhuma base: SEM_PRECO (422 ao gravar). */
function semPreco(produto?: string, tabelaNome?: string): never {
  throw new EntradaInvalida(
    "SEM_PRECO",
    `${pre(produto)}sem preço na tabela${tabelaNome ? ` ${tabelaNome}` : ""}. Informe o preço ou escolha outra tabela.`,
    422,
  );
}

/* ================== item EXISTENTE: U, classe e toques (RN-71) ================ */

export interface UnitarioReferencia {
  /** Fração exata; o que se grava é `arred2(u)`. */
  u: Rac;
  regra: 1 | 2 | 3 | 4;
}

const TOLERANCIA = rac(5n, 1000n); // R$ 0,005

/**
 * RN-71 — unitário de referência U, com as guardas de quantidade 0 e total 0 (EX-45).
 * Nunca divide por quantidade 0 nem por total 0. `null` = sem U (exige o preço final, E3).
 */
export function unitarioReferencia(
  g: LinhaGravada,
  opcoes: Partial<OpcoesMotor> = {},
): UnitarioReferencia | null {
  const op = normalizarOpcoes(opcoes);
  const qtd = lerDec(g.quantidade);
  const pl = lerOpc(g.puniliq);
  const total = lerOpc(g.totliquido);
  if (qtd.n > 0n && total !== null && total.n > 0n) {
    if (pl === null) return { u: div(total, qtd), regra: 2 };
    const confere = cmp(absR(sub(mul(pl, qtd), total)), TOLERANCIA) <= 0;
    if (confere) return { u: pl, regra: 1 };
    return { u: op.u_pelo_total ? div(total, qtd) : pl, regra: 3 };
  }
  if (pl !== null) return { u: pl, regra: 4 };
  return null;
}

/** Reproduzível: U existe e |puni × Π(1 − Dn/100) − U| ≤ 0,005 (RN-71, "Classe"). */
export function classificarItemExistente(
  g: LinhaGravada,
  opcoes: Partial<OpcoesMotor> = {},
): { classe: ClasseItem; unitario: UnitarioReferencia | null } {
  const unitario = unitarioReferencia(g, opcoes);
  const puni = lerOpc(g.puni);
  if (unitario === null || puni === null) return { classe: "legado", unitario };
  // RN-71: desconto gravado CRU (sem arredondar a 2 casas), como `coalesce(ite_desN,0)::numeric`
  // do Apêndice A; D nulo = 0, zero é pulado.
  let exato: Rac = puni;
  for (let i = 0; i < 11; i++) {
    const dn = lerOpc(g.des[i]) ?? ZERO;
    if (dn.n !== 0n) exato = mul(exato, sub(rac(1n), div(dn, rac(100n))));
  }
  const ok = cmp(absR(sub(exato, unitario.u)), TOLERANCIA) <= 0;
  return { classe: ok ? "reproduzivel" : "legado", unitario };
}

/**
 * Função de CONGELAMENTO (RN-71.2): `arred2(U)` em centavos. É a medida do AC-13(b) quando
 * aplicada sem mudar a quantidade.
 */
export function congelarUnitario(
  g: LinhaGravada,
  opcoes: Partial<OpcoesMotor> = {},
): string | null {
  const u = unitarioReferencia(g, opcoes);
  return u === null ? null : centTexto(arredCent(u.u));
}

function erroLegado(produto?: string): ErroCalculo {
  return {
    codigo: "ITEM_LEGADO_PRECO_FIXO",
    mensagem:
      `${pre(produto)}item antigo: o preço gravado não sai dos descontos; ` +
      "para corrigi-lo use 'Corrigir o preço deste item' (preço final) ou remova e inclua de novo.",
    http: 422,
  };
}

/** Promo% do item existente (D-53): gravado × vigente. */
export function promoPctDoItemExistente(
  g: LinhaGravada,
  promoPctVigente: TextoDecimal,
  opcoes: Partial<OpcoesMotor> = {},
): string {
  const op = normalizarOpcoes(opcoes);
  const t =
    op.promo_origem === "gravado" ? g.desc_promo_cliente : promoPctVigente;
  return bpTexto(pctBp(t));
}

/** RN-71.3 — imposto de item EXISTENTE: percentuais gravados; valcom NULL fica NULL; senão proporcional. */
function impostosExistente(
  g: LinhaGravada,
  totNovoC: bigint,
  op: OpcoesMotor,
): { valcomipi: string | null; valcomst: string | null } {
  const totAntigo = lerOpc(g.totliquido);
  const antigoPositivo = totAntigo !== null && totAntigo.n > 0n;
  const f = impostosFormula(totNovoC, pctBp(g.ipi), pctBp(g.st), op);
  const prop = (antigo: Rac): bigint =>
    arredCent(mul(antigo, div(centRac(totNovoC), totAntigo as Rac)));
  const vi = lerOpc(g.valcomipi);
  const vs = lerOpc(g.valcomst);
  return {
    valcomipi: vi === null ? null : centTexto(antigoPositivo ? prop(vi) : f.vi),
    valcomst: vs === null ? null : centTexto(antigoPositivo ? prop(vs) : f.vs),
  };
}

/** RN-72 — variações EXATAS de cada coluna do cabeçalho. */
function deltasDe(
  g: LinhaGravada,
  novo: {
    totliquidoC: bigint;
    totbrutoC: bigint | null;
    valcomipi: string | null;
  },
  qtdNova: Rac,
  puniRef: Rac | null,
  precoTocado = false,
): DeltasCabecalho {
  const qtdAntiga = lerDec(g.quantidade);
  const totLiqAntigo = lerOpc(g.totliquido) ?? ZERO;
  const dLiq = sub(centRac(novo.totliquidoC), totLiqAntigo);

  let dBruto: Rac | null;
  const brutoAntigo = lerOpc(g.totbruto);
  if (brutoAntigo !== null) {
    dBruto =
      novo.totbrutoC === null
        ? null
        : sub(centRac(novo.totbrutoC), brutoAntigo);
  } else if (puniRef !== null) {
    // totbruto NULL, só QUANTIDADE (EX-35): o bruto é sempre conhecido pelo ite_puni (RN-72).
    dBruto = mul(centRac(arredCent(puniRef)), sub(qtdNova, qtdAntiga));
  } else if (!precoTocado) {
    dBruto = null; // só quantidade, item sem puni: nada a variar
  } else {
    // totbruto NULL + toque de PREÇO (E3/E4), leitura (D) do Hamilton (04/11/2026, R2): o item passa
    // a ter valor (RN-71.4), mas o cabeçalho NÃO muda pela parte do preço -> variação 0 (null).
    dBruto = null;
  }

  const ipiAntigo = lerOpc(g.valcomipi);
  const dIpi =
    ipiAntigo === null || novo.valcomipi === null
      ? null
      : sub(lerDec(novo.valcomipi), ipiAntigo);

  const semVar = (r: Rac | null): string | null =>
    r === null || r.n === 0n ? null : racTexto(r);
  return {
    totliq: semVar(dLiq),
    totbruto: semVar(dBruto),
    totalipi: semVar(dIpi),
  };
}

/**
 * Calcula o toque num item EXISTENTE (`ite_lancto` conhecido): E1, E2, E3 e E4 da §2.1, com o
 * E0 como função de classificação. Item legado só aceita complemento, quantidade e (D-56/D-57) o
 * preço final. A política atual NUNCA é lida aqui (regra-guia D-08/D-47).
 *
 * FORA DA F2a: E5 (reaplicar política / último preço, RN-22), Forçar (EX-40, D-53b), E3 em item
 * LEGADO com o interruptor ligado (D-56/D-57), E4 com promo% != 0 (D-53), `recalcular_impostos`.
 */
export function calcularItemExistente(
  entrada: EntradaItem,
  ctx: ContextoItemExistente,
  opcoes: Partial<OpcoesMotor> = {},
): Resultado<ItemExistenteCalculado> {
  const op = normalizarOpcoes(opcoes);
  return guardar<ItemExistenteCalculado>(() => {
    const g = ctx.gravado;
    const produto = ctx.produto;
    const temQtd = !vazio(entrada.quantidade);
    const qtdNova = temQtd
      ? validarQuantidade(entrada.quantidade, op, produto)
      : lerDec(g.quantidade);
    const liquido = validarDinheiroInformado(
      entrada.liquido_informado,
      "Preço final",
    );
    const bruto = validarDinheiroInformado(
      entrada.bruto_informado,
      "Preço-base",
    );
    const inf = validarDescontosInformados(entrada.descontos_informados);
    if (liquido !== null && (bruto !== null || inf.size > 0)) {
      throw new EntradaInvalida(
        "ENTRADA_INVALIDA",
        `${pre(produto)}o preço final não pode vir junto de preço-base ou descontos.`,
      );
    }
    const acaoPreco =
      liquido !== null ||
      bruto !== null ||
      inf.size > 0 ||
      entrada.forcar_descontos === true;
    const { classe, unitario } = classificarItemExistente(g, op);
    // Raspa R3b — IPI/ST informado: os valores com imposto saem da FÓRMULA com o percentual novo (não da proporção do
    // gravado, que carregaria o percentual antigo). SUFRAMA: 0 (o mesmo que a trigger grava).
    const impInf = validarImpostosInformados(entrada.impostos_informados);
    const mudaImposto = temImpostos(impInf);
    const suframaImp = ctx.suframa === true;
    const avisosImp = suframaImp ? avisoImpostoSuframa(impInf, produto) : [];
    const ipiNovoBp = suframaImp ? 0n : (impInf.ipi ?? pctBp(g.ipi));
    const stNovoBp = suframaImp ? 0n : (impInf.st ?? pctBp(g.st));
    const impostosDoToque = (
      totNovoC: bigint,
    ): {
      valcomipi: string | null;
      valcomst: string | null;
      ipi?: string;
      st?: string;
    } => {
      if (!mudaImposto) return impostosExistente(g, totNovoC, op);
      const f = impostosFormula(totNovoC, ipiNovoBp, stNovoBp, op);
      return {
        valcomipi: centTexto(f.vi),
        valcomst: centTexto(f.vs),
        ...(suframaImp || impInf.ipi !== null
          ? { ipi: bpTexto(ipiNovoBp) }
          : {}),
        ...(suframaImp || impInf.st !== null ? { st: bpTexto(stNovoBp) } : {}),
      };
    };

    // E0 — item LEGADO: preço-base, descontos, forçar → 422.
    if (classe === "legado" && acaoPreco) {
      if (
        liquido !== null &&
        bruto === null &&
        inf.size === 0 &&
        entrada.forcar_descontos !== true
      ) {
        // E3 em legado ("Corrigir o preço deste item", D-57).
        if (op.legado_aceita_preco_final) {
          // FORA DA F2a: D-56/D-57 (E3 em legado: prévia + confirmação)
          foraDaF2a("corrigir o preço de item antigo, D-56/D-57");
        }
      }
      throw new EntradaInvalida(
        erroLegado(produto).codigo,
        erroLegado(produto).mensagem,
        422,
      );
    }

    if (!acaoPreco) {
      if (entrada.promocao !== undefined) {
        throw new EntradaInvalida(
          "ENTRADA_INVALIDA",
          `${pre(produto)}para trocar a promoção por outro preço, informe o preço-base.`,
        );
      }
      // EI (raspa R3b) — só IPI/ST: quantidade, preço e total intactos (não são escritos); só os valores com imposto.
      if (!temQtd && mudaImposto) {
        const totC = arredCent(lerOpc(g.totliquido) ?? ZERO);
        const imp = impostosDoToque(totC);
        return {
          tipo: "EI",
          classe,
          // quantidade e total como GRAVADOS (texto do banco): o serviço não os escreve, só confere.
          escreve: {
            quantidade: g.quantidade,
            totbruto: null,
            totliquido: vazio(g.totliquido) ? "0.00" : (g.totliquido as string),
            ...imp,
          },
          // só o IPI do cabeçalho varia (pela variação do valor com IPI); líquido e bruto não mudam
          deltas: {
            ...deltasDe(
              g,
              { totliquidoC: totC, totbrutoC: null, valcomipi: imp.valcomipi },
              lerDec(g.quantidade),
              null,
            ),
            totliq: null,
            totbruto: null,
          },
          avisos: avisosImp,
        } satisfies ItemExistenteCalculado;
      }
      // E1 — só complemento: nenhuma coluna de dinheiro é escrita (RN-71.1).
      if (!temQtd) {
        return {
          tipo: "E1",
          classe,
          escreve: null,
          deltas: null,
          avisos: [],
        } satisfies ItemExistenteCalculado;
      }
      // E2 — só quantidade: unitário CONGELADO = arred2(U) (RN-71.2), qualquer classe.
      if (unitario === null) {
        throw new EntradaInvalida(
          erroLegado(produto).codigo,
          erroLegado(produto).mensagem,
          422,
        );
      }
      const uC = arredCent(unitario.u);
      const totC = divArred(uC * qtdNova.n, qtdNova.d);
      const qtdAntiga = lerDec(g.quantidade);
      const brutoAntigo = lerOpc(g.totbruto);
      const puni = lerOpc(g.puni);
      let totbrutoC: bigint | null = null;
      if (brutoAntigo !== null) {
        totbrutoC =
          qtdAntiga.n > 0n
            ? arredCent(mul(brutoAntigo, div(qtdNova, qtdAntiga)))
            : puni === null
              ? null
              : arredCent(mul(centRac(arredCent(puni)), qtdNova));
      }
      const imp = impostosDoToque(totC);
      const escreve: EscritaItem = {
        quantidade: racTexto(qtdNova),
        totbruto: totbrutoC === null ? null : centTexto(totbrutoC),
        totliquido: centTexto(totC),
        valcomipi: imp.valcomipi,
        valcomst: imp.valcomst,
        ...(imp.ipi !== undefined ? { ipi: imp.ipi } : {}),
        ...(imp.st !== undefined ? { st: imp.st } : {}),
      };
      return {
        tipo: "E2",
        classe,
        escreve,
        deltas: deltasDe(
          g,
          { totliquidoC: totC, totbrutoC, valcomipi: imp.valcomipi },
          qtdNova,
          puni,
        ),
        avisos: avisosImp,
      } satisfies ItemExistenteCalculado;
    }

    // ---- toque (c): preço. Só item REPRODUZÍVEL chega aqui. ----
    const zeros = CHAVES.map(() => 0n);
    const avisos: Aviso[] = [];
    let base: Rac;
    let vetor: bigint[];
    let promocao: "S" | "N";
    let forcado: boolean;
    let tipo: "E3" | "E4";
    let motivo: string;

    if (liquido !== null) {
      // E3 — preço final: D = 0, 'S', camada M.
      tipo = "E3";
      base = liquido;
      vetor = zeros;
      promocao = "S";
      forcado = false;
      motivo = "preço final informado";
    } else {
      if (bruto === null && inf.size === 0) {
        throw new EntradaInvalida(
          "ENTRADA_INVALIDA",
          `${pre(produto)}informe o preço-base ou os descontos a alterar.`,
        );
      }
      tipo = "E4";
      // promo% = 0 no recorte da F2a (D-53 FORA): lança se o item tem promo%.
      const pctTxt = promoPctDoItemExistente(g, ctx.promoPctVigente, op);
      if (pctBp(pctTxt) !== 0n) {
        // FORA DA F2a: D-53 (origem do promo% do cliente em item existente)
        foraDaF2a("item com promoção percentual do cliente, D-53");
      }
      const puniGravado = lerOpc(g.puni);
      base =
        bruto !== null
          ? centRac(arredCent(bruto))
          : baseGravada(puniGravado as Rac, op); // reproduzível => puni existe
      const gravados: bigint[] = [];
      for (let i = 0; i < 11; i++) gravados.push(pctBp(g.des[i]));
      vetor = aplicarInformados(gravados, inf);

      const gravadoFechado = g.promocao === "S" && g.forcado !== true;
      const introduzFator = [...inf.values()].some((bp) => bp !== 0n);
      if (
        gravadoFechado &&
        introduzFator &&
        entrada.forcar_descontos !== true
      ) {
        throw new EntradaInvalida(
          "DESCONTO_EM_PRECO_FECHADO",
          `${pre(produto)}o item está em preço de promoção (fechado); para dar desconto use "Forçar desconto".`,
          422,
        );
      }
      // `ite_promocao` de saída continua o GRAVADO; 'S' só vira 'N' com 'recusar' + preço-base.
      if (entrada.promocao === "recusar" && bruto === null) {
        throw new EntradaInvalida(
          "ENTRADA_INVALIDA",
          `${pre(produto)}para trocar a promoção por outro preço, informe o preço-base.`,
        );
      }
      promocao =
        entrada.promocao === "recusar" ? "N" : g.promocao === "S" ? "S" : "N";
      forcado = g.forcado === true || entrada.forcar_descontos === true;
      motivo = "preço-base/descontos informados sobre o item gravado";
    }

    const finalC = finalDe(base, vetor, 0n);
    const totC = divArred(finalC * qtdNova.n, qtdNova.d);
    // RN-71.4 (vale a v5; errata nº 3 REVOGADA pelo Hamilton em 04/11/2026): no toque de preço
    // `ite_totbruto` = arred2(base efetiva) × quantidade; se era NULL, PASSA A TER VALOR.
    const totbrutoC = arredCent(mul(base, qtdNova));
    const imp = impostosDoToque(totC);
    const escreve: EscritaItem = {
      quantidade: racTexto(qtdNova),
      puni: racTexto(base),
      puniliq: centTexto(finalC),
      des: vetor.map(bpTexto),
      desc_promo_cliente: bpTexto(0n),
      promocao,
      camada: "M",
      forcado,
      descontos_texto: textoDescontos(vetor),
      motivo,
      totbruto: totbrutoC === null ? null : centTexto(totbrutoC),
      totliquido: centTexto(totC),
      valcomipi: imp.valcomipi,
      valcomst: imp.valcomst,
      ...(imp.ipi !== undefined ? { ipi: imp.ipi } : {}),
      ...(imp.st !== undefined ? { st: imp.st } : {}),
    };
    return {
      tipo,
      classe,
      escreve,
      deltas: deltasDe(
        g,
        { totliquidoC: totC, totbrutoC, valcomipi: imp.valcomipi },
        qtdNova,
        null,
        true,
      ),
      avisos: [...avisos, ...avisosImp],
    } satisfies ItemExistenteCalculado;
  });
}

/* ================================== totais ================================== */

export interface TotaisPedido {
  totbruto: string;
  totliq: string;
}

/**
 * RN-17 / RN-72 (pedido NOVO) — soma em centavos, sem arredondamento por item. Item legado com mais
 * de 2 casas entra pelo valor gravado e a SOMA é arredondada uma vez.
 * FORA DA F2a: `ped_totalipi` = Σ `ite_valcomipi` (D-18).
 */
export function calcularPedido(
  itens: readonly { totbruto?: TextoDecimal; totliquido: string }[],
): TotaisPedido {
  let bruto = ZERO;
  let liq = ZERO;
  for (const i of itens) {
    bruto = add(bruto, lerOpc(i.totbruto) ?? ZERO);
    liq = add(liq, lerDec(i.totliquido));
  }
  return {
    totbruto: centTexto(arredCent(bruto)),
    totliq: centTexto(arredCent(liq)),
  };
}

/**
 * RN-72 (pedido EXISTENTE) — `novo = arred2(antigo + Σ variações)`. Devolve `null` quando não há
 * variação (a coluna não é escrita). O resíduo antigo só muda nesse momento.
 */
export function aplicarVariacaoCabecalho(
  antigo: string,
  variacoes: readonly (string | null)[],
): string | null {
  const reais = variacoes.filter((v): v is string => v !== null);
  if (reais.length === 0) return null;
  const soma = reais.reduce((s, v) => add(s, lerDec(v)), lerDec(antigo));
  return centTexto(arredCent(soma));
}

/**
 * RN-72 — variação do cabeçalho ao REMOVER um item gravado: o que ele valia sai do total. `ite_totbruto` NULL →
 * arred2(`ite_puni`) × quantidade (o bruto é sempre conhecido pelo `ite_puni`); `ite_valcomipi` NULL → sem variação.
 * É a MESMA regra de `deltasDe` (quantidade nova = 0); fica aqui para o serviço não refazer aritmética de dinheiro (M-6).
 */
export function variacaoDeRemocao(g: LinhaGravada): DeltasCabecalho {
  const liq = lerOpc(g.totliquido);
  const bruto = lerOpc(g.totbruto);
  const puni = lerOpc(g.puni);
  const ipi = lerOpc(g.valcomipi);
  let dBruto: Rac | null = null;
  if (bruto !== null) dBruto = sub(ZERO, bruto);
  else if (puni !== null)
    dBruto = sub(ZERO, mul(centRac(arredCent(puni)), lerDec(g.quantidade)));
  const semVar = (r: Rac | null): string | null =>
    r === null || r.n === 0n ? null : racTexto(r);
  return {
    totliq: liq === null ? null : semVar(sub(ZERO, liq)),
    totbruto: semVar(dBruto),
    totalipi: ipi === null ? null : semVar(sub(ZERO, ipi)),
  };
}

/** RN-110 / EX-16 — quanto falta para o pedido mínimo (`null` = atingido). Só informa, nunca bloqueia. */
export function faltaParaPedidoMinimo(
  minimo: string,
  totliq: string,
): string | null {
  const falta = sub(lerDec(minimo), lerDec(totliq));
  return falta.n > 0n ? centTexto(arredCent(falta)) : null;
}

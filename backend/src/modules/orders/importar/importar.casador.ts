/**
 * CASADOR DO FUNIL «IMPORTAR PARA O PEDIDO» (R4 B1) — funções PURAS (sem banco): leitura da quantidade e do preço do arquivo,
 * casamento de cada código com o catálogo da indústria e a consolidação dos repetidos. O serviço (`importar.service.ts`)
 * carrega o catálogo, o de-para do cliente e o preço do motor; aqui só se decide.
 *
 * ── O que o V1 fazia (`RepOne/src/modules/pedidos/pages/ImportModals.tsx`) ─────────────────────────────────────────────
 *   - `matchProductInfo` (62-175): 10 passos no NAVEGADOR, com `find` (o PRIMEIRO que bate, nunca «é único?»); EAN, código
 *     original, conversão, normalizado, sem zeros e numérico entravam como EXATOS; o passo «fragmento» (167-172) quebrava o
 *     código em pedaços e casava qualquer pedaço com 3+ caracteres;
 *   - `parseBrFloat(...) || 1` (191, 553, 706, 722, 735, 919): quantidade ilegível, vazia ou zero virava 1 EM SILÊNCIO, e
 *     `parseFloat("1.000")` lia mil como 1;
 *   - repetidos: «a última quantidade do arquivo vence» (regra Hamilton 2026-05-22, `mergeImportedItems` 448-470 e o Magic
 *     1375-1397, que mantém uma linha só quando a quantidade repete igual) — com um aviso.
 *
 * ── O que o V2 faz ───────────────────────────────────────────────────────────────────────────────────────────────────
 *   1. CASADO só por CÓDIGO EXATO (`pro_codprod`) ou pelo de-para que o REP já confirmou para o cliente; todo o resto é
 *      APROXIMADO e só vira item com a marca explícita do REP (memória «quatro padrões»: casamento errado é pior que
 *      duplicata). Cada passo aproximado exige candidato ÚNICO; ambíguo = «não encontrado» com os candidatos no motivo, e o
 *      casamento PARA ali (nunca desce a um passo mais frouxo depois de uma ambiguidade). O «fragmento» do V1 NÃO existe;
 *   2. só entra produto com linha ATIVA na tabela escolhida (e ativo no cadastro quando `PRO_STATUS_DECIDE` ligar, ver
 *      `importar.repositorio.ts`: hoje o flag do cadastro é FALSO na MOBENSANI); o código exato de um produto inativo ou sem
 *      preço na tabela é «não encontrado» COM O MOTIVO (e não procura aproximado: o produto é aquele);
 *   3. quantidade ilegível, vazia, zero, negativa ou com mais de 3 casas é ERRO EXPLÍCITO da linha. Texto segue o pt-BR do
 *      REP: «1,5» = um e meio, «1.234,5» e «1.234.567» com milhar; UM ponto sem vírgula («1.5», «12.000») é ambíguo e
 *      volta pedindo o número sem dúvida (nunca adivinha). Número de planilha (JSON) vale como é;
 *   4. repetido (o mesmo produto em mais de uma linha) CONSOLIDA numa linha só e é MARCADO (linhas e quantidades de
 *      origem), pela regra do V1 — última quantidade vence — reversível na constante `REGRA_DO_REPETIDO`;
 *   5. produto sempre com CÓDIGO (memória «produto sempre com código»); preço = o do motor, o do arquivo só aparece como
 *      divergência.
 */
import { canonico } from "../pedido.regras";

/** Teto do funil: a R.O tem pedido de 718 itens (12 meses, E3); cabe no limite de 1 MB do rascunho. */
export const LIMITE_LINHAS_DO_IMPORTAR = 1000;
/** Código cru maior que isto não é código (EAN tem 14; conversão e original cabem folgados). */
export const TAMANHO_MAXIMO_DO_CODIGO = 60;
/**
 * Produto repetido no arquivo: `ultima` = a última quantidade vence (regra do V1, Hamilton 2026-05-22); `soma` = soma as
 * quantidades. Nos dois casos a linha consolidada é MARCADA com as linhas e quantidades de origem.
 */
export const REGRA_DO_REPETIDO: "ultima" | "soma" = "ultima";

export interface ProdutoDoImportar {
  proId: number;
  codigo: string;
  nome: string | null;
  codigoDeBarras: string | null;
  codigoOriginal: string | null;
  conversao: string | null;
  /** `pro_status IS FALSE` */
  inativo: boolean;
  /** tem linha ATIVA na tabela escolhida (a mesma regra de `produtosDaTabelaComPreco`) */
  temLinhaAtiva: boolean;
}

export type RegraExata = "exato" | "de_para_cliente";
export type RegraAproximada =
  | "codigo_de_barras"
  | "codigo_original"
  | "conversao"
  | "normalizado"
  | "sem_zeros_a_esquerda"
  | "comeco_do_codigo"
  | "catalogo_tem_sufixo"
  | "arquivo_tem_sufixo";

/** O que a regra aproximada quer dizer, em palavras do REP (a tela só exibe). */
export const TEXTO_DA_REGRA: Record<RegraExata | RegraAproximada, string> = {
  exato: "código exato",
  de_para_cliente: "de-para deste cliente",
  codigo_de_barras: "código de barras",
  codigo_original: "código original do fabricante",
  conversao: "código de conversão",
  normalizado: "mesmo código sem pontos, traços ou espaços",
  sem_zeros_a_esquerda: "mesmo código sem zeros à esquerda",
  comeco_do_codigo: "começo do código do catálogo",
  catalogo_tem_sufixo: "o catálogo tem um sufixo a mais",
  arquivo_tem_sufixo: "o arquivo tem um sufixo a mais",
};

export type Casamento =
  | { estado: "casado"; regra: RegraExata; produto: ProdutoDoImportar }
  | { estado: "aproximado"; regra: RegraAproximada; produto: ProdutoDoImportar }
  | { estado: "nao_encontrado"; motivo: string };

/* ================================ leitura de números ================================ */

export type Leitura =
  { ok: true; valor: string } | { ok: false; motivo: string };

/**
 * Número do arquivo → texto decimal. Número JSON vale como é; texto segue o pt-BR: vírgula = decimal e ponto = milhar
 * quando há vírgula (`1.234,5`) ou mais de um ponto (`12.345.678`). UM ponto sem vírgula («1.5», «12.000») é ambíguo:
 * erro, nunca palpite.
 */
function lerDecimal(
  entrada: unknown,
  casas: number,
):
  | { ok: true; valor: string }
  | { ok: false; motivo: "vazio" | "ilegivel" | "ambiguo" | "casas" } {
  if (typeof entrada === "number") {
    if (!Number.isFinite(entrada) || entrada < 0)
      return { ok: false, motivo: "ilegivel" };
    const t = String(entrada);
    const m = /^(\d+)(?:\.(\d+))?$/.exec(t);
    if (!m) return { ok: false, motivo: "ilegivel" };
    if ((m[2] ?? "").length > casas) return { ok: false, motivo: "casas" };
    return { ok: true, valor: canonico(t)! };
  }
  if (typeof entrada !== "string") return { ok: false, motivo: "vazio" };
  const t = entrada.replace(/\s+/g, "");
  if (t === "") return { ok: false, motivo: "vazio" };
  let normal: string;
  if (t.includes(",")) {
    if (!/^(\d{1,3}(\.\d{3})+|\d+),\d+$/.test(t))
      return { ok: false, motivo: "ilegivel" };
    normal = t.replace(/\./g, "").replace(",", ".");
  } else if (t.includes(".")) {
    // dois ou mais pontos só podem ser milhar (`1.234.567`); UM ponto sem vírgula é ambíguo: «12.000» é doze mil no pt-BR
    // e doze no CSV que o ERP exporta com 3 casas (o V1 lia `parseFloat("12.000")` = 12 em silêncio).
    if (/^\d{1,3}(\.\d{3}){2,}$/.test(t)) normal = t.replace(/\./g, "");
    else if (/^\d+\.\d+$/.test(t)) return { ok: false, motivo: "ambiguo" };
    else return { ok: false, motivo: "ilegivel" };
  } else if (/^\d+$/.test(t)) normal = t;
  else return { ok: false, motivo: "ilegivel" };
  const frac = normal.split(".")[1] ?? "";
  if (frac.length > casas) return { ok: false, motivo: "casas" };
  return { ok: true, valor: canonico(normal)! };
}

/** Quantidade da linha: decimal positivo com até 3 casas; qualquer outra coisa é erro explícito (o V1 virava 1). */
export function quantidadeDoArquivo(entrada: unknown): Leitura {
  const r = lerDecimal(entrada, 3);
  if (!r.ok) {
    const motivo = {
      vazio: "sem quantidade",
      ilegivel: "quantidade ilegível",
      ambiguo:
        "quantidade ambígua (um ponto só pode ser milhar ou decimal): escreva 1000 para mil e 1,5 para um e meio",
      casas: "quantidade com mais de 3 casas decimais",
    }[r.motivo];
    return { ok: false, motivo };
  }
  if (r.valor === "0")
    return { ok: false, motivo: "a quantidade precisa ser maior que zero" };
  return r;
}

/** Preço do arquivo (só para a divergência): ilegível = `null` (não bloqueia: quem dá o preço é o motor). */
export function precoDoArquivo(entrada: unknown): string | null {
  if (entrada === undefined || entrada === null || entrada === "") return null;
  const limpo =
    typeof entrada === "string" ? entrada.replace(/R\$/gi, "") : entrada;
  const r = lerDecimal(limpo, 6);
  return r.ok ? r.valor : null;
}

/** O preço do arquivo difere do preço do motor em meio centavo ou mais? (texto decimal dos dois lados) */
export function precoDiverge(arquivo: string, motor: string): boolean {
  return Math.abs(Number(arquivo) - Number(motor)) >= 0.005;
}

/* ================================ casamento ================================ */

/** Chave de comparação: maiúsculas, só letras e dígitos (a mesma de `normalizarCodigoParaBusca`). */
export const normalizar = (s: string | null | undefined): string =>
  String(s ?? "")
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
const exato = (s: string | null | undefined): string =>
  String(s ?? "")
    .trim()
    .toUpperCase();
const semZeros = (s: string): string => s.replace(/^0+/, "") || s;
/** `pro_conversao` é LISTA (barra, ponto e vírgula ou vírgula); espaço NÃO separa (`matcherCodigoProduto.ts`). */
const tokensDeConversao = (c: string | null): string[] =>
  (c ?? "")
    .split(/[/;,]+/)
    .map(normalizar)
    .filter((t) => t.length > 0);

/** Código cru da linha (sem aspas de CSV nas pontas). `null` = linha sem código. */
export function codigoDaLinha(entrada: unknown): string | null {
  const t =
    typeof entrada === "number"
      ? String(entrada)
      : typeof entrada === "string"
        ? entrada
            .trim()
            .replace(/^["']|["']$/g, "")
            .trim()
        : "";
  return t === "" ? null : t;
}

const motivoDoIndisponivel = (p: ProdutoDoImportar, tabela: string): string =>
  p.inativo
    ? `o produto ${p.codigo.trim()} está inativo no cadastro`
    : `o produto ${p.codigo.trim()} não está ativo (sem preço) na tabela ${tabela}`;
const disponivel = (p: ProdutoDoImportar): boolean =>
  !p.inativo && p.temLinhaAtiva;

/** Catálogo já indexado (uma vez por requisição, não por linha). */
export interface CatalogoDoImportar {
  tabela: string;
  todos: ProdutoDoImportar[];
  porId: Map<number, ProdutoDoImportar>;
  porCodigo: Map<string, ProdutoDoImportar[]>;
  disponiveis: ProdutoDoImportar[];
}

export function indexarCatalogo(
  produtos: ProdutoDoImportar[],
  tabela: string,
): CatalogoDoImportar {
  const porCodigo = new Map<string, ProdutoDoImportar[]>();
  for (const p of produtos) {
    const k = exato(p.codigo);
    porCodigo.set(k, [...(porCodigo.get(k) ?? []), p]);
  }
  return {
    tabela,
    todos: produtos,
    porId: new Map(produtos.map((p) => [p.proId, p])),
    porCodigo,
    disponiveis: produtos.filter(disponivel),
  };
}

/**
 * Casa UM código cru. `deParaProId` = o produto que o de-para do cliente já aponta para este código (ou `undefined`).
 * Ordem: exato → de-para do cliente → aproximados (do mais estrito ao mais frouxo, cada um com candidato único).
 */
export function casarCodigo(
  codigoCru: string,
  cat: CatalogoDoImportar,
  deParaProId?: number,
): Casamento {
  const code = exato(codigoCru);
  // 1. código exato
  const exatos = cat.porCodigo.get(code) ?? [];
  const exatoDisponivel = exatos.find(disponivel);
  if (exatoDisponivel)
    return { estado: "casado", regra: "exato", produto: exatoDisponivel };
  if (exatos.length > 0)
    return {
      estado: "nao_encontrado",
      motivo: motivoDoIndisponivel(exatos[0]!, cat.tabela),
    };
  // 2. de-para que o REP já confirmou para este cliente × indústria
  if (deParaProId !== undefined) {
    const p = cat.porId.get(deParaProId);
    if (p && disponivel(p))
      return { estado: "casado", regra: "de_para_cliente", produto: p };
    if (p)
      return {
        estado: "nao_encontrado",
        motivo: `pelo de-para deste cliente, ${motivoDoIndisponivel(p, cat.tabela)}`,
      };
  }
  // 3. aproximados: só entre os DISPONÍVEIS, candidato único, e para na primeira ambiguidade
  const norm = normalizar(code);
  const passos: [RegraAproximada, (p: ProdutoDoImportar) => boolean][] = [
    ["codigo_de_barras", (p) => exato(p.codigoDeBarras) === code],
    ["codigo_original", (p) => exato(p.codigoOriginal) === code],
    [
      "conversao",
      (p) => norm !== "" && tokensDeConversao(p.conversao).includes(norm),
    ],
    [
      "normalizado",
      (p) =>
        norm !== "" &&
        (normalizar(p.codigo) === norm ||
          normalizar(p.codigoOriginal) === norm),
    ],
    [
      "sem_zeros_a_esquerda",
      (p) =>
        norm !== "" &&
        (semZeros(normalizar(p.codigo)) === semZeros(norm) ||
          (normalizar(p.codigoOriginal) !== "" &&
            semZeros(normalizar(p.codigoOriginal)) === semZeros(norm))),
    ],
    [
      "comeco_do_codigo",
      (p) =>
        norm.length >= 4 &&
        normalizar(p.codigo.trim().split(/\s/)[0]) === norm &&
        normalizar(p.codigo) !== norm,
    ],
    [
      "catalogo_tem_sufixo",
      (p) => {
        const n = normalizar(p.codigo);
        return norm.length >= 4 && n.length > norm.length && n.startsWith(norm);
      },
    ],
    [
      "arquivo_tem_sufixo",
      (p) => {
        const base = norm.replace(/[A-Z]{1,3}$/, "");
        return (
          norm.length >= 4 &&
          base.length >= 3 &&
          base !== norm &&
          /\d$/.test(base) &&
          (normalizar(p.codigo) === base ||
            normalizar(p.codigoOriginal) === base)
        );
      },
    ],
  ];
  for (const [regra, bate] of passos) {
    const achados = cat.disponiveis.filter(bate);
    if (achados.length === 1)
      return { estado: "aproximado", regra, produto: achados[0]! };
    if (achados.length > 1) {
      const lista = achados
        .slice(0, 5)
        .map((p) => p.codigo.trim())
        .join(", ");
      return {
        estado: "nao_encontrado",
        motivo: `ambíguo (${TEXTO_DA_REGRA[regra]}): ${achados.length} produtos possíveis — ${lista}${achados.length > 5 ? "…" : ""}`,
      };
    }
  }
  return {
    estado: "nao_encontrado",
    motivo: "código não encontrado no catálogo da indústria",
  };
}

/* ================================ repetidos ================================ */

export interface Entrada {
  linha: number;
  codigo: string;
  quantidade: string;
}
export interface Consolidado {
  codigo: string;
  quantidade: string;
  linhas: number[];
  /** quantidades de origem, na ordem do arquivo (só quando houve repetição) */
  quantidades: string[];
  repetido: boolean;
}

/**
 * Consolida por CÓDIGO do produto (na ordem da primeira aparição). Pela `REGRA_DO_REPETIDO`: a última quantidade vence ou
 * soma. A soma é feita em milésimos inteiros (até 3 casas, sem erro de ponto flutuante).
 */
export function consolidar(
  entradas: Entrada[],
  regra: "ultima" | "soma" = REGRA_DO_REPETIDO,
): Consolidado[] {
  const porCodigo = new Map<string, Consolidado>();
  for (const e of entradas) {
    const k = exato(e.codigo);
    const atual = porCodigo.get(k);
    if (!atual) {
      porCodigo.set(k, {
        codigo: e.codigo.trim(),
        quantidade: e.quantidade,
        linhas: [e.linha],
        quantidades: [e.quantidade],
        repetido: false,
      });
      continue;
    }
    atual.linhas.push(e.linha);
    atual.quantidades.push(e.quantidade);
    atual.repetido = true;
    atual.quantidade =
      regra === "soma" ? somar(atual.quantidade, e.quantidade) : e.quantidade;
  }
  return [...porCodigo.values()].map((c) =>
    c.repetido ? c : { ...c, quantidades: [] },
  );
}

const milesimos = (t: string): bigint => {
  const [i, f = ""] = t.split(".");
  return BigInt(i!) * 1000n + BigInt((f + "000").slice(0, 3));
};
function somar(a: string, b: string): string {
  const s = milesimos(a) + milesimos(b);
  const i = s / 1000n;
  const f = (s % 1000n).toString().padStart(3, "0");
  return canonico(`${i}.${f}`)!;
}

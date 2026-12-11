/**
 * Regras PURAS do serviço de pedido (F5): validação de entrada, número, iniciais, decimais em texto.
 * Sem banco, sem relógio, sem `Math.round`/`Number()` sobre dinheiro (RN-11): valor entra e sai como TEXTO decimal.
 * O cálculo de preço e total é do motor (`shared/pedidoCalculo.ts`); aqui só o que o motor não decide.
 */
import {
  ErroDeEntrada,
  dataOpcional,
  inteiroPositivo,
} from "../../shared/entrada";
import { faltaParaPedidoMinimo } from "../../shared/pedidoCalculo";
import {
  ROTULO_SITUACAO,
  SITUACAO_CONSOLIDADA,
} from "../../shared/situacaoPedido";
import { ErroPedido, type Valor } from "./pedido.tipos";

/* ================================ constantes ================================ */

/** As 12 situações GRAVÁVEIS (RN-30). `CC` é só entrada (grava `A`); `L` não é destino (D-51). */
export const SITUACOES_GRAVAVEIS = [
  "P",
  "F",
  "C",
  "A",
  "Q",
  "G",
  "B",
  "D",
  "N",
  "X",
  "E",
  "J",
] as const;

/** Situações em que o preço pode ser ZERO (D-17 a): bonificação e garantia. */
export const SITUACOES_PRECO_ZERO = ["B", "D", "G"] as const;

/** Colunas D1..D9 do cabeçalho (RN-01): nomes físicos de `pedidos`, na ordem da cascata. */
export const COLUNAS_DESCONTO_CABECALHO = [
  "ped_pri",
  "ped_seg",
  "ped_ter",
  "ped_qua",
  "ped_qui",
  "ped_sex",
  "ped_set",
  "ped_oit",
  "ped_nov",
] as const;

/** Texto do cabeçalho: coluna → tamanho físico (varchar). Excedeu = 400, nunca truncamento silencioso. */
export const LIMITE_TEXTO: Record<string, number> = {
  ped_tabela: 60,
  ped_condpag: 100,
  ped_comprador: 30,
  ped_emailcomp: 60,
  ped_obs: 600,
  ped_oc: 50,
  ped_pedindustria: 50,
  ped_cliind: 15,
};

/** Colunas de texto que `limpar` pode apagar (regra de campo 6: só ação explícita apaga). */
export const COLUNAS_LIMPAVEIS = [
  "ped_condpag",
  "ped_comprador",
  "ped_emailcomp",
  "ped_obs",
  "ped_oc",
  "ped_pedindustria",
  "ped_cliind",
] as const;

/** Chaves do cabeçalho que o cliente PODE mandar na CRIAÇÃO (RN-01). */
export const CHAVES_CRIACAO = new Set<string>([
  "ped_cliente",
  "ped_industria",
  "ped_tabela",
  "ped_data",
  "ped_situacao",
  ...COLUNAS_DESCONTO_CABECALHO,
  "ped_condpag",
  "ped_comprador",
  "ped_emailcomp",
  "ped_obs",
  "ped_oc",
  "ped_pedindustria",
  "ped_transp",
  "ped_cliind",
  "ped_tipofrete",
  /* VR-2 (B-VR-08): vendedor de EXCEÇÃO da carteira, sempre com motivo; ver `decidirExcecaoDeVendedor`. */
  "ped_vendedor",
  "ped_vendedor_motivo",
  "itens",
]);

/** Chaves aceitas na EDIÇÃO: a situação NÃO muda aqui (RN-31/RN-02), nem a indústria (D-30). */
export const CHAVES_EDICAO = new Set<string>([
  "ped_cliente",
  "ped_industria",
  "ped_tabela",
  "ped_data",
  ...COLUNAS_DESCONTO_CABECALHO,
  "ped_condpag",
  "ped_comprador",
  "ped_emailcomp",
  "ped_obs",
  "ped_oc",
  "ped_pedindustria",
  "ped_transp",
  "ped_cliind",
  "ped_tipofrete",
  "ped_vendedor",
  "ped_vendedor_motivo",
  "limpar",
  "itens",
]);

/** Padrão do número visível (D-26): o MESMO predicado do índice `ux_pedidos_numero_visivel`. */
export const PADRAO_NUMERO_VISIVEL = /^[A-Z]{1,4}[0-9]{6,}$/;

/* ================================== entrada ================================= */

const entradaInvalida = (campo: string, mensagem: string): ErroPedido =>
  new ErroPedido("ENTRADA_INVALIDA", mensagem, 400, {
    campos: [{ campo, mensagem }],
  });

/** Chaves do corpo que o servidor IGNORA (RN-02/RN-93): registradas, nunca erro. */
export function chavesIgnoradas(
  corpo: Record<string, unknown>,
  aceitas: ReadonlySet<string>,
): string[] {
  return Object.keys(corpo).filter((k) => !aceitas.has(k));
}

/** Inteiro positivo do corpo, com erro em PT-BR (400). */
export function inteiroDoCorpo(valor: unknown, nome: string): number {
  try {
    return inteiroPositivo(valor, nome);
  } catch (e) {
    if (e instanceof ErroDeEntrada) throw entradaInvalida(nome, e.message);
    throw e;
  }
}

/**
 * Valor do corpo → texto decimal. Aceita texto `-?d+(.d+)?` ou número finito sem notação científica.
 * `null`/`undefined`/`""` → `undefined` ("não informado"). NUNCA converte para número de JS: o texto vai ao motor.
 */
export function textoDecimal(valor: Valor, nome: string): string | undefined {
  if (valor === null || valor === undefined) return undefined;
  const t = typeof valor === "number" ? String(valor) : String(valor).trim();
  if (t === "") return undefined;
  if (typeof valor === "number" && !Number.isFinite(valor)) {
    throw entradaInvalida(
      nome,
      `O campo ${nome} está inválido: número finito.`,
    );
  }
  const normal = t.replace(",", ".");
  if (!/^-?\d+(\.\d+)?$/.test(normal)) {
    throw entradaInvalida(
      nome,
      `O campo ${nome} está inválido: informe um número decimal.`,
    );
  }
  return normal;
}

/** Percentual de cabeçalho (D1..D9): texto com no máximo 2 casas, entre 0 e 100. Devolve `undefined` se não informado. */
export function percentualDeCabecalho(
  valor: Valor,
  rotulo: string,
): string | undefined {
  const t = textoDecimal(valor, rotulo);
  if (t === undefined) return undefined;
  const m = /^(\d+)(?:\.(\d+))?$/.exec(t);
  const int = m ? m[1]!.replace(/^0+(?=\d)/, "") : "";
  const frac = m ? (m[2] ?? "").replace(/0+$/, "") : "";
  const dentro =
    m !== null &&
    frac.length <= 2 &&
    (int.length <= 2 || (int === "100" && frac === ""));
  if (!dentro) {
    throw entradaInvalida(
      rotulo,
      `${rotulo} deve estar entre 0,00% e 100,00%, com no máximo 2 casas.`,
    );
  }
  return t;
}

/** Texto do cabeçalho: tipo, tamanho físico. Vazio/nulo → `undefined` ("em branco preserva"). */
export function textoDoCabecalho(
  valor: unknown,
  coluna: string,
): string | undefined {
  if (valor === null || valor === undefined) return undefined;
  if (typeof valor !== "string") {
    throw entradaInvalida(
      coluna,
      `O campo ${coluna} está inválido: informe um texto.`,
    );
  }
  const t = valor.trim();
  if (t === "") return undefined;
  const max = LIMITE_TEXTO[coluna];
  if (max !== undefined && t.length > max) {
    throw entradaInvalida(
      coluna,
      `O campo ${coluna} aceita no máximo ${max} caracteres.`,
    );
  }
  return t;
}

/** `ped_tipofrete`: 'C' ou 'F'; qualquer outro valor = 400 (o V1 transformava tudo em 'C'). */
export function tipoFrete(valor: unknown): string | undefined {
  if (valor === null || valor === undefined || valor === "") return undefined;
  if (valor !== "C" && valor !== "F") {
    throw entradaInvalida(
      "ped_tipofrete",
      "O campo ped_tipofrete está inválido: use C (CIF) ou F (FOB).",
    );
  }
  return valor;
}

/** Data do pedido `AAAA-MM-DD` dentro da faixa D-44 (2000-01-01 até hoje em `America/Sao_Paulo`). */
export function dataDoPedido(valor: unknown, hoje: string): string | undefined {
  let d: string | undefined;
  try {
    d = dataOpcional(valor, "ped_data");
  } catch (e) {
    if (e instanceof ErroDeEntrada)
      throw entradaInvalida("ped_data", e.message);
    throw e;
  }
  if (d === undefined) return undefined;
  if (d < "2000-01-01" || d > hoje) {
    throw entradaInvalida(
      "ped_data",
      "A data do pedido deve estar entre 01/01/2000 e hoje.",
    );
  }
  return d;
}

/* ================================ numeração ================================ */

/** Iniciais do usuário (RN-81): maiúsculas, sem espaços, só A-Z. Vazias ou com outro caractere → `null`. */
export function normalizarIniciais(
  bruto: string | null | undefined,
): string | null {
  const t = (bruto ?? "").toUpperCase().replace(/\s+/g, "");
  return /^[A-Z]+$/.test(t) ? t : null;
}

/**
 * `ped_pedido` = INICIAIS + N com no mínimo 6 dígitos (RN-80). Passou de 10 caracteres físicos → 422
 * `NUMERO_NAO_CABE` (sem truncar e sem mudar o padrão). `n` vem da sequence como texto (bigint).
 */
export function montarNumeroPedido(iniciais: string, n: string): string {
  const numero = `${iniciais}${n.padStart(6, "0")}`;
  if (numero.length > 10 || !PADRAO_NUMERO_VISIVEL.test(numero)) {
    throw new ErroPedido(
      "NUMERO_NAO_CABE",
      "Suas iniciais são longas demais para o número do pedido; ajuste-as em Usuários.",
      422,
    );
  }
  return numero;
}

/* ============================ decimais em texto ============================= */

/** Forma canônica de um decimal em texto (sem zeros nas pontas): para comparar sem converter para número. */
export function canonico(t: string | null | undefined): string | null {
  if (t === null || t === undefined || t === "") return null;
  const m = /^(-?)(\d+)(?:\.(\d+))?$/.exec(t.trim());
  if (!m) return t;
  const int = m[2]!.replace(/^0+(?=\d)/, "");
  const frac = (m[3] ?? "").replace(/0+$/, "");
  const zero = int === "0" && frac === "";
  return `${m[1] && !zero ? "-" : ""}${int}${frac ? `.${frac}` : ""}`;
}

/** Dois decimais em texto são o mesmo valor? (`null` só é igual a `null`.) */
export function decimaisIguais(
  a: string | null | undefined,
  b: string | null | undefined,
): boolean {
  return canonico(a) === canonico(b);
}

/** Negação exata de um decimal em texto ("12.50" → "-12.50"; "-3" → "3"; "0" → "0"). */
export function negarDecimal(t: string): string {
  const c = canonico(t);
  if (c === null || c === "0") return "0";
  return c.startsWith("-") ? c.slice(1) : `-${c}`;
}

/**
 * Próximo múltiplo da embalagem acima (ou igual) da quantidade, em texto, para a mensagem MULTIPLO_EMBALAGEM.
 * Quantidade com até 3 casas (D-45): vira inteiro em milésimos, sem ponto flutuante. Embalagem ≤ 1 = sem regra.
 * Devolve `null` quando a quantidade JÁ é múltiplo (ou não há regra).
 */
export function proximoMultiplo(
  quantidade: string,
  embalagem: number | null | undefined,
): string | null {
  if (!embalagem || embalagem <= 1 || !Number.isInteger(embalagem)) return null;
  const m = /^(\d+)(?:\.(\d+))?$/.exec(quantidade);
  if (!m) return null;
  const milesimos = BigInt(m[1]! + (m[2] ?? "").padEnd(3, "0").slice(0, 3));
  const passo = BigInt(embalagem) * 1000n;
  if (milesimos % passo === 0n) return null;
  const prox = (milesimos / passo + 1n) * passo;
  const s = prox.toString().padStart(4, "0");
  const int = s.slice(0, -3);
  const frac = s.slice(-3).replace(/0+$/, "");
  return frac ? `${int}.${frac}` : int;
}

/** `R$ 1.234,56` a partir de um decimal em texto (mensagens). Helper local: o motor tem o seu, não exportado. */
export function brlTexto(t: string): string {
  const c = canonico(t) ?? "0";
  const neg = c.startsWith("-");
  const [int, frac = ""] = c.replace("-", "").split(".");
  const milhar = int!.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `R$ ${neg ? "-" : ""}${milhar},${frac.padEnd(2, "0").slice(0, 2)}`;
}

/** Pedido mínimo da indústria «ao vivo» (C1): o servidor entrega o texto pronto; a tela só exibe. */
export interface PedidoMinimoInfo {
  minimo: string;
  total_liquido: string;
  falta: string;
  texto: string;
}

/**
 * `null` quando a indústria não exige mínimo (0/NULL). `aviso` só existe abaixo do mínimo (âmbar, nunca bloqueia
 * a gravação: o V1 só confere o mínimo na consolidação, `orders.controller.ts:1028-1042`).
 */
export function pedidoMinimoDaIndustria(
  minimo: string | null,
  liquido: string,
): { info: PedidoMinimoInfo; aviso: string | null } | null {
  if (minimo === null || (canonico(minimo) ?? "0") === "0") return null;
  const falta = faltaParaPedidoMinimo(minimo, liquido);
  const alvo = brlTexto(minimo);
  const texto =
    falta === null
      ? `Mínimo da indústria (${alvo}) atingido`
      : `Faltam ${brlTexto(falta)} para o pedido mínimo da indústria (${alvo})`;
  return {
    info: {
      minimo,
      total_liquido: liquido,
      falta: falta ?? "0.00",
      texto,
    },
    aviso:
      falta === null
        ? null
        : `${texto}. O mínimo é conferido na consolidação; você pode gravar assim.`,
  };
}

/** Grupo da fila de consolidação (C1): cliente × indústria com o total contra o mínimo, tudo pronto para a tela. */
export interface GrupoDaFila {
  /** chave estável da linha: `cliente:industria` */
  chave: string;
  cliente: number;
  cliente_nome: string;
  industria: number;
  industria_nome: string;
  pedidos: number;
  /** números dos pedidos do grupo, do mais antigo ao mais novo */
  numeros: string[];
  mais_antigo: string;
  total: string;
  total_txt: string;
  /** `null` = a indústria não exige mínimo */
  minimo: string | null;
  minimo_txt: string;
  falta: string;
  falta_txt: string;
  /** o veredito em palavras, pronto para a tela */
  situacao: string;
  pode_consolidar: boolean;
}

export function montarGrupo(l: {
  cliente: number;
  clienteNome: string;
  industria: number;
  industriaNome: string;
  pedidos: number;
  numeros: string[];
  /** já formatado («24/11/2026») */
  maisAntigo: string;
  total: string;
  minimo: string | null;
}): GrupoDaFila {
  const exige = l.minimo !== null && (canonico(l.minimo) ?? "0") !== "0";
  const falta = exige ? faltaParaPedidoMinimo(l.minimo!, l.total) : null;
  const pode = falta === null;
  return {
    chave: `${l.cliente}:${l.industria}`,
    cliente: l.cliente,
    cliente_nome: l.clienteNome,
    industria: l.industria,
    industria_nome: l.industriaNome,
    pedidos: l.pedidos,
    numeros: l.numeros,
    mais_antigo: l.maisAntigo,
    total: l.total,
    total_txt: brlTexto(l.total),
    minimo: exige ? l.minimo : null,
    minimo_txt: exige ? brlTexto(l.minimo!) : "Sem mínimo",
    falta: falta ?? "0.00",
    falta_txt: falta === null ? "—" : brlTexto(falta),
    situacao: !exige
      ? "Pode consolidar: a indústria não exige mínimo"
      : pode
        ? "Pode consolidar: atinge o mínimo"
        : `Faltam ${brlTexto(falta!)} para o mínimo`,
    pode_consolidar: pode,
  };
}

/* ============================== consolidação (C2) ============================= */

/** Teto de pedidos numa consolidação: fila real tem poucos; o teto barra abuso (uma transação trava todos). */
export const MAX_PEDIDOS_CONSOLIDACAO = 50;

export interface PedidoDaConsolidacao {
  pedido: string;
  versao: number;
}

/**
 * Corpo do «Consolidar» (C2): cliente, indústria e a LISTA EXATA de pedidos (com a versão) que a prévia mostrou. O servidor
 * confere que a lista é a fila de hoje (409 se mudou) e que cada versão ainda vale (409). 2 a 50 pedidos, sem repetição.
 */
export function validarEntradaDaConsolidacao(corpo: Record<string, unknown>): {
  cliente: number;
  industria: number;
  pedidos: PedidoDaConsolidacao[];
} {
  const cliente = inteiroDoCorpo(corpo["cliente"], "cliente");
  const industria = inteiroDoCorpo(corpo["industria"], "industria");
  const lista = corpo["pedidos"];
  if (!Array.isArray(lista) || lista.length < 2) {
    throw entradaInvalida(
      "pedidos",
      "Informe os pedidos da fila a consolidar (pelo menos dois).",
    );
  }
  if (lista.length > MAX_PEDIDOS_CONSOLIDACAO) {
    throw entradaInvalida(
      "pedidos",
      `Uma consolidação aceita no máximo ${MAX_PEDIDOS_CONSOLIDACAO} pedidos.`,
    );
  }
  const vistos = new Set<string>();
  const pedidos = lista.map((x, i) => {
    const o = (x ?? {}) as Record<string, unknown>;
    const pedido = typeof o["pedido"] === "string" ? o["pedido"].trim() : "";
    if (pedido === "" || pedido.length > 10) {
      throw entradaInvalida(
        `pedidos[${i}].pedido`,
        "Número de pedido inválido na lista.",
      );
    }
    if (vistos.has(pedido)) {
      throw entradaInvalida(
        `pedidos[${i}].pedido`,
        `O pedido ${pedido} aparece duas vezes na lista.`,
      );
    }
    vistos.add(pedido);
    return {
      pedido,
      versao: inteiroDoCorpo(o["versao"], `pedidos[${i}].versao`),
    };
  });
  return { cliente, industria, pedidos };
}

/**
 * Mestre = o pedido MAIS ANTIGO da fila (como o V1, `orders.controller.ts:1044`: `ped_data ASC`), sem número novo (D-06).
 * Empate de data: o menor número (o V1 deixava a ordem ao acaso do banco). `data` em ISO (AAAA-MM-DD).
 */
export function escolherMestre<T extends { pedido: string; data: string }>(
  pedidos: readonly T[],
): { mestre: T; origens: T[] } {
  if (pedidos.length === 0) throw new Error("escolherMestre: lista vazia");
  const ordem = [...pedidos].sort((a, b) =>
    a.data === b.data
      ? a.pedido < b.pedido
        ? -1
        : a.pedido > b.pedido
          ? 1
          : 0
      : a.data < b.data
        ? -1
        : 1,
  );
  return { mestre: ordem[0]!, origens: ordem.slice(1) };
}

/** «A», «A e B», «A, B e C» (os números dos pedidos nas frases). */
export function listaPorExtenso(itens: readonly string[]): string {
  if (itens.length <= 1) return itens[0] ?? "";
  return `${itens.slice(0, -1).join(", ")} e ${itens[itens.length - 1]}`;
}

/** As frases da consolidação, prontas para a tela e para o evento (a tela não monta texto). */
export function textoDaConsolidacao(
  mestre: string,
  origens: readonly string[],
): { mestre: string; origem: string; resumo: string } {
  const lista = listaPorExtenso(origens);
  return {
    mestre: `Incorpora ${origens.length === 1 ? "o pedido" : "os pedidos"} ${lista} (consolidação da fila).`,
    origem: `Consolidado no pedido ${mestre}.`,
    resumo: `O pedido ${mestre}, o mais antigo, recebe os itens de ${lista} e passa a contar como venda hoje. ${origens.length === 1 ? "O pedido" : "Os pedidos"} ${lista} ${origens.length === 1 ? "fica" : "ficam"} como «Consolidado em outro pedido» e não ${origens.length === 1 ? "conta" : "contam"} de novo.`,
  };
}

/** `rsc_id` é uuid: texto qualquer faria o banco responder 22P02 em inglês (M-4). */
export function idDeRascunhoValido(id: unknown): id is string {
  return (
    typeof id === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)
  );
}

/* ============================ ciclo de vida (F6) ============================ */

/** Canais de transmissão (D-42 (a), RN-102): lista fechada, o mesmo conjunto do CHECK `ck_pedido_transmissao_canal`. */
export const CANAIS_TRANSMISSAO = [
  "email_sistema",
  "arquivo_portal",
  "portal_industria",
  "whatsapp",
  "telefone",
  "outro",
  "email_externo",
] as const;

/** Teto do motivo livre (`evt_motivo` é varchar(500)): excedeu = 400, nunca truncamento silencioso. */
export const LIMITE_MOTIVO = 500;
const LIMITE_DESTINATARIOS = 20;
const LIMITE_DESTINATARIO = 200;

/** Destino de uma mudança de situação: `CC` grava `A` (RN-30); `L` não é destino (D-51); fora do domínio = 422. */
export function normalizarDestino(para: unknown): string {
  if (typeof para !== "string" || para.trim() === "") {
    throw entradaInvalida("para", "Informe a nova situação do pedido.");
  }
  const t = para.trim().toUpperCase();
  const destino = t === "CC" ? "A" : t;
  if (destino === "L") {
    throw new ErroPedido(
      "SITUACAO_INVALIDA",
      "A situação L (faturado antigo) não pode ser escolhida; use F.",
      422,
    );
  }
  // D-31 (D1): `U` nasce só da rotina de consolidar e só sai por «Desfazer consolidação» (como o `L`, não é destino manual).
  if (destino === SITUACAO_CONSOLIDADA) {
    throw new ErroPedido(
      "SITUACAO_INVALIDA",
      "A situação «Consolidado em outro pedido» não pode ser escolhida: ela nasce da consolidação na fila e só sai por «Desfazer consolidação».",
      422,
    );
  }
  if (!(SITUACOES_GRAVAVEIS as readonly string[]).includes(destino)) {
    throw new ErroPedido("SITUACAO_INVALIDA", `Situação ${t} não existe.`, 422);
  }
  return destino;
}

/** Motivo opcional (D-03 não restringe nada, só registra). */
export function validarMotivo(motivo: unknown): string | null {
  if (motivo === undefined || motivo === null) return null;
  if (typeof motivo !== "string") {
    throw entradaInvalida("motivo", "O motivo deve ser um texto.");
  }
  const t = motivo.trim();
  if (t === "") return null;
  if (t.length > LIMITE_MOTIVO) {
    throw entradaInvalida(
      "motivo",
      `O motivo aceita no máximo ${LIMITE_MOTIVO} caracteres.`,
    );
  }
  return t;
}

/** Entrada de `transmitir` (D-04, D-42 (a)): canal da lista; `outro` exige observação; destinatários opcionais. */
export function validarTransmissao(entrada: unknown): {
  canal: string;
  destinatarios: string[] | null;
  observacao: string | null;
} {
  if (entrada === null || typeof entrada !== "object") {
    throw entradaInvalida("canal", "Informe o canal do envio.");
  }
  const e = entrada as Record<string, unknown>;
  const canal = typeof e["canal"] === "string" ? e["canal"].trim() : "";
  if (!(CANAIS_TRANSMISSAO as readonly string[]).includes(canal)) {
    throw entradaInvalida(
      "canal",
      `O canal do envio está inválido: use um de ${CANAIS_TRANSMISSAO.join(", ")}.`,
    );
  }
  let destinatarios: string[] | null = null;
  if (e["destinatarios"] !== undefined && e["destinatarios"] !== null) {
    const lista = e["destinatarios"];
    if (
      !Array.isArray(lista) ||
      lista.length > LIMITE_DESTINATARIOS ||
      lista.some(
        (d) =>
          typeof d !== "string" ||
          d.trim() === "" ||
          d.length > LIMITE_DESTINATARIO,
      )
    ) {
      throw entradaInvalida(
        "destinatarios",
        `Os destinatários devem ser até ${LIMITE_DESTINATARIOS} textos não vazios.`,
      );
    }
    destinatarios = (lista as string[]).map((d) => d.trim());
    if (destinatarios.length === 0) destinatarios = null;
  }
  const observacao = validarMotivo(e["observacao"]);
  if (canal === "outro" && observacao === null) {
    throw entradaInvalida(
      "observacao",
      "Para o canal 'outro', diga como o pedido foi enviado.",
    );
  }
  return { canal, destinatarios, observacao };
}

/** Profundidade máxima de JSON aceita num corpo de pedido/rascunho (um pedido real tem ~4 níveis). */
export const PROFUNDIDADE_MAXIMA_DO_CORPO = 64;

/**
 * F7 rev. 5 (parecer M-3): `JSON.stringify` lança `RangeError` a partir de ~3.000 níveis (e `canonicoJson` antes disso). Confere a
 * profundidade ANTES de qualquer um dos dois e responde 400 `ENTRADA_INVALIDA`. Para na 65ª camada: nunca recursa fundo.
 */
export function exigirProfundidade(valor: unknown, nivel = 0): void {
  if (nivel > PROFUNDIDADE_MAXIMA_DO_CORPO) {
    throw new ErroPedido(
      "ENTRADA_INVALIDA",
      `O conteúdo tem aninhamento demais (máximo ${PROFUNDIDADE_MAXIMA_DO_CORPO} níveis).`,
      400,
    );
  }
  if (valor !== null && typeof valor === "object") {
    for (const v of Object.values(valor as Record<string, unknown>)) {
      exigirProfundidade(v, nivel + 1);
    }
  }
}

/** Rótulo da situação para as mensagens (dicionário único, `shared/situacaoPedido.ts`). */
export function rotuloDaSituacao(s: string): string {
  return ROTULO_SITUACAO[s] ?? s;
}

/** M-1: a FORMA do destino (texto não vazio) é 400 e vale ANTES do K3; o domínio (L, inexistente) é o 422 de `normalizarDestino`. */
export function validarFormaDoDestino(para: unknown): void {
  if (typeof para !== "string" || para.trim() === "") {
    throw entradaInvalida("para", "Informe a nova situação do pedido.");
  }
}

/** Rótulo do canal de transmissão para as mensagens (M-4). */
export const ROTULO_CANAL: Record<string, string> = {
  email_sistema: "e-mail do sistema",
  arquivo_portal: "arquivo para o portal",
  portal_industria: "portal da indústria",
  whatsapp: "WhatsApp",
  telefone: "telefone",
  outro: "outro meio",
  email_externo: "e-mail por fora do sistema",
};

/**
 * M-5: o preço de tabela da MESMA camada do item (a que a mensagem do `TABELA_MUDOU` deve citar como "hoje").
 * `precos` = [bruto, promoção, especial]. Promoção (`P`) → 1; especial (`E`) → 2; o resto (B, PC, M, L) → bruto.
 * Camada cujo preço hoje está zerado/ausente → `null` (o chamador cai no primeiro preço vigente).
 */
export function precoVigenteDaCamada(
  camada: string,
  precos: readonly (string | null)[],
): string | null {
  const i = camada === "P" ? 1 : camada === "E" ? 2 : 0;
  const v = precos[i];
  return v !== null && v !== undefined && (canonico(v) ?? "0") !== "0"
    ? v
    : null;
}

/* ============================ vendedor de exceção (VR-2) ============================ */

/** Tamanho do motivo da exceção de vendedor (texto curto que vai ao evento do pedido). */
export const MOTIVO_VENDEDOR_MIN = 3;
export const MOTIVO_VENDEDOR_MAX = 200;

/**
 * Motivo da exceção de vendedor: texto de 3 a 200 caracteres, sem espaço nas pontas. `undefined` = não informado.
 * Usado pelo cabeçalho do corpo (criar/editar); a OBRIGATORIEDADE é de `decidirExcecaoDeVendedor`.
 */
export function motivoDoVendedor(valor: unknown): string | undefined {
  if (valor === null || valor === undefined) return undefined;
  if (typeof valor !== "string") {
    throw entradaInvalida(
      "ped_vendedor_motivo",
      "O motivo da troca de vendedor está inválido: informe um texto.",
    );
  }
  const t = valor.trim();
  if (t === "") return undefined;
  if (t.length > MOTIVO_VENDEDOR_MAX) {
    throw entradaInvalida(
      "ped_vendedor_motivo",
      `O motivo da troca de vendedor aceita no máximo ${MOTIVO_VENDEDOR_MAX} caracteres.`,
    );
  }
  return t;
}

export type DecisaoDeVendedor =
  { excecao: false } | { excecao: true; vendedor: number; motivo: string };

/**
 * REGRA PURA (D-28 ii-b, decisão do Hamilton de 24/11/2026): o vendedor do pedido é o da carteira; só quem tem papel de
 * master/gerência pode atribuir OUTRO vendedor, e SEMPRE com motivo. Pedir o mesmo vendedor que já vale não é exceção.
 * Ordem das recusas: sem permissão (403) → sem motivo (400). A conferência de «vendedor existe e está ativo» precisa do
 * banco e vem depois (`VENDEDOR_INVALIDO`, 422), no serviço.
 *  - `padrao`: o vendedor que vale hoje (carteira, na criação; o gravado, na edição).
 *  - `podeEscolher`: papel autorizado a atribuir vendedor (o serviço resolve do token, nunca do corpo).
 */
export function decidirExcecaoDeVendedor(entrada: {
  pedido: number | undefined;
  motivo: string | undefined;
  padrao: number;
  podeEscolher: boolean;
}): DecisaoDeVendedor {
  if (entrada.pedido === undefined || entrada.pedido === entrada.padrao) {
    return { excecao: false };
  }
  if (!entrada.podeEscolher) {
    throw new ErroPedido(
      "VENDEDOR_SEM_PERMISSAO",
      "Seu usuário não pode atribuir o pedido a outro vendedor. Fale com a gerência.",
      403,
    );
  }
  if (
    entrada.motivo === undefined ||
    entrada.motivo.length < MOTIVO_VENDEDOR_MIN
  ) {
    throw entradaInvalida(
      "ped_vendedor_motivo",
      "Informe o motivo para atribuir o pedido a outro vendedor.",
    );
  }
  return { excecao: true, vendedor: entrada.pedido, motivo: entrada.motivo };
}

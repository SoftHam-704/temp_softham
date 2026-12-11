/**
 * PEDIDO DO PORTAL DO LOJISTA (F3 do war game `war-games/portal-lojista/`): a PRÉVIA (calcula, não grava) e o ENVIO (nasce
 * UM pedido J, com evento, na mesma transação).
 *
 * Nenhuma regra de dinheiro nem de numeração mora aqui. Tudo passa pelas MESMAS peças da criação do REP: contexto de preço
 * (`carregarContextoDePreco`), motor (`calcularNovo`), totais (`totaisDosItens`), numeração (`inserirCabecalhoNumerado`), itens
 * conferidos com o motor (`inserirItensConferidos`), conferência final (`fecharEResponder`) e idempotência (`comIdempotencia`).
 * O que muda é o ATOR: não existe usuário, o lojista é o LINK.
 *  - canal `v2_portal`, iniciais `PT`, situação J (D-PL-01: o REP aceita ou exclui), vendedor = titular do cliente (D-PL-03;
 *    sem titular = 0, e o J aparece para quem tem carteira livre);
 *  - tabela, condição, frete, transportadora e D1..D9 = os padrões do cliente × indústria (o que o REP recebe ao abrir o pedido);
 *  - evento «criado» com origem `portal`, ator `-id do link` e nome `PORTAL` (convenção da F1, sem DDL); o texto que o lojista
 *    digitou vai SÓ para o `evt_diff`, NUNCA para `ped_obs`, que vai ao documento da indústria (NP-9, R-PL-14);
 *  - código resolvido SEM adivinhar pelo nome (D-PL-08): candidato ÚNICO, senão a linha volta «não encontrado»/«ambíguo» e o
 *    resto segue (casamento errado é pior que linha não achada, NP-8);
 *  - embalagem: a quantidade sobe ao próximo múltiplo e a digitada continua visível (como o V1).
 * Guarda de escrita (NP-7): `exigirEscritaDoPortal` ANTES de qualquer SQL; a transação vem de quem chama (o módulo público).
 *
 * Lei VENDAS; produto sempre com código.
 */
import { createHash } from "crypto";
import { env } from "../../config/env";
import { ehVenda, SITUACAO_DO_PORTAL } from "../../shared/situacaoPedido";
import { normalizarCodigoParaBusca } from "./pdf/matcherCodigoProduto";
import {
  ESCRITA_DESLIGADA,
  exigirEscritaLigada,
  tenantPodeEscrever,
} from "./pedido.interruptores";
import { canonico, proximoMultiplo } from "./pedido.regras";
import * as repo from "./pedido.repositorio";
import type { Cx, ProdutoComPreco } from "./pedido.repositorio";
import {
  calcularNovo,
  carregarContextoDePreco,
  comIdempotencia,
  fecharEResponder,
  inserirCabecalhoNumerado,
  inserirItensConferidos,
  repetirComNumeracao,
  totaisDosItens,
  validarItem,
  type ItemPronto,
  type ItemValido,
} from "./pedido.service";
import {
  ErroPedido,
  type Idempotencia,
  type PedidoGravado,
} from "./pedido.tipos";

/* ================================ constantes ================================ */

export const CANAL_DO_PORTAL = "v2_portal";
export const INICIAIS_DO_PORTAL = "PT";
/** `evt_user_nome` do evento do portal (o `evt_user_id` é o `-id` do link). */
export const NOME_DO_ATOR_DO_PORTAL = "PORTAL";
/** Teto de linhas de uma cotação (§9 do war game). */
export const MAX_LINHAS_DA_COTACAO = 200;
/** Linha ou código maior que isto não é produto: volta «código inválido». */
export const MAX_TAMANHO_DA_LINHA = 120;
export const MAX_TAMANHO_DO_CODIGO = 40;
/** Quantidade: até 7 dígitos inteiros e 3 casas (D-45). */
const QUANTIDADE = /^(\d{1,7})(?:\.(\d{1,3}))?$/;

/** O ator do portal no evento e na idempotência: o `-id` do link (nunca colide com usuário, que é positivo). */
export const atorDoLink = (linkId: number): number => -linkId;

/* ================================== guarda ================================== */

/**
 * NP-7: o portal só grava com a escrita de pedido LIGADA e o schema na lista de escrita (`pedido.interruptores.ts`, a fonte
 * única). As duas recusas saem como 403 `ESCRITA_DE_PEDIDO_DESLIGADA`: o público não precisa saber qual.
 */
export function exigirEscritaDoPortal(
  schema: string = env.TENANT_SCHEMA,
): void {
  exigirEscritaLigada();
  if (!tenantPodeEscrever(schema)) {
    throw new ErroPedido(
      ESCRITA_DESLIGADA.codigo,
      ESCRITA_DESLIGADA.mensagem,
      403,
    );
  }
}

/** A escrita está aberta para o portal agora? (a prévia diz à tela se o «Enviar» vai funcionar; sem SQL) */
export function escritaDoPortalAberta(
  schema: string = env.TENANT_SCHEMA,
): boolean {
  try {
    exigirEscritaDoPortal(schema);
    return true;
  } catch {
    return false;
  }
}

/* ============================ linhas digitadas ============================ */

export interface LinhaDigitada {
  /** posição entre as linhas não vazias (1, 2, …) */
  linha: number;
  /** a linha como o lojista digitou (sem espaço nas pontas) */
  texto: string;
  /** o código em MAIÚSCULAS; `null` = linha longa demais (não é produto) */
  codigo: string | null;
  /** quantidade em texto decimal; `null` = inválida (zero, negativa, mais de 3 casas, «1.000» sem saber se é mil…) */
  quantidade: string | null;
  /**
   * F6 (achado 8): quando a linha termina em número e o código tem mais de um pedaço, o texto INTEIRO também pode ser um código
   * («KIT 10» = o produto «KIT 10» ou o «KIT» com 10?). Se esse texto inteiro existir como código na indústria E o curto também,
   * a linha é AMBÍGUA (o lojista confere); nunca se escolhe um dos dois. Só o inteiro existe: «não encontrado» com a orientação
   * de escrever a quantidade (2º parecer, achado 5; `leituraDoTextoInteiro`).
   */
  codigoInteiro?: string;
}

/**
 * O texto do lojista → linhas `código quantidade` (como o V1: o ÚLTIMO pedaço numérico é a quantidade; sem ele, quantidade 1).
 * Estranheza do V1 ajustada: quantidade 0 não vira 1 em silêncio, volta «quantidade inválida».
 */
export function lerLinhasDaCotacao(texto: unknown): LinhaDigitada[] {
  if (typeof texto !== "string") {
    throw new ErroPedido(
      "COTACAO_INVALIDA",
      "Informe os produtos, um por linha: código e quantidade.",
      400,
    );
  }
  const linhas = texto
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);
  if (linhas.length === 0) {
    throw new ErroPedido(
      "COTACAO_INVALIDA",
      "Informe ao menos um produto: código e quantidade.",
      400,
    );
  }
  if (linhas.length > MAX_LINHAS_DA_COTACAO) {
    throw new ErroPedido(
      "LINHAS_DEMAIS",
      `Uma cotação aceita no máximo ${MAX_LINHAS_DA_COTACAO} produtos.`,
      400,
    );
  }
  return linhas.map((t, i): LinhaDigitada => {
    if (t.length > MAX_TAMANHO_DA_LINHA) {
      return { linha: i + 1, texto: t, codigo: null, quantidade: null };
    }
    const partes = t.split(/\s+/);
    const ultima = partes[partes.length - 1]!;
    const temQtd = partes.length > 1 && PARECE_NUMERO.test(ultima);
    const codigo = (temQtd ? partes.slice(0, -1).join(" ") : t).toUpperCase();
    const inteiro = t.replace(/\s+/g, " ").toUpperCase();
    return {
      linha: i + 1,
      texto: t,
      codigo: codigo.length > MAX_TAMANHO_DO_CODIGO ? null : codigo,
      quantidade: temQtd ? quantidadeDoTexto(ultima) : "1",
      ...(temQtd && inteiro.length <= MAX_TAMANHO_DO_CODIGO
        ? { codigoInteiro: inteiro }
        : {}),
    };
  });
}

/** O último pedaço «parece número» (dígitos com ponto/vírgula): é a quantidade, válida ou não; nunca vira parte do código. */
const PARECE_NUMERO = /^\d[\d.,]*$/;

/**
 * A quantidade como o lojista escreveu → texto decimal, ou `null` (inválida). F6 (achado 8): o costume brasileiro usa o ponto
 * como milhar, então só se aceita o que não deixa dúvida:
 *  - inteiro («12»); decimal com vírgula («1,5»); decimal com ponto que NÃO pode ser milhar («1.5», «2.25»);
 *  - milhar com vírgula decimal («1.000,5» = 1000,5: os dois separadores dizem o que é cada um);
 *  - «1.000» (ponto + exatamente 3 dígitos), «1.000.000», «1,000.5» e o resto: INVÁLIDA (pode ser mil ou um; o lojista corrige).
 */
export function quantidadeDoTexto(t: string): string | null {
  let decimal: string | null = null;
  if (/^\d+$/.test(t)) decimal = t;
  else if (/^\d+,\d+$/.test(t)) decimal = t.replace(",", ".");
  else if (/^\d+\.\d+$/.test(t) && !/^\d+\.\d{3}$/.test(t)) decimal = t;
  else if (/^\d{1,3}(\.\d{3})+,\d+$/.test(t))
    decimal = t.replace(/\./g, "").replace(",", ".");
  if (decimal === null || !QUANTIDADE.test(decimal)) return null;
  const c = canonico(decimal);
  return c === null || c === "0" ? null : c;
}

/* ============================ resolução de código ============================ */

export type ResolucaoDeCodigo =
  | { estado: "resolvido"; proId: number }
  | { estado: "ambiguo" }
  | { estado: "nao_encontrado" };

/**
 * Escolhe o produto de UM código digitado entre os candidatos (ordem do V1, sem o passo por nome): 1) igual ao código;
 * 2) igual à conversão, ao código original, ao normalizado ou ao de barras; 3) igual sem separadores. Em cada passo: UM
 * produto = achou; mais de um = AMBÍGUO (não escolhe); nenhum = próximo passo.
 */
export function escolherProduto(
  codigo: string,
  candidatos: readonly repo.CandidatoDeCodigo[],
): ResolucaoDeCodigo {
  const n = normalizarCodigoParaBusca(codigo);
  const passos: ((c: repo.CandidatoDeCodigo) => boolean)[] = [
    (c) => c.exatos[0] === codigo,
    (c) => c.exatos.slice(1).includes(codigo),
    (c) => n.length >= 2 && c.normalizados.includes(n),
  ];
  for (const casa of passos) {
    const ids = [...new Set(candidatos.filter(casa).map((c) => c.proId))];
    if (ids.length === 1) return { estado: "resolvido", proId: ids[0]! };
    if (ids.length > 1) return { estado: "ambiguo" };
  }
  return { estado: "nao_encontrado" };
}

/**
 * F6 (achado 8): o texto existe EXATAMENTE como código de algum produto (código, conversão, original, normalizado ou barras)?
 * Sem o passo «sem separadores»: «123 5» não pode virar ambíguo só porque existe o «1235».
 */
export function existeComoCodigoExato(
  codigo: string,
  candidatos: readonly repo.CandidatoDeCodigo[],
): boolean {
  return candidatos.some((c) => c.exatos.includes(codigo));
}

/**
 * F6, 2º parecer (achado 5): a linha «KIT 10» diz duas coisas ao mesmo tempo só quando as DUAS leituras existem: o texto
 * inteiro como código («KIT 10» × 1) E o código curto («KIT» × 10, achado ou ele mesmo ambíguo). Então:
 *  - os dois existem = `ambiguo` (nunca se escolhe um dos dois);
 *  - só o inteiro existe = `so_o_inteiro`: a linha segue como «não encontrado» (o «KIT» não existe), com a orientação de
 *    escrever a quantidade depois do código («KIT 10 1»); nunca vira «KIT 10» × 1 por palpite;
 *  - o inteiro não existe = `null` (a leitura normal: código curto × quantidade).
 */
export function leituraDoTextoInteiro(
  inteiroExiste: boolean,
  curto: ResolucaoDeCodigo,
): "ambiguo" | "so_o_inteiro" | null {
  if (!inteiroExiste) return null;
  return curto.estado === "nao_encontrado" ? "so_o_inteiro" : "ambiguo";
}

async function resolverCodigos(
  cx: Cx,
  industria: number,
  codigos: string[],
  inteiros: string[],
): Promise<{
  resolvidos: Map<string, ResolucaoDeCodigo>;
  inteirosQueExistem: Set<string>;
}> {
  const unicos = [...new Set([...codigos, ...inteiros])];
  const normais = [
    ...new Set(
      unicos.map(normalizarCodigoParaBusca).filter((n) => n.length >= 2),
    ),
  ];
  const candidatos = await repo.candidatosPorCodigo(
    cx,
    industria,
    unicos,
    normais,
  );
  return {
    resolvidos: new Map(
      [...new Set(codigos)].map((c) => [c, escolherProduto(c, candidatos)]),
    ),
    inteirosQueExistem: new Set(
      inteiros.filter((t) => existeComoCodigoExato(t, candidatos)),
    ),
  };
}

/* ================================== cálculo ================================== */

export type SituacaoDaLinha =
  | "ok"
  | "nao_encontrado"
  | "ambiguo"
  | "sem_preco"
  | "quantidade_invalida"
  | "codigo_invalido"
  | "nao_calculado";

export interface LinhaCalculada {
  linha: number;
  texto: string;
  codigo: string | null;
  quantidadeDigitada: string | null;
  situacao: SituacaoDaLinha;
  /** o produto achado (quando achou) */
  produto?: ProdutoComPreco;
  /** a quantidade que vai ao pedido (já no múltiplo da embalagem) */
  quantidade?: string;
  arredondada: boolean;
  /** o item pronto do motor (só `ok`) */
  item?: ItemPronto;
  /**
   * F6, 2º parecer (achado 5): «não encontrado» em que o TEXTO INTEIRO da linha existe como código (ex.: «KIT 10», sem o «KIT»):
   * o código inteiro, para a mensagem dizer como pedi-lo (escrever a quantidade depois dele).
   */
  codigoInteiroExiste?: string;
}

export interface CotacaoCalculada {
  cliente: number;
  industria: number;
  nomeIndustria: string;
  hoje: string;
  tabela: string | null;
  condpag: string | null;
  tipofrete: "C" | "F";
  transp: number;
  descontos: string[];
  titular: number | null;
  /** do cadastro do cliente NA indústria (`cli_ind`), quando existem; o REP completa o que faltar no aceite */
  comprador: string | null;
  emailcomp: string | null;
  cliind: string | null;
  pedidoMinimo: string | null;
  linhas: LinhaCalculada[];
  prontos: ItemPronto[];
  totais: { bruto: string; liquido: string; comIpi: string };
  /** resumo SHA-256 de tudo o que foi calculado: o envio recalcula e compara (diferente = 409 `PREVIA_MUDOU`) */
  previaId: string;
}

/**
 * Calcula a cotação pelo motor do pedido (situação J), SEM gravar: serve à prévia (transação SOMENTE LEITURA) e ao envio
 * (dentro da transação de gravação, no primário). Sem tabela válida no `cli_ind` = nenhuma linha tem preço (nunca outra tabela).
 * `ator` = o do link (negativo): não tem `parametros`, então o frete é o do `cli_ind` ou CIF, o padrão da casa.
 */
export async function calcularCotacao(
  cx: Cx,
  p: {
    cliente: number;
    industria: number;
    ator: number;
    linhas: LinhaDigitada[];
  },
): Promise<CotacaoCalculada> {
  const ind = await repo.lerIndustria(cx, p.industria);
  if (!ind) {
    throw new ErroPedido(
      "INDUSTRIA_NAO_ENCONTRADA",
      "Indústria não encontrada.",
      404,
    );
  }
  const cliente = await repo.lerCliente(cx, p.cliente);
  if (!cliente) {
    throw new ErroPedido(
      "CLIENTE_NAO_ENCONTRADO",
      "Cliente não encontrado.",
      404,
    );
  }
  const hoje = await repo.hojeNoBrasil(cx);
  const pad = await repo.defaultsDoCabecalho(
    cx,
    p.cliente,
    p.industria,
    p.ator,
  );
  const tabela =
    pad.ped_tabela !== null &&
    (await repo.tabelaExiste(cx, p.industria, pad.ped_tabela))
      ? pad.ped_tabela
      : null;
  const descontos = await repo.descontosPadraoDoCliente(
    cx,
    p.cliente,
    p.industria,
  );
  const validas = p.linhas.filter(
    (l) => l.codigo !== null && l.quantidade !== null,
  );
  const { resolvidos, inteirosQueExistem } = await resolverCodigos(
    cx,
    p.industria,
    validas.map((l) => l.codigo!),
    validas.flatMap((l) => (l.codigoInteiro ? [l.codigoInteiro] : [])),
  );
  const ids = [...resolvidos.values()].flatMap((r) =>
    r.estado === "resolvido" ? [r.proId] : [],
  );
  const produtos = new Map<number, ProdutoComPreco>();
  if (tabela !== null) {
    for (const prod of await repo.produtosPorIdComPreco(
      cx,
      p.industria,
      tabela,
      [...new Set(ids)],
    )) {
      produtos.set(prod.proId, prod);
    }
  }
  const ctx =
    tabela === null
      ? null
      : await carregarContextoDePreco(cx, {
          hoje,
          cliente: p.cliente,
          industria: p.industria,
          tabela,
          situacao: SITUACAO_DO_PORTAL,
          suframaDoCadastro: cliente.suframa,
          usaMenorPreco: ind.usaMenorPreco,
          cabecalhoD: descontos,
        });

  const linhas: LinhaCalculada[] = [];
  for (const l of p.linhas) {
    const base = {
      linha: l.linha,
      texto: l.texto,
      codigo: l.codigo,
      quantidadeDigitada: l.quantidade,
      arredondada: false,
    };
    if (l.codigo === null) {
      linhas.push({ ...base, situacao: "codigo_invalido" });
      continue;
    }
    if (l.quantidade === null) {
      linhas.push({ ...base, situacao: "quantidade_invalida" });
      continue;
    }
    const res = resolvidos.get(l.codigo)!;
    /* F6 (achado 8) + 2º parecer (achado 5): o texto inteiro («KIT 10») também é um código desta indústria? Ambíguo só se o
       código curto («KIT») também existir; senão «não encontrado», dizendo como pedir o «KIT 10». */
    const inteiro = leituraDoTextoInteiro(
      l.codigoInteiro !== undefined && inteirosQueExistem.has(l.codigoInteiro),
      res,
    );
    if (inteiro === "ambiguo") {
      linhas.push({ ...base, situacao: "ambiguo" });
      continue;
    }
    if (inteiro === "so_o_inteiro") {
      linhas.push({
        ...base,
        situacao: "nao_encontrado",
        codigoInteiroExiste: l.codigoInteiro,
      });
      continue;
    }
    if (res.estado !== "resolvido") {
      linhas.push({ ...base, situacao: res.estado });
      continue;
    }
    const prod = produtos.get(res.proId);
    if (ctx === null || !prod) {
      linhas.push({ ...base, situacao: "sem_preco" });
      continue;
    }
    const prox = proximoMultiplo(l.quantidade, prod.embalagem);
    const quantidade = prox ?? l.quantidade;
    const comProduto = {
      ...base,
      produto: prod,
      quantidade,
      arredondada: prox !== null,
    };
    let v: ItemValido;
    try {
      v = validarItem(
        { produto: prod.codigo, quantidade } as never,
        l.linha - 1,
        "novo",
      );
    } catch {
      linhas.push({ ...comProduto, situacao: "nao_calculado" });
      continue;
    }
    const r = await calcularNovo(cx, ctx, p.industria, ind.nome, v, prod);
    if (!r.ok) {
      linhas.push({
        ...comProduto,
        situacao: r.erro.codigo === "SEM_PRECO" ? "sem_preco" : "nao_calculado",
      });
      continue;
    }
    linhas.push({ ...comProduto, situacao: "ok", item: r.item });
  }
  const prontos = linhas.flatMap((l) => (l.item ? [l.item] : []));
  const cot: Omit<CotacaoCalculada, "previaId"> = {
    cliente: p.cliente,
    industria: p.industria,
    nomeIndustria: ind.nome,
    hoje,
    tabela,
    condpag: pad.ped_condpag,
    tipofrete: pad.ped_tipofrete,
    transp: pad.ped_transp ?? 0,
    descontos,
    titular: cliente.vendedor,
    comprador: pad.ped_comprador?.slice(0, 30) || null,
    emailcomp: pad.ped_emailcomp?.slice(0, 60) || null,
    cliind: pad.ped_cliind || null,
    pedidoMinimo: ind.pedidoMinimo,
    linhas,
    prontos,
    totais: totaisDosItens(prontos),
  };
  return { ...cot, previaId: resumoDaCotacao(cot) };
}

/**
 * O `previa_id`: SHA-256 do que foi calculado (cliente, indústria, tabela, cabeçalho, cada linha com produto e números do
 * motor, totais). Mesma entrada e mesmo banco = mesmo resumo; qualquer preço, produto ou tabela diferente = outro resumo.
 */
function resumoDaCotacao(c: Omit<CotacaoCalculada, "previaId">): string {
  const linhas = c.linhas.map((l) => {
    const k = l.item?.calc;
    return [
      l.linha,
      l.texto,
      l.situacao,
      l.produto?.proId ?? null,
      l.quantidade ?? null,
      k
        ? [
            k.quantidade,
            k.puni,
            k.puniliq,
            k.descontos_texto,
            k.totbruto,
            k.totliquido,
            k.ipi,
            k.st,
            k.valcomipi,
            k.valcomst,
            k.camada,
          ]
        : null,
    ];
  });
  return createHash("sha256")
    .update(
      JSON.stringify([
        "portal-cotacao-v1",
        c.cliente,
        c.industria,
        c.tabela,
        c.condpag,
        c.tipofrete,
        c.transp,
        c.descontos.map((d) => canonico(d) ?? "0"),
        linhas,
        [c.totais.bruto, c.totais.liquido, c.totais.comIpi],
      ]),
    )
    .digest("hex");
}

/* ================================== envio ================================== */

/** 409: o que o envio recalculou não é o que o lojista viu. Leva a prévia NOVA (o padrão da troca de cliente). */
export class PreviaMudou extends ErroPedido {
  constructor(readonly cotacao: CotacaoCalculada) {
    super(
      "PREVIA_MUDOU",
      "A cotação mudou desde a prévia (preço, produto ou tabela). Confira a prévia nova antes de enviar.",
      409,
    );
    this.name = "PreviaMudou";
  }
}

export interface EnvioDoPortal {
  /** A transação de gravação do portal: abre com `prepararTransacaoDeGravacao` (lock_timeout, primário, ambiente). */
  transacao: (fn: (cx: Cx) => Promise<PedidoGravado>) => Promise<PedidoGravado>;
  /** Resolve o link DENTRO da transação e confere a indústria contra o escopo dele; sem link, lança e nada é gravado. */
  abrirLink: (
    cx: Cx,
  ) => Promise<{ linkId: number; cliente: number; tokenResumo: string }>;
  industria: number;
  linhas: LinhaDigitada[];
  previaId: string;
  idempotencia: Idempotencia;
}

/** O vendedor do J do portal (D-PL-03): o titular do cliente; sem titular (ou fora da faixa da coluna) = 0. */
export function vendedorDoPortal(titular: number | null): number {
  return titular !== null &&
    Number.isInteger(titular) &&
    titular > 0 &&
    titular <= 32767
    ? titular
    : 0;
}

/**
 * Envia a cotação ao representante: guarda de escrita ANTES de tudo; depois, na transação, link → idempotência (mesma chave =
 * o MESMO pedido) → recálculo → prévia igual = grava o J; diferente = 409 com a prévia nova; nenhum item válido = 422.
 */
export async function criarPedidoDoPortal(
  e: EnvioDoPortal,
): Promise<PedidoGravado> {
  exigirEscritaDoPortal();
  const sorteios = { n: 0 };
  return repetirComNumeracao(sorteios, e.transacao, async (cx) => {
    const link = await e.abrirLink(cx);
    const ator = atorDoLink(link.linkId);
    return comIdempotencia(cx, ator, e.idempotencia, 201, () =>
      gravarPedidoDoPortal(cx, sorteios, ator, link, e),
    );
  });
}

async function gravarPedidoDoPortal(
  cx: Cx,
  sorteios: { n: number },
  ator: number,
  link: { linkId: number; cliente: number; tokenResumo: string },
  e: EnvioDoPortal,
): Promise<PedidoGravado> {
  const cot = await calcularCotacao(cx, {
    cliente: link.cliente,
    industria: e.industria,
    ator,
    linhas: e.linhas,
  });
  if (cot.previaId !== e.previaId) throw new PreviaMudou(cot);
  if (cot.prontos.length === 0 || cot.tabela === null) {
    throw new ErroPedido(
      "SEM_ITENS_VALIDOS",
      "Nenhum produto desta cotação pode ser enviado: confira os códigos e a sua tabela de preços.",
      422,
    );
  }
  const vendedor = vendedorDoPortal(cot.titular);
  const avisos: PedidoGravado["avisos"] = [];
  for (const i of cot.prontos) {
    for (const a of i.avisos) avisos.push({ ...a, produto: i.produto.codigo });
  }

  const { pedido } = await inserirCabecalhoNumerado(
    cx,
    sorteios,
    INICIAIS_DO_PORTAL,
    {
      tabela: cot.tabela,
      data: cot.hoje,
      industria: e.industria,
      cliente: link.cliente,
      transp: cot.transp,
      vendedor,
      cliind: cot.cliind,
      situacao: SITUACAO_DO_PORTAL,
      descontos: cot.descontos,
      condpag: cot.condpag,
      tipofrete: cot.tipofrete,
      totliq: cot.totais.liquido,
      totbruto: cot.totais.bruto,
      totalipi: cot.totais.comIpi,
      comprador: cot.comprador,
      emailcomp: cot.emailcomp,
      obs: null, // NP-9: o texto do lojista NUNCA vai para o documento da indústria
      oc: null,
      pedindustria: null,
      canal: CANAL_DO_PORTAL,
    },
  );
  const lanctos = await inserirItensConferidos(
    cx,
    pedido,
    e.industria,
    cot.prontos,
  );
  const comItem = cot.linhas.filter((l) => l.item);
  /* F6 (achado 6): o link tem de seguir VIVO e ser o MESMO até aqui (o REP pode ter revogado ou gerado outro durante o envio).
     Não achou = 410 e a transação inteira é desfeita: nenhum J nasce depois da revogação. */
  if (
    !(await repo.marcarUltimoAcessoDoLink(cx, link.linkId, link.tokenResumo))
  ) {
    throw new ErroPedido("LINK_INVALIDO", "O link não está mais válido.", 410);
  }
  await repo.inserirEvento(cx, {
    pedido,
    industria: e.industria,
    tipo: "criado",
    situacaoPara: SITUACAO_DO_PORTAL,
    mudaVenda: ehVenda(SITUACAO_DO_PORTAL),
    versaoAntes: null,
    versaoDepois: 1,
    userId: ator,
    userNome: NOME_DO_ATOR_DO_PORTAL,
    venCodigo: vendedor > 0 ? vendedor : null,
    origem: "portal",
    diff: {
      cabecalho: {
        ped_cliente: link.cliente,
        ped_tabela: cot.tabela,
        ped_data: cot.hoje,
        ped_situacao: SITUACAO_DO_PORTAL,
        descontos: cot.descontos,
        ped_condpag: cot.condpag,
        ped_tipofrete: cot.tipofrete,
        ped_transp: cot.transp,
        ped_comprador: cot.comprador,
        ped_emailcomp: cot.emailcomp,
        ped_cliind: cot.cliind,
        vendedor: {
          valor: vendedor,
          origem: vendedor > 0 ? "titular" : "sem_titular",
        },
      },
      itens: comItem.map((l, k) => ({
        ite_lancto: lanctos[k],
        produto: l.item!.produto.codigo,
        quantidade: l.item!.calc.quantidade,
        quantidade_digitada: l.quantidadeDigitada,
        puni: l.item!.calc.puni,
        puniliq: l.item!.calc.puniliq,
        totliquido: l.item!.calc.totliquido,
        camada: l.item!.calc.camada,
        motivo: l.item!.calc.motivo,
        arredondado_embalagem: l.arredondada,
      })),
      totais: cot.totais,
      avisos: avisos.map((a) => a.codigo),
      portal: {
        link: link.linkId,
        previa_id: cot.previaId,
        // o que o lojista digitou, linha a linha (rastro para o REP; nunca vai ao documento da indústria)
        texto: cot.linhas.map((l) => l.texto),
        fora_do_pedido: cot.linhas
          .filter((l) => !l.item)
          .map((l) => ({ linha: l.linha, situacao: l.situacao })),
        // revisão do REP (achado 7 da F6): os avisos do cálculo COM a mensagem; o detalhe e o aceite do J os mostram
        avisos: avisos.map((a) => ({
          codigo: a.codigo,
          mensagem: a.mensagem,
          produto: a.produto,
        })),
      },
    },
  });
  return fecharEResponder(
    cx,
    pedido,
    e.industria,
    avisos,
    [],
    cot.pedidoMinimo,
  );
}

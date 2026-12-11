/**
 * CONSULTAS DO EDITOR DE PEDIDO SOBRE O CLIENTE (Onda 1, parte B1): o catálogo com o preço RESOLVIDO e o histórico de
 * compras do cliente nesta indústria. Só leitura (transação `READ ONLY`), mesmo escopo K1/K2 do cálculo (cliente na carteira,
 * indústria permitida, 404 idêntico). Lei VENDAS; produto sempre com código; a tela só exibe: todo número e texto sai pronto.
 */
import type { Request } from "express";
import { calcularItemNovo } from "../../shared/pedidoCalculo";
import { pedidoAutoriaClause } from "../../shared/carteira";
import {
  escopoDeCarteira,
  opcoesDeEscopo,
  type LeitorSql,
} from "../../shared/scope";
import {
  brlTexto,
  canonico,
  inteiroDoCorpo,
  percentualDeCabecalho,
} from "./pedido.regras";
import * as repo from "./pedido.repositorio";
import { emLeitura, usuarioDaRequisicao } from "./pedido.leitura";
import {
  carregarContextoDePreco,
  dataBR,
  exigirClienteEIndustria,
  politicaDoProduto,
  validarItem,
} from "./pedido.service";
import { ErroPedido } from "./pedido.tipos";

/* ============================ catálogo com preço resolvido ============================ */

export interface PrecoDoCatalogo {
  codigo: string;
  /** preço final unitário que o motor resolve (texto decimal); `null` = sem preço nesta tabela */
  preco: string | null;
  /** o mesmo preço pronto para exibir («R$ 1.234,56») */
  preco_txt: string | null;
  /** camada do motor (B/E/P/PC/M/L); `null` quando não há preço */
  camada: string | null;
  /** motivo curto, do motor («preço 3 (especial)», «menor preço: …»), ou o porquê de não haver preço */
  motivo: string;
}

export interface CatalogoResolvido {
  tabela: string;
  /** o que o preço significa, em palavras do REP (a tela só exibe) */
  referencia: string;
  /** `true` quando os descontos do cabeçalho do pedido diferem do padrão do cliente × indústria (a tela só avisa) */
  descontos_do_pedido: boolean;
  itens: PrecoDoCatalogo[];
}

/**
 * Descontos do CABEÇALHO do pedido, como a prévia do item os recebe (`ped_pri..ped_nov` + %ADD/%Especial do pedido).
 * `descontos` ausente = sem descontos do pedido (vale o padrão do cliente × indústria). Presente = valem esses, e o que
 * faltar é 0, EXATAMENTE como na prévia (`calcularPrevia`).
 */
export interface DescontosDoCatalogo {
  descontos?: (string | undefined)[];
  add?: string;
  especial?: string;
}

/** Lê D1..D9, `add` e `especial` da query (mesma validação do cabeçalho: 0 a 100, até 2 casas). */
export function descontosDaQuery(
  q: Record<string, unknown>,
): DescontosDoCatalogo {
  const ler = (v: unknown, rotulo: string): string | undefined =>
    v === undefined || v === ""
      ? undefined
      : percentualDeCabecalho(v as never, rotulo);
  const indices = [1, 2, 3, 4, 5, 6, 7, 8, 9];
  const add = ler(q.add, "%ADD");
  const especial = ler(q.especial, "%Especial");
  return {
    descontos: indices.some((i) => q[`d${i}`] !== undefined)
      ? indices.map((i) => ler(q[`d${i}`], `Desconto ${i}`))
      : undefined,
    ...(add !== undefined ? { add } : {}),
    ...(especial !== undefined ? { especial } : {}),
  };
}

/**
 * O preço que o motor resolve para os produtos da tabela (todos, ou só `produtos`), para ESTE cliente. Um contexto de preço
 * por chamada; é o miolo do catálogo resolvido e do «Expandir mix» (mesma conta, uma só implementação).
 */
export async function resolverPrecos(
  cx: repo.Cx,
  p: {
    cliente: number;
    industria: number;
    tabela: string;
    usaMenorPreco: boolean;
    doPedido: DescontosDoCatalogo;
    produtos?: repo.ProdutoComPreco[];
  },
): Promise<{ itens: PrecoDoCatalogo[]; diferem: boolean }> {
  const { cliente, industria, tabela, doPedido } = p;
  const hoje = await repo.hojeNoBrasil(cx);
  const dadosCliente = await repo.lerCliente(cx, cliente);
  const padrao = await repo.descontosPadraoDoCliente(cx, cliente, industria);
  const cabecalhoD = doPedido.descontos
    ? doPedido.descontos.map((d) => d ?? "0")
    : padrao;
  const diferem =
    doPedido.add !== undefined ||
    doPedido.especial !== undefined ||
    cabecalhoD.some(
      (d, i) => (canonico(d) ?? "0") !== (canonico(padrao[i]) ?? "0"),
    );
  const ctx = await carregarContextoDePreco(cx, {
    hoje,
    cliente,
    industria,
    tabela,
    situacao: "P",
    suframaDoCadastro: dadosCliente?.suframa ?? null,
    usaMenorPreco: p.usaMenorPreco,
    cabecalhoD,
  });
  // a MESMA entrada que a prévia monta para o item (%ADD/%Especial viram `descontos_informados`)
  const informados: Record<string, string> = {};
  if (doPedido.add !== undefined) informados.d10 = doPedido.add;
  if (doPedido.especial !== undefined) informados.d11 = doPedido.especial;
  const motor = validarItem(
    {
      produto: "-",
      quantidade: "1",
      ...(Object.keys(informados).length > 0
        ? { descontos_informados: informados }
        : {}),
    } as never,
    0,
    "novo",
  ).motor;
  const produtos =
    p.produtos ?? (await repo.produtosDaTabelaComPreco(cx, industria, tabela));
  const semPreco = (codigo: string, motivo: string): PrecoDoCatalogo => ({
    codigo,
    preco: null,
    preco_txt: null,
    camada: null,
    motivo,
  });
  const itens = produtos.map((prod): PrecoDoCatalogo => {
    const r = calcularItemNovo(motor, {
      produto: prod.codigo,
      tabelaNome: tabela,
      tabela: prod.tabela,
      politica: politicaDoProduto(ctx, prod),
      suframa: ctx.suframa,
    });
    if (!r.ok) return semPreco(prod.codigo, r.erro.mensagem);
    if ((canonico(r.valor.puniliq) ?? "0") === "0") {
      return semPreco(prod.codigo, `sem preço na tabela ${tabela}`);
    }
    return {
      codigo: prod.codigo,
      preco: r.valor.puniliq,
      preco_txt: brlTexto(r.valor.puniliq),
      camada: r.valor.camada,
      motivo: r.valor.motivo,
    };
  });
  return { itens, diferem };
}

/**
 * `GET /orders/catalogo-resolvido?cliente=&industria=&tabela=` (decisão 8 do inventário, I-3): o preço que o MOTOR resolve
 * para cada produto da tabela, para ESTE cliente nesta indústria (as 3 camadas, a escolha do cliente e o menor preço), com
 * o motivo. É `calcularItemNovo` (quantidade 1) com a MESMA política do item. Uma passada: o catálogo da tabela vem numa
 * consulta (`produtosDaTabelaComPreco`) e o contexto do cliente é carregado UMA vez — nada de ida ao banco por produto.
 * Descontos de cabeçalho = os do PEDIDO quando a tela os manda (D1..D9, %ADD, %Especial: o item os recebe do mesmo jeito,
 * pela mesma `validarItem` e o mesmo `calcularItemNovo`); sem eles, o padrão do cliente × indústria.
 */
export async function catalogoResolvido(
  req: Request,
  clienteEntrada: unknown,
  industriaEntrada: unknown,
  tabelaEntrada: unknown,
  doPedido: DescontosDoCatalogo = {},
): Promise<CatalogoResolvido> {
  const user = usuarioDaRequisicao(req);
  const cliente = inteiroDoCorpo(clienteEntrada, "cliente");
  const industria = inteiroDoCorpo(industriaEntrada, "industria");
  const tabela = typeof tabelaEntrada === "string" ? tabelaEntrada.trim() : "";
  if (tabela === "") {
    throw new ErroPedido(
      "ENTRADA_INVALIDA",
      "O campo tabela está inválido: informe a tabela de preços.",
      400,
      {
        campos: [{ campo: "tabela", mensagem: "informe a tabela de preços." }],
      },
    );
  }
  return emLeitura(req, async (cx) => {
    const escopo = await escopoDeCarteira(
      user.userId,
      user.role,
      cx as unknown as LeitorSql,
      opcoesDeEscopo(req),
    );
    const ind = await exigirClienteEIndustria(
      req,
      cx,
      escopo,
      user,
      cliente,
      industria,
    );
    if (!(await repo.tabelaExiste(cx, industria, tabela))) {
      throw new ErroPedido(
        "TABELA_INEXISTENTE",
        `A tabela ${tabela} não existe para a indústria ${ind.nomeIndustria}.`,
        422,
      );
    }
    const { itens, diferem } = await resolverPrecos(cx, {
      cliente,
      industria,
      tabela,
      usaMenorPreco: ind.usaMenorPreco,
      doPedido,
    });
    return {
      tabela,
      referencia: diferem
        ? "Preço para este cliente nesta tabela, com os descontos deste pedido (o mesmo cálculo do item)."
        : "Preço para este cliente nesta tabela, com os descontos padrão dele (o mesmo cálculo do item).",
      descontos_do_pedido: diferem,
      itens,
    };
  });
}

/* ============================ histórico de compras do cliente ============================ */

/** Teto de produtos do histórico. Acima disso a rota AVISA (`truncado`), nunca corta calada. */
export const LIMITE_HISTORICO_DE_COMPRAS = 500;

export interface CompraDoHistorico {
  codigo: string;
  nome: string | null;
  /** o produto ainda está no cadastro desta indústria (senão não dá para trazê-lo ao pedido) */
  disponivel: boolean;
  vezes: number;
  /** «5 vezes · ~45 dias» (o intervalo médio entre as compras) */
  frequencia: string;
  ultima_compra: string;
  ultimo_pedido: string;
  /** quantidade da última compra: texto pt-BR pronto para o campo de quantidade («12», «1,5») */
  quantidade_ultima: string;
  quantidade_total: string;
  /** preço líquido unitário que ele pagou na última compra */
  preco_ultimo: string | null;
  preco_ultimo_txt: string | null;
}

export interface HistoricoDeCompras {
  itens: CompraDoHistorico[];
  truncado: boolean;
  limite: number;
  /** o que a tela diz quando não há nada */
  vazio: string;
}

const qtdBR = (t: string): string => (canonico(t) ?? "0").replace(".", ",");

const diasEntre = (a: string, b: string): number =>
  Math.round(
    (Date.UTC(+b.slice(0, 4), +b.slice(5, 7) - 1, +b.slice(8, 10)) -
      Date.UTC(+a.slice(0, 4), +a.slice(5, 7) - 1, +a.slice(8, 10))) /
      86_400_000,
  );

export function frequenciaTexto(
  vezes: number,
  primeira: string,
  ultima: string,
): string {
  if (vezes <= 1) return "1 vez";
  const dias = Math.round(diasEntre(primeira, ultima) / (vezes - 1));
  return dias >= 1 ? `${vezes} vezes · ~${dias} dias` : `${vezes} vezes`;
}

/**
 * `GET /orders/historico-cliente?cliente=&industria=`: o que ESTE cliente já comprou DESTA indústria, um produto por linha
 * (código, última compra, quantidade e preço da última, frequência) — o dado que o REP quer na hora de decidir a quantidade.
 * Só venda concretizada (P/F) e só pedido com itens; escopo = o de quem pede (cliente na carteira, indústria permitida e a
 * autoria do pedido, como a lista). Histórico de dinheiro não filtra por cliente ativo.
 */
export async function historicoDeCompras(
  req: Request,
  clienteEntrada: unknown,
  industriaEntrada: unknown,
): Promise<HistoricoDeCompras> {
  const user = usuarioDaRequisicao(req);
  const cliente = inteiroDoCorpo(clienteEntrada, "cliente");
  const industria = inteiroDoCorpo(industriaEntrada, "industria");
  return emLeitura(req, async (cx) => {
    const escopo = await escopoDeCarteira(
      user.userId,
      user.role,
      cx as unknown as LeitorSql,
      opcoesDeEscopo(req),
    );
    await exigirClienteEIndustria(req, cx, escopo, user, cliente, industria);
    const params: unknown[] = [cliente, industria];
    const autoria = await pedidoAutoriaClause(req, params, "p", {
      escopo,
      leitor: cx as unknown as LeitorSql,
    });
    const { linhas, truncado } = await repo.comprasDoClienteNaIndustria(
      cx,
      params,
      autoria,
      LIMITE_HISTORICO_DE_COMPRAS,
    );
    return {
      itens: linhas.map((l): CompraDoHistorico => ({
        codigo: l.codigo,
        nome: l.nome,
        disponivel: l.disponivel,
        vezes: l.vezes,
        frequencia: frequenciaTexto(l.vezes, l.primeira, l.ultima),
        ultima_compra: dataBR(l.ultima),
        ultimo_pedido: l.ultimoPedido,
        quantidade_ultima: qtdBR(l.quantidadeUltima),
        quantidade_total: qtdBR(l.quantidadeTotal),
        preco_ultimo: l.precoUltimo,
        preco_ultimo_txt:
          l.precoUltimo !== null && (canonico(l.precoUltimo) ?? "0") !== "0"
            ? brlTexto(l.precoUltimo)
            : null,
      })),
      truncado,
      limite: LIMITE_HISTORICO_DE_COMPRAS,
      vazio: "Este cliente ainda não comprou desta indústria.",
    };
  });
}

/**
 * TROCA DE CLIENTE e «DUPLICAR PARA OUTRO CLIENTE» (Onda 1 B2, decisão 8 do Hamilton de 24/11/2026; F12 M-3 e D-CV-08).
 *
 * As duas operações fazem a MESMA pergunta ao motor: «se este pedido fosse deste outro cliente, quanto custaria cada
 * item?». O cliente novo muda tabela, descontos de cabeçalho, cascatas por grupo e canal de preço (cliente × indústria),
 * então todo item é REPRECIFICADO (`reprecificarParaCliente`, um caminho só) e o REP vê a diferença ANTES de qualquer
 * gravação. A tela não calcula: ela mostra o que o servidor devolve.
 *
 *  - `trocarClienteDoPedido`: pedido GRAVADO. Sem `confirmar: true` é só a PRÉVIA (transação somente leitura, nada é
 *    escrito). Com `confirmar: true` exige o `previa_id` da prévia que o REP viu: se o que seria gravado mudou (preço,
 *    tabela, vendedor, versão), NÃO grava e responde 409 `PREVIA_MUDOU`. Respeita o ciclo (transmitido, envio em curso,
 *    faturado) e a versão (`If-Match`). Evento `editado` com antes/depois.
 *  - `duplicarParaRascunho`: cria um RASCUNHO novo (origem `duplicacao`, nunca pedido) com os itens do pedido de origem
 *    para o cliente escolhido, preços do motor. A mesma prévia/`previa_id`. O REP revisa e grava pela janela.
 *
 * O vendedor segue a VR-2: padrão = carteira do cliente novo; exceção só de master/gerência, com motivo.
 * Sem DDL. Lei VENDAS: nenhuma mensagem fala em «comissão».
 */
import { createHash } from "crypto";
import type { Request } from "express";
import {
  aplicarVariacaoCabecalho,
  type ErroCalculo,
} from "../../shared/pedidoCalculo";
import {
  escopoDeCarteira,
  opcoesDeEscopo,
  type EscopoCarteira,
  type LeitorSql,
} from "../../shared/scope";
import {
  COLUNAS_DESCONTO_CABECALHO,
  decimaisIguais,
  inteiroDoCorpo,
  motivoDoVendedor,
  negarDecimal,
} from "./pedido.regras";
import * as repo from "./pedido.repositorio";
import type { Cx, Linha } from "./pedido.repositorio";
import { emLeitura } from "./pedido.leitura";
import {
  calcularNovo,
  carregarContextoDePreco,
  conferirComMotor,
  divergencia,
  emTransacao,
  erroDeItens,
  exigirClienteEIndustria,
  exigirPedidoEditavel,
  exigirPedidoVisivel,
  exigirTenantDeEscrita,
  fecharEResponder,
  podeEscolherVendedor,
  resolverExcecaoDeVendedor,
  salvarRascunho,
  totaisDosItens,
  validarChave,
  validarChaveEVersao,
  validarItem,
  vendedorDoPedido,
  erroDeVersao,
  type ItemPronto,
} from "./pedido.service";
import { ErroPedido, type PedidoGravado, type Rascunho } from "./pedido.tipos";

/* ================================== tipos ================================== */

type User = { userId: number; role: string | undefined };

/** Uma linha da prévia: o item como estava e como ficaria para o cliente novo. Dinheiro sempre em TEXTO decimal. */
export interface ItemDaPrevia {
  ite_lancto: number | null;
  produto: string;
  nome: string | null;
  quantidade: string;
  /** Preço líquido unitário e total do item ANTES (o gravado no pedido de origem) e DEPOIS (o do motor para o cliente novo). */
  puniliq_antes: string | null;
  puniliq_depois: string | null;
  totliquido_antes: string | null;
  totliquido_depois: string | null;
  /** O preço ou o total mudam? Calculado no servidor. */
  muda: boolean;
  /** Diferença do total líquido do item (depois − antes), no servidor. `null` quando o item não pôde ser calculado. */
  diferenca: string | null;
  camada_depois: string | null;
  motivo_depois: string | null;
  /** O preço de antes foi digitado à mão (camada M): o preço da tabela do cliente novo o substitui. */
  era_manual: boolean;
  /** O motor recusou o item para o cliente novo (sem preço na tabela, produto sem cadastro…): bloqueia a gravação. */
  erro: { codigo: string; mensagem: string } | null;
}

export interface PreviaDaTroca {
  /** O que o servidor entende que será gravado (hash): a confirmação tem de devolver exatamente este. */
  previa_id: string;
  operacao: "trocar_cliente" | "duplicar_para_rascunho";
  pedido: { ped_pedido: string; ped_industria: number; versao: number };
  cliente_antes: { codigo: number; nome: string | null };
  cliente_depois: { codigo: number; nome: string | null };
  tabela: { antes: string | null; depois: string };
  vendedor: {
    antes: { codigo: number; nome: string | null };
    depois: { codigo: number; nome: string | null };
    padrao: { codigo: number; nome: string | null };
    excecao: { motivo: string } | null;
    /** Master/gerência podem atribuir OUTRO vendedor (VR-2): a tela só oferece o campo quando `true`. */
    pode_escolher: boolean;
  };
  itens: ItemDaPrevia[];
  itens_que_mudam: number;
  itens_recusados: number;
  totais: {
    antes: { bruto: string; liquido: string; com_ipi: string };
    depois: { bruto: string; liquido: string; com_ipi: string };
    /** Líquido depois − antes (texto decimal, negativo = o pedido fica mais barato). */
    diferenca_liquido: string;
  };
  /** O que o pedido herda do cliente novo e deixa de ter do antigo (texto pronto para a tela). */
  muda_no_cabecalho: string[];
  avisos: { codigo: string; mensagem: string; produto?: string }[];
  /** `true` só quando nenhum item foi recusado: é a condição para o botão de confirmar. */
  pode_gravar: boolean;
}

export interface ResultadoDaTroca {
  confirmado: boolean;
  previa: PreviaDaTroca;
  /** O pedido depois da troca (só quando `confirmado`). */
  pedido?: PedidoGravado;
}

export interface ResultadoDaDuplicacao {
  confirmado: boolean;
  previa: PreviaDaTroca;
  /** O rascunho criado (só quando `confirmado`). */
  rascunho?: Rascunho;
}

export interface EntradaDaTroca {
  cliente: unknown;
  confirmar?: unknown;
  previa_id?: unknown;
  vendedor?: unknown;
  vendedor_motivo?: unknown;
}

/* =============================== o caminho único =============================== */

/** O pedido como a prévia o lê: cabeçalho, itens gravados e nomes. */
interface Origem {
  cab: Linha;
  itens: Linha[];
  industria: number;
}

interface ItemRepreciado {
  origem: Linha;
  pronto: ItemPronto | null;
  erro: ErroCalculo | null;
}

interface Reprecificacao {
  nomeIndustria: string;
  pedidoMinimo: string | null;
  tabela: string;
  descontos: string[];
  padroes: Awaited<ReturnType<typeof repo.defaultsDoCabecalho>>;
  transp: number | null;
  vendedorPadrao: number;
  vendedorAvisos: { codigo: string; mensagem: string }[];
  excecao: { vendedor: number; motivo: string } | null;
  itens: ItemRepreciado[];
}

const entradaInvalida = (campo: string, mensagem: string): ErroPedido =>
  new ErroPedido("ENTRADA_INVALIDA", mensagem, 400, {
    campos: [{ campo, mensagem }],
  });

/**
 * Reprecifica TODOS os itens de `origem` para `clienteNovo` pelo motor (`calcularNovo`, o mesmo da criação): a
 * quantidade é a do item, o preço é o que o cliente novo teria hoje. Quantidade e complemento ficam; preço digitado à mão não.
 * O múltiplo de embalagem já foi aceito no pedido de origem (`forcar_multiplo`): não é reperguntado aqui.
 */
async function reprecificarParaCliente(
  req: Request,
  cx: Cx,
  user: User,
  escopo: EscopoCarteira,
  p: {
    origem: Origem;
    clienteNovo: number;
    vendedorPedido: unknown;
    vendedorMotivo: unknown;
    situacao: string;
  },
): Promise<Reprecificacao> {
  const { origem, clienteNovo } = p;
  const ind = await exigirClienteEIndustria(
    req,
    cx,
    escopo,
    user,
    clienteNovo,
    origem.industria,
  );
  const hoje = await repo.hojeNoBrasil(cx);
  const padroes = await repo.defaultsDoCabecalho(
    cx,
    clienteNovo,
    origem.industria,
    user.userId,
  );
  const descontos = await repo.descontosPadraoDoCliente(
    cx,
    clienteNovo,
    origem.industria,
  );
  // tabela: a do cliente novo nesta indústria, se existir; senão a que o pedido já usa (só se existir também)
  let tabela: string | null = null;
  for (const t of [padroes.ped_tabela, origem.cab.ped_tabela ?? null]) {
    if (t && (await repo.tabelaExiste(cx, origem.industria, t))) {
      tabela = t;
      break;
    }
  }
  if (tabela === null) {
    throw new ErroPedido(
      "TABELA_INEXISTENTE",
      "O cliente escolhido não tem tabela de preços cadastrada nesta indústria. Cadastre a tabela na ficha do cliente.",
      422,
    );
  }
  const dadosCliente = await repo.lerCliente(cx, clienteNovo);
  const vend = await vendedorDoPedido(
    cx,
    user.userId,
    dadosCliente?.vendedor ?? null,
  );
  const decisao = await resolverExcecaoDeVendedor(
    cx,
    user.role,
    {
      vendedor:
        p.vendedorPedido === undefined ||
        p.vendedorPedido === null ||
        p.vendedorPedido === ""
          ? undefined
          : inteiroDoCorpo(p.vendedorPedido, "vendedor"),
      vendedorMotivo: motivoDoVendedor(p.vendedorMotivo),
    },
    vend.vendedor,
  );
  const ctx = await carregarContextoDePreco(cx, {
    hoje,
    cliente: clienteNovo,
    industria: origem.industria,
    tabela,
    situacao: p.situacao,
    suframaDoCadastro: dadosCliente?.suframa ?? null,
    usaMenorPreco: ind.usaMenorPreco,
    cabecalhoD: descontos,
  });
  const itens: ItemRepreciado[] = [];
  let indice = 0;
  for (const l of origem.itens) {
    const i = indice++;
    if (l.proid === null) {
      itens.push({
        origem: l,
        pronto: null,
        erro: {
          codigo: "ITEM_SEM_PRODUTO",
          mensagem: `Produto ${l.ite_produto}: item antigo sem cadastro de produto; não dá para recalcular o preço.`,
          http: 422,
        },
      });
      continue;
    }
    const valido = validarItem(
      {
        produto: l.ite_produto!.trim(),
        quantidade: l.quant!,
        complemento: l.ite_embuch ?? undefined,
        forcar_multiplo: true,
      },
      i,
      "novo",
    );
    const r = await calcularNovo(
      cx,
      ctx,
      origem.industria,
      ind.nomeIndustria,
      valido,
    );
    itens.push(
      r.ok
        ? { origem: l, pronto: r.item, erro: null }
        : { origem: l, pronto: null, erro: r.erro },
    );
  }
  return {
    nomeIndustria: ind.nomeIndustria,
    pedidoMinimo: ind.pedidoMinimo,
    tabela,
    descontos,
    padroes,
    transp: padroes.ped_transp,
    vendedorPadrao: vend.vendedor,
    vendedorAvisos: vend.avisos,
    excecao: decisao.excecao
      ? { vendedor: decisao.vendedor, motivo: decisao.excecao.motivo }
      : null,
    itens,
  };
}

/** `ped_totalipi` e totais de ANTES, do jeito que o pedido gravado os tem. */
const totaisAntes = (cab: Linha): PreviaDaTroca["totais"]["antes"] => ({
  bruto: cab.bru ?? "0",
  liquido: cab.liq ?? "0",
  com_ipi: cab.ipi ?? "0",
});

/** Monta a prévia (leitura pura): nada aqui escreve. */
async function montarPrevia(
  cx: Cx,
  operacao: PreviaDaTroca["operacao"],
  origem: Origem,
  clienteNovo: number,
  r: Reprecificacao,
  vendedorGravado: number,
  podeEscolher: boolean,
): Promise<PreviaDaTroca> {
  const clienteAntes = Number.parseInt(origem.cab.ped_cliente!, 10);
  const itens: ItemDaPrevia[] = r.itens.map((x) => {
    const antesLiq = x.origem.totliquido ?? null;
    const antesPun = x.origem.puniliq ?? null;
    const depois = x.pronto?.calc ?? null;
    const diferenca =
      depois === null
        ? null
        : (aplicarVariacaoCabecalho(depois.totliquido, [
            negarDecimal(antesLiq ?? "0"),
          ]) ?? "0.00");
    return {
      ite_lancto: x.origem.lancto ? Number.parseInt(x.origem.lancto, 10) : null,
      produto: (x.origem.ite_produto ?? "").trim(),
      nome: x.origem.ite_nomeprod ?? null,
      quantidade: x.origem.quant ?? "0",
      puniliq_antes: antesPun,
      puniliq_depois: depois?.puniliq ?? null,
      totliquido_antes: antesLiq,
      totliquido_depois: depois?.totliquido ?? null,
      muda:
        depois === null ||
        !decimaisIguais(antesPun, depois.puniliq) ||
        !decimaisIguais(antesLiq, depois.totliquido),
      diferenca,
      camada_depois: depois?.camada ?? null,
      motivo_depois: depois?.motivo ?? null,
      era_manual: x.origem.ite_camada_preco === "M",
      erro: x.erro
        ? { codigo: x.erro.codigo, mensagem: x.erro.mensagem }
        : null,
    };
  });
  const prontos = r.itens.flatMap((x) => (x.pronto ? [x.pronto] : []));
  const depoisT = totaisDosItens(prontos);
  const antesT = totaisAntes(origem.cab);
  const diferencaLiq =
    aplicarVariacaoCabecalho(depoisT.liquido, [negarDecimal(antesT.liquido)]) ??
    "0.00";
  const vendDepois = r.excecao?.vendedor ?? r.vendedorPadrao;
  const nomeV = async (c: number) => ({
    codigo: c,
    nome: await repo.nomeDoVendedor(cx, c),
  });
  const muda: string[] = [];
  if (!decimaisIguais(origem.cab.ped_tabela, r.tabela))
    muda.push(
      `Tabela de preços: ${origem.cab.ped_tabela ?? "—"} → ${r.tabela}`,
    );
  const descAntes = COLUNAS_DESCONTO_CABECALHO.map((c) => origem.cab[c] ?? "0");
  if (r.descontos.some((d, i) => !decimaisIguais(d, descAntes[i])))
    muda.push("Descontos do cabeçalho passam a ser os do cliente novo");
  if (vendDepois !== vendedorGravado) muda.push("Vendedor do pedido");
  if (r.padroes.ped_comprador !== (origem.cab.ped_comprador ?? null))
    muda.push(
      "Comprador e e-mail do comprador passam a ser os do cliente novo",
    );
  const avisos: PreviaDaTroca["avisos"] = [
    ...r.vendedorAvisos,
    ...prontos.flatMap((i) =>
      i.avisos.map((a) => ({ ...a, produto: i.produto.codigo })),
    ),
  ];
  const manuais = itens.filter((i) => i.era_manual).length;
  if (manuais > 0)
    avisos.push({
      codigo: "PRECO_DIGITADO_SUBSTITUIDO",
      mensagem: `${manuais} item(ns) tinham preço digitado à mão; o preço da tabela do cliente novo os substitui.`,
    });
  const recusados = itens.filter((i) => i.erro !== null).length;
  const idBase = {
    operacao,
    pedido: origem.cab.ped_pedido,
    industria: origem.industria,
    versao: origem.cab.ped_versao,
    cliente: clienteNovo,
    tabela: r.tabela,
    descontos: r.descontos,
    vendedor: vendDepois,
    transp: r.transp,
    itens: itens.map((i) => [
      i.ite_lancto,
      i.produto,
      i.quantidade,
      i.puniliq_depois,
      i.totliquido_depois,
      i.erro?.codigo ?? null,
    ]),
  };
  return {
    previa_id: createHash("sha256")
      .update(JSON.stringify(idBase))
      .digest("hex")
      .slice(0, 16),
    operacao,
    pedido: {
      ped_pedido: origem.cab.ped_pedido!,
      ped_industria: origem.industria,
      versao: Number.parseInt(origem.cab.ped_versao!, 10),
    },
    cliente_antes: {
      codigo: clienteAntes,
      nome: await repo.nomeDoCliente(cx, clienteAntes),
    },
    cliente_depois: {
      codigo: clienteNovo,
      nome: await repo.nomeDoCliente(cx, clienteNovo),
    },
    tabela: { antes: origem.cab.ped_tabela ?? null, depois: r.tabela },
    vendedor: {
      antes: await nomeV(vendedorGravado),
      depois: await nomeV(vendDepois),
      padrao: await nomeV(r.vendedorPadrao),
      excecao: r.excecao ? { motivo: r.excecao.motivo } : null,
      pode_escolher: podeEscolher,
    },
    itens,
    itens_que_mudam: itens.filter((i) => i.muda).length,
    itens_recusados: recusados,
    totais: {
      antes: antesT,
      depois: {
        bruto: depoisT.bruto,
        liquido: depoisT.liquido,
        com_ipi: depoisT.comIpi,
      },
      diferenca_liquido: diferencaLiq,
    },
    muda_no_cabecalho: muda,
    avisos,
    pode_gravar: recusados === 0,
  };
}

/** A confirmação é do que o REP viu: tem de vir `confirmar === true` E o `previa_id` desta mesma prévia. */
function lerConfirmacao(entrada: EntradaDaTroca): {
  cliente: number;
  confirmar: boolean;
  previaId: string | null;
} {
  if (entrada === null || typeof entrada !== "object") {
    throw new ErroPedido("ENTRADA_INVALIDA", "A troca está inválida.", 400);
  }
  if (
    entrada.cliente === undefined ||
    entrada.cliente === null ||
    entrada.cliente === ""
  ) {
    throw entradaInvalida("cliente", "Informe o cliente.");
  }
  const previaId =
    typeof entrada.previa_id === "string" && entrada.previa_id.trim() !== ""
      ? entrada.previa_id.trim()
      : null;
  return {
    cliente: inteiroDoCorpo(entrada.cliente, "cliente"),
    confirmar: entrada.confirmar === true,
    previaId,
  };
}

/** Pedido que não pode trocar de cliente: faturado, excluído ou consolidado (o cliente é parte do que a indústria recebeu). */
async function exigirPedidoTrocavel(
  cx: Cx,
  cab: Linha,
  itens: Linha[],
): Promise<void> {
  const sit = (cab.ped_situacao ?? "").trim();
  if (["F", "L", "E", "X"].includes(sit)) {
    throw new ErroPedido(
      "PEDIDO_NAO_TROCA_CLIENTE",
      "Pedido faturado ou excluído não troca de cliente. Para vender a outro cliente, use «Duplicar para outro cliente».",
      422,
    );
  }
  if (
    itens.some((i) => (i.qtdfat && i.qtdfat !== "0") || i.ite_faturado === "S")
  ) {
    throw new ErroPedido(
      "PEDIDO_NAO_TROCA_CLIENTE",
      "Este pedido já tem item faturado e não troca de cliente. Use «Duplicar para outro cliente».",
      422,
    );
  }
  if (
    await repo.pedidoConsolidado(
      cx,
      cab.ped_pedido!,
      Number.parseInt(cab.ped_industria!, 10),
    )
  ) {
    throw new ErroPedido(
      "PEDIDO_NAO_TROCA_CLIENTE",
      "Este pedido faz parte de um consolidado e não troca de cliente. Use «Duplicar para outro cliente».",
      422,
    );
  }
}

/* ================================ trocar cliente ================================ */

/**
 * `POST /orders/:pedido/:industria/trocar-cliente`. Sem `confirmar: true`: prévia (somente leitura). Com ele: grava, se o
 * `previa_id` ainda for o que o servidor calcula agora e a versão for a que o cliente viu.
 */
export async function trocarClienteDoPedido(
  req: Request,
  chave: { pedido: string; industria: number | string },
  versao: number | string | null | undefined,
  entrada: EntradaDaTroca,
): Promise<ResultadoDaTroca> {
  const user = exigirTenantDeEscrita(req);
  const k = validarChaveEVersao(chave, versao);
  const e = lerConfirmacao(entrada);
  if (e.confirmar && e.previaId === null) {
    throw new ErroPedido(
      "PREVIA_OBRIGATORIA",
      "Veja a diferença antes de confirmar a troca de cliente.",
      428,
    );
  }

  const planejar = async (cx: Cx, travar: boolean) => {
    const escopo = await escopoDeCarteira(
      user.userId,
      user.role,
      cx as unknown as LeitorSql,
      opcoesDeEscopo(req),
    );
    await exigirPedidoVisivel(
      req,
      cx,
      escopo,
      user,
      k.pedido,
      k.industria,
      travar,
    );
    const cab = (await repo.lerCabecalho(cx, k.pedido, k.industria))!;
    if (Number.parseInt(cab.ped_versao!, 10) !== k.versaoEsperada) {
      throw await erroDeVersao(cx, k.pedido, k.industria, cab);
    }
    const itens = await repo.lerItens(cx, k.pedido, k.industria, travar);
    await exigirPedidoEditavel(cx, k.pedido, k.industria);
    await exigirPedidoTrocavel(cx, cab, itens);
    if (e.cliente === Number.parseInt(cab.ped_cliente!, 10)) {
      throw new ErroPedido(
        "CLIENTE_JA_E_ESTE",
        "O pedido já é deste cliente. Escolha outro para trocar.",
        422,
      );
    }
    const origem: Origem = { cab, itens, industria: k.industria };
    const r = await reprecificarParaCliente(req, cx, user, escopo, {
      origem,
      clienteNovo: e.cliente,
      vendedorPedido: entrada.vendedor,
      vendedorMotivo: entrada.vendedor_motivo,
      situacao: cab.ped_situacao!,
    });
    const previa = await montarPrevia(
      cx,
      "trocar_cliente",
      origem,
      e.cliente,
      r,
      Number.parseInt(cab.ped_vendedor!, 10),
      podeEscolherVendedor(user.role),
    );
    return { escopo, origem, r, previa };
  };

  if (!e.confirmar) {
    const { previa } = await emLeitura(req, (cx) => planejar(cx, false));
    return { confirmado: false, previa };
  }

  return emTransacao(req, async (cx) => {
    const { origem, r, previa } = await planejar(cx, true);
    if (previa.previa_id !== e.previaId) {
      throw new ErroPedido(
        "PREVIA_MUDOU",
        "O que seria gravado mudou desde que você viu a diferença (preço, tabela ou versão do pedido). Confira de novo.",
        409,
      );
    }
    if (!previa.pode_gravar) {
      throw erroDeItens(
        r.itens.flatMap((x, indice) =>
          x.erro
            ? [
                {
                  indice,
                  produto: (x.origem.ite_produto ?? "").trim(),
                  erro: x.erro,
                },
              ]
            : [],
        ),
      );
    }
    const pedido = await gravarTroca(cx, user, k, e.cliente, origem, r, previa);
    return { confirmado: true, previa, pedido };
  });
}

async function gravarTroca(
  cx: Cx,
  user: User,
  k: { pedido: string; industria: number; versaoEsperada: number },
  clienteNovo: number,
  origem: Origem,
  r: Reprecificacao,
  previa: PreviaDaTroca,
): Promise<PedidoGravado> {
  const cab = origem.cab;
  const prontos = r.itens.map((x) => x.pronto!);
  const vendedorDepois = r.excecao?.vendedor ?? r.vendedorPadrao;

  // ---- totais: líquido e bruto = Σ dos itens NOVOS (todos foram refeitos); IPI pela variação, que preserva o sentido do legado
  const novos = totaisDosItens(prontos);
  const variacaoIpi = r.itens.flatMap((x) => [
    x.pronto!.calc.valcomipi,
    x.origem.valcomipi === null || x.origem.valcomipi === undefined
      ? null
      : negarDecimal(x.origem.valcomipi),
  ]);
  const novoIpi =
    aplicarVariacaoCabecalho(cab.ipi ?? "0", variacaoIpi) ?? cab.ipi ?? "0";
  const piso = (t: string): string => (t.startsWith("-") ? "0.00" : t);

  // ---- cabeçalho PRIMEIRO (a trigger SUFRAMA dos itens precisa achar o cliente novo)
  const colunasDoCabecalho: {
    coluna: string;
    valor: unknown;
    tipo?: string;
  }[] = [];
  const set = (coluna: string, valor: unknown, tipo = ""): void => {
    colunasDoCabecalho.push({ coluna, valor, tipo });
  };
  const mudancas: { coluna: string; de: unknown; para: unknown }[] = [];
  const mudou = (coluna: string, de: unknown, para: unknown): void => {
    if ((de ?? null) !== (para ?? null))
      mudancas.push({ coluna, de: de ?? null, para: para ?? null });
  };
  set("ped_cliente", clienteNovo);
  mudou("ped_cliente", cab.ped_cliente, String(clienteNovo));
  set("ped_vendedor", vendedorDepois);
  mudou("ped_vendedor", cab.ped_vendedor, String(vendedorDepois));
  set("ped_tabela", r.tabela);
  mudou("ped_tabela", cab.ped_tabela, r.tabela);
  COLUNAS_DESCONTO_CABECALHO.forEach((col, i) => {
    set(col, r.descontos[i], "::numeric");
    if (!decimaisIguais(cab[col], r.descontos[i]))
      mudancas.push({
        coluna: col,
        de: cab[col] ?? null,
        para: r.descontos[i],
      });
  });
  if (r.transp !== null) {
    set("ped_transp", r.transp);
    mudou("ped_transp", cab.ped_transp, String(r.transp));
  }
  set("ped_cliind", r.padroes.ped_cliind);
  mudou("ped_cliind", cab.ped_cliind, r.padroes.ped_cliind);
  set("ped_comprador", r.padroes.ped_comprador);
  mudou("ped_comprador", cab.ped_comprador, r.padroes.ped_comprador);
  set("ped_emailcomp", r.padroes.ped_emailcomp);
  mudou("ped_emailcomp", cab.ped_emailcomp, r.padroes.ped_emailcomp);
  if (r.padroes.ped_condpag !== null) {
    set("ped_condpag", r.padroes.ped_condpag);
    mudou("ped_condpag", cab.ped_condpag, r.padroes.ped_condpag);
  }
  set("ped_totliq", piso(novos.liquido), "::numeric");
  set("ped_totbruto", piso(novos.bruto), "::numeric");
  set("ped_totalipi", piso(novoIpi), "::numeric");
  const versaoNova = await repo.atualizarCabecalhoDaTroca(
    cx,
    k,
    colunasDoCabecalho,
  );
  if (versaoNova === null)
    throw await erroDeVersao(cx, k.pedido, k.industria, cab);

  // ---- itens: o preço que o motor deu para o cliente novo; o banco tem de gravar o mesmo (RN-16)
  for (const x of r.itens) {
    const c = x.pronto!.calc;
    const colunas: { coluna: string; valor: unknown; numerico?: boolean }[] = [
      { coluna: "ite_puni", valor: c.puni, numerico: true },
      { coluna: "ite_puniliq", valor: c.puniliq, numerico: true },
      ...c.des.map((d, n) => ({
        coluna: `ite_des${n + 1}`,
        valor: d,
        numerico: true,
      })),
      { coluna: "ite_descontos", valor: c.descontos_texto },
      { coluna: "ite_totbruto", valor: c.totbruto, numerico: true },
      { coluna: "ite_totliquido", valor: c.totliquido, numerico: true },
      { coluna: "ite_ipi", valor: c.ipi, numerico: true },
      { coluna: "ite_st", valor: c.st, numerico: true },
      { coluna: "ite_valcomipi", valor: c.valcomipi, numerico: true },
      { coluna: "ite_valcomst", valor: c.valcomst, numerico: true },
      { coluna: "ite_promocao", valor: c.promocao },
      { coluna: "ite_camada_preco", valor: c.camada },
      { coluna: "ite_motivo_preco", valor: c.motivo.slice(0, 200) },
      {
        coluna: "ite_desc_promo_cliente",
        valor: c.desc_promo_cliente,
        numerico: true,
      },
      { coluna: "ite_editado_mao", valor: c.camada === "M" },
      { coluna: "ite_forcado_descontos", valor: c.forcado === true },
    ];
    const depois = await repo.atualizarItem(
      cx,
      k.pedido,
      k.industria,
      Number.parseInt(x.origem.lancto!, 10),
      colunas,
    );
    if (!depois) {
      throw new ErroPedido(
        "ITEM_NAO_ENCONTRADO",
        "Item não encontrado neste pedido.",
        404,
      );
    }
    const dif = conferirComMotor(depois, {
      ipi: c.ipi,
      st: c.st,
      valcomipi: c.valcomipi,
      valcomst: c.valcomst,
      totliquido: c.totliquido,
      totbruto: c.totbruto,
    });
    if (dif.length > 0) {
      throw divergencia(
        `${k.pedido} produto ${x.origem.ite_produto}: ${dif.join("; ")}`,
      );
    }
  }

  const usuario = await repo.lerUsuario(cx, user.userId);
  const ven = await repo.vendedorDoUsuario(cx, user.userId);
  await repo.inserirEvento(cx, {
    pedido: k.pedido,
    industria: k.industria,
    tipo: "editado",
    situacaoPara: null,
    mudaVenda: false,
    versaoAntes: k.versaoEsperada,
    versaoDepois: versaoNova,
    userId: user.userId,
    userNome: usuario?.nome ?? "",
    venCodigo: ven,
    origem: "janela",
    diff: {
      operacao: "trocar_cliente",
      cliente: {
        antes: previa.cliente_antes,
        depois: previa.cliente_depois,
      },
      previa_id: previa.previa_id,
      cabecalho: mudancas,
      ...(r.excecao
        ? {
            vendedor_excecao: {
              antes: r.vendedorPadrao,
              depois: r.excecao.vendedor,
              motivo: r.excecao.motivo,
            },
          }
        : {}),
      totais: {
        antes: previa.totais.antes,
        depois: previa.totais.depois,
        diferenca_liquido: previa.totais.diferenca_liquido,
      },
      itens: {
        alterados: previa.itens.map((i) => ({
          ite_lancto: i.ite_lancto,
          produto: i.produto,
          antes: {
            puniliq: i.puniliq_antes,
            totliquido: i.totliquido_antes,
          },
          depois: {
            puniliq: i.puniliq_depois,
            totliquido: i.totliquido_depois,
            camada: i.camada_depois,
          },
        })),
      },
      avisos: previa.avisos.map((a) => a.codigo),
    },
  });

  const avisos: PedidoGravado["avisos"] = previa.avisos.map((a) => ({
    codigo: a.codigo,
    mensagem: a.mensagem,
    ...(a.produto ? { produto: a.produto } : {}),
  }));
  return fecharEResponder(
    cx,
    k.pedido,
    k.industria,
    avisos,
    [],
    r.pedidoMinimo,
  );
}

/* ============================ duplicar para outro cliente ============================ */

/** `"10.5"` → `"10,50"` (formato que a janela guarda nos descontos do rascunho). */
const percentualDoRascunho = (t: string | null | undefined): string => {
  const m = /^(-?)(\d+)(?:\.(\d+))?$/.exec(String(t ?? "0").trim());
  if (!m) return "0,00";
  const milhar = m[2]!.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `${m[1]}${milhar},${(m[3] ?? "").padEnd(2, "0")}`;
};

/** `"12.000"` → `"12"`; `"1.500"` → `"1,5"` (quantidade como a janela a guarda). */
const quantidadeDoRascunho = (t: string | null | undefined): string => {
  const s = String(t ?? "").trim();
  if (!/^-?\d+(\.\d+)?$/.test(s)) return s;
  return (s.includes(".") ? s.replace(/\.?0+$/, "") : s).replace(".", ",");
};

const cnpjMascarado = (t: string | null | undefined): string => {
  const d = String(t ?? "").replace(/\D/g, "");
  return d.length === 14
    ? `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}`
    : d;
};

/**
 * `POST /orders/:pedido/:industria/duplicar-rascunho` (D-CV-08). O pedido de origem não muda e nenhum pedido nasce: o
 * resultado é um RASCUNHO `duplicacao` do REP, com os itens do origem a preço do cliente novo. Item que o motor recusa
 * fica DE FORA do rascunho (e aparece na prévia com o motivo); os demais seguem.
 */
export async function duplicarParaRascunho(
  req: Request,
  chave: { pedido: string; industria: number | string },
  entrada: EntradaDaTroca,
): Promise<ResultadoDaDuplicacao> {
  const user = exigirTenantDeEscrita(req);
  const { pedido, industria } = validarChave(chave);
  const e = lerConfirmacao(entrada);
  if (e.confirmar && e.previaId === null) {
    throw new ErroPedido(
      "PREVIA_OBRIGATORIA",
      "Veja a diferença antes de confirmar a duplicação.",
      428,
    );
  }
  const lido = await emLeitura(req, async (cx) => {
    const escopo = await escopoDeCarteira(
      user.userId,
      user.role,
      cx as unknown as LeitorSql,
      opcoesDeEscopo(req),
    );
    await exigirPedidoVisivel(req, cx, escopo, user, pedido, industria, false);
    const cab = (await repo.lerCabecalho(cx, pedido, industria))!;
    const itens = await repo.lerItens(cx, pedido, industria);
    const origem: Origem = { cab, itens, industria };
    const situacao =
      (await repo.situacaoInicialDoUsuario(cx, user.userId)) ?? "P";
    const r = await reprecificarParaCliente(req, cx, user, escopo, {
      origem,
      clienteNovo: e.cliente,
      vendedorPedido: undefined,
      vendedorMotivo: undefined,
      situacao: situacao === "CC" ? "A" : situacao,
    });
    const previa = await montarPrevia(
      cx,
      "duplicar_para_rascunho",
      origem,
      e.cliente,
      r,
      Number.parseInt(cab.ped_vendedor!, 10),
      podeEscolherVendedor(user.role),
    );
    const cli = (
      await cx.query(
        `SELECT cli_cnpj AS cnpj, concat_ws(' / ', NULLIF(btrim(cli_cidade), ''), NULLIF(btrim(cli_uf), '')) AS cidade
           FROM clientes WHERE cli_codigo = $1`,
        [e.cliente],
      )
    ).rows[0] as { cnpj: string | null; cidade: string | null } | undefined;
    const ind = await repo.lerIndustria(cx, industria);
    return { r, previa, cli, nomeInd: ind?.nome ?? String(industria) };
  });
  // a duplicação NÃO traz o que o pedido tinha de bloqueio: o que o motor recusa só aparece na prévia
  const previa: PreviaDaTroca = { ...lido.previa, pode_gravar: true };
  if (!e.confirmar) return { confirmado: false, previa };
  if (previa.previa_id !== e.previaId) {
    throw new ErroPedido(
      "PREVIA_MUDOU",
      "O que seria criado mudou desde que você viu a diferença (preço ou tabela). Confira de novo.",
      409,
    );
  }
  const aceitos = lido.r.itens.filter((x) => x.pronto !== null);
  const d = lido.r.descontos;
  const conteudo = {
    v: 1,
    modo: "novo",
    reg: {
      id: "",
      situacao: "",
      industria: String(industria),
      industriaNome: lido.nomeInd,
      cliente: String(e.cliente),
      clienteNome: previa.cliente_depois.nome ?? String(e.cliente),
      clienteCnpj: cnpjMascarado(lido.cli?.cnpj),
      clienteCidade: lido.cli?.cidade ?? "",
      tabela: lido.r.tabela,
      condpag: lido.r.padroes.ped_condpag ?? "",
      tipofrete: lido.r.padroes.ped_tipofrete,
      oc: "",
      comprador: lido.r.padroes.ped_comprador ?? "",
      obs: "",
      data: "",
      pedindustria: "",
      transp: lido.r.transp ? String(lido.r.transp) : "",
      ...Object.fromEntries(
        COLUNAS_DESCONTO_CABECALHO.map((_c, i) => [
          `d${i + 1}`,
          percentualDoRascunho(d[i]),
        ]),
      ),
      add: "",
      especial: "",
    },
    itens: aceitos.map((x, n) => ({
      chave: `dup${n + 1}`,
      produto: x.pronto!.produto.codigo,
      nome: x.pronto!.produto.nome ?? undefined,
      quantidade: quantidadeDoRascunho(x.pronto!.calc.quantidade),
    })),
    removidos: [],
  };
  const rascunho = await salvarRascunho(req, {
    tipo: "novo",
    conteudo,
    idNovo: idDoRascunhoDaDuplicacao(user.userId, previa.previa_id),
    origem: "duplicacao",
  });
  return { confirmado: true, previa, rascunho };
}

/** Id do rascunho derivado da prévia confirmada: confirmar duas vezes a mesma prévia devolve o MESMO rascunho. */
function idDoRascunhoDaDuplicacao(userId: number, previaId: string): string {
  const h = createHash("sha256")
    .update(`dup-b2|${userId}|${previaId}`)
    .digest("hex");
  const variante = ((Number.parseInt(h[16]!, 16) & 0x3) | 0x8).toString(16);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-${variante}${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

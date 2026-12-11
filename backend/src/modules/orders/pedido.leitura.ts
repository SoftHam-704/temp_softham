/**
 * LEITURAS DO PEDIDO V2 (F7 do war game `war-games/pedido-insert-edit/`, SPEC-PEDIDO-v5 RN-07, RN-83, RN-50): a prévia que
 * NUNCA grava (`calcularPrevia`), os defaults do cabeçalho (`defaultsDoCliente`) e a leitura de UM pedido (`lerPedido`).
 *
 * Mesmas regras do serviço de escrita (motor único `shared/pedidoCalculo.ts`, escopo K1..K3 na MESMA conexão, 404 idêntico),
 * sem número, sem vendedor, sem evento. A prévia roda em transação `READ ONLY`: qualquer escrita acidental vira erro do
 * banco, não gravação. Lei VENDAS; produto sempre com código; PT-BR.
 */
import type { Request } from "express";
import { db } from "../../shared/db";
import { type Aviso, type ErroCalculo } from "../../shared/pedidoCalculo";
import {
  escopoDeCarteira,
  opcoesDeEscopo,
  type LeitorSql,
} from "../../shared/scope";
import {
  CHAVES_CRIACAO,
  COLUNAS_DESCONTO_CABECALHO,
  SITUACOES_GRAVAVEIS,
  canonico,
  chavesIgnoradas,
  dataDoPedido,
  inteiroDoCorpo,
  pedidoMinimoDaIndustria,
  proximoMultiplo,
} from "./pedido.regras";
import * as repo from "./pedido.repositorio";
import type { Cx } from "./pedido.repositorio";
import { totaisComResumo } from "./pedido.exibicao";
import { revisaoDoPedidoDoPortal } from "./pedido.ciclo";
import { infoDaConsolidacao } from "./pedido.consolidacaoInfo";
import {
  calcularNovo,
  carregarContextoDePreco,
  emTransacao,
  erroDeItens,
  exigirClienteEIndustria,
  exigirPedidoVisivel,
  exigirTenantDeLeituraV2,
  fecharEResponder,
  lerCabecalhoDoCorpo,
  podeEscolherVendedor,
  totaisDosItens,
  traduzirErroPg,
  validarChave,
  validarItem,
  vendedorDoPedido,
  type ItemPronto,
} from "./pedido.service";
import {
  ErroPedido,
  type PedidoEntrada,
  type PedidoGravado,
  type VendedorDoPedido,
} from "./pedido.tipos";

export interface PreviaPedido {
  itens: {
    indice: number;
    produto: string;
    nome: string | null;
    quantidade: string;
    puni: string;
    puniliq: string;
    totbruto: string;
    totliquido: string;
    ipi: string | null;
    st: string | null;
    valcomipi: string | null;
    valcomst: string | null;
    promocao: string | null;
    camada: string;
    motivo: string | null;
    /** F8c (aditivo): D1..D11 EFETIVOS do motor, texto da cascata e complemento (exibição; nada é recalculado na tela). */
    des: string[];
    descontos_texto: string;
    complemento: string | null;
  }[];
  totais: {
    bruto: string;
    liquido: string;
    com_ipi: string;
    ipi: string;
    desconto_pct: string;
  };
  avisos: (Aviso & { produto?: string })[];
  pedido_minimo: {
    minimo: string;
    total_liquido: string;
    falta: string;
    texto: string;
  } | null;
  ignorados: string[];
}

/** Quem pede a prévia/defaults: o `authMiddleware` já provou o tenant; aqui só o usuário (leitura segue a regra atual). */
export function usuarioDaRequisicao(req: Request): {
  userId: number;
  role: string | undefined;
} {
  if (!req.user?.userId) {
    throw new ErroPedido(
      "TENANT_NAO_AUTORIZADO",
      "Acesso não autorizado.",
      403,
    );
  }
  return { userId: req.user.userId, role: req.user.role };
}

/** Transação SOMENTE LEITURA (sem o pin de escrita): nada do que roda aqui pode gravar. */
export async function emLeitura<T>(
  req: Request,
  fn: (cx: Cx) => Promise<T>,
): Promise<T> {
  try {
    return await db(req).transaction(async (cx) => {
      await cx.query("SET TRANSACTION READ ONLY");
      return fn(cx);
    });
  } catch (e) {
    throw traduzirErroPg(e);
  }
}

/**
 * `POST /orders/calcular` (RN-83): o mesmo motor e as mesmas checagens K1/K2 da criação, SEM número, SEM vendedor, SEM
 * gravar. Diferenças da gravação (RN-92): múltiplo de embalagem vira AVISO; descontos de cabeçalho ausentes com padrão
 * cadastrado viram AVISO `DEFAULTS_NAO_INFORMADOS`; lista de itens vazia é aceita (totais zerados).
 */
export async function calcularPrevia(
  req: Request,
  entrada: PedidoEntrada,
): Promise<PreviaPedido> {
  const user = usuarioDaRequisicao(req);
  if (
    entrada === null ||
    typeof entrada !== "object" ||
    Array.isArray(entrada)
  ) {
    throw new ErroPedido("ENTRADA_INVALIDA", "O pedido está inválido.", 400);
  }
  const cab = lerCabecalhoDoCorpo(entrada);
  const ignorados = chavesIgnoradas(entrada, CHAVES_CRIACAO);
  for (const [valor, nome, msg] of [
    [cab.cliente, "ped_cliente", "informe o cliente."],
    [cab.industria, "ped_industria", "informe a indústria."],
    [cab.tabela, "ped_tabela", "informe a tabela de preços."],
  ] as const) {
    if (valor === undefined) {
      throw new ErroPedido(
        "ENTRADA_INVALIDA",
        `O campo ${nome} está inválido: ${msg}`,
        400,
        { campos: [{ campo: nome, mensagem: msg }] },
      );
    }
  }
  const cliente = cab.cliente!;
  const industria = cab.industria!;
  const tabela = cab.tabela!;
  if (!Array.isArray(entrada.itens ?? [])) {
    throw new ErroPedido(
      "ENTRADA_INVALIDA",
      "O campo itens está inválido: informe uma lista.",
      400,
    );
  }
  const validos = (entrada.itens ?? []).map((it, i) =>
    validarItem(it, i, "novo"),
  );
  for (const v of validos) ignorados.push(...v.ignorados);
  if (ignorados.length > 0) {
    console.warn(
      `⚠️ [pedido] calcular: campos do corpo ignorados (userId ${user.userId}): ${ignorados.join(", ")}`,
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
    const hoje = await repo.hojeNoBrasil(cx);
    dataDoPedido(cab.data, hoje); // data inválida = 400, como na gravação
    const dadosCliente = await repo.lerCliente(cx, cliente);
    if (!(await repo.tabelaExiste(cx, industria, tabela))) {
      throw new ErroPedido(
        "TABELA_INEXISTENTE",
        `A tabela ${tabela} não existe para a indústria ${ind.nomeIndustria}.`,
        422,
      );
    }
    let situacao = cab.situacao;
    if (situacao === undefined || situacao === "") {
      situacao = (await repo.situacaoInicialDoUsuario(cx, user.userId)) ?? "P";
    }
    if (situacao === "CC") situacao = "A";
    if (!(SITUACOES_GRAVAVEIS as readonly string[]).includes(situacao)) {
      throw new ErroPedido(
        "SITUACAO_INVALIDA",
        situacao === "L"
          ? "A situação L (faturado antigo) não pode ser escolhida; use F."
          : `Situação ${situacao} não existe.`,
        422,
      );
    }
    const avisos: PreviaPedido["avisos"] = [];
    const padrao = await repo.descontosPadraoDoCliente(cx, cliente, industria);
    const faltando = cab.descontos
      .map((d, i) =>
        d === undefined && (canonico(padrao[i]) ?? "0") !== "0" ? i + 1 : 0,
      )
      .filter((n) => n > 0);
    if (faltando.length > 0) {
      avisos.push({
        codigo: "DEFAULTS_NAO_INFORMADOS",
        mensagem: `O cliente tem descontos cadastrados (${faltando.map((n) => `D${n}`).join(", ")}) que não vieram no pedido; para gravar, informe-os (use a rota de defaults).`,
      });
    }
    const ctx = await carregarContextoDePreco(cx, {
      hoje,
      cliente,
      industria,
      tabela,
      situacao,
      suframaDoCadastro: dadosCliente?.suframa ?? null,
      usaMenorPreco: ind.usaMenorPreco,
      cabecalhoD: cab.descontos.map((d) => d ?? "0"),
    });
    const prontos: ItemPronto[] = [];
    const erros: { indice: number; produto: string; erro: ErroCalculo }[] = [];
    for (const v of validos) {
      // RN-92: o múltiplo é erro só na gravação; na prévia é aviso (o motor recebe o item como "forçado").
      const r = await calcularNovo(cx, ctx, industria, ind.nomeIndustria, {
        ...v,
        forcarMultiplo: true,
      });
      if (!r.ok) {
        erros.push({ indice: v.indice, produto: v.produto, erro: r.erro });
        continue;
      }
      if (!v.forcarMultiplo) {
        const prox = proximoMultiplo(
          r.item.calc.quantidade,
          r.item.produto.embalagem,
        );
        if (prox !== null) {
          r.item.avisos.push({
            codigo: "MULTIPLO_EMBALAGEM",
            mensagem: `Produto ${r.item.produto.codigo}: quantidade ${canonico(r.item.calc.quantidade)} não é múltiplo da embalagem (${r.item.produto.embalagem}); o próximo múltiplo é ${prox}. Confirme para gravar assim.`,
          });
        }
      }
      prontos.push(r.item);
    }
    if (erros.length > 0) throw erroDeItens(erros);
    const totais = totaisDosItens(prontos);
    for (const i of prontos) {
      for (const a of i.avisos)
        avisos.push({ ...a, produto: i.produto.codigo });
    }
    const oc = cab.textos.ped_oc;
    if (oc) {
      const outro = await repo.ocDuplicada(cx, cliente, industria, oc);
      if (outro) {
        avisos.push({
          codigo: "OC_DUPLICADA",
          mensagem: `A OC ${oc} já está no pedido ${outro} deste cliente nesta indústria.`,
        });
      }
    }
    const pm = pedidoMinimoDaIndustria(ind.pedidoMinimo, totais.liquido);
    const minimo: PreviaPedido["pedido_minimo"] = pm?.info ?? null;
    if (pm?.aviso) avisos.push({ codigo: "MINIMO_FALTA", mensagem: pm.aviso });
    return {
      itens: prontos.map((i) => ({
        indice: i.valido.indice,
        produto: i.produto.codigo,
        nome: i.produto.nome,
        quantidade: i.calc.quantidade,
        puni: i.calc.puni,
        puniliq: i.calc.puniliq,
        totbruto: i.calc.totbruto,
        totliquido: i.calc.totliquido,
        ipi: i.calc.ipi,
        st: i.calc.st,
        valcomipi: i.calc.valcomipi,
        valcomst: i.calc.valcomst,
        promocao: i.calc.promocao,
        camada: i.calc.camada,
        motivo: i.calc.motivo,
        des: i.calc.des,
        descontos_texto: i.calc.descontos_texto,
        complemento: i.valido.motor.complemento ?? null,
      })),
      totais: totaisComResumo({
        bruto: totais.bruto,
        liquido: totais.liquido,
        com_ipi: totais.comIpi,
      }),
      avisos,
      pedido_minimo: minimo,
      ignorados,
    };
  });
}

/**
 * VR-2: o vendedor que vale para o cliente (carteira, RN-45) com nome, e se o usuário pode atribuir outro. Nunca lança:
 * sem vendedor definível devolve `padrao: null` (a tela só mostra; quem decide é o servidor na gravação).
 */
export async function vendedorDoCliente(
  cx: Cx,
  user: { userId: number; role: string | undefined },
  cliente: number,
  gravado: number | null,
): Promise<VendedorDoPedido> {
  let padrao: number | null = null;
  try {
    const c = await repo.lerCliente(cx, cliente);
    padrao = (await vendedorDoPedido(cx, user.userId, c?.vendedor ?? null))
      .vendedor;
  } catch (e) {
    if (!(e instanceof ErroPedido)) throw e;
  }
  const nome = async (v: number | null): Promise<string | null> =>
    v === null || v <= 0 ? null : await repo.nomeDoVendedor(cx, v);
  return {
    codigo: gravado,
    nome: await nome(gravado),
    padrao,
    padrao_nome: await nome(padrao),
    pode_escolher: podeEscolherVendedor(user.role),
  };
}

/** `GET /orders/vendedores` (VR-2): quem a gerência pode escolher como vendedor do pedido. Quem não pode recebe lista vazia. */
export async function listarVendedoresAtribuiveis(req: Request): Promise<{
  pode_escolher: boolean;
  vendedores: { codigo: number; nome: string }[];
}> {
  const user = usuarioDaRequisicao(req);
  const pode = podeEscolherVendedor(user.role);
  if (!pode) return { pode_escolher: false, vendedores: [] };
  return emLeitura(req, async (cx) => ({
    pode_escolher: true,
    vendedores: await repo.vendedoresAtribuiveis(cx),
  }));
}

export interface DefaultsDoCabecalho {
  ped_tabela: string | null;
  ped_condpag: string | null;
  ped_tipofrete: "C" | "F";
  ped_transp: number | null;
  ped_obs: string | null;
  ped_comprador: string | null;
  ped_emailcomp: string | null;
  ped_cliind: string | null;
  /** D1..D9 (`ped_pri`..`ped_nov`) em texto decimal: padrão do cliente × indústria, senão da indústria. */
  descontos: Record<string, string>;
  /** VR-2 */
  vendedor: VendedorDoPedido;
}

const COLUNAS_D = COLUNAS_DESCONTO_CABECALHO;

/**
 * `GET /orders/defaults?cliente=&industria=` (RN-07): o que o SERVIDOR oferece para a tela preencher o cabeçalho. A tela
 * manda de volta como ENTRADA editável; o servidor não aplica default sozinho na gravação (leitura nº 17, I-7). Mesmos
 * descontos que a criação exige (`descontosPadraoDoCliente`). `cli_desc10`/`cli_desc11` NÃO são default de nada (D-13).
 */
export async function defaultsDoCliente(
  req: Request,
  clienteEntrada: unknown,
  industriaEntrada: unknown,
): Promise<DefaultsDoCabecalho> {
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
    const d = await repo.defaultsDoCabecalho(
      cx,
      cliente,
      industria,
      user.userId,
    );
    const padrao = await repo.descontosPadraoDoCliente(cx, cliente, industria);
    const descontos: Record<string, string> = {};
    COLUNAS_D.forEach((c, i) => {
      descontos[c] = padrao[i] ?? "0";
    });
    const vendedor = await vendedorDoCliente(cx, user, cliente, null);
    return { ...d, descontos, vendedor };
  });
}

/** `GET /orders/:pedido/:industria` (K3): um pedido completo para a tela abrir, com a versão para o `ETag`. */
export async function lerPedido(
  req: Request,
  chave: { pedido: string; industria: number | string },
): Promise<PedidoGravado> {
  const user = exigirTenantDeLeituraV2(req);
  const k = validarChave(chave);
  return emTransacao(req, async (cx) => {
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
      false,
    );
    const ind = await repo.lerIndustria(cx, k.industria);
    const gravado = await fecharEResponder(
      cx,
      k.pedido,
      k.industria,
      [],
      [],
      ind?.pedidoMinimo ?? null,
    );
    // F7.1: a tela de edição precisa do cabeçalho INTEIRO (pagamento, frete, OC, comprador, observação, D1..D9). Só leitura,
    // nenhuma regra de total/IPI tocada. ATENÇÃO: em READ COMMITTED cada comando tem o seu snapshot; uma edição que comite
    // entre `fecharEResponder` (versão/ETag) e esta leitura entrega o cabeçalho N+1 com o ETag N. Sem dano: o PUT seguinte
    // leva If-Match N e recebe 409 (a tela recarrega).
    const c = await repo.lerCabecalho(cx, k.pedido, k.industria);
    const descontos: Record<string, string | null> = {};
    for (const col of COLUNAS_D) descontos[col] = c?.[col] ?? null; // coluna vazia = null (não finge "0")
    // Revisão do REP (portal do lojista): texto do lojista, linhas fora e conferências do J — só no pedido nascido no portal.
    const portal = c
      ? await revisaoDoPedidoDoPortal(cx, c, gravado.avisos)
      : null;
    // D-31: mestre (incorpora origens) ou origem (`U`) de uma consolidação — texto e «pode desfazer» prontos do servidor.
    const consolidacao = await infoDaConsolidacao(
      cx,
      k.pedido,
      k.industria,
      gravado.ped_situacao,
      gravado.transmissao?.estado ?? "sem_registro",
    );
    return {
      ...gravado,
      ...(portal ? { portal } : {}),
      ...(consolidacao ? { consolidacao } : {}),
      cabecalho: {
        ped_condpag: c?.ped_condpag ?? null,
        ped_tipofrete: c?.ped_tipofrete ?? null,
        ped_oc: c?.ped_oc ?? null,
        ped_comprador: c?.ped_comprador ?? null,
        ped_emailcomp: c?.ped_emailcomp ?? null,
        ped_obs: c?.ped_obs ?? null,
        ped_pedindustria: c?.ped_pedindustria ?? null,
        ped_transp: c?.ped_transp ? Number.parseInt(c.ped_transp, 10) : null,
        ped_cliind: c?.ped_cliind ?? null,
        descontos,
        vendedor: await vendedorDoCliente(
          cx,
          user,
          Number.parseInt(c!.ped_cliente!, 10),
          c?.ped_vendedor ? Number.parseInt(c.ped_vendedor, 10) : null,
        ),
      },
    };
  });
}

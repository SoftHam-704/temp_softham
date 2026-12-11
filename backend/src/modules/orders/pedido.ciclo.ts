/**
 * CICLO DE VIDA DO PEDIDO (F6 do war game `war-games/pedido-insert-edit/`, SPEC-PEDIDO-v5 §3, §10 + errata da F6).
 *
 * Situações auditadas, transmitir, reabrir, duplicar, converter cotação, aceitar pedido do portal e excluir (lógico).
 * SEM rota pública (F7), SEM tela (F8). Mesmos contratos do núcleo da F5 (`pedido.service.ts`): UMA transação por
 * operação, escopo K1..K3 na MESMA conexão (404 idêntico), versão otimista (409 ANTES de 404/422 de regra), tenant só de
 * ensaio, nenhuma conta com dinheiro fora do motor (`shared/pedidoCalculo.ts`), lei VENDAS, produto sempre com código.
 *
 * ── A regra desta fase ────────────────────────────────────────────────────────────────────────────────────────────────
 *  TODA mudança de estado (situação, transmissão, reabertura) passa por `registrarMudancaDeEstado`: UM UPDATE de estado
 *  (`atualizarEstadoDoPedido`, que soma a versão e trava pela versão esperada) + UM evento em `pedido_evento` (de → para,
 *  quem, quando, efeitos no `diff`) na MESMA transação. Falhou o evento = a mudança não acontece (RN-32). Não existe
 *  outro caminho que escreva `ped_situacao` neste módulo (teste de arquitetura).
 *
 *  D-03: qualquer situação → qualquer outra; NADA é bloqueado por situação, faturamento ou transmissão. O que existe é
 *  AVISO (muda venda, nota lançada, transmitido-excluído, sem itens, data trocada) e registro.
 *  D-07: converter cotação → pedido e duplicar NÃO reprecificam (nenhum UPDATE de item; duplicar usa a regra de
 *  congelamento RN-71.2 do próprio motor, com a quantidade igual).
 *  D-31 (consolidação): a rotina mora em `pedido.consolidacao.ts` e passa por ESTA função única de estado. A origem
 *  consolidada (`U`, decisão D1 de 24/11) não é destino manual e não sai por aqui (só por «Desfazer consolidação»).
 */
import type { Request } from "express";
import {
  arredondar2,
  aplicarVariacaoCabecalho,
  calcularItemExistente,
  calcularPedido,
  clienteEhSuframa,
  congelarUnitario,
  type Aviso,
  type ErroCalculo,
  type LinhaGravada,
} from "../../shared/pedidoCalculo";
import {
  escopoDeCarteira,
  opcoesDeEscopo,
  type LeitorSql,
} from "../../shared/scope";
import { ehVenda } from "../../shared/situacaoPedido";
import {
  CANAIS_TRANSMISSAO,
  COLUNAS_DESCONTO_CABECALHO,
  SITUACOES_GRAVAVEIS,
  brlTexto,
  canonico,
  decimaisIguais,
  inteiroDoCorpo,
  normalizarDestino,
  normalizarIniciais,
  precoVigenteDaCamada,
  rotuloDaSituacao,
  validarFormaDoDestino,
  validarMotivo,
  validarTransmissao,
  listaPorExtenso,
} from "./pedido.regras";
import { SITUACAO_CONSOLIDADA } from "../../shared/situacaoPedido";
import * as repo from "./pedido.repositorio";
import type { Cx, Linha } from "./pedido.repositorio";
import { lerDadosDoDocumento } from "./documento/documento.leitor";
import { montarDocumento } from "./documento/documento.fotografia";
import {
  resolverFormato,
  type FormatoDocumento,
} from "./documento/documento.formato";
import {
  AVISO_SEM_ITENS,
  ORIGEM_DO_CANAL,
  comIdempotencia,
  conferirComMotor,
  divergencia,
  emTransacao,
  erroDeVersao,
  exigirClienteEIndustria,
  exigirPedidoVisivel,
  exigirTenantDeEscrita,
  executarComNumeracao,
  fecharEResponder,
  inserirCabecalhoNumerado,
  validarChave,
  validarChaveEVersao,
  vendedorDoPedido,
} from "./pedido.service";
import { CANAL_DO_PORTAL } from "./pedido.portal";
import {
  conferenciasDaCriacao,
  lerCriacaoDoPortal,
  semRepetir,
} from "./pedido.portalRevisao";
import {
  ErroPedido,
  type EntradaTransmissao,
  type OpcoesCiclo,
  type OpcoesDuplicar,
  type OrigemDoEvento,
  type PedidoGravado,
  type RevisaoDoPortal,
} from "./pedido.tipos";

/** Situação com que TODO pedido duplicado nasce (Hamilton, 05/11/2026): cotação — não conta como venda. */
export const SITUACAO_DO_DUPLICADO = "C";

/* ================================== tipos =================================== */

type Usuario = { userId: number; role: string | undefined };
type Chave = { pedido: string; industria: number | string };

/** Operação que originou a transição (vai ao `diff` do evento: o mesmo evento `situacao` serve a todas, D-07/D-32). */
type Operacao = "situacao" | "converter_cotacao" | "aceitar_portal" | "excluir";

/** Quem fez e como: o que todo evento de estado carrega. */
export interface Autor {
  userId: number;
  nome: string;
  venCodigo: number | null;
  origem: OrigemDoEvento;
}

/* =========================== a função ÚNICA de estado ======================== */

export interface MudancaDeEstado {
  pedido: string;
  industria: number;
  /** Cabeçalho lido (travado) antes da mudança: base da versão e do 409. */
  atual: Linha;
  versaoEsperada: number;
  tipo: "situacao" | "transmitido" | "reaberto" | "nota_fiscal";
  /** Só `situacao`. */
  situacaoDe?: string;
  situacaoPara?: string;
  /** Colunas escritas junto (RN-33): situação, data, `ped_pedindustria`, original, vendedor. */
  colunas: { coluna: string; valor: string | number | null }[];
  autor: Autor;
  motivo: string | null;
  diff: Record<string, unknown>;
  /** Só `transmitido`: o detalhe tipado (canal, destinatários, observação) — o hash é calculado aqui. */
  transmissao?: {
    canal: string;
    destinatarios: string[] | null;
    observacao: string | null;
    /** F10e-3: hash JÁ calculado (o do instantâneo do envio); sem ele, é recalculado aqui (como sempre foi). */
    hash?: string;
    /** F10e-3: o `pedido_envio` de onde a transmissão nasceu (grava `trn_envio_id`). */
    envioId?: string;
  };
}

/**
 * RN-32 / D-21: o ÚNICO ponto onde o estado do pedido muda. UM `UPDATE` (versão + colunas de estado, travado pela
 * versão esperada) e UM evento append-only, na transação do chamador. Erro em qualquer passo desfaz tudo (AC-32).
 * Transmissão: o detalhe e o hash do conteúdo gravam na mesma transação, pendurados no evento.
 */
export async function registrarMudancaDeEstado(
  cx: Cx,
  m: MudancaDeEstado,
): Promise<{ versaoNova: number; eventoId: number }> {
  const versaoNova = await repo.atualizarEstadoDoPedido(
    cx,
    m.pedido,
    m.industria,
    m.versaoEsperada,
    m.colunas,
  );
  if (versaoNova === null) {
    throw await erroDeVersao(cx, m.pedido, m.industria, m.atual);
  }
  const mudaVenda =
    m.tipo === "situacao" && ehVenda(m.situacaoDe) !== ehVenda(m.situacaoPara);
  const eventoId = await repo.inserirEvento(cx, {
    pedido: m.pedido,
    industria: m.industria,
    tipo: m.tipo,
    situacaoDe: m.tipo === "situacao" ? (m.situacaoDe ?? null) : null,
    situacaoPara: m.tipo === "situacao" ? (m.situacaoPara ?? null) : null,
    mudaVenda,
    versaoAntes: m.versaoEsperada,
    versaoDepois: versaoNova,
    userId: m.autor.userId,
    userNome: m.autor.nome,
    venCodigo: m.autor.venCodigo,
    origem: m.autor.origem,
    motivo: m.motivo,
    diff: m.diff,
  });
  if (m.transmissao) {
    const hash =
      m.transmissao.hash ??
      (await repo.hashDoConteudo(cx, m.pedido, m.industria));
    await repo.inserirTransmissao(cx, eventoId, { ...m.transmissao, hash });
  }
  return { versaoNova, eventoId };
}

/* ================================ prelúdio =================================== */

/**
 * K3 (existe, é do operador, indústria no escopo — com a extensão D-50), trava a linha do cabeçalho e confere a versão
 * ANTES de qualquer regra (RN-57 6b): quem tem versão velha recebe 409, nunca um 422 calculado sobre o estado novo.
 */
export async function abrirPedido(
  req: Request,
  cx: Cx,
  user: Usuario,
  pedido: string,
  industria: number,
  versaoEsperada: number,
): Promise<Linha> {
  const escopo = await escopoDeCarteira(
    user.userId,
    user.role,
    cx as unknown as LeitorSql,
    opcoesDeEscopo(req),
  );
  await exigirPedidoVisivel(req, cx, escopo, user, pedido, industria, true);
  const atual = (await repo.lerCabecalho(cx, pedido, industria))!;
  if (Number.parseInt(atual.ped_versao!, 10) !== versaoEsperada) {
    throw await erroDeVersao(cx, pedido, industria, atual);
  }
  return atual;
}

export async function autorDe(
  cx: Cx,
  user: Usuario,
  origem: OrigemDoEvento | undefined,
): Promise<Autor> {
  const usuario = await repo.lerUsuario(cx, user.userId);
  return {
    userId: user.userId,
    nome: usuario?.nome ?? "",
    venCodigo: await repo.vendedorDoUsuario(cx, user.userId),
    origem: origem ?? "janela",
  };
}

const dataBR = (iso: string): string =>
  `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

/* ================================ situação =================================== */

interface ParamsTransicao {
  operacao: Operacao;
  /** Destino já normalizado (`normalizarDestino`). */
  destino: unknown;
  /** Situações de origem aceitas (converter: C/A; portal: J). Vazio = qualquer (D-03). */
  exigeOrigem?: readonly string[];
  mensagemOrigem?: string;
  motivo: string | null;
  origem: OrigemDoEvento | undefined;
  /** Avisos extras da operação (ex.: `TABELA_MUDOU` na conversão), calculados sobre o pedido já travado. */
  avisosExtras?: (cx: Cx, atual: Linha) => Promise<Aviso[]>;
}

/**
 * `mudarSituacao` (RN-31): qualquer gravável → qualquer gravável, uma rota só. `de = para` responde o estado atual sem
 * evento. Efeitos colaterais (RN-33) vão no `diff` do evento. Converter, aceitar do portal e excluir são ESTA função com
 * pré-condições e nomes próprios — o evento é o mesmo `situacao` (decisão da F3, item 6).
 */
export async function mudarSituacao(
  req: Request,
  chave: Chave,
  versao: number | string | null | undefined,
  para: unknown,
  opcoes: OpcoesCiclo = {},
): Promise<PedidoGravado> {
  const user = exigirTenantDeEscrita(req);
  const k = validarChaveEVersao(chave, versao);
  validarFormaDoDestino(para); // 400 antes do K3 (RN-57 passo 4); o 422 de L/domínio fica depois da versão
  const motivo = validarMotivo(opcoes.motivo);
  return emTransacao(req, (cx) =>
    transitar(cx, req, user, k, {
      operacao: "situacao",
      destino: para,
      motivo,
      origem: opcoes.origem,
    }),
  );
}

/** Cotação (`C`/`A`) → pedido (`P`) SEM reprecificar (D-07): nenhum item é tocado; `ped_data` vira hoje (D-29). */
export async function converterCotacao(
  req: Request,
  chave: Chave,
  versao: number | string | null | undefined,
  opcoes: OpcoesCiclo = {},
): Promise<PedidoGravado> {
  const user = exigirTenantDeEscrita(req);
  const k = validarChaveEVersao(chave, versao);
  const motivo = validarMotivo(opcoes.motivo);
  return emTransacao(req, (cx) =>
    transitar(cx, req, user, k, {
      operacao: "converter_cotacao",
      destino: "P",
      exigeOrigem: ["C", "A"],
      mensagemOrigem:
        "Só uma cotação (C ou A) pode virar pedido. Para outra situação, use a mudança de situação.",
      motivo,
      origem: opcoes.origem,
      avisosExtras: (cx2, atual) =>
        avisosDePrecoDaTabela(
          cx2,
          atual.ped_pedido!,
          Number.parseInt(atual.ped_industria!, 10),
          atual.ped_tabela!,
          "desde a cotação",
          atual.ped_data!,
        ),
    }),
  );
}

/**
 * Pedido do portal (`J`) → pedido (`P`) pelo REP (D-14 (a)): é ele quem valida o que sai no nome dele. O vendedor é
 * derivado na mesma transação (D-09/D-50) quando o `J` veio com vendedor 0. O lojista continua `J → C` (fora daqui).
 */
export async function aceitarDoPortal(
  req: Request,
  chave: Chave,
  versao: number | string | null | undefined,
  opcoes: OpcoesCiclo = {},
): Promise<PedidoGravado> {
  const user = exigirTenantDeEscrita(req);
  const k = validarChaveEVersao(chave, versao);
  const motivo = validarMotivo(opcoes.motivo);
  return emTransacao(req, (cx) =>
    transitar(cx, req, user, k, {
      operacao: "aceitar_portal",
      destino: "P",
      exigeOrigem: ["J"],
      mensagemOrigem:
        "Só um pedido do portal (J) pode ser aceito por aqui. Para outra situação, use a mudança de situação.",
      motivo,
      origem: opcoes.origem,
      /* F4 (R-PL-11): o J envelhece e a tabela muda; o REP é avisado no aceite (o mesmo aviso da cotação). Só avisa.
         Revisão do REP (achado 7 da F6): no J nascido no portal, também o que o detalhe mostra (a MESMA função). */
      avisosExtras: conferenciasDoPedidoDoPortal,
    }),
  );
}

/**
 * O que o REP confere antes de aceitar um J: o preço da tabela de HOJE contra o gravado (`TABELA_MUDOU`/`TABELA_INATIVA`, para
 * todo J) e, no J nascido no portal (`v2_portal`), os avisos do cálculo quando ele nasceu, as linhas que ficaram fora e o
 * comprador em branco. UMA função: é o `avisosExtras` do aceite e é o que a leitura do pedido mostra no detalhe. Só avisa.
 */
export async function conferenciasDoPedidoDoPortal(
  cx: Cx,
  atual: Linha,
): Promise<Aviso[]> {
  return (await revisarJ(cx, atual)).conferencias;
}

async function revisarJ(
  cx: Cx,
  atual: Linha,
): Promise<{
  criacao: ReturnType<typeof lerCriacaoDoPortal>;
  conferencias: Aviso[];
}> {
  const pedido = atual.ped_pedido!;
  const industria = Number.parseInt(atual.ped_industria!, 10);
  const preco = await avisosDePrecoDaTabela(
    cx,
    pedido,
    industria,
    atual.ped_tabela!,
    "desde o pedido do portal",
    atual.ped_data!,
  );
  if (atual.ped_canal_criacao !== CANAL_DO_PORTAL) {
    return { criacao: null, conferencias: preco };
  }
  const criacao = lerCriacaoDoPortal(
    await repo.diffDaCriacaoPeloPortal(cx, pedido, industria),
  );
  return {
    criacao,
    conferencias: semRepetir([
      ...preco,
      ...(criacao ? conferenciasDaCriacao(criacao, atual.ped_comprador) : []),
    ]),
  };
}

/**
 * Leitura do pedido (`lerPedido`): o bloco do portal para o detalhe do REP. Fora do portal = `null`. As conferências só
 * enquanto o pedido está em J (depois do aceite a revisão acabou); `extras` = os avisos da própria leitura (pedido mínimo).
 */
export async function revisaoDoPedidoDoPortal(
  cx: Cx,
  atual: Linha,
  extras: readonly Aviso[],
): Promise<RevisaoDoPortal | null> {
  if (atual.ped_canal_criacao !== CANAL_DO_PORTAL) return null;
  const emJ = (atual.ped_situacao ?? "").trim() === "J";
  const r = emJ
    ? await revisarJ(cx, atual)
    : {
        criacao: lerCriacaoDoPortal(
          await repo.diffDaCriacaoPeloPortal(
            cx,
            atual.ped_pedido!,
            Number.parseInt(atual.ped_industria!, 10),
          ),
        ),
        conferencias: [],
      };
  return {
    texto: r.criacao?.texto ?? [],
    fora_do_pedido: r.criacao?.fora_do_pedido ?? [],
    conferencias: emJ ? semRepetir([...r.conferencias, ...extras]) : [],
  };
}

/**
 * Exclusão LÓGICA (D-32 (a), RN-37): transição para `E` com evento; NÃO existe `DELETE` de pedido. `E → outra` é
 * restaurar (pela mudança de situação). Excluir pedido transmitido é permitido e AVISA que a indústria já recebeu.
 */
export async function excluir(
  req: Request,
  chave: Chave,
  versao: number | string | null | undefined,
  opcoes: OpcoesCiclo = {},
): Promise<PedidoGravado> {
  const user = exigirTenantDeEscrita(req);
  const k = validarChaveEVersao(chave, versao);
  const motivo = validarMotivo(opcoes.motivo);
  return emTransacao(req, (cx) =>
    transitar(cx, req, user, k, {
      operacao: "excluir",
      destino: "E",
      motivo,
      origem: opcoes.origem,
    }),
  );
}

async function transitar(
  cx: Cx,
  req: Request,
  user: Usuario,
  k: { pedido: string; industria: number; versaoEsperada: number },
  p: ParamsTransicao,
): Promise<PedidoGravado> {
  const atual = await abrirPedido(
    req,
    cx,
    user,
    k.pedido,
    k.industria,
    k.versaoEsperada,
  );
  const destino = normalizarDestino(p.destino);
  const de = (atual.ped_situacao ?? "").trim();
  // D-31 (regra 6): a origem consolidada (`U`) só sai por «Desfazer consolidação», no mestre.
  if (de === SITUACAO_CONSOLIDADA) {
    const mestre = (await repo.consolidacaoInstalada(cx))
      ? await repo.mestreDaOrigem(cx, k.pedido, k.industria)
      : null;
    throw new ErroPedido(
      "PEDIDO_CONSOLIDADO",
      `Este pedido foi consolidado${mestre ? ` no pedido ${mestre}` : " em outro pedido"}. Para mudar a situação dele, use «Desfazer consolidação» no pedido${mestre ? ` ${mestre}` : " que o recebeu"}.`,
      422,
    );
  }
  if (!(SITUACOES_GRAVAVEIS as readonly string[]).includes(de) && de !== "L") {
    throw new ErroPedido(
      "SITUACAO_INVALIDA",
      `A situação atual do pedido (${de === "" ? "vazia" : de}) não existe; corrija o cadastro antes de mudá-la.`,
      422,
    );
  }
  if (p.exigeOrigem && !p.exigeOrigem.includes(de)) {
    throw new ErroPedido(
      "SITUACAO_INVALIDA",
      p.mensagemOrigem ??
        `A situação atual (${rotuloDaSituacao(de)}) não permite esta operação.`,
      422,
    );
  }
  const industriaInfo = await repo.lerIndustria(cx, k.industria);
  const avisos: PedidoGravado["avisos"] = [];

  // `de = para`: nada a gravar (RN-31) — sem UPDATE, sem versão, sem evento.
  if (de === destino) {
    return fecharEResponder(
      cx,
      k.pedido,
      k.industria,
      avisos,
      [],
      industriaInfo?.pedidoMinimo ?? null,
    );
  }

  const hoje = await repo.hojeNoBrasil(cx);
  const colunas: { coluna: string; valor: string | number | null }[] = [
    { coluna: "ped_situacao", valor: destino },
  ];
  const efeitos: Record<string, unknown> = {};

  // RN-33 (a)(b), D-29 (a): cotação virando pedido e qualquer → `A` trocam a data para HOJE (fuso BR).
  const trocaData =
    (destino === "P" && (de === "C" || de === "A")) ||
    (destino === "A" && de !== "A");
  if (trocaData && atual.ped_data !== hoje) {
    colunas.push({ coluna: "ped_data", valor: hoje });
    efeitos["data"] = { de: atual.ped_data, para: hoje };
    avisos.push({
      codigo: "DATA_ALTERADA",
      mensagem: `A data do pedido passou de ${dataBR(atual.ped_data!)} para hoje (${dataBR(hoje)}); isso pode mudar o mês em que a venda conta.`,
    });
  }

  // RN-34, D-46 (a): entrada em `P` com `ped_pedindustria` vazio numa indústria que numera. O serviço numera ANTES, na
  // mesma transação; com a trigger 088 presente ela encontra o campo preenchido e não numera de novo (F4: 088 × serviço).
  const extra = await repo.lerEstadoExtra(cx, k.pedido, k.industria);
  if (destino === "P" && (extra.pedIndustria ?? "").trim() === "") {
    const numero = await repo.numerarPedidoDaIndustria(cx, k.industria);
    if (numero !== null) {
      colunas.push({ coluna: "ped_pedindustria", valor: numero });
      efeitos["pedindustria"] = { de: extra.pedIndustria, para: numero };
    }
  }

  // RN-33 (d) [PROVISÓRIO — D-31]: entrada em `Q` guarda de onde veio.
  if (destino === "Q") {
    colunas.push({ coluna: "ped_situacao_original", valor: de });
    efeitos["situacao_original"] = { de: extra.situacaoOriginal, para: de };
  }

  // RN-33 (e), D-50, D-55 (a): vendedor 0 que SAI de `J`/`C`, ou que vira venda (`P`/`F`), passa a ter dono (D-09).
  if (atual.ped_vendedor === "0") {
    // I-3 (D-39): só quem ENTRA em venda ganha dono; P↔F preserva o vendedor gravado (venda histórica não muda de REP)
    const viraVenda = ehVenda(destino) && !ehVenda(de);
    if (viraVenda || de === "J" || de === "C") {
      const cliente = await repo.lerCliente(
        cx,
        Number.parseInt(atual.ped_cliente!, 10),
      );
      try {
        const vend = await vendedorDoPedido(
          cx,
          user.userId,
          cliente?.vendedor ?? null,
        );
        colunas.push({ coluna: "ped_vendedor", valor: vend.vendedor });
        efeitos["vendedor"] = {
          de: 0,
          para: vend.vendedor,
          origem: vend.origem,
        };
        avisos.push(...vend.avisos);
      } catch (e) {
        // Virar venda sem dono é o risco nº 4 do plano: recusa. Fora disso (ex.: J → X) mantém 0 e AVISA (D-03).
        if (viraVenda || !(e instanceof ErroPedido)) throw e;
        avisos.push({
          codigo: "VENDEDOR_NAO_DERIVADO",
          mensagem:
            "O cliente está sem vendedor no cadastro e seu usuário não está ligado a um vendedor; o pedido continua sem dono.",
        });
      }
    }
  }

  // ---- avisos (D-03: nada bloqueia; quem mexe em venda ou em nota fiscal é avisado)
  const venda = ehVenda(de) !== ehVenda(destino);
  if (venda) {
    avisos.push({
      codigo: "MUDA_VENDA",
      mensagem: ehVenda(destino)
        ? `Este pedido passa a contar como venda (era ${rotuloDaSituacao(de)}, agora ${rotuloDaSituacao(destino)}). Isso muda o faturamento e as metas do mês.`
        : `Este pedido deixa de contar como venda (era ${rotuloDaSituacao(de)}, agora ${rotuloDaSituacao(destino)}). Isso muda o faturamento e as metas do mês.`,
    });
  }
  const notas = await repo.contarNotasDoPedido(cx, k.pedido, k.industria);
  if (notas > 0) {
    avisos.push({
      codigo: "PEDIDO_COM_NOTA",
      mensagem: `Este pedido já tem ${notas} ${notas === 1 ? "nota fiscal lançada" : "notas fiscais lançadas"}; mudar a situação não altera as notas.`,
    });
  }
  // `X` tem o mesmo rótulo e o mesmo efeito na lista que `E` (F7, parecer I-1): o aviso vale para os dois.
  if (destino === "E" || destino === "X") {
    const tx = await repo.estadoTransmissao(cx, k.pedido, k.industria);
    if (tx.estado !== "sem_registro") {
      avisos.push({
        codigo: "PEDIDO_TRANSMITIDO_EXCLUIDO",
        mensagem:
          "A indústria já recebeu este pedido; avise-a do cancelamento.",
      });
    }
  }
  if (
    ["P", "F", "C", "A"].includes(destino) &&
    (await repo.contarItens(cx, k.pedido, k.industria)) === 0
  ) {
    avisos.push(AVISO_SEM_ITENS);
  }
  if (p.avisosExtras) avisos.push(...(await p.avisosExtras(cx, atual)));
  // D-31: o mestre carrega o valor das origens consolidadas; mudar a situação dele (D-03: nada bloqueia) leva o valor junto.
  if (await repo.consolidacaoInstalada(cx)) {
    const origens = await repo.origensDoMestre(cx, k.pedido, k.industria);
    if (origens.length > 0) {
      avisos.push({
        codigo: "MESTRE_DE_CONSOLIDACAO",
        mensagem: `Este pedido incorpora ${origens.length === 1 ? "o pedido" : "os pedidos"} ${listaPorExtenso(origens.map((o) => o.ped_pedido!))} (consolidação). ${origens.length === 1 ? "Ele continua" : "Eles continuam"} como «Consolidado em outro pedido», sem contar como venda; para ${origens.length === 1 ? "devolvê-lo" : "devolvê-los"} à fila, use «Desfazer consolidação».`,
      });
    }
  }

  const autor = await autorDe(cx, user, p.origem);
  await registrarMudancaDeEstado(cx, {
    pedido: k.pedido,
    industria: k.industria,
    atual,
    versaoEsperada: k.versaoEsperada,
    tipo: "situacao",
    situacaoDe: de,
    situacaoPara: destino,
    colunas,
    autor,
    motivo: p.motivo,
    diff: {
      operacao: p.operacao,
      situacao: { de, para: destino },
      efeitos,
      avisos: avisos.map((a) => a.codigo),
    },
  });
  return fecharEResponder(
    cx,
    k.pedido,
    k.industria,
    avisos,
    [],
    industriaInfo?.pedidoMinimo ?? null,
  );
}

/**
 * `TABELA_MUDOU` (R-19, RN-35): o preço gravado no item não é nenhum dos preços VIGENTES da tabela do pedido (bruto,
 * promoção, especial — também arredondados a 2 casas, D-27). O "hoje" citado é o da MESMA camada do item (M-5).
 * `TABELA_INATIVA` (I-2): o produto só tem linha INATIVA na tabela (a tabela foi desativada) — a diferença mais forte, e
 * a de cotação mais velha. Só AVISA; nada é recalculado (D-03/D-07). Sem nenhuma linha, ou com preços zerados, não há
 * com o que comparar e não avisa.
 */
async function avisosDePrecoDaTabela(
  cx: Cx,
  pedido: string,
  industria: number,
  tabela: string,
  desde: string,
  dataDoPedido: string,
): Promise<Aviso[]> {
  const avisos: Aviso[] = [];
  for (const l of await repo.precosDaTabelaDosItens(
    cx,
    pedido,
    industria,
    tabela,
  )) {
    if (!l.temLinha) {
      if (l.temLinhaInativa) {
        avisos.push({
          codigo: "TABELA_INATIVA",
          mensagem: `Produto ${l.produto}: não está mais na tabela ${tabela} vigente (a linha foi desativada); o preço é o gravado no pedido de ${dataBR(dataDoPedido)}.`,
        });
      }
      continue;
    }
    if (l.puni === null) continue;
    const vigentes = l.precos.filter(
      (x): x is string => x !== null && (canonico(x) ?? "0") !== "0",
    );
    if (vigentes.length === 0) continue;
    const confere = vigentes.some(
      (v) =>
        decimaisIguais(v, l.puni) || decimaisIguais(arredondar2(v), l.puni),
    );
    if (confere) continue;
    const hoje = precoVigenteDaCamada(l.camada, l.precos) ?? vigentes[0]!;
    avisos.push({
      codigo: "TABELA_MUDOU",
      mensagem: `Produto ${l.produto}: o preço da tabela mudou ${desde} (era ${brlTexto(l.puni)}, hoje ${brlTexto(arredondar2(hoje))}).`,
    });
  }
  return avisos;
}

/* ============================ transmitir e reabrir =========================== */

export const erroCanalReservado = (): ErroPedido =>
  new ErroPedido(
    "CANAL_RESERVADO",
    "«E-mail pelo sistema» só é registrado quando o sistema envia o e-mail. Para o que você mandou por fora, use «e-mail por fora».",
    422,
  );

/**
 * Transmitir (D-04, RN-102): o REP enviou o pedido à indústria e transferiu a responsabilidade. Grava o evento
 * `transmitido` + o detalhe (canal, destinatários, observação, hash do conteúdo) na mesma transação, e a versão sobe.
 * Pode ser feito em qualquer situação e de novo (RN-104): cada envio é um registro. Quem transmite pode não ser o
 * vendedor (a secretária): o registro guarda QUEM de fato foi.
 */
export async function transmitir(
  req: Request,
  chave: Chave,
  versao: number | string | null | undefined,
  entrada: EntradaTransmissao,
  opcoes: OpcoesCiclo = {},
): Promise<PedidoGravado> {
  const user = exigirTenantDeEscrita(req);
  const k = validarChaveEVersao(chave, versao);
  const t = validarTransmissao(entrada);
  const conferencia = conferenciaInformada(entrada.conferencia);
  const formato = conferencia === null ? null : resolverFormato(req.query); // 400 antes de abrir transação
  const motivo = validarMotivo(opcoes.motivo);
  return emTransacao(req, async (cx) => {
    const atual = await abrirPedido(
      req,
      cx,
      user,
      k.pedido,
      k.industria,
      k.versaoEsperada,
    );
    // F10e-3 (spec §4.2): «e-mail pelo sistema» só nasce quando o SISTEMA envia (`POST …/envios`); aqui o REP anota o que
    // saiu por fora (o canal «e-mail por fora» existe para isso). A regra vem DEPOIS do escopo/existência (abrirPedido): quem
    // não enxerga o pedido recebe o 404 idêntico, sem descobrir que o pedido existe. O banco recusa o contrário também.
    if (t.canal === "email_sistema") throw erroCanalReservado();
    const industriaInfo = await repo.lerIndustria(cx, k.industria);
    const avisos: PedidoGravado["avisos"] = [];
    if ((await repo.contarItens(cx, k.pedido, k.industria)) === 0) {
      avisos.push(AVISO_SEM_ITENS);
    }
    // R-ENV-12: o REP diz qual PDF mandou (rodapé «conferência»); se o conteúdo gravado já é outro, não se registra em silêncio.
    let conferenciaAtual: string | null = null;
    if (conferencia !== null && formato !== null) {
      conferenciaAtual = (
        await conferenciaDoPedido(cx, k.pedido, k.industria, formato.formato)
      ).conferencia;
      if (conferencia !== conferenciaAtual && t.observacao === null) {
        throw new ErroPedido(
          "CONFERENCIA_DIFERENTE",
          `O PDF que você enviou (conferência ${conferencia}) não é o conteúdo atual do pedido (${conferenciaAtual}). Gere o PDF de novo, ou registre assim mesmo explicando na observação.`,
          409,
        );
      }
    }
    const autor = await autorDe(cx, user, opcoes.origem);
    await registrarMudancaDeEstado(cx, {
      pedido: k.pedido,
      industria: k.industria,
      atual,
      versaoEsperada: k.versaoEsperada,
      tipo: "transmitido",
      colunas: [],
      autor,
      motivo,
      transmissao: t,
      diff: {
        canal: t.canal,
        destinatarios: t.destinatarios,
        observacao: t.observacao,
        versao_do_conteudo: k.versaoEsperada,
        situacao_no_envio: atual.ped_situacao,
        ...(conferencia !== null
          ? {
              conferencia_informada: conferencia,
              conferencia_atual: conferenciaAtual,
            }
          : {}),
      },
    });
    return fecharEResponder(
      cx,
      k.pedido,
      k.industria,
      avisos,
      [],
      industriaInfo?.pedidoMinimo ?? null,
    );
  });
}

/** `conferencia` opcional do corpo: 8 caracteres hexadecimais (maiúsculas ou minúsculas); outra forma = 400. */
function conferenciaInformada(v: unknown): string | null {
  if (v === undefined || v === null || v === "") return null;
  if (typeof v !== "string" || !/^[0-9a-fA-F]{8}$/.test(v.trim())) {
    throw new ErroPedido(
      "ENTRADA_INVALIDA",
      "O código de conferência deve ter 8 letras/dígitos (o do rodapé do PDF).",
      400,
    );
  }
  return v.trim().toUpperCase();
}

/**
 * Código de conferência do documento GRAVADO agora, na transação do chamador (mesma fonte do `GET …/documento`).
 * `fotografia` e `entrada` saem para quem precisa gravar o instantâneo (envio por e-mail/WhatsApp).
 */
export async function conferenciaDoPedido(
  cx: Cx,
  pedido: string,
  industria: number,
  formato: FormatoDocumento,
): Promise<{ conferencia: string }> {
  const dados = await lerDadosDoDocumento(cx, pedido, industria);
  return { conferencia: montarDocumento(dados, formato).conferencia };
}

/**
 * Reabrir (D-20 (c), RN-103): um clique, sempre permitido a quem pode modificar o pedido. Grava o evento `reaberto` (a
 * "marca de retransmissão" é este evento ser o último: o estado é derivado dele) e libera a edição. Sem registro de
 * envio → 422 (não há o que reabrir); já reaberto → 200 sem evento novo.
 */
export async function reabrir(
  req: Request,
  chave: Chave,
  versao: number | string | null | undefined,
  opcoes: OpcoesCiclo = {},
): Promise<PedidoGravado> {
  const user = exigirTenantDeEscrita(req);
  const k = validarChaveEVersao(chave, versao);
  const motivo = validarMotivo(opcoes.motivo);
  return emTransacao(req, async (cx) => {
    const atual = await abrirPedido(
      req,
      cx,
      user,
      k.pedido,
      k.industria,
      k.versaoEsperada,
    );
    const industriaInfo = await repo.lerIndustria(cx, k.industria);
    const tx = await repo.estadoTransmissao(cx, k.pedido, k.industria);
    if (tx.estado === "sem_registro") {
      throw new ErroPedido(
        "PEDIDO_NAO_TRANSMITIDO",
        "Este pedido não tem registro de envio; não há o que reabrir.",
        422,
      );
    }
    if (tx.estado === "reaberto_precisa_retransmitir") {
      return fecharEResponder(
        cx,
        k.pedido,
        k.industria,
        [],
        [],
        industriaInfo?.pedidoMinimo ?? null,
      );
    }
    const autor = await autorDe(cx, user, opcoes.origem);
    await registrarMudancaDeEstado(cx, {
      pedido: k.pedido,
      industria: k.industria,
      atual,
      versaoEsperada: k.versaoEsperada,
      tipo: "reaberto",
      colunas: [],
      autor,
      motivo,
      diff: {
        transmitido_em: tx.ultima?.em ?? null,
        canal: tx.ultima?.canal ?? null,
        transmitido_por: tx.ultima?.por ?? null,
      },
    });
    return fecharEResponder(
      cx,
      k.pedido,
      k.industria,
      [],
      [],
      industriaInfo?.pedidoMinimo ?? null,
    );
  });
}

/* ================================== duplicar ================================= */

/** Texto do que o pedido novo NÃO herda (vai ao `diff` do evento `criado`). */
const NAO_COPIADO = [
  "ped_oc",
  "ped_comprador",
  "ped_emailcomp",
  "ped_pedindustria",
  "ped_consolidado_id",
  "ped_situacao_original",
  "ped_enviado",
  "ped_dataenvio",
  "transmissao",
  "faturamento (ite_qtdfat, ite_faturado, ite_numpedcli)",
  "datas (pedido e itens = hoje)",
] as const;

const tipoDe = (l: Linha, k: string): boolean => l[k] === "true";
const nonZero = (t: string | null | undefined): boolean =>
  (canonico(t) ?? "0") !== "0";

export interface ErroDeCopia {
  indice: number;
  produto: string;
  erro: ErroCalculo;
}

/**
 * A CÓPIA de itens gravados (RN-64, D-07): a regra de congelamento do motor (RN-71.2) com a MESMA quantidade devolve o
 * unitário e o total da origem; descontos D1–D11, camada, motivo, promoção e IPI/ST vão como estão (NULL continua NULL).
 * Nenhuma conta de dinheiro aqui. Serve ao «Duplicar» e à CONSOLIDAÇÃO (D-31, regra 3: item copiado INTEIRO — o V1 copiava
 * só até D5 + IPI/ST e perdia D6–D11, a promoção e a camada). `seqInicial` = a sequência da primeira cópia no destino.
 */
export function copiasDosItens(
  origens: readonly Linha[],
  industria: number,
  rotuloDaOrigem: string,
  seqInicial: number,
): { copias: repo.ItemParaGravar[]; erros: ErroDeCopia[] } {
  const erros: ErroDeCopia[] = [];
  const copias: repo.ItemParaGravar[] = [];
  origens.forEach((l, indice) => {
    if (l.proid === null) {
      erros.push({
        indice,
        produto: l.ite_produto!,
        erro: {
          codigo: "ITEM_SEM_PRODUTO",
          mensagem: `Produto ${l.ite_produto}: item antigo sem cadastro de produto; não dá para copiar.`,
          http: 422,
        },
      });
      return;
    }
    const gravado: LinhaGravada = {
      quantidade: l.quant!,
      puni: l.puni,
      puniliq: l.puniliq,
      totbruto: l.totbruto,
      totliquido: l.totliquido,
      des: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((n) => l[`d${n}`]),
      ipi: l.ipi,
      st: l.st,
      valcomipi: l.valcomipi,
      valcomst: l.valcomst,
      promocao: (l.ite_promocao as "S" | "N" | null) ?? null,
      desc_promo_cliente: l.desc_promo,
      forcado: tipoDe(l, "forcado"),
    };
    const r = calcularItemExistente(
      { quantidade: l.quant! },
      { produto: l.ite_produto!, gravado },
    );
    const unitario = congelarUnitario(gravado);
    if (!r.ok || !r.valor.escreve || unitario === null) {
      erros.push({
        indice,
        produto: l.ite_produto!,
        erro: r.ok
          ? {
              codigo: "ITEM_LEGADO_PRECO_FIXO",
              mensagem: `Produto ${l.ite_produto}: não dá para copiar o preço deste item antigo.`,
              http: 422,
            }
          : r.erro,
      });
      return;
    }
    const e = r.valor.escreve;
    copias.push({
      pedido: "",
      industria,
      proId: Number.parseInt(l.proid!, 10),
      produto: l.ite_produto!,
      complemento: l.ite_embuch,
      nome: l.ite_nomeprod,
      grupo: l.grupo === null ? null : Number.parseInt(l.grupo!, 10),
      codigoNormalizado: l.cod_norm,
      seq: seqInicial + indice,
      quantidade: e.quantidade,
      puni: l.puni,
      puniliq: unitario,
      des: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((n) => l[`d${n}`] ?? null), // NULL continua NULL (RN-64, M-3)
      descontosTexto: l.ite_descontos ?? "",
      totbruto: e.totbruto,
      totliquido: e.totliquido,
      ipi: l.ipi,
      st: l.st,
      valcomipi: e.valcomipi,
      valcomst: e.valcomst,
      promocao:
        l.ite_promocao === "S" || l.ite_promocao === "N"
          ? l.ite_promocao
          : null,
      camada: l.ite_camada_preco ?? "L",
      motivo:
        rotuloDaOrigem + (l.ite_motivo_preco ? ` — ${l.ite_motivo_preco}` : ""),
      descPromoCliente: l.desc_promo,
      editadoMao: tipoDe(l, "editado_mao"),
      forcadoDescontos: tipoDe(l, "forcado"),
      forcadoMultiplo: tipoDe(l, "forcado_multiplo"),
    });
  });
  return { copias, erros };
}

/**
 * Duplicar (D-07, RN-64, V1 `OC:1100-1222`): cria um pedido NOVO com os preços do original, SEM reprecificar. A mesma
 * regra do congelamento (RN-71.2) do motor, com a quantidade igual, devolve o unitário e o total da origem; descontos,
 * camada, motivo e promoção são copiados como estão. NÃO copia OC, comprador, e-mail, número na indústria, vínculo de
 * consolidação, transmissão, faturamento nem datas. Numera pelo MESMO caminho da F5 (sequence única, DO NOTHING,
 * teto de 3) e DEVOLVE o pedido novo (a janela "abre o novo"). Cliente diferente: reaplica K1/K4 (escopo e vendedor);
 * os preços continuam os copiados e o aviso diz que a política do novo cliente não foi reaplicada.
 *
 * [LEITURA DA F6 — errata] A RN-64 desenha um RASCUNHO sem número; a missão da F6 manda gerar o número e abrir o novo.
 * Esta função grava o pedido (como o V1 e como a missão); o rascunho de cópia fica para a F7/F8 se o Hamilton preferir.
 */
export async function duplicar(
  req: Request,
  chave: Chave,
  opcoes: OpcoesDuplicar = {},
): Promise<PedidoGravado> {
  const user = exigirTenantDeEscrita(req);
  const k = validarChave(chave);
  const clienteNovo =
    opcoes.ped_cliente === undefined
      ? undefined
      : inteiroDoCorpo(opcoes.ped_cliente, "ped_cliente");
  const sorteios = { n: 0 };
  return executarComNumeracao(req, sorteios, (cx0) =>
    comIdempotencia(cx0, user.userId, opcoes.idempotencia, 201, () =>
      (async (cx: Cx): Promise<PedidoGravado> => {
        // ---- escopo: o pedido de origem (K3, travado: leitura consistente de cabeçalho e itens) e o cliente de destino (K1/K2)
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
          true,
        );
        const orig = (await repo.lerCabecalho(cx, k.pedido, k.industria))!;
        const cliente = clienteNovo ?? Number.parseInt(orig.ped_cliente!, 10);
        const trocouCliente =
          cliente !== Number.parseInt(orig.ped_cliente!, 10);
        const ind = await exigirClienteEIndustria(
          req,
          cx,
          escopo,
          user,
          cliente,
          k.industria,
        );
        const origens = await repo.lerItensParaCopia(cx, k.pedido, k.industria);
        // [HAMILTON, 10ª leva, item 1] origem sem itens NÃO bloqueia (antes: 422 `SEM_ITENS`): o duplicado nasce vazio, com aviso.
        const semItens = origens.length === 0;

        const hoje = await repo.hojeNoBrasil(cx);
        const dadosCliente = await repo.lerCliente(cx, cliente);
        const usuario = await repo.lerUsuario(cx, user.userId);
        const iniciais = normalizarIniciais(usuario?.iniciais);
        if (iniciais === null) {
          throw new ErroPedido(
            "SEM_INICIAIS",
            "Cadastre suas iniciais em Usuários para numerar pedidos.",
            422,
          );
        }
        const vend = await vendedorDoPedido(
          cx,
          user.userId,
          dadosCliente?.vendedor ?? null,
        );
        // [HAMILTON, 05/11/2026, 9ª leva, item 3] todo pedido duplicado/clonado entra SEMPRE como cotação (`C`): não conta como
        // venda até virar `P` (D-03). Substitui "a inicial do usuário" da leitura 28 da errata da F6. Criar pedido novo segue
        // `par_iniciapedido`.
        const situacao = SITUACAO_DO_DUPLICADO;

        // ---- itens: a regra de congelamento do motor com a MESMA quantidade (nenhuma conta de dinheiro aqui)
        const suframa = clienteEhSuframa(dadosCliente?.suframa ?? null);
        // I-1: a trigger SUFRAMA zera IPI/ST nos itens do cliente SUFRAMA. Copiar entre condições diferentes (nos DOIS
        // sentidos, inclusive o próprio cliente que ganhou ou perdeu a inscrição) deixaria imposto errado em silêncio.
        const daOrigem = await repo.lerCliente(
          cx,
          Number.parseInt(orig.ped_cliente!, 10),
        );
        if (clienteEhSuframa(daOrigem?.suframa ?? null) !== suframa) {
          throw new ErroPedido(
            "NAO_IMPLEMENTADO_F6",
            suframa
              ? "Duplicar para um cliente SUFRAMA um pedido de cliente que não é SUFRAMA ainda não está disponível (o IPI/ST precisaria ser zerado)."
              : "Duplicar um pedido de cliente SUFRAMA para quem não é SUFRAMA ainda não está disponível (o IPI/ST precisaria ser recalculado).",
            422,
          );
        }
        const { copias, erros } = copiasDosItens(
          origens,
          k.industria,
          `Copiado do pedido ${k.pedido}`,
          1,
        );
        if (erros.length > 0) {
          const p = erros[0]!;
          throw new ErroPedido(p.erro.codigo, p.erro.mensagem, p.erro.http, {
            itens: erros.map((x) => ({
              indice: x.indice,
              produto: x.produto,
              codigo: x.erro.codigo,
              mensagem: x.erro.mensagem,
            })),
          });
        }
        // Cliente SUFRAMA zera IPI/ST por trigger; copiar imposto para ele pede recálculo (E5), que é da F7/F9.
        // Os dois SUFRAMA: os itens da origem já têm a "assinatura" que a trigger grava (IPI 0, ST 0, com IPI = com ST =
        // líquido) e a cópia sai igual; só item que NÃO tem essa assinatura (histórico) pede o recálculo.
        const assinaturaSuframa = (c: repo.ItemParaGravar): boolean =>
          !nonZero(c.ipi) &&
          !nonZero(c.st) &&
          decimaisIguais(c.valcomipi, c.totliquido) &&
          decimaisIguais(c.valcomst, c.totliquido);
        if (suframa && copias.some((c) => !assinaturaSuframa(c))) {
          throw new ErroPedido(
            "NAO_IMPLEMENTADO_F6",
            "Duplicar para um cliente SUFRAMA um pedido cujos itens ainda têm IPI/ST ainda não está disponível.",
            422,
          );
        }
        const t = calcularPedido(
          copias.map((c) => ({
            totbruto: c.totbruto,
            totliquido: c.totliquido,
          })),
        );
        const totais = {
          bruto: t.totbruto,
          liquido: t.totliq,
          comIpi:
            aplicarVariacaoCabecalho(
              "0",
              copias.map((c) => c.valcomipi),
            ) ?? "0.00",
        };

        // ---- cabeçalho com NÚMERO NOVO pelo caminho da F5; o que o pedido novo não herda fica de fora
        const transportadora = trocouCliente
          ? (await repo.lerClienteNaIndustria(cx, cliente, k.industria))
              .transportadora
          : Number.parseInt(orig.ped_transp!, 10);
        const descontos = COLUNAS_DESCONTO_CABECALHO.map(
          (c) => orig[c] ?? "0",
        ) as string[];
        const { pedido } = await inserirCabecalhoNumerado(
          cx,
          sorteios,
          iniciais,
          {
            tabela: orig.ped_tabela!,
            data: hoje,
            industria: k.industria,
            cliente,
            transp: transportadora ?? 0,
            vendedor: vend.vendedor,
            cliind: trocouCliente ? null : orig.ped_cliind,
            situacao,
            descontos,
            condpag: orig.ped_condpag,
            tipofrete: orig.ped_tipofrete,
            totliq: totais.liquido,
            totbruto: totais.bruto,
            totalipi: totais.comIpi,
            comprador: null,
            emailcomp: null,
            obs: orig.ped_obs,
            oc: null,
            pedindustria: null,
            canal: "v2_duplicacao",
          },
        );

        const lanctos: number[] = [];
        for (const c of copias) {
          const depois = await repo.inserirItem(cx, { ...c, pedido });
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
              `${pedido} produto ${c.produto}: ${dif.join("; ")}`,
            );
          }
          lanctos.push(depois.lancto);
        }

        const avisos: PedidoGravado["avisos"] = [
          ...vend.avisos,
          {
            codigo: "DUPLICADO_SEM_REPRECIFICAR",
            mensagem: `Os preços foram copiados do pedido ${k.pedido}, sem recalcular. Confira a tabela antes de enviar.`,
          },
        ];
        if (semItens) avisos.push(AVISO_SEM_ITENS);
        if (trocouCliente) {
          avisos.push({
            codigo: "POLITICA_DO_CLIENTE_NAO_REAPLICADA",
            mensagem:
              "Pedido duplicado para outro cliente: os descontos e preços do pedido original foram mantidos; a política do novo cliente não foi reaplicada.",
          });
        }
        avisos.push(
          ...(await avisosDePrecoDaTabela(
            cx,
            pedido,
            k.industria,
            orig.ped_tabela!,
            "desde o pedido original",
            orig.ped_data!,
          )),
        );
        await repo.inserirEvento(cx, {
          pedido,
          industria: k.industria,
          tipo: "criado",
          situacaoPara: situacao,
          mudaVenda: ehVenda(situacao),
          versaoAntes: null,
          versaoDepois: 1,
          userId: user.userId,
          userNome: usuario?.nome ?? "",
          venCodigo: vend.vendedor,
          origem: opcoes.origem ?? ORIGEM_DO_CANAL["v2_duplicacao"],
          diff: {
            operacao: "duplicar",
            copia_de: {
              pedido: k.pedido,
              industria: k.industria,
              versao: Number.parseInt(orig.ped_versao!, 10),
              cliente_trocado: trocouCliente,
            },
            cabecalho: {
              ped_cliente: cliente,
              ped_tabela: orig.ped_tabela,
              ped_data: hoje,
              ped_situacao: situacao,
              descontos,
              vendedor: { valor: vend.vendedor },
            },
            itens: copias.map((c, i) => ({
              ite_lancto: lanctos[i],
              produto: c.produto,
              quantidade: c.quantidade,
              puni: c.puni,
              puniliq: c.puniliq,
              totliquido: c.totliquido,
              camada: c.camada,
            })),
            totais,
            nao_copiado: NAO_COPIADO,
            avisos: avisos.map((a) => a.codigo),
          },
        });
        return fecharEResponder(
          cx,
          pedido,
          k.industria,
          avisos,
          [],
          ind.pedidoMinimo,
        );
      })(cx0),
    ),
  );
}

/** Reexport para os testes: a lista fechada de canais vive em `pedido.regras.ts`. */
export { CANAIS_TRANSMISSAO };

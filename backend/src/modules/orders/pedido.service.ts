/**
 * SERVIÇO DE PEDIDO — NÚCLEO DE DINHEIRO (F5 do war game `war-games/pedido-insert-edit/`, SPEC-PEDIDO-v5 + errata da F2a).
 *
 * Cria e edita pedido em UMA transação, com o motor da F2 (`shared/pedidoCalculo.ts`), derivando no SERVIDOR tudo que é
 * de dinheiro e de dono. SEM rota pública (F7), SEM tela (F8), SEM transições de situação/transmissão (F6). Os testes
 * chamam este serviço direto, no schema de ensaio (`softhamdev_ensaio`).
 *
 * ── Os contratos que vieram medidos da F4/F4b e valem aqui ────────────────────────────────────────────────────────
 *  1. UMA transação (`db(req).transaction`); cabeçalho ANTES dos itens (a trigger SUFRAMA precisa achá-lo); `ped_versao`
 *     nasce 1; UM `UPDATE` de cabeçalho por gravação (a trigger de itens da rev. 3 da ponte não soma de novo).
 *  2. O motor calcula a SUFRAMA; antes do COMMIT roda `SET CONSTRAINTS ALL IMMEDIATE` (o pgpool derruba a sessão com
 *     XX000 quando a conferência diferida recusa o COMMIT).
 *  3. `SET LOCAL lock_timeout` curto + retry LIMITADO só para número; sequence atrás do máximo = aborta (R-02).
 *  4. `INSERT … ON CONFLICT (ped_pedido) WHERE <padrão> DO NOTHING` e novo `nextval` quando volta 0 linhas.
 *  5. Iniciais, número, `ped_origem='WEB'`, canal e versão NUNCA vêm do corpo (ignorados e registrados). Vendedor: o da
 *     carteira; SÓ master/gerência atribui outro, com motivo, vendedor ativo e evento (VR-2, `resolverExcecaoDeVendedor`).
 *  6. Escopo (cliente na carteira, indústria D-15, autoria) SEMPRE na MESMA conexão da transação; fora = 404 idêntico.
 *  7. Edição: `UPDATE … WHERE ped_versao = $v` (0 linhas = 409), "em branco preserva", itens por DIFERENÇA, item NÃO tocado
 *     não é recalculado (D-08/D-47), total só muda por variação dos itens tocados (D-38 revista, RN-72).
 *  8. `pedido_evento` 'criado'/'editado' com diff, quem e quando, na mesma transação.
 *  9. Escrita só no tenant de ensaio (R-08 + decisão do Hamilton de 05/11: o V2 NUNCA grava no clone sincronizado).
 *
 * Lei VENDAS: nenhuma mensagem fala em "comissão". Produto sempre com CÓDIGO. Erros em PT-BR, catálogo RN-91.
 */
import { schemaAtual } from "../../config/tenant";
import { createHash } from "crypto";
import type { Request } from "express";
import { erroDeConexao } from "../../config/db";
import { clienteNaCarteira, pedidoAutoriaClause } from "../../shared/carteira";
import { db } from "../../shared/db";
import {
  aplicarVariacaoCabecalho,
  calcularItemExistente,
  calcularItemNovo,
  calcularPedido,
  clienteEhSuframa,
  variacaoDeRemocao,
  type Aviso,
  type EntradaItem,
  type ErroCalculo,
  type ItemCalculado,
  type LinhaGravada,
  type PoliticaPreco,
} from "../../shared/pedidoCalculo";
import {
  ADMIN_ROLES,
  carteiraPorVendedorAtiva,
  escopoDeCarteira,
  opcoesDeEscopo,
  temAcessoIndustria,
  type EscopoCarteira,
  type LeitorSql,
} from "../../shared/scope";
import { ehVenda } from "../../shared/situacaoPedido";
import {
  CHAVES_CRIACAO,
  CHAVES_EDICAO,
  COLUNAS_DESCONTO_CABECALHO,
  COLUNAS_LIMPAVEIS,
  ROTULO_CANAL,
  SITUACOES_GRAVAVEIS,
  SITUACOES_PRECO_ZERO,
  canonico,
  pedidoMinimoDaIndustria,
  chavesIgnoradas,
  dataDoPedido,
  decidirExcecaoDeVendedor,
  decimaisIguais,
  exigirProfundidade,
  idDeRascunhoValido,
  inteiroDoCorpo,
  montarNumeroPedido,
  motivoDoVendedor,
  normalizarIniciais,
  percentualDeCabecalho,
  proximoMultiplo,
  textoDecimal,
  textoDoCabecalho,
  tipoFrete,
} from "./pedido.regras";
import * as repo from "./pedido.repositorio";
import { totaisComResumo } from "./pedido.exibicao";
import type { Cx, Linha, ProdutoComPreco } from "./pedido.repositorio";
import {
  ErroPedido,
  type CanalCriacao,
  type Idempotencia,
  type ItemEntrada,
  type ItemGravado,
  type OpcoesCriacao,
  type OpcoesEdicao,
  type PedidoEntrada,
  type PedidoGravado,
  type PedidoPatch,
  type Rascunho,
  type RascunhoEntrada,
  type RascunhoResumo,
  type TransmissaoDoPedido,
} from "./pedido.tipos";
import { montarSet } from "../../shared/upsertParcial";
import {
  exigirEscritaLigada,
  tenantPodeEscrever,
} from "./pedido.interruptores";

/* ================================ constantes ================================ */

/** Aviso de pedido sem produto (RN-92, errata da F6 nº 31): criar, editar removendo tudo, duplicar origem vazia e transições. */
export const AVISO_SEM_ITENS: { codigo: string; mensagem: string } = {
  codigo: "PEDIDO_SEM_ITENS",
  mensagem: "Este pedido não tem nenhum produto.",
};

/** `lock_timeout` da transação de gravação (F4b §3: a espera por número em voo não tem teto sem isto). */
export const LOCK_TIMEOUT_GRAVACAO = "5s";

/** No MÁXIMO 3 números sorteados por gravação (RN-85). Esgotou = 503 e nada gravado; NÃO se aumenta (R-02). */
export const MAX_TENTATIVAS_NUMERO = 3;

export const ORIGEM_DO_CANAL: Record<
  CanalCriacao,
  "janela" | "importacao" | "iris"
> = {
  v2_janela: "janela",
  v2_duplicacao: "janela",
  v2_importacao: "importacao",
  v2_iris: "iris",
};

/** Tamanho máximo do conteúdo de um rascunho (bytes de JSON): trava abuso, não trabalho legítimo. */
const LIMITE_RASCUNHO = 1_000_000;

/** Schemas cuja numeração já foi conferida neste processo (RN-84: "antes da primeira escrita"). */
const numeracaoConferida = new Set<string>();
/** Só para teste: esquece a conferência de numeração (força nova checagem). */
export function esquecerConferenciaDeNumeracao(): void {
  numeracaoConferida.clear();
}

/* ================================== guardas ================================= */

/**
 * R-08 (contrato 9; VR-4): o interruptor de escrita tem de estar LIGADO, o token precisa ser do tenant do pool E esse
 * tenant precisa estar na lista `PEDIDO_TENANTS_ESCRITA` (`pedido.interruptores.ts`, a única fonte). Falha FECHADA em
 * todos os caminhos. Substituirá `requireLabTenant` só quando existir tenant por requisição.
 */
export function exigirTenantDeEscrita(
  req: Request,
  schemaDoPool: string = schemaAtual(),
): { userId: number; role: string | undefined } {
  exigirEscritaLigada();
  return exigirTenantDeLeituraV2(req, schemaDoPool);
}

/**
 * LEITURA dos pedidos V2 (detalhe, documento/PDF, resumo e preparo do envio, histórico de envios): token = pool e pool na
 * lista, mas SEM o interruptor de escrita. Depois de um retorno (escrita desligada) o REP ainda vê e reimprime o pedido de
 * ontem. Só pode ser usada por caminho que NÃO grava (teste de arquitetura da VR-4).
 */
export function exigirTenantDeLeituraV2(
  req: Request,
  schemaDoPool: string = schemaAtual(),
): { userId: number; role: string | undefined } {
  const doToken = req.user?.schema;
  if (
    !req.user?.userId ||
    !doToken ||
    doToken !== schemaDoPool ||
    !tenantPodeEscrever(schemaDoPool)
  ) {
    throw new ErroPedido(
      "TENANT_NAO_AUTORIZADO",
      "Gravação de pedido não liberada para este ambiente enquanto o RepOne V2 não resolve o tenant por requisição.",
      403,
    );
  }
  return { userId: req.user.userId, role: req.user.role };
}

/**
 * M-11 (defesa a mais do R-08): além do NOME do schema do token, a CONEXÃO tem de estar no banco `repone` e no schema
 * do pool. Hoje não há caminho para outro banco; a guarda existe para o dia em que houver tenant por requisição.
 */
export function conferirAmbiente(
  a: { banco: string; schema: string },
  schemaDoPool: string = schemaAtual(),
): void {
  if (a.banco !== "repone" || a.schema !== schemaDoPool) {
    throw new ErroPedido(
      "TENANT_NAO_AUTORIZADO",
      "Gravação de pedido não liberada para este ambiente enquanto o RepOne V2 não resolve o tenant por requisição.",
      403,
    );
  }
}

/**
 * Os 3 primeiros comandos de TODA transação de gravação de pedido (do REP e do portal do lojista): `lock_timeout`,
 * primário e conferência do ambiente. Um lugar só, para nenhum gravador abrir transação de outro jeito.
 */
export async function prepararTransacaoDeGravacao(cx: Cx): Promise<void> {
  // lock_timeout PRIMEIRO (M-5): o pin abaixo é uma escrita e, sem teto, esperaria para sempre atrás de DDL.
  await cx.query(`SET LOCAL lock_timeout = '${LOCK_TIMEOUT_GRAVACAO}'`);
  await repo.fixarNoPrimario(cx); // toda leitura da transação no primário (ACH-F4-05)
  conferirAmbiente(await repo.ambienteDaConexao(cx));
}

/** Roda `fn` numa transação: BEGIN … COMMIT, ROLLBACK em qualquer erro (`db(req).transaction`, RN-56). */
export async function emTransacao<T>(
  req: Request,
  fn: (cx: Cx) => Promise<T>,
): Promise<T> {
  try {
    return await db(req).transaction(async (cx) => {
      await prepararTransacaoDeGravacao(cx);
      return fn(cx);
    });
  } catch (e) {
    throw traduzirErroPg(e);
  }
}

/** Rev. 4 da ponte (I-7): o banco recusou uma mudança de situação sem o evento na mesma transação. Defeito, nunca do REP. */
function erroSituacaoSemEvento(detalhe: string): ErroPedido {
  console.error(`❌ [pedido] SITUACAO_SEM_EVENTO: ${detalhe}`);
  return new ErroPedido(
    "SITUACAO_SEM_EVENTO",
    "A situação do pedido não foi alterada: faltou o registro da mudança. Avise o suporte.",
    500,
  );
}

/**
 * F10e-3 (F10e-2 R.4): o banco guarda o envio (`pedido_envio`). Os P0001 são DEFEITO do serviço (nunca do REP) e os 23505
 * são concorrência: viram resposta do contrato, nunca 500 cru. `null` = não é erro de envio.
 */
export function traduzirErroDeEnvio(e: unknown): ErroPedido | null {
  const x = e as { code?: string; message?: string; constraint?: string };
  if (
    x?.code === "P0001" &&
    /PEDIDO_(ENVIO_(RESERVA|TRANSICAO|IMUTAVEL|SEM_TRANSMISSAO)|TRANSMISSAO_ENVIO_INCOERENTE)/.test(
      x.message ?? "",
    )
  ) {
    console.error(`❌ [pedido] ENVIO: ${x.message ?? ""}`);
    return new ErroPedido(
      "ENVIO_INCOERENTE",
      "O registro do envio não fechou com o do pedido. Nada foi registrado como enviado; avise o suporte.",
      500,
    );
  }
  if (x?.code === "23505" && x.constraint === "ux_pedido_envio_em_curso") {
    return new ErroPedido(
      "ENVIO_EM_ANDAMENTO",
      "Este pedido já está sendo enviado à indústria. Aguarde o resultado antes de tentar de novo.",
      409,
    );
  }
  if (x?.code === "23505" && x.constraint === "ux_pedido_envio_chave") {
    return new ErroPedido(
      "CHAVE_EM_USO",
      "Esta chave de envio já foi usada. Recarregue a janela e tente de novo.",
      409,
    );
  }
  if (x?.code === "23505" && x.constraint === "ux_pedido_transmissao_envio") {
    return new ErroPedido(
      "ENVIO_JA_REGISTRADO",
      "Este envio já tem o registro de transmissão.",
      409,
    );
  }
  if (x?.code === "23514" && x.constraint === "ck_pedido_envio_fotografia") {
    return new ErroPedido(
      "FOTOGRAFIA_GRANDE",
      "O pedido é grande demais para guardar a fotografia do envio. Nada foi enviado.",
      422,
    );
  }
  return null;
}

/** Erros do Postgres que viram resposta honesta (nunca o texto cru do banco, RN-52). */
export function traduzirErroPg(e: unknown): unknown {
  if (e instanceof ErroPedido) return e;
  const x = e as { code?: string; message?: string; constraint?: string };
  const deEnvio = traduzirErroDeEnvio(e);
  if (deEnvio) return deEnvio;
  if (x?.code === "55P03" || x?.code === "40P01") {
    return new ErroPedido(
      "CRIACAO_EM_ANDAMENTO",
      "Este pedido já está sendo gravado. Aguarde um instante e confira a lista.",
      409,
    );
  }
  if (
    x?.code === "P0001" &&
    /PEDIDO_SITUACAO_SEM_EVENTO/.test(x.message ?? "")
  ) {
    return erroSituacaoSemEvento(x.message ?? "");
  }
  if (x?.code === "P0001" && /PEDIDO_CONFERENCIA/.test(x.message ?? "")) {
    return new ErroPedido(
      "DIVERGENCIA_MOTOR_BANCO",
      "O pedido não foi gravado: o valor conferido no banco não bateu com o cálculo. Avise o suporte.",
      500,
    );
  }
  // F10b: o banco guarda o faturamento (F10a). Os dois P0001 são DEFEITO do serviço (a regra do serviço vem antes); nunca texto cru.
  if (
    x?.code === "P0001" &&
    /FATURAMENTO_(SEM_SITUACAO|SITUACAO)/.test(x.message ?? "")
  ) {
    console.error(`❌ [pedido] FATURAMENTO: ${x.message ?? ""}`);
    return new ErroPedido(
      /FATURAMENTO_SEM_SITUACAO/.test(x.message ?? "")
        ? "FATURAMENTO_SEM_SITUACAO"
        : "FATURAMENTO_SITUACAO",
      "A nota não foi lançada: o registro do faturamento não fechou com a situação do pedido. Avise o suporte.",
      500,
    );
  }
  if (x?.code === "23505" && x.constraint === "ux_fatura_ped_nf_v2") {
    return new ErroPedido(
      "NOTA_JA_LANCADA",
      "Esta nota já está lançada neste pedido (mesmo número, data e valor).",
      409,
    );
  }
  if (
    x?.code === "23514" &&
    (x.constraint === "ck_fatura_ped_v2_forma" ||
      x.constraint === "ck_fatura_ped_origem")
  ) {
    console.error(`❌ [pedido] nota fora da forma do banco: ${x.constraint}`);
    return new ErroPedido(
      "NOTA_FORA_DA_FORMA",
      "A nota não foi lançada: algum dado não bateu com o que o banco aceita. Avise o suporte.",
      500,
    );
  }
  if (x?.code === "23503" && x.constraint === "fk_fatura_ped_pedido") {
    return new ErroPedido(
      "PEDIDO_NAO_ENCONTRADO",
      "Pedido não encontrado.",
      404,
    );
  }
  // Dado em formato/faixa que o banco recusa (uuid ruim, número grande demais, SQL de coluna repetida): nunca o texto cru.
  // F7: toda a classe 22 (dado fora de formato/faixa/tamanho, ex. 22001 texto maior que a coluna) é entrada, nunca 500.
  if (
    (typeof x?.code === "string" && x.code.startsWith("22")) ||
    x?.code === "42601"
  ) {
    return new ErroPedido(
      "ENTRADA_INVALIDA",
      "Algum valor informado está em formato inválido ou fora da faixa permitida.",
      400,
    );
  }
  // O pool não conseguiu conexão a tempo (pgpool compartilhado, ACH-F4-05): a transação NEM COMEÇOU, nada foi gravado.
  if (/timeout exceeded when trying to connect/i.test(x?.message ?? "")) {
    return new ErroPedido(
      "BANCO_INDISPONIVEL",
      "Não foi possível gravar agora. Nada foi gravado; tente de novo em instantes.",
      503,
    );
  }
  // A conexão caiu no meio: pode ter dado COMMIT ou não. Não afirmar "nada foi gravado" (RN-55 resolve com a chave).
  if (erroDeConexao(e)) {
    return new ErroPedido(
      "GRAVACAO_INCERTA",
      "A conexão com o banco caiu durante a gravação. Confira a lista de pedidos antes de tentar de novo.",
      503,
    );
  }
  return e;
}

const ehConflitoDeNumero = (e: unknown): boolean => {
  const x = e as { code?: string; constraint?: string };
  return (
    x?.code === "23505" &&
    (x.constraint === "ux_pedidos_numero_visivel" ||
      x.constraint === "pedidos_pkey")
  );
};

/**
 * RN-55 / RN-54 (F7): idempotência NA MESMA transação do INSERT/UPDATE. Trava a chave do usuário, procura: mesma chave e
 * mesmo hash do corpo = devolve a RESPOSTA PERSISTIDA (`replay: true`), sem número novo; hash diferente = 422
 * `CHAVE_REUTILIZADA`; não achou = grava e persiste a resposta antes do COMMIT. Sem `idem` é a própria `gravar`.
 */
export async function comIdempotencia(
  cx: Cx,
  userId: number,
  idem: Idempotencia | undefined,
  status: number,
  gravar: () => Promise<PedidoGravado>,
  /** Onde o recurso criado mora (padrão: o pedido). Lançar nota (F10b) aponta para a nota. */
  localizacao: (r: PedidoGravado) => string = (r) =>
    `/orders/${r.ped_pedido}/${r.ped_industria}`,
): Promise<PedidoGravado> {
  if (idem === undefined) return gravar();
  await repo.travarChaveDeEnvio(cx, userId, idem.chave);
  const achou = await repo.lerChaveDeEnvio(cx, userId, idem.chave);
  if (achou) {
    if (achou.hash !== idem.hash) {
      throw new ErroPedido(
        "CHAVE_REUTILIZADA",
        "Esta chave de envio já foi usada em outra operação, com outros dados.",
        422,
      );
    }
    return { ...(JSON.parse(achou.resposta) as PedidoGravado), replay: true };
  }
  const r = await gravar();
  await repo.gravarChaveDeEnvio(
    cx,
    userId,
    idem.chave,
    idem.hash,
    status,
    r,
    localizacao(r),
    `"v${r.versao}"`,
  );
  return r;
}

/* ============================ entrada → valores ============================ */

/** Teto do complemento do item (F7): o campo do banco não tem limite. */
export const LIMITE_COMPLEMENTO = 1000;

export interface ItemValido {
  indice: number;
  produto: string;
  lancto?: number;
  /** Entrada do motor (texto decimal, sem conversão). */
  motor: EntradaItem;
  forcarMultiplo: boolean;
  recalcularImpostos: boolean;
  /** O REP digitou preço-base, desconto ou preço final (D-49)? Vira `ite_editado_mao`. */
  digitouPreco: boolean;
  temComplemento: boolean;
  ignorados: string[];
}

const CHAVES_ITEM = new Set<string>([
  "produto",
  "ite_lancto",
  "quantidade",
  "complemento",
  "bruto_informado",
  "descontos_informados",
  "liquido_informado",
  "promocao",
  "forcar_descontos",
  "add_da_tabela",
  "forcar_multiplo",
  "recalcular_impostos",
  "impostos_informados",
]);

export function validarItem(
  bruto: ItemEntrada,
  indice: number,
  quer: "novo" | "existente",
): ItemValido {
  if (bruto === null || typeof bruto !== "object" || Array.isArray(bruto)) {
    throw new ErroPedido(
      "ENTRADA_INVALIDA",
      `O item ${indice + 1} está inválido.`,
      400,
    );
  }
  const rot = (c: string): string => `itens[${indice}].${c}`;
  const ignorados = chavesIgnoradas(bruto, CHAVES_ITEM).map(rot);
  let produto = "";
  let lancto: number | undefined;
  if (quer === "novo") {
    produto = typeof bruto.produto === "string" ? bruto.produto.trim() : "";
    if (produto === "" || produto.length > 25) {
      throw new ErroPedido(
        "ENTRADA_INVALIDA",
        `O item ${indice + 1} está inválido: informe o código do produto.`,
        400,
        {
          campos: [
            { campo: rot("produto"), mensagem: "Informe o código do produto." },
          ],
        },
      );
    }
  } else {
    lancto = inteiroDoCorpo(bruto.ite_lancto, rot("ite_lancto"));
  }
  const q = textoDecimal(bruto.quantidade, rot("quantidade"));
  const bi = textoDecimal(bruto.bruto_informado, rot("bruto_informado"));
  const li = textoDecimal(bruto.liquido_informado, rot("liquido_informado"));
  const desc: EntradaItem["descontos_informados"] = {};
  let temDesc = false;
  if (bruto.descontos_informados) {
    if (typeof bruto.descontos_informados !== "object") {
      throw new ErroPedido(
        "ENTRADA_INVALIDA",
        `O item ${indice + 1} está inválido: descontos_informados.`,
        400,
      );
    }
    for (const [k, v] of Object.entries(bruto.descontos_informados)) {
      const t = textoDecimal(v, rot(`descontos_informados.${k}`));
      if (t !== undefined) {
        (desc as Record<string, string>)[k] = t;
        temDesc = true;
      }
    }
  }
  if (
    bruto.promocao !== undefined &&
    bruto.promocao !== "usar" &&
    bruto.promocao !== "recusar"
  ) {
    throw new ErroPedido(
      "ENTRADA_INVALIDA",
      `O item ${indice + 1} está inválido: promocao deve ser "usar" ou "recusar".`,
      400,
    );
  }
  const comp =
    typeof bruto.complemento === "string" ? bruto.complemento : undefined;
  // F7 (entrada hostil): `ite_embuch` é `text` sem teto no banco; 1.000 caracteres sobram para um complemento de produto.
  if (comp !== undefined && comp.length > LIMITE_COMPLEMENTO) {
    throw new ErroPedido(
      "ENTRADA_INVALIDA",
      `O complemento do item ${indice + 1} aceita no máximo ${LIMITE_COMPLEMENTO} caracteres.`,
      400,
      {
        campos: [
          {
            campo: rot("complemento"),
            mensagem: `Use no máximo ${LIMITE_COMPLEMENTO} caracteres.`,
          },
        ],
      },
    );
  }
  // Raspa R3b — IPI/ST manual: só `ipi` e `st`; vazio = não informado (em branco preserva). A faixa e as casas o motor valida.
  const imp: { ipi?: string; st?: string } = {};
  if (
    bruto.impostos_informados !== undefined &&
    bruto.impostos_informados !== null
  ) {
    const m = bruto.impostos_informados;
    if (typeof m !== "object" || Array.isArray(m)) {
      throw new ErroPedido(
        "ENTRADA_INVALIDA",
        `O item ${indice + 1} está inválido: impostos_informados.`,
        400,
      );
    }
    for (const [k, v] of Object.entries(m)) {
      if (k !== "ipi" && k !== "st") {
        throw new ErroPedido(
          "ENTRADA_INVALIDA",
          `O item ${indice + 1} está inválido: imposto desconhecido "${k}".`,
          400,
        );
      }
      const t = textoDecimal(v, rot(`impostos_informados.${k}`));
      if (t !== undefined) imp[k] = t;
    }
  }
  const temImp = imp.ipi !== undefined || imp.st !== undefined;
  const motor: EntradaItem = {
    quantidade: q,
    bruto_informado: bi,
    liquido_informado: li,
    descontos_informados: temDesc ? desc : null,
    promocao: bruto.promocao,
    forcar_descontos: bruto.forcar_descontos === true,
    ...(bruto.add_da_tabela === true ? { add_da_tabela: true } : {}),
    complemento: comp,
    ...(temImp ? { impostos_informados: imp } : {}),
  };
  return {
    indice,
    produto,
    lancto,
    motor,
    forcarMultiplo: bruto.forcar_multiplo === true,
    recalcularImpostos: bruto.recalcular_impostos === true,
    digitouPreco: bi !== undefined || li !== undefined || temDesc,
    temComplemento: comp !== undefined,
    ignorados,
  };
}

export interface CabecalhoValido {
  cliente?: number;
  industria?: number;
  tabela?: string;
  data?: string;
  situacao?: string;
  descontos: (string | undefined)[];
  transp?: number;
  tipofrete?: string;
  /** VR-2: vendedor de exceção pedido pela tela (a decisão é de `decidirExcecaoDeVendedor`) e o motivo. */
  vendedor?: number;
  vendedorMotivo?: string;
  textos: Record<string, string | undefined>;
}

export function lerCabecalhoDoCorpo(
  c: Record<string, unknown>,
): CabecalhoValido {
  const descontos = COLUNAS_DESCONTO_CABECALHO.map((col, i) =>
    percentualDeCabecalho(c[col] as never, `Desconto ${i + 1}`),
  );
  const textos: Record<string, string | undefined> = {};
  for (const col of [
    "ped_condpag",
    "ped_comprador",
    "ped_emailcomp",
    "ped_obs",
    "ped_oc",
    "ped_pedindustria",
    "ped_cliind",
  ]) {
    textos[col] = textoDoCabecalho(c[col], col);
  }
  const tabela = textoDoCabecalho(c.ped_tabela, "ped_tabela");
  const transpBruto = c.ped_transp;
  return {
    cliente:
      c.ped_cliente === undefined || c.ped_cliente === null
        ? undefined
        : inteiroDoCorpo(c.ped_cliente, "ped_cliente"),
    industria:
      c.ped_industria === undefined || c.ped_industria === null
        ? undefined
        : inteiroDoCorpo(c.ped_industria, "ped_industria"),
    tabela,
    data: typeof c.ped_data === "string" ? c.ped_data : undefined,
    situacao:
      typeof c.ped_situacao === "string"
        ? c.ped_situacao.trim().toUpperCase()
        : undefined,
    descontos,
    transp:
      transpBruto === undefined || transpBruto === null || transpBruto === ""
        ? undefined
        : inteiroDoCorpo(transpBruto, "ped_transp"),
    tipofrete: tipoFrete(c.ped_tipofrete),
    vendedor:
      c.ped_vendedor === undefined ||
      c.ped_vendedor === null ||
      c.ped_vendedor === ""
        ? undefined
        : inteiroDoCorpo(c.ped_vendedor, "ped_vendedor"),
    vendedorMotivo: motivoDoVendedor(c.ped_vendedor_motivo),
    textos,
  };
}

/* ============================ contexto de cálculo ============================ */

export interface ContextoDePreco {
  transportadora: number | null;
  hoje: string;
  tabela: string;
  situacao: string;
  suframa: boolean;
  usaMenorPreco: boolean;
  precoEscolhido: string | null;
  cliDesc10: string | null;
  cliDesc11: string | null;
  cabecalhoD: string[]; // 9
  cascatasCliente: Map<number, string[]>;
  cascatasTabela: Map<number, string[]>;
  /** Raspa R3b: a promoção do cliente vigente, por `pro_id` (vazio sem a tabela `promo_cliente` no tenant). */
  promos?: Map<number, { liquido?: string; pct?: string }>;
}

export async function carregarContextoDePreco(
  cx: Cx,
  p: {
    hoje: string;
    cliente: number;
    industria: number;
    tabela: string;
    situacao: string;
    suframaDoCadastro: string | null;
    usaMenorPreco: boolean;
    cabecalhoD: string[];
    /** Raspa R3b: a data que decide a vigência da promo do cliente (V1 F3 R-E: a do PEDIDO). Ausente = `hoje`. */
    dataPromo?: string;
  },
): Promise<ContextoDePreco> {
  const ci = await repo.lerClienteNaIndustria(cx, p.cliente, p.industria);
  return {
    transportadora: ci.transportadora,
    hoje: p.hoje,
    tabela: p.tabela,
    situacao: p.situacao,
    suframa: clienteEhSuframa(p.suframaDoCadastro),
    usaMenorPreco: p.usaMenorPreco,
    precoEscolhido: ci.precoEscolhido,
    cliDesc10: ci.cliDesc10,
    cliDesc11: ci.cliDesc11,
    cabecalhoD: p.cabecalhoD,
    cascatasCliente: await repo.cascatasPorGrupoDoCliente(
      cx,
      p.cliente,
      p.industria,
    ),
    cascatasTabela: await repo.cascatasDeGrupoDeTabela(cx),
    promos: await repo.promosDoCliente(
      cx,
      p.cliente,
      p.industria,
      p.dataPromo ?? p.hoje,
    ),
  };
}

export interface ItemPronto {
  valido: ItemValido;
  produto: ProdutoComPreco;
  calc: ItemCalculado;
  forcadoMultiplo: boolean;
  avisos: Aviso[];
}

export const dataBR = (iso: string): string =>
  `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

/** A política de preço de UM produto neste contexto (as 3 camadas e o menor preço): a MESMA para o item e para o catálogo. */
export function politicaDoProduto(
  ctx: ContextoDePreco,
  prod: ProdutoComPreco,
): PoliticaPreco {
  return {
    precoEscolhido: ctx.precoEscolhido as PoliticaPreco["precoEscolhido"],
    usaMenorPreco: ctx.usaMenorPreco,
    cascataGrupoCliente:
      prod.grupo === null
        ? null
        : (ctx.cascatasCliente.get(prod.grupo) ?? null),
    cascataGrupoTabela:
      prod.grupoDesconto === null
        ? null
        : (ctx.cascatasTabela.get(prod.grupoDesconto) ?? null),
    cabecalho: ctx.cabecalhoD,
    // Raspa R3b: a promoção do cliente vigente (tabela da 091 do V1; sem ela, nenhuma) — líquido XOR percentual, o motor decide
    promoCliente: ctx.promos?.get(prod.proId) ?? null,
    cliDesc10: ctx.cliDesc10,
    cliDesc11: ctx.cliDesc11,
  };
}

/**
 * Calcula UM item novo pelo motor. Devolve o erro (não lança) para o chamador juntar todos os itens ruins.
 * `jaLido` (opcional): o produto já lido em lote com `repo.produtosPorIdComPreco` (mesmo SELECT de `produtoComPreco`); poupa
 * uma ida ao banco por item. Ausente = como sempre foi (lê por código).
 */
export async function calcularNovo(
  cx: Cx,
  ctx: ContextoDePreco,
  industria: number,
  nomeIndustria: string,
  v: ItemValido,
  jaLido?: ProdutoComPreco,
): Promise<{ ok: true; item: ItemPronto } | { ok: false; erro: ErroCalculo }> {
  const prod =
    jaLido ??
    (await repo.produtoComPreco(cx, industria, v.produto, ctx.tabela));
  if (!prod) {
    return {
      ok: false,
      erro: {
        codigo: "PRODUTO_DE_OUTRA_INDUSTRIA",
        mensagem: `Produto ${v.produto} não pertence à indústria ${nomeIndustria}.`,
        http: 422,
      },
    };
  }
  const politica = politicaDoProduto(ctx, prod);
  const r = calcularItemNovo(v.motor, {
    produto: prod.codigo,
    tabelaNome: ctx.tabela,
    tabela: prod.tabela,
    politica,
    suframa: ctx.suframa,
  });
  if (!r.ok) return { ok: false, erro: r.erro };
  const calc = r.valor;

  // D-17 (a): preço zero só em bonificação/garantia.
  if (
    canonico(calc.puniliq) === "0" &&
    !(SITUACOES_PRECO_ZERO as readonly string[]).includes(ctx.situacao)
  ) {
    return {
      ok: false,
      erro: {
        codigo: "SEM_PRECO",
        mensagem: `Produto ${prod.codigo}: sem preço na tabela ${ctx.tabela}. Informe o preço ou escolha outra tabela.`,
        http: 422,
      },
    };
  }
  const avisos: Aviso[] = [...calc.avisos];
  // D-17 (a): múltiplo da embalagem — 422 sem "forçar", registrado com ele.
  const prox = proximoMultiplo(calc.quantidade, prod.embalagem);
  if (prox !== null && !v.forcarMultiplo) {
    return {
      ok: false,
      erro: {
        codigo: "MULTIPLO_EMBALAGEM",
        mensagem: `Produto ${prod.codigo}: quantidade ${canonico(calc.quantidade)} não é múltiplo da embalagem (${prod.embalagem}); o próximo múltiplo é ${prox}. Confirme para gravar assim.`,
        http: 422,
      },
    };
  }
  if (prod.vencimento && prod.vencimento < ctx.hoje) {
    avisos.push({
      codigo: "TABELA_VENCIDA",
      mensagem: `A tabela ${ctx.tabela} venceu em ${dataBR(prod.vencimento)}.`,
    });
  }
  return {
    ok: true,
    item: {
      valido: v,
      produto: prod,
      calc,
      forcadoMultiplo: prox !== null,
      avisos,
    },
  };
}

export const gravarItem = (
  pedido: string,
  industria: number,
  seq: number,
  i: ItemPronto,
): repo.ItemParaGravar => ({
  pedido,
  industria,
  proId: i.produto.proId,
  produto: i.produto.codigo,
  complemento: i.valido.motor.complemento ?? null,
  nome: i.produto.nome,
  grupo: i.produto.grupo,
  codigoNormalizado: i.produto.codigoNormalizado,
  seq,
  quantidade: i.calc.quantidade,
  puni: i.calc.puni,
  puniliq: i.calc.puniliq,
  des: i.calc.des,
  descontosTexto: i.calc.descontos_texto,
  totbruto: i.calc.totbruto,
  totliquido: i.calc.totliquido,
  ipi: i.calc.ipi,
  st: i.calc.st,
  valcomipi: i.calc.valcomipi,
  valcomst: i.calc.valcomst,
  promocao: i.calc.promocao,
  camada: i.calc.camada,
  motivo: i.calc.motivo,
  descPromoCliente: i.calc.desc_promo_cliente,
  editadoMao: i.valido.digitouPreco || i.calc.camada === "M",
  forcadoDescontos: i.calc.forcado,
  forcadoMultiplo: i.forcadoMultiplo,
});

/** O banco (com a trigger SUFRAMA) gravou o que o motor mandou? Diferença = defeito → 500 e ROLLBACK (RN-16). */
export function conferirComMotor(
  banco: repo.ItemDepoisDoBanco,
  esperado: {
    ipi: string | null;
    st: string | null;
    valcomipi: string | null;
    valcomst: string | null;
    totliquido: string | null;
    totbruto: string | null;
  },
): string[] {
  const dif: string[] = [];
  for (const k of [
    "ipi",
    "st",
    "valcomipi",
    "valcomst",
    "totliquido",
    "totbruto",
  ] as const) {
    if (!decimaisIguais(banco[k], esperado[k])) {
      dif.push(
        `${k}: motor ${esperado[k] ?? "nulo"} × banco ${banco[k] ?? "nulo"}`,
      );
    }
  }
  return dif;
}

export const divergencia = (detalhe: string): ErroPedido => {
  console.error(`❌ [pedido] DIVERGENCIA_MOTOR_BANCO: ${detalhe}`);
  return new ErroPedido(
    "DIVERGENCIA_MOTOR_BANCO",
    "O pedido não foi gravado: o valor conferido no banco não bateu com o cálculo. Avise o suporte.",
    500,
  );
};

/** Junta os erros de item num único ErroPedido (o primeiro dá o código; todos vão em `itens`). */
export function erroDeItens(
  erros: { indice: number; produto: string; erro: ErroCalculo }[],
): ErroPedido {
  const p = erros[0]!;
  return new ErroPedido(p.erro.codigo, p.erro.mensagem, p.erro.http, {
    itens: erros.map((e) => ({
      indice: e.indice,
      produto: e.produto,
      codigo: e.erro.codigo,
      mensagem: e.erro.mensagem,
    })),
  });
}

/** Total do cabeçalho (RN-17): bruto/líquido pelo motor; `ped_totalipi` = Σ `ite_valcomipi` (D-18 a). */
export function totaisDosItens(itens: ItemPronto[]): {
  bruto: string;
  liquido: string;
  comIpi: string;
} {
  const t = calcularPedido(
    itens.map((i) => ({
      totbruto: i.calc.totbruto,
      totliquido: i.calc.totliquido,
    })),
  );
  const ipi = aplicarVariacaoCabecalho(
    "0",
    itens.map((i) => i.calc.valcomipi),
  );
  return { bruto: t.totbruto, liquido: t.totliq, comIpi: ipi ?? "0.00" };
}

/* ================================== escopo ================================== */

/** Linha de item como o motor lê (`LinhaGravada`), a partir do texto do banco. */
function gravadoDe(antes: Linha): LinhaGravada {
  return {
    quantidade: antes.quant!,
    puni: antes.puni,
    puniliq: antes.puniliq,
    totbruto: antes.totbruto,
    totliquido: antes.totliquido,
    des: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((n) => antes[`d${n}`]),
    ipi: antes.ipi,
    st: antes.st,
    valcomipi: antes.valcomipi,
    valcomst: antes.valcomst,
    promocao: (antes.ite_promocao as "S" | "N" | null) ?? null,
    desc_promo_cliente: antes.desc_promo,
    forcado: antes.forcado === "true",
  };
}

/** K1 + K2 (RN-41) na MESMA conexão da transação; qualquer falha = 404 idêntico ao de "não existe" (RN-42). */
export async function exigirClienteEIndustria(
  req: Request,
  cx: Cx,
  escopo: EscopoCarteira,
  user: { userId: number; role: string | undefined },
  cliente: number,
  industria: number,
): Promise<{
  nomeIndustria: string;
  usaMenorPreco: boolean;
  pedidoMinimo: string | null;
}> {
  const leitor = cx as unknown as LeitorSql;
  if (!(await clienteNaCarteira(req, cliente, escopo, leitor))) {
    throw new ErroPedido(
      "CLIENTE_NAO_ENCONTRADO",
      "Cliente não encontrado.",
      404,
    );
  }
  const ind = await repo.lerIndustria(cx, industria);
  if (
    !ind ||
    !(await temAcessoIndustria(user.userId, user.role, industria, req, leitor))
  ) {
    throw new ErroPedido(
      "INDUSTRIA_NAO_ENCONTRADA",
      "Indústria não encontrada.",
      404,
    );
  }
  return {
    nomeIndustria: ind.nome,
    usaMenorPreco: ind.usaMenorPreco,
    pedidoMinimo: ind.pedidoMinimo,
  };
}

/**
 * K3 (RN-41): o pedido existe E está na autoria do operador, com a indústria no escopo — na MESMA conexão/transação
 * (contrato 6). Trava a linha do cabeçalho (`FOR UPDATE`): é ela que serializa dois editores do mesmo pedido.
 * D-50 (aprovada): `J`/`C` de vendedor 0 de cliente da carteira também são visíveis ao titular.
 */
export async function exigirPedidoVisivel(
  req: Request,
  cx: Cx,
  escopo: EscopoCarteira,
  user: { userId: number; role: string | undefined },
  pedido: string,
  industria: number,
  travar: boolean,
): Promise<void> {
  const leitor = cx as unknown as LeitorSql;
  const naoEncontrado = new ErroPedido(
    "PEDIDO_NAO_ENCONTRADO",
    "Pedido não encontrado.",
    404,
  );
  // M-1: indústria fora do escopo = 404 ANTES de qualquer trava (senão a espera de 5 s denuncia que o pedido existe).
  if (
    !(await temAcessoIndustria(user.userId, user.role, industria, req, leitor))
  )
    throw naoEncontrado;
  const params: unknown[] = [pedido, industria];
  const autoria = await pedidoAutoriaClause(req, params, "p", {
    escopo,
    leitor,
  });
  let extensao = "";
  if (escopo.modo === "restrito" && escopo.venId !== null) {
    params.push(escopo.venId);
    extensao =
      ` OR (p.ped_vendedor = 0 AND p.ped_situacao IN ('J', 'C') AND EXISTS ` +
      `(SELECT 1 FROM clientes c WHERE c.cli_codigo = p.ped_cliente AND c.cli_vendedor = $${params.length}))`;
  }
  const r = await cx.query(
    `SELECT p.ped_pedido FROM pedidos p
      WHERE p.ped_pedido = $1 AND p.ped_industria = $2 AND (TRUE${autoria}${extensao})
      ${travar ? "FOR UPDATE OF p" : ""}`,
    params,
  );
  if (r.rows.length === 0) throw naoEncontrado;
}

/* ================================== vendedor ================================= */

/**
 * `vendedorDoPedido` (RN-45, D-09 + D-28 aprovadas/provisórias): o cliente NUNCA informa o vendedor.
 *  carteira LIGADA  → `cli_vendedor` do cliente (vale para o J); sem titular → o `ven_codigo` do logado, com aviso;
 *  carteira DESLIGADA → o `ven_codigo` do logado. Sem vínculo onde precisa dele → 422 `VENDEDOR_INDEFINIDO`.
 */
export async function vendedorDoPedido(
  cx: Cx,
  userId: number,
  titularDoCliente: number | null,
): Promise<{
  vendedor: number;
  origem: "titular" | "logado";
  avisos: Aviso[];
}> {
  const ligada = await carteiraPorVendedorAtiva(cx as unknown as LeitorSql);
  const meu = await repo.vendedorDoUsuario(cx, userId);
  const naoEntra = (v: number): boolean =>
    !Number.isInteger(v) || v <= 0 || v > 32767;
  const indefinido = new ErroPedido(
    "VENDEDOR_INDEFINIDO",
    "Não dá para saber de quem é esta venda: o cliente está sem vendedor no cadastro e seu usuário não está ligado a um vendedor.",
    422,
  );
  if (ligada && titularDoCliente !== null && titularDoCliente > 0) {
    if (naoEntra(titularDoCliente)) throw indefinido;
    return { vendedor: titularDoCliente, origem: "titular", avisos: [] };
  }
  if (meu === null || naoEntra(meu)) throw indefinido;
  const avisos: Aviso[] = ligada
    ? [
        {
          codigo: "CLIENTE_SEM_VENDEDOR",
          mensagem:
            "O cliente está sem vendedor no cadastro; a venda fica com você.",
        },
      ]
    : [];
  return { vendedor: meu, origem: "logado", avisos };
}

/**
 * VR-2 (B-VR-08, decisão do Hamilton de 24/11/2026): «a tela ganha a opção de escolher o vendedor». Quem pode atribuir
 * OUTRO vendedor ao pedido: só master/gerência (a regra mais restritiva já usada no código: `ADMIN_ROLES`, a mesma da
 * carteira livre) — o papel vem do token, nunca do corpo. Quem digita pela carteira não escolhe.
 */
export function podeEscolherVendedor(role: string | undefined): boolean {
  return role !== undefined && ADMIN_ROLES.has(role);
}

/**
 * Aplica o vendedor de exceção pedido pela tela sobre o vendedor vigente (`padrao`: a carteira, na criação; o gravado,
 * na edição). Regra pura em `decidirExcecaoDeVendedor`; aqui entra só o que precisa do banco (vendedor existe e está
 * ativo). Nada muda sem exceção declarada: o vendedor nunca vem «do cliente» nem do corpo por acidente (S-09).
 */
export async function resolverExcecaoDeVendedor(
  cx: Cx,
  role: string | undefined,
  cab: Pick<CabecalhoValido, "vendedor" | "vendedorMotivo">,
  padrao: number,
): Promise<{ vendedor: number; excecao: { motivo: string } | null }> {
  const d = decidirExcecaoDeVendedor({
    pedido: cab.vendedor,
    motivo: cab.vendedorMotivo,
    padrao,
    podeEscolher: podeEscolherVendedor(role),
  });
  if (!d.excecao) return { vendedor: padrao, excecao: null };
  if (d.vendedor > 32767 || !(await repo.vendedorAtivo(cx, d.vendedor))) {
    throw new ErroPedido(
      "VENDEDOR_INVALIDO",
      "O vendedor escolhido não existe ou está inativo. Escolha um vendedor ativo.",
      422,
      {
        campos: [
          {
            campo: "ped_vendedor",
            mensagem: "Vendedor inativo ou inexistente.",
          },
        ],
      },
    );
  }
  return { vendedor: d.vendedor, excecao: { motivo: d.motivo } };
}

/* ================================== criar ==================================== */

/**
 * `criarPedido` — cabeçalho + itens + totais + evento 'criado' numa transação (D-01, RN-56).
 * Número: iniciais do SERVIDOR + `nextval` da sequence única do tenant (D-06/D-26). Nada de `ped_pedido`,
 * `ped_numero`, `ped_vendedor`, totais ou origem do corpo (RN-02): ignorados e registrados.
 */
export async function criarPedido(
  req: Request,
  entrada: PedidoEntrada,
  opcoes: OpcoesCriacao = {},
): Promise<PedidoGravado> {
  const user = exigirTenantDeEscrita(req);
  if (entrada === null || typeof entrada !== "object") {
    throw new ErroPedido("ENTRADA_INVALIDA", "O pedido está inválido.", 400);
  }
  if (
    opcoes.rascunhoId !== undefined &&
    !idDeRascunhoValido(opcoes.rascunhoId)
  ) {
    throw new ErroPedido(
      "ENTRADA_INVALIDA",
      "O identificador do rascunho está inválido.",
      400,
    );
  }
  const canal: CanalCriacao = opcoes.canal ?? "v2_janela";
  const cab = lerCabecalhoDoCorpo(entrada);
  const ignorados = chavesIgnoradas(entrada, CHAVES_CRIACAO);
  if (cab.cliente === undefined) {
    throw new ErroPedido(
      "ENTRADA_INVALIDA",
      "O campo ped_cliente está inválido: informe o cliente.",
      400,
      {
        campos: [{ campo: "ped_cliente", mensagem: "Informe o cliente." }],
      },
    );
  }
  if (cab.industria === undefined) {
    throw new ErroPedido(
      "ENTRADA_INVALIDA",
      "O campo ped_industria está inválido: informe a indústria.",
      400,
      {
        campos: [{ campo: "ped_industria", mensagem: "Informe a indústria." }],
      },
    );
  }
  if (cab.tabela === undefined) {
    throw new ErroPedido(
      "ENTRADA_INVALIDA",
      "O campo ped_tabela está inválido: informe a tabela de preços.",
      400,
      {
        campos: [
          { campo: "ped_tabela", mensagem: "Informe a tabela de preços." },
        ],
      },
    );
  }
  if (!Array.isArray(entrada.itens ?? [])) {
    throw new ErroPedido(
      "ENTRADA_INVALIDA",
      "O campo itens está inválido: informe uma lista.",
      400,
    );
  }
  const itensValidos = (entrada.itens ?? []).map((it, i) =>
    validarItem(it, i, "novo"),
  );
  for (const iv of itensValidos) ignorados.push(...iv.ignorados);
  if (ignorados.length > 0) {
    console.warn(
      `⚠️ [pedido] criar: campos do corpo ignorados (userId ${user.userId}): ${ignorados.join(", ")}`,
    );
  }
  const cliente = cab.cliente;
  const industria = cab.industria;
  const tabela = cab.tabela;

  const sorteios = { n: 0 };
  return executarComNumeracao(req, sorteios, (cx) =>
    comIdempotencia(cx, user.userId, opcoes.idempotencia, 201, () =>
      gravarCriacao(req, cx, user, {
        cab,
        cliente,
        industria,
        tabela,
        itensValidos,
        ignorados,
        canal,
        rascunhoId: opcoes.rascunhoId,
        sorteios,
      }),
    ),
  );
}

/**
 * Roda uma gravação que CONSOME número (criar, duplicar) numa transação, repetindo-a por inteiro quando um 23505 de
 * número escapa do `DO NOTHING` (a transação inteira foi desfeita) até o teto de 3 números por gravação (RN-85).
 * Um só lugar para o laço: criar e duplicar numeram "pelo mesmo caminho".
 */
export async function executarComNumeracao<T>(
  req: Request,
  sorteios: { n: number },
  gravar: (cx: Cx) => Promise<T>,
): Promise<T> {
  return repetirComNumeracao(sorteios, (fn) => emTransacao(req, fn), gravar);
}

/**
 * O laço de `executarComNumeracao` com a TRANSAÇÃO dada por quem chama (o REP: `emTransacao(req)`; o portal do lojista: a
 * transação dele, que abre com `prepararTransacaoDeGravacao`). O mesmo teto de 3 números por gravação.
 */
export async function repetirComNumeracao<T>(
  sorteios: { n: number },
  transacao: (fn: (cx: Cx) => Promise<T>) => Promise<T>,
  gravar: (cx: Cx) => Promise<T>,
): Promise<T> {
  for (;;) {
    try {
      return await transacao(gravar);
    } catch (e) {
      // 23505 do número que escapou do DO NOTHING (não deveria): a transação inteira foi desfeita; sorteia de novo
      // enquanto houver tentativa (o MESMO teto de 3 números por gravação).
      if (ehConflitoDeNumero(e) && sorteios.n < MAX_TENTATIVAS_NUMERO) continue;
      if (ehConflitoDeNumero(e)) {
        throw numeracaoIndisponivel();
      }
      if (erroDeConexao(e))
        console.error(
          "❌ [pedido] conexão perdida ao gravar:",
          (e as Error).message,
        );
      throw traduzirErroPg(e);
    }
  }
}

const numeracaoIndisponivel = (): ErroPedido =>
  new ErroPedido(
    "NUMERACAO_INDISPONIVEL",
    "Não foi possível numerar o pedido agora. Nada foi gravado; tente de novo em instantes.",
    503,
  );

interface ParamsCriacao {
  cab: CabecalhoValido;
  cliente: number;
  industria: number;
  tabela: string;
  itensValidos: ItemValido[];
  ignorados: string[];
  canal: CanalCriacao;
  rascunhoId?: string;
  sorteios: { n: number };
}

async function gravarCriacao(
  req: Request,
  cx: Cx,
  user: { userId: number; role: string | undefined },
  p: ParamsCriacao,
): Promise<PedidoGravado> {
  // ---- escopo (K1, K2) — mesma conexão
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
    p.cliente,
    p.industria,
  );

  // ---- rascunho que esta gravação consome (RN-63): DEPOIS do escopo (RN-57); replay se já foi gravado
  if (p.rascunhoId !== undefined) {
    const jaGravado = await abrirRascunhoParaConsumir(
      cx,
      user.userId,
      p.rascunhoId,
      "novo",
      undefined,
      hashDoConteudo(p),
    );
    if (jaGravado) return jaGravado;
  }

  // [HAMILTON, 05/11/2026, 10ª leva, item 1] «pedido sem itens só avisa» vale também para GRAVAR: o pedido sem produto é
  // gravado (cabeçalho = Σ itens = 0,00) com o aviso `PEDIDO_SEM_ITENS`; nada de 422 `SEM_ITENS`.
  const semItens = p.itensValidos.length === 0;

  const hoje = await repo.hojeNoBrasil(cx);
  const data = dataDoPedido(p.cab.data, hoje) ?? hoje;
  const cliente = await repo.lerCliente(cx, p.cliente);
  const usuario = await repo.lerUsuario(cx, user.userId);
  const iniciais = normalizarIniciais(usuario?.iniciais);
  if (iniciais === null) {
    throw new ErroPedido(
      "SEM_INICIAIS",
      "Cadastre suas iniciais em Usuários para numerar pedidos.",
      422,
    );
  }
  const vendCarteira = await vendedorDoPedido(
    cx,
    user.userId,
    cliente?.vendedor ?? null,
  );
  const excecaoVend = await resolverExcecaoDeVendedor(
    cx,
    user.role,
    p.cab,
    vendCarteira.vendedor,
  );
  const vend = excecaoVend.excecao
    ? {
        vendedor: excecaoVend.vendedor,
        origem: "excecao" as const,
        avisos: [] as Aviso[],
      }
    : vendCarteira;

  if (!(await repo.tabelaExiste(cx, p.industria, p.tabela))) {
    throw new ErroPedido(
      "TABELA_INEXISTENTE",
      `A tabela ${p.tabela} não existe para a indústria ${ind.nomeIndustria}.`,
      422,
    );
  }

  if (
    p.cab.transp !== undefined &&
    !(await repo.transportadoraExiste(cx, p.cab.transp))
  ) {
    throw new ErroPedido(
      "TRANSPORTADORA_INEXISTENTE",
      `A transportadora ${p.cab.transp} não existe no cadastro.`,
      422,
    );
  }

  // ---- situação inicial (RN-01): informada, senão `par_iniciapedido` do usuário, senão P; CC grava A
  let situacao = p.cab.situacao;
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

  // ---- itens pelo motor (todos; os que falham voltam juntos)
  const padrao = await repo.descontosPadraoDoCliente(
    cx,
    p.cliente,
    p.industria,
  );
  const faltando = p.cab.descontos
    .map((d, i) =>
      d === undefined && (canonico(padrao[i]) ?? "0") !== "0" ? i + 1 : 0,
    )
    .filter((n) => n > 0);
  if (faltando.length > 0) {
    // I-7: desconto AUSENTE não vira 0 em silêncio quando o cliente (ou a indústria) tem desconto cadastrado.
    const lista = faltando.map((n) => `D${n}`).join(", ");
    throw new ErroPedido(
      "DEFAULTS_NAO_INFORMADOS",
      `O cliente tem descontos cadastrados (${lista}) que não vieram no pedido. Informe os descontos do pedido; para não dar desconto, informe 0.`,
      422,
      {
        campos: faltando.map((n) => ({
          campo: `ped_desconto_${n}`,
          mensagem: `Informe o desconto D${n}.`,
        })),
      },
    );
  }
  const cabecalhoD = p.cab.descontos.map((d) => d ?? "0");
  const ctx = await carregarContextoDePreco(cx, {
    hoje,
    cliente: p.cliente,
    industria: p.industria,
    tabela: p.tabela,
    situacao,
    suframaDoCadastro: cliente?.suframa ?? null,
    usaMenorPreco: ind.usaMenorPreco,
    cabecalhoD,
  });
  const prontos: ItemPronto[] = [];
  const erros: { indice: number; produto: string; erro: ErroCalculo }[] = [];
  for (const v of p.itensValidos) {
    const r = await calcularNovo(cx, ctx, p.industria, ind.nomeIndustria, v);
    if (r.ok) prontos.push(r.item);
    else erros.push({ indice: v.indice, produto: v.produto, erro: r.erro });
  }
  if (erros.length > 0) throw erroDeItens(erros);

  const totais = totaisDosItens(prontos);
  const avisos: PedidoGravado["avisos"] = [...vend.avisos];
  if (semItens) avisos.push(AVISO_SEM_ITENS);
  for (const i of prontos) {
    for (const a of i.avisos) avisos.push({ ...a, produto: i.produto.codigo });
  }
  const oc = p.cab.textos.ped_oc;
  if (oc) {
    const outro = await repo.ocDuplicada(cx, p.cliente, p.industria, oc);
    if (outro) {
      avisos.push({
        codigo: "OC_DUPLICADA",
        mensagem: `A OC ${oc} já está no pedido ${outro} deste cliente nesta indústria.`,
      });
    }
  }

  // ---- numeração: conferência da primeira escrita do processo (RN-84) + número com retry limitado (RN-85)
  const { pedido } = await inserirCabecalhoNumerado(cx, p.sorteios, iniciais, {
    tabela: p.tabela,
    data,
    industria: p.industria,
    cliente: p.cliente,
    transp: p.cab.transp ?? ctx.transportadora ?? 0,
    vendedor: vend.vendedor,
    cliind: p.cab.textos.ped_cliind ?? null,
    situacao,
    descontos: cabecalhoD,
    condpag: p.cab.textos.ped_condpag ?? null,
    tipofrete: p.cab.tipofrete ?? null,
    totliq: totais.liquido,
    totbruto: totais.bruto,
    totalipi: totais.comIpi,
    comprador: p.cab.textos.ped_comprador ?? null,
    emailcomp: p.cab.textos.ped_emailcomp ?? null,
    obs: p.cab.textos.ped_obs ?? null,
    oc: oc ?? null,
    pedindustria: p.cab.textos.ped_pedindustria ?? null,
    canal: p.canal,
  });

  // ---- itens DEPOIS do cabeçalho; o que o banco deixou gravado tem de ser o que o motor mandou
  const lanctos = await inserirItensConferidos(
    cx,
    pedido,
    p.industria,
    prontos,
  );

  await repo.inserirEvento(cx, {
    pedido,
    industria: p.industria,
    tipo: "criado",
    situacaoPara: situacao,
    mudaVenda: ehVenda(situacao),
    versaoAntes: null,
    versaoDepois: 1,
    userId: user.userId,
    userNome: usuario?.nome ?? "",
    venCodigo: vend.vendedor,
    origem: ORIGEM_DO_CANAL[p.canal],
    diff: {
      cabecalho: {
        ped_cliente: p.cliente,
        ped_tabela: p.tabela,
        ped_data: data,
        ped_situacao: situacao,
        descontos: cabecalhoD,
        vendedor: { valor: vend.vendedor, origem: vend.origem },
        ...(excecaoVend.excecao
          ? {
              vendedor_excecao: {
                antes: vendCarteira.vendedor,
                depois: vend.vendedor,
                motivo: excecaoVend.excecao.motivo,
              },
            }
          : {}),
      },
      itens: prontos.map((i, k) => ({
        ite_lancto: lanctos[k],
        produto: i.produto.codigo,
        quantidade: i.calc.quantidade,
        puni: i.calc.puni,
        puniliq: i.calc.puniliq,
        totliquido: i.calc.totliquido,
        camada: i.calc.camada,
        motivo: i.calc.motivo,
        forcado_multiplo: i.forcadoMultiplo,
      })),
      totais,
      ignorados: p.ignorados,
      avisos: avisos.map((a) => a.codigo),
    },
  });

  const resposta = await fecharEResponder(
    cx,
    pedido,
    p.industria,
    avisos,
    p.ignorados,
    ind.pedidoMinimo,
  );
  if (p.rascunhoId !== undefined) {
    await repo.marcarRascunhoGravado(cx, p.rascunhoId, pedido, p.industria, {
      ...resposta,
      [CHAVE_HASH_NO_RASCUNHO]: hashDoConteudo(p),
    });
  }
  return resposta;
}

/**
 * Número do pedido + INSERT do cabeçalho (RN-84/85, contratos 3 e 4 da F5): conferência da sequence na primeira escrita
 * do processo, `ON CONFLICT … DO NOTHING` e novo `nextval` quando o número já existia, no MÁXIMO 3 números por gravação
 * (`sorteios` é compartilhado com o laço de fora). Colisão = sintoma de sequence atrás do máximo (R-02): confere e
 * aborta com 503 em vez de mascarar. Usada por `criarPedido` e `duplicar` (F6): um caminho só.
 */
export async function inserirCabecalhoNumerado(
  cx: Cx,
  sorteios: { n: number },
  iniciais: string,
  dados: Omit<repo.CabecalhoParaGravar, "numero" | "pedido">,
): Promise<{ pedido: string; numero: string }> {
  await conferirNumeracaoUmaVez(cx);
  let conferiuNaColisao = false;
  for (;;) {
    if (sorteios.n >= MAX_TENTATIVAS_NUMERO) {
      await registrarCausaDaFalta(cx);
      throw numeracaoIndisponivel();
    }
    sorteios.n++;
    const numero = await repo.proximoNumero(cx);
    const pedido = montarNumeroPedido(iniciais, numero);
    const gravou = await repo.inserirCabecalho(cx, {
      ...dados,
      numero,
      pedido,
    });
    if (gravou) return { pedido, numero };
    if (!conferiuNaColisao) {
      // I-6: número já ocupado é SINTOMA de sequence atrás do máximo (R-02). Confere AGORA e, se estiver atrás,
      // aborta com erro claro em vez de mascarar com o retry.
      conferiuNaColisao = true;
      const c = await repo.conferirNumeracao(cx);
      if (!c.ok) {
        numeracaoConferida.clear();
        console.error(
          `❌ [pedido] NUMERACAO_INDISPONIVEL: o número ${pedido} já existia e a sequence está atrás do maior em uso ` +
            `(próximo ${c.proximo} ≤ maior ${c.maior}). O serviço NÃO corrige sozinho: peça o setval ao dba (R-02).`,
        );
        throw numeracaoIndisponivel();
      }
    }
    console.warn(
      `⚠️ [pedido] número ${pedido} já existe (tentativa ${sorteios.n}); sorteando outro.`,
    );
  }
}

/**
 * Itens de um pedido NOVO, depois do cabeçalho (a trigger SUFRAMA precisa achá-lo), na ordem dada (`ite_seq` 1, 2, …): cada
 * INSERT é conferido com o motor (RN-16) e qualquer diferença = 500 e ROLLBACK. Devolve os `ite_lancto`, na mesma ordem.
 * Um caminho só para a criação do REP e para o pedido do portal do lojista.
 */
export async function inserirItensConferidos(
  cx: Cx,
  pedido: string,
  industria: number,
  prontos: ItemPronto[],
): Promise<number[]> {
  const lanctos: number[] = [];
  let seq = 0;
  for (const i of prontos) {
    seq++;
    const depois = await repo.inserirItem(
      cx,
      gravarItem(pedido, industria, seq, i),
    );
    const dif = conferirComMotor(depois, {
      ipi: i.calc.ipi,
      st: i.calc.st,
      valcomipi: i.calc.valcomipi,
      valcomst: i.calc.valcomst,
      totliquido: i.calc.totliquido,
      totbruto: i.calc.totbruto,
    });
    if (dif.length > 0) {
      throw divergencia(
        `${pedido} produto ${i.produto.codigo}: ${dif.join("; ")}`,
      );
    }
    lanctos.push(depois.lancto);
  }
  return lanctos;
}

/**
 * Último passo comum: confere AGORA (e não no COMMIT) que cabeçalho = Σ itens. `SET CONSTRAINTS ALL IMMEDIATE`
 * dispara a conferência diferida num comando; no COMMIT o pgpool trocaria o P0001 por XX000 e derrubaria a sessão
 * (F4b §1b). Depois lê o cabeçalho e os itens do jeito que o banco os deixou (R-12).
 */
export async function fecharEResponder(
  cx: Cx,
  pedido: string,
  industria: number,
  avisos: PedidoGravado["avisos"],
  ignorados: string[],
  pedidoMinimo: string | null,
): Promise<PedidoGravado> {
  try {
    await cx.query("SET CONSTRAINTS ALL IMMEDIATE");
  } catch (e) {
    const x = e as { code?: string; message?: string };
    if (x.code === "P0001" && /PEDIDO_CONFERENCIA/.test(x.message ?? "")) {
      throw divergencia(x.message ?? "conferência do banco recusou o pedido");
    }
    if (
      x.code === "P0001" &&
      /PEDIDO_SITUACAO_SEM_EVENTO/.test(x.message ?? "")
    ) {
      throw erroSituacaoSemEvento(x.message ?? "");
    }
    const deEnvio = traduzirErroDeEnvio(e);
    if (deEnvio) throw deEnvio;
    throw e;
  }
  const cab = await repo.lerCabecalho(cx, pedido, industria);
  const itens = await repo.lerItens(cx, pedido, industria);
  const transmissao = await transmissaoDoPedido(cx, pedido, industria, avisos);
  const liq = cab!.liq ?? "0";
  const pm = pedidoMinimoDaIndustria(pedidoMinimo, liq);
  const minimo: PedidoGravado["pedido_minimo"] = pm?.info ?? null;
  if (pm?.aviso) avisos.push({ codigo: "MINIMO_FALTA", mensagem: pm.aviso });
  return {
    ped_pedido: cab!.ped_pedido!,
    ped_industria: industria,
    ped_numero: Number.parseInt(cab!.ped_numero!, 10),
    ped_cliente: Number.parseInt(cab!.ped_cliente!, 10),
    ped_vendedor: Number.parseInt(cab!.ped_vendedor!, 10),
    ped_situacao: cab!.ped_situacao!,
    ped_data: cab!.ped_data!,
    ped_tabela: cab!.ped_tabela!,
    versao: Number.parseInt(cab!.ped_versao!, 10),
    totais: totaisComResumo({
      bruto: cab!.bru ?? "0",
      liquido: liq,
      com_ipi: cab!.ipi ?? "0",
    }),
    itens: itens.map(comoItemGravado),
    avisos,
    pedido_minimo: minimo,
    ignorados,
    transmissao,
  };
}

/**
 * Estado de transmissão do pedido (RN-51, RN-101) lido do último evento. Pedido REABERTO mostra o aviso
 * `PEDIDO_PRECISA_RETRANSMITIR` até a próxima transmissão (RN-103, R-37): é a "marca de retransmissão" visível.
 */
export async function transmissaoDoPedido(
  cx: Cx,
  pedido: string,
  industria: number,
  avisos: PedidoGravado["avisos"],
): Promise<TransmissaoDoPedido> {
  const t = await repo.estadoTransmissao(cx, pedido, industria);
  if (t.estado === "reaberto_precisa_retransmitir") {
    avisos.push({
      codigo: "PEDIDO_PRECISA_RETRANSMITIR",
      mensagem: `Pedido reaberto em ${dataBR((t.reabertoEm ?? "").slice(0, 10))}: precisa ser enviado de novo à indústria.`,
    });
  }
  return {
    estado: t.estado,
    ...(t.ultima ? { ultima: t.ultima } : {}),
    ...(t.reabertoEm ? { reaberto_em: t.reabertoEm } : {}),
  };
}

export const comoItemGravado = (l: Linha): ItemGravado => ({
  ite_lancto: Number.parseInt(l.lancto!, 10),
  ite_seq: l.seq === null ? null : Number.parseInt(l.seq!, 10),
  ite_produto: l.ite_produto!,
  ite_nomeprod: l.ite_nomeprod,
  ite_quant: l.quant!,
  ite_puni: l.puni,
  ite_puniliq: l.puniliq,
  ite_totbruto: l.totbruto,
  ite_totliquido: l.totliquido!,
  ite_valcomipi: l.valcomipi,
  ite_valcomst: l.valcomst,
  ite_ipi: l.ipi,
  ite_st: l.st,
  ite_promocao: l.ite_promocao,
  ite_embuch: l.ite_embuch,
  ite_camada_preco: l.ite_camada_preco!,
  ite_motivo_preco: l.ite_motivo_preco,
  // F8c (aditivo): cascata efetiva D1..D11 e texto, como estão gravados (exibição na grade; nada é recalculado)
  ite_des: [
    l.d1,
    l.d2,
    l.d3,
    l.d4,
    l.d5,
    l.d6,
    l.d7,
    l.d8,
    l.d9,
    l.d10,
    l.d11,
  ].map((x) => x ?? "0"),
  ite_descontos: l.ite_descontos,
});

/** RN-84: antes da primeira escrita do processo, a sequence tem de estar À FRENTE do maior número em uso. */
async function conferirNumeracaoUmaVez(cx: Cx): Promise<void> {
  const r = await cx.query(`SELECT current_schema() AS s`);
  const schema = String(r.rows[0]!.s);
  if (numeracaoConferida.has(schema)) return;
  const c = await repo.conferirNumeracao(cx);
  if (!c.ok) {
    console.error(
      `❌ [pedido] NUMERACAO_INDISPONIVEL: sequence do schema ${schema} atrás do maior número em uso ` +
        `(próximo ${c.proximo} ≤ maior ${c.maior}). O serviço NÃO corrige sozinho: peça o setval ao dba (R-02).`,
    );
    throw numeracaoIndisponivel();
  }
  numeracaoConferida.add(schema);
}

/** Depois de esgotar as tentativas: registra a causa provável (sequence atrás do máximo?) sem corrigir nada. */
async function registrarCausaDaFalta(cx: Cx): Promise<void> {
  try {
    const c = await repo.conferirNumeracao(cx);
    console.error(
      `❌ [pedido] ${MAX_TENTATIVAS_NUMERO} números seguidos já existiam. Sequence: próximo ${c.proximo}, maior em uso ${c.maior}` +
        (c.ok
          ? "."
          : " — SEQUENCE ATRÁS DO MÁXIMO (R-02): pedir o setval ao dba."),
    );
  } catch {
    /* só diagnóstico */
  }
}

/** Chave, dentro de `rsc_resposta`, do hash do conteúdo que gerou o pedido (só criação; sai antes de qualquer replay). */
const CHAVE_HASH_NO_RASCUNHO = "_corpo";

/** Hash do conteúdo NORMALIZADO da criação (cabeçalho + itens já validados; sem as chaves ignoradas). */
function hashDoConteudo(p: ParamsCriacao): string {
  return createHash("sha256")
    .update(
      JSON.stringify({
        cab: p.cab,
        itens: p.itensValidos.map(({ ignorados: _i, ...resto }) => resto),
      }),
    )
    .digest("hex");
}

/** JSON canônico (chaves em ordem, em qualquer profundidade) para o hash do conteúdo de uma EDIÇÃO. */
function canonicoParaHash(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonicoParaHash).join(",")}]`;
  if (v !== null && typeof v === "object") {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonicoParaHash(o[k])}`)
      .join(",")}}`;
  }
  return JSON.stringify(v) ?? "null";
}
const hashDoPatch = (patch: PedidoPatch): string =>
  createHash("sha256").update(canonicoParaHash(patch)).digest("hex");

/**
 * Abre o rascunho que a gravação vai consumir (RN-63) DEPOIS de K1..K3 (RN-57 6a). Confere o TIPO e, na edição,
 * o PEDIDO (I-4): rascunho de outra operação ou de outro pedido não vira "sucesso" nem é re-apontado.
 * Devolve a resposta persistida quando já foi gravado (replay); `null` quando está aberto e pode ser consumido.
 */
async function abrirRascunhoParaConsumir(
  cx: Cx,
  userId: number,
  id: string,
  tipo: "novo" | "edicao",
  alvo?: { pedido: string; industria: number },
  hashCorpo?: string,
): Promise<PedidoGravado | null> {
  const rsc = await repo.lerRascunhoDoDono(cx, id, userId, true);
  if (!rsc) throw rascunhoNaoEncontrado();
  const alvoErrado =
    tipo === "edicao" &&
    alvo !== undefined &&
    (rsc.pedido !== alvo.pedido ||
      Number.parseInt(rsc.industria ?? "-1", 10) !== alvo.industria);
  if (rsc.tipo !== tipo || alvoErrado) {
    throw new ErroPedido(
      "ENTRADA_INVALIDA",
      "O rascunho informado não é desta operação" +
        (tipo === "edicao" ? " nem deste pedido." : "."),
      400,
      {
        campos: [
          { campo: "rascunhoId", mensagem: "Rascunho de outra operação." },
        ],
      },
    );
  }
  if (rsc.estado === "gravado") {
    const { [CHAVE_HASH_NO_RASCUNHO]: hashGravado, ...gravado } = JSON.parse(
      rsc.resposta!,
    ) as PedidoGravado & { [CHAVE_HASH_NO_RASCUNHO]?: string };
    // F7.1 (parecer I-1): replay só para o MESMO conteúdo. Conteúdo diferente num rascunho que já virou pedido NÃO devolve o
    // pedido antigo em silêncio (o que o REP digitou sumiria): 409 com o pedido gravado, para a tela avisar e oferecer abri-lo.
    // Rascunho gravado antes desta regra (sem hash) ou chamada sem hash (edição): comportamento anterior.
    if (
      hashCorpo !== undefined &&
      hashGravado !== undefined &&
      hashGravado !== hashCorpo
    ) {
      throw new ErroPedido(
        "RASCUNHO_JA_GRAVADO",
        tipo === "edicao"
          ? `Esta alteração já foi gravada no pedido ${gravado.ped_pedido} (versão ${gravado.versao}). O que você digitou agora NÃO foi gravado: recarregue o pedido e continue a partir da versão gravada.`
          : `Este rascunho já virou o pedido ${gravado.ped_pedido} com outro conteúdo. O que você digitou agora NÃO foi gravado: abra o pedido gravado ou grave este conteúdo como um pedido novo.`,
        409,
        {
          pedido: {
            ped_pedido: gravado.ped_pedido,
            ped_industria: gravado.ped_industria,
            versao: gravado.versao,
          },
        },
      );
    }
    return { ...gravado, replay: true };
  }
  if (rsc.estado !== "aberto") {
    throw new ErroPedido(
      "RASCUNHO_ENCERRADO",
      "Este rascunho já foi gravado ou descartado.",
      409,
    );
  }
  return null;
}

/** Rascunho que não aceita mais escrita. Se virou pedido, diz QUAL (número) para a tela oferecer abri-lo (4ª revisão, C-11). */
function erroRascunhoEncerrado(rsc: Record<string, string | null>): ErroPedido {
  if (rsc.estado === "gravado" && rsc.resposta) {
    try {
      const r = JSON.parse(rsc.resposta) as PedidoGravado;
      return new ErroPedido(
        "RASCUNHO_ENCERRADO",
        `Este rascunho já virou o pedido ${r.ped_pedido}.`,
        409,
        {
          pedido: {
            ped_pedido: r.ped_pedido,
            ped_industria: r.ped_industria,
            versao: r.versao,
          },
        },
      );
    } catch {
      /* resposta ilegível: cai na mensagem genérica */
    }
  }
  return new ErroPedido(
    "RASCUNHO_ENCERRADO",
    "Este rascunho já foi descartado.",
    409,
  );
}

export const rascunhoNaoEncontrado = (): ErroPedido =>
  new ErroPedido("RASCUNHO_NAO_ENCONTRADO", "Rascunho não encontrado.", 404);

/* ================================== editar =================================== */

/** Allowlist do `montarSet` na edição: o NOME da coluna sempre sai daqui, nunca do corpo. */
export const COLUNAS_EDITAVEIS: readonly string[] = [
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
  "ped_tipofrete",
  "ped_cliind",
  "ped_vendedor",
];

interface Mudanca {
  coluna: string;
  de: string | null;
  para: string | null;
}

/**
 * Chave `(ped_pedido, ped_industria)` e versão que o cliente viu (`If-Match`) — a mesma validação de toda operação sobre
 * pedido existente (editar e ciclo de vida): chave mal formada = 400, versão ausente = 428, malformada = 400.
 */
export function validarChaveEVersao(
  chave: { pedido: string; industria: number | string },
  versao: number | string | null | undefined,
): { pedido: string; industria: number; versaoEsperada: number } {
  const { pedido, industria } = validarChave(chave);
  if (versao === undefined || versao === null || versao === "") {
    throw new ErroPedido(
      "VERSAO_OBRIGATORIA",
      "Recarregue o pedido antes de alterar.",
      428,
    );
  }
  const versaoEsperada = Number.parseInt(String(versao), 10);
  if (
    !/^\d{1,9}$/.test(String(versao)) ||
    !Number.isSafeInteger(versaoEsperada)
  ) {
    throw new ErroPedido(
      "ENTRADA_INVALIDA",
      "A versão do pedido está inválida.",
      400,
    );
  }
  return { pedido, industria, versaoEsperada };
}

/** Chave `(ped_pedido, ped_industria)` (sem `TRIM`, RN-50): número de 1 a 10 letras/dígitos e indústria inteira positiva. */
export function validarChave(chave: {
  pedido: string;
  industria: number | string;
}): { pedido: string; industria: number } {
  if (
    typeof chave?.pedido !== "string" ||
    !/^[A-Za-z0-9]{1,10}$/.test(chave.pedido)
  ) {
    throw new ErroPedido(
      "ENTRADA_INVALIDA",
      "O número do pedido está inválido.",
      400,
    );
  }
  return {
    pedido: chave.pedido,
    industria: inteiroDoCorpo(chave.industria, "ped_industria"),
  };
}

/**
 * `editarPedido(req, chave, versao, patch)` — chave `(ped_pedido, ped_industria)` SEM `TRIM`.
 * "Em branco preserva" (`montarSet`); itens por DIFERENÇA; item não tocado não é recalculado (D-08/D-47); o total só
 * muda pela VARIAÇÃO dos itens tocados (RN-72, D-38 revista). `versao` = a que o cliente viu (ETag); 0 linhas = 409.
 */
export async function editarPedido(
  req: Request,
  chave: { pedido: string; industria: number | string },
  versao: number | string | null | undefined,
  patch: PedidoPatch,
  opcoes: OpcoesEdicao = {},
): Promise<PedidoGravado> {
  const user = exigirTenantDeEscrita(req);
  if (
    opcoes.rascunhoId !== undefined &&
    !idDeRascunhoValido(opcoes.rascunhoId)
  ) {
    throw new ErroPedido(
      "ENTRADA_INVALIDA",
      "O identificador do rascunho está inválido.",
      400,
    );
  }
  const { pedido, industria, versaoEsperada } = validarChaveEVersao(
    chave,
    versao,
  );
  if (patch === null || typeof patch !== "object") {
    throw new ErroPedido(
      "ENTRADA_INVALIDA",
      "A alteração do pedido está inválida.",
      400,
    );
  }
  const cab = lerCabecalhoDoCorpo(patch);
  const ignorados = chavesIgnoradas(patch, CHAVES_EDICAO);
  const limpar = Array.isArray(patch.limpar) ? patch.limpar : [];
  for (const c of limpar) {
    if (!(COLUNAS_LIMPAVEIS as readonly string[]).includes(c)) {
      throw new ErroPedido(
        "ENTRADA_INVALIDA",
        `O campo ${String(c)} não pode ser apagado por "limpar".`,
        400,
      );
    }
  }
  for (const c of limpar) {
    const valor = (patch as Record<string, unknown>)[c];
    if (typeof valor === "string" && valor.trim() !== "") {
      throw new ErroPedido(
        "ENTRADA_INVALIDA",
        `O campo ${c} veio com valor e também em "limpar": escolha um.`,
        400,
      );
    }
  }
  const ops = patch.itens ?? {};
  const validar = (
    lista: unknown,
    quer: "novo" | "existente",
  ): ItemValido[] => {
    if (lista === undefined) return [];
    if (!Array.isArray(lista)) {
      throw new ErroPedido(
        "ENTRADA_INVALIDA",
        "O campo itens está inválido: informe listas.",
        400,
      );
    }
    return (lista as ItemEntrada[]).map((it, i) => validarItem(it, i, quer));
  };
  const incluir = validar(ops.incluir, "novo");
  const alterar = validar(ops.alterar, "existente");
  const remover = (Array.isArray(ops.remover) ? ops.remover : []).map((n) =>
    inteiroDoCorpo(n, "itens.remover"),
  );
  for (const iv of [...incluir, ...alterar]) ignorados.push(...iv.ignorados);
  if (
    new Set([...alterar.map((a) => a.lancto!), ...remover]).size !==
    alterar.length + remover.length
  ) {
    throw new ErroPedido(
      "ENTRADA_INVALIDA",
      "O mesmo item aparece mais de uma vez em itens.alterar/itens.remover.",
      400,
    );
  }
  if (ignorados.length > 0) {
    console.warn(
      `⚠️ [pedido] editar ${pedido}/${industria}: campos do corpo ignorados (userId ${user.userId}): ${ignorados.join(", ")}`,
    );
  }

  try {
    return await emTransacao(req, (cx) =>
      comIdempotencia(cx, user.userId, opcoes.idempotencia, 200, () =>
        gravarEdicao(req, cx, user, {
          pedido,
          industria,
          versaoEsperada,
          cab,
          limpar,
          incluir,
          alterar,
          remover,
          ignorados,
          rascunhoId: opcoes.rascunhoId,
          hashCorpo: hashDoPatch(patch),
        }),
      ),
    );
  } catch (e) {
    if (erroDeConexao(e))
      console.error(
        "❌ [pedido] conexão perdida ao editar:",
        (e as Error).message,
      );
    throw traduzirErroPg(e);
  }
}

interface ParamsEdicao {
  pedido: string;
  industria: number;
  versaoEsperada: number;
  cab: CabecalhoValido;
  limpar: string[];
  incluir: ItemValido[];
  alterar: ItemValido[];
  remover: number[];
  ignorados: string[];
  rascunhoId?: string;
  /** hash do patch (só para comparar com o rascunho já gravado: replay × 409). */
  hashCorpo?: string;
}

/**
 * O pedido ainda aceita mudança? Transmitido exige Reabrir (D-20, RN-103) e envio por e-mail em curso trava a edição (F10e-3,
 * spec §4.3.5: o PDF e o hash já foram tirados). Um lugar só para a edição e para a troca de cliente (Onda 1 B2).
 */
export async function exigirPedidoEditavel(
  cx: Cx,
  pedido: string,
  industria: number,
): Promise<void> {
  // D-31: a origem consolidada (`U`) não se altera — os itens dela já estão no mestre; mexer aqui desalinharia os dois.
  if (await repo.consolidacaoInstalada(cx)) {
    const mestre = await repo.mestreDaOrigem(cx, pedido, industria);
    const cab = await repo.lerCabecalho(cx, pedido, industria);
    if ((cab?.ped_situacao ?? "").trim() === "U") {
      throw new ErroPedido(
        "PEDIDO_CONSOLIDADO",
        `Este pedido foi consolidado${mestre ? ` no pedido ${mestre}` : " em outro pedido"} e não se altera mais. Altere o pedido${mestre ? ` ${mestre}` : " que o recebeu"} ou use «Desfazer consolidação» nele.`,
        409,
      );
    }
  }
  const tx = await repo.estadoTransmissao(cx, pedido, industria);
  if (tx.estado === "transmitido") {
    const canal = tx.ultima?.canal ?? "";
    const simulado =
      canal === "email_sistema" &&
      (await repo.ultimaTransmissaoSimulada(cx, pedido, industria));
    throw new ErroPedido(
      "PEDIDO_TRANSMITIDO",
      `Este pedido já foi enviado à indústria em ${dataBR((tx.ultima?.em ?? "").slice(0, 10))} (${ROTULO_CANAL[canal] ?? canal}${simulado ? " — simulado, nenhum e-mail saiu de verdade" : ""}). Para alterar, use Reabrir: depois ele precisa ser enviado de novo.`,
      409,
    );
  }

  // ---- F10e-3 (spec §4.3.5): enquanto o e-mail está sendo enviado o pedido não muda (o PDF e o hash já foram tirados)
  if (await repo.envioEmCurso(cx, pedido, industria)) {
    throw new ErroPedido(
      "ENVIO_EM_ANDAMENTO",
      "Este pedido está sendo enviado à indústria neste momento. Aguarde o resultado para alterá-lo.",
      409,
    );
  }
}

async function gravarEdicao(
  req: Request,
  cx: Cx,
  user: { userId: number; role: string | undefined },
  p: ParamsEdicao,
): Promise<PedidoGravado> {
  // ---- K3: existe, é do operador, indústria no escopo — mesma conexão; trava a linha do cabeçalho
  const escopo = await escopoDeCarteira(
    user.userId,
    user.role,
    cx as unknown as LeitorSql,
    opcoesDeEscopo(req),
  );
  await exigirPedidoVisivel(req, cx, escopo, user, p.pedido, p.industria, true);

  const atual = (await repo.lerCabecalho(cx, p.pedido, p.industria))!;

  // ---- rascunho que esta edição consome: depois do escopo (RN-57 6a), com tipo e pedido conferidos (I-4)
  if (p.rascunhoId !== undefined) {
    const jaGravado = await abrirRascunhoParaConsumir(
      cx,
      user.userId,
      p.rascunhoId,
      "edicao",
      { pedido: p.pedido, industria: p.industria },
      p.hashCorpo,
    );
    if (jaGravado) return jaGravado;
  }

  // ---- versão ANTES das regras (RN-57 6b, I-5): o cabeçalho já está travado; quem tem versão velha recebe 409,
  //      não um 404/422 calculado sobre o estado novo. O `WHERE ped_versao` do UPDATE segue como segunda trava.
  if (Number.parseInt(atual.ped_versao!, 10) !== p.versaoEsperada) {
    throw await erroDeVersao(cx, p.pedido, p.industria, atual);
  }

  const itensAtuais = await repo.lerItens(cx, p.pedido, p.industria, true);
  const porLancto = new Map(
    itensAtuais.map((l) => [Number.parseInt(l.lancto!, 10), l]),
  );

  await exigirPedidoEditavel(cx, p.pedido, p.industria);

  // ---- cabeçalho: só o que MUDOU (em branco preserva; só `limpar` apaga)
  if (p.cab.industria !== undefined && p.cab.industria !== p.industria) {
    throw new ErroPedido(
      "INDUSTRIA_IMUTAVEL",
      "Este pedido já tem produtos da indústria. Para outra indústria, use Duplicar.",
      422,
    );
  }
  if (
    p.cab.cliente !== undefined &&
    String(p.cab.cliente) !== atual.ped_cliente
  ) {
    throw new ErroPedido(
      "USE_TROCAR_CLIENTE",
      "Para trocar o cliente use «Trocar cliente»: o sistema recalcula os preços para o cliente novo e mostra a diferença antes de gravar.",
      422,
    );
  }
  const mudancas: Mudanca[] = [];
  const corpo: Record<string, unknown> = {};
  const mudou = (
    coluna: string,
    novo: string | null,
    numerico = false,
  ): void => {
    const antes = atual[coluna] ?? null;
    const igual = numerico
      ? decimaisIguais(antes, novo)
      : (antes ?? "") === (novo ?? "");
    if (igual) return;
    corpo[coluna] = novo;
    mudancas.push({ coluna, de: antes, para: novo });
  };
  if (p.cab.tabela !== undefined && p.cab.tabela !== atual.ped_tabela) {
    if (!(await repo.tabelaExiste(cx, p.industria, p.cab.tabela))) {
      throw new ErroPedido(
        "TABELA_INEXISTENTE",
        `A tabela ${p.cab.tabela} não existe para a indústria.`,
        422,
      );
    }
    mudou("ped_tabela", p.cab.tabela);
  }
  if (p.cab.data !== undefined) {
    const hoje = await repo.hojeNoBrasil(cx);
    const d = dataDoPedido(p.cab.data, hoje);
    if (d !== undefined) mudou("ped_data", d);
  }
  COLUNAS_DESCONTO_CABECALHO.forEach((col, i) => {
    const v = p.cab.descontos[i];
    if (v !== undefined) mudou(col, v, true);
  });
  for (const [col, v] of Object.entries(p.cab.textos))
    if (v !== undefined) mudou(col, v);
  if (p.cab.transp !== undefined) {
    if (!(await repo.transportadoraExiste(cx, p.cab.transp))) {
      throw new ErroPedido(
        "TRANSPORTADORA_INEXISTENTE",
        `A transportadora ${p.cab.transp} não existe no cadastro.`,
        422,
      );
    }
    mudou("ped_transp", String(p.cab.transp), true);
  }
  if (p.cab.tipofrete !== undefined) mudou("ped_tipofrete", p.cab.tipofrete);
  // VR-2: vendedor de exceção na edição (só master/gerência, com motivo, vendedor ativo); sem pedido de troca nada muda
  let excecaoVendedor: {
    antes: number;
    depois: number;
    motivo: string;
  } | null = null;
  if (p.cab.vendedor !== undefined) {
    const gravadoVend = Number.parseInt(atual.ped_vendedor!, 10);
    const r = await resolverExcecaoDeVendedor(
      cx,
      user.role,
      p.cab,
      gravadoVend,
    );
    if (r.excecao) {
      mudou("ped_vendedor", String(r.vendedor), true);
      excecaoVendedor = {
        antes: gravadoVend,
        depois: r.vendedor,
        motivo: r.excecao.motivo,
      };
    }
  }
  const limpas: string[] = [];
  for (const col of p.limpar) {
    if (atual[col] !== null && atual[col] !== undefined && atual[col] !== "") {
      limpas.push(col);
      mudancas.push({ coluna: col, de: atual[col] ?? null, para: null });
    }
  }

  // ---- itens por DIFERENÇA
  const precisaContexto = p.incluir.length > 0;
  const cliente = await repo.lerCliente(
    cx,
    Number.parseInt(atual.ped_cliente!, 10),
  );
  const suframa = clienteEhSuframa(cliente?.suframa ?? null);
  const varLiq: (string | null)[] = [];
  const varBruto: (string | null)[] = [];
  const varIpi: (string | null)[] = [];
  const avisos: PedidoGravado["avisos"] = [];
  const erros: { indice: number; produto: string; erro: ErroCalculo }[] = [];

  interface Atualizacao {
    lancto: number;
    produto: string;
    antes: Linha;
    colunas: { coluna: string; valor: unknown; numerico?: boolean }[];
    esperado: Parameters<typeof conferirComMotor>[1];
    tipo: string;
    /** F7 rev. 7 (M-2): a edição escreve DINHEIRO (quantidade, preço, desconto)? Só complemento/texto = false. */
    dinheiro: boolean;
    /** Bruto escrito no item (E3/E4) e variação de bruto do motor, para o bruto FINAL do item (M-1). */
    brutoEscrito: string | null;
    deltaBruto: string | null;
  }
  const atualizacoes: Atualizacao[] = [];
  for (const a of p.alterar) {
    const antes = porLancto.get(a.lancto!);
    if (!antes) {
      throw new ErroPedido(
        "ITEM_NAO_ENCONTRADO",
        "Item não encontrado neste pedido.",
        404,
      );
    }
    if (a.recalcularImpostos) {
      erros.push({
        indice: a.indice,
        produto: antes.ite_produto!,
        erro: {
          codigo: "NAO_IMPLEMENTADO_F2A",
          mensagem: `Produto ${antes.ite_produto}: "Atualizar IPI/ST" ainda não está disponível.`,
          http: 422,
        },
      });
      continue;
    }
    const gravado = gravadoDe(antes);
    // I-1: a MESMA quantidade, sem ação de preço, NÃO é toque (RN-70 b exige quantidade NOVA): a grade que reenvia a
    // linha inteira não pode congelar o unitário nem mexer no total (AC-13b mede 1.517 pedidos / −R$ 112,47 nisso).
    let entradaMotor = a.motor;
    const acaoPreco =
      entradaMotor.bruto_informado !== undefined ||
      entradaMotor.liquido_informado !== undefined ||
      (entradaMotor.descontos_informados ?? null) !== null ||
      entradaMotor.forcar_descontos === true ||
      entradaMotor.promocao !== undefined;
    const qtdInformada = entradaMotor.quantidade as string | undefined;
    const qtdMuda =
      qtdInformada !== undefined && !decimaisIguais(qtdInformada, antes.quant);
    if (qtdInformada !== undefined && !qtdMuda && !acaoPreco) {
      entradaMotor = { ...entradaMotor, quantidade: undefined };
    }
    // I-3: múltiplo de embalagem também na quantidade de item EXISTENTE (D-17), com `forcar_multiplo` registrado.
    let forcouMultiplo = false;
    if (qtdMuda) {
      const emb = antes.embalagem ? Number.parseInt(antes.embalagem, 10) : null;
      const prox = proximoMultiplo(qtdInformada!, emb);
      if (prox !== null && !a.forcarMultiplo) {
        erros.push({
          indice: a.indice,
          produto: antes.ite_produto!,
          erro: {
            codigo: "MULTIPLO_EMBALAGEM",
            mensagem: `Produto ${antes.ite_produto}: quantidade ${canonico(qtdInformada!)} não é múltiplo da embalagem (${emb}); o próximo múltiplo é ${prox}. Confirme para gravar assim.`,
            http: 422,
          },
        });
        continue;
      }
      forcouMultiplo = prox !== null;
    }
    const r = calcularItemExistente(entradaMotor, {
      produto: antes.ite_produto!,
      gravado,
      suframa,
    });
    if (!r.ok) {
      erros.push({
        indice: a.indice,
        produto: antes.ite_produto!,
        erro: r.erro,
      });
      continue;
    }
    const e = r.valor;
    for (const av of e.avisos)
      avisos.push({ ...av, ite_lancto: a.lancto, produto: antes.ite_produto! });
    const colunas: Atualizacao["colunas"] = [];
    const comp = a.motor.complemento;
    if (
      comp !== undefined &&
      comp !== null &&
      comp !== (antes.ite_embuch ?? "")
    ) {
      colunas.push({ coluna: "ite_embuch", valor: comp });
    }
    const w = e.escreve;
    // EI (raspa R3b): só o IPI/ST mudou — quantidade e total ficam como estão (nem reescritos: o legado guarda double)
    const soImposto = e.tipo === "EI";
    if (w) {
      if (!soImposto)
        colunas.push({
          coluna: "ite_quant",
          valor: w.quantidade,
          numerico: true,
        });
      if (w.totbruto !== null)
        colunas.push({
          coluna: "ite_totbruto",
          valor: w.totbruto,
          numerico: true,
        });
      if (!soImposto)
        colunas.push({
          coluna: "ite_totliquido",
          valor: w.totliquido,
          numerico: true,
        });
      if (w.ipi !== undefined)
        colunas.push({ coluna: "ite_ipi", valor: w.ipi, numerico: true });
      if (w.st !== undefined)
        colunas.push({ coluna: "ite_st", valor: w.st, numerico: true });
      if (w.valcomipi !== null)
        colunas.push({
          coluna: "ite_valcomipi",
          valor: w.valcomipi,
          numerico: true,
        });
      if (w.valcomst !== null)
        colunas.push({
          coluna: "ite_valcomst",
          valor: w.valcomst,
          numerico: true,
        });
      if (w.puni !== undefined) {
        colunas.push({ coluna: "ite_puni", valor: w.puni, numerico: true });
        colunas.push({
          coluna: "ite_puniliq",
          valor: w.puniliq,
          numerico: true,
        });
        (w.des ?? []).forEach((d, k) =>
          colunas.push({ coluna: `ite_des${k + 1}`, valor: d, numerico: true }),
        );
        colunas.push({
          coluna: "ite_desc_promo_cliente",
          valor: w.desc_promo_cliente,
          numerico: true,
        });
        colunas.push({ coluna: "ite_promocao", valor: w.promocao });
        colunas.push({ coluna: "ite_camada_preco", valor: w.camada });
        colunas.push({
          coluna: "ite_forcado_descontos",
          valor: w.forcado === true,
        });
        colunas.push({ coluna: "ite_descontos", valor: w.descontos_texto });
        colunas.push({
          coluna: "ite_motivo_preco",
          valor: (w.motivo ?? "").slice(0, 200),
        });
        colunas.push({ coluna: "ite_editado_mao", valor: true });
      }
    }
    if (forcouMultiplo && colunas.length > 0) {
      colunas.push({ coluna: "ite_forcado_multiplo", valor: true });
    }
    if (colunas.length === 0) continue; // nada tocado de fato: NENHUM UPDATE (RN-71)
    if (e.deltas) {
      varLiq.push(e.deltas.totliq);
      varBruto.push(e.deltas.totbruto);
      varIpi.push(e.deltas.totalipi);
    }
    atualizacoes.push({
      lancto: a.lancto!,
      produto: antes.ite_produto!,
      antes,
      colunas,
      tipo: e.tipo,
      dinheiro: w !== null,
      brutoEscrito: w?.totbruto ?? null,
      deltaBruto: e.deltas?.totbruto ?? null,
      esperado: {
        ipi: w?.ipi ?? antes.ipi ?? null,
        st: w?.st ?? antes.st ?? null,
        valcomipi: w?.valcomipi ?? antes.valcomipi ?? null,
        valcomst: w?.valcomst ?? antes.valcomst ?? null,
        totliquido: w ? w.totliquido : (antes.totliquido ?? null),
        totbruto: w?.totbruto ?? antes.totbruto ?? null,
      },
    });
  }

  // incluídos (item NOVO: política atual, como na criação)
  const novos: ItemPronto[] = [];
  if (precisaContexto) {
    const industriaInfo = await repo.lerIndustria(cx, p.industria);
    const hoje = await repo.hojeNoBrasil(cx);
    const cabecalhoD = COLUNAS_DESCONTO_CABECALHO.map((col, i) => {
      const v = p.cab.descontos[i];
      return v !== undefined ? v : (atual[col] ?? "0");
    });
    const ctx = await carregarContextoDePreco(cx, {
      hoje,
      cliente: Number.parseInt(atual.ped_cliente!, 10),
      industria: p.industria,
      tabela: p.cab.tabela ?? atual.ped_tabela!,
      situacao: atual.ped_situacao!,
      suframaDoCadastro: cliente?.suframa ?? null,
      usaMenorPreco: industriaInfo?.usaMenorPreco ?? false,
      cabecalhoD,
      dataPromo: atual.ped_data ?? undefined,
    });
    for (const v of p.incluir) {
      const r = await calcularNovo(
        cx,
        ctx,
        p.industria,
        industriaInfo?.nome ?? "",
        v,
      );
      if (r.ok) {
        novos.push(r.item);
        varLiq.push(r.item.calc.totliquido);
        varBruto.push(r.item.calc.totbruto);
        varIpi.push(r.item.calc.valcomipi);
        for (const a of r.item.avisos)
          avisos.push({ ...a, produto: r.item.produto.codigo });
      } else {
        erros.push({ indice: v.indice, produto: v.produto, erro: r.erro });
      }
    }
  }

  // removidos: a linha INTEIRA vai ao evento; a variação leva o que ela valia (NULL de bruto → arred2(puni) × qtd)
  const removidos: Linha[] = [];
  for (const lancto of p.remover) {
    const antes = porLancto.get(lancto);
    if (!antes)
      throw new ErroPedido(
        "ITEM_NAO_ENCONTRADO",
        "Item não encontrado neste pedido.",
        404,
      );
    removidos.push(antes);
    const v = variacaoDeRemocao(gravadoDe(antes)); // aritmética de dinheiro só no motor (M-6)
    varLiq.push(v.totliq);
    varBruto.push(v.totbruto);
    varIpi.push(v.totalipi);
    if ((antes.qtdfat && antes.qtdfat !== "0") || antes.ite_faturado === "S") {
      avisos.push({
        codigo: "ITEM_FATURADO_REMOVIDO",
        mensagem: `Produto ${antes.ite_produto}: o item removido tinha faturamento; o item novo não herda essa informação.`,
        produto: antes.ite_produto!,
      });
    }
  }
  if (erros.length > 0) throw erroDeItens(erros);

  const itensMudaram =
    atualizacoes.length > 0 || novos.length > 0 || removidos.length > 0;
  const mudouAlgo = mudancas.length > 0 || itensMudaram;

  // [HAMILTON, 10ª leva, item 1] ficar sem nenhum item por uma edição NÃO bloqueia (antes: 422 `SEM_ITENS`, D-17 a): grava,
  // com o cabeçalho = Σ itens = 0,00, e AVISA.
  let ficaVazio = false;
  if (itensMudaram) {
    const ficam = itensAtuais.length - removidos.length + novos.length;
    ficaVazio = ficam === 0;
    if (ficaVazio) avisos.push(AVISO_SEM_ITENS);
  }

  // ---- nada a gravar: devolve o estado atual (e confere a versão, para não mentir sobre o que o cliente viu)
  if (!mudouAlgo) {
    if (Number.parseInt(atual.ped_versao!, 10) !== p.versaoEsperada) {
      throw await erroDeVersao(cx, p.pedido, p.industria, atual);
    }
    const industriaInfo = await repo.lerIndustria(cx, p.industria);
    const resposta = await responderSemGravar(
      cx,
      p,
      avisos,
      industriaInfo?.pedidoMinimo ?? null,
    );
    if (p.rascunhoId !== undefined) {
      await repo.marcarRascunhoGravado(
        cx,
        p.rascunhoId,
        p.pedido,
        p.industria,
        {
          ...resposta,
          [CHAVE_HASH_NO_RASCUNHO]: p.hashCorpo,
        },
      );
    }
    return resposta;
  }

  // ---- totais pela VARIAÇÃO dos itens tocados (RN-72); coluna sem variação NÃO é escrita
  const novoLiq = aplicarVariacaoCabecalho(atual.liq ?? "0", varLiq);
  const novoBruto = aplicarVariacaoCabecalho(atual.bru ?? "0", varBruto);
  const novoIpi = aplicarVariacaoCabecalho(atual.ipi ?? "0", varIpi);
  const totais: { coluna: string; de: string | null; para: string }[] = [];
  // F7 rev. 6/8 (decisão do Hamilton, muda a D-38 b): ao EDITAR DINHEIRO de itens de pedido LEGADO (`v1`) cujo cabeçalho DIVERGE da
  // soma dos itens em LÍQUIDO ou BRUTO, esses dois totais passam a ser a SOMA REAL DOS ITENS QUE FICAM, lida DEPOIS da edição (valor
  // final de cada item, M-1), e não mais "preservar a divergência e aplicar só a variação" (que chegava a gravar total NEGATIVO). A
  // D-38 b segue valendo quando o cabeçalho já é igual à soma, em pedido do V2 e em edição que não toca dinheiro (só texto, M-2).
  // O IPI (`ped_totalipi`) NUNCA entra no recálculo (rev. 8, decisão do Hamilton): tem dois sentidos no legado (imposto × total com
  // imposto, R5/D-18) e segue SEMPRE pela variação da edição, em V2 e legado (AC-84). Sem nenhum item, as TRÊS colunas zeram.
  const mexeuEmDinheiro =
    novos.length > 0 ||
    removidos.length > 0 ||
    atualizacoes.some((u) => u.dinheiro);
  const leitura =
    mexeuEmDinheiro && !ficaVazio && atual.ped_canal_criacao === "v1"
      ? await repo.leituraDoLegado(cx, p.pedido, p.industria)
      : null;
  const recalcularLegado = leitura?.diverge === true;
  let pisoAplicado = false;
  const piso = (t: string): string => {
    if (!t.startsWith("-")) return t;
    pisoAplicado = true; // defesa: nunca negativo (o evento registra `piso_aplicado` quando atua)
    return "0.00";
  };
  if (ficaVazio) {
    // F7 rev. 5 (parecer I-1): sem NENHUM item, o pedido vale 0,00. A variação (D-38 b) preservaria a divergência de um pedido
    // LEGADO (cabeçalho ≠ Σ itens) e deixaria o vazio com total ≠ 0, até NEGATIVO (MF001191/8: −4.644,21). Zera os três totais,
    // também em `v1` (onde a trigger de conferência não vale); o evento registra o antes/depois em `totais`.
    totais.push(
      { coluna: "ped_totliq", de: atual.liq, para: "0.00" },
      { coluna: "ped_totbruto", de: atual.bru, para: "0.00" },
      { coluna: "ped_totalipi", de: atual.ipi, para: "0.00" },
    );
  } else {
    if (recalcularLegado && leitura) {
      // valor FINAL de cada item que fica: não tocado = o gravado; alterado = o que será escrito; novo = o calculado
      const removidosSet = new Set(
        removidos.map((r) => Number.parseInt(r.lancto!, 10)),
      );
      const alteradosPor = new Map(atualizacoes.map((u) => [u.lancto, u]));
      const finais: { totliquido: string; totbruto: string }[] = [];
      for (const l of itensAtuais) {
        const n = Number.parseInt(l.lancto!, 10);
        if (removidosSet.has(n)) continue;
        const efetivo = leitura.brutoEfetivoPorLancto.get(n) ?? "0";
        const u = alteradosPor.get(n);
        if (!u) {
          finais.push({ totliquido: l.totliquido ?? "0", totbruto: efetivo });
        } else {
          finais.push({
            totliquido: u.esperado.totliquido ?? "0",
            totbruto:
              u.brutoEscrito ??
              aplicarVariacaoCabecalho(efetivo, [u.deltaBruto, "0"])!,
          });
        }
      }
      for (const i of novos) {
        finais.push({
          totliquido: i.calc.totliquido,
          totbruto: i.calc.totbruto,
        });
      }
      const soma = (v: (string | null)[]): string =>
        piso(aplicarVariacaoCabecalho("0", [...v, "0"])!);
      totais.push(
        {
          coluna: "ped_totliq",
          de: atual.liq,
          para: soma(finais.map((f) => f.totliquido)),
        },
        {
          coluna: "ped_totbruto",
          de: atual.bru,
          para: soma(finais.map((f) => f.totbruto)),
        },
      );
    } else {
      if (novoLiq !== null)
        totais.push({
          coluna: "ped_totliq",
          de: atual.liq,
          para: piso(novoLiq),
        });
      if (novoBruto !== null)
        totais.push({
          coluna: "ped_totbruto",
          de: atual.bru,
          para: piso(novoBruto),
        });
    }
    // IPI: SEMPRE pela variação (rev. 8); piso 0,00 também aqui (I-4 da rev. 7: nunca negativo)
    if (novoIpi !== null)
      totais.push({
        coluna: "ped_totalipi",
        de: atual.ipi,
        para: piso(novoIpi),
      });
  }

  // ---- UM UPDATE de cabeçalho (primeiro, para a trava de versão valer antes de tocar qualquer item)
  const set = montarSet(corpo, COLUNAS_EDITAVEIS, { startIndex: 4 });
  const params: unknown[] = [
    p.pedido,
    p.industria,
    p.versaoEsperada,
    ...set.params,
  ];
  const partes: string[] = set.tocou ? [set.setSql] : [];
  for (const c of limpas) partes.push(`${c} = NULL`);
  for (const t of totais) {
    params.push(t.para);
    partes.push(`${t.coluna} = $${params.length}::numeric`);
  }
  partes.push("ped_versao = ped_versao + 1");
  const up = await cx.query(
    `UPDATE pedidos SET ${partes.join(", ")}
      WHERE ped_pedido = $1 AND ped_industria = $2 AND ped_versao = $3
      RETURNING ped_versao::text AS v`,
    params,
  );
  if ((up.rowCount ?? 0) === 0)
    throw await erroDeVersao(cx, p.pedido, p.industria, atual);
  const versaoNova = Number.parseInt((up.rows[0] as Linha).v!, 10);

  // ---- itens: atualiza só os tocados, remove, inclui (cabeçalho já existe: a trigger SUFRAMA o acha)
  for (const u of atualizacoes) {
    const depois = await repo.atualizarItem(
      cx,
      p.pedido,
      p.industria,
      u.lancto,
      u.colunas,
    );
    if (!depois) {
      throw new ErroPedido(
        "ITEM_NAO_ENCONTRADO",
        "Item não encontrado neste pedido.",
        404,
      );
    }
    const dif = conferirComMotor(depois, u.esperado);
    if (dif.length > 0) {
      if (suframa) {
        throw new ErroPedido(
          "ITEM_SUFRAMA_HISTORICO",
          `Produto ${u.produto}: alterar este item zeraria o IPI/ST gravados (cliente SUFRAMA). Use 'Atualizar IPI/ST' se for isso.`,
          409,
        );
      }
      throw divergencia(`${p.pedido} produto ${u.produto}: ${dif.join("; ")}`);
    }
  }
  for (const r of removidos) {
    if (
      !(await repo.removerItem(
        cx,
        p.pedido,
        p.industria,
        Number.parseInt(r.lancto!, 10),
      ))
    ) {
      throw new ErroPedido(
        "ITEM_NAO_ENCONTRADO",
        "Item não encontrado neste pedido.",
        404,
      );
    }
  }
  let seq =
    novos.length > 0 ? await repo.maiorSeq(cx, p.pedido, p.industria) : 0;
  const incluidos: {
    ite_lancto: number;
    produto: string;
    totliquido: string;
  }[] = [];
  for (const i of novos) {
    seq++;
    const depois = await repo.inserirItem(
      cx,
      gravarItem(p.pedido, p.industria, seq, i),
    );
    const dif = conferirComMotor(depois, {
      ipi: i.calc.ipi,
      st: i.calc.st,
      valcomipi: i.calc.valcomipi,
      valcomst: i.calc.valcomst,
      totliquido: i.calc.totliquido,
      totbruto: i.calc.totbruto,
    });
    if (dif.length > 0)
      throw divergencia(
        `${p.pedido} produto ${i.produto.codigo}: ${dif.join("; ")}`,
      );
    incluidos.push({
      ite_lancto: depois.lancto,
      produto: i.produto.codigo,
      totliquido: i.calc.totliquido,
    });
  }

  const usuario = await repo.lerUsuario(cx, user.userId);
  const ven = await repo.vendedorDoUsuario(cx, user.userId);
  await repo.inserirEvento(cx, {
    pedido: p.pedido,
    industria: p.industria,
    tipo: "editado",
    situacaoPara: null,
    mudaVenda: false,
    versaoAntes: p.versaoEsperada,
    versaoDepois: versaoNova,
    userId: user.userId,
    userNome: usuario?.nome ?? "",
    venCodigo: ven,
    origem: "janela",
    diff: {
      cabecalho: mudancas,
      ...(excecaoVendedor ? { vendedor_excecao: excecaoVendedor } : {}),
      totais,
      totais_zerados_por_ficar_sem_itens: ficaVazio,
      totais_recalculados_por_divergencia_legado: recalcularLegado,
      piso_aplicado: pisoAplicado,
      itens: {
        incluidos,
        alterados: atualizacoes.map((u) => ({
          ite_lancto: u.lancto,
          produto: u.produto,
          tipo: u.tipo,
          antes: {
            quant: u.antes.quant,
            puni: u.antes.puni,
            puniliq: u.antes.puniliq,
            totliquido: u.antes.totliquido,
            // raspa R3b: o IPI/ST de antes vai ao evento quando o REP o trocou
            ...(u.colunas.some(
              (c) => c.coluna === "ite_ipi" || c.coluna === "ite_st",
            )
              ? { ipi: u.antes.ipi, st: u.antes.st }
              : {}),
          },
          colunas: u.colunas.map((c) => c.coluna),
        })),
        removidos: removidos.map((r) => ({
          ite_lancto: Number.parseInt(r.lancto!, 10),
          ...r,
        })),
      },
      ignorados: p.ignorados,
      avisos: avisos.map((a) => a.codigo),
    },
  });

  const oc = p.cab.textos.ped_oc;
  if (oc) {
    const outro = await repo.ocDuplicada(
      cx,
      Number.parseInt(atual.ped_cliente!, 10),
      p.industria,
      oc,
      p.pedido,
    );
    if (outro) {
      avisos.push({
        codigo: "OC_DUPLICADA",
        mensagem: `A OC ${oc} já está no pedido ${outro} deste cliente nesta indústria.`,
      });
    }
  }
  const industriaInfo = await repo.lerIndustria(cx, p.industria);
  const resposta = await fecharEResponder(
    cx,
    p.pedido,
    p.industria,
    avisos,
    p.ignorados,
    industriaInfo?.pedidoMinimo ?? null,
  );
  if (p.rascunhoId !== undefined) {
    await repo.marcarRascunhoGravado(cx, p.rascunhoId, p.pedido, p.industria, {
      ...resposta,
      [CHAVE_HASH_NO_RASCUNHO]: p.hashCorpo,
    });
  }
  return resposta;
}

/** 409 PEDIDO_ALTERADO com quem e quando (RN-54), lido na transação. */
export async function erroDeVersao(
  cx: Cx,
  pedido: string,
  industria: number,
  lido: Linha,
): Promise<ErroPedido> {
  const cab = await repo.lerCabecalho(cx, pedido, industria);
  const ev = await repo.ultimoEvento(cx, pedido, industria);
  const versao = Number.parseInt((cab ?? lido).ped_versao!, 10);
  return new ErroPedido(
    "PEDIDO_ALTERADO",
    ev
      ? `Este pedido foi alterado por ${ev.por}. Veja a versão atual antes de gravar; suas mudanças continuam no rascunho.`
      : "Este pedido foi alterado. Veja a versão atual antes de gravar; suas mudanças continuam no rascunho.",
    409,
    { atual: { versao, por: ev?.por, em: ev?.em } },
  );
}

/** Edição que não mudou nada: a resposta é o estado atual, sem versão nova e sem evento. */
async function responderSemGravar(
  cx: Cx,
  p: ParamsEdicao,
  avisos: PedidoGravado["avisos"],
  pedidoMinimo: string | null,
): Promise<PedidoGravado> {
  const cab = (await repo.lerCabecalho(cx, p.pedido, p.industria))!;
  const itens = await repo.lerItens(cx, p.pedido, p.industria);
  const transmissao = await transmissaoDoPedido(
    cx,
    p.pedido,
    p.industria,
    avisos,
  );
  const liq = cab.liq ?? "0";
  const minimo: PedidoGravado["pedido_minimo"] =
    pedidoMinimoDaIndustria(pedidoMinimo, liq)?.info ?? null;
  return {
    ped_pedido: cab.ped_pedido!,
    ped_industria: p.industria,
    ped_numero: Number.parseInt(cab.ped_numero!, 10),
    ped_cliente: Number.parseInt(cab.ped_cliente!, 10),
    ped_vendedor: Number.parseInt(cab.ped_vendedor!, 10),
    ped_situacao: cab.ped_situacao!,
    ped_data: cab.ped_data!,
    ped_tabela: cab.ped_tabela!,
    versao: Number.parseInt(cab.ped_versao!, 10),
    totais: totaisComResumo({
      bruto: cab.bru ?? "0",
      liquido: liq,
      com_ipi: cab.ipi ?? "0",
    }),
    itens: itens.map(comoItemGravado),
    avisos,
    pedido_minimo: minimo,
    ignorados: p.ignorados,
    transmissao,
  };
}

/* ================================= rascunho ================================== */

const comoRascunho = (l: Linha): Rascunho => ({
  id: l.id!,
  tipo: l.tipo as "novo" | "edicao",
  origem: l.origem!,
  ped_pedido: l.pedido,
  ped_industria:
    l.industria === null ? null : Number.parseInt(l.industria!, 10),
  versao_base:
    l.versao_base === null ? null : Number.parseInt(l.versao_base!, 10),
  conteudo: JSON.parse(l.conteudo!) as Record<string, unknown>,
  versao: Number.parseInt(l.versao!, 10),
  estado: l.estado as Rascunho["estado"],
  atualizado_em: l.atualizado_em!,
});

/**
 * D-22: rascunho = trabalho em andamento de UM usuário, sem número, fora de `pedidos`/`itens_ped`. Aceita conteúdo
 * incompleto e inválido (D-17 a). Sem `id` cria (versão 1); com `id` atualiza com a trava de versão do rascunho
 * (RN-62). Só o DONO enxerga e altera: rascunho de outro é como inexistente (404).
 */
export async function salvarRascunho(
  req: Request,
  entrada: RascunhoEntrada,
): Promise<Rascunho> {
  const user = exigirTenantDeEscrita(req);
  if (entrada === null || typeof entrada !== "object") {
    throw new ErroPedido("ENTRADA_INVALIDA", "O rascunho está inválido.", 400);
  }
  if (entrada.tipo !== "novo" && entrada.tipo !== "edicao") {
    throw new ErroPedido(
      "ENTRADA_INVALIDA",
      'O campo tipo está inválido: use "novo" ou "edicao".',
      400,
    );
  }
  if (entrada.id !== undefined && !idDeRascunhoValido(entrada.id)) {
    throw new ErroPedido(
      "ENTRADA_INVALIDA",
      "O identificador do rascunho está inválido.",
      400,
    );
  }
  // R4 B1: `importacao` (o funil «Importar para o pedido») passa a ser aceita — o CHECK `ck_pedido_rascunho_origem` já a
  // aceitava e o serviço a recusava. Só chega por chamada INTERNA: a rota HTTP genérica de rascunho nunca repassa `origem`.
  // O CHECK também exige rascunho NOVO para `duplicacao`/`importacao`: conferido aqui (400 legível, nunca erro do banco).
  if (
    entrada.origem !== undefined &&
    entrada.origem !== "janela" &&
    entrada.origem !== "iris" &&
    entrada.origem !== "duplicacao" &&
    entrada.origem !== "importacao"
  ) {
    throw new ErroPedido(
      "ENTRADA_INVALIDA",
      "A origem do rascunho está inválida.",
      400,
    );
  }
  if (
    (entrada.origem === "duplicacao" || entrada.origem === "importacao") &&
    entrada.tipo !== "novo"
  ) {
    throw new ErroPedido(
      "ENTRADA_INVALIDA",
      "A origem do rascunho só vale para pedido novo.",
      400,
    );
  }
  if (entrada.idNovo !== undefined && !idDeRascunhoValido(entrada.idNovo)) {
    throw new ErroPedido(
      "ENTRADA_INVALIDA",
      "O identificador do rascunho está inválido.",
      400,
    );
  }
  if (
    entrada.versao !== undefined &&
    !(
      Number.isInteger(entrada.versao) &&
      entrada.versao >= 1 &&
      entrada.versao < 2_000_000_000
    )
  ) {
    throw new ErroPedido(
      "ENTRADA_INVALIDA",
      "A versão do rascunho está inválida.",
      400,
    );
  }
  const c = entrada.conteudo;
  if (c === null || typeof c !== "object" || Array.isArray(c)) {
    throw new ErroPedido(
      "ENTRADA_INVALIDA",
      "O conteúdo do rascunho está inválido.",
      400,
    );
  }
  exigirProfundidade(c); // M-3 (parecer): antes do stringify, que estoura com milhares de níveis (500)
  if (JSON.stringify(c).length > LIMITE_RASCUNHO) {
    throw new ErroPedido(
      "ENTRADA_INVALIDA",
      "O conteúdo do rascunho é grande demais.",
      400,
    );
  }
  try {
    return await emTransacao(req, async (cx) => {
      if (entrada.id !== undefined) {
        const rsc = await repo.lerRascunhoDoDono(
          cx,
          entrada.id,
          user.userId,
          true,
        );
        if (!rsc) throw rascunhoNaoEncontrado();
        if (rsc.estado !== "aberto") {
          throw erroRascunhoEncerrado(rsc);
        }
        if (entrada.versao === undefined) {
          throw new ErroPedido(
            "VERSAO_OBRIGATORIA",
            "Recarregue o pedido antes de alterar.",
            428,
          );
        }
        const novo = await repo.atualizarRascunho(
          cx,
          entrada.id,
          user.userId,
          entrada.versao,
          c,
        );
        if (!novo) {
          throw new ErroPedido(
            "RASCUNHO_ALTERADO",
            "Este rascunho foi salvo em outra janela; recarregue.",
            409,
          );
        }
        return comoRascunho(novo);
      }
      let pedido: string | null = null;
      let industria: number | null = null;
      let versaoBase: number | null = null;
      if (entrada.tipo === "edicao") {
        if (
          typeof entrada.ped_pedido !== "string" ||
          entrada.ped_industria === undefined
        ) {
          throw new ErroPedido(
            "ENTRADA_INVALIDA",
            "Rascunho de edição exige o pedido e a indústria.",
            400,
          );
        }
        pedido = entrada.ped_pedido;
        industria = inteiroDoCorpo(entrada.ped_industria, "ped_industria");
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
          pedido,
          industria,
          false,
        );
        versaoBase = Number.parseInt(
          (await repo.lerCabecalho(cx, pedido, industria))!.ped_versao!,
          10,
        );
      }
      // F7.1 (4ª revisão): o id do rascunho pode nascer NO CLIENTE (uma intenção = um id). Repetir a criação com o mesmo id
      // (resposta perdida, nova tentativa) devolve o MESMO rascunho: não existe rascunho órfão. Id de outro dono = 409.
      const criado = await repo.inserirRascunho(
        cx,
        user.userId,
        entrada.tipo,
        pedido,
        industria,
        versaoBase,
        c,
        entrada.idNovo ?? null,
        entrada.origem ?? null,
      );
      if (criado) return comoRascunho(criado);
      const existente = await repo.lerRascunhoDoDono(
        cx,
        entrada.idNovo!,
        user.userId,
        true,
      );
      if (!existente) {
        throw new ErroPedido(
          "RASCUNHO_ID_EM_USO",
          "Este identificador de rascunho já está em uso.",
          409,
        );
      }
      // C-13: repetir a criação só é idempotente para o MESMO rascunho. Encerrado (gravado/descartado) = 409 (nunca "criado
      // como aberto"); tipo ou pedido diferentes = 409; mesmo rascunho aberto com CONTEÚDO diferente = o conteúdo é ATUALIZADO
      // (documentado: o cliente que repete a criação depois de digitar mais manda o conteúdo mais novo; nada é descartado).
      if (existente.estado !== "aberto") throw erroRascunhoEncerrado(existente);
      const mesmoAlvo =
        existente.tipo === entrada.tipo &&
        (existente.pedido ?? null) === pedido &&
        (existente.industria === null
          ? null
          : Number.parseInt(existente.industria!, 10)) === industria;
      if (!mesmoAlvo) {
        throw new ErroPedido(
          "RASCUNHO_ID_EM_USO",
          "Este identificador de rascunho já existe para outro tipo ou outro pedido.",
          409,
        );
      }
      if (
        canonicoParaHash(JSON.parse(existente.conteudo!)) ===
        canonicoParaHash(c)
      ) {
        return comoRascunho(existente);
      }
      const atualizado = await repo.atualizarRascunho(
        cx,
        entrada.idNovo!,
        user.userId,
        Number.parseInt(existente.versao!, 10),
        c,
      );
      return comoRascunho(atualizado ?? existente);
    });
  } catch (e) {
    throw traduzirErroPg(e);
  }
}

/** Lê um rascunho DO USUÁRIO (de outro dono, descartado ou não: 404 só se não for dele). */
export async function lerRascunho(req: Request, id: string): Promise<Rascunho> {
  const user = exigirTenantDeEscrita(req);
  if (!idDeRascunhoValido(id)) throw rascunhoNaoEncontrado();
  const l = await emTransacao(req, (cx) =>
    repo.lerRascunhoDoDono(cx, id, user.userId),
  );
  if (!l) throw rascunhoNaoEncontrado();
  return comoRascunho(l);
}

/** Teto da lista de rascunhos abertos (trabalho em andamento de UM usuário; mais que isso é lixo esquecido, não trabalho). */
export const LIMITE_LISTA_DE_RASCUNHOS = 50;

/**
 * F7.1: lista os rascunhos ABERTOS do usuário autenticado (nunca de outro dono), do mais recente ao mais antigo. A tela usa
 * para o "Recuperar" sem depender do navegador. Descartado e gravado não entram (já cumpriram o papel).
 */
export async function listarRascunhos(
  req: Request,
  filtro: {
    tipo?: "novo" | "edicao";
    pedido?: string;
    industria?: number;
  } = {},
): Promise<RascunhoResumo[]> {
  const user = exigirTenantDeEscrita(req);
  const linhas = await emTransacao(req, (cx) =>
    repo.listarRascunhosAbertosDoDono(
      cx,
      user.userId,
      LIMITE_LISTA_DE_RASCUNHOS,
      filtro,
    ),
  );
  return linhas.map((l) => ({
    id: l.id!,
    tipo: l.tipo as "novo" | "edicao",
    ped_pedido: l.pedido,
    ped_industria:
      l.industria_col === null ? null : Number.parseInt(l.industria_col!, 10),
    cliente: l.cliente,
    cliente_nome: l.cliente_nome,
    industria: l.industria,
    industria_nome: l.industria_nome,
    versao: Number.parseInt(l.versao!, 10),
    atualizado_em: l.atualizado_em!,
    origem: l.origem!,
    itens: Number.parseInt(l.n_itens ?? "0", 10),
    criado_em: l.criado_em!,
  }));
}

/** Descarta um rascunho aberto (a linha fica, `descartado`; D-32). Já descartado = ok; já gravado = 409. */
export async function descartarRascunho(
  req: Request,
  id: string,
): Promise<void> {
  const user = exigirTenantDeEscrita(req);
  if (!idDeRascunhoValido(id)) throw rascunhoNaoEncontrado();
  await emTransacao(req, async (cx) => {
    const rsc = await repo.lerRascunhoDoDono(cx, id, user.userId, true);
    if (!rsc) throw rascunhoNaoEncontrado();
    if (rsc.estado === "gravado") {
      throw new ErroPedido(
        "RASCUNHO_ENCERRADO",
        "Este rascunho já foi gravado ou descartado.",
        409,
      );
    }
    if (rsc.estado === "aberto")
      await repo.descartarRascunhoAberto(cx, id, user.userId);
  });
}

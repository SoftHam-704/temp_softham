/**
 * FATURAR — registrar a NOTA FISCAL que a INDÚSTRIA emitiu (F10b do war game `war-games/pedido-insert-edit/`,
 * `outputs/fases/F10-faturar-spec.md` + `F10a.md`). Nunca emite nota.
 *
 * ── O desenho (spec §0) ───────────────────────────────────────────────────────────────────────────────────────────────
 *  O BANCO calcula e garante (`fn_pedido_faturamento`: Σ em centavos linha a linha, o limiar de 95% do líquido, saldo e
 *  excesso; a trava do cabeçalho; a constraint diferida que recusa o COMMIT de P/L com Σ ≥ 95%). O SERVIÇO age e registra:
 *  lança/exclui a nota, escreve o evento e muda a situação SÓ pela `registrarMudancaDeEstado` (RN-32/RN-F11). O número
 *  do limiar NÃO existe aqui: este arquivo nunca compara percentual (teste de arquitetura).
 *
 * ── Ordem obrigatória (spec §2.8, provada na F10a) ─────────────────────────────────────────────────────────────────────
 *  reservar `nextval` → `registrarMudancaDeEstado` (UPDATE de versão + evento `nota_fiscal`) → INSERT/DELETE da nota →
 *  `fn_pedido_faturamento` → se for o caso, 2ª `registrarMudancaDeEstado` (situação). O gatilho de versão do banco soma +1
 *  por escrita de nota de FORA da transação do cabeçalho; com o UPDATE do cabeçalho primeiro ele não soma de novo e a
 *  versão sobe exatamente +1 (só a nota) ou +2 (nota + situação). Inverter a ordem faz o próprio UPDATE falhar (409
 *  falso). SAVEPOINT é proibido. Nenhum `UPDATE` de situação existe aqui.
 *
 * Dinheiro: TEXTO decimal na entrada e na saída; centavos em `BigInt`. Nenhum `number`/`float` toca em valor.
 * Lei VENDAS: nenhuma palavra, campo ou percentual de remuneração do REP (RN-F2).
 */
import type { Request } from "express";
import {
  escopoDeCarteira,
  opcoesDeEscopo,
  type LeitorSql,
} from "../../shared/scope";
import { exigirFaturarLigado } from "./pedido.interruptores";
import { brlTexto, rotuloDaSituacao, validarMotivo } from "./pedido.regras";
import * as repo from "./pedido.repositorio";
import type { Cx, FaturamentoDoBanco } from "./pedido.repositorio";
import { autorDe, registrarMudancaDeEstado } from "./pedido.ciclo";
import {
  comIdempotencia,
  dataBR,
  emTransacao,
  erroDeVersao,
  exigirPedidoVisivel,
  exigirTenantDeEscrita,
  fecharEResponder,
  validarChave,
  validarChaveEVersao,
} from "./pedido.service";
import {
  ErroPedido,
  type EntradaNota,
  type NotaLancada,
  type OpcoesCiclo,
  type OpcoesNota,
  type PedidoGravado,
  type ResumoFaturamento,
} from "./pedido.tipos";

/** Situações que recebem nota (D-CV-03): pedido, faturado e legado. */
export const SITUACOES_QUE_RECEBEM_NOTA: readonly string[] = ["P", "F", "L"];

/**
 * Motivos do encerramento do saldo (raspa R3b, os MESMOS do V1 `shared/utils/saldo-encerrado.ts`): a chave vai ao banco, o
 * rótulo é o que o REP lê.
 */
export const MOTIVOS_SALDO: readonly { chave: string; rotulo: string }[] = [
  { chave: "cortado_industria", rotulo: "Cortado pela indústria" },
  { chave: "atendido_outro_pedido", rotulo: "Atendido em outro pedido" },
  { chave: "cancelado_cliente", rotulo: "Cancelado pelo cliente" },
  { chave: "outro", rotulo: "Outro motivo" },
];

export const rotuloDoMotivo = (chave: string | null): string =>
  MOTIVOS_SALDO.find((m) => m.chave === chave)?.rotulo ?? "Outro motivo";

/** Limites das colunas (`fat_nf varchar(10)`, `fat_obs varchar(100)`). */
const LIMITE_NF = 10;
const LIMITE_OBS = 100;

/* ============================== valores (puros) ============================== */

/** Centavos inteiros → texto decimal com 2 casas (`123456n` → `"1234.56"`). Sem `number`. */
export function centavosParaTexto(c: bigint): string {
  const neg = c < 0n;
  const abs = neg ? -c : c;
  const inteiro = abs / 100n;
  const frac = (abs % 100n).toString().padStart(2, "0");
  return `${neg ? "-" : ""}${inteiro}.${frac}`;
}

/**
 * Percentual do faturado sobre o líquido, TRUNCADO a 2 casas (RN-F16): 94,996% mostra `"94.99"`, nunca `"95.00"` sem
 * ter virado F. Só exibição; a decisão do limiar é do banco. Líquido ≤ 0 = `"0.00"`.
 */
export function percentualTruncado(
  somaCent: bigint,
  totliqCent: bigint,
): string {
  if (totliqCent <= 0n) return "0.00";
  return centavosParaTexto((somaCent * 10000n) / totliqCent);
}

const RE_VALOR = /^\d{1,13}(\.\d{1,2})?$/;
const RE_DATA = /^\d{4}-\d{2}-\d{2}$/;

export interface NotaValida {
  nf: string;
  data: string;
  /** Texto decimal canônico com 2 casas. */
  valor: string;
  centavos: bigint;
  obs: string | null;
  /** Raspa R3b: «Este é o último faturamento deste pedido» (só `true` liga). */
  ultimoFaturamento: boolean;
}

const campoInvalido = (campo: string, mensagem: string): ErroPedido =>
  new ErroPedido("ENTRADA_INVALIDA", mensagem, 400, {
    campos: [{ campo, mensagem }],
  });

/**
 * A FORMA da nota (RN-F5): 400 antes do escopo. Valor é TEXTO decimal (`^\d{1,13}(\.\d{1,2})?$`, > 0), nunca número;
 * NF 1–10 caracteres depois do `trim`; OBS até 100; data ISO real. `itens` pertence à F10c (cancelada): 422.
 */
export function validarNota(entrada: EntradaNota): NotaValida {
  if (entrada === null || typeof entrada !== "object") {
    throw campoInvalido("nf", "Informe a nota fiscal.");
  }
  if (entrada.itens !== undefined) {
    throw new ErroPedido(
      "NAO_IMPLEMENTADO",
      "Nota com itens ainda não está disponível: lance o número, a data e o valor da nota.",
      422,
    );
  }
  if (typeof entrada.nf !== "string" || entrada.nf.trim() === "") {
    throw campoInvalido("nf", "Informe o número da nota fiscal.");
  }
  const nf = entrada.nf.trim();
  if (nf.length > LIMITE_NF) {
    throw campoInvalido(
      "nf",
      `O número da nota aceita no máximo ${LIMITE_NF} caracteres.`,
    );
  }
  if (typeof entrada.data !== "string" || !RE_DATA.test(entrada.data)) {
    throw campoInvalido("data", "Informe a data da nota (AAAA-MM-DD).");
  }
  const data = entrada.data;
  const real = new Date(`${data}T00:00:00Z`);
  if (
    Number.isNaN(real.getTime()) ||
    real.toISOString().slice(0, 10) !== data
  ) {
    throw campoInvalido("data", "A data da nota não existe no calendário.");
  }
  if (typeof entrada.valor !== "string" || !RE_VALOR.test(entrada.valor)) {
    throw campoInvalido(
      "valor",
      'Informe o valor da nota como texto decimal, com até 2 casas (ex.: "1234.56").',
    );
  }
  const [inteiro, frac = ""] = entrada.valor.split(".");
  const centavos = BigInt(inteiro!) * 100n + BigInt(frac.padEnd(2, "0"));
  if (centavos <= 0n) {
    throw campoInvalido("valor", "O valor da nota deve ser maior que zero.");
  }
  let obs: string | null = null;
  if (entrada.obs !== undefined && entrada.obs !== null) {
    if (typeof entrada.obs !== "string") {
      throw campoInvalido("obs", "A observação deve ser um texto.");
    }
    const t = entrada.obs.trim();
    if (t.length > LIMITE_OBS) {
      throw campoInvalido(
        "obs",
        `A observação aceita no máximo ${LIMITE_OBS} caracteres.`,
      );
    }
    obs = t === "" ? null : t;
  }
  return {
    nf,
    data,
    valor: centavosParaTexto(centavos),
    centavos,
    obs,
    ultimoFaturamento: entrada.ultimo_faturamento === true,
  };
}

/** O `lancto` da rota (inteiro positivo de até 9 dígitos); outra coisa é 400, antes do escopo. */
function lanctoDaRota(l: unknown): number {
  const n =
    typeof l === "string" && /^\d{1,9}$/.test(l) ? Number.parseInt(l, 10) : 0;
  if (n < 1) {
    throw campoInvalido(
      "lancto",
      "O número do lançamento da nota está inválido.",
    );
  }
  return n;
}

/* ============================ resumo (leitura) ============================ */

function resumoDe(
  f: FaturamentoDoBanco,
  notas: NotaLancada[],
  semIndustria: number,
  encerrado: repo.SaldoEncerradoLido | null = null,
  disponivel = false,
): ResumoFaturamento {
  const soma = BigInt(f.somaCent);
  const liq = BigInt(f.totliqCent);
  return {
    total_liquido: centavosParaTexto(liq),
    faturado: centavosParaTexto(soma),
    saldo: centavosParaTexto(BigInt(f.saldoCent)),
    excesso: centavosParaTexto(BigInt(f.excessoCent)),
    percentual: percentualTruncado(soma, liq),
    atingiu_limiar: f.atingeLimiar,
    notas,
    notas_anomalas: f.notasAnomalas,
    notas_sem_industria: semIndustria,
    saldo_encerrado: encerrado
      ? {
          motivo: encerrado.motivo,
          motivo_rotulo: rotuloDoMotivo(encerrado.motivo),
          observacao: encerrado.observacao,
          saldo: encerrado.saldo,
          por: encerrado.por,
          em: encerrado.em,
        }
      : null,
    encerrar_saldo: { disponivel, motivos: [...MOTIVOS_SALDO] },
  };
}

export async function montarResumo(
  cx: Cx,
  pedido: string,
  industria: number,
): Promise<ResumoFaturamento> {
  const f = await repo.faturamentoDoBanco(cx, pedido, industria);
  if (f === null) {
    throw new ErroPedido(
      "PEDIDO_NAO_ENCONTRADO",
      "Pedido não encontrado.",
      404,
    );
  }
  const notas = (await repo.listarNotas(cx, pedido, industria)).map(
    (n): NotaLancada => ({
      fat_lancto: n.lancto,
      nf: n.nf,
      data: n.data,
      valor: n.valor,
      obs: n.obs,
      origem: n.origem,
      lancada_por: n.por,
      lancada_em: n.em,
    }),
  );
  const disponivel = await repo.temSaldoEncerrado(cx);
  return resumoDe(
    f,
    notas,
    await repo.contarNotasSemIndustria(cx, pedido),
    disponivel ? await repo.saldoEncerradoAtivo(cx, pedido, industria) : null,
    disponivel,
  );
}

/** `GET /orders/:pedido/:industria/faturamento` (K3, sem trava): o resumo do faturamento. */
export async function lerFaturamento(
  req: Request,
  chave: { pedido: string; industria: number | string },
): Promise<ResumoFaturamento> {
  exigirFaturarLigado(); // VR-4: interruptor próprio do Faturar, ANTES de qualquer outra coisa
  const user = exigirTenantDeEscrita(req);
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
    return montarResumo(cx, k.pedido, k.industria);
  });
}

/* ================================ avisos ================================ */

const AVISO_INVALIDAS = (n: number): PedidoGravado["avisos"][number] => ({
  codigo: "NOTAS_COM_VALOR_INVALIDO",
  mensagem: `Há ${n} ${n === 1 ? "nota" : "notas"} com valor inválido no histórico deste pedido; ${n === 1 ? "ela fica" : "elas ficam"} fora da soma.`,
});

const mensagemSemNota = (de: string): string => {
  if (de === "C" || de === "A" || de === "CC") {
    return "Cotação não recebe nota: converta em pedido antes.";
  }
  if (de === "J") return "Aceite o pedido do portal antes de lançar a nota.";
  if (de === "E" || de === "X") return "Pedido excluído não recebe nota.";
  return `Esta situação (${rotuloDaSituacao(de)}) não recebe nota fiscal.`;
};

/* ================================ lançar ================================ */

/**
 * `POST /orders/:pedido/:industria/notas` — lança UMA nota (RN-F1..F18). Uma transação: K3 com trava do cabeçalho →
 * versão (428/409, ANTES de qualquer regra) → situação P/F/L → data → NF repetida → [ordem da spec §2.8] → resposta
 * com o resumo. A idempotência embrulha tudo: o replay vem ANTES do 409 de versão (clique duplo = 1 nota).
 */
export async function lancarNota(
  req: Request,
  chave: { pedido: string; industria: number | string },
  versao: number | string | null | undefined,
  entrada: EntradaNota,
  opcoes: OpcoesNota = {},
): Promise<PedidoGravado> {
  exigirFaturarLigado(); // VR-4: interruptor próprio do Faturar, ANTES de qualquer outra coisa
  const user = exigirTenantDeEscrita(req);
  // C4: sem If-Match, o 428 espera o replay da chave (RN-57: a chave vem antes do If-Match); com If-Match a validação
  // continua adiantada, como sempre foi.
  const semVersao = versao === undefined || versao === null || versao === "";
  const adiantada = semVersao ? null : validarChaveEVersao(chave, versao);
  const nota = validarNota(entrada);
  return emTransacao(req, (cx) =>
    comIdempotencia(
      cx,
      user.userId,
      opcoes.idempotencia,
      201,
      () =>
        gravarNota(
          req,
          cx,
          user,
          adiantada ?? validarChaveEVersao(chave, versao),
          nota,
          opcoes,
        ),
      (r) =>
        `/orders/${r.ped_pedido}/${r.ped_industria}/notas/${r.nota_lancto}`,
    ),
  );
}

async function gravarNota(
  req: Request,
  cx: Cx,
  user: { userId: number; role: string | undefined },
  k: { pedido: string; industria: number; versaoEsperada: number },
  nota: NotaValida,
  opcoes: OpcoesNota,
): Promise<PedidoGravado> {
  const escopo = await escopoDeCarteira(
    user.userId,
    user.role,
    cx as unknown as LeitorSql,
    opcoesDeEscopo(req),
  );
  await exigirPedidoVisivel(req, cx, escopo, user, k.pedido, k.industria, true);
  const atual = (await repo.lerCabecalho(cx, k.pedido, k.industria))!;

  // RN-F14 / RN-57 6b: a versão vem ANTES de qualquer regra
  if (Number.parseInt(atual.ped_versao!, 10) !== k.versaoEsperada) {
    throw await erroDeVersao(cx, k.pedido, k.industria, atual);
  }

  // RN-F4 (D-CV-03): nota só em P, F ou L
  const de = (atual.ped_situacao ?? "").trim();
  if (!SITUACOES_QUE_RECEBEM_NOTA.includes(de)) {
    throw new ErroPedido("SITUACAO_NAO_FATURA", mensagemSemNota(de), 422);
  }

  // RN-F5: nota com data futura é recusada; anterior ao pedido só avisa
  const hoje = await repo.hojeNoBrasil(cx);
  if (nota.data > hoje) {
    throw new ErroPedido(
      "DATA_FUTURA",
      `A data da nota (${dataBR(nota.data)}) é depois de hoje (${dataBR(hoje)}).`,
      422,
      { campos: [{ campo: "data", mensagem: "A data não pode ser futura." }] },
    );
  }

  // RN-F9 (P2): nota IDÊNTICA já lançada (inclusive no histórico); parcial legítimo (outra data ou valor) passa
  const repetida = await repo.notaDuplicada(
    cx,
    k.pedido,
    k.industria,
    nota.nf,
    nota.data,
    nota.valor,
  );
  if (repetida) {
    throw new ErroPedido(
      "NOTA_JA_LANCADA",
      `A nota ${nota.nf} de ${repetida.data ? dataBR(repetida.data) : "data não informada"}, no valor de ${brlTexto(repetida.valor)}, já está lançada neste pedido.`,
      409,
    );
  }

  const antes = await repo.faturamentoDoBanco(cx, k.pedido, k.industria);
  if (antes === null) {
    throw new ErroPedido(
      "PEDIDO_NAO_ENCONTRADO",
      "Pedido não encontrado.",
      404,
    );
  }
  const autor = await autorDe(cx, user, opcoes.origem);
  const origem = autor.origem as "janela" | "importacao" | "iris";
  const ultimo = nota.ultimoFaturamento;

  // ---- ordem da spec §2.8: número → evento (versão +1) → nota → conta do banco → situação
  const lancto = await repo.reservarNumeroDeNota(cx);
  const { versaoNova } = await registrarMudancaDeEstado(cx, {
    pedido: k.pedido,
    industria: k.industria,
    atual,
    versaoEsperada: k.versaoEsperada,
    tipo: "nota_fiscal",
    colunas: [],
    autor,
    motivo: null,
    diff: {
      acao: "lancada",
      fat_lancto: lancto,
      nf: nota.nf,
      data: nota.data,
      valor: nota.valor,
      obs: nota.obs,
      soma_antes_cent: antes.somaCent,
      totliq_cent: antes.totliqCent,
      origem,
      ...(ultimo ? { ultimo_faturamento: true } : {}),
    },
  });
  await repo.inserirNota(cx, {
    lancto,
    pedido: k.pedido,
    industria: k.industria,
    data: nota.data,
    valor: nota.valor,
    nf: nota.nf,
    obs: nota.obs,
    origem,
  });

  const depois = (await repo.faturamentoDoBanco(cx, k.pedido, k.industria))!;
  const avisos: PedidoGravado["avisos"] = [];
  const totliq = BigInt(depois.totliqCent);
  const soma = BigInt(depois.somaCent);

  if (totliq <= 0n) {
    avisos.push({
      codigo: "PEDIDO_SEM_VALOR",
      mensagem:
        de === "F"
          ? "Este pedido está sem valor líquido: a nota foi lançada, mas não há total para comparar com as notas."
          : "Este pedido está sem valor líquido: a nota foi lançada, mas ele não vira Faturado sozinho.",
    });
  }
  if (BigInt(depois.excessoCent) > 0n) {
    avisos.push({
      codigo: "NOTA_MAIOR_QUE_PEDIDO",
      mensagem: `Nota maior que o pedido em ${brlTexto(centavosParaTexto(BigInt(depois.excessoCent)))}.`,
    });
  }
  if (atual.ped_data! > nota.data) {
    avisos.push({
      codigo: "NOTA_ANTES_DO_PEDIDO",
      mensagem: `A data da nota (${dataBR(nota.data)}) é anterior à data do pedido (${dataBR(atual.ped_data!)}).`,
    });
  }
  if (depois.notasAnomalas > 0)
    avisos.push(AVISO_INVALIDAS(depois.notasAnomalas));

  // Raspa R3b (V1 `3894b9f`) — «Este é o último faturamento»: abaixo do limiar, o REP conclui o pedido (vira F) e o saldo que
  // sobrou é ENCERRADO com o motivo registrado (sem a tabela, o F vale e o aviso diz que o saldo não foi encerrado).
  const concluirPeloRep = ultimo && !depois.atingeLimiar;
  let saldoEncerradoId: number | null = null;
  if (concluirPeloRep && BigInt(depois.saldoCent) > 0n) {
    if (await repo.temSaldoEncerrado(cx)) {
      const usuario = await repo.lerUsuario(cx, user.userId);
      saldoEncerradoId = await repo.inserirSaldoEncerrado(cx, {
        pedido: k.pedido,
        industria: k.industria,
        motivo: "outro",
        observacao: `Último faturamento (NF ${nota.nf}): faturado com valor menor que o pedido.`,
        saldo: centavosParaTexto(BigInt(depois.saldoCent)),
        userId: user.userId,
        nome: usuario?.nome ?? null,
      });
      avisos.push(
        saldoEncerradoId === null
          ? {
              codigo: "SALDO_JA_ENCERRADO",
              mensagem: "O saldo deste pedido já estava encerrado.",
            }
          : {
              codigo: "SALDO_ENCERRADO",
              mensagem: `Último faturamento: o saldo de ${brlTexto(centavosParaTexto(BigInt(depois.saldoCent)))} foi encerrado e o pedido sai do «A faturar».`,
            },
      );
    } else {
      avisos.push({
        codigo: "SALDO_NAO_ENCERRADO",
        mensagem:
          "O registro de saldo encerrado ainda não está habilitado neste ambiente: o pedido foi concluído, mas o saldo não foi encerrado.",
      });
    }
  }

  // RN-F6: o BANCO diz se o limiar foi atingido; o serviço só age (P/L → F pela função única de estado). Raspa R3b: o «último
  // faturamento» também leva P/L a F (decisão do REP, registrada no evento).
  if ((depois.atingeLimiar || concluirPeloRep) && (de === "P" || de === "L")) {
    if (de === "L") {
      avisos.push({
        codigo: "MUDA_VENDA",
        mensagem:
          "Este pedido passa a contar como venda (era Legado, agora Faturado). Isso muda o faturamento e as metas do mês.",
      });
    }
    avisos.push(
      concluirPeloRep
        ? {
            codigo: "FATURADO_PELO_ULTIMO",
            mensagem: `Último faturamento: o pedido passou a Faturado com ${percentualTruncado(soma, totliq).replace(".", ",")}% faturado.`,
          }
        : {
            codigo: "FATURADO_PELAS_NOTAS",
            mensagem: `As notas já somam ${percentualTruncado(soma, totliq).replace(".", ",")}% do pedido: ele passou a Faturado.`,
          },
    );
    await registrarMudancaDeEstado(cx, {
      pedido: k.pedido,
      industria: k.industria,
      atual,
      versaoEsperada: versaoNova,
      tipo: "situacao",
      situacaoDe: de,
      situacaoPara: "F",
      colunas: [{ coluna: "ped_situacao", valor: "F" }],
      autor,
      motivo: null,
      diff: {
        operacao: "faturamento",
        situacao: { de, para: "F" },
        efeitos: {},
        nota: { fat_lancto: lancto, nf: nota.nf },
        soma_cent: depois.somaCent,
        totliq_cent: depois.totliqCent,
        avisos: avisos.map((a) => a.codigo),
        ...(concluirPeloRep ? { ultimo_faturamento: true } : {}),
        ...(saldoEncerradoId !== null
          ? { saldo_encerrado_id: saldoEncerradoId }
          : {}),
      },
    });
  }

  const r = await fecharEResponder(cx, k.pedido, k.industria, avisos, [], null);
  return {
    ...r,
    faturamento: await montarResumo(cx, k.pedido, k.industria),
    nota_lancto: lancto,
  };
}

/* ================================ excluir ================================ */

/** B1: excluir esta nota deixaria um pedido P/L com notas no nível de Faturado — recusa com saída acionável. */
export function erroExclusaoDeixariaFaturavel(
  de: string,
  percentual: string,
): ErroPedido {
  return new ErroPedido(
    "EXCLUSAO_DEIXARIA_PEDIDO_FATURAVEL",
    `A nota não foi excluída: sem ela, as outras notas somam ${percentual.replace(".", ",")}% do pedido, o que já é de pedido Faturado, mas o pedido está como ${rotuloDaSituacao(de)}. Mude a situação do pedido para Faturado e exclua a nota, ou exclua primeiro a outra nota.`,
    422,
  );
}

/**
 * I1 / caso L (decisão do Hamilton, 10/11/2026: sem DDL): o pedido era Legado, as notas o levaram a Faturado e a última
 * exclusão o devolve a Pedido. O V2 não aceita L como destino, então a mensagem diz o que ACONTECEU (agora conta como venda)
 * e não manda fazer o que o sistema recusa.
 */
export function mensagemNaoVoltaALegado(numerou: boolean): string {
  return (
    "Este pedido era Legado (fora das vendas). Com a exclusão da última nota ele voltou como Pedido, e o sistema não o devolve a Legado: " +
    "a partir de agora ele conta como pedido de venda." +
    (numerou
      ? " Como a indústria numera os pedidos, um número foi consumido para ele."
      : "")
  );
}

/** O erro cru do checador diferido do banco (`FATURAMENTO_SEM_SITUACAO`, P0001), antes de virar `ErroPedido`. */
function ehSemSituacaoDoBanco(e: unknown): boolean {
  const x = e as { code?: string; message?: string };
  return (
    x?.code === "P0001" && /FATURAMENTO_SEM_SITUACAO/.test(x.message ?? "")
  );
}

/**
 * `DELETE /orders/:pedido/:industria/notas/:lancto` — exclui UMA nota (DELETE físico; a trilha é a foto da nota no `diff`
 * do evento). Se era a ÚLTIMA nota e o `F` veio das notas (P1), o pedido volta a `P`; `F` manual/antigo continua `F`.
 */
export async function excluirNota(
  req: Request,
  chave: { pedido: string; industria: number | string },
  lancto: unknown,
  versao: number | string | null | undefined,
  opcoes: OpcoesCiclo = {},
): Promise<PedidoGravado> {
  exigirFaturarLigado(); // VR-4: interruptor próprio do Faturar, ANTES de qualquer outra coisa
  const user = exigirTenantDeEscrita(req);
  const k = validarChaveEVersao(chave, versao);
  const numero = lanctoDaRota(lancto);
  const motivo = validarMotivo(opcoes.motivo);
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
      true,
    );
    const atual = (await repo.lerCabecalho(cx, k.pedido, k.industria))!;
    if (Number.parseInt(atual.ped_versao!, 10) !== k.versaoEsperada) {
      throw await erroDeVersao(cx, k.pedido, k.industria, atual);
    }
    const nota = await repo.lerNotaTravada(cx, k.pedido, k.industria, numero);
    if (nota === null) {
      throw new ErroPedido(
        "NOTA_NAO_ENCONTRADA",
        "Nota não encontrada neste pedido.",
        404,
      );
    }
    const antes = (await repo.faturamentoDoBanco(cx, k.pedido, k.industria))!;
    const autor = await autorDe(cx, user, opcoes.origem);
    const { versaoNova } = await registrarMudancaDeEstado(cx, {
      pedido: k.pedido,
      industria: k.industria,
      atual,
      versaoEsperada: k.versaoEsperada,
      tipo: "nota_fiscal",
      colunas: [],
      autor,
      motivo,
      diff: {
        acao: "excluida",
        fat_lancto: nota.lancto,
        nf: nota.nf,
        data: nota.data,
        valor: nota.valor,
        obs: nota.obs,
        soma_antes_cent: antes.somaCent,
        totliq_cent: antes.totliqCent,
        origem: nota.origem,
      },
    });
    await repo.apagarNota(cx, k.pedido, k.industria, numero);

    const depois = (await repo.faturamentoDoBanco(cx, k.pedido, k.industria))!;
    const avisos: PedidoGravado["avisos"] = [];
    const de = (atual.ped_situacao ?? "").trim();
    // B1: P/L que continuaria com notas no nível de Faturado: o checador do banco recusaria o fechamento (500). O BANCO diz
    // (`atinge_limiar`, sem número aqui); o serviço recusa com 422 e a transação inteira se desfaz (nada gravado).
    if ((de === "P" || de === "L") && depois.atingeLimiar) {
      throw erroExclusaoDeixariaFaturavel(
        de,
        percentualTruncado(BigInt(depois.somaCent), BigInt(depois.totliqCent)),
      );
    }
    // RN-F12 / D-CV-04 / P1 / I1: só a ÚLTIMA nota devolve o pedido, e só se o F veio das notas. A situação de ANTES é lida
    // do evento (nunca por palpite). Volta a P; o caso L → F → L NÃO é possível sem DDL: o domínio de `evt_situacao_para`
    // (`ck_pedido_evento_dominio_situacao`) e `normalizarDestino` (RN-30) não aceitam L como destino. Fica P, com aviso.
    if (depois.notas === 0 && de === "F") {
      const origem = await repo.fVeioDasNotas(cx, k.pedido, k.industria);
      if (origem !== null) {
        const colunas: { coluna: string; valor: string | number | null }[] = [
          { coluna: "ped_situacao", valor: "P" },
        ];
        const efeitos: Record<string, unknown> = {};
        // entrar em P sem número na indústria que numera: o mesmo D-46 (a) do ciclo
        const extra = await repo.lerEstadoExtra(cx, k.pedido, k.industria);
        if ((extra.pedIndustria ?? "").trim() === "") {
          const numeroInd = await repo.numerarPedidoDaIndustria(
            cx,
            k.industria,
          );
          if (numeroInd !== null) {
            colunas.push({ coluna: "ped_pedindustria", valor: numeroInd });
            efeitos["pedindustria"] = {
              de: extra.pedIndustria,
              para: numeroInd,
            };
          }
        }
        avisos.push({
          codigo: "VOLTOU_A_PEDIDO",
          mensagem:
            "Era a última nota: o pedido, que estava Faturado pelas notas, voltou a Pedido.",
        });
        // raspa R3b: o saldo que o «último faturamento» encerrou junto do F volta a ficar aberto (o pedido voltou a P)
        const doUltimo = (await repo.temSaldoEncerrado(cx))
          ? await repo.encerramentoDoUltimoFaturamento(
              cx,
              k.pedido,
              k.industria,
            )
          : null;
        if (doUltimo !== null) {
          const usuario = await repo.lerUsuario(cx, user.userId);
          if (
            await repo.reabrirSaldoEncerrado(
              cx,
              k.pedido,
              k.industria,
              { userId: user.userId, nome: usuario?.nome ?? null },
              doUltimo,
            )
          ) {
            efeitos["saldo_reaberto_id"] = doUltimo;
            avisos.push({
              codigo: "SALDO_REABERTO",
              mensagem:
                "O saldo encerrado pelo «último faturamento» foi reaberto: o pedido volta ao «A faturar».",
            });
          }
        }
        if (origem === "L") {
          avisos.push({
            codigo: "NAO_VOLTA_A_LEGADO",
            mensagem: mensagemNaoVoltaALegado(
              efeitos["pedindustria"] !== undefined,
            ),
          });
        } else if (origem === "") {
          avisos.push({
            codigo: "ORIGEM_NAO_DETERMINADA",
            mensagem:
              "Não foi possível saber a situação do pedido antes do Faturado; ele voltou a Pedido. Confira se era essa mesmo.",
          });
        }
        await registrarMudancaDeEstado(cx, {
          pedido: k.pedido,
          industria: k.industria,
          atual,
          versaoEsperada: versaoNova,
          tipo: "situacao",
          situacaoDe: "F",
          situacaoPara: "P",
          colunas,
          autor,
          motivo,
          diff: {
            operacao: "exclusao_ultima_nota",
            situacao: { de: "F", para: "P" },
            origem_do_f: origem === "" ? null : origem,
            efeitos,
            nota: { fat_lancto: nota.lancto, nf: nota.nf },
            avisos: avisos.map((a) => a.codigo),
          },
        });
      } else {
        avisos.push({
          codigo: "CONTINUA_FATURADO",
          mensagem:
            "O pedido continua Faturado: ele foi marcado como Faturado à mão (ou antes das notas), não pelas notas.",
        });
      }
    }
    if (depois.notasAnomalas > 0)
      avisos.push(AVISO_INVALIDAS(depois.notasAnomalas));

    let r: PedidoGravado;
    try {
      r = await fecharEResponder(cx, k.pedido, k.industria, avisos, [], null);
    } catch (e) {
      // rede de segurança (B1): o checador do banco recusou o fechamento de uma EXCLUSÃO — o mesmo 422, nunca o 500 de lançar
      if (ehSemSituacaoDoBanco(e)) {
        throw erroExclusaoDeixariaFaturavel(
          de,
          percentualTruncado(
            BigInt(depois.somaCent),
            BigInt(depois.totliqCent),
          ),
        );
      }
      throw e;
    }
    return { ...r, faturamento: await montarResumo(cx, k.pedido, k.industria) };
  });
}

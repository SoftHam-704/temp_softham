/**
 * FATURAMENTO — o que a raspa R3b trouxe do V1 para o Faturar (F10b): EDITAR a nota lançada e ENCERRAR/REABRIR o saldo a
 * faturar. Inventário: `war-games/inventario-v2-100/RASPA-V1-2026-11-30.md` (L-11, A.3.3). Relatório: `raspa-R3b.md`.
 *
 *  - Editar nota (V1 `PUT /billing/:pedido/:lancto`, `billing.controller.ts:392-470`): NF, data, valor e observação; em branco
 *    preserva (`limpar: ["obs"]` apaga a observação de propósito). Correção sobre o V1: valor/data de nota que já tem apuração do
 *    escritório (percentual do V1 ou fechamento da conta-corrente) NÃO muda aqui (o V1 recalculava a comissão; o V2 não calcula,
 *    D-CV-01) — a recusa diz o caminho. A situação segue a MESMA regra do lançar: P/L que passa do limiar vira F (o banco decide);
 *    F que cai abaixo continua F, com aviso (como a exclusão de uma nota que não é a última).
 *  - Encerrar/reabrir o saldo (V1 `saldo-pedido.controller.ts`, migration 118): motivo da lista do V1 (observação obrigatória em
 *    «Outro motivo»), foto do saldo, quem e quando; reabrir marca `reaberto_*` (nada se apaga). Tabela ausente = 409 com frase.
 *    Correção sobre o V1: sem saldo a faturar não há o que encerrar (422), e cada ação deixa evento e sobe a versão do pedido.
 *
 * Mesmas leis de `pedido.faturamento.ts`: interruptor próprio do Faturar ANTES de tudo, If-Match, K3 com trava, a situação só
 * muda pela função única de estado, nenhum `UPDATE` aqui (o SQL mora no repositório), dinheiro em texto/centavos `BigInt`, o
 * número do limiar NÃO existe aqui (a decisão é do banco: `atingeLimiar`). Lei VENDAS: nada de remuneração do REP.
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
import { notaTemApuracao } from "../financeiro/comissao.consultas";
import type { Cx } from "./pedido.repositorio";
import { autorDe, registrarMudancaDeEstado } from "./pedido.ciclo";
import {
  dataBR,
  emTransacao,
  erroDeVersao,
  exigirPedidoVisivel,
  exigirTenantDeEscrita,
  fecharEResponder,
  validarChaveEVersao,
} from "./pedido.service";
import {
  MOTIVOS_SALDO,
  SITUACOES_QUE_RECEBEM_NOTA,
  centavosParaTexto,
  montarResumo,
  percentualTruncado,
  validarNota,
} from "./pedido.faturamento";
import {
  ErroPedido,
  type OpcoesCiclo,
  type PedidoGravado,
} from "./pedido.tipos";

const LIMITE_OBSERVACAO = 500;
const MINIMO_OUTRO = 3;

const campoInvalido = (campo: string, mensagem: string): ErroPedido =>
  new ErroPedido("ENTRADA_INVALIDA", mensagem, 400, {
    campos: [{ campo, mensagem }],
  });

/* ============================== formas (puras) ============================== */

/** Encerrar: motivo da lista (V1 `validarEncerramento`); observação até 500, obrigatória (3+) em «Outro motivo». */
export function validarEncerramento(e: unknown): {
  motivo: string;
  observacao: string | null;
} {
  const b = (e ?? {}) as Record<string, unknown>;
  const motivo = typeof b.motivo === "string" ? b.motivo.trim() : "";
  if (!MOTIVOS_SALDO.some((m) => m.chave === motivo)) {
    throw campoInvalido("motivo", "Informe o motivo do encerramento.");
  }
  if (
    b.observacao !== undefined &&
    b.observacao !== null &&
    typeof b.observacao !== "string"
  ) {
    throw campoInvalido("observacao", "A observação deve ser um texto.");
  }
  const obs = typeof b.observacao === "string" ? b.observacao.trim() : "";
  if (obs.length > LIMITE_OBSERVACAO) {
    throw campoInvalido(
      "observacao",
      `A observação aceita até ${LIMITE_OBSERVACAO} caracteres.`,
    );
  }
  if (motivo === "outro" && obs.length < MINIMO_OUTRO) {
    throw campoInvalido(
      "observacao",
      "Para «Outro motivo», descreva o motivo na observação.",
    );
  }
  return { motivo, observacao: obs === "" ? null : obs };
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

export interface EdicaoDeNota {
  nf?: string;
  data?: string;
  valor?: string;
  obs?: string;
  limparObs: boolean;
}

/**
 * A FORMA da edição: cada campo só se veio preenchido (em branco preserva, regra de campo 6); a forma de cada um é a MESMA do
 * lançar (`validarNota`, com os outros campos de enchimento). `limpar: ["obs"]` = apagar a observação (ação explícita).
 */
export function validarEdicaoDeNota(e: unknown): EdicaoDeNota {
  const b = (e ?? {}) as Record<string, unknown>;
  const preenchido = (v: unknown): v is string =>
    typeof v === "string" && v.trim() !== "";
  for (const c of ["nf", "data", "valor", "obs"] as const) {
    if (b[c] !== undefined && b[c] !== null && typeof b[c] !== "string") {
      throw campoInvalido(c, "Informe o campo como texto.");
    }
  }
  const limpar = Array.isArray(b.limpar) ? b.limpar : [];
  if (limpar.some((x) => x !== "obs")) {
    throw campoInvalido("limpar", "Só a observação pode ser apagada.");
  }
  const forma = validarNota({
    nf: preenchido(b.nf) ? b.nf : "X",
    data: preenchido(b.data) ? b.data : "2000-01-01",
    valor: preenchido(b.valor) ? b.valor : "1.00",
    obs: preenchido(b.obs) ? b.obs : undefined,
  });
  return {
    ...(preenchido(b.nf) ? { nf: forma.nf } : {}),
    ...(preenchido(b.data) ? { data: forma.data } : {}),
    ...(preenchido(b.valor) ? { valor: forma.valor } : {}),
    ...(preenchido(b.obs) && forma.obs !== null ? { obs: forma.obs } : {}),
    limparObs: limpar.includes("obs"),
  };
}

/* ============================== prelúdio comum ============================== */

async function abrirParaFaturar(
  req: Request,
  cx: Cx,
  user: { userId: number; role: string | undefined },
  k: { pedido: string; industria: number; versaoEsperada: number },
) {
  const escopo = await escopoDeCarteira(
    user.userId,
    user.role,
    cx as unknown as LeitorSql,
    opcoesDeEscopo(req),
  );
  await exigirPedidoVisivel(req, cx, escopo, user, k.pedido, k.industria, true);
  const atual = (await repo.lerCabecalho(cx, k.pedido, k.industria))!;
  if (Number.parseInt(atual.ped_versao!, 10) !== k.versaoEsperada) {
    throw await erroDeVersao(cx, k.pedido, k.industria, atual);
  }
  return { atual, de: (atual.ped_situacao ?? "").trim() };
}

const RECURSO_INDISPONIVEL = (): ErroPedido =>
  new ErroPedido(
    "RECURSO_INDISPONIVEL",
    "O encerramento de saldo ainda não está habilitado neste ambiente. Avise o suporte; nada foi alterado.",
    409,
  );

const semSaldo = (de: string): ErroPedido =>
  new ErroPedido(
    "SITUACAO_SEM_SALDO",
    `Só pedidos (em aberto ou faturados) têm saldo a faturar; este está como ${rotuloDaSituacao(de)}.`,
    422,
  );

/* ============================== encerrar / reabrir ============================== */

/**
 * `POST /orders/:p/:i/faturamento/saldo/encerrar` — encerra o saldo a faturar (V1 `encerrarSaldoHandler`). Uma transação:
 * K3 com trava → versão → situação P/F/L → tabela → já encerrado (409) → saldo (o BANCO diz; sem saldo = 422) → evento
 * (versão +1) → INSERT com a foto do saldo.
 */
export async function encerrarSaldo(
  req: Request,
  chave: { pedido: string; industria: number | string },
  versao: number | string | null | undefined,
  entrada: unknown,
  opcoes: OpcoesCiclo = {},
): Promise<PedidoGravado> {
  exigirFaturarLigado(); // VR-4: interruptor próprio do Faturar, ANTES de qualquer outra coisa
  const user = exigirTenantDeEscrita(req);
  const k = validarChaveEVersao(chave, versao);
  const e = validarEncerramento(entrada);
  return emTransacao(req, async (cx) => {
    const { atual, de } = await abrirParaFaturar(req, cx, user, k);
    if (!SITUACOES_QUE_RECEBEM_NOTA.includes(de)) throw semSaldo(de);
    if (!(await repo.temSaldoEncerrado(cx))) throw RECURSO_INDISPONIVEL();
    if (await repo.saldoEncerradoAtivo(cx, k.pedido, k.industria)) {
      throw new ErroPedido(
        "SALDO_JA_ENCERRADO",
        "Este pedido já está com o saldo encerrado.",
        409,
      );
    }
    const f = (await repo.faturamentoDoBanco(cx, k.pedido, k.industria))!;
    const saldoCent = BigInt(f.saldoCent);
    if (f.atingeLimiar || saldoCent <= 0n) {
      throw new ErroPedido(
        "SEM_SALDO_A_FATURAR",
        "Não há saldo a faturar neste pedido: nada a encerrar.",
        422,
      );
    }
    const saldo = centavosParaTexto(saldoCent);
    const autor = await autorDe(cx, user, opcoes.origem);
    await registrarMudancaDeEstado(cx, {
      pedido: k.pedido,
      industria: k.industria,
      atual,
      versaoEsperada: k.versaoEsperada,
      tipo: "nota_fiscal",
      colunas: [],
      autor,
      motivo: e.observacao,
      diff: {
        acao: "saldo_encerrado",
        motivo: e.motivo,
        observacao: e.observacao,
        saldo,
        soma_cent: f.somaCent,
        totliq_cent: f.totliqCent,
      },
    });
    const id = await repo.inserirSaldoEncerrado(cx, {
      pedido: k.pedido,
      industria: k.industria,
      motivo: e.motivo,
      observacao: e.observacao,
      saldo,
      userId: user.userId,
      nome: autor.nome,
    });
    if (id === null) {
      // corrida: outro encerrou entre a leitura e o INSERT (o índice único parcial segurou) — a transação inteira desfaz
      throw new ErroPedido(
        "SALDO_JA_ENCERRADO",
        "Este pedido já está com o saldo encerrado.",
        409,
      );
    }
    const avisos: PedidoGravado["avisos"] = [
      {
        codigo: "SALDO_ENCERRADO",
        mensagem: `Saldo de ${brlTexto(saldo)} encerrado: o pedido sai do «A faturar».`,
      },
    ];
    const r = await fecharEResponder(
      cx,
      k.pedido,
      k.industria,
      avisos,
      [],
      null,
    );
    return { ...r, faturamento: await montarResumo(cx, k.pedido, k.industria) };
  });
}

/** `POST /orders/:p/:i/faturamento/saldo/reabrir` — reabre o encerramento ATIVO (V1 `reabrirSaldoHandler`). */
export async function reabrirSaldo(
  req: Request,
  chave: { pedido: string; industria: number | string },
  versao: number | string | null | undefined,
  opcoes: OpcoesCiclo = {},
): Promise<PedidoGravado> {
  exigirFaturarLigado(); // VR-4: interruptor próprio do Faturar, ANTES de qualquer outra coisa
  const user = exigirTenantDeEscrita(req);
  const k = validarChaveEVersao(chave, versao);
  const motivo = validarMotivo(opcoes.motivo);
  return emTransacao(req, async (cx) => {
    const { atual } = await abrirParaFaturar(req, cx, user, k);
    if (!(await repo.temSaldoEncerrado(cx))) throw RECURSO_INDISPONIVEL();
    const ativo = await repo.saldoEncerradoAtivo(cx, k.pedido, k.industria);
    if (!ativo) {
      throw new ErroPedido(
        "SALDO_NAO_ENCERRADO",
        "Este pedido não está com o saldo encerrado.",
        409,
      );
    }
    const autor = await autorDe(cx, user, opcoes.origem);
    await registrarMudancaDeEstado(cx, {
      pedido: k.pedido,
      industria: k.industria,
      atual,
      versaoEsperada: k.versaoEsperada,
      tipo: "nota_fiscal",
      colunas: [],
      autor,
      motivo,
      diff: {
        acao: "saldo_reaberto",
        encerramento: {
          id: ativo.id,
          motivo: ativo.motivo,
          observacao: ativo.observacao,
          saldo: ativo.saldo,
          em: ativo.em,
        },
      },
    });
    await repo.reabrirSaldoEncerrado(
      cx,
      k.pedido,
      k.industria,
      { userId: user.userId, nome: autor.nome },
      ativo.id,
    );
    const r = await fecharEResponder(
      cx,
      k.pedido,
      k.industria,
      [
        {
          codigo: "SALDO_REABERTO",
          mensagem: "Saldo reaberto: o pedido volta ao «A faturar».",
        },
      ],
      [],
      null,
    );
    return { ...r, faturamento: await montarResumo(cx, k.pedido, k.industria) };
  });
}

/* ================================ editar nota ================================ */

/**
 * `PUT /orders/:p/:i/notas/:lancto` — edita UMA nota. Ordem (a mesma do lançar): K3 + versão → nota travada (foto) → situação
 * P/F/L → regras (apuração, data futura, NF repetida) → evento (versão +1) → UPDATE da nota → conta do banco → situação.
 * Nada mudou = devolve o estado atual sem gravar (versão igual).
 */
export async function editarNota(
  req: Request,
  chave: { pedido: string; industria: number | string },
  lancto: unknown,
  versao: number | string | null | undefined,
  entrada: unknown,
  opcoes: OpcoesCiclo = {},
): Promise<PedidoGravado> {
  exigirFaturarLigado(); // VR-4: interruptor próprio do Faturar, ANTES de qualquer outra coisa
  const user = exigirTenantDeEscrita(req);
  const k = validarChaveEVersao(chave, versao);
  const numero = lanctoDaRota(lancto);
  const ed = validarEdicaoDeNota(entrada);
  return emTransacao(req, async (cx) => {
    const { atual, de } = await abrirParaFaturar(req, cx, user, k);
    const nota = await repo.lerNotaTravada(cx, k.pedido, k.industria, numero);
    if (nota === null) {
      throw new ErroPedido(
        "NOTA_NAO_ENCONTRADA",
        "Nota não encontrada neste pedido.",
        404,
      );
    }
    const novo = {
      nf: ed.nf ?? nota.nf ?? "",
      data: ed.data ?? nota.data ?? "",
      valor: ed.valor ?? nota.valor ?? "",
      obs: ed.limparObs ? null : (ed.obs ?? nota.obs),
    };
    const mudou = {
      nf: novo.nf !== (nota.nf ?? ""),
      data: novo.data !== (nota.data ?? ""),
      valor: novo.valor !== (nota.valor ?? ""),
      obs: novo.obs !== nota.obs,
    };
    if (!mudou.nf && !mudou.data && !mudou.valor && !mudou.obs) {
      const r = await fecharEResponder(cx, k.pedido, k.industria, [], [], null);
      return {
        ...r,
        faturamento: await montarResumo(cx, k.pedido, k.industria),
      };
    }
    if (!SITUACOES_QUE_RECEBEM_NOTA.includes(de)) {
      throw new ErroPedido(
        "SITUACAO_NAO_FATURA",
        `Esta situação (${rotuloDaSituacao(de)}) não recebe nota fiscal: a nota não pode ser alterada.`,
        422,
      );
    }
    if (novo.nf === "" || novo.data === "" || novo.valor === "") {
      throw new ErroPedido(
        "NOTA_INCOMPLETA",
        "Esta nota antiga está sem número, data ou valor: informe o que falta para alterá-la.",
        422,
      );
    }
    if (
      (mudou.valor || mudou.data) &&
      (await notaTemApuracao(cx, k.pedido, k.industria, numero))
    ) {
      throw new ErroPedido(
        "NOTA_COM_APURACAO",
        "Esta nota já tem a apuração do escritório (percentual do sistema anterior ou fechamento da conta-corrente): o valor e a data não mudam aqui. Altere só o número ou a observação, ou reabra o fechamento antes.",
        422,
      );
    }
    const hoje = await repo.hojeNoBrasil(cx);
    if (mudou.data && novo.data > hoje) {
      throw new ErroPedido(
        "DATA_FUTURA",
        `A data da nota (${dataBR(novo.data)}) é depois de hoje (${dataBR(hoje)}).`,
        422,
        {
          campos: [{ campo: "data", mensagem: "A data não pode ser futura." }],
        },
      );
    }
    if (mudou.nf || mudou.data || mudou.valor) {
      const repetida = await repo.outraNotaIdentica(
        cx,
        k.pedido,
        k.industria,
        numero,
        novo.nf,
        novo.data,
        novo.valor,
      );
      if (repetida) {
        throw new ErroPedido(
          "NOTA_JA_LANCADA",
          `A nota ${novo.nf} de ${repetida.data ? dataBR(repetida.data) : "data não informada"}, no valor de ${brlTexto(repetida.valor)}, já está lançada neste pedido.`,
          409,
        );
      }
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
      motivo: validarMotivo(opcoes.motivo),
      diff: {
        acao: "editada",
        fat_lancto: nota.lancto,
        antes: {
          nf: nota.nf,
          data: nota.data,
          valor: nota.valor,
          obs: nota.obs,
        },
        depois: novo,
        soma_antes_cent: antes.somaCent,
        totliq_cent: antes.totliqCent,
      },
    });
    await repo.atualizarNota(cx, k.pedido, k.industria, numero, novo);

    const depois = (await repo.faturamentoDoBanco(cx, k.pedido, k.industria))!;
    const avisos: PedidoGravado["avisos"] = [];
    const soma = BigInt(depois.somaCent);
    const totliq = BigInt(depois.totliqCent);
    if (BigInt(depois.excessoCent) > 0n) {
      avisos.push({
        codigo: "NOTA_MAIOR_QUE_PEDIDO",
        mensagem: `Nota maior que o pedido em ${brlTexto(centavosParaTexto(BigInt(depois.excessoCent)))}.`,
      });
    }
    if (mudou.data && atual.ped_data! > novo.data) {
      avisos.push({
        codigo: "NOTA_ANTES_DO_PEDIDO",
        mensagem: `A data da nota (${dataBR(novo.data)}) é anterior à data do pedido (${dataBR(atual.ped_data!)}).`,
      });
    }
    // a MESMA regra do lançar: o BANCO diz se o limiar foi atingido; P/L que passou vira F pela função única de estado
    if (depois.atingeLimiar && (de === "P" || de === "L")) {
      avisos.push({
        codigo: "FATURADO_PELAS_NOTAS",
        mensagem: `As notas já somam ${percentualTruncado(soma, totliq).replace(".", ",")}% do pedido: ele passou a Faturado.`,
      });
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
          nota: { fat_lancto: nota.lancto, nf: novo.nf, acao: "editada" },
          soma_cent: depois.somaCent,
          totliq_cent: depois.totliqCent,
          avisos: avisos.map((a) => a.codigo),
        },
      });
    } else if (de === "F" && !depois.atingeLimiar && mudou.valor) {
      avisos.push({
        codigo: "CONTINUA_FATURADO",
        mensagem: `O pedido continua Faturado: as notas agora somam ${percentualTruncado(soma, totliq).replace(".", ",")}% do pedido.`,
      });
    }
    if (depois.notasAnomalas > 0) {
      avisos.push({
        codigo: "NOTAS_COM_VALOR_INVALIDO",
        mensagem: `Há ${depois.notasAnomalas} nota(s) com valor inválido no histórico deste pedido; fora da soma.`,
      });
    }
    const r = await fecharEResponder(
      cx,
      k.pedido,
      k.industria,
      avisos,
      [],
      null,
    );
    return { ...r, faturamento: await montarResumo(cx, k.pedido, k.industria) };
  });
}

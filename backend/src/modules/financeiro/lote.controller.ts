/**
 * Handlers do LOTE de contas e da BAIXA EM LOTE (FIN item 3, 03/11/2026). Rotas ADITIVAS; mesmo middleware,
 * permissão e escopo das rotas irmãs (o router do Financeiro aplica authMiddleware + MASTER + financeiroPorRota).
 *
 *   POST /financeiro/contas-pagar/lote      POST /financeiro/contas-receber/lote
 *        body { linhas: [...], chave_idempotencia }     ?simular=1 → dry-run, não grava e não exige chave
 *   POST /financeiro/baixa-lote
 *        body { tipo, ids_parcela, data, id_conta_caixa, observacoes?, total_esperado?, chave_idempotencia }
 *        ?simular=1 → dry-run, não grava e não exige chave
 *
 * Falha de validação = 400 (nada gravado). Prévia velha = 409. Chave repetida com outros dados = 409.
 */
import { Request, Response } from "express";
import { db } from "../../shared/db";
import {
  analisarLote,
  gravarLinhas,
  MAX_LINHAS_LOTE,
  resumoDoLote,
  type TipoFin,
} from "./lote-contas";
import {
  analisarBaixaLote,
  lerContaCaixa,
  resumoBaixa,
  travarParcelas,
  validarEnvelopeBaixa,
} from "./baixa-lote";
import {
  chaveValida,
  ChaveEmConflito,
  executarUmaVez,
  hashDoCorpo,
} from "./idempotencia";
import {
  registrarBaixaPagar,
  registrarBaixaReceber,
} from "./financeiro.controller";
import { ValidacaoFin } from "./trava-baixa";

const brl = (c: number) =>
  (c / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

const querSimular = (req: Request) => {
  const s = (req.query ?? {}).simular;
  return s === "1" || s === "true";
};

const usuario = (req: Request): number | null => {
  const u = (req as any).user;
  return u?.userId ?? u?.id ?? null;
};

function falhou(res: Response, e: any, ctx: string) {
  if (e instanceof Recusa) {
    res.status(e.status).json({
      success: false,
      message: e.message,
      data: { [e.chaveDados]: e.data },
    });
    return;
  }
  if (e instanceof ChaveEmConflito) {
    res.status(409).json({ success: false, message: e.message });
    return;
  }
  // trava do núcleo da baixa (trava-baixa.ts): a análise do lote já recusa antes, mas se escapar é 400, nunca 500
  if (e instanceof ValidacaoFin) {
    res.status(400).json({ success: false, message: e.message });
    return;
  }
  console.error(`❌ [FINANCEIRO]${ctx ? " " + ctx : ""}:`, e?.message ?? e);
  res
    .status(500)
    .json({ success: false, message: e?.message ?? "Erro interno" });
}

/** Erro de negócio lançado DENTRO da transação: desfaz tudo e vira a resposta HTTP indicada. */
class Recusa extends Error {
  constructor(
    public status: number,
    message: string,
    public chaveDados: "linhas" | "parcelas",
    public data?: unknown,
  ) {
    super(message);
  }
}

/* ————————————————— lote de contas ————————————————— */

export function criarLoteContasHandler(tipo: TipoFin) {
  return async function handler(req: Request, res: Response): Promise<void> {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const linhas = body.linhas;
      if (!Array.isArray(linhas) || linhas.length === 0) {
        res.status(400).json({
          success: false,
          message: "Envie ao menos uma linha para lançar.",
        });
        return;
      }
      if (linhas.length > MAX_LINHAS_LOTE) {
        res.status(400).json({
          success: false,
          message: `Um lote aceita no máximo ${MAX_LINHAS_LOTE} linhas (vieram ${linhas.length}). Divida em mais de um lote.`,
        });
        return;
      }
      const consulta = (sql: string, p: unknown[]) => db(req).query(sql, p);

      // ——— dry-run: devolve o resultado por linha, não grava ———
      if (querSimular(req)) {
        const analisadas = await analisarLote(consulta, tipo, linhas);
        res.json({
          success: true,
          data: {
            simulacao: true,
            ...resumoDoLote(analisadas),
            linhas: analisadas.map(({ dados: _d, ...l }) => l),
          },
        });
        return;
      }

      if (!chaveValida(body.chave_idempotencia)) {
        res.status(400).json({
          success: false,
          message:
            "Falta a chave de envio (chave_idempotencia, 8 a 100 letras, números, - ou _).",
        });
        return;
      }
      const escopo = `${req.user?.schema ?? "-"}|lote-${tipo}|${usuario(req) ?? 0}`;
      const { resultado, repetido } = await executarUmaVez(
        escopo,
        body.chave_idempotencia,
        hashDoCorpo(linhas),
        async () => {
          const analisadas = await analisarLote(consulta, tipo, linhas);
          const r = resumoDoLote(analisadas);
          if (!r.pode_gravar)
            throw new Recusa(
              400,
              `${r.linhas_com_erro} linha(s) com erro. Corrija e envie de novo — nada foi gravado.`,
              "linhas",
              analisadas.map(({ dados: _d, ...l }) => l),
            );
          const ids = await db(req).transaction(async (client) =>
            gravarLinhas(client as any, tipo, analisadas, usuario(req)),
          );
          return { ids, ...r, avisos: r.linhas_com_aviso };
        },
      );
      const g = resultado as {
        ids: number[];
        total_linhas: number;
        total_centavos: number;
      };
      res.json({
        success: true,
        message: repetido
          ? "Este lote já tinha sido gravado; nada foi duplicado."
          : `${g.total_linhas} conta(s) lançada(s), total ${brl(g.total_centavos)}.`,
        data: {
          repetido,
          criadas: g.ids.length,
          ids: g.ids,
          total_centavos: g.total_centavos,
        },
      });
    } catch (e) {
      falhou(res, e, `lote contas-${tipo}`);
    }
  };
}

/* ————————————————— baixa em lote ————————————————— */

export async function baixaLoteHandler(
  req: Request,
  res: Response,
): Promise<void> {
  try {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const env = validarEnvelopeBaixa(body);
    if (!env.ok) {
      res.status(400).json({ success: false, message: env.message });
      return;
    }
    const { tipo, ids, data, idContaCaixa } = env.dados;
    const consulta = (sql: string, p: unknown[]) => db(req).query(sql, p);
    const obs = typeof body.observacoes === "string" ? body.observacoes : null;

    const caixa = await lerContaCaixa(consulta, idContaCaixa);
    if (!caixa.ok) {
      res.status(400).json({ success: false, message: caixa.message });
      return;
    }

    // ——— dry-run ———
    if (querSimular(req)) {
      const parcelas = await analisarBaixaLote(consulta, tipo, ids);
      const r = resumoBaixa(parcelas);
      const delta = tipo === "pagar" ? -r.total_centavos : r.total_centavos;
      res.json({
        success: true,
        data: {
          simulacao: true,
          tipo,
          data,
          ...r,
          caixa: {
            id: idContaCaixa,
            nome: caixa.nome,
            saldo_atual_centavos: caixa.saldoAtualCentavos,
            saldo_apos_centavos: caixa.saldoAtualCentavos + delta,
          },
          parcelas,
        },
      });
      return;
    }

    if (!chaveValida(body.chave_idempotencia)) {
      res.status(400).json({
        success: false,
        message:
          "Falta a chave de envio (chave_idempotencia, 8 a 100 letras, números, - ou _).",
      });
      return;
    }
    const esperado =
      body.total_esperado == null || body.total_esperado === ""
        ? null
        : Math.round(Number(body.total_esperado) * 100);
    if (esperado != null && !Number.isFinite(esperado)) {
      res
        .status(400)
        .json({ success: false, message: "O total esperado é inválido." });
      return;
    }
    const escopo = `${req.user?.schema ?? "-"}|baixa-lote-${tipo}|${usuario(req) ?? 0}`;
    const userId = usuario(req);
    const exec = await executarUmaVez(
      escopo,
      body.chave_idempotencia as string,
      hashDoCorpo({ tipo, ids, data, idContaCaixa, obs, esperado }),
      async () => {
        {
          return await db(req).transaction(async (client) => {
            await travarParcelas(client as any, tipo, ids);
            const parcelas = await analisarBaixaLote(
              (s, p) => client.query(s, p),
              tipo,
              ids,
            );
            const r = resumoBaixa(parcelas);
            if (!r.pode_gravar)
              throw new Recusa(
                400,
                `${r.parcelas_com_erro} parcela(s) não podem ser baixadas. Atualize a lista e tente de novo — nada foi baixado.`,
                "parcelas",
                parcelas,
              );
            if (esperado != null && esperado !== r.total_centavos)
              throw new Recusa(
                409,
                `Os valores mudaram desde a prévia (agora ${brl(r.total_centavos)}, você viu ${brl(esperado)}). Confira de novo — nada foi baixado.`,
                "parcelas",
                parcelas,
              );
            for (const p of parcelas) {
              const valor = p.saldo_centavos / 100;
              if (tipo === "pagar")
                await registrarBaixaPagar(client, {
                  idConta: p.id_conta,
                  idParcela: p.id_parcela,
                  data,
                  valorPago: valor,
                  juros: 0,
                  desconto: 0,
                  valorComImposto: 0,
                  valorSemImposto: 0,
                  idContaCaixa,
                  observacoes: obs,
                  userId,
                });
              else
                await registrarBaixaReceber(client, {
                  idConta: p.id_conta,
                  idParcela: p.id_parcela,
                  data,
                  valorRecebido: valor,
                  juros: 0,
                  desconto: 0,
                  idContaCaixa,
                  observacoes: obs,
                  userId,
                });
            }
            return r;
          });
        }
      },
    );
    const r = exec.resultado;
    res.json({
      success: true,
      message: exec.repetido
        ? "Este lote já tinha sido baixado; nada foi duplicado."
        : `${r.total_parcelas} parcela(s) ${tipo === "pagar" ? "paga(s)" : "recebida(s)"}, total ${brl(r.total_centavos)}.`,
      data: {
        repetido: exec.repetido,
        baixadas: r.total_parcelas,
        total_centavos: r.total_centavos,
      },
    });
  } catch (e) {
    falhou(res, e, "baixa-lote");
  }
}

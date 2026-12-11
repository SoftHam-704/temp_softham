import type { NextFunction, Request, Response } from "express";
import { db } from "../../../shared/db";
import { buildIndustryScope } from "../../../shared/orderScope";
import { clienteNaCarteira } from "../../../shared/carteira";

export type ContextoPreviaPedidoPdf = Readonly<{
  cliCodigo: number;
  industriaId: number;
}>;

declare global {
  namespace Express {
    interface Request {
      contextoPreviaPedidoPdf?: ContextoPreviaPedidoPdf;
    }
  }
}

function inteiroPositivo(valor: unknown): number | null {
  if (typeof valor !== "string" || !/^\d+$/.test(valor)) return null;
  const numero = Number(valor);
  return Number.isSafeInteger(numero) && numero > 0 ? numero : null;
}

/**
 * Resolve o escopo ANTES do raw/pdfjs. Query string é a forma explícita que
 * preserva o corpo binário puro; o servidor não confia nela, valida cliente,
 * indústria e carteira do usuário antes de alocar o PDF em memória.
 */
export async function validarContextoPreviaPedidoPdf(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const cliCodigo = inteiroPositivo(req.query.cli_codigo);
  const industriaId = inteiroPositivo(req.query.industria_id);
  if (cliCodigo === null || industriaId === null) {
    res.status(400).json({
      code: "CONTEXTO_DA_PREVIA_INVALIDO",
      message: "Informe cliente e indústria válidos antes de enviar o PDF.",
    });
    return;
  }

  try {
    /* POST que só LÊ: o interruptor da empresa continua valendo (o método não faz disto uma escrita). */
    (req as { escopoSomenteLeitura?: boolean }).escopoSomenteLeitura = true;
    /* Carteira: cliente de outro vendedor = inexistente (mesma resposta, não vaza existência). */
    if (!(await clienteNaCarteira(req, cliCodigo))) {
      res.status(404).json({
        code: "CONTEXTO_DA_PREVIA_NAO_ENCONTRADO",
        message: "Cliente ou indústria não está disponível nesta sessão.",
      });
      return;
    }
    const parametros: unknown[] = [cliCodigo, industriaId];
    const escopo = await buildIndustryScope(req, "f.for_codigo", parametros);
    const encontrado = await db(req).query(
      `SELECT 1
         FROM clientes c
         JOIN fornecedores f ON f.for_codigo = $2
        WHERE c.cli_codigo = $1
        ${escopo.clause}
        LIMIT 1`,
      escopo.params,
    );
    if (!encontrado.rows[0]) {
      res.status(404).json({
        code: "CONTEXTO_DA_PREVIA_NAO_ENCONTRADO",
        message: "Cliente ou indústria não está disponível nesta sessão.",
      });
      return;
    }

    req.contextoPreviaPedidoPdf = { cliCodigo, industriaId };
    next();
  } catch (erro) {
    console.error(
      "❌ [orders/previa-pdf] contexto:",
      erro instanceof Error ? erro.message : erro,
    );
    res.status(500).json({
      code: "CONTEXTO_DA_PREVIA_FALHOU",
      message: "Não foi possível validar o contexto do pedido.",
    });
  }
}

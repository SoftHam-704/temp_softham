import { NextFunction, Request, Response } from "express";
import { LIMITE_PDF_BYTES } from "./previaPedidoPdf.controller";

/** Aceita somente o formato de transporte do piloto: um PDF cru no corpo. */
export function exigirPdfNoCorpo(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  if (!req.is("application/pdf")) {
    res.status(415).json({
      code: "TIPO_DE_ARQUIVO_INVALIDO",
      message: "Envie somente PDF com Content-Type: application/pdf.",
    });
    return;
  }
  next();
}

/** Converte o erro do parser de corpo em contrato JSON, nunca HTML padrão. */
export function tratarErroDoPdf(
  erro: unknown,
  _req: Request,
  res: Response,
  next: NextFunction,
): void {
  const limiteAtingido =
    typeof erro === "object" &&
    erro !== null &&
    "type" in erro &&
    erro.type === "entity.too.large";
  if (limiteAtingido) {
    res.status(413).json({
      code: "PDF_MAIOR_QUE_LIMITE",
      message: `O PDF ultrapassa o limite de ${LIMITE_PDF_BYTES / (1024 * 1024)} MiB.`,
    });
    return;
  }
  next(erro);
}

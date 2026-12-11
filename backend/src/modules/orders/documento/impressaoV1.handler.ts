/**
 * `GET /orders/:pedido/:industria/impressao?modelo=13|1&ordem=digitacao|codigo|alfabetica&separar=S|N` (raspa R2, item 4):
 * a «folha» dos modelos do V1 (e os dados do Excel) para a IMPRESSÃO NO NAVEGADOR. Só leitura; mesmas travas do
 * `GET /orders/:p/:i` (a leitura mora em `impressaoV1.ts`). Nada é gravado.
 */
import type { Request, RequestHandler, Response } from "express";
import { responderErro } from "../pedido.controller";
import { impressaoDoPedido } from "./impressaoV1";

export const impressaoHandler: RequestHandler = (
  req: Request,
  res: Response,
) => {
  impressaoDoPedido(
    req,
    {
      pedido: String(req.params.pedido),
      industria: String(req.params.industria),
    },
    req.query,
  )
    .then((r) => {
      res.setHeader("Cache-Control", "no-store");
      res.status(200).json({ success: true, data: r });
    })
    .catch((e) => {
      if (!res.headersSent) responderErro(res, e);
    });
};

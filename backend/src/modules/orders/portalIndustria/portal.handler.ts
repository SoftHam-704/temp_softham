/**
 * As duas rotas de LEITURA do arquivo para o portal da indústria (onda R4, fase A1). A leitura e as regras moram em
 * `portal.leitura.ts`; aqui só o HTTP. Nada é gravado (o V1 gravava cópia em disco; o V2 só entrega no download).
 */
import type { Request, RequestHandler, Response } from "express";
import { responderErro } from "../pedido.controller";
import {
  arquivoParaBaixar,
  bytesDoArquivo,
  portalDoPedido,
} from "./portal.leitura";

const chaveDe = (req: Request) => ({
  pedido: String(req.params.pedido),
  industria: String(req.params.industria),
});

/** `GET /orders/:pedido/:industria/portal/info` */
export const portalInfoHandler: RequestHandler = (
  req: Request,
  res: Response,
) => {
  portalDoPedido(req, chaveDe(req))
    .then((m) => {
      res.setHeader("Cache-Control", "no-store");
      res.status(200).json({ success: true, data: m.info });
    })
    .catch((e) => {
      if (!res.headersSent) responderErro(res, e);
    });
};

/** `GET /orders/:pedido/:industria/portal` — o arquivo (UTF-8 ou ISO-8859-1 conforme o formato, ou a planilha pronta). */
export const portalArquivoHandler: RequestHandler = (
  req: Request,
  res: Response,
) => {
  portalDoPedido(req, chaveDe(req))
    .then((m) => {
      const a = arquivoParaBaixar(m);
      res.setHeader("Content-Type", a.tipo);
      res.setHeader("Content-Disposition", `attachment; filename="${a.nome}"`);
      res.setHeader("Cache-Control", "no-store");
      res.status(200).end(bytesDoArquivo(a));
    })
    .catch((e) => {
      if (!res.headersSent) responderErro(res, e);
    });
};

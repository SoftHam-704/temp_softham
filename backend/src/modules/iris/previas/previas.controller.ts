/**
 * `/iris/previas/:id` (confirmar, consultar, itens, refazer). Com o interruptor vazio as rotas respondem 404 sem tocar
 * no banco: a tabela só existe onde a migração foi aplicada.
 */
import type { Request, Response } from "express";
import { db } from "../../../shared/db";
import { podeUsarIrisChat } from "../entitlement";
import { ferramentasLigadas } from "./coletor";
import {
  confirmarPrevia,
  consultarPrevia,
  itensDaPrevia,
  Pessoa,
  refazerPrevia,
  Resposta,
} from "./servico";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function rota(
  fn: (req: Request, pessoa: Pessoa, previaId: string) => Promise<Resposta>,
) {
  return async (req: Request, res: Response): Promise<void> => {
    if (ferramentasLigadas().size === 0) {
      res.status(404).json({ codigo: "indisponivel" });
      return;
    }
    if (!podeUsarIrisChat(req.user)) {
      res.status(403).json({ codigo: "IRIS_FORBIDDEN" });
      return;
    }
    const previaId = String(req.params.id ?? "");
    if (!UUID.test(previaId)) {
      res.status(404).json({ codigo: "nao_encontrada" });
      return;
    }
    try {
      const r = await fn(
        req,
        {
          usuarioId: Number(req.user!.userId),
          role: req.user!.role,
          schema: req.user!.schema,
        },
        previaId,
      );
      res.status(r.status).json(r.corpo);
    } catch (e) {
      console.error("❌ [iris/previas]", (e as Error).message);
      /* Não dá para afirmar nada sobre a gravação: a tela confere repetindo com o mesmo clientRequestId. */
      res.status(500).json({ codigo: "resultado_desconhecido" });
    }
  };
}

export const confirmarHandler = rota(async (req, pessoa, previaId) => {
  const b = (req.body ?? {}) as { hash?: unknown; clientRequestId?: unknown };
  if (
    typeof b.hash !== "string" ||
    typeof b.clientRequestId !== "string" ||
    !UUID.test(b.clientRequestId)
  )
    return { status: 400, corpo: { codigo: "pedido_invalido" } };
  return confirmarPrevia(db(req), pessoa, {
    previaId,
    hash: b.hash,
    clientRequestId: b.clientRequestId,
  });
});

export const consultarHandler = rota((req, pessoa, previaId) =>
  consultarPrevia(db(req), pessoa, previaId),
);

export const itensHandler = rota((req, pessoa, previaId) => {
  const inicio = Math.max(0, Math.trunc(Number(req.query.inicio) || 0));
  const quantos = Math.min(
    200,
    Math.max(1, Math.trunc(Number(req.query.quantos) || 100)),
  );
  return itensDaPrevia(db(req), pessoa, previaId, inicio, quantos);
});

export const refazerHandler = rota((req, pessoa, previaId) =>
  refazerPrevia(db(req), pessoa, previaId),
);

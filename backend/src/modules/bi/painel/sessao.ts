/**
 * Conferência de sessão ATIVA das rotas do painel (M-2 da revisão da F2). O `authMiddleware` só confere assinatura, expiração
 * e tenant do JWT; uma sessão revogada (logout, forceLogin em outro lugar) continuaria lendo. Aqui se consulta `sessoes_ativas`
 * pelo mesmo caminho do `bi-link` e do `/auth/verify` (`sessionRepository.findByToken`) — leitura do app, não dado do BI.
 * Fail-closed: sem sessão ativa → 401 SESSION_REVOKED; falha ao conferir → 503 (nunca deixa passar na dúvida).
 */
import type { NextFunction, Request, Response } from "express";

import { sessionRepository } from "../../auth/postgres-gateways";

export async function exigirSessaoAtiva(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const token = req.headers.authorization?.slice("Bearer ".length) ?? "";
  try {
    const sessao = token ? await sessionRepository.findByToken(token) : null;
    if (!sessao || !sessao.ativo) {
      res.status(401).json({
        code: "SESSION_REVOKED",
        message: "Sessão encerrada. Faça login novamente.",
      });
      return;
    }
  } catch {
    res.status(503).json({
      dadosReais: true,
      ok: false,
      erro: "Não consegui confirmar a sua sessão agora. Tente de novo em instantes.",
    });
    return;
  }
  next();
}

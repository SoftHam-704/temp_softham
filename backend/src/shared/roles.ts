import { Request, Response, NextFunction } from "express";

/**
 * Hierarquia de papéis do RepOne. Quanto maior o número, mais acesso.
 *
 *   user (1)      = OPERADOR  — vendedor de campo / digitador, foco em vender
 *   manager (2)   = GERÊNCIA  — supervisiona o time, vê o comercial e o BI; o Financeiro é só do MASTER
 *   admin (3)     = REPRESENTANTE MASTER — dono da empresa, acesso irrestrito
 *   superadmin(4) = SoftHam (Hamilton) — suporte/manutenção
 *
 * O role vem do JWT (auth.controller §5): master→admin, gerencia→manager, senão user.
 */
export const ROLE_LEVEL: Record<string, number> = {
  user: 1,
  manager: 2,
  admin: 3,
  superadmin: 4,
};

export const LEVEL = {
  OPERADOR: 1,
  GERENCIA: 2,
  MASTER: 3,
} as const;

/**
 * Nível do papel. Papel AUSENTE (ou vazio) = operador (o padrão histórico); papel PREENCHIDO mas desconhecido = 0.
 * O 0 só barra onde há checagem de nível (requireLevel, leiDaEscrita, os testes de nível nas rotas): rota que só
 * passa pelo authMiddleware continua servindo o papel desconhecido como operador. Não é "nenhum acesso".
 * Antes devolvia 1 em silêncio: um papel novo (ou um literal velho como "master") nascia operador sem ninguém decidir
 * (war game níveis-de-usuário F1-4, R1 / G1 §5). Papel novo entra em ROLE_LEVEL de propósito.
 */
export function levelOf(role?: string): number {
  return ROLE_LEVEL[role || "user"] ?? 0;
}

/**
 * Middleware que exige nível mínimo. Bloqueia no BACKEND (não só no menu).
 * Uso: router.use(requireLevel(LEVEL.GERENCIA))  ou  router.use(authMiddleware, requireLevel(LEVEL.MASTER))
 */
export function requireLevel(minLevel: number) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const lvl = levelOf(req.user?.role);
    /* nível 0 = papel desconhecido: nunca passa, nem num `requireLevel(0)` */
    if (lvl <= 0 || lvl < minLevel) {
      res.status(403).json({
        success: false,
        error: "FORBIDDEN",
        message: "Seu perfil não tem acesso a este recurso.",
      });
      return;
    }
    next();
  };
}

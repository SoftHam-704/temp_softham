import { NextFunction, Request, Response } from "express";
import { resolveVendedorScope } from "./scope";

/**
 * Porteiro de ESCRITA — exige master/gerência (`resolveVendedorScope` →
 * `isMaster`) pra qualquer requisição MUTANTE (POST/PUT/PATCH/DELETE).
 *
 * Nasceu no módulo `sellers` (RITO, correção nº2): no V1 a rota só tinha
 * `authMiddleware` — qualquer autenticado criava, editava e EXCLUÍA
 * qualquer vendedor. Aqui a disciplina muda: leitura continua livre pro
 * tenant, escrita exige master/gerência.
 *
 * Verifica `req.method` ANTES de resolver o escopo — de propósito montado
 * como `router.use(...)` no TOPO do router (não em cada rota individual, e
 * não como `.use(path, guard)` de sub-recurso como `industriaGuard`):
 * GET e sub-rotas novas herdam a proteção automaticamente por estarem
 * penduradas neste router, sem depender de alguém lembrar de decorar cada
 * `.post`/`.put`/`.delete` um a um — mesmo espírito de "sub-rota nova nasce
 * protegida" do `guardIndustriaNoEscopo` (`shared/industriaGuard.ts`),
 * adaptado pro caso em que READ e WRITE têm regras DIFERENTES no mesmo path.
 *
 * Responde **403**, não 404: aqui a existência do recurso não é segredo —
 * é a PERMISSÃO de mexer nele que falta (diferente do porteiro de carteira).
 */
const METODOS_ESCRITA = new Set(["POST", "PUT", "PATCH", "DELETE"]);

export function requireMasterWrite(mensagem: string) {
  return async function guardEscritaMaster(
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> {
    if (!METODOS_ESCRITA.has(req.method)) {
      next();
      return;
    }

    try {
      const { isMaster } = await resolveVendedorScope(
        req.user?.userId,
        req.user?.role,
      );

      if (!isMaster) {
        res.status(403).json({ success: false, message: mensagem });
        return;
      }

      next();
    } catch (error: any) {
      console.error("❌ [GUARD escrita-master]:", error.message);
      res.status(500).json({ success: false, message: error.message });
    }
  };
}

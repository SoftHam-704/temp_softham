import { NextFunction, Request, Response } from "express";
import { db } from "./db";
import { escopoDoRequest } from "./carteira";
import { opcoesDeEscopo, sqlIndustriaNaCarteira } from "./scope";

/**
 * Porteiro de SUB-RECURSO de indústria.
 *
 * `buildIndustryScope` (shared/orderScope.ts) resolve o escopo DENTRO da query
 * — é o jeito certo quando existe uma query sobre `fornecedores` pra filtrar
 * (list/get/update/delete de `/suppliers/:id`). Mas as sub-rotas
 * (`/:id/contacts`, `/:id/customers`, `/:id/goals`, `/:id/ia-knowledge`)
 * consultam OUTRAS tabelas — `contato_for`, `pedidos`, `ind_metas`,
 * `ia_conhecimento` — onde não há coluna de indústria pra pendurar a cláusula
 * sem reescrever cada SQL. Aí o escopo tem que ser checado ANTES, no `:id`.
 *
 * 🔴 RITO — o V1 não tinha NADA disso: só `GET /suppliers` filtrava por
 * carteira (`RepOne/.../suppliers.controller.ts:127-165`). Todo o resto —
 * inclusive `DELETE /suppliers/:id` (que INATIVA a indústria) e
 * `GET /:id/customers` (que expõe quem comprou, quanto e quando) — respondia
 * pra qualquer REP autenticado, de qualquer carteira.
 *
 * Middleware em vez de checagem por handler DE PROPÓSITO: sub-rota nova nasce
 * protegida por estar montada aqui, em vez de depender de alguém lembrar de
 * repetir a checagem pela décima vez.
 *
 * Responde **404**, não 403: quem não tem a indústria na carteira não deve nem
 * saber que ela existe (mesma postura do PUT/DELETE do controller).
 */
export async function guardIndustriaNoEscopo(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const id = parseInt(String(req.params.id), 10);
    if (!Number.isFinite(id)) {
      res.status(400).json({ success: false, message: "Indústria inválida." });
      return;
    }

    // Master/gerência ou interruptor desligado = livre; operador SEM vínculo = 404 (falha fechado).
    const escopo = await escopoDoRequest(req, { administrativo: true });
    if (escopo.modo === "livre") {
      next();
      return;
    }
    if (escopo.modo === "vazio") {
      res
        .status(404)
        .json({ success: false, message: "Indústria não encontrada." });
      return;
    }
    const venId = escopo.venId;

    const r = await db(req).query(
      sqlIndustriaNaCarteira(opcoesDeEscopo(req).escrita === true),
      [venId, id],
    );

    if (r.rowCount === 0) {
      res
        .status(404)
        .json({ success: false, message: "Indústria não encontrada." });
      return;
    }

    next();
  } catch (error: any) {
    console.error("❌ [GUARD industria]:", error.message);
    res.status(500).json({ success: false, message: error.message });
  }
}

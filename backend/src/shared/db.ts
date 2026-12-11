import { Request } from "express";
import { query, withTransaction } from "../config/db";

/**
 * SEAM multi-tenant (Fase 2 — missão "HOME VIVA", plano §0 infra compartilhada).
 * HOJE `db(req)` devolve sempre o mesmo `query` do pool fixo do `repone`
 * (search_path=softhamdev,public — `config/db.ts`): não há control-plane V2
 * vivo ainda, então não existe schema pra resolver por tenant.
 *
 * A ASSINATURA já recebe `req` de propósito: quando o control-plane V2 nascer
 * (múltiplos tenants, cada um com seu schema/pool), esta função passa a ler
 * `req.user?.schema` (ou `empresaId`) e devolver o pool/search_path certo —
 * SEM precisar tocar em nenhum módulo que já chama `db(req).query(...)`
 * (aux/orders/agenda desta fase, e o que vier depois). É o que evita rework
 * quando o multi-tenant chegar — por isso os módulos novos NÃO importam
 * `query` de `config/db` direto, e sim passam por aqui.
 */
export function db(_req: Request): {
  query: typeof query;
  transaction: typeof withTransaction;
} {
  /* `transaction` entrou com o porte do módulo Financeiro (2026-08-28).
     O V1 expõe `db.transaction(client => …)` no mesmo objeto do `query`, e o
     Financeiro é cópia na íntegra dele — é referência da frota, não se
     redesenha. Sem isto, baixa de conta e estorno rodariam SEM transação:
     uma parcela baixada com o lançamento do caixa faltando, e o dinheiro não
     fecha. O V2 já tinha o `withTransaction` (mesmo BEGIN/COMMIT/ROLLBACK);
     o que faltava era passá-lo pelo seam, e não que os módulos importassem
     de `config/db` direto — o que quebraria o multi-tenant futuro. */
  return { query, transaction: withTransaction };
}

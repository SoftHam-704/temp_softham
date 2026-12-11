import { Request, Response, NextFunction } from "express";
import { env } from "../config/env";
import { moduloLiberado } from "../config/modulosLiberados";

/* ============================================================================
   requireLabTenant — a trava do laboratório (PDF-D-08, Hamilton 2026-08-26)

   POR QUE ISTO EXISTE
   O pool do V2 fixa o `search_path` NA CONEXÃO (`config/db.ts`, libpq
   `-c search_path=${TENANT_SCHEMA},public`). Não há resolução de tenant por
   requisição: o backend autentica QUEM é o REP e depois consulta SEMPRE o mesmo
   schema. O JWT até carrega `schema` — o pool é que o ignora.

   Sem esta trava, uma rota que carregasse catálogo casaria o pedido de um REP
   contra a carteira de OUTRO. E o war game da importação por PDF mediu o que
   isso produz na prática: catálogo de carteira errada dá **0 de 128**, em
   silêncio. O REP veria "nenhum item encontrado" sem nada dizendo por quê —
   que é o pior resultado possível: erro que se parece com resposta.

   A DECISÃO (Hamilton escolheu a opção A, 2026-08-26)
   Autorizar a rota SOMENTE para o tenant do laboratório, com recusa EXPLÍCITA
   para token de qualquer outro. Entrega a prévia autenticada para teste sem
   fingir multitenancy que não existe.

   ⚠️ ISTO É DÍVIDA COM DATA DE VALIDADE, NÃO ARQUITETURA.
   Quando o V2 resolver tenant por requisição (`SET LOCAL search_path` por
   transação, ou pool por tenant), este middleware sai — e a rota passa a valer
   para a frota. Enquanto ele existir, existe porque o multitenancy NÃO existe.
   Remover a trava sem resolver o tenant é reintroduzir o vazamento entre
   carteiras.

   NÃO substitui autenticação: roda DEPOIS do `authMiddleware`, nunca no lugar
   dele. Aquele responde "quem é você"; este, "você pode estar aqui".
   ============================================================================ */

/** Código de erro do contrato — o frontend distingue disto de um 403 de papel. */
export const TENANT_NAO_AUTORIZADO = "TENANT_NAO_AUTORIZADO";

export function requireLabTenant(
  req: Request,
  res: Response,
  next: NextFunction,
) {
  const doToken = req.user?.schema;
  const doLaboratorio = env.TENANT_SCHEMA;

  /* Falha FECHADA em todos os caminhos: token sem `schema` é tão recusado
     quanto token de outro tenant. Ausência não é permissão — se o campo não
     veio, não há como afirmar que o REP pertence a este laboratório. */
  /* Empresa que não é a do servidor passa só com o módulo `lab` liberado para ela (`TENANT_MODULOS_LIBERADOS`).
     ⚠️ DECISÃO PENDENTE DE HAMILTON (A3): `lab` INCLUI o gasto com PDF por IA (`/orders/previa-pdf/analisar-com-ia`, que usa
     esta mesma trava). Liberar `lab` para uma empresa liberar também esse custo; separar em outro módulo é decisão dele. */
  if (
    !doToken ||
    (doToken !== doLaboratorio && !moduloLiberado(doToken, "lab"))
  ) {
    const texto =
      "Esta rota está liberada apenas para o tenant de laboratório enquanto o " +
      "RepOne V2 não resolve o tenant por requisição.";
    return res.status(403).json({
      success: false,
      code: TENANT_NAO_AUTORIZADO,
      codigo: TENANT_NAO_AUTORIZADO, // RN-52 (F7, parecer M-1)
      message: texto,
      mensagem: texto,
    });
  }

  return next();
}

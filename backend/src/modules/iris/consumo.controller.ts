/**
 * GET /iris/consumo — visibilidade da TRAVA DE ORÇAMENTO DE IA pro usuário
 * logado (Hamilton, 2026-07-31). Reusa o MESMO `avaliarOrcamento` que
 * `chat.controller.ts` chama pra decidir se degrada um turno — aqui ele só
 * devolve o retrato, não decide nada. Serve pra: (a) a UI mostrar ao REP
 * quanto ele já gastou hoje e quanto falta do teto do mês, e (b) provar que a
 * trava está medindo direito (é literalmente o mesmo cálculo).
 */
import { Request, Response } from "express";
import { avaliarOrcamento } from "../../shared/iris-orcamento";
import { consumoDoRepHoje, consumoDoTenantNoMes } from "../../shared/iris-uso";
import { cotaPorEmpresaValida } from "./preparoPorTenant";

/** Arredonda pra 2 casas sem os erros clássicos de ponto flutuante em R$. */
function brl(v: number): number {
  return Number(v.toFixed(2));
}

export async function consumoHandler(
  req: Request,
  res: Response,
): Promise<void> {
  const empresaId = req.user?.empresaId;
  const userId = req.user?.userId;

  /* Empresa que não é a do servidor, sem `empresaId`: o filtro por empresa sumiria e o retrato somaria todas (falha fechada). */
  if (!cotaPorEmpresaValida((req.user?.schema ?? "").trim(), empresaId)) {
    res.status(403).json({
      success: false,
      code: "IRIS_SEM_EMPRESA",
      message: "Não consegui identificar a empresa da sua sessão.",
    });
    return;
  }

  // `avaliarOrcamento` já soma REP-hoje e tenant-mês internamente (pra decidir
  // o nível); as duas chamadas abaixo pegam só a CONTAGEM de consultas, que o
  // veredicto não expõe — não vale mudar o shape do veredicto (usado pela
  // trava) só pra servir este endpoint de leitura.
  const [orcamento, repHoje, tenantMes] = await Promise.all([
    avaliarOrcamento(empresaId, userId),
    userId
      ? consumoDoRepHoje(userId, empresaId)
      : Promise.resolve({ custoUsd: 0, consultas: 0 }),
    empresaId
      ? consumoDoTenantNoMes(empresaId)
      : Promise.resolve({ custoUsd: 0, consultas: 0 }),
  ]);

  res.json({
    rep: {
      hojeBrl: brl(orcamento.consumoRepHojeBrl),
      consultas: repHoje.consultas,
    },
    tenant: {
      mesBrl: brl(orcamento.consumoTenantMesBrl),
      consultas: tenantMes.consultas,
      tetoBrl: orcamento.tetoTenantMesBrl,
      percentual: Number(orcamento.percentualTeto.toFixed(1)),
    },
    nivel: orcamento.nivel,
  });
}

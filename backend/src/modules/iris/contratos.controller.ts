import { Request, Response } from "express";
import { CONTRATOS } from "./contratos";

/**
 * `GET /iris/contratos` — o REGISTRO de contratos de consulta, para a casca.
 *
 * ── Por que uma rota, e não embutido no turno ──────────────────────────────
 * A casca aceita `contratos?: RegistroDeContratos` no `IrisModal` e, com ele,
 * MEDE cada turno (`medirTurno`) — é assim que a C-03 e a C-10 saem de
 * `nao_avaliavel`. O registro precisava chegar lá de algum jeito.
 *
 * Duas rotas eram possíveis, e Hamilton decidiu (15/09): **rota própria**.
 * Medido antes de decidir: o registro serializado dá 1.408 bytes com UM
 * contrato. Embutido na resposta de `/iris/environment`, o REP pagaria esse
 * peso em TODA pergunta — e ele só cresce a cada tool que ganha contrato.
 * Buscado uma vez por sessão, custa uma requisição e nada mais.
 *
 * A terceira via — duplicar o registro como constante no frontend — foi
 * DESCARTADA: seriam duas fontes de verdade para o mesmo fato, que é como
 * nasceram as seis cópias do formatador de moeda (mortas no commit 28b5a32,
 * quatro delas com o MESMO defeito de fronteira do milhão).
 *
 * ── Por que `authMiddleware` ───────────────────────────────────────────────
 * O contrato não é segredo — descreve o que a consulta promete, não o dado.
 * Mas ele revela a FORMA das consultas (campos, papéis, o que cada tool
 * responde e o que não responde), e isso é mapa para quem quiser sondar.
 * Segue a disciplina do módulo: logado vê, anônimo não.
 *
 * ⚠️ É LEITURA DE CONSTANTE — não toca banco, não consome modelo, não gasta
 * orçamento de IA. Por isso não passa pelo entitlement do `chatHandler`.
 */
export async function contratosHandler(
  _req: Request,
  res: Response,
): Promise<void> {
  res.json({ success: true, data: CONTRATOS });
}

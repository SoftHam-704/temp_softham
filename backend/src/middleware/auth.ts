import { Request, Response, NextFunction } from "express";
import jwt from "jsonwebtoken";
import { env } from "../config/env";
import { ehTenantDoServidor, tenantAceito } from "../config/tenant";
import { comTenant } from "../config/tenantContexto";
import { moduloAberto } from "../shared/moduloAberto";
import {
  MODULO_NAO_HABILITADO,
  recusaDaRota,
  recusaDePreparoDaRota,
} from "./modulosDoTenant";
import { TENANT_NAO_AUTORIZADO } from "./requireLabTenant";
import { usuarioPodeEntrar } from "./usuarioAtivo";

export const USUARIO_INATIVO = "USUARIO_INATIVO";
export const ACESSO_NAO_CONFERIDO = "ACESSO_NAO_CONFERIDO";

/**
 * Shape do token espelha o que o backend V1 emite hoje (ver
 * RepOne/backend/src/middleware/auth.ts:JwtPayload) — o V2 CONSOME o mesmo token
 * (login continua no V1 neste laboratório), então o payload precisa bater 1:1.
 * Campos opcionais porque nem todo token trará todos (ex.: token de teste).
 */
export interface JwtPayload {
  userId: number;
  username?: string;
  role?: string;
  schema?: string;
  name?: string;
  empresaId?: number;
  cnpj?: string;
  /** iaAtiva — gate SERVER-SIDE do chat da IRIS (`modules/iris/entitlement.ts`).
   *
   * ⚠️ Desde 2026-08-26 o login emite SEMPRE `true` (o V2 é vendido integral, sem
   * bloqueio de rotina). O campo e o gate ficam: eles protegem CHAMADA AO MODELO,
   * que custa dinheiro, e são o lugar onde um dia se barra abuso. Token antigo
   * sem o campo continua sendo recusado — `=== true`, nunca truthy: é a lição do
   * fail-open de 2026-07-07, quando o auth do V1 comparava tipos errados e
   * devolvia `true` sempre. */
  iaAtiva?: boolean;
}

/* ⚠️ SAÍRAM do token em 2026-08-26: `nfseAtiva`, `biEnabled`, `crmRepEnabled`,
   `whatsappEnabled`, `portalLojistaEnabled`. Eram entitlements comerciais e
   NENHUM tinha consumo server-side — só declaração. O gate que sobreviveu
   (`iaAtiva`) sobreviveu porque tem consumidor real e protege custo. */

declare global {
  namespace Express {
    interface Request {
      user?: JwtPayload;
    }
  }
}

/**
 * Valida `Authorization: Bearer <token>` contra JWT_SECRET.
 * Mesmo contrato de erro do V1 ({code:'INVALID_TOKEN'}) — o frontend (api.ts) já
 * trata esse shape no interceptor 401, então a casca fina não pede reescrita lá.
 *
 * NÃO checa `sessoes_ativas` (revogação de sessão) aqui: essa checagem vive em
 * `GET /auth/verify` (boot-guard + heartbeat de 60 s do frontend).
 *
 * USUÁRIO ATIVO (Hamilton, 05/12/2026): depois da trava de tenant, confere em
 * `user_nomes` se o dono do token ainda pode entrar (`usuarioAtivo.ts`, resposta
 * positiva guardada por 30 s). Inativado ou fora do cadastro → 401
 * USUARIO_INATIVO. Se a conferência falhar → 503 ACESSO_NAO_CONFERIDO: recusa a
 * chamada, mas NÃO é 401, para ninguém ser deslogado por banco fora do ar.
 *
 * TRAVA DE TENANT CENTRAL (D-TEN-01, Fase 1 — Hamilton 2026-10-31): depois do
 * `jwt.verify`, o `schema` do token tem de ser uma empresa aceita (`config/tenant.ts`:
 * fora do `TENANT_POR_REQUISICAO=on`, só `env.TENANT_SCHEMA`; comparação exata, sem
 * normalizar caixa). Ausente ou fora da lista → 403 TENANT_NAO_AUTORIZADO. Recusa por
 * padrão em TODA rota com JWT, inclusive as que ainda vão nascer. Aceita, a empresa
 * fica fixada no contexto para TUDO o que a requisição fizer depois daqui.
 * Ver docs/DESENHO-TRAVA-TENANT-2026-10-27.md e war-games/tenant-por-cnpj/.
 */
export function authMiddleware(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  const authHeader = req.headers.authorization;

  if (!authHeader?.startsWith("Bearer ")) {
    res
      .status(401)
      .json({ code: "INVALID_TOKEN", message: "Token não fornecido" });
    return;
  }

  const token = authHeader.slice("Bearer ".length);

  try {
    req.user = jwt.verify(token, env.JWT_SECRET) as JwtPayload;
  } catch {
    res
      .status(401)
      .json({ code: "INVALID_TOKEN", message: "Token inválido ou expirado" });
    return;
  }

  const doToken = req.user.schema;
  if (!tenantAceito(doToken)) {
    res.status(403).json({
      success: false,
      code: TENANT_NAO_AUTORIZADO,
      codigo: TENANT_NAO_AUTORIZADO, // RN-52 (F7, parecer M-1): a tela lê `codigo`
      message:
        "Este servidor atende um único tenant; o seu acesso é de outra empresa.",
      mensagem:
        "Este servidor atende um único tenant; o seu acesso é de outra empresa.",
    });
    return;
  }

  /* Empresa nova (só existe no `on`): cada módulo só abre se liberado para ela em `TENANT_MODULOS_LIBERADOS`. */
  const recusar = (recusa: string): void => {
    const texto =
      recusa === MODULO_NAO_HABILITADO
        ? "Este módulo ainda não está habilitado para a sua empresa."
        : "Este módulo foi liberado para a sua empresa, mas ainda não está preparado para ela. Fale com o suporte.";
    res.status(403).json({
      success: false,
      code: recusa,
      codigo: recusa,
      message: texto,
      mensagem: texto,
    });
  };
  let conferirPreparo = false;
  if (!ehTenantDoServidor(doToken)) {
    req.user.iaAtiva = false; // fechado até o preparo da IRIS ser conferido (abaixo); vale também fora de `/iris`
    const recusa = recusaDaRota(req, doToken);
    if (recusa) {
      recusar(recusa);
      return;
    }
    conferirPreparo = true;
  }

  /* `next` fica fora do tratamento de falha: erro da rota não pode virar «não consegui conferir». */
  const userId = req.user.userId;
  const seguir = (): void =>
    comTenant(doToken, () => {
      usuarioPodeEntrar(req, userId).then(
        (pode) => {
          if (pode) {
            next();
            return;
          }
          res.status(401).json({
            code: USUARIO_INATIVO,
            message:
              "O seu acesso ao RepOne está desativado. Fale com o gestor.",
          });
        },
        (err) => {
          console.error("[auth] conferir usuário ativo:", err?.message ?? err);
          res.status(503).json({
            success: false,
            code: ACESSO_NAO_CONFERIDO,
            message: "Não consegui conferir o seu acesso agora. Tente de novo.",
          });
        },
      );
    });
  /* Empresa nova: o preparo do banco (BI) é conferido antes de seguir; empresa do servidor segue direto, como antes. */
  if (!conferirPreparo) {
    seguir();
    return;
  }
  const usuario = req.user;
  const conferir = async (): Promise<string | null> => {
    const recusa = await recusaDePreparoDaRota(req, doToken);
    if (recusa) return recusa;
    /* `iaAtiva` (gate do chat, do consumo e do panorama) só abre com a IRIS liberada E preparada para a empresa. */
    usuario.iaAtiva = await moduloAberto(doToken, "iris");
    return null;
  };
  conferir().then(
    (recusa) => (recusa ? recusar(recusa) : seguir()),
    () => recusar("MODULO_SEM_PREPARO_POR_TENANT"),
  );
}

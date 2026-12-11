import { randomUUID } from "node:crypto";
import { Request, Response } from "express";
import jwt from "jsonwebtoken";
import { env } from "../../config/env";
import {
  ehTenantDoServidor,
  modoTenant,
  tenantAceito,
} from "../../config/tenant";
import { comTenant } from "../../config/tenantContexto";
import { moduloAberto } from "../../shared/moduloAberto";
import { TENANT_NAO_AUTORIZADO } from "../../middleware/requireLabTenant";
import { AuthFailure, AuthService, assertTenantRoute } from "./auth-service";
import { RESUMO_VAZIO, type ResumoPermissoes } from "../../shared/permissoes";
import type {
  MasterGateway,
  SessionRepository,
  TenantGateway,
  TenantRoute,
  TenantUser,
} from "./ports";

/**
 * Handlers HTTP do login V2-nativo. Recebem os gateways/serviço por injeção
 * (`createAuthController`) — é o que deixa `login`/`verify`/`logout` testáveis
 * com adaptadores falsos, sem Express real nem banco (`test/auth.test.ts`).
 * `auth.routes.ts` monta a instância real com `postgres-gateways.ts`.
 */

export interface AuthControllerDeps {
  authService: AuthService;
  master: MasterGateway;
  tenant: TenantGateway;
  sessions: SessionRepository;
  /**
   * Permissões do grupo do usuário, entregues no login e no verify para o front esconder menu e botão.
   * Opcional: ausente = sem restrição (testes antigos). A VERDADE do bloqueio é o middleware no backend;
   * isto é conforto de tela. Falha do loader NUNCA derruba o login (devolve resumo vazio).
   */
  permissions?: (
    userId: number,
    role: string,
    schema: string,
  ) => Promise<ResumoPermissoes>;
}

interface LoginBody {
  cnpj?: unknown;
  nome?: unknown;
  sobrenome?: unknown;
  password?: unknown;
  forceLogin?: unknown;
}

/**
 * Role por flag EXPLÍCITA — nunca substring "hamilton" (herança ruim #3 do V1).
 * Superadmin por CÓDIGO (`SUPERADMIN_CODES`) ou por `usuario` (`SUPERADMIN_USERS`);
 * o código vem primeiro porque é a chave estável — no lab REAL o `usuario` do
 * Hamilton é NULL, então só a lista por nome deixaria o dono como `admin`
 * (divergência do V1 pega na prova ao vivo de 2026-07-27).
 * As duas listas valem SÓ na empresa do servidor: o código e o nome do usuário se repetem entre empresas.
 */
export function resolveRole(
  user: TenantUser,
  schema: string,
): "superadmin" | "admin" | "manager" | "user" {
  const listas = ehTenantDoServidor(schema);
  const codigo = Number(user.id);
  if (
    listas &&
    Number.isInteger(codigo) &&
    env.SUPERADMIN_CODES.includes(codigo)
  ) {
    return "superadmin";
  }
  const usuarioLower = (user.usuario || "").trim().toLowerCase();
  if (listas && usuarioLower && env.SUPERADMIN_USERS.includes(usuarioLower)) {
    return "superadmin";
  }
  if (user.master) return "admin";
  if (user.gerencia) return "manager";
  return "user";
}

/**
 * isPromotor — vendedor com `ven_cumpremetas='N'` e role `user` ganha UI mobile
 * reduzida (V1). Fixado em `false` nesta fase: (1) só faria sentido para role
 * `user`, que não existe no lab (todos master/gerência); (2) o join
 * `vendedores.ven_codusu = user_nomes.codigo` está QUEBRADO em 8/10 usuários do
 * clone (achado crítico do dba, PLANO-MIGRACAO-V2-NATIVO.md §2) — calcular isso
 * aqui hoje arriscaria resolver o vendedor ERRADO. TODO: reativar quando
 * `ven_codusu` for ressincronizado (checklist §5 item 11) e o 1º REP `user` real
 * existir.
 */
function resolveIsPromotor(_user: TenantUser, role: string): boolean {
  void role;
  return false;
}

/**
 * Empresa que não é a do servidor: um `false` EXPLÍCITO para cada módulo NÃO aberto; módulo aberto fica de fora (ausente =
 * ligado, como o front já lê). `iris` e `bi` só abrem com liberação em `TENANT_MODULOS_LIBERADOS` E preparo do banco conferido
 * (`shared/moduloAberto.ts`; falha fechada). A empresa do servidor não recebe nenhum campo.
 */
export async function flagsDeModulos(
  schema: string,
): Promise<Record<string, false>> {
  if (ehTenantDoServidor(schema)) return {};
  const out: Record<string, false> = {};
  if (!(await moduloAberto(schema, "iris"))) out["iaAtiva"] = false;
  if (!(await moduloAberto(schema, "bi"))) out["biEnabled"] = false;
  if (!(await moduloAberto(schema, "portal")))
    out["portalLojistaEnabled"] = false;
  if (!(await moduloAberto(schema, "email"))) out["emailEnabled"] = false;
  if (!(await moduloAberto(schema, "customers")))
    out["customersEnabled"] = false;
  return out;
}

function buildUserResponse(
  user: TenantUser,
  route: TenantRoute,
  role: string,
  perm: ResumoPermissoes = RESUMO_VAZIO,
  flags: Record<string, false> = {},
) {
  return {
    id: Number(user.id),
    codigo: Number(user.id),
    empresa_id: route.companyId,
    nome: user.nome,
    sobrenome: user.sobrenome,
    iniciais: user.iniciais,
    role,
    empresa: route.companyName,
    cnpj: route.cnpj,
    /* Os entitlements comerciais saíram da resposta em 2026-08-26 (o V2 é
       vendido integral) — junto com `ramoatv`, que ninguém consumia. O que
       resta decide acesso de PAPEL, não de contrato. */
    isPromotor: resolveIsPromotor(user, role),
    /* Grupo de usuário e o que ele esconde/restringe (calculado pelo MESMO loader do middleware).
       O grupo NÃO vai no JWT: token velho não carrega permissão velha. */
    grupo: perm.grupo,
    telasBloqueadas: perm.telasBloqueadas,
    telasRestritas: perm.telasRestritas,
    /* Empresa nova entra sem IRIS, BI e portal (o bloqueio de verdade é o `authMiddleware`). A empresa do
       servidor não recebe estes campos: resposta igual à de antes. */
    ...flags,
  };
}

function buildTenantConfigResponse(route: TenantRoute) {
  // SEM dbConfig — herança ruim #5 do V1 (nunca expor host/porta/banco/usuário/senha ao frontend).
  // Desde 2026-08-26 nem existe o que expor: as credenciais saíram do porteiro.
  return { cnpj: route.cnpj, schema: route.schema };
}

function signToken(
  user: TenantUser,
  route: TenantRoute,
  role: string,
  iaAtiva: boolean,
): string {
  const payload = {
    userId: Number(user.id),
    username: user.usuario,
    role,
    schema: route.schema,
    name: `${user.nome} ${user.sobrenome}`.trim(),
    empresaId: route.companyId,
    cnpj: route.cnpj,
    /* `iaAtiva: true` FIXO desde 2026-08-26. Lia `plano_ia_nivel` do porteiro,
       que era entitlement COMERCIAL — e o V2 é vendido integral.

       ⚠️ O campo CONTINUA no token de propósito, e o gate `podeUsarIrisChat`
       continua de pé: ele protege CHAMADA AO MODELO, que custa dinheiro, e é a
       lição do fail-open de 2026-07-07 (o auth do V1 comparava tipos errados e
       devolvia `true` sempre). Apagar o gate para "simplificar" removeria o
       ponto onde um dia se barra abuso; deixá-lo lendo um campo que sempre vem
       `true` mantém a estrutura e torna a decisão explícita e reversível numa
       linha. Os demais gates comerciais saíram do token porque ninguém os
       consumia server-side. */
    iaAtiva,
  };
  // `jwtid` (jti) único: o `token_sessao` gravado É o JWT; sem o jti, dois logins
  // do mesmo usuário no MESMO segundo gerariam tokens byte-a-byte iguais (payload +
  // iat idênticos) → colisão em `sessoes_ativas`. O nonce garante token único.
  return jwt.sign(payload, env.JWT_SECRET, {
    expiresIn: env.JWT_EXPIRES_IN,
    jwtid: randomUUID(),
  } as jwt.SignOptions);
}

function extractToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header?.startsWith("Bearer ")) return null;
  return header.slice("Bearer ".length);
}

function respondAuthFailure(res: Response, error: AuthFailure): void {
  res
    .status(error.statusCode)
    .json({ code: error.code, message: error.message });
}

function respondInternalError(res: Response, err: unknown, ctx: string): void {
  console.error(`❌ [auth] ${ctx}:`, (err as Error)?.message ?? err);
  res.status(500).json({ code: "INTERNAL_ERROR", message: "Erro interno" });
}

export function createAuthController(deps: AuthControllerDeps) {
  const { authService, master, tenant, sessions } = deps;

  async function resumoDoUsuario(
    userId: number,
    role: string,
    schema: string,
  ): Promise<ResumoPermissoes> {
    if (!deps.permissions) return RESUMO_VAZIO;
    try {
      return await deps.permissions(userId, role, schema);
    } catch (err) {
      console.error("❌ [auth] permissões:", (err as Error)?.message ?? err);
      return RESUMO_VAZIO;
    }
  }

  async function login(req: Request, res: Response): Promise<void> {
    try {
      const body = req.body as LoginBody;
      const cnpj =
        typeof body.cnpj === "string" ? body.cnpj.replace(/\D/g, "") : "";
      const nome = typeof body.nome === "string" ? body.nome.trim() : "";
      const sobrenome =
        typeof body.sobrenome === "string" ? body.sobrenome.trim() : "";
      const password = typeof body.password === "string" ? body.password : "";
      const forceLogin = body.forceLogin === true;

      if (!cnpj || !nome || !sobrenome || !password) {
        res.status(400).json({
          code: "INVALID_BODY",
          message: "CNPJ, nome, sobrenome e senha são obrigatórios.",
        });
        return;
      }

      const { route, user } = await authService.authenticate({
        cnpj,
        nome,
        sobrenome,
        password,
      });
      /* TRAVA DE TENANT (D-TEN-01, Fase 1): empresa que este servidor não aceita
         (`config/tenant.ts`) é recusada AQUI, antes de contar/criar sessão — não deixa
         linha em `sessoes_ativas` nem emite token que o authMiddleware recusaria. */
      if (!tenantAceito(route.schema)) {
        res.status(403).json({
          code: TENANT_NAO_AUTORIZADO,
          message: "Esta empresa não está habilitada neste servidor.",
        });
        return;
      }

      /* Daqui em diante (sessão e permissões) o trabalho é da empresa autenticada. */
      await comTenant(route.schema, async () => {
        const role = resolveRole(user, route.schema);
        const userId = Number(user.id);

        // Limite de sessões — LÊ `limite_sessoes` do porteiro (herança ruim #2: nunca hardcode).
        const activeSessions = await sessions.countActive(
          route.companyId,
          userId,
        );
        if (activeSessions >= route.limiteSessoes && !forceLogin) {
          res.status(409).json({
            code: "SESSION_LIMIT_REACHED",
            message: `Limite de ${route.limiteSessoes} sessão(ões) simultânea(s) atingido.`,
            limit: route.limiteSessoes,
            activeSessions,
          });
          return;
        }
        if (forceLogin) {
          await sessions.deactivateAllForUser(route.companyId, userId);
        }

        const token = signToken(
          user,
          route,
          role,
          await moduloAberto(route.schema, "iris"),
        );

        // Sessão PRÓPRIA no lab (decisão de Hamilton 2026-07-27) — token vira o `token_sessao`.
        await sessions.create({
          empresaId: route.companyId,
          tenantUserId: userId,
          tokenSessao: token,
          ip: req.ip ?? req.socket?.remoteAddress ?? null,
          userAgent: req.headers["user-agent"] ?? null,
        });

        res.json({
          success: true,
          token,
          user: buildUserResponse(
            user,
            route,
            role,
            await resumoDoUsuario(userId, role, route.schema),
            await flagsDeModulos(route.schema),
          ),
          tenantConfig: buildTenantConfigResponse(route),
        });
      });
    } catch (err) {
      if (err instanceof AuthFailure) {
        respondAuthFailure(res, err);
        return;
      }
      respondInternalError(res, err, "login");
    }
  }

  async function verify(req: Request, res: Response): Promise<void> {
    try {
      const token = extractToken(req);
      // authMiddleware já validou assinatura/expiração antes de chegar aqui; sem
      // token bem-formado não haveria req.user — defensivo, não deveria disparar.
      if (!token || !req.user?.empresaId || !req.user?.userId) {
        res
          .status(401)
          .json({ code: "SESSION_REVOKED", message: "Sessão inválida." });
        return;
      }

      // Fail-closed: sessão precisa existir E estar ativa (revogação/forceLogin de outra aba).
      const session = await sessions.findByToken(token);
      if (!session || !session.ativo) {
        res.status(401).json({
          code: "SESSION_REVOKED",
          message: "Sessão encerrada. Faça login novamente.",
        });
        return;
      }
      await sessions.touch(token);

      // Entitlements FRESCOS — relê o porteiro (o token pode ter sido emitido há horas).
      const route = await master.findActiveCompanyById(req.user.empresaId);
      if (!route) {
        res.status(401).json({
          code: "SESSION_REVOKED",
          message: "Empresa não encontrada ou inativa.",
        });
        return;
      }
      if (route.blocked) {
        res.status(403).json({
          code: "COMPANY_BLOCKED",
          message: "O acesso desta empresa está temporariamente bloqueado.",
        });
        return;
      }

      // Mesma doutrina do login: valida a rota ANTES de usar o schema em SQL
      // dinâmico (o revisor pegou que o verify pulava isto). REJEITA (503), não sanitiza.
      const safeRoute = assertTenantRoute(route);
      /* No `on`, as permissões e o cache delas são da empresa do token: rota que mudou de schema derruba a sessão. */
      if (modoTenant() === "on" && safeRoute.schema !== req.user.schema) {
        res.status(401).json({
          code: "SESSION_REVOKED",
          message: "O cadastro da empresa mudou. Faça login novamente.",
        });
        return;
      }
      const user = await tenant.findActiveUserById(
        safeRoute,
        String(req.user.userId),
      );
      if (!user) {
        res.status(401).json({
          code: "SESSION_REVOKED",
          message: "Usuário não encontrado.",
        });
        return;
      }

      const role = resolveRole(user, safeRoute.schema);
      res.json({
        success: true,
        user: buildUserResponse(
          user,
          safeRoute,
          role,
          await resumoDoUsuario(Number(user.id), role, safeRoute.schema),
          await flagsDeModulos(safeRoute.schema),
        ),
      });
    } catch (err) {
      if (err instanceof AuthFailure) {
        respondAuthFailure(res, err);
        return;
      }
      respondInternalError(res, err, "verify");
    }
  }

  async function logout(req: Request, res: Response): Promise<void> {
    try {
      const token = extractToken(req);
      if (token) {
        await sessions.deactivate(token);
      }
      res.json({ success: true });
    } catch (err) {
      respondInternalError(res, err, "logout");
    }
  }

  return { login, verify, logout };
}

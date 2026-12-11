import type {
  MasterGateway,
  PasswordGateway,
  TenantGateway,
  TenantRoute,
  TenantUser,
} from "./ports";

/** Schema qualificado com aspas em SQL dinâmico — inteiro contra o padrão, senão REJEITA (nunca sanitiza). */
const SCHEMA_PATTERN = /^[a-z][a-z0-9_]{1,62}$/;

/** Mesma mensagem pra CNPJ inexistente e senha errada — invariante §7 do plano (não-enumerante). */
const MENSAGEM_CREDENCIAL_INVALIDA =
  "CNPJ, nome, sobrenome ou senha incorretos.";

export class AuthFailure extends Error {
  constructor(
    public readonly code:
      "INVALID_CREDENTIALS" | "COMPANY_BLOCKED" | "TENANT_UNAVAILABLE",
    message: string,
    public readonly statusCode: 401 | 403 | 503,
  ) {
    super(message);
  }
}

/**
 * Valida a rota do tenant ANTES de qualquer uso em SQL dinâmico (`"${schema}".tabela`).
 * Schema fora do padrão → 503 TENANT_UNAVAILABLE.
 * REJEITA, nunca sanitiza (doutrina do validador SQL — remover caractere ruim
 * esconderia um ataque em vez de barrar o login).
 *
 * ⚠️ Validava também host/porta/banco/usuário, que vinham do porteiro por
 * tenant. Desde 2026-08-26 as credenciais são fixas, vêm do `.env` e são
 * conferidas no boot (`config/env.ts` aborta se faltar) — validar por login o
 * que já foi validado na partida seria teatro. O `schema` continua sendo
 * validado AQUI porque é o único campo da rota que entra em SQL dinâmico, e ele
 * vem do banco a cada login.
 */
export function assertTenantRoute(route: TenantRoute): TenantRoute {
  if (!SCHEMA_PATTERN.test(route.schema)) {
    throw new AuthFailure(
      "TENANT_UNAVAILABLE",
      "Não foi possível acessar sua empresa agora.",
      503,
    );
  }
  return route;
}

export interface AuthenticateInput {
  cnpj: string;
  nome: string;
  sobrenome: string;
  password: string;
}

export interface AuthenticateResult {
  route: TenantRoute;
  user: TenantUser;
}

/**
 * Orquestração PURA do login — não conhece Postgres (recebe os 3 gateways no
 * construtor). É o que permite testar o fluxo inteiro (`test/auth.test.ts`) com
 * adaptadores falsos, sem banco. Casa com o SEAM `db(req)` do plano (§0): os
 * gateways de infra (`postgres-gateways.ts`) é que sabem falar com o pool.
 */
export class AuthService {
  constructor(
    private readonly master: MasterGateway,
    private readonly tenant: TenantGateway,
    private readonly passwords: PasswordGateway,
  ) {}

  async authenticate(input: AuthenticateInput): Promise<AuthenticateResult> {
    // 1) Porteiro por CNPJ — a implementação real FILTRA `db_nome='repone'`
    //    (invariante anti-cross-produto, §7); não achou → 401 não-enumerante.
    const route = await this.master.findActiveCompanyByCnpj(input.cnpj);
    if (!route) {
      throw new AuthFailure(
        "INVALID_CREDENTIALS",
        MENSAGEM_CREDENCIAL_INVALIDA,
        401,
      );
    }

    // 2) Empresa bloqueada.
    if (route.blocked) {
      throw new AuthFailure(
        "COMPANY_BLOCKED",
        "O acesso desta empresa está temporariamente bloqueado. Fale com o suporte.",
        403,
      );
    }

    // 3) Rota válida antes de qualquer SQL dinâmico contra o tenant.
    const safeRoute = assertTenantRoute(route);

    // 4) Usuário do tenant (nome+sobrenome, case-insensitive).
    const user = await this.tenant.findActiveUser(
      safeRoute,
      input.nome,
      input.sobrenome,
    );
    if (
      !user ||
      !(await this.passwords.compare(input.password, user.passwordHash))
    ) {
      // Mesma mensagem do passo 1 — não revela se o CNPJ existe ou se foi a senha que errou.
      throw new AuthFailure(
        "INVALID_CREDENTIALS",
        MENSAGEM_CREDENCIAL_INVALIDA,
        401,
      );
    }

    /* 5) PONTE DE SENHA — autenticou com senha legada-plana? Grava bcrypt na hora.
       O catch continua ENGOLINDO o erro de propósito: falha de escrita NUNCA
       derruba um login que já autenticou.

       ⚠️ Mas agora ele LOGA. Descartar em silêncio escondeu por meses uma falha
       real: `softhamdev.user_nomes.senha` era `varchar(20)` e um hash bcrypt tem
       60 chars — TODO UPDATE falhava por tamanho, e a ponte parecia funcionar
       enquanto os 10 usuários seguiam em texto plano. Coluna ampliada para 255
       em 2026-08-26 (ver `dados/OPERACAO-2026-08-26-senha-bcrypt-softhamdev.md`).
       Engolir o erro é a política certa; engolir SEM CONTAR não é. */
    if (user.passwordStorage === "legacy-plain") {
      const hash = await this.passwords.hash(input.password);
      await this.tenant
        .upgradeLegacyPassword(safeRoute, user.id, hash)
        .catch((erro: unknown) => {
          console.error(
            `⚠️ [auth] ponte de senha falhou para o usuário ${user.id} em ` +
              `${safeRoute.schema} — o login SEGUIU normalmente, mas a senha ` +
              `continua em texto plano:`,
            erro instanceof Error ? erro.message : erro,
          );
        });
    }

    return { route: safeRoute, user };
  }
}

/**
 * Portas do módulo auth (login master→tenant) — o `AuthService` (auth-service.ts) conhece
 * SÓ estas interfaces, nunca Postgres. Implementação real em `postgres-gateways.ts`;
 * implementações falsas em `test/auth.test.ts` provam o fluxo inteiro SEM banco.
 *
 * Doutrina: `E:\Sistemas_ia\Clinicas\apps\api\src\auth\ports.ts` — padrão da casa,
 * certificado pelo Curador do IRIS Global (2026-07-27) — adaptado ao schema do
 * RepOne V2 (porteiro `salesmasters_master.public.representacao` + tenant `softhamdev.user_nomes`,
 * ver PLANO-MIGRACAO-V2-NATIVO.md §2 e §4 Fase 1). NÃO copiado verbatim: lá é
 * multi-banco (cada clínica tem seu próprio Postgres); aqui é 1 banco (`repone`)
 * com 1 schema por tenant — por isso `TenantRoute` carrega `schema`, não pools.
 */

/** Rota do tenant, resolvida a partir do porteiro `public.representacao`.
 *  "Entitlements" saiu do nome de propósito: eles não existem mais (2026-08-26). */
export interface TenantRoute {
  companyId: number;
  cnpj: string;
  companyName: string;
  blocked: boolean;
  /** A=Ativo · B=Bloqueado (nao entra) · I=Inadimplente · D=Degustacao.
   *  I e D ENTRAM — o aviso aparece fixo na statusbar (decisao de Hamilton, 2026-08-23). */
  status: "A" | "B" | "I" | "D";
  /** Schema do tenant (`softhamdev` no lab) — validado por `assertTenantRoute`
   *  antes de uso em SQL dinâmico. É o ÚNICO campo da rota que entra em SQL. */
  schema: string;
  /** `limite_sessoes` do porteiro — NUNCA hardcode (herança ruim #2 do V1). */
  limiteSessoes: number;
}

/* ⚠️ O QUE SAIU DAQUI em 2026-08-26, e por quê (Hamilton autorizou os dois):
 *
 * 1. CREDENCIAIS (`host`, `port`, `database`, `username`, `password`) — eram
 *    colunas por tenant no porteiro, incluindo `db_senha` EM TEXTO PLANO, que é
 *    o anti-padrão do master que o CLAUDE.md manda não repetir. São iguais para
 *    todos os tenants do V2, então vivem no `.env` (`config/env.ts`) e o pool
 *    já as lê de lá. Guardar senha de banco em tabela é dar a ela uma cópia a
 *    mais para vazar.
 *
 * 2. GATES COMERCIAIS (`biEnabled`, `whatsappEnabled`, `crmRepEnabled`,
 *    `nfseEnabled`, `iaPlanLevel`, `portalLojistaEnabled`) — *"o v2 será
 *    comercializado integralmente, sem cortes ou bloqueios"*. Removidos do
 *    frontend na mesma data; aqui saem da fonte.
 *
 * 3. `ramoatv` — era puro TRANSPORTE (medido: ninguém comparava nem exibia) e,
 *    numa tabela EXCLUSIVA de representação, o ramo é fixo por definição.
 *
 * O que NÃO saiu: `status` (decide acesso) e `limiteSessoes` (nunca hardcode). */

/** Usuário do tenant (`softhamdev.user_nomes`). */
export interface TenantUser {
  /** `codigo::text` — vira `userId` no JWT. */
  id: string;
  nome: string;
  sobrenome: string;
  usuario: string;
  iniciais: string | null;
  master: boolean;
  gerencia: boolean;
  passwordHash: string;
  /** `bcrypt` quando `senha` já começa com `$2`; `legacy-plain` = texto puro (herança #1 do V1). */
  passwordStorage: "bcrypt" | "legacy-plain";
}

/** Sessão ativa (`public.sessoes_ativas`). */
export interface SessionRecord {
  id: number;
  empresaId: number;
  tenantUserId: number;
  tokenSessao: string;
  ip: string | null;
  userAgent: string | null;
  criadoEm: Date;
  ultimaAtividade: Date;
  ativo: boolean;
  dataLogin: Date;
}

/**
 * Acesso ao porteiro `salesmasters_master.public.representacao` — tabela
 * EXCLUSIVA do RepOne V2 (2026-08-25), enxugada para 9 colunas em 2026-08-26.
 *
 * ⚠️ O comentário anterior aqui mandava filtrar `db_nome='repone'` e dizia que o
 * porteiro era `repone.public.empresas` compartilhado com a frota. As duas
 * coisas envelheceram: a `empresas` deixou de ser o porteiro do V2, e a coluna
 * `db_nome` não existe mais. **A invariante anti-cross-produto continua valendo
 * — quem a garante agora é a TABELA SEPARADA**, não uma cláusula WHERE.
 */
export interface MasterGateway {
  /** CNPJ já normalizado (só dígitos). */
  findActiveCompanyByCnpj(cnpjDigits: string): Promise<TenantRoute | null>;
  findActiveCompanyById(companyId: number): Promise<TenantRoute | null>;
}

/** Acesso ao tenant (`user_nomes` no schema resolvido pelo porteiro). */
export interface TenantGateway {
  findActiveUser(
    route: TenantRoute,
    nome: string,
    sobrenome: string,
  ): Promise<TenantUser | null>;
  findActiveUserById(
    route: TenantRoute,
    userId: string,
  ): Promise<TenantUser | null>;
  /** PONTE DE SENHA — grava o hash bcrypt no lugar do texto plano. Chamador SEMPRE encadeia `.catch(()=>undefined)`. */
  upgradeLegacyPassword(
    route: TenantRoute,
    userId: string,
    hash: string,
  ): Promise<void>;
}

export interface PasswordGateway {
  compare(plain: string, stored: string): Promise<boolean>;
  hash(plain: string): Promise<string>;
}

/** Repositório de sessão (`public.sessoes_ativas`) — port isolado de propósito: troca o
 * adapter pra plugar na futura plataforma central de sessões do master sem tocar o AuthService/controller. */
export interface SessionRepository {
  /** Conta sessões ativas do usuário na empresa, na janela viva (ver postgres-gateways.ts). */
  countActive(empresaId: number, tenantUserId: number): Promise<number>;
  deactivateAllForUser(empresaId: number, tenantUserId: number): Promise<void>;
  create(input: {
    empresaId: number;
    tenantUserId: number;
    tokenSessao: string;
    ip: string | null;
    userAgent: string | null;
  }): Promise<SessionRecord>;
  findByToken(token: string): Promise<SessionRecord | null>;
  touch(token: string): Promise<void>;
  deactivate(token: string): Promise<void>;
}

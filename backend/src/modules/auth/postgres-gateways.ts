import { query, queryMaster } from "../../config/db";
import { comTenant } from "../../config/tenantContexto";
import type {
  MasterGateway,
  SessionRecord,
  SessionRepository,
  TenantGateway,
  TenantRoute,
  TenantUser,
} from "./ports";

/**
 * Implementações Postgres dos gateways de `ports.ts`. Ao contrário do Clinicas
 * (multi-banco: cada clínica tem seu próprio Postgres, então os gateways abrem 1
 * pool por tenant), o RepOne V2 tem **1 banco só** (`repone`) — porteiro e tenant
 * moram no mesmo Postgres, em schemas diferentes (`public` × `softhamdev`...).
 * Por isso reaproveitamos o `query()` fixo de `config/db.ts` (mesmo pool do
 * resto do backend) em vez de abrir pools novos — mais simples, sem herança ruim.
 *
 * `public.empresas` e `public.sessoes_ativas` são SEMPRE qualificados (o pool tem
 * `search_path=softhamdev,public`; sem qualificar, uma query "empresas" cairia no
 * schema errado se algum dia existir uma tabela homônima no tenant).
 * `user_nomes` é qualificado por `"${route.schema}"` (validado por `assertTenantRoute`
 * ANTES de chegar aqui) — é o SEAM que deixa o gateway multi-tenant-ready mesmo
 * hoje servindo 1 tenant só (`softhamdev`). O login ainda não tem token, então é o gateway que fixa a empresa da rota
 * no contexto (`comTenant`) antes de tocar no schema dela.
 */

/* Só as colunas que a `representacao` enxuta tem (2026-08-26: 31 → 9).
   Credenciais de banco saíram para o `.env`; gates comerciais e `ramoatv`
   deixaram de existir. Ver `ports.ts` para o porquê de cada grupo. */
const ROUTE_SELECT = `
  SELECT
    id, cnpj, COALESCE(nome_fantasia, razao_social) AS company_name,
    status,
    status = 'B' AS blocked,
    db_schema, limite_sessoes
  FROM public.representacao
`;

/* PORTEIRO EXCLUSIVO DO V2 (2026-08-23, decisão de Hamilton).
 * Antes: `public.empresas` — a mesma tabela que roteia a frota inteira (71 linhas,
 * 15 bancos diferentes, campos mortos e reaproveitados que a auditoria pegou).
 * Agora: `public.representacao` — tabela nova, só do RepOne V2, que recebe rep por
 * rep conforme migram. A `empresas` continua servindo o V1, intocada.
 * Vive em `salesmasters_master` — banco DIFERENTE do tenant, então é lido pelo
 * `masterPool` (config/db.ts), não pelo pool do tenant.
 *
 * Correção de rumo: até hoje o V2 resolvia o tenant lendo o `public` do PRÓPRIO
 * banco, porque não existia porteiro dele. Agora existe, e é exclusivo do V2 —
 * a `empresas` continua servindo o V1, intocada.
 */

function mapRoute(row: any): TenantRoute {
  return {
    companyId: Number(row.id),
    cnpj: row.cnpj,
    companyName: row.company_name,
    blocked: row.blocked,
    status: row.status,
    schema: row.db_schema,
    limiteSessoes: Number(row.limite_sessoes) || 1,
  };
}

export const masterGateway: MasterGateway = {
  async findActiveCompanyByCnpj(cnpjDigits) {
    /* `status <> 'B'`: I (inadimplente) e D (degustação) ENTRAM — o aviso é fixo na
     * statusbar. Só B barra. Antes era `status = 'ATIVO'`, que com o novo char(1)
     * não casaria com NADA e trancaria a frota inteira para fora.
     *
     * `AND db_nome='repone'` era a trava anti-cross-produto de quando o porteiro
     * era o `public.empresas` compartilhado. REMOVIDA em 2026-08-26 junto com a
     * própria coluna: a `representacao` é EXCLUSIVA do V2, então a tabela
     * separada É a trava — a cláusula filtrava por uma coluna que não existe
     * mais. */
    const result = await queryMaster(
      `${ROUTE_SELECT}
       WHERE regexp_replace(cnpj, '[^0-9]', '', 'g') = $1
         AND status <> 'B'
       ORDER BY id
       LIMIT 1`,
      [cnpjDigits],
    );
    return result.rows[0] ? mapRoute(result.rows[0]) : null;
  },

  async findActiveCompanyById(companyId) {
    const result = await queryMaster(
      `${ROUTE_SELECT}
       WHERE id = $1
         AND status <> 'B'
       LIMIT 1`,
      [companyId],
    );
    return result.rows[0] ? mapRoute(result.rows[0]) : null;
  },
};

function mapUser(row: any): TenantUser | null {
  if (!row?.senha) return null;
  return {
    id: row.id,
    nome: row.nome,
    sobrenome: row.sobrenome,
    usuario: row.usuario,
    iniciais: row.iniciais ?? null,
    master: row.master === true,
    gerencia: row.gerencia === true,
    passwordHash: String(row.senha),
    passwordStorage: String(row.senha).startsWith("$2")
      ? "bcrypt"
      : "legacy-plain",
  };
}

export const tenantGateway: TenantGateway = {
  async findActiveUser(route: TenantRoute, nome, sobrenome) {
    // RITO DO MÓDULO (Hamilton, 2026-07-27): o V1 NÃO filtra `ativo` no login —
    // usuário desativado ainda entrava. Estranheza do V1 NÃO entra no V2 sem ajuste.
    // `ativo IS DISTINCT FROM false` barra só o EXPLICITAMENTE desativado; NULL e
    // true passam (não tranca ninguém por dado ausente do legado).
    // `ORDER BY codigo` = determinístico: com homônimos (dois "Hamilton Silva" no
    // mesmo tenant), o Postgres sem ordenação devolveria linha ARBITRÁRIA → login
    // intermitente / conta errada. Fixa sempre o menor código. (Achado do revisor;
    // a colisão real de nome+sobrenome é dívida do schema — §7 item 6 do plano.)
    const result = await comTenant(route.schema, () =>
      query(
        `SELECT codigo::text AS id, nome, sobrenome, usuario, iniciais, master, gerencia, senha
         FROM "${route.schema}".user_nomes
        WHERE lower(nome) = lower($1) AND lower(sobrenome) = lower($2)
          AND ativo IS DISTINCT FROM false
        ORDER BY codigo
        LIMIT 1`,
        [nome, sobrenome],
      ),
    );
    return mapUser(result.rows[0]);
  },

  async findActiveUserById(route: TenantRoute, userId) {
    const result = await comTenant(route.schema, () =>
      query(
        `SELECT codigo::text AS id, nome, sobrenome, usuario, iniciais, master, gerencia, senha
         FROM "${route.schema}".user_nomes
        WHERE codigo::text = $1
          AND ativo IS DISTINCT FROM false
        LIMIT 1`,
        [userId],
      ),
    );
    return mapUser(result.rows[0]);
  },

  async upgradeLegacyPassword(route: TenantRoute, userId, hash) {
    await comTenant(route.schema, () =>
      query(
        `UPDATE "${route.schema}".user_nomes SET senha = $1 WHERE codigo::text = $2`,
        [hash, userId],
      ),
    );
  },
};

function mapSession(row: any): SessionRecord {
  return {
    id: Number(row.id),
    empresaId: Number(row.empresa_id),
    tenantUserId: Number(row.tenant_user_id),
    tokenSessao: row.token_sessao,
    ip: row.ip ?? null,
    userAgent: row.user_agent ?? null,
    criadoEm: row.criado_em,
    ultimaAtividade: row.ultima_atividade,
    ativo: row.ativo === true,
    dataLogin: row.data_login,
  };
}

/** Janela de "sessão viva" pra contagem do limite — evita contar sessão morta que nunca foi desativada. */
const JANELA_SESSAO_VIVA = "15 minutes";

export const sessionRepository: SessionRepository = {
  async countActive(empresaId, tenantUserId) {
    const result = await query<{ count: string }>(
      `SELECT count(*)::text AS count
         FROM public.sessoes_ativas
        WHERE empresa_id = $1 AND tenant_user_id = $2 AND ativo = true
          AND ultima_atividade > now() - interval '${JANELA_SESSAO_VIVA}'`,
      [empresaId, tenantUserId],
    );
    return Number(result.rows[0]?.count ?? 0);
  },

  async deactivateAllForUser(empresaId, tenantUserId) {
    await query(
      `UPDATE public.sessoes_ativas SET ativo = false
        WHERE empresa_id = $1 AND tenant_user_id = $2 AND ativo = true`,
      [empresaId, tenantUserId],
    );
  },

  async create(input) {
    const result = await query(
      `INSERT INTO public.sessoes_ativas
         (empresa_id, tenant_user_id, token_sessao, ip, user_agent, criado_em, ultima_atividade, ativo, data_login)
       VALUES ($1, $2, $3, $4, $5, now(), now(), true, now())
       RETURNING id, empresa_id, tenant_user_id, token_sessao, ip, user_agent, criado_em, ultima_atividade, ativo, data_login`,
      [
        input.empresaId,
        input.tenantUserId,
        input.tokenSessao,
        input.ip,
        input.userAgent,
      ],
    );
    return mapSession(result.rows[0]);
  },

  async findByToken(token) {
    const result = await query(
      `SELECT id, empresa_id, tenant_user_id, token_sessao, ip, user_agent, criado_em, ultima_atividade, ativo, data_login
         FROM public.sessoes_ativas
        WHERE token_sessao = $1
        LIMIT 1`,
      [token],
    );
    return result.rows[0] ? mapSession(result.rows[0]) : null;
  },

  async touch(token) {
    await query(
      `UPDATE public.sessoes_ativas SET ultima_atividade = now() WHERE token_sessao = $1 AND ativo = true`,
      [token],
    );
  },

  async deactivate(token) {
    await query(
      `UPDATE public.sessoes_ativas SET ativo = false WHERE token_sessao = $1`,
      [token],
    );
  },
};

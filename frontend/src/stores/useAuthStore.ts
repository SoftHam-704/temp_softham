import { create } from "zustand";
import { persist } from "zustand/middleware";

/* A mesma base do `lib/api.ts`, REPETIDA de propósito e não importada: o
   `api.ts` lê o `sm_token` que este store grava, e importá-lo de volta fecharia
   um ciclo entre os dois módulos. São três linhas; o ciclo custaria mais.
   Se a expressão de lá mudar, esta muda junto — está travada em teste. */
const API_BASE = import.meta.env.DEV
  ? "/api"
  : (import.meta.env.VITE_API_URL || "https://sm-v2.softham.com.br") + "/api";

/**
 * Espelha e:\Sistemas_ia\RepOne\src\shared\stores\useAuthStore.ts (V1) — mesma
 * chave de localStorage ("sm_token" / "sm_auth_state") de propósito, pra manter
 * o contrato com o backend compartilhado. Reduzido aos campos que o V2 já usa;
 * ampliar aqui conforme o V1 for sendo migrado (bi/whatsapp/crm/iris flags etc).
 */
/**
 * Papéis e níveis — espelho de backend/src/shared/roles.ts do V1.
 * user(1) < manager(2) < admin(3) < superadmin(4).
 */
export const ROLE_LEVEL: Record<string, number> = {
  user: 1,
  manager: 2,
  admin: 3,
  superadmin: 4,
};

export interface User {
  id: number;
  codigo: number;
  empresa_id: number;
  nome: string;
  sobrenome: string;
  iniciais?: string;
  role: string;
  empresa: string;
  cnpj: string;
  ramoatv?: string;
  /* ——— Entitlements comerciais: REMOVIDOS em 2026-08-26 ———
     Decisão de Hamilton: *"Não vamos mais usar os bloqueios de rotinas, o v2
     será comercializado integralmente, sem cortes ou bloqueios"* — e, no mesmo
     dia, *"também pode remover o nfse"*.

     Saíram daqui: `biEnabled`, `whatsappEnabled`, `crmRepEnabled`,
     `portalLojistaEnabled` (o `ios_enabled` do master), `nfseEnabled` e
     `iaPlanLevel`. Eram herança do control plane do V1, que vendia módulo a
     módulo. O V2 vende inteiro — módulo pago não existe mais como conceito.

     ⚠️ O que NÃO saiu, e não é a mesma coisa: `role`. Entitlement comercial
     responde "a empresa comprou?"; permissão de papel responde "esta pessoa
     pode?". A segunda continua valendo — preposto não vê o que o rep vê. */

  /* Módulos que uma empresa NOVA ainda não tem (11/12/2026): o login manda `false` só para ela; ausente = ligado.
     O servidor barra com 403 MODULO_NAO_HABILITADO; o front só esconde. */
  iaAtiva?: boolean;
  biEnabled?: boolean;
  portalLojistaEnabled?: boolean;
  /** e-mail (envio, central, pedido por e-mail) e Customers: `false` explícito só para empresa sem o módulo liberado. */
  emailEnabled?: boolean;
  customersEnabled?: boolean;

  /** vendedor com ven_cumpremetas='N' e role user — UI mobile reduzida */
  isPromotor?: boolean;

  /* ——— Permissões por GRUPO (02/10/2026) ———
     Entregues no login e RENOVADAS a cada `/auth/verify` (boot + heartbeat de 60 s), então uma mudança
     de grupo vale sem relogin. O front só ESCONDE; o backend é quem barra (403 FORBIDDEN_MENU).
     Sem grupo = vê tudo; master/superadmin nunca são limitados. */
  grupo?: string | null;
  /** Telas escondidas (chave canônica, seção já expandida pelo servidor). */
  telasBloqueadas?: string[];
  /** Telas visíveis com ação negada: `{ clientes: { incluir:false, modificar:true, excluir:false } }`. */
  telasRestritas?: Record<string, { incluir: boolean; modificar: boolean; excluir: boolean }>;
}

export interface TenantConfig {
  cnpj: string;
  schema: string;
  ramoatv: string;
}

interface AuthState {
  user: User | null;
  tenantConfig: TenantConfig | null;
  token: string | null;
  isAuthenticated: boolean;
  login: (data: { user: User; token: string; tenantConfig: TenantConfig }) => void;
  logout: () => void;
  /** Renova SÓ as permissões do usuário logado (o verify devolve o resumo fresco). */
  atualizarPermissoes: (u: Partial<User> | null | undefined) => void;
}

export const useAuthStore = create<AuthState>()(
  persist(
    (set) => ({
      user: null,
      tenantConfig: null,
      token: null,
      isAuthenticated: false,
      atualizarPermissoes: (u) => {
        if (!u) return;
        set((s) =>
          s.user
            ? {
                user: {
                  ...s.user,
                  iaAtiva: u.iaAtiva,
                  biEnabled: u.biEnabled,
                  portalLojistaEnabled: u.portalLojistaEnabled,
                  emailEnabled: u.emailEnabled,
                  customersEnabled: u.customersEnabled,
                  grupo: u.grupo ?? null,
                  telasBloqueadas: u.telasBloqueadas ?? [],
                  telasRestritas: u.telasRestritas ?? {},
                },
              }
            : s,
        );
      },
      login: (data) => {
        localStorage.setItem("sm_token", data.token);
        set({
          user: data.user,
          tenantConfig: data.tenantConfig,
          token: data.token,
          isAuthenticated: true,
        });
      },
      /* ── SAIR DE VERDADE (15/09/2026) ──────────────────────────────────────
         Este logout tinha DOIS buracos, e os dois eram silenciosos:

         ⑴ removia `sm_token` e esquecia `sm_auth_state` — o interceptor 401 do
            `api.ts` remove os DOIS, então o caminho manual deixava para trás o
            estado persistido (user, tenantConfig, flags de produto). Na volta,
            o Zustand reidratava um usuário que já tinha saído.

         ⑵ não avisava o BACKEND. `POST /auth/logout` existe desde sempre e faz
            `sessions.deactivate(token)` — sem a chamada, a sessão continuava
            ATIVA em `sessoes_ativas` e seguia contando para o limite de
            dispositivos. É a causa do 409 "já está conectado em 2 dispositivos"
            depois de sair e voltar: ninguém tinha desligado a anterior.

         A chamada é DISPARA-E-ESQUECE de propósito: se a rede cair ou o token
         já estiver expirado, o usuário PRECISA sair localmente do mesmo jeito.
         Prender a saída a uma resposta do servidor seria deixar o REP preso
         numa tela por causa de uma limpeza que é do servidor, não dele. */
      logout: () => {
        const token = localStorage.getItem("sm_token");
        if (token) {
          void fetch(`${API_BASE}/auth/logout`, {
            method: "POST",
            headers: { Authorization: `Bearer ${token}` },
            keepalive: true,
          }).catch(() => {
            /* silêncio deliberado — ver o comentário acima. */
          });
        }
        localStorage.removeItem("sm_token");
        localStorage.removeItem("sm_auth_state");
        set({ user: null, tenantConfig: null, token: null, isAuthenticated: false });
      },
    }),
    { name: "sm_auth_state" },
  ),
);

/** A empresa da sessão: CNPJ (o que se digita no login; único) e, na falta, o schema. */
export function identidadeDaEmpresa(t: Partial<TenantConfig> | null | undefined): string | null {
  return (t?.cnpj ?? "").replace(/\D/g, "") || t?.schema || null;
}

/** O que outra aba acabou de gravar em `sm_auth_state` é de OUTRA empresa que a desta aba? */
export function outraEmpresaEntrou(gravado: string | null, minha: string | null): boolean {
  if (!gravado || !minha) return false;
  try {
    const t = (JSON.parse(gravado) as { state?: { tenantConfig?: TenantConfig | null } }).state
      ?.tenantConfig;
    const nova = identidadeDaEmpresa(t);
    return nova !== null && nova !== minha;
  } catch {
    return false;
  }
}

/* Duas abas dividem o `sm_token`: se outra aba entra em outra empresa, esta recarrega. Sem isso a tela da empresa A
   (e o que ela guarda em memória) passaria a falar com o servidor com o token da empresa B. */
if (typeof window !== "undefined") {
  window.addEventListener("storage", (e) => {
    const minha = identidadeDaEmpresa(useAuthStore.getState().tenantConfig);
    if (e.key === "sm_auth_state" && outraEmpresaEntrou(e.newValue, minha))
      window.location.replace("/");
  });
}

/* ============================================================
   Helpers CANÔNICOS de entitlement — portados do V1
   (useAuthStore.ts:95-111 lá). NUNCA recriar comparação inline:
   foi isso que causou o drift 'NONE'/'INATIVA' no V1.
   ============================================================ */

/**
 * IRIS ligada pra empresa? Só `false` EXPLÍCITO desliga (empresa nova). Ponto ÚNICO dessa pergunta.
 */
export function iaLigada(user: User | null): boolean {
  return user?.iaAtiva !== false;
}

export function biLigado(user: User | null): boolean {
  return user?.biEnabled !== false;
}

export function portalLojistaLigadoNaEmpresa(user: User | null): boolean {
  return user?.portalLojistaEnabled !== false;
}

/** E-mail (envio, central, pedido por e-mail): só `false` EXPLÍCITO desliga (empresa sem o módulo liberado). */
export function emailLigado(user: User | null): boolean {
  return user?.emailEnabled !== false;
}

/** Customers: só `false` EXPLÍCITO desliga. */
export function customersLigado(user: User | null): boolean {
  return user?.customersEnabled !== false;
}

/** Itens de menu `requires: "integracoes"` são os de e-mail. */
export function integracoesLigadas(user: User | null): boolean {
  return emailLigado(user);
}

/** IRIS conversacional é só pra gerência+ (manager/admin/superadmin).
 *  Permissão de PAPEL, não entitlement — continua valendo. */
export function podeUsarIris(user: User | null): boolean {
  return iaLigada(user) && (ROLE_LEVEL[user?.role || "user"] ?? 0) >= ROLE_LEVEL.manager;
}

/** Nível hierárquico do usuário (1-4); papel preenchido mas desconhecido = 0, sem acesso (espelha `levelOf` do servidor). */
export function roleLevel(user: User | null): number {
  return ROLE_LEVEL[user?.role || "user"] ?? 0;
}

/**
 * BI abre para a GERÊNCIA e acima (D-09 BI-1, Hamilton 04/12/2026, na linha da regra de 28/09: «a Gerência vê tudo
 * menos o Financeiro»). O operador não: o BI mostra faturamento e ranking de cliente. Regra de papel, não de contrato
 * (não é produto pago desde 26/08); o grupo do usuário continua podendo bloquear a tela "bi".
 */
export function podeUsarBi(user: User | null): boolean {
  return biLigado(user) && roleLevel(user) >= ROLE_LEVEL.manager;
}

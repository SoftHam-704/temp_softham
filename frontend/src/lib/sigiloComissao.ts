import { ROLE_LEVEL, roleLevel, useAuthStore } from "@/stores/useAuthStore";

/**
 * SIGILO DA COMISSÃO (Hamilton, 2026-11-24, P4-d) — o % de comissão é do MASTER
 * (admin/superadmin). Para os demais o campo, a coluna e a seção nem existem na tela:
 * sem a palavra, sem o número. O servidor também não devolve a chave
 * (`backend/src/shared/sigiloComissao.ts`) — este é só o espelho de tela; o que vale é o servidor.
 *
 * Campo/coluna/seção marcados `soMaster: true` somem para quem não é master
 * (ver `visiveis` em `lib/forms/BaseForm.ts`).
 */
export function podeVerComissao(user: Parameters<typeof roleLevel>[0]): boolean {
  return roleLevel(user) >= ROLE_LEVEL.admin;
}

/** Leitura no momento do uso (as fichas são singletons criados antes do login). */
export function usuarioVeComissao(): boolean {
  return podeVerComissao(useAuthStore.getState().user);
}

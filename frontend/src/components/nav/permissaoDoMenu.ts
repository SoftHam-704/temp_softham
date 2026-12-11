/**
 * POR QUE um item do menu não abre para este usuário — a MESMA regra do `MegaMenu`/`SidebarMenu` (`allowed`), mas
 * devolvendo o MOTIVO em palavras em vez de só esconder. Usado onde o item aparece fora do menu e precisa dizer por que
 * está desligado (F9c, «Como achar isso no RepOne» do Fechamento do mês). null = pode abrir.
 */
import {
  biLigado,
  integracoesLigadas,
  podeUsarBi,
  podeUsarIris,
  roleLevel,
  ROLE_LEVEL,
  type User,
} from "@/stores/useAuthStore";
import { MSG_SEM_ACESSO, telaQueBloqueiaJanela } from "@/lib/permissoes";
import type { MenuItem } from "./menuData";

export const MOTIVO_SO_ADMINISTRATIVO = "Abre só para o nível administrativo.";
export const MOTIVO_SO_GERENCIA = "Abre a partir do nível de gerência.";
export const MOTIVO_BI_SO_GERENCIA =
  "O BI abre a partir do nível de gerência (mostra o faturamento da empresa).";
export const MOTIVO_SEM_CRM = "O CRM não está liberado para a sua empresa.";
export const MOTIVO_SEM_MODULO = "Este módulo ainda não está habilitado para a sua empresa.";
export const MOTIVO_SEM_IRIS = "A IRIS não está ligada para o seu usuário.";

export function motivoQueBloqueiaItem(
  item: Pick<MenuItem, "window" | "requires">,
  user: User | null,
  crmDisponivel: boolean,
): string | null {
  if (item.requires === "iris" && !podeUsarIris(user)) return MOTIVO_SEM_IRIS;
  if (item.requires === "crm" && !crmDisponivel) return MOTIVO_SEM_CRM;
  if (item.requires === "bi" && !podeUsarBi(user))
    return biLigado(user) ? MOTIVO_BI_SO_GERENCIA : MOTIVO_SEM_MODULO;
  if (item.requires === "integracoes" && !integracoesLigadas(user)) return MOTIVO_SEM_MODULO;
  if (item.requires === "master" && roleLevel(user) < ROLE_LEVEL.admin)
    return MOTIVO_SO_ADMINISTRATIVO;
  if (item.requires === "gerencia" && roleLevel(user) < ROLE_LEVEL.manager)
    return MOTIVO_SO_GERENCIA;
  if (item.window && telaQueBloqueiaJanela(user, item.window)) return MSG_SEM_ACESSO;
  return null;
}

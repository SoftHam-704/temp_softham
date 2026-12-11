import { portalLojistaLigadoNaEmpresa, useAuthStore } from "@/stores/useAuthStore";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";

/* ============================================================
   Link do Portal do Lojista, lado do REP (F4 do war game portal-lojista).
   O SERVIDOR é dono de tudo: se o portal está ligado, a validade, o estado e os
   textos. Aqui só se chama a rota e se exibe o que voltou; nenhuma conta de data.
   Rotas: GET /clients/portal-lojista/status · GET|POST|DELETE /clients/{id}/portal-link
   ============================================================ */

export type EstadoDoLink = "sem_link" | "ativo" | "vencido" | "revogado";

export interface PortalLinkEstado {
  estado: EstadoDoLink;
  /** Frase pronta do servidor («Link ativo. Vale até 24/05/2027.»). */
  texto: string;
  /** dd/mm/aaaa, ou null quando não há link. */
  valido_ate: string | null;
  /** «dd/mm/aaaa às hh:mm», ou null se o lojista nunca usou o link. */
  ultimo_acesso: string | null;
  /** Pedidos que o lojista deste cliente já enviou pelo portal (null = não medido). */
  pedidos_enviados: number | null;
  /** Frase pronta do servidor sobre o USO do link (último uso, inclusive consultas; pedidos enviados «desde sempre»). */
  uso_txt: string | null;
}

export interface PortalLinkGerado {
  /** Caminho com o token no fragmento (`/portal#<token>`): só vem UMA vez. */
  link: string;
  valido_ate: string;
  substituiu: boolean;
  texto: string;
  estado: PortalLinkEstado;
}

export interface PortalStatus {
  /** O portal está ligado NESTE tenant (gerar, estado e uso funcionam). */
  ligado: boolean;
  /** «Revogar» funciona aqui, mesmo com o portal desligado (revogar é ação de segurança). */
  revogavel: boolean;
}

/** Status do portal NESTE tenant (o servidor responde; erro ou resposta estranha = nada liberado). */
export function usePortalStatus(): PortalStatus {
  const ligadoNaEmpresa = useAuthStore((s) => portalLojistaLigadoNaEmpresa(s.user));
  const q = useQuery({
    enabled: ligadoNaEmpresa,
    queryKey: ["portal-lojista", "status"],
    queryFn: async () => {
      const { data } = await api.get<{ data: { ligado: boolean; revogavel?: boolean } }>(
        "/clients/portal-lojista/status",
      );
      const ligado = data.data.ligado === true;
      return { ligado, revogavel: ligado || data.data.revogavel === true };
    },
    staleTime: 5 * 60_000,
    retry: false,
  });
  return q.data ?? { ligado: false, revogavel: false };
}

/** O portal está ligado NESTE tenant? (desligado ou erro = false) */
export function usePortalLigado(): boolean {
  return usePortalStatus().ligado;
}

export async function lerPortalLink(clienteId: string): Promise<PortalLinkEstado> {
  const { data } = await api.get<{ data: PortalLinkEstado }>(`/clients/${clienteId}/portal-link`);
  return data.data;
}

export async function gerarPortalLink(clienteId: string): Promise<PortalLinkGerado> {
  const { data } = await api.post<{ data: PortalLinkGerado }>(`/clients/${clienteId}/portal-link`);
  return data.data;
}

export async function revogarPortalLink(clienteId: string): Promise<PortalLinkEstado> {
  const { data } = await api.delete<{ data: PortalLinkEstado }>(
    `/clients/${clienteId}/portal-link`,
  );
  return data.data;
}

/** Link completo para colar/enviar: a origem desta tela + o caminho que o servidor mandou. */
export const linkAbsoluto = (caminho: string): string => `${window.location.origin}${caminho}`;

/** Texto do WhatsApp (o mesmo do V1). */
export const textoWhatsapp = (link: string): string =>
  `Olá! Acesse seus pedidos pelo link:\n${link}`;

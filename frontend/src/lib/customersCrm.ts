/**
 * Abrir o CRM (Customers/PartsCRM) a partir do RepOne, sem senha própria: o backend emite um link assinado (45 s, uso único) e o
 * navegador o abre em outra aba. Contrato do link: `backend/src/modules/customers-link/customers-link.util.ts`.
 *
 * Duas decisões de interface que NÃO são óbvias:
 *  1. o item só APARECE para a empresa liberada (`GET /customers/disponivel`). Item que existe para todos e responde "sua empresa não
 *     tem" para 30 das 31 empresas é item morto no menu — a mesma lei do `UserMenu` (honestidade de UI);
 *  2. a aba é aberta ANTES de pedir o link (no clique), e só depois recebe o endereço. Se a aba fosse aberta depois do `await`, o
 *     navegador a trataria como pop-up e a bloquearia. `opener = null` corta a ligação com o RepOne (a aba do CRM não enxerga a janela
 *     do RepOne). O link vai no fragmento da URL: não vai para logs de servidor nem para o Referer.
 */
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { customersLigado, useAuthStore } from "@/stores/useAuthStore";

export function useCrmDisponivel(): boolean {
  const ligado = useAuthStore((s) => customersLigado(s.user));
  const q = useQuery({
    enabled: ligado,
    queryKey: ["customers", "disponivel"],
    queryFn: async (): Promise<boolean> => {
      const { data } = await api.get("/customers/disponivel");
      return data?.disponivel === true;
    },
    staleTime: 60 * 60 * 1000,
    gcTime: 60 * 60 * 1000,
    retry: false,
  });
  return q.data === true;
}

/** Texto para o usuário por código de erro do backend; qualquer outro vira a mensagem genérica. */
export function mensagemDoErro(codigo: string | undefined): string {
  switch (codigo) {
    case "SESSION_REVOKED":
    case "INVALID_TOKEN":
      return "Sua sessão terminou. Entre de novo no RepOne e tente abrir o CRM.";
    case "CUSTOMERS_LINK_LIMITE":
      return "Muitas tentativas seguidas. Aguarde um minuto e tente de novo.";
    case "CUSTOMERS_LINK_EMPRESA_NAO_LIBERADA":
    case "CUSTOMERS_LINK_DESLIGADO":
      return "O CRM não está liberado para a sua empresa.";
    default:
      return "Não foi possível abrir o CRM agora. Tente de novo em instantes.";
  }
}

export async function abrirCrm(): Promise<void> {
  const aba = window.open("about:blank", "_blank");
  if (aba) aba.opener = null;
  try {
    const { data } = await api.post("/customers/link");
    if (!data?.url || typeof data.url !== "string") throw new Error("sem url");
    if (aba) aba.location.replace(data.url);
    else {
      // pop-up bloqueado mesmo assim: deixa o usuário abrir com um clique (o link ainda vale ~45 s)
      toast("Clique para abrir o CRM", {
        action: { label: "Abrir", onClick: () => window.open(data.url, "_blank", "noopener") },
        duration: 30_000,
      });
    }
  } catch (e) {
    if (aba) aba.close();
    const codigo = (e as { response?: { data?: { code?: string } } })?.response?.data?.code;
    toast.error(mensagemDoErro(codigo));
  }
}

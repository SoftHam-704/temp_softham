import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";

/* ============================================================
   Agenda do REP — dados e ações compartilhados pela janela «Minha Agenda» e pelo aviso na tela.
   Servidor: backend `modules/agenda` (Onda 2, item 2.2). Cada usuário vê só a SUA agenda.
   ============================================================ */

export type ItemAgenda = {
  id: number;
  titulo: string;
  descricao: string | null;
  tipo: string | null;
  status: string | null;
  prioridade: string | null;
  data_inicio: string; // AAAA-MM-DD
  hora_inicio: string | null;
  hora_fim: string | null;
  cliente_id: number | null;
  cliente_nome: string | null;
  lembrete_ativo: boolean | null;
  lembrete_antes: number | null;
  vezes_adiada: number | null;
};

export type AvisoAgenda = {
  id: number;
  titulo: string;
  tipo: string | null;
  data_inicio: string;
  hora_inicio: string;
  minutos_para: number;
};

const dois = (n: number) => String(n).padStart(2, "0");

export function isoLocal(d: Date): string {
  return `${d.getFullYear()}-${dois(d.getMonth() + 1)}-${dois(d.getDate())}`;
}

export const hojeISO = () => isoLocal(new Date());

/** Soma dias a uma data ISO (meio-dia local: sem surpresa de horário de verão). */
export function somaDias(iso: string, n: number): string {
  const d = new Date(`${iso}T12:00:00`);
  d.setDate(d.getDate() + n);
  return isoLocal(d);
}

export const hhmm = (h: string | null | undefined) => (h ? h.slice(0, 5) : "");

export const emAberto = (i: Pick<ItemAgenda, "status">) =>
  i.status === "pendente" || i.status === "em_andamento" || i.status === "adiada";

export type Faixa = "atrasadas" | "hoje" | "semana";

/** Em qual aba o item aparece. Feito/cancelado só aparece no dia dele, na aba Hoje. */
export function faixaDoItem(i: ItemAgenda, hoje: string): Faixa | null {
  if (!emAberto(i)) return i.data_inicio === hoje ? "hoje" : null;
  if (i.data_inicio < hoje) return "atrasadas";
  if (i.data_inicio === hoje) return "hoje";
  if (i.data_inicio <= somaDias(hoje, 7)) return "semana";
  return null;
}

/** «Daqui a 8 min», «agora», «começou há 5 min». */
export function quandoFalta(min: number): string {
  if (min > 1) return `daqui a ${min} min`;
  if (min >= -1) return "agora";
  return `começou há ${-min} min`;
}

/** Tudo o que a agenda mexe: lista, chip e calendário da página inicial, lista do cadastro. */
export function useInvalidarAgenda() {
  const qc = useQueryClient();
  return () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: ["v1", "agenda"] }),
      qc.invalidateQueries({ queryKey: ["agenda"] }),
      qc.invalidateQueries({ queryKey: ["crud", "/agenda"] }),
    ]);
}

export function useListaAgenda() {
  return useQuery({
    queryKey: ["v1", "agenda", "lista"],
    queryFn: async (): Promise<ItemAgenda[]> => {
      const { data } = await api.get("/agenda");
      return Array.isArray(data?.data) ? data.data : [];
    },
    retry: false,
  });
}

/** A escrita da agenda está liberada para esta empresa? (desligada por padrão no servidor) */
export function useEscritaAgenda() {
  return useQuery({
    queryKey: ["v1", "agenda", "escrita"],
    queryFn: async (): Promise<boolean> => {
      const { data } = await api.get("/agenda/escrita");
      return data?.data?.liberada === true;
    },
    retry: false,
    staleTime: 5 * 60_000,
  });
}

export function useAvisosAgenda(ligado: boolean) {
  return useQuery({
    queryKey: ["v1", "agenda", "avisos"],
    queryFn: async (): Promise<AvisoAgenda[]> => {
      const { data } = await api.get("/agenda/avisos");
      return Array.isArray(data?.data) ? data.data : [];
    },
    enabled: ligado,
    refetchInterval: 60_000,
    retry: false,
  });
}

export function useAcoesAgenda() {
  const invalidar = useInvalidarAgenda();
  const status = useMutation({
    mutationFn: ({ id, status }: { id: number; status: string }) =>
      api.patch(`/agenda/${id}/status`, { status }),
    onSuccess: invalidar,
  });
  const adiar = useMutation({
    mutationFn: ({ id, nova_data }: { id: number; nova_data: string }) =>
      api.patch(`/agenda/${id}/adiar`, { nova_data }),
    onSuccess: invalidar,
  });
  const dispensar = useMutation({
    mutationFn: (id: number) => api.patch(`/agenda/${id}/aviso`),
    onSuccess: invalidar,
  });
  return { status, adiar, dispensar };
}

/** Frase de REP para o erro de uma ação (o servidor já manda a mensagem pronta). */
export function mensagemDeErro(e: unknown): string {
  const m = (e as { response?: { data?: { message?: string } } })?.response?.data?.message;
  return m || "Não foi possível concluir agora.";
}

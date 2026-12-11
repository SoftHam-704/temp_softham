import { api } from "@/lib/api";
import type { Option } from "@/lib/forms/BaseForm";

/* ============================================================
   Opções de seleção compartilhadas pelos cadastros (clientes e indústrias, das rotas `/aux`). Raspa R3b: nasce aqui na
   primeira classe nova que precisou (PromoClienteForm). AgendaForm e CampanhaForm ainda têm cópias locais (anotado no
   relatório da raspa para a próxima rodada que tocar neles).
   ============================================================ */

const linhas = (data: unknown): Record<string, unknown>[] =>
  ((data as { data?: unknown })?.data ?? data ?? []) as Record<string, unknown>[];

/** Clientes da carteira (`/aux/clientes`): valor = código, rótulo = o que o servidor manda (nome reduzido). */
export async function opcoesDeClientes(): Promise<Option[]> {
  const { data } = await api.get("/aux/clientes");
  return linhas(data).map((r) => ({
    value: String(r.value ?? r.cli_codigo ?? ""),
    label: String(r.label ?? r.cli_nome ?? ""),
  }));
}

/** Indústrias (`/aux/industrias`): valor = código, rótulo = nome reduzido. */
export async function opcoesDeIndustrias(): Promise<Option[]> {
  const { data } = await api.get("/aux/industrias");
  return linhas(data).map((r) => ({
    value: String(r.for_codigo ?? r.value ?? ""),
    label: String(r.for_nomered ?? r.for_nome ?? r.label ?? ""),
  }));
}

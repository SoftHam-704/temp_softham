import { identidadeDaEmpresa, useAuthStore } from "@/stores/useAuthStore";

/* ============================================================
   O MESMO endereço atende várias empresas (escolhidas pelo CNPJ no login). Todo dado de NEGÓCIO guardado no navegador
   tem dono: a chave leva `@<empresa>`. Preferência de tela (largura de coluna, tema…) não passa por aqui.

   O que foi gravado ANTES disto não diz de quem é. Regra: pertence à empresa de schema `softhamdev` (a única que usava
   este endereço). O valor antigo é lido como reserva e nunca apagado.
   ============================================================ */

export const SCHEMA_DO_LEGADO = "softhamdev";

export interface Empresa {
  id: string;
  /** esta empresa é a dona do que foi guardado sem dono */
  herdaLegado: boolean;
}

export function empresaAtual(): Empresa | null {
  const t = useAuthStore.getState().tenantConfig;
  const id = identidadeDaEmpresa(t);
  if (!id) return null;
  return { id, herdaLegado: t?.schema?.toLowerCase() === SCHEMA_DO_LEGADO };
}

/** Sem empresa conhecida não se lê nada. */
export function lerDaEmpresa(armazem: Pick<Storage, "getItem">, chave: string): string | null {
  const e = empresaAtual();
  if (!e) return null;
  return armazem.getItem(`${chave}@${e.id}`) ?? (e.herdaLegado ? armazem.getItem(chave) : null);
}

/** Sem empresa conhecida não se grava nada. */
export function gravarDaEmpresa(
  armazem: Pick<Storage, "setItem">,
  chave: string,
  valor: string,
): void {
  const e = empresaAtual();
  if (e) armazem.setItem(`${chave}@${e.id}`, valor);
}

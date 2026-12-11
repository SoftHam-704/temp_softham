import { api } from "@/lib/api";
import { empresaAtual, type Empresa } from "@/lib/armazemDaEmpresa";
import { useAuthStore } from "@/stores/useAuthStore";

/* ============================================================
   visitaQueue — a fila local da captura de visita (Fase 4b, CRM).
   Grounding: corpus/referencia/crm-projeto/crm-04-design.md §3/§7
   ("confirmação instantânea + fila offline", "nunca spinner
   travando") + principios-produto-repone.md #7 (no bolso, no
   momento da verdade).

   YAGNI deliberado: sem service-worker/PWA — só uma tabela
   IndexedDB (client_uuid como chave, o mesmo client_uuid que o
   backend usa pro upsert idempotente em `visitas_campo` — a `crm_visita` foi
   dropada em 2026-08-26). O REP no
   fundo de uma loja sem sinal ainda vê o check verde na hora;
   o envio de verdade acontece quando a rede voltar (evento
   'online' ou próxima abertura do CRM).

   Degradação honesta: sem indexedDB (navegador antigo/modo
   privado raro) as funções viram no-op e resolvem `null` — a
   captura NUNCA trava por causa da fila; só perde a re-tentativa
   automática (o REP teria que reabrir o sheet pra tentar de novo).

   Cada visita enfileirada leva a EMPRESA em que foi capturada e só
   é listada/enviada logado nela. Sem empresa (fila antiga) = a de
   schema `softhamdev` (ver armazemDaEmpresa.ts).
   ============================================================ */

export type VisitaPayload = {
  client_uuid: string;
  cli_codigo: string | number;
  origem: "mobile_gps" | "ficha" | "retroativo";
  /** VALID_RESULTADO do backend (crm.controller.ts:447) — "fechado" existe no
      enum mas não tem botão neste sheet (fora do wireframe da Fase 4b). */
  resultado: "positivou" | "nao_positivou" | "reagendou" | "ausente";
  checkin_at?: string;
  checkin_lat?: number | null;
  checkin_lng?: number | null;
  motivo_nao_positivo?: string | null;
  duracao_minutos?: number | null;
  notas?: string | null;
  followup?: { data_prevista: string; titulo?: string } | null;
};

const DB_NAME = "repone_crm";
const DB_VERSION = 1;
const STORE = "visita_queue";

function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === "undefined") return Promise.resolve(null);
  return new Promise((resolve) => {
    let req: IDBOpenDBRequest;
    try {
      req = indexedDB.open(DB_NAME, DB_VERSION);
    } catch {
      resolve(null);
      return;
    }
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) {
        db.createObjectStore(STORE, { keyPath: "client_uuid" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => resolve(null);
  });
}

async function withStore<T>(
  mode: IDBTransactionMode,
  fn: (store: IDBObjectStore) => IDBRequest,
): Promise<T | null> {
  const db = await openDb();
  if (!db) return null;
  return new Promise((resolve) => {
    const tx = db.transaction(STORE, mode);
    const store = tx.objectStore(STORE);
    const req = fn(store);
    tx.oncomplete = () => resolve((req.result as T) ?? null);
    tx.onerror = () => resolve(null);
    tx.onabort = () => resolve(null);
  });
}

type VisitaGuardada = VisitaPayload & { empresa?: string };

/** A empresa da sessão e o token DELA; `null` se o token do navegador já não é o desta sessão. */
function sessaoAtual(): { empresa: Empresa; token: string } | null {
  const empresa = empresaAtual();
  const token = useAuthStore.getState().token;
  if (!empresa || !token || localStorage.getItem("sm_token") !== token) return null;
  return { empresa, token };
}

const comToken = (token: string) => ({ headers: { Authorization: `Bearer ${token}` } });

async function enqueueVisita(payload: VisitaPayload, dono: Empresa | null): Promise<void> {
  // sem dono conhecido NÃO pode virar «fila antiga»: fica guardada e não é enviada por ninguém
  const guardada: VisitaGuardada = { ...payload, empresa: dono?.id ?? "desconhecida" };
  await withStore("readwrite", (store) => store.put(guardada));
}

async function dequeueVisita(clientUuid: string): Promise<void> {
  await withStore("readwrite", (store) => store.delete(clientUuid));
}

/** Só as visitas da empresa logada. */
export async function listQueuedVisitas(
  dona: Empresa | null = empresaAtual(),
): Promise<VisitaPayload[]> {
  if (!dona) return [];
  const rows = await withStore<VisitaGuardada[]>("readonly", (store) => store.getAll());
  return (rows ?? [])
    .filter((r) => (r.empresa ? r.empresa === dona.id : dona.herdaLegado))
    .map(({ empresa: _empresa, ...visita }) => visita);
}

export async function queueSize(): Promise<number> {
  return (await listQueuedVisitas()).length;
}

/**
 * Tenta gravar a visita AGORA; se estiver offline (ou o POST falhar por
 * qualquer motivo — rede, 5xx), guarda na fila local sem lançar. Nunca é
 * esperado bloquear a UI: quem chama já mostrou a confirmação antes de
 * awaitar esta promise (fire-and-forget, §7 do design — "nunca espera
 * de rede").
 */
export async function sendOrQueue(payload: VisitaPayload): Promise<{ delivered: boolean }> {
  const dono = empresaAtual(); // de quem é a visita: decidido ANTES de qualquer espera
  const sessao = sessaoAtual();
  if (!navigator.onLine || !sessao) {
    await enqueueVisita(payload, dono);
    return { delivered: false };
  }
  try {
    await api.post("/crm/visitas", payload, comToken(sessao.token));
    await dequeueVisita(payload.client_uuid); // no-op se nunca chegou a entrar na fila
    return { delivered: true };
  } catch {
    await enqueueVisita(payload, dono);
    return { delivered: false };
  }
}

/**
 * Drena a fila local via POST /crm/visitas/sync (upsert idempotente por
 * client_uuid — reenviar uma visita já confirmada nunca duplica). Chamar
 * no mount do CRM e no evento `online`. Silenciosa: erro de rede aqui só
 * significa "tenta de novo na próxima" — a fila fica intacta.
 */
export async function drainVisitaQueue(): Promise<{ confirmados: string[] }> {
  const sessao = sessaoAtual();
  if (!sessao) return { confirmados: [] };
  const pendentes = await listQueuedVisitas(sessao.empresa);
  // a sessão pode ter mudado enquanto a fila era lida
  if (pendentes.length === 0 || sessaoAtual()?.token !== sessao.token) return { confirmados: [] };
  try {
    const { data } = await api.post(
      "/crm/visitas/sync",
      { visitas: pendentes },
      comToken(sessao.token),
    );
    const confirmados: string[] = data?.confirmados ?? [];
    for (const uuid of confirmados) await dequeueVisita(uuid);
    return { confirmados };
  } catch {
    return { confirmados: [] };
  }
}

/**
 * O cliente HTTP do painel do BI: `POST/GET /bi/painel/*` pelo MESMO `api` (axios) e pelo MESMO token do RepOne. Nunca
 * cria autenticação própria. Duas regras do painel moram aqui:
 *
 * 1. PAUSA (janela minimizada): enquanto pausado, nenhum pedido NOVO sai; ele espera e segue quando a janela volta.
 * 2. FALHA COMO DADO: o servidor devolve a falha no mesmo formato da resposta (`{dadosReais, ok:false, erro}`) com status
 *    4xx/5xx; aqui isso vira RETORNO (como as server functions faziam), não exceção. Só a falta de rede lança.
 */
import axios from "axios";
import { api } from "@/lib/api";
import type { Falha, Capacidades } from "./tipos";

const BASE = "/bi/painel";

let pausado = false;
let esperando: Array<() => void> = [];

/** Liga/desliga a pausa. Ao despausar, libera os pedidos que ficaram esperando. */
export function pausarRede(p: boolean): void {
  pausado = p;
  if (!p) {
    const fila = esperando;
    esperando = [];
    for (const liberar of fila) liberar();
  }
}

const liberado = (): Promise<void> =>
  pausado ? new Promise<void>((ok) => esperando.push(ok)) : Promise.resolve();

const MSG_FALHA = "Não consegui consultar os dados agora. Tente de novo em instantes.";

function comoFalha(e: unknown): Falha | null {
  if (!axios.isAxiosError(e) || !e.response) return null;
  const d = e.response.data as { erro?: unknown; message?: unknown } | undefined;
  const texto =
    typeof d?.erro === "string" ? d.erro : typeof d?.message === "string" ? d.message : MSG_FALHA;
  return { dadosReais: true, ok: false, erro: texto };
}

export async function postar<T>(rota: string, corpo: unknown): Promise<T> {
  await liberado();
  try {
    const r = await api.post<T>(`${BASE}${rota}`, corpo ?? {});
    return r.data;
  } catch (e) {
    const f = comoFalha(e);
    if (f) return f as unknown as T;
    throw e;
  }
}

export async function lerCapacidades(): Promise<Capacidades | Falha> {
  await liberado();
  try {
    return (await api.get<Capacidades>(`${BASE}/capacidades`)).data;
  } catch (e) {
    const f = comoFalha(e);
    if (f) return f;
    throw e;
  }
}

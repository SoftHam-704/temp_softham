/**
 * O cliente do Jev (TypeSafe, rota direta `systemone`) — SÓ NO SERVIDOR. A chave `JEV_API_KEY` é a mesma do backend do
 * RepOne V2 (decisão do Hamilton, 21/10/2026) e nunca chega ao navegador.
 *
 * Contrato (herdado do `clienteJev.ts` do V2, que custou caro):
 *  - NUNCA lança: tudo que dá errado vira `{ ok: false, classe }`;
 *  - ZERO retry: uma chamada por pedido;
 *  - o `fetch` fica sozinho num `try`: o que estoura ali é rede ou tempo; erro de formato é `ilegivel`, nunca "fornecedor caiu";
 *  - teto de chamadas por minuto e por dia: um laço no navegador ou um token vazado não esvazia a cota;
 *  - falha ABERTA: se o Jev não responde, o construtor com chips continua funcionando;
 *  - NÃO guarda as respostas do Jev (os termos proíbem acumulá-las para treinar um modelo ou produto concorrente). Só
 *    contadores.
 */
import { lerEnv } from "../lerEnv";
import { perguntasDoJev, type RespostasDoJev } from "./interpretar";

export const JEV = {
  endpoint: "https://api.typesafe.ai/v1/systemone",
  modelo: "jev-1.13.0",
  timeoutMs: 5000,
  porMinuto: 20,
  porDia: 500,
} as const;

export type ClasseDeErro =
  | "sem_chave"
  | "teto_minuto"
  | "teto_dia"
  | "rede"
  | "timeout"
  | "5xx"
  | "4xx_chave"
  | "4xx_limite"
  | "4xx_contrato"
  | "ilegivel";

export type ResultadoJev =
  | {
      ok: true;
      answers: RespostasDoJev;
      latenciaMs: number;
      entrada: number | null;
      saida: number | null;
    }
  | { ok: false; classe: ClasseDeErro; status?: number };

export interface Dependencias {
  fetchImpl?: typeof fetch;
  chave?: () => string | undefined;
  agora?: () => number;
}

/** Contadores em memória (um processo). Não guardam conteúdo. */
export const contagem = { chamadas: 0, falhas: 0 };
const janela: number[] = [];
let diaDe = "";
let nDia = 0;

/** Só para teste. */
export function zerarTetos() {
  janela.length = 0;
  nDia = 0;
  diaDe = "";
  contagem.chamadas = 0;
  contagem.falhas = 0;
}

/** A chave vem do ambiente do processo. Nunca é impressa. (No repone-bi havia um fallback que lia o `.env` do disco; aqui não.) */
export function chaveDoAmbiente(): string | undefined {
  return lerEnv("JEV_API_KEY");
}

const classeDoStatus = (s: number): ClasseDeErro =>
  s === 401 || s === 403
    ? "4xx_chave"
    : s === 429
      ? "4xx_limite"
      : s >= 500
        ? "5xx"
        : "4xx_contrato";

export async function consultarJev(frase: string, deps: Dependencias = {}): Promise<ResultadoJev> {
  const agora = (deps.agora ?? Date.now)();
  const chave = (deps.chave ?? chaveDoAmbiente)();
  if (!chave) return { ok: false, classe: "sem_chave" };

  const hoje = new Date(agora).toISOString().slice(0, 10);
  if (hoje !== diaDe) {
    diaDe = hoje;
    nDia = 0;
  }
  while (janela.length && agora - janela[0]! >= 60_000) janela.shift();
  if (janela.length >= JEV.porMinuto) return { ok: false, classe: "teto_minuto" };
  if (nDia >= JEV.porDia) return { ok: false, classe: "teto_dia" };
  janela.push(agora);
  nDia++;
  contagem.chamadas++;

  const falha = (classe: ClasseDeErro, status?: number): ResultadoJev => {
    contagem.falhas++;
    return status === undefined ? { ok: false, classe } : { ok: false, classe, status };
  };

  const inicio = Date.now();
  const ctrl = new AbortController();
  const relogio = setTimeout(() => ctrl.abort(), JEV.timeoutMs);
  let r: Response;
  try {
    r = await (deps.fetchImpl ?? fetch)(JEV.endpoint, {
      method: "POST",
      headers: { authorization: `Bearer ${chave}`, "content-type": "application/json" },
      body: JSON.stringify({
        model: JEV.modelo,
        state: { pedido: frase },
        questions: perguntasDoJev(),
      }),
      signal: ctrl.signal,
    });
  } catch (e) {
    return falha((e as { name?: string })?.name === "AbortError" ? "timeout" : "rede");
  } finally {
    clearTimeout(relogio);
  }
  if (!r.ok) return falha(classeDoStatus(r.status), r.status);

  let corpo: unknown;
  try {
    corpo = await r.json();
  } catch {
    return falha("ilegivel");
  }
  const c = corpo as {
    answers?: unknown;
    usage?: { input_tokens?: unknown; output_tokens?: unknown };
    error?: unknown;
  };
  if (c?.error || !c?.answers || typeof c.answers !== "object" || Array.isArray(c.answers))
    return falha("ilegivel");
  const n = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? x : null);
  return {
    ok: true,
    answers: c.answers as RespostasDoJev,
    latenciaMs: Date.now() - inicio,
    entrada: n(c.usage?.input_tokens),
    saida: n(c.usage?.output_tokens),
  };
}

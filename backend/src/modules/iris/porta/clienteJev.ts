/**
 * PORTA SOMBRA — Fase 3: o cliente HTTP do Jev (TypeSafe, rota direta).
 *
 * Contrato desta peça, na ordem em que importa:
 *   1. NUNCA lança. Qualquer coisa que dê errado vira um resultado `{ ok:false }`.
 *   2. ZERO retry (D-10). Uma chamada por pedido, sempre.
 *   3. Cada falha cai numa CLASSE, e a classe separa fornecedor de bug NOSSO.
 *   4. Respeita tetos: em voo, diário por processo, por usuário por minuto.
 *   5. Nada de rede se a sombra está desligada, a config inválida ou o tenant
 *      fora da allowlist explícita.
 *
 * ── A REGRA QUE MAIS CUSTOU CARO (APRENDIZADO-2026-09-14 §7) ─────────────────
 * Um `TypeError` não tem `status`, então um roteador que lê "sem status" como
 * "o fornecedor caiu" classifica o NOSSO bug de parsing como falha de rede —
 * e disfarça o defeito de problema de terceiro. Aqui o `fetch` está sozinho
 * num `try`: o que estourar ALI é rede ou tempo. A leitura do corpo tem o seu;
 * a validação do formato, outro — e um estouro na validação é `bug_nosso`:
 * log alto, com stack, contado à parte, e NUNCA "fornecedor indisponível".
 *
 * Sem `catch {}` vazio: toda falha é contada por classe.
 *
 * 🔴 O que este arquivo NÃO faz: não escolhe nada pelo Jev, não liga em handler,
 * não grava. Recebe um corpo JÁ mascarado e varrido (`preparar.ts`) e devolve
 * as respostas cruas do fornecedor.
 */
import { PORTA_CONFIG } from "./porta.config";
import { sombraLigada } from "./sombra";

export type ClasseDeErro =
  | "rede"
  | "timeout"
  | "5xx"
  | "4xx_chave"
  | "4xx_modelo"
  | "4xx_limite"
  | "4xx_contrato"
  | "erro_no_corpo_200"
  | "ilegivel"
  | "modelo_servido_diferente"
  | "bug_nosso";

/** Motivos de NÃO ter chamado — não são erro do fornecedor, e não gastam chamada dele. */
export type MotivoDePulo =
  | "desligada"
  | "config_invalida"
  | "tenant_fora_da_allowlist"
  | "sem_chave"
  | "teto_em_voo"
  | "teto_diario"
  | "teto_por_usuario"
  | "sem_preco"
  | "teto_custo";

export type RespostaDoJev = Readonly<Record<string, unknown>>;

export type ResultadoDoJev =
  | {
      readonly ok: true;
      readonly answers: RespostaDoJev;
      /** O que a API declarou ter servido; `null` = a resposta não declara (B-04). */
      readonly modelo_servido: string | null;
      /** Consumo que a API reporta; `null` se não vier. */
      readonly uso: { readonly entrada: number; readonly saida: number } | null;
      /** Custo desta chamada em USD (consumo × preço da config); `null` se o consumo não veio. */
      readonly custo_usd: number | null;
      readonly latenciaMs: number;
    }
  | {
      readonly ok: false;
      readonly classe: ClasseDeErro;
      readonly status?: number;
      /** Só em `modelo_servido_diferente`: o que a API disse ter servido (a linha mais útil do registro). */
      readonly modelo_declarado?: string;
      readonly latenciaMs: number;
    }
  | { readonly ok: false; readonly pulou: MotivoDePulo };

export interface PedidoAoJev {
  /** Corpo JÁ mascarado e varrido: `{ state, questions }` serializado, sem o `model`. */
  readonly state: unknown;
  readonly questions: unknown;
  readonly tenant: string | undefined;
  readonly usuario: string | undefined;
}

export interface ConfigDoCliente {
  readonly endpoint: string;
  readonly modelo: string;
  readonly timeoutMs: number;
  readonly tetos: {
    readonly chamadasPorDiaPorProcesso: number;
    readonly chamadasPorUsuarioPorMinuto: number;
    readonly emVoo: number;
    /** Teto de gasto por dia e por processo (D-10). Exige `precoUsdPorMilhaoDeTokens`. */
    readonly custoUsdPorDia: number;
  };
  /** USD por 1 milhão de tokens. `null` = preço DESCONHECIDO ⇒ a sombra NÃO roda (sem preço o teto
   *  de custo não pode ser cumprido, e um teto que não se cumpre não é teto). */
  readonly precoUsdPorMilhaoDeTokens: { readonly entrada: number; readonly saida: number } | null;
  readonly tenantsPermitidos: readonly string[];
}

export interface DependenciasDoCliente {
  readonly config?: ConfigDoCliente;
  /** Injetável para teste; em produção, o `fetch` global. */
  readonly fetchImpl?: typeof fetch;
  /** Injetável para teste; em produção, `JEV_API_KEY` do ambiente. NUNCA é impressa. */
  readonly chave?: () => string | undefined;
  readonly agora?: () => number;
  readonly ligada?: () => boolean;
  readonly log?: (nivel: "warn" | "error", msg: string, extra?: unknown) => void;
}

/** Validação que NUNCA lança: devolve os motivos em vez de estourar no import. */
export function validarConfig(c: unknown): { valida: boolean; motivos: string[] } {
  const motivos: string[] = [];
  const x = c as Partial<ConfigDoCliente> | null | undefined;
  if (!x || typeof x !== "object") return { valida: false, motivos: ["config ausente"] };
  if (typeof x.endpoint !== "string" || !/^https:\/\//.test(x.endpoint)) motivos.push("endpoint precisa ser https");
  if (typeof x.modelo !== "string" || !/^jev-\d+\.\d+\.\d+$/.test(x.modelo)) motivos.push("modelo precisa ser versão fixada (jev-X.Y.Z)");
  if (!Number.isSafeInteger(x.timeoutMs) || (x.timeoutMs as number) < 1) motivos.push("timeoutMs precisa ser inteiro positivo");
  const t = x.tetos;
  if (!t || ![t.chamadasPorDiaPorProcesso, t.chamadasPorUsuarioPorMinuto, t.emVoo].every((n) => Number.isSafeInteger(n) && n > 0)) {
    motivos.push("tetos precisam ser inteiros positivos");
  }
  if (!t || typeof t.custoUsdPorDia !== "number" || !Number.isFinite(t.custoUsdPorDia) || t.custoUsdPorDia <= 0) {
    motivos.push("tetos.custoUsdPorDia precisa ser número positivo");
  }
  const p = x.precoUsdPorMilhaoDeTokens;
  if (p !== null && p !== undefined && !(Number.isFinite(p.entrada) && Number.isFinite(p.saida) && p.entrada >= 0 && p.saida >= 0)) {
    motivos.push("precoUsdPorMilhaoDeTokens precisa ser null ou {entrada, saida} não negativos");
  }
  if (!Array.isArray(x.tenantsPermitidos)) motivos.push("tenantsPermitidos precisa ser lista");
  return { valida: motivos.length === 0, motivos };
}

export function classeDoStatus(status: number): ClasseDeErro {
  if (status === 401 || status === 403) return "4xx_chave";
  if (status === 404) return "4xx_modelo";
  if (status === 429) return "4xx_limite";
  if (status >= 500) return "5xx";
  return "4xx_contrato"; // 400, 422 e qualquer outro não-2xx
}

export const contagemDoCliente = {
  chamadas: 0,
  ok: 0,
  /** Gasto acumulado deste processo, em USD (soma do `custo_usd` das chamadas ok). */
  custo_usd_total: 0,
  pulos: {} as Record<string, number>,
  erros: {} as Record<string, number>,
};

function contar(tabela: Record<string, number>, chave: string): void {
  tabela[chave] = (tabela[chave] ?? 0) + 1;
}

const logPadrao: NonNullable<DependenciasDoCliente["log"]> = (nivel, msg, extra) => {
  (nivel === "error" ? console.error : console.warn)(`[iris/porta/jev] ${msg}`, extra ?? "");
};

/**
 * Cria um cliente com SEUS PRÓPRIOS contadores de teto. Em produção há um só
 * (`clienteJev`, abaixo); os testes criam um por cenário.
 */
export function criarClienteJev(deps: DependenciasDoCliente = {}) {
  /* `null` NÃO é "usar o padrão": é config ausente, e tem de reprovar. Só `undefined` cai no padrão. */
  const config = (deps.config === undefined ? PORTA_CONFIG : deps.config) as unknown as ConfigDoCliente;
  const fetchImpl = deps.fetchImpl ?? fetch;
  const lerChave = deps.chave ?? (() => process.env.JEV_API_KEY?.trim());
  const agora = deps.agora ?? Date.now;
  const ligada = deps.ligada ?? sombraLigada;
  const log = deps.log ?? logPadrao;

  const validacao = validarConfig(config);
  if (!validacao.valida) log("error", `config inválida — a sombra fica DESLIGADA: ${validacao.motivos.join("; ")}`);

  let emVoo = 0;
  let diaAtual = "";
  let chamadasHoje = 0;
  let gastoHoje = 0;
  const porUsuario = new Map<string, number[]>();

  /* Motivos que, com a sombra LIGADA, significam "ligaram e ela não consegue trabalhar":
     avisam UMA vez por processo, alto. Sem isto, a falta da chave falhava calada. */
  const jaAvisou = new Set<MotivoDePulo>();
  const AVISAR: Partial<Record<MotivoDePulo, string>> = {
    sem_chave: "sombra LIGADA mas JEV_API_KEY ausente — nenhuma pergunta será classificada",
    teto_diario: "teto diário de chamadas atingido — a sombra para até amanhã",
    sem_preco: "sombra LIGADA mas o preço do Jev não está na config (precoUsdPorMilhaoDeTokens) — sem preço o teto de custo não vale, então a sombra NÃO roda",
    teto_custo: "teto diário de CUSTO atingido — a sombra para até amanhã",
  };

  function pular(motivo: MotivoDePulo): ResultadoDoJev {
    contar(contagemDoCliente.pulos, motivo);
    const aviso = AVISAR[motivo];
    if (aviso && !jaAvisou.has(motivo)) {
      jaAvisou.add(motivo);
      log("error", aviso);
    }
    return { ok: false, pulou: motivo };
  }

  /** Reserva as três vagas ou devolve o motivo do teto. Reservar é contar a chamada INICIADA. */
  function reservar(usuario: string | undefined): MotivoDePulo | null {
    const t = config.tetos;
    if (emVoo >= t.emVoo) return "teto_em_voo";
    const agoraMs = agora();
    const dia = new Date(agoraMs).toISOString().slice(0, 10);
    if (dia !== diaAtual) {
      diaAtual = dia;
      chamadasHoje = 0;
      gastoHoje = 0;
    }
    if (!config.precoUsdPorMilhaoDeTokens) return "sem_preco";
    if (gastoHoje >= t.custoUsdPorDia) return "teto_custo";
    if (chamadasHoje >= t.chamadasPorDiaPorProcesso) return "teto_diario";
    const chaveU = usuario ?? "(anônimo)";
    const janela = (porUsuario.get(chaveU) ?? []).filter((ts) => agoraMs - ts < 60_000);
    if (janela.length >= t.chamadasPorUsuarioPorMinuto) {
      porUsuario.set(chaveU, janela);
      return "teto_por_usuario";
    }
    janela.push(agoraMs);
    porUsuario.set(chaveU, janela);
    chamadasHoje++;
    emVoo++;
    return null;
  }

  async function chamar(pedido: PedidoAoJev): Promise<ResultadoDoJev> {
    try {
      if (!ligada()) return pular("desligada");
      if (!validacao.valida) return pular("config_invalida");
      if (!pedido.tenant || !config.tenantsPermitidos.includes(pedido.tenant)) return pular("tenant_fora_da_allowlist");
      const chave = lerChave();
      if (!chave) return pular("sem_chave");
      const teto = reservar(pedido.usuario);
      if (teto) return pular(teto);

      contagemDoCliente.chamadas++;
      const t0 = agora();
      const latencia = () => agora() - t0;
      const falha = (classe: ClasseDeErro, status?: number): ResultadoDoJev => {
        contar(contagemDoCliente.erros, classe);
        return { ok: false, classe, status, latenciaMs: latencia() };
      };

      try {
        /* ── 1) A REDE — só o `fetch` mora neste try. O que estoura aqui é
              rede ou tempo, e é só isso. ── */
        const relogio = new AbortController();
        let corte: ReturnType<typeof setTimeout> | undefined;
        /* O aborto sozinho NÃO basta: um fornecedor (ou um `fetch` com defeito)
           que ignora o sinal deixaria esta chamada pendurada para sempre — e a
           vaga em voo com ela. Então o relógio também CORRE contra a chamada. */
        const estouro = new Promise<never>((_, rejeita) => {
          corte = setTimeout(() => {
            relogio.abort();
            rejeita(new DOMException("tempo esgotado", "AbortError"));
          }, config.timeoutMs);
        });
        let resposta: Response;
        let texto: string;
        try {
          const rede = (async () => {
            const r = await fetchImpl(config.endpoint, {
              method: "POST",
              headers: { authorization: `Bearer ${chave}`, "content-type": "application/json" },
              body: JSON.stringify({ model: config.modelo, state: pedido.state, questions: pedido.questions }),
              signal: relogio.signal,
            });
            /* O corpo também é rede: a conexão pode cair no meio dele. */
            return { r, t: await r.text() };
          })();
          rede.catch(() => undefined); // se o relógio ganhar, a rede perdedora não vira rejeição solta
          ({ r: resposta, t: texto } = await Promise.race([rede, estouro]));
        } catch (e) {
          return falha(relogio.signal.aborted || (e as { name?: string })?.name === "AbortError" ? "timeout" : "rede");
        } finally {
          clearTimeout(corte);
        }

        /* ── 2) O STATUS ── */
        if (!resposta.ok) return falha(classeDoStatus(resposta.status), resposta.status);

        /* ── 3) O JSON — falha aqui é o fornecedor devolvendo lixo, não bug nosso ── */
        let corpo: unknown;
        try {
          corpo = JSON.parse(texto);
        } catch {
          return falha("ilegivel", resposta.status);
        }

        /* ── 4) O FORMATO — código NOSSO. Um estouro aqui sobe para o catch de
              baixo e vira `bug_nosso`, nunca "fornecedor". ── */
        return interpretar(corpo, resposta.status, latencia());
      } catch (e) {
        contar(contagemDoCliente.erros, "bug_nosso");
        log("error", "BUG NOSSO no cliente do Jev (não é falha do fornecedor)", (e as Error)?.stack ?? String(e));
        return { ok: false, classe: "bug_nosso", latenciaMs: 0 };
      } finally {
        emVoo--;
      }
    } catch (e) {
      /* Última rede: um estouro ANTES de reservar (gate, chave, teto). Não
         decrementa `emVoo` — nada foi reservado. */
      contar(contagemDoCliente.erros, "bug_nosso");
      log("error", "BUG NOSSO no cliente do Jev (antes da chamada)", (e as Error)?.stack ?? String(e));
      return { ok: false, classe: "bug_nosso", latenciaMs: 0 };
    }
  }

  function interpretar(corpo: unknown, status: number, latenciaMs: number): ResultadoDoJev {
    const falha = (classe: ClasseDeErro, modelo_declarado?: string): ResultadoDoJev => {
      contar(contagemDoCliente.erros, classe);
      return { ok: false, classe, status, latenciaMs, ...(modelo_declarado ? { modelo_declarado } : {}) };
    };
    if (!corpo || typeof corpo !== "object" || Array.isArray(corpo)) return falha("ilegivel");
    const c = corpo as { error?: unknown; answers?: unknown; model?: unknown; usage?: { input_tokens?: unknown; output_tokens?: unknown } };
    /* HTTP 200 com erro dentro: armadilha já vista com outro fornecedor (APRENDIZADO §8). */
    if (c.error !== undefined && c.error !== null) return falha("erro_no_corpo_200");
    if (!c.answers || typeof c.answers !== "object" || Array.isArray(c.answers)) return falha("ilegivel");
    const declarado = typeof c.model === "string" && c.model.length > 0 ? c.model : null;
    if (declarado !== null && declarado !== config.modelo) return falha("modelo_servido_diferente", declarado);
    contagemDoCliente.ok++;
    const u = c.usage;
    const uso =
      u && Number.isSafeInteger(u.input_tokens) && Number.isSafeInteger(u.output_tokens)
        ? { entrada: u.input_tokens as number, saida: u.output_tokens as number }
        : null;
    const preco = config.precoUsdPorMilhaoDeTokens;
    const custo_usd = uso && preco ? (uso.entrada * preco.entrada + uso.saida * preco.saida) / 1_000_000 : null;
    if (custo_usd !== null) {
      gastoHoje += custo_usd;
      contagemDoCliente.custo_usd_total += custo_usd;
    }
    return { ok: true, answers: c.answers as RespostaDoJev, modelo_servido: declarado, uso, custo_usd, latenciaMs };
  }

  return {
    chamar,
    /** Para o teste: quantos estão em voo agora. */
    estado: () => ({ emVoo, chamadasHoje }),
  };
}

/** O cliente de produção — um por processo. */
export const clienteJev = criarClienteJev();

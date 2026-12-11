/**
 * PORTA SOMBRA — Fase 5: o EXECUTOR (a sombra de verdade).
 *
 * Para cada pergunta sombreada: mascara → monta o corpo → varre → chama o Jev
 * → grava UMA linha com o que a REGRA de hoje decidiu × o que o Jev decidiu.
 *
 * 🔴 ESTE ARQUIVO NÃO DECIDE NADA PELO JEV. Ele só devolve `void` e grava. Nada
 * em `src/` fora de `porta/` lê o que o Jev respondeu — um teste estático
 * trava isso. O Jev só passa a decidir depois do placar, em outro war game.
 *
 * ── AS LEIS QUE ELE CUMPRE ───────────────────────────────────────────────────
 * 1ª  Pergunta crua nunca sai: o corpo é montado do texto MASCARADO e passa
 *     pela varredura antes de qualquer chamada. Sobrou documento ⇒
 *     `bloqueado_doc` e ZERO envio.
 * 2ª  Sem atalho: o Jev vê TODA pergunta. Não existe "a regra já resolveu, nem
 *     pergunto" aqui — isso inflaria a concordância por construção (R-05).
 * 3ª  O LLM do REP recebe a mensagem ORIGINAL: este executor não devolve nada
 *     ao handler, então não tem como alterá-la.
 * 4ª  Falha aberta e cega para o REP: tudo aqui roda depois do `setImmediate`
 *     de `sombra.ts`, que já tem o seu `try/catch`; e este arquivo não lança.
 *
 * ── O QUE FICA DE FORA, declarado ────────────────────────────────────────────
 * `efetivo` (o que de fato rodou: modelo, tools chamadas, tokens) NÃO é gravado
 * nesta fase — exigiria um segundo gancho no fim de cada handler, com 4 saídas
 * no environment. Grava-se só o que se sabe no gancho (a rota). O placar compara
 * Jev × regra × gabarito do Hamilton; o efetivo é refinamento.
 * `custo_usd` vem do cliente (consumo × preço da config); fica `null` só se a API não reportar o consumo.
 */
import { createHash, randomUUID } from "node:crypto";
import type { AnthropicToolDef } from "../anthropicStream";
import type { PedidoAoJev, ResultadoDoJev } from "./clienteJev";
import { PORTA_CONFIG, configVersao, criteriosDaTool } from "./porta.config";
import { mascararDocumentos } from "./mascara";
import type { RegistroDaSombra } from "./registro";
import type { EntradaDaSombra } from "./sombra";
import { varrerDocumento } from "./varreDocumento";

export interface RegrasDeHoje {
  readonly meta: (pergunta: string) => boolean;
  readonly julgamento: (pergunta: string) => boolean;
  readonly carteira: (pergunta: string) => boolean;
  /** O efeito público de `INTENCAO_RISCO_RE`: a tool de risco entrar no catálogo. */
  readonly risco: (pergunta: string) => boolean;
}

export interface DependenciasDoExecutor {
  readonly cliente: { chamar(p: PedidoAoJev): Promise<ResultadoDoJev> };
  readonly escritor: { gravar(r: RegistroDaSombra): void };
  readonly catalogo: () => readonly AnthropicToolDef[];
  readonly regras: RegrasDeHoje;
  /** A allowlist de tenants. OBRIGATÓRIA (sem padrão): esquecer de passá-la não pode abrir a porta. */
  readonly tenantsPermitidos: readonly string[];
  readonly agora?: () => number;
  readonly buildSha?: string | null;
}

export const contagemDoExecutor = {
  recebidas: 0,
  fora_da_allowlist: 0,
  deduplicadas: 0,
  sem_identidade: 0,
  bloqueadas_doc: 0,
  sem_registro: 0,
  registradas: 0,
};

/** Janela do dedupe por (usuário, hash da pergunta). */
export const JANELA_DO_DEDUPE_MS = 10_000;

/** Pulos que NÃO viram linha: não há nada a medir (sombra desligada, tenant fora, sem chave). */
const PULOS_SEM_LINHA = new Set(["desligada", "config_invalida", "tenant_fora_da_allowlist", "sem_chave"]);

const DIMENSOES_CHOICE = ["rota_env", "tool"] as const;
const DIMENSOES_NOUL = ["julgamento", "risco", "escrita", "meta"] as const;

/** As perguntas ao Jev, montadas SÓ da config (D-12: o critério de tool vem do catálogo). */
export function montarPerguntas(catalogo: readonly AnthropicToolDef[]): Record<string, unknown> {
  const d = PORTA_CONFIG.dimensoes;
  const perguntas: Record<string, unknown> = {};
  for (const nome of DIMENSOES_CHOICE) {
    const dim = d[nome];
    const criterios =
      dim.opcoes === "catalogo"
        ? criteriosDaTool(catalogo)
        : dim.opcoes.map((o) => ({ id: o.id, criterio: o.criterio }));
    perguntas[nome] = {
      type: "choice",
      instructions: dim.instrucao,
      criteria: Object.fromEntries(criterios.map((c) => [c.id, c.criterio])),
    };
  }
  for (const nome of DIMENSOES_NOUL) {
    const dim = d[nome];
    perguntas[nome] = {
      type: "noul",
      instructions: dim.instrucao,
      criteria: { true: dim.criterioSim, false: "A pergunta não é sobre isso." },
    };
  }
  return perguntas;
}

type Resp = { type?: unknown; choice?: unknown; confidence?: unknown; noul?: unknown; probabilities?: unknown };

/** Traduz as respostas do Jev para o jsonb do registro. Defensivo: dimensão faltando = `null`. */
export function jevParaJsonb(answers: Readonly<Record<string, unknown>>): Record<string, unknown> {
  const saida: Record<string, unknown> = {};
  for (const nome of [...DIMENSOES_CHOICE, ...DIMENSOES_NOUL]) {
    const r = answers[nome] as Resp | undefined;
    if (!r || typeof r !== "object") {
      saida[nome] = null;
      continue;
    }
    if (nome === "rota_env" || nome === "tool") {
      saida[nome] = {
        valor: typeof r.choice === "string" ? r.choice : null,
        confianca: typeof r.confidence === "number" ? r.confidence : null,
        probabilidades: r.probabilities && typeof r.probabilities === "object" ? r.probabilities : null,
        origem: "jev",
      };
    } else {
      saida[nome] = { valor: typeof r.noul === "number" ? r.noul : null, origem: "jev" };
    }
  }
  return saida;
}

const ROTA_NO_VOCABULARIO_DO_JEV = { rota: "roteiro", carteira: "estado_da_carteira", ponte: "outra" } as const;

export function regraParaJsonb(pergunta: string, regras: RegrasDeHoje, rotaEnv: EntradaDaSombra["rotaEnv"]): Record<string, unknown> {
  const reg = (valor: unknown) => ({ valor, origem: "regra" });
  return {
    risco: reg(regras.risco(pergunta)),
    meta: reg(regras.meta(pergunta)),
    julgamento: reg(regras.julgamento(pergunta)),
    carteira: reg(regras.carteira(pergunta)),
    /* No VOCABULÁRIO DO JEV (roteiro | estado_da_carteira | outra), para o placar
       comparar igual com igual — antes a regra gravava rota/carteira/ponte e nenhuma
       linha teria igualdade direta (auditoria da F5, achado 10). */
    rota_env: reg(rotaEnv ? ROTA_NO_VOCABULARIO_DO_JEV[rotaEnv] : null),
  };
}

export function criarExecutor(deps: DependenciasDoExecutor) {
  const agora = deps.agora ?? Date.now;
  const vistos = new Map<string, number>();

  /** Dedupe por (superfície, tenant:usuário, hash da pergunta) em 10 s — o front reenvia, o REP
   *  reclica. `user_id` é o código DENTRO do tenant, então o user 1 de um tenant não pode apagar
   *  a pergunta do user 1 de outro. */
  function repetida(superficie: string, tenant: string, userId: number | undefined, pergunta: string): boolean {
    const chave = `${superficie}|${tenant}:${userId ?? "?"}|${createHash("sha256").update(pergunta).digest("hex")}`;
    const t = agora();
    for (const [k, quando] of vistos) if (t - quando >= JANELA_DO_DEDUPE_MS) vistos.delete(k);
    if (vistos.has(chave)) return true;
    vistos.set(chave, t);
    return false;
  }

  return async function executar(entrada: EntradaDaSombra): Promise<void> {
    contagemDoExecutor.recebidas++;
    const { pergunta, tenant, userId, empresaId } = entrada;
    /* A PORTA da allowlist é a PRIMEIRA coisa: tenant fora dela não é mascarado,
       não é varrido, não é contado como bloqueado e não ganha linha (auditoria da
       F5, achado 2: a linha `bloqueado_doc` era gravada antes de qualquer checagem). */
    if (!tenant || !deps.tenantsPermitidos.includes(tenant)) {
      contagemDoExecutor.fora_da_allowlist++;
      return;
    }
    /* Sem identidade não há linha (as colunas são NOT NULL). Conta, não engole. */
    if (userId === undefined || empresaId === undefined) {
      contagemDoExecutor.sem_identidade++;
      return;
    }
    if (repetida(entrada.superficie, tenant, userId, pergunta)) {
      contagemDoExecutor.deduplicadas++;
      return;
    }

    const usuarioDoTenant = `${tenant}:${userId}`;
    const catalogo = deps.catalogo();
    const masc = mascararDocumentos(pergunta);
    /* O `state` leva SÓ a pergunta. O catálogo já está nos critérios da dimensão
       `tool` — repeti-lo aqui custava 3,4 mil tokens por chamada (7.752 contra
       4.312, medido em 01/10) sem ganho: a escolha de tool seguiu em 0,8–1,0 e a
       dimensão de escrita em 0,99 numa pergunta de cadastro. */
    const state = { pergunta: masc.texto };
    const questions = montarPerguntas(catalogo);

    const base = {
      superficie: entrada.superficie,
      tenant_schema: tenant,
      empresa_id: empresaId,
      user_id: userId,
      interno: PORTA_CONFIG.usuariosInternos.includes(usuarioDoTenant),
      request_id: randomUUID(),
      config_versao: configVersao(catalogo),
      build_sha: deps.buildSha ?? null,
      modelo_pedido: PORTA_CONFIG.modelo,
      n_mascaras: masc.n_mascaras,
      len_pergunta: pergunta.length,
      tem_historico: entrada.temHistorico ?? false,
      regra: {
        ...regraParaJsonb(pergunta, deps.regras, entrada.rotaEnv),
        ...(entrada.grafico ? {
          chart_kind: { valor: entrada.grafico.chartKindDaTool, origem: "tool" },
          grafico_forma: {
            eixo: entrada.grafico.eixo,
            pontos: entrada.grafico.pontos,
            series: entrada.grafico.series,
            formato: entrada.grafico.formato,
            rotulosLongos: entrada.grafico.rotulosLongos,
          },
        } : {}),
      },
      /* O que RODOU de fato: a rota que a regra escolheu (rota|carteira|ponte) e, quando o plano
         visual atuou nesta resposta, o registro dele (probabilidades brutas, uso e o que foi
         aplicado por objeto). NÃO é o "efetivo" completo do turno (modelo, tools chamadas,
         tokens) — esse continua de fora. Fica em `base` para valer em QUALQUER status da linha. */
      efetivo:
        entrada.rotaEnv || entrada.planoVisual
          ? {
              ...(entrada.rotaEnv ? { rota_env: entrada.rotaEnv, origem: "regra" } : {}),
              ...(entrada.planoVisual ? { plano_visual: entrada.planoVisual } : {}),
            }
          : null,
    } satisfies Partial<RegistroDaSombra>;

    /* 1ª lei: a varredura olha o corpo FINAL. Sujo ⇒ zero envio. */
    if (!varrerDocumento(JSON.stringify({ state, questions })).limpo) {
      contagemDoExecutor.bloqueadas_doc++;
      deps.escritor.gravar({ ...base, status: "bloqueado_doc", pergunta_mascarada: null });
      return;
    }

    const r = await deps.cliente.chamar({ state, questions, tenant, usuario: usuarioDoTenant });

    if (!r.ok && "pulou" in r) {
      if (PULOS_SEM_LINHA.has(r.pulou)) {
        contagemDoExecutor.sem_registro++;
        return;
      }
      deps.escritor.gravar({ ...base, status: `pulado:${r.pulou}`, pergunta_mascarada: masc.texto });
      contagemDoExecutor.registradas++;
      return;
    }
    if (!r.ok) {
      deps.escritor.gravar({
        ...base,
        status: r.classe,
        modelo_servido: r.modelo_declarado ?? null,
        latencia_ms: Math.round(r.latenciaMs),
        pergunta_mascarada: masc.texto,
      });
      contagemDoExecutor.registradas++;
      return;
    }
    deps.escritor.gravar({
      ...base,
      status: "ok",
      modelo_servido: r.modelo_servido,
      latencia_ms: Math.round(r.latenciaMs),
      tokens_entrada: r.uso?.entrada ?? null,
      tokens_saida: r.uso?.saida ?? null,
      custo_usd: r.custo_usd,
      pergunta_mascarada: masc.texto,
      jev: jevParaJsonb(r.answers),
    });
    contagemDoExecutor.registradas++;
  };
}

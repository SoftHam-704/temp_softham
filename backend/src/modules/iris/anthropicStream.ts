/**
 * Cliente HTTPS direto pra Anthropic Messages API, streaming + tool-use — o
 * loop de chat da IRIS (F5). Mesmo estilo do `bi/iris-llm.ts` (fetch cru,
 * sem `@anthropic-ai/sdk` — a missão pede reusar esse padrão, não instalar
 * dependência nova), mas aqui é preciso PARSEAR o stream SSE manualmente
 * (bi/iris-llm.ts só faz 1 chamada não-streaming) porque o loop de tools
 * precisa: (a) repassar o texto ao cliente em tempo real (D-03 SSE) e (b)
 * acumular os `content_block`s (texto + tool_use) pra montar a mensagem do
 * assistente que volta pro próximo turno — exatamente como
 * `response.content` faria no SDK oficial.
 *
 * Referência do formato SSE (Anthropic): `message_start` → N vezes
 * (`content_block_start` → `content_block_delta`* → `content_block_stop`) →
 * `message_delta` (stop_reason + usage.output_tokens) → `message_stop`.
 * `ping` é keep-alive, ignorado.
 */

export const ANTHROPIC_MESSAGES_URL = "https://api.anthropic.com/v1/messages";
export const ANTHROPIC_VERSION = "2023-06-01";

export interface AnthropicSystemBlock {
  type: "text";
  text: string;
  cache_control?: { type: "ephemeral" };
}

/** Shape mínimo que este módulo precisa das mensagens — igual ao formato Anthropic. */
export type AnthropicMessage = { role: "user" | "assistant"; content: unknown };

export interface AnthropicToolDef {
  name: string;
  description: string;
  input_schema: Record<string, unknown>;
}

/** Bloco de conteúdo acumulado — o shape que entra em `messages[].content` no próximo turno. */
export type AnthropicContentBlock =
  | { type: "text"; text: string }
  | { type: "tool_use"; id: string; name: string; input: unknown };

export interface StreamUsage {
  input_tokens: number;
  output_tokens: number;
  /** Subconjunto de output_tokens; diagnóstico, nunca parcela adicional de custo. */
  reasoning_tokens?: number;
  cache_creation_input_tokens: number;
  cache_read_input_tokens: number;
}

export interface StreamCallbacks {
  /** Chamado a cada pedaço de texto gerado (pra repassar via SSE ao cliente, tempo real). */
  onTextDelta?: (text: string) => void;
  /** Chamado assim que um `tool_use` começa (nome+id já conhecidos, input ainda montando). */
  onToolUseStart?: (tool: { id: string; name: string }) => void;
}

export interface StreamResult {
  /** 'end_turn' | 'tool_use' | 'max_tokens' | 'stop_sequence' | 'refusal' | outro | null (erro antes do 1º evento). */
  stopReason: string | null;
  usage: StreamUsage;
  /** Os content blocks completos desta resposta — vira `{role:'assistant', content}` no histórico. */
  content: AnthropicContentBlock[];
}

/**
 * Divide o buffer acumulado em eventos SSE completos (separados por linha em
 * branco) — retorna os eventos completos e o restante (linha incompleta) que
 * fica pro próximo pedaço lido do stream.
 */
function splitSseEvents(buffer: string): { events: string[]; rest: string } {
  const events: string[] = [];
  let rest = buffer;
  let idx: number;
  // eslint-disable-next-line no-cond-assign
  while ((idx = rest.indexOf("\n\n")) !== -1) {
    events.push(rest.slice(0, idx));
    rest = rest.slice(idx + 2);
  }
  return { events, rest };
}

/** Extrai `event:` (default 'message') e o corpo JSON de `data:` (pode vir em >1 linha `data:`). */
function parseSseEvent(raw: string): { event: string; data: unknown } | null {
  let event = "message";
  const dataLines: string[] = [];
  for (const line of raw.split("\n")) {
    if (line.startsWith("event:")) event = line.slice(6).trim();
    else if (line.startsWith("data:")) dataLines.push(line.slice(5).trim());
  }
  if (dataLines.length === 0) return null;
  try {
    return { event, data: JSON.parse(dataLines.join("\n")) };
  } catch {
    return null;
  }
}

/**
 * Chama `POST /v1/messages` com `stream:true` e um loop de tools (as tools
 * são só DECLARADAS aqui — quem EXECUTA é o chamador, entre uma chamada e
 * outra; esta função faz só 1 turno de streaming). Nunca lança por conta de
 * conteúdo do modelo (`stop_reason` "estranho" vira parte do resultado) —
 * lança só em falha de rede/HTTP/parse irrecuperável, pro chamador decidir
 * o 401/403/503/500 certo.
 */
export async function streamAnthropicTurn(
  params: {
    apiKey: string;
    model: string;
    maxTokens: number;
    system: AnthropicSystemBlock[];
    tools: AnthropicToolDef[];
    messages: AnthropicMessage[];
  },
  callbacks: StreamCallbacks = {},
): Promise<StreamResult> {
  const resp = await fetch(ANTHROPIC_MESSAGES_URL, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-api-key": params.apiKey,
      "anthropic-version": ANTHROPIC_VERSION,
      // TTL de cache ESTENDIDO (1h) — sem este beta, o `ttl` do `cache_control`
      // é ignorado e vale o default de 5 min. Ver `systemPrompt.ts` (CACHE_TTL):
      // com ~1 consulta a cada 14 min, 5 min faz quase TODA consulta pagar
      // ESCRITA de cache em vez de leitura (medido: R$ 1,13 fria × R$ 0,34 quente).
      "anthropic-beta": "extended-cache-ttl-2025-04-11",
    },
    body: JSON.stringify({
      model: params.model,
      max_tokens: params.maxTokens,
      // Sonnet 5: thinking omitido roda ADAPTIVE por padrão (mudança de default
      // silenciosa vs. Sonnet 4.6) — desligamos explicitamente. A IRIS-de-chat é
      // conversa+tool-use direto, não é o perfil de raciocínio profundo que
      // justificaria o custo/latência extra de thinking; ver decisão no relatório.
      thinking: { type: "disabled" },
      // temperature/top_p/top_k OMITIDOS de propósito: no Sonnet 5 um valor
      // não-default retorna 400 — a voz é controlada só por prompt (Bloco B).
      system: params.system,
      tools: params.tools,
      messages: params.messages,
      stream: true,
    }),
  });

  if (!resp.ok || !resp.body) {
    const detail = await resp.text().catch(() => "");
    throw new Error(
      `Anthropic respondeu ${resp.status}: ${detail.slice(0, 500)}`,
    );
  }

  const reader = resp.body.getReader();
  const decoder = new TextDecoder("utf-8");

  let buffer = "";
  let stopReason: string | null = null;
  let usage: StreamUsage = {
    input_tokens: 0,
    output_tokens: 0,
    cache_creation_input_tokens: 0,
    cache_read_input_tokens: 0,
  };

  // Estado por índice de content_block: texto acumulado OU json parcial (tool_use).
  const blocks: (
    | AnthropicContentBlock
    | { type: "tool_use_pending"; id: string; name: string; rawJson: string }
  )[] = [];

  const handle = (event: string, data: any) => {
    switch (event) {
      case "message_start": {
        const u = data?.message?.usage;
        if (u) {
          usage = {
            input_tokens: u.input_tokens ?? 0,
            output_tokens: u.output_tokens ?? 0,
            cache_creation_input_tokens: u.cache_creation_input_tokens ?? 0,
            cache_read_input_tokens: u.cache_read_input_tokens ?? 0,
          };
        }
        break;
      }
      case "content_block_start": {
        const idx: number = data.index;
        const cb = data.content_block;
        if (cb?.type === "tool_use") {
          blocks[idx] = {
            type: "tool_use_pending",
            id: cb.id,
            name: cb.name,
            rawJson: "",
          };
          callbacks.onToolUseStart?.({ id: cb.id, name: cb.name });
        } else {
          blocks[idx] = { type: "text", text: "" };
        }
        break;
      }
      case "content_block_delta": {
        const idx: number = data.index;
        const delta = data.delta;
        const block = blocks[idx];
        if (!block) break;
        if (delta?.type === "text_delta" && block.type === "text") {
          block.text += delta.text ?? "";
          if (delta.text) callbacks.onTextDelta?.(delta.text);
        } else if (
          delta?.type === "input_json_delta" &&
          block.type === "tool_use_pending"
        ) {
          block.rawJson += delta.partial_json ?? "";
        }
        break;
      }
      case "content_block_stop": {
        const idx: number = data.index;
        const block = blocks[idx];
        if (block && block.type === "tool_use_pending") {
          let input: unknown = {};
          if (block.rawJson.trim()) {
            try {
              input = JSON.parse(block.rawJson);
            } catch {
              input = {}; // JSON incompleto/corrompido — handler da tool trata como ausente
            }
          }
          blocks[idx] = {
            type: "tool_use",
            id: block.id,
            name: block.name,
            input,
          };
        }
        break;
      }
      case "message_delta": {
        if (data?.delta?.stop_reason) stopReason = data.delta.stop_reason;
        if (data?.usage?.output_tokens !== undefined)
          usage.output_tokens = data.usage.output_tokens;
        break;
      }
      case "message_stop":
      case "ping":
        break;
      case "error": {
        const msg =
          data?.error?.message || "erro desconhecido no stream Anthropic";
        throw new Error(msg);
      }
      default:
        break;
    }
  };

  // eslint-disable-next-line no-constant-condition
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const { events, rest } = splitSseEvents(buffer);
    buffer = rest;
    for (const raw of events) {
      const parsed = parseSseEvent(raw);
      if (parsed) handle(parsed.event, parsed.data);
    }
  }

  const content: AnthropicContentBlock[] = blocks
    .filter(
      (b): b is AnthropicContentBlock => !!b && b.type !== "tool_use_pending",
    )
    .map((b) => b);

  return { stopReason, usage, content };
}

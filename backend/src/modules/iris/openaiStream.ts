import {
  AnthropicContentBlock,
  AnthropicMessage,
  AnthropicSystemBlock,
  AnthropicToolDef,
  StreamCallbacks,
  StreamResult,
} from "./anthropicStream";

export const OPENAI_CHAT_URL = "https://api.openai.com/v1/chat/completions";

function systemText(system: AnthropicSystemBlock[]): string {
  return system.map((block) => block.text).join("\n\n");
}

function messagesForOpenAI(messages: AnthropicMessage[]): unknown[] {
  const out: unknown[] = [];
  for (const message of messages) {
    if (message.role === "assistant" && Array.isArray(message.content)) {
      const blocks = message.content as AnthropicContentBlock[];
      const text = blocks
        .filter(
          (b): b is Extract<AnthropicContentBlock, { type: "text" }> =>
            b.type === "text",
        )
        .map((b) => b.text)
        .join("");
      const toolCalls = blocks
        .filter(
          (b): b is Extract<AnthropicContentBlock, { type: "tool_use" }> =>
            b.type === "tool_use",
        )
        .map((b) => ({
          id: b.id,
          type: "function",
          function: {
            name: b.name,
            arguments: JSON.stringify(b.input ?? {}),
          },
        }));
      out.push({
        role: "assistant",
        content: text || null,
        ...(toolCalls.length ? { tool_calls: toolCalls } : {}),
      });
      continue;
    }

    if (message.role === "user" && Array.isArray(message.content)) {
      for (const block of message.content as Array<Record<string, unknown>>) {
        if (block.type === "tool_result") {
          out.push({
            role: "tool",
            tool_call_id: String(block.tool_use_id ?? ""),
            content: String(block.content ?? ""),
          });
        }
      }
      continue;
    }

    out.push({ role: message.role, content: String(message.content ?? "") });
  }
  return out;
}

function toolsForOpenAI(tools: AnthropicToolDef[]): unknown[] {
  return tools.map((tool) => ({
    type: "function",
    function: {
      name: tool.name,
      description: tool.description,
      parameters: tool.input_schema,
    },
  }));
}

type OpenAIUsage = {
  prompt_tokens?: number;
  completion_tokens?: number;
  completion_tokens_details?: { reasoning_tokens?: number };
  prompt_tokens_details?: {
    cached_tokens?: number;
    cache_write_tokens?: number;
  };
};

type OpenAIResponse = {
  choices?: Array<{
    finish_reason?: string | null;
    delta?: unknown;
    message?: {
      content?: string | null;
      tool_calls?: Array<{
        id?: string;
        function?: { name?: string; arguments?: string };
      }>;
    };
  }>;
  usage?: OpenAIUsage;
};

function usageFromOpenAI(data: OpenAIUsage | undefined): StreamResult["usage"] {
  const prompt = data?.prompt_tokens ?? 0;
  const cached = data?.prompt_tokens_details?.cached_tokens ?? 0;
  const written = data?.prompt_tokens_details?.cache_write_tokens ?? 0;
  const reasoning = data?.completion_tokens_details?.reasoning_tokens;
  return {
    // `prompt_tokens` is the TOTAL prompt, including cached/written tokens.
    // The internal shape splits these counters so the cost calculator does
    // not count the same token twice.
    input_tokens: Math.max(0, prompt - cached - written),
    output_tokens: data?.completion_tokens ?? 0,
    // Completion already includes reasoning. Absence of detail is not zero.
    ...(reasoning === undefined ? {} : { reasoning_tokens: reasoning }),
    cache_creation_input_tokens: written,
    cache_read_input_tokens: cached,
  };
}

function resultFromOpenAI(
  data: OpenAIResponse,
  callbacks: StreamCallbacks,
): StreamResult {
  const choice = data.choices?.[0];
  const message = choice?.message;
  if (!message) throw new Error("OpenAI devolveu uma resposta sem mensagem");

  const content: AnthropicContentBlock[] = [];
  if (message.content) {
    content.push({ type: "text", text: message.content });
    callbacks.onTextDelta?.(message.content);
  }
  for (const [index, call] of (message.tool_calls ?? []).entries()) {
    const id = call.id || `openai-tool-${index}`;
    const name = call.function?.name || "";
    let input: unknown = {};
    try {
      input = JSON.parse(call.function?.arguments || "{}");
    } catch {
      input = {};
    }
    content.push({ type: "tool_use", id, name, input });
    callbacks.onToolUseStart?.({ id, name });
  }

  const finish = choice.finish_reason;
  return {
    stopReason: message.tool_calls?.length
      ? "tool_use"
      : finish === "length"
        ? "max_tokens"
        : "end_turn",
    content,
    usage: usageFromOpenAI(data.usage),
  };
}

function splitOpenAISse(buffer: string): { events: string[]; rest: string } {
  const events: string[] = [];
  let rest = buffer;
  let index: number;
  // eslint-disable-next-line no-cond-assign
  while ((index = rest.search(/\r?\n\r?\n/)) !== -1) {
    const separator = rest.match(/\r?\n\r?\n/)?.[0] ?? "\n\n";
    events.push(rest.slice(0, index));
    rest = rest.slice(index + separator.length);
  }
  return { events, rest };
}

function dataFromOpenAISse(raw: string): OpenAIResponse | "done" | null {
  const data = raw
    .split(/\r?\n/)
    .filter((line) => line.startsWith("data:"))
    .map((line) => line.slice(5).trim())
    .join("\n");
  if (!data) return null;
  if (data === "[DONE]") return "done";
  try {
    return JSON.parse(data) as OpenAIResponse;
  } catch {
    return null;
  }
}

/** Uma chamada compatível com o loop da IRIS, usando Chat Completions em SSE. */
export async function runOpenAITurn(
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
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 60000);
  try {
    const body = {
      model: params.model,
      max_tokens: params.maxTokens,
      store: false,
      messages: [
        { role: "system", content: systemText(params.system) },
        ...messagesForOpenAI(params.messages),
      ],
      ...(params.tools.length ? { tools: toolsForOpenAI(params.tools) } : {}),
      stream: true,
      stream_options: { include_usage: true },
    };

    const response = await fetch(OPENAI_CHAT_URL, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${params.apiKey}`,
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      throw new Error(
        `OpenAI respondeu ${response.status}: ${detail.slice(0, 500)}`,
      );
    }

    // Keep compatibility with a non-streaming proxy/mocked response, but the
    // production request above always asks OpenAI for SSE.
    if (
      !response.body ||
      response.headers.get("content-type")?.includes("application/json")
    ) {
      const data = JSON.parse(await response.text()) as OpenAIResponse;
      return resultFromOpenAI(data, callbacks);
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder("utf-8");
    let buffer = "";
    let text = "";
    let finishReason: string | null = null;
    let usage: OpenAIUsage | undefined;
    const calls = new Map<
      number,
      { id: string; name: string; arguments: string; notified: boolean }
    >();

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const split = splitOpenAISse(buffer);
      buffer = split.rest;
      for (const rawEvent of split.events) {
        const chunk = dataFromOpenAISse(rawEvent);
        if (!chunk || chunk === "done") continue;
        if (chunk.usage) usage = chunk.usage;
        const delta = chunk.choices?.[0]?.delta as
          | {
              content?: string | null;
              tool_calls?: Array<{
                index?: number;
                id?: string;
                function?: { name?: string; arguments?: string };
              }>;
            }
          | undefined;
        if (delta?.content) {
          text += delta.content;
          callbacks.onTextDelta?.(delta.content);
        }
        for (const call of delta?.tool_calls ?? []) {
          const index = call.index ?? calls.size;
          const current = calls.get(index) ?? {
            id: call.id ?? `openai-tool-${index}`,
            name: "",
            arguments: "",
            notified: false,
          };
          if (call.id) current.id = call.id;
          if (call.function?.name) current.name += call.function.name;
          if (call.function?.arguments)
            current.arguments += call.function.arguments;
          calls.set(index, current);
        }
        const reason = chunk.choices?.[0]?.finish_reason;
        if (reason) finishReason = reason;
      }
    }

    const content: AnthropicContentBlock[] = [];
    if (text) content.push({ type: "text", text });
    for (const call of [...calls.entries()].sort(([a], [b]) => a - b)) {
      const [, value] = call;
      let input: unknown = {};
      try {
        input = JSON.parse(value.arguments || "{}");
      } catch {
        input = {};
      }
      content.push({ type: "tool_use", id: value.id, name: value.name, input });
      if (!value.notified) {
        value.notified = true;
        callbacks.onToolUseStart?.({ id: value.id, name: value.name });
      }
    }
    return {
      stopReason: calls.size
        ? "tool_use"
        : finishReason === "length"
          ? "max_tokens"
          : "end_turn",
      content,
      usage: usageFromOpenAI(usage),
    };
  } finally {
    clearTimeout(timeout);
  }
}

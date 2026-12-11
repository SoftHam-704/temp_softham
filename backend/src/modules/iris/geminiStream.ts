import {
  AnthropicContentBlock,
  AnthropicMessage,
  AnthropicSystemBlock,
  AnthropicToolDef,
  StreamCallbacks,
  StreamResult,
} from "./anthropicStream";

export const GEMINI_GENERATE_URL =
  "https://generativelanguage.googleapis.com/v1beta/models";

type GeminiPart = {
  text?: string;
  functionCall?: { name?: string; args?: Record<string, unknown> };
  functionResponse?: { name?: string; response?: unknown };
};

function systemText(system: AnthropicSystemBlock[]): string {
  return system.map((block) => block.text).join("\n\n");
}

function contentsForGemini(messages: AnthropicMessage[]): unknown[] {
  const toolNames = new Map<string, string>();
  return messages.map((message) => {
    if (message.role === "assistant" && Array.isArray(message.content)) {
      const parts: GeminiPart[] = (
        message.content as AnthropicContentBlock[]
      ).flatMap((block) => {
        if (block.type === "text")
          return [{ text: block.text }] as GeminiPart[];
        toolNames.set(block.id, block.name);
        return [
          {
            functionCall: {
              name: block.name,
              args: (block.input ?? {}) as Record<string, unknown>,
            },
          },
        ] as GeminiPart[];
      });
      return { role: "model", parts };
    }

    if (message.role === "user" && Array.isArray(message.content)) {
      const parts: GeminiPart[] = (
        message.content as Array<Record<string, unknown>>
      ).flatMap((block) => {
        if (block.type !== "tool_result") return [];
        let response: unknown = block.content ?? {};
        if (typeof response === "string") {
          try {
            response = JSON.parse(response);
          } catch {
            /* resposta textual é válida */
          }
        }
        const id = String(block.tool_use_id ?? "");
        return [
          { functionResponse: { name: toolNames.get(id) ?? id, response } },
        ] as GeminiPart[];
      });
      return { role: "user", parts };
    }

    return {
      role: message.role === "assistant" ? "model" : "user",
      parts: [{ text: String(message.content ?? "") }],
    };
  });
}

function toolsForGemini(tools: AnthropicToolDef[]): unknown[] {
  return [
    {
      functionDeclarations: tools.map((tool) => ({
        name: tool.name,
        description: tool.description,
        parameters: tool.input_schema,
      })),
    },
  ];
}

type GeminiResponse = {
  candidates?: Array<{
    content?: { parts?: GeminiPart[] };
    finishReason?: string;
  }>;
  usageMetadata?: {
    promptTokenCount?: number;
    candidatesTokenCount?: number;
    cachedContentTokenCount?: number;
    thoughtsTokenCount?: number;
  };
};

function usageFromGemini(
  data: GeminiResponse["usageMetadata"],
): StreamResult["usage"] {
  const prompt = data?.promptTokenCount ?? 0;
  const cached = data?.cachedContentTokenCount ?? 0;
  return {
    input_tokens: Math.max(0, prompt - cached),
    output_tokens: data?.candidatesTokenCount ?? 0,
    ...(data?.thoughtsTokenCount === undefined
      ? {}
      : { reasoning_tokens: data.thoughtsTokenCount }),
    cache_creation_input_tokens: 0,
    cache_read_input_tokens: cached,
  };
}

/** Uma chamada Gemini por turno, normalizada para o mesmo contrato do loop. */
export async function runGeminiTurn(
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
  const endpoint = `${GEMINI_GENERATE_URL}/${encodeURIComponent(params.model)}:generateContent?key=${encodeURIComponent(params.apiKey)}`;
  try {
    const body = {
      systemInstruction: { parts: [{ text: systemText(params.system) }] },
      contents: contentsForGemini(params.messages),
      ...(params.tools.length ? { tools: toolsForGemini(params.tools) } : {}),
      generationConfig: { maxOutputTokens: params.maxTokens },
    };
    const response = await fetch(endpoint, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      throw new Error(
        `Gemini respondeu ${response.status}: ${detail.slice(0, 500)}`,
      );
    }
    const data = (await response.json()) as GeminiResponse;
    const parts = data.candidates?.[0]?.content?.parts;
    if (!parts) throw new Error("Gemini devolveu uma resposta sem conteúdo");
    const content: AnthropicContentBlock[] = [];
    for (const part of parts) {
      if (typeof part.text === "string" && part.text) {
        content.push({ type: "text", text: part.text });
        callbacks.onTextDelta?.(part.text);
      }
      if (part.functionCall?.name) {
        const id = `gemini-tool-${content.length}`;
        content.push({
          type: "tool_use",
          id,
          name: part.functionCall.name,
          input: part.functionCall.args ?? {},
        });
        callbacks.onToolUseStart?.({ id, name: part.functionCall.name });
      }
    }
    const hasTool = content.some((block) => block.type === "tool_use");
    return {
      stopReason: hasTool
        ? "tool_use"
        : data.candidates?.[0]?.finishReason === "MAX_TOKENS"
          ? "max_tokens"
          : "end_turn",
      content,
      usage: usageFromGemini(data.usageMetadata),
    };
  } finally {
    clearTimeout(timeout);
  }
}

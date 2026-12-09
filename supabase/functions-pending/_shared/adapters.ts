/**
 * Wire-format adapters for the companion model proxy.
 *
 * Pure: no I/O, no environment reads, no logging. A provider key enters only to build one
 * auth header of an upstream call. Error details are fixed enumerated strings, never
 * upstream text, so nothing a provider sends back can reach a log or a client.
 */

export const WIRE_FORMATS = ["openai_compatible", "google_gemini", "anthropic_messages"] as const;
export type WireFormat = (typeof WIRE_FORMATS)[number];

export type Role = "system" | "user" | "assistant";

export interface ChatMessage {
  readonly role: Role;
  readonly content: string;
}

/** The OpenAI-compatible request subset this proxy accepts. The client's model name is not used for routing. */
export interface ChatRequest {
  readonly messages: readonly ChatMessage[];
  readonly max_tokens?: number;
  readonly temperature?: number;
  readonly top_p?: number;
  readonly stop?: readonly string[];
}

export type FinishReason = "stop" | "length" | "content_filter";

export interface ChatCompletion {
  id: string;
  object: "chat.completion";
  model: string;
  choices: {
    index: 0;
    message: { role: "assistant"; content: string };
    finish_reason: FinishReason;
  }[];
  usage: { prompt_tokens: number; completion_tokens: number; total_tokens: number };
}

export interface UpstreamCall {
  readonly path: string;
  readonly headers: Record<string, string>;
  readonly body: Record<string, unknown>;
}

export type AdapterErrorKind = "invalid_request" | "malformed_upstream" | "blocked_by_provider";

export interface AdapterError {
  readonly kind: AdapterErrorKind;
  /** A fixed enumerated code, safe to log and to return. */
  readonly detail: string;
}

export type Result<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: AdapterError };

const ANTHROPIC_VERSION = "2023-06-01";
const ANTHROPIC_DEFAULT_MAX_TOKENS = 1024;
const MAX_MESSAGES = 200;
const MAX_CONTENT_CHARS = 200_000;
const MAX_OUTPUT_TOKENS = 65_536;
const MAX_STOP_SEQUENCES = 4;
const ROLES: ReadonlySet<string> = new Set(["system", "user", "assistant"]);

function ok<T>(value: T): Result<T> {
  return { ok: true, value };
}

function fail(kind: AdapterErrorKind, detail: string): { readonly ok: false; readonly error: AdapterError } {
  return { ok: false, error: { kind, detail } };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Drops undefined values so optional fields are omitted rather than sent as null. */
function compact(value: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined));
}

function optionalInRange(value: unknown, min: number, max: number): boolean {
  return value === undefined || (typeof value === "number" && Number.isFinite(value) && value >= min && value <= max);
}

function tokenCount(value: unknown): number | null {
  if (value === undefined) {return 0;}

  return typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : null;
}

// ---------------------------------------------------------------------------
// Inbound: OpenAI-compatible request, validated where it enters.
// ---------------------------------------------------------------------------

function parseMessages(raw: unknown): Result<ChatMessage[]> {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_MESSAGES) {
    return fail("invalid_request", "messages_shape");
  }

  const messages: ChatMessage[] = [];
  let total = 0;

  for (const item of raw) {
    if (!isRecord(item) || typeof item.role !== "string" || !ROLES.has(item.role) || typeof item.content !== "string") {
      return fail("invalid_request", "message_shape");
    }
    total += item.content.length;

    if (total > MAX_CONTENT_CHARS) {return fail("invalid_request", "content_too_large");}
    messages.push({ role: item.role as Role, content: item.content });
  }

  if (!messages.some((message) => message.role !== "system")) {
    return fail("invalid_request", "no_user_message");
  }

  return ok(messages);
}

function parseStop(raw: unknown): Result<string[] | undefined> {
  if (raw === undefined) {return ok(undefined);}
  const list = typeof raw === "string" ? [raw] : raw;

  if (!Array.isArray(list) || list.length > MAX_STOP_SEQUENCES || !list.every((item) => typeof item === "string")) {
    return fail("invalid_request", "stop_shape");
  }

  return ok(list as string[]);
}

export function parseChatRequest(raw: unknown): Result<ChatRequest> {
  if (!isRecord(raw)) {return fail("invalid_request", "body_not_object");}

  // Streaming needs its own SSE mapping per format; refusing it keeps every answer whole.
  if (raw.stream === true) {return fail("invalid_request", "streaming_unsupported");}

  const messages = parseMessages(raw.messages);

  if (!messages.ok) {return messages;}

  if (
    !optionalInRange(raw.max_tokens, 1, MAX_OUTPUT_TOKENS) ||
    !optionalInRange(raw.temperature, 0, 2) ||
    !optionalInRange(raw.top_p, 0, 1)
  ) {
    return fail("invalid_request", "parameter_out_of_range");
  }

  const stop = parseStop(raw.stop);

  if (!stop.ok) {return stop;}

  return ok({
    messages: messages.value,
    max_tokens: typeof raw.max_tokens === "number" ? raw.max_tokens : undefined,
    temperature: typeof raw.temperature === "number" ? raw.temperature : undefined,
    top_p: typeof raw.top_p === "number" ? raw.top_p : undefined,
    stop: stop.value,
  });
}

// ---------------------------------------------------------------------------
// Outbound: build one upstream call. The key appears only in an auth header.
// ---------------------------------------------------------------------------

function openaiCall(request: ChatRequest, model: string, key: string): UpstreamCall {
  return {
    path: "/chat/completions",
    headers: { authorization: `Bearer ${key}` },
    body: compact({
      model,
      messages: request.messages,
      max_tokens: request.max_tokens,
      temperature: request.temperature,
      top_p: request.top_p,
      stop: request.stop,
    }),
  };
}

function geminiCall(request: ChatRequest, model: string, key: string): UpstreamCall {
  const system = request.messages.filter((message) => message.role === "system");
  const generationConfig = compact({
    maxOutputTokens: request.max_tokens,
    temperature: request.temperature,
    topP: request.top_p,
    stopSequences: request.stop,
  });

  return {
    path: `/v1beta/models/${encodeURIComponent(model)}:generateContent`,
    headers: { "x-goog-api-key": key },
    body: compact({
      systemInstruction: system.length > 0 ? { parts: system.map((message) => ({ text: message.content })) } : undefined,
      contents: request.messages
        .filter((message) => message.role !== "system")
        .map((message) => ({
          role: message.role === "assistant" ? "model" : "user",
          parts: [{ text: message.content }],
        })),
      generationConfig: Object.keys(generationConfig).length > 0 ? generationConfig : undefined,
    }),
  };
}

function anthropicCall(request: ChatRequest, model: string, key: string): UpstreamCall {
  const system = request.messages.filter((message) => message.role === "system").map((message) => message.content);

  return {
    path: "/v1/messages",
    headers: { "x-api-key": key, "anthropic-version": ANTHROPIC_VERSION },
    body: compact({
      model,
      // The Messages API requires max_tokens; this default is the only one the proxy sets.
      max_tokens: request.max_tokens ?? ANTHROPIC_DEFAULT_MAX_TOKENS,
      system: system.length > 0 ? system.join("\n\n") : undefined,
      messages: request.messages
        .filter((message) => message.role !== "system")
        .map((message) => ({ role: message.role, content: message.content })),
      temperature: request.temperature,
      top_p: request.top_p,
      stop_sequences: request.stop,
    }),
  };
}

const CALL_BUILDERS: Record<WireFormat, (request: ChatRequest, model: string, key: string) => UpstreamCall> = {
  openai_compatible: openaiCall,
  google_gemini: geminiCall,
  anthropic_messages: anthropicCall,
};

export function buildUpstreamCall(format: WireFormat, request: ChatRequest, upstreamModel: string, key: string): UpstreamCall {
  return CALL_BUILDERS[format](request, upstreamModel, key);
}

// ---------------------------------------------------------------------------
// Inbound answers: map each provider's answer to one chat.completion shape.
// ---------------------------------------------------------------------------

const GEMINI_FINISH = new Map<string, FinishReason>([
  ["STOP", "stop"],
  ["MAX_TOKENS", "length"],
  ["SAFETY", "content_filter"],
  ["RECITATION", "content_filter"],
  ["BLOCKLIST", "content_filter"],
  ["PROHIBITED_CONTENT", "content_filter"],
  ["SPII", "content_filter"],
]);

const ANTHROPIC_STOP = new Map<string, FinishReason>([
  ["end_turn", "stop"],
  ["stop_sequence", "stop"],
  ["max_tokens", "length"],
  ["model_context_window_exceeded", "length"],
  ["refusal", "content_filter"],
]);

const OPENAI_FINISH = new Map<string, FinishReason>([
  ["stop", "stop"],
  ["length", "length"],
  ["content_filter", "content_filter"],
]);

/**
 * Rebuilds the answer from the fields this proxy speaks for. Anything else the provider sends
 * (fingerprints, logprobs, tool calls, extensions) is dropped, so the client sees one shape
 * whichever provider answered.
 */
function openaiAnswer(raw: unknown, model: string): Result<ChatCompletion> {
  if (!isRecord(raw) || !Array.isArray(raw.choices) || raw.choices.length === 0) {
    return fail("malformed_upstream", "openai_choices");
  }

  const choice = raw.choices[0];

  if (!isRecord(choice) || !isRecord(choice.message)) {
    return fail("malformed_upstream", "openai_message");
  }

  const content = choice.message.content;

  if (typeof content !== "string") {return fail("malformed_upstream", "openai_content");}

  // A tool call or any other finish this proxy does not represent is not an answer it can return.
  const finish = typeof choice.finish_reason === "string" ? OPENAI_FINISH.get(choice.finish_reason) : undefined;

  if (finish === undefined) {return fail("malformed_upstream", "openai_finish_reason");}

  const usage = raw.usage;

  if (!isRecord(usage)) {return fail("malformed_upstream", "openai_usage");}
  const prompt = tokenCount(usage.prompt_tokens);
  const completion = tokenCount(usage.completion_tokens);

  if (prompt === null || completion === null) {return fail("malformed_upstream", "openai_usage");}

  return ok({
    id: typeof raw.id === "string" ? raw.id : "",
    object: "chat.completion",
    model,
    choices: [{ index: 0, message: { role: "assistant", content }, finish_reason: finish }],
    usage: { prompt_tokens: prompt, completion_tokens: completion, total_tokens: prompt + completion },
  });
}

function geminiAnswer(raw: unknown, model: string): Result<ChatCompletion> {
  if (!isRecord(raw)) {return fail("malformed_upstream", "gemini_body");}

  if (!Array.isArray(raw.candidates) || raw.candidates.length === 0) {
    const feedback = raw.promptFeedback;

    return isRecord(feedback) && typeof feedback.blockReason === "string"
      ? fail("blocked_by_provider", "prompt_blocked")
      : fail("malformed_upstream", "gemini_no_candidate");
  }

  const candidate = raw.candidates[0];

  if (!isRecord(candidate)) {return fail("malformed_upstream", "gemini_candidate");}
  const content = candidate.content;
  const parts = isRecord(content) ? content.parts : undefined;

  if (!Array.isArray(parts) || !parts.every(isRecord)) {return fail("malformed_upstream", "gemini_parts");}

  const finish = typeof candidate.finishReason === "string" ? GEMINI_FINISH.get(candidate.finishReason) : undefined;

  if (finish === undefined) {return fail("malformed_upstream", "gemini_finish_reason");}

  const meta = raw.usageMetadata;

  if (!isRecord(meta)) {return fail("malformed_upstream", "gemini_usage");}
  const prompt = tokenCount(meta.promptTokenCount);
  const completion = tokenCount(meta.candidatesTokenCount);

  if (prompt === null || completion === null) {return fail("malformed_upstream", "gemini_usage");}

  const text = parts.map((part) => (typeof part.text === "string" ? part.text : "")).join("");

  return ok({
    // responseId is present on generateContent answers; the fallback only keeps the shape whole.
    id: typeof raw.responseId === "string" ? raw.responseId : "",
    object: "chat.completion",
    model,
    choices: [{ index: 0, message: { role: "assistant", content: text }, finish_reason: finish }],
    usage: { prompt_tokens: prompt, completion_tokens: completion, total_tokens: prompt + completion },
  });
}

function anthropicAnswer(raw: unknown, model: string): Result<ChatCompletion> {
  if (!isRecord(raw) || raw.type !== "message" || typeof raw.id !== "string" || !Array.isArray(raw.content)) {
    return fail("malformed_upstream", "anthropic_message");
  }

  if (!raw.content.every(isRecord)) {return fail("malformed_upstream", "anthropic_content");}

  const finish = typeof raw.stop_reason === "string" ? ANTHROPIC_STOP.get(raw.stop_reason) : undefined;

  if (finish === undefined) {return fail("malformed_upstream", "anthropic_stop_reason");}

  const usage = raw.usage;

  if (!isRecord(usage)) {return fail("malformed_upstream", "anthropic_usage");}
  const input = tokenCount(usage.input_tokens);
  const output = tokenCount(usage.output_tokens);
  const cacheWrite = tokenCount(usage.cache_creation_input_tokens);
  const cacheRead = tokenCount(usage.cache_read_input_tokens);

  if (input === null || output === null || cacheWrite === null || cacheRead === null) {
    return fail("malformed_upstream", "anthropic_usage");
  }

  // Cached tokens are input the caller paid for, so they count toward prompt tokens.
  const prompt = input + cacheWrite + cacheRead;
  const text = raw.content
    .filter((block) => block.type === "text" && typeof block.text === "string")
    .map((block) => block.text as string)
    .join("");

  return ok({
    id: raw.id,
    object: "chat.completion",
    model,
    choices: [{ index: 0, message: { role: "assistant", content: text }, finish_reason: finish }],
    usage: { prompt_tokens: prompt, completion_tokens: output, total_tokens: prompt + output },
  });
}

const ANSWER_READERS: Record<WireFormat, (raw: unknown, model: string) => Result<ChatCompletion>> = {
  openai_compatible: openaiAnswer,
  google_gemini: geminiAnswer,
  anthropic_messages: anthropicAnswer,
};

export function parseUpstreamResponse(format: WireFormat, raw: unknown, model: string): Result<ChatCompletion> {
  return ANSWER_READERS[format](raw, model);
}

// ---------------------------------------------------------------------------
// Failover policy. Mirrors the deployed ocade-intelligence policy: a key refused by the
// provider moves to the next key slot; provider or transport failure moves to the next
// provider; 429 is project quota and never rotates keys.
// ---------------------------------------------------------------------------

export interface UpstreamDecision {
  readonly action: "success" | "next-slot" | "next-provider" | "reject";
  readonly reason: "ok" | "key_refused" | "quota" | "provider_unavailable" | "refused";
}

/** A Gemini key the provider refuses arrives as HTTP 400 with API_KEY_INVALID. Returns a constant, never the body. */
export function providerErrorReason(format: WireFormat, body: string): string | null {
  if (format !== "google_gemini") {return null;}

  return /API_KEY_INVALID|API key (not valid|expired)/i.test(body) ? "API_KEY_INVALID" : null;
}

export function upstreamDecision(status: number, providerReason: string | null = null): UpstreamDecision {
  if (status >= 200 && status <= 299) {return { action: "success", reason: "ok" };}

  if (status === 401 || status === 403 || (status === 400 && providerReason === "API_KEY_INVALID")) {
    return { action: "next-slot", reason: "key_refused" };
  }

  if (status === 429) {return { action: "next-provider", reason: "quota" };}

  if (status >= 500 && status <= 599) {return { action: "next-provider", reason: "provider_unavailable" };}

  return { action: "reject", reason: "refused" };
}

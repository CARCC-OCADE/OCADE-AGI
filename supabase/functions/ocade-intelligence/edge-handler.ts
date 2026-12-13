import type {
  IntelligenceEvent,
  IntelligencePermit,
  IntelligencePrivacyPolicy,
  NormalizedAttachment,
  NormalizedMessage,
  NormalizedToolCall,
  NormalizedToolDefinition,
  NormalizedUsage,
} from "./contract.ts";
import {
  exhaustedProviders,
  isAllowedOnlineModel,
  ONLINE_MODEL_CATALOG,
  type OnlineModelId,
  type OnlineModelRecord,
  orderOnlineCandidates,
  PROVIDER_KEY_SLOTS,
  type ProviderKeySlot,
} from "./online-models.ts";
import {
  buildHealthRecord,
  type ErrorClass,
  type HealthOutcome,
  type HealthRecord,
  type ProviderSlot,
} from "./operation-health.ts";
import { PRODUCT_IDENTITY } from "./product-identity.ts";

/**
 * THE SURFACES THIS BOUNDARY WILL ACCEPT A REQUEST FROM.
 *
 * Restated here rather than imported because Deno runs this file from
 * `supabase/functions` and cannot follow the `@/` alias the product uses.
 * `online-boundary.test.ts` fails if this list and `GENERATION_SURFACES` ever
 * disagree, so the duplication cannot drift into a second opinion.
 */
const ALLOWED_SURFACES = ["chat", "jarvis"] as const satisfies readonly IntelligencePermit["surface"][];
const ROLES = ["system", "user", "assistant"] as const satisfies readonly NormalizedMessage["role"][];

function isSurface(value: unknown): value is IntelligencePermit["surface"] {
  return ALLOWED_SURFACES.some((surface) => surface === value);
}

function isRole(value: unknown): value is NormalizedMessage["role"] {
  return ROLES.some((role) => role === value);
}

/**
 * THE CEILING ON ONE REQUEST.
 *
 * It was one mebibyte, which was right while a request was only text and wrong
 * the moment an attachment could ride in one: a single photograph is several
 * times that. Twenty-four is generous enough for the attachment budget below
 * and small enough that an isolate cannot be exhausted by a flood of them.
 */
const MAX_BODY_BYTES = 24 * 1_048_576;
const MAX_MESSAGES = 256;
const MAX_TOOLS = 128;

/**
 * WHAT ONE USE MAY CARRY IN.
 *
 * `maxOutputTokens` bounds what a request can produce; these bound what it can
 * consume, which is the other half of the same promise. A person pays one use
 * whatever they attach, so without a ceiling the price of that one use is
 * whatever they can drag onto the composer.
 */
const MAX_ATTACHMENTS = 8;
/** Extracted text per attachment. Roughly fifty pages of prose. */
const MAX_ATTACHMENT_TEXT = 200_000;
/** Base64 image per attachment, before decoding. */
const MAX_ATTACHMENT_IMAGE = 7 * 1_048_576;
/**
 * THE CEILING ON WHAT ONE USE CAN COST.
 *
 * Everything going IN is already bounded — a megabyte of body, 256 messages,
 * 128 tools — but nothing bounded what came back. One successful request costs
 * the customer exactly one use whatever its length, so without a cap the price
 * of that one use to OCADE is whatever the provider feels like generating, and
 * a prompt that induces an endless answer is a bill rather than a bug.
 *
 * Generous enough that no ordinary answer meets it — a long technical reply
 * with code is a few thousand tokens — and low enough that a runaway one stops.
 */
const MAX_OUTPUT_TOKENS = 8_192;
const PROVIDER_TIMEOUT_MS = 110_000;
/** How long one key may take to START answering before the next key is tried. */
const ATTEMPT_TIMEOUT_MS = 25_000;
/** Finish reasons that mean the content itself was refused: never a capacity problem. */
const BLOCKED_FINISH = new Set(["SAFETY", "RECITATION", "BLOCKLIST", "PROHIBITED_CONTENT", "SPII"]);
const MAX_PROVIDER_ATTEMPTS = 3;

interface OnlineRequestBody {
  permit: IntelligencePermit;
  generationId: string;
  idempotencyKey: string;
  surface: IntelligencePermit["surface"];
  messages: NormalizedMessage[];
  tools: NormalizedToolDefinition[];
  attachments: NormalizedAttachment[];
  privacy: IntelligencePrivacyPolicy;
  conversationId?: string;
  research: boolean;
}

/** The shape a provider content part may take, as this boundary builds it. */
type ProviderPart = { text: string } | { inline_data: { mime_type: string; data: string } };
interface ProviderContent { role: "user" | "model"; parts: ProviderPart[] }

export interface OnlineHandlerDependencies {
  allowedOrigins: ReadonlySet<string>;
  providerReady: boolean;
  /**
   * The routable catalogue for this request, read at request time. Absent means
   * the pinned catalogue, so the pin stays the fallback for every deployment.
   */
  models?(): Promise<readonly OnlineModelRecord[]>;
  /**
   * Calls made today per provider. A read that fails refuses the request: a
   * quota must not be evaded by a fault in the counter.
   */
  providerUsage?(): Promise<Readonly<Record<string, number>>>;
  /** Counts one provider call against its provider's daily quota. */
  recordProviderCall?(provider: string): Promise<void>;
  now?: () => number;
  sleep?: (ms: number, signal: AbortSignal) => Promise<void>;
  verifyJwt(token: string): Promise<{ userId: string } | null>;
  claimPermit(input: {
    userId: string;
    permit: IntelligencePermit;
  }): Promise<{ ok: true } | { ok: false; reason: string }>;
  /**
   * The slots that actually hold a key, in the order they may be tried.
   *
   * Supplied by the deployment rather than assumed, because two of the three
   * are OPTIONAL: a project with one key must not have failover invented for
   * it, and a project with three must not have the third ignored. Absent or
   * empty means the caller has not said, and one primary attempt is made.
   */
  providerSlots?: readonly ProviderKeySlot[];
  callProvider(input: {
    model: OnlineModelId;
    body: Record<string, unknown>;
    signal: AbortSignal;
    /** Which key to present. The handler decides; the caller holds the keys. */
    slot: ProviderKeySlot;
  }): Promise<Response>;
  /**
   * Where one structured health record per request goes.
   *
   * `PLAN.md` Phase 16 asks for Edge Function health "without secrets or
   * unnecessary content", and the record it receives is built by
   * `operation-health.ts`: enumerated values only, no prompt, no key, no user
   * id, no message. The deployment decides what to do with it -- the function
   * writes it to its own log -- so this module stays testable and holds no
   * opinion about a logging service.
   */
  observe?(record: HealthRecord): void;
  /**
   * Charge the permit the moment an answer was delivered. The server decides,
   * not the browser: a client that "releases" after reading an answer would
   * otherwise use OCADE for free.
   */
  finalizePermit?(input: { userId: string; permit: IntelligencePermit }): Promise<void>;
}

function json(status: number, body: Record<string, unknown>, origin?: string): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...(origin ? cors(origin) : {}),
    },
  });
}

function cors(origin: string): Record<string, string> {
  return {
    "Access-Control-Allow-Origin": origin,
    Vary: "Origin",
    "Access-Control-Allow-Headers": "authorization, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Max-Age": "600",
  };
}

function bearer(request: Request): string | null {
  const value = request.headers.get("authorization") ?? "";
  const match = /^Bearer\s+([^\s]+)$/i.exec(value);

  return match?.[1] ?? null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function boundedString(value: unknown, maximum: number): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= maximum;
}

/** Builds the permit only when it is internally consistent and was issued by the server. */
function permitFrom(value: Record<string, unknown>, permit: Record<string, unknown>): IntelligencePermit | null {
  if (
    !boundedString(permit.id, 200) ||
    !boundedString(permit.generationId, 200) ||
    !boundedString(permit.idempotencyKey, 200) ||
    permit.source !== "server" ||
    !boundedString(value.generationId, 200) ||
    !boundedString(value.idempotencyKey, 200) ||
    !isSurface(value.surface) ||
    permit.generationId !== value.generationId ||
    permit.idempotencyKey !== value.idempotencyKey ||
    permit.surface !== value.surface
  ) {
    return null;
  }

  return {
    id: permit.id,
    generationId: permit.generationId,
    idempotencyKey: permit.idempotencyKey,
    surface: value.surface,
    source: "server",
  };
}

function isMessage(value: unknown): value is NormalizedMessage {
  return (
    isRecord(value) &&
    isRole(value.role) &&
    typeof value.content === "string" &&
    value.content.length <= 200_000
  );
}

function isTool(value: unknown): value is NormalizedToolDefinition {
  return (
    isRecord(value) &&
    boundedString(value.name, 128) &&
    typeof value.description === "string" &&
    isRecord(value.inputSchema)
  );
}

/*
 * ATTACHMENTS ARE VALIDATED LIKE EVERYTHING ELSE, and until now they were
 * validated and then dropped: `parseBody` accepted the array and
 * `providerBody` never read it, so a file a person attached reached the
 * boundary and went nowhere. It carries one of text or an image, never both
 * and never neither.
 */
function isAttachment(value: unknown): value is NormalizedAttachment {
  if (
    !isRecord(value) ||
    !boundedString(value.name, 256) ||
    !boundedString(value.mime, 128) ||
    typeof value.sizeBytes !== "number" ||
    value.sizeBytes < 0
  ) {
    return false;
  }

  if (typeof value.text === "string" && typeof value.image === "string") {return false;}

  if (typeof value.text === "string") {return value.text.length <= MAX_ATTACHMENT_TEXT;}

  if (typeof value.image === "string") {
    return value.image.length <= MAX_ATTACHMENT_IMAGE && value.mime.startsWith("image/");
  }

  return false;
}

/**
 * Parses the browser's body into the typed request, or refuses it. Every field
 * the handler later reads is checked here, and nothing a client sends is
 * passed through unchecked.
 */
function parseBody(value: unknown): OnlineRequestBody | null {
  if (!isRecord(value) || !isRecord(value.permit) || !isRecord(value.privacy)) {return null;}
  const permit = permitFrom(value, value.permit);
  const privacy = value.privacy;

  if (
    !permit ||
    privacy.onlineInferenceConsented !== true ||
    privacy.sealed !== false ||
    !Array.isArray(value.messages) ||
    value.messages.length === 0 ||
    value.messages.length > MAX_MESSAGES ||
    !Array.isArray(value.tools) ||
    value.tools.length > MAX_TOOLS ||
    !Array.isArray(value.attachments) ||
    value.attachments.length > MAX_ATTACHMENTS ||
    (value.research !== undefined && typeof value.research !== "boolean") ||
    (value.conversationId !== undefined && !boundedString(value.conversationId, 200))
  ) {
    return null;
  }

  if (
    !value.messages.every(isMessage) ||
    !value.tools.every(isTool) ||
    !value.attachments.every(isAttachment)
  ) {
    return null;
  }

  return {
    permit,
    generationId: permit.generationId,
    idempotencyKey: permit.idempotencyKey,
    surface: permit.surface,
    messages: value.messages,
    tools: value.tools,
    attachments: value.attachments,
    privacy: { onlineInferenceConsented: true, sealed: false },
    ...(typeof value.conversationId === "string" ? { conversationId: value.conversationId } : {}),
    research: value.research === true,
  };
}

function providerBody(body: OnlineRequestBody): Record<string, unknown> {
  const instructions = body.messages
    .filter((message) => message.role === "system")
    .map((message) => message.content)
    .join("\n\n");

  const system = [PRODUCT_IDENTITY, instructions].filter(Boolean).join("\n\n");

  const contents: ProviderContent[] = body.messages
    .filter((message) => message.role !== "system")
    .map((message) => ({
      role: message.role === "assistant" ? "model" : "user",
      parts: [{ text: message.content }],
    }));

  /*
   * ATTACHMENTS RIDE WITH THE LAST QUESTION, AND THEY ARE LABELLED.
   *
   * The name goes in with the text so an answer can say which file a number
   * came from, and so a person can check it. An unlabelled blob of extracted
   * text is a citation nobody can follow.
   */
  const last = contents[contents.length - 1];

  if (last) {
    for (const attachment of body.attachments) {
      if (attachment.image) {
        last.parts.push({
          inline_data: { mime_type: attachment.mime, data: attachment.image },
        });
      } else if (attachment.text) {
        last.parts.push({
          text: `\n\n--- attached file: ${attachment.name} ---\n${attachment.text}\n--- end of ${attachment.name} ---`,
        });
      }
    }
  }

  return {
    contents,
    generationConfig: { maxOutputTokens: MAX_OUTPUT_TOKENS },
    /*
     * RESEARCH IS THE PROVIDER'S OWN GROUNDED SEARCH.
     *
     * OCADE does not crawl. A browsing tool of its own would be a second Chat
     * engine, a fetch loop to bound, and a server-side request forgery surface
     * pointed at whatever a model asked for. Grounding keeps the one request,
     * the one permit and the one cancellation, and returns the sources with
     * the answer.
     *
     * It is mutually exclusive with declared functions, which is why this is an
     * either/or rather than both: OCADE sends no function declarations today,
     * and a request that carried both would be refused by the provider.
     */
    ...(system ? { system_instruction: { parts: [{ text: system }] } } : {}),
    ...(body.research ? { tools: [{ google_search: {} }] } : {}),
    ...(!body.research && body.tools.length
      ? {
          tools: [
            {
              function_declarations: body.tools.map((tool) => ({
                name: tool.name,
                description: tool.description,
                parameters: tool.inputSchema,
              })),
            },
          ],
        }
      : {}),
  };
}

function retryAfter(response: Response, attempt: number): number {
  const seconds = Number(response.headers.get("retry-after"));

  if (Number.isFinite(seconds) && seconds >= 0) {return Math.min(seconds * 1_000, 2_000);}

  return Math.min(250 * 2 ** attempt, 2_000);
}

async function defaultSleep(ms: number, signal: AbortSignal): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
        reject(signal.reason);
      },
      { once: true },
    );
  });
}

function sse(event: IntelligenceEvent): Uint8Array {
  return new TextEncoder().encode(`data: ${JSON.stringify(event)}\n\n`);
}

function nextSseBoundary(buffer: string): { index: number; length: number } | null {
  const lf = buffer.indexOf("\n\n");
  const crlf = buffer.indexOf("\r\n\r\n");

  if (lf < 0 && crlf < 0) {return null;}

  if (crlf >= 0 && (lf < 0 || crlf < lf)) {return { index: crlf, length: 4 };}

  return { index: lf, length: 2 };
}

function providerPartEvents(parts: unknown[], toolIndex: { value: number }): IntelligenceEvent[] {
  const events: IntelligenceEvent[] = [];

  for (const part of parts) {
    if (!isRecord(part)) {continue;}

    if (typeof part.text === "string" && part.text.length > 0) {
      events.push({ type: "token", text: part.text });
    }

    if (isRecord(part.functionCall) && boundedString(part.functionCall.name, 128)) {
      const call: NormalizedToolCall = {
        id: `provider-tool-${toolIndex.value++}`,
        name: part.functionCall.name,
        arguments: isRecord(part.functionCall.args) ? part.functionCall.args : {},
      };

      events.push({ type: "tool_call", call });
    }
  }

  return events;
}

/**
 * A source URI the answer may link to: https, parseable, and free of anything
 * that would end the Markdown link early.
 */
function sourceUri(value: unknown): string | null {
  if (!boundedString(value, 2_000) || /[\s()<>]/.test(value)) {return null;}

  try {
    return new URL(value).protocol === "https:" ? value : null;
  } catch {
    return null;
  }
}

/** A title is one line of link text: whitespace collapsed, brackets removed. */
function sourceLabel(title: unknown, uri: string): string {
  if (!boundedString(title, 200)) {return uri;}

  return title.replace(/\s+/g, " ").replace(/[[\]]/g, "").trim() || uri;
}

function groundingEvents(first: Record<string, unknown> | null): IntelligenceEvent[] {
  const events: IntelligenceEvent[] = [];

  if (first && isRecord(first.groundingMetadata)) {
    const chunks = Array.isArray(first.groundingMetadata.groundingChunks)
      ? first.groundingMetadata.groundingChunks
      : [];

    const sources: string[] = [];

    for (const chunk of chunks) {
      if (!isRecord(chunk) || !isRecord(chunk.web)) {continue;}
      const uri = sourceUri(chunk.web.uri);

      if (!uri) {continue;}
      const line = `- [${sourceLabel(chunk.web.title, uri)}](${uri})`;

      if (!sources.includes(line)) {sources.push(line);}
    }

    if (sources.length > 0) {
      events.push({ type: "token", text: `\n\nSources\n\n${sources.join("\n")}\n` });
    }
  }

  return events;
}

function usageEvents(value: Record<string, unknown>): IntelligenceEvent[] {
  const events: IntelligenceEvent[] = [];

  if (isRecord(value.usageMetadata)) {
    const usage: NormalizedUsage = {};

    if (typeof value.usageMetadata.promptTokenCount === "number") {
      usage.inputTokens = value.usageMetadata.promptTokenCount;
    }

    if (typeof value.usageMetadata.candidatesTokenCount === "number") {
      usage.outputTokens = value.usageMetadata.candidatesTokenCount;
    }

    events.push({ type: "usage", usage });
  }

  return events;
}

function finishEvents(value: Record<string, unknown>, first: Record<string, unknown> | null): IntelligenceEvent[] {
  const events: IntelligenceEvent[] = [];

  const blockedPrompt =
    isRecord(value.promptFeedback) && typeof value.promptFeedback.blockReason === "string";

  if (
    blockedPrompt ||
    (first && typeof first.finishReason === "string" && BLOCKED_FINISH.has(first.finishReason))
  ) {
    // The request itself was refused. Retrying it, or treating it as an outage, never helps.
    events.push({
      type: "refusal",
      code: "content_blocked",
      reason: "OCADE can't help with that request. Try asking in a different way.",
      retryable: false,
    });
  } else if (
    first &&
    typeof first.finishReason === "string" &&
    first.finishReason !== "STOP" &&
    first.finishReason !== "MAX_TOKENS"
  ) {
    events.push({
      type: "refusal",
      code: "provider_failed",
      reason: "Online Intelligence stopped before completing the response.",
      retryable: false,
    });
  }

  return events;
}

function normalizeProviderChunk(
  value: unknown,
  backend: "online",
  toolIndex: { value: number },
): IntelligenceEvent[] {
  if (!isRecord(value)) {return [];}
  const candidates = Array.isArray(value.candidates) ? value.candidates : [];
  const first = isRecord(candidates[0]) ? candidates[0] : null;
  const content = first && isRecord(first.content) ? first.content : null;
  const parts = content && Array.isArray(content.parts) ? content.parts : [];
  const events: IntelligenceEvent[] = [];

  events.push(...providerPartEvents(parts, toolIndex));

  /*
   * SOURCES TRAVEL WITH THE ANSWER, NOT BESIDE IT.
   *
   * Grounded search returns where it looked. Appended to the text rather than
   * carried in a new event type, so Copy, export, persistence and the
   * transcript all keep them without learning a second shape — and a person
   * reading the answer later can still check it. Markdown links already render.
   */
  events.push(...groundingEvents(first));

  events.push(...usageEvents(value));

  /*
   * A LENGTH LIMIT IS NOT A FAILURE.
   *
   * Every finish reason other than STOP used to become a refusal, which was
   * right while nothing bounded the answer. `MAX_OUTPUT_TOKENS` now stops a
   * runaway answer, and that stop arrives as `MAX_TOKENS` — so the old rule
   * would put an error under a complete-looking answer the person had just
   * read, and the client would treat a delivered answer as a failure. The
   * answer is real, it is charged, and it ends where it ends.
   */
  events.push(...finishEvents(value, first));

  void backend;

  return events;
}

async function consumeProviderFrames(provider: Response, signal: AbortSignal, emit: (event: IntelligenceEvent) => void): Promise<void> {
  if (!provider.body) { throw new Error("Provider returned no stream."); }
  const toolIndex = { value: 0 };
  const reader = provider.body.pipeThrough(new TextDecoderStream()).getReader();
        let buffer = "";

        while (true) {
          if (signal.aborted) {throw signal.reason;}
          const { value, done } = await reader.read();

          if (done) {break;}
          buffer += value;
          let boundary = nextSseBoundary(buffer);

          while (boundary) {
            const frame = buffer.slice(0, boundary.index);
            buffer = buffer.slice(boundary.index + boundary.length);

            for (const line of frame.split(/\r?\n/)) {
              if (!line.startsWith("data:")) {continue;}
              const raw = line.slice(5).trim();

              if (!raw || raw === "[DONE]") {continue;}

              for (const event of normalizeProviderChunk(JSON.parse(raw), "online", toolIndex)) {
                emit(event);
              }
            }

            boundary = nextSseBoundary(buffer);
          }
        }

  if (buffer.trim()) {throw new Error("Provider ended with an incomplete stream event.");}
}

function normalizedProviderStream(
  provider: Response,
  signal: AbortSignal,
  cleanup: () => void,
  cancelProvider: (reason: unknown) => void,
  delivered: () => Promise<void> = () => Promise.resolve(),
): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    async start(controller) {
      let answer = "";
      let refused = false;
      const toolCalls: NormalizedToolCall[] = [];
      let usage: NormalizedUsage | undefined;

      try {
        if (!provider.body) {throw new Error("Provider returned no stream.");}
        controller.enqueue(sse({ type: "status", backend: "online", state: "generating" }));
        await consumeProviderFrames(provider, signal, (event) => {
          if (event.type === "token") {answer += event.text;}

          if (event.type === "tool_call") {toolCalls.push(event.call);}

          if (event.type === "usage") {usage = event.usage;}

          if (event.type === "refusal") {refused = true;}
          controller.enqueue(sse(event));
        });

        if (!answer.trim() && toolCalls.length === 0) {
          // Already refused with its real reason: never add a retryable "empty" on top.
          if (refused) {return;}
          controller.enqueue(
            sse({
              type: "refusal",
              code: "empty_response",
              reason: "Online Intelligence returned no response.",
              retryable: true,
            }),
          );
        } else {
          // Charged by the server before the person is told it is complete.
          await delivered().catch(() => undefined);
          controller.enqueue(
            sse({
              type: "final",
              response: {
                text: answer,
                toolCalls,
                toolResults: [],
                backend: "online",
                ...(usage ? { usage } : {}),
                stopReason: toolCalls.length > 0 ? "tool_use" : "end_turn",
              },
            }),
          );
        }
      } catch {
        const timedOut =
          signal.reason instanceof DOMException && signal.reason.name === "TimeoutError";

        controller.enqueue(
          sse({
            type: "refusal",
            code: signal.aborted && !timedOut ? "cancelled" : "provider_failed",
            reason:
              signal.aborted && !timedOut
                ? "Stopped by the user."
                : "Online Intelligence stopped before completing the response.",
            retryable: !signal.aborted && !answer.trim() && toolCalls.length === 0,
          }),
        );
      } finally {
        cleanup();
        controller.close();
      }
    },
    cancel(reason) {
      cancelProvider(reason);
      cleanup();
    },
  });
}

/** How a refusal reads to an operator, from the status it answered with. */
function errorClassForStatus(status: number): ErrorClass {
  if (status < 400) {return "none";}

  if (status === 401) {return "auth";}

  if (status === 403) {return "permission";}

  if (status === 409) {return "conflict";}

  if (status === 429) {return "quota";}

  if (status === 400 || status === 413 || status === 415 || status === 422) {return "validation";}

  if (status === 405) {return "validation";}

  if (status === 503 || status === 502) {return "upstream";}

  if (status === 504) {return "timeout";}

  return "internal";
}

function outcomeForStatus(status: number): HealthOutcome {
  if (status < 400) {return "succeeded";}

  return status === 401 || status === 403 || status === 409 ? "refused" : "failed";
}

/**
 * ONE STRUCTURED HEALTH RECORD PER REQUEST -- PLAN.md Phase 16.
 *
 * Wrapping the handler rather than instrumenting each `return` is deliberate:
 * there are fourteen ways out of this function and a per-return call site is a
 * per-return chance to forget one. Whatever it answers, exactly one record is
 * emitted.
 *
 * THE LATENCY IS TIME TO THE ANSWER, not time to the last token. A streamed
 * response is handed off and finishes long after this returns; "how long
 * before the provider started answering" is the number that tells an operator
 * whether the path is healthy, and the only one this function can honestly
 * know.
 */
export async function handleOnlineIntelligence(
  request: Request,
  deps: OnlineHandlerDependencies,
): Promise<Response> {
  const clock = deps.now ?? (() => Date.now());
  const startedAt = clock();
  // Zero until a provider is actually called: a request refused for its origin
  // or its token never reached one, and reporting an attempt it never made
  // would put phantom provider load in the numbers.
  const attempted: ProviderAttempt = { slot: "none", attempts: 0 };
  let response: Response;

  try {
    response = await runOnlineIntelligence(request, deps, attempted);
  } catch {
    // A dependency threw before any answer began. The browser still needs an
    // answer it can read, with CORS when the origin is one this boundary serves.
    const origin = request.headers.get("origin") ?? "";

    response = json(503, { error: "online_unavailable" }, deps.allowedOrigins.has(origin) ? origin : undefined);
  }

  deps.observe?.(
    buildHealthRecord({
      component: "edge_function",
      operation: "generation",
      outcome: outcomeForStatus(response.status),
      errorClass: errorClassForStatus(response.status),
      durationMs: clock() - startedAt,
      providerSlot: attempted.slot,
      attempts: attempted.attempts,
    }),
  );

  return response;
}

/** Which slot ended up serving, and how many provider calls it took. */
interface ProviderAttempt {
  slot: ProviderSlot;
  attempts: number;
}

type ProviderDecision = "success" | "next-slot" | "quota" | "retry" | "reject";

async function providerDecision(response: Response): Promise<ProviderDecision> {
  if (response.ok) {return "success";}

  if (response.status === 400) {
    const detail = await response.text().catch(() => "");

    return /API_KEY_INVALID|API key (not valid|expired)/i.test(detail) ? "next-slot" : "reject";
  }

  void response.body?.cancel().catch(() => undefined);

  if (response.status === 401 || response.status === 403) {return "next-slot";}

  if (response.status === 429) {return "quota";}

  return response.status >= 500 ? "retry" : "reject";
}

/** Stops reading at the cap, so a chunked body with no Content-Length is never buffered whole. */
async function readBounded(request: Request): Promise<string | null> {
  if (!request.body) {return "";}
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  for (;;) {
    const { done, value } = await reader.read();

    if (done) {break;}
    total += value.byteLength;

    if (total > MAX_BODY_BYTES) {
      await reader.cancel();

      return null;
    }

    chunks.push(value);
  }

  const bytes = new Uint8Array(total);
  let offset = 0;

  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }

  return new TextDecoder().decode(bytes);
}

function preflight(request: Request, origin: string, allowedOrigins: ReadonlySet<string>): Response | null {
  if (!origin || !allowedOrigins.has(origin))
    {return json(403, { error: "origin_not_allowed" });}

  if (request.method === "OPTIONS")
    {return new Response(null, { status: 204, headers: cors(origin) });}

  if (request.method !== "POST") {return json(405, { error: "method_not_allowed" }, origin);}

  if (!(request.headers.get("content-type") ?? "").toLowerCase().startsWith("application/json")) {
    return json(415, { error: "content_type_required" }, origin);
  }

  const declaredLength = Number(request.headers.get("content-length"));

  if (Number.isFinite(declaredLength) && declaredLength > MAX_BODY_BYTES) {
    return json(413, { error: "request_too_large" }, origin);
  }

  return null;
}

interface ProviderSelection { ready: boolean; response: Response }

async function selectProvider(
  body: OnlineRequestBody, deps: OnlineHandlerDependencies, attempted: ProviderAttempt,
  controller: AbortController, candidate: OnlineModelRecord, origin: string,
  sleep: (ms: number, signal: AbortSignal) => Promise<void>,
): Promise<ProviderSelection> {
    const slots = slotOrder(candidate.keySlot, deps.providerSlots);

    let provider: Response | null = null;
    let quotaExhausted = false;

    outer: for (const slot of slots) {
      for (let attempt = 0; attempt < MAX_PROVIDER_ATTEMPTS; attempt += 1) {
        let response: Response;
        /*
         * One key that hangs must not hold the whole request: it has its own
         * deadline to START answering. Only to start: the timer is cleared the
         * moment headers arrive, so a long answer is never cut off by it.
         */
        const hung = new AbortController();

        const attemptTimer = setTimeout(
          () => hung.abort(new DOMException("Provider key timeout", "TimeoutError")),
          ATTEMPT_TIMEOUT_MS,
        );

        try {
          attempted.slot = slot;
          attempted.attempts += 1;
          response = await deps.callProvider({
            model: candidate.id,
            body: providerBody(body),
            signal: AbortSignal.any([controller.signal, hung.signal]),
            slot,
          });
        } catch (cause) {
          /*
           * A THROW IS A TRANSPORT FAILURE OF THIS SLOT — unless we asked for
           * it. An abort is the person leaving or the whole request's deadline,
           * and trying the next key after that would be spending their
           * allowance on a request nobody is waiting for. A key that only hung
           * past its own deadline is failed over like any transport fault.
           */
          if (controller.signal.aborted) {throw cause;}

          // A key that hung once gets no second 25 seconds of the person's wait.
          if (hung.signal.aborted || attempt === MAX_PROVIDER_ATTEMPTS - 1) {continue outer;}
          await sleep(retryAfter(new Response(null, { status: 503 }), attempt), controller.signal);

          continue;
        } finally {
          clearTimeout(attemptTimer);
        }

        provider = response;

        const decision = await providerDecision(response);

        if (decision === "success") {break outer;}

        if (decision === "next-slot") {continue outer;}

        if (decision === "quota") {quotaExhausted = true;}

        if (decision === "reject") {return {ready: false, response: json(503, { error: "provider_unavailable" }, origin)};}

        if (attempt === MAX_PROVIDER_ATTEMPTS - 1) {
          if (decision === "quota") {break outer;}

          continue outer;
        }

        await sleep(retryAfter(response, attempt), controller.signal);
      }
    }

    if (!provider?.ok) {
      return {ready: false, response: json(quotaExhausted ? 429 : 503, { error: "provider_unavailable" }, origin)};
    }

  return {ready: true, response: provider};
}

/**
 * The routable model for this request: the best candidate that has the
 * capabilities the request needs and whose provider still has quota today.
 */
async function routeModel(body: OnlineRequestBody, deps: OnlineHandlerDependencies): Promise<OnlineModelRecord | null> {
  const models = (await deps.models?.()) ?? ONLINE_MODEL_CATALOG;
  const counts = (await deps.providerUsage?.()) ?? {};

  const need = {
    vision: body.attachments.some((attachment) => attachment.image !== undefined),
    tools: !body.research && body.tools.length > 0,
  };

  const [candidate] = orderOnlineCandidates(models, need, exhaustedProviders(models, counts));

  // The gate the provider call depends on: the routed code must be in the resolved catalogue.
  return candidate && isAllowedOnlineModel(candidate.id, models) ? candidate : null;
}

/** The candidate's own key slot is tried first; the others follow as key-local failover. */
function slotOrder(preferred: ProviderKeySlot, available: readonly ProviderKeySlot[] | undefined): readonly ProviderKeySlot[] {
  const slots = available && available.length > 0 ? available : [PROVIDER_KEY_SLOTS[0]];

  return [...slots].sort((a, b) => Number(b === preferred) - Number(a === preferred));
}

async function runOnlineIntelligence(
  request: Request,
  deps: OnlineHandlerDependencies,
  attempted: ProviderAttempt,
): Promise<Response> {
  const origin = request.headers.get("origin") ?? "";

  const refused = preflight(request, origin, deps.allowedOrigins);

  if (refused) {return refused;}

  const token = bearer(request);

  if (!token) {return json(401, { error: "authentication_required" }, origin);}

  // Identity first: an unverified caller never gets to make this function read its body.
  const identity = await deps.verifyJwt(token);

  if (!identity) {return json(401, { error: "authentication_required" }, origin);}

  const text = await readBounded(request);

  if (text === null) {return json(413, { error: "request_too_large" }, origin);}

  let parsed: unknown;

  try {
    parsed = JSON.parse(text);
  } catch {
    return json(400, { error: "invalid_json" }, origin);
  }

  const body = parseBody(parsed);

  if (!body) {return json(400, { error: "invalid_request" }, origin);}

  if (!deps.providerReady) {return json(503, { error: "online_unavailable" }, origin);}

  // Routed before the permit is claimed: a request no provider can serve spends no use.
  const candidate = await routeModel(body, deps);

  if (!candidate) {return json(503, { error: "online_unavailable" }, origin);}

  const claimed = await deps.claimPermit({ userId: identity.userId, permit: body.permit });

  if (!claimed.ok) {return json(409, { error: "permit_refused", reason: claimed.reason }, origin);}

  const controller = new AbortController();
  const abort = () => controller.abort(request.signal.reason);
  request.signal.addEventListener("abort", abort, { once: true });

  const timeout = setTimeout(
    () => controller.abort(new DOMException("Provider timeout", "TimeoutError")),
    PROVIDER_TIMEOUT_MS,
  );

  const sleep = deps.sleep ?? defaultSleep;
  let handedOff = false;

  const cleanup = () => {
    clearTimeout(timeout);
    request.signal.removeEventListener("abort", abort);
  };

  try {
    /*
     * PRIMARY FIRST, AND ONLY FOR THE RIGHT REASONS.
     *
     * `docs/TRD.md` allows failover for "key-local authentication/health or
     * pre-output provider/transport failure" and forbids it for quota:
     * "Project/provider-wide quota must not trigger key rotation to evade
     * quota." Those are different failures that look similar from here, so
     * they are separated by status rather than lumped into "the call did not
     * work":
     *
     *   401 / 403  — THIS KEY is refused. Nothing about the next one is
     *                implied, so move on immediately; retrying a revoked key
     *                is only a delay.
     *   5xx, throw — the provider or the transport failed. The next key may
     *                reach a healthier path, so retry this slot and then move
     *                on.
     *   429        — quota, and quota belongs to the PROJECT. Every key would
     *                meet the same wall, and trying them anyway is exactly the
     *                evasion the plan names. Retry this slot, then answer 429
     *                honestly.
     *   anything   — a real refusal about this request. Reported as-is.
     *   else
     *
     * ALL OF THIS IS PRE-OUTPUT BY CONSTRUCTION. The loop ends the moment a
     * response is ok; the stream is handed off after it, and nothing here runs
     * again once a single token has reached the person.
     */
    await deps.recordProviderCall?.(candidate.provider);
    const selected = await selectProvider(body, deps, attempted, controller, candidate, origin, sleep);

    if (!selected.ready) {return selected.response;}
    const provider = selected.response;

    handedOff = true;

    return new Response(
      normalizedProviderStream(
        provider,
        controller.signal,
        cleanup,
        (reason) => {
          if (!controller.signal.aborted) {controller.abort(reason);}
        },
        () =>
          deps.finalizePermit?.({ userId: identity.userId, permit: body.permit }) ??
          Promise.resolve(),
      ),
      {
        status: 200,
        headers: {
          ...cors(origin),
          "Content-Type": "text/event-stream; charset=utf-8",
          "Cache-Control": "no-store, no-transform",
          Connection: "keep-alive",
        },
      },
    );
  } catch (cause) {
    // The person left, or the whole deadline passed, before any answer began:
    // an honest refusal the browser can read, never an unhandled 500 without CORS.
    if (controller.signal.aborted) {return json(503, { error: "provider_unavailable" }, origin);}
    throw cause;
  } finally {
    // A successful response still has work in flight after this function
    // returns. Its stream owns cleanup; early refusals clean up here.
    if (!handedOff) {cleanup();}
  }
}

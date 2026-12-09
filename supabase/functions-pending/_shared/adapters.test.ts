import { assertEquals, assertFalse, assertStringIncludes } from "jsr:@std/assert@^1.0.0";

import {
  buildUpstreamCall,
  parseChatRequest,
  parseUpstreamResponse,
  providerErrorReason,
  upstreamDecision,
  type ChatRequest,
} from "./adapters.ts";

const KEY = "TEST-KEY-not-a-secret-0123456789";

const chat: ChatRequest = {
  messages: [
    { role: "system", content: "Be brief." },
    { role: "user", content: "Hi" },
    { role: "assistant", content: "Hello" },
    { role: "user", content: "Name a colour" },
  ],
  max_tokens: 50,
  temperature: 0.2,
  top_p: 0.9,
  stop: ["END"],
};

Deno.test("openai_compatible request is a pass-through with only the model replaced", () => {
  const call = buildUpstreamCall("openai_compatible", chat, "upstream-model", KEY);

  assertEquals(call.path, "/chat/completions");
  assertEquals(call.headers, { authorization: `Bearer ${KEY}` });
  assertEquals(call.body, { ...chat, model: "upstream-model" });
});

Deno.test("openai_compatible answer is rebuilt from whitelisted fields only, under the requested model", () => {
  const raw = {
    id: "c1",
    object: "chat.completion",
    model: "provider-internal-name",
    system_fingerprint: "fp_secret_detail",
    choices: [{
      index: 0,
      message: { role: "assistant", content: "Blue", refusal: null, extra: "leaked" },
      finish_reason: "stop",
      logprobs: { content: [] },
    }],
    usage: { prompt_tokens: 3, completion_tokens: 1, total_tokens: 4, completion_tokens_details: { reasoning_tokens: 0 } },
    unexpected_top_level: { anything: true },
  };

  const result = parseUpstreamResponse("openai_compatible", raw, "m");

  assertEquals(result, {
    ok: true,
    value: {
      id: "c1",
      object: "chat.completion",
      model: "m",
      choices: [{ index: 0, message: { role: "assistant", content: "Blue" }, finish_reason: "stop" }],
      usage: { prompt_tokens: 3, completion_tokens: 1, total_tokens: 4 },
    },
  });
});

Deno.test("openai_compatible answers this proxy cannot represent are typed malformed errors", () => {
  const base = {
    id: "c2",
    choices: [{ index: 0, message: { role: "assistant", content: "x" }, finish_reason: "stop" }],
    usage: { prompt_tokens: 1, completion_tokens: 1 },
  };
  const toolCalls = structuredClone(base);
  toolCalls.choices[0].finish_reason = "tool_calls";
  const nullContent = structuredClone(base);
  nullContent.choices[0].message.content = null as unknown as string;

  for (const raw of [toolCalls, nullContent]) {
    assertEquals(parseUpstreamResponse("openai_compatible", raw, "m").ok, false);
  }
});

Deno.test("openai_compatible answer without choices is a typed malformed error", () => {
  const result = parseUpstreamResponse("openai_compatible", { choices: [] }, "m");

  assertEquals(result, { ok: false, error: { kind: "malformed_upstream", detail: "openai_choices" } });
});

Deno.test("google_gemini request maps system, roles, config and key header", () => {
  const call = buildUpstreamCall("google_gemini", chat, "gemini-3.5-flash-lite", KEY);

  assertEquals(call.path, "/v1beta/models/gemini-3.5-flash-lite:generateContent");
  assertEquals(call.headers, { "x-goog-api-key": KEY });
  assertEquals(call.body, {
    systemInstruction: { parts: [{ text: "Be brief." }] },
    contents: [
      { role: "user", parts: [{ text: "Hi" }] },
      { role: "model", parts: [{ text: "Hello" }] },
      { role: "user", parts: [{ text: "Name a colour" }] },
    ],
    generationConfig: { maxOutputTokens: 50, temperature: 0.2, topP: 0.9, stopSequences: ["END"] },
  });
});

Deno.test("google_gemini answer maps text, finish reason and usage", () => {
  const raw = {
    responseId: "r-1",
    candidates: [{ content: { role: "model", parts: [{ text: "Blue" }, { text: " sky" }] }, finishReason: "MAX_TOKENS" }],
    usageMetadata: { promptTokenCount: 7, candidatesTokenCount: 2, totalTokenCount: 9 },
  };

  assertEquals(parseUpstreamResponse("google_gemini", raw, "gemini-3.5-flash-lite"), {
    ok: true,
    value: {
      id: "r-1",
      object: "chat.completion",
      model: "gemini-3.5-flash-lite",
      choices: [{ index: 0, message: { role: "assistant", content: "Blue sky" }, finish_reason: "length" }],
      usage: { prompt_tokens: 7, completion_tokens: 2, total_tokens: 9 },
    },
  });
});

Deno.test("google_gemini safety finish maps to content_filter", () => {
  const raw = {
    candidates: [{ content: { parts: [] }, finishReason: "SAFETY" }],
    usageMetadata: { promptTokenCount: 1, candidatesTokenCount: 0 },
  };
  const result = parseUpstreamResponse("google_gemini", raw, "m");

  assertEquals(result.ok && result.value.choices[0].finish_reason, "content_filter");
});

Deno.test("google_gemini prompt block is reported as blocked, not malformed", () => {
  const result = parseUpstreamResponse("google_gemini", { promptFeedback: { blockReason: "SAFETY" } }, "m");

  assertEquals(result, { ok: false, error: { kind: "blocked_by_provider", detail: "prompt_blocked" } });
});

Deno.test("malformed google_gemini answers return typed errors", () => {
  const noCandidates = parseUpstreamResponse("google_gemini", { candidates: [] }, "m");
  const badParts = parseUpstreamResponse("google_gemini", {
    candidates: [{ content: { parts: "nope" }, finishReason: "STOP" }],
    usageMetadata: { promptTokenCount: 1, candidatesTokenCount: 1 },
  }, "m");
  const unknownFinish = parseUpstreamResponse("google_gemini", {
    candidates: [{ content: { parts: [{ text: "x" }] }, finishReason: "SOMETHING_NEW" }],
    usageMetadata: { promptTokenCount: 1, candidatesTokenCount: 1 },
  }, "m");

  assertEquals(noCandidates, { ok: false, error: { kind: "malformed_upstream", detail: "gemini_no_candidate" } });
  assertEquals(badParts, { ok: false, error: { kind: "malformed_upstream", detail: "gemini_parts" } });
  assertEquals(unknownFinish, { ok: false, error: { kind: "malformed_upstream", detail: "gemini_finish_reason" } });
});

Deno.test("anthropic_messages request lifts system, defaults max_tokens and sends version header", () => {
  const call = buildUpstreamCall("anthropic_messages", {
    messages: [{ role: "system", content: "A" }, { role: "system", content: "B" }, { role: "user", content: "Q" }],
  }, "claude-model", KEY);

  assertEquals(call.path, "/v1/messages");
  assertEquals(call.headers, { "x-api-key": KEY, "anthropic-version": "2023-06-01" });
  assertEquals(call.body, {
    model: "claude-model",
    max_tokens: 1024,
    system: "A\n\nB",
    messages: [{ role: "user", content: "Q" }],
  });
});

Deno.test("anthropic_messages answer joins text blocks, ignores others, and counts cached input", () => {
  const raw = {
    id: "msg_1",
    type: "message",
    model: "claude-model",
    content: [{ type: "thinking", thinking: "..." }, { type: "text", text: "Hel" }, { type: "text", text: "lo" }],
    stop_reason: "max_tokens",
    usage: { input_tokens: 5, output_tokens: 3, cache_creation_input_tokens: 2, cache_read_input_tokens: 4 },
  };

  assertEquals(parseUpstreamResponse("anthropic_messages", raw, "served-model"), {
    ok: true,
    value: {
      id: "msg_1",
      object: "chat.completion",
      model: "served-model",
      choices: [{ index: 0, message: { role: "assistant", content: "Hello" }, finish_reason: "length" }],
      usage: { prompt_tokens: 11, completion_tokens: 3, total_tokens: 14 },
    },
  });
});

Deno.test("malformed anthropic answers return typed errors", () => {
  const wrongType = parseUpstreamResponse("anthropic_messages", { type: "error", id: "x", content: [] }, "m");
  const toolUse = parseUpstreamResponse("anthropic_messages", {
    type: "message", id: "x", content: [], stop_reason: "tool_use", usage: { input_tokens: 1, output_tokens: 1 },
  }, "m");
  const missingUsage = parseUpstreamResponse("anthropic_messages", {
    type: "message", id: "x", content: [], stop_reason: "end_turn",
  }, "m");

  assertEquals(wrongType, { ok: false, error: { kind: "malformed_upstream", detail: "anthropic_message" } });
  assertEquals(toolUse, { ok: false, error: { kind: "malformed_upstream", detail: "anthropic_stop_reason" } });
  assertEquals(missingUsage, { ok: false, error: { kind: "malformed_upstream", detail: "anthropic_usage" } });
});

Deno.test("upstream status 429 yields a provider-wide failover decision, not a key rotation", () => {
  assertEquals(upstreamDecision(429), { action: "next-provider", reason: "quota" });
});

Deno.test("upstream status decisions cover success, key refusal, outage and refusal", () => {
  assertEquals(upstreamDecision(200), { action: "success", reason: "ok" });
  assertEquals(upstreamDecision(401), { action: "next-slot", reason: "key_refused" });
  assertEquals(upstreamDecision(403), { action: "next-slot", reason: "key_refused" });
  assertEquals(upstreamDecision(503), { action: "next-provider", reason: "provider_unavailable" });
  assertEquals(upstreamDecision(400), { action: "reject", reason: "refused" });
  assertEquals(upstreamDecision(400, "API_KEY_INVALID"), { action: "next-slot", reason: "key_refused" });
});

Deno.test("a Gemini invalid-key body is recognised, and only a constant is returned", () => {
  const body = '{"error":{"message":"API key not valid. Please pass a valid API key.","status":"INVALID_ARGUMENT"}}';

  assertEquals(providerErrorReason("google_gemini", body), "API_KEY_INVALID");
  assertEquals(providerErrorReason("anthropic_messages", body), null);
});

Deno.test("parseChatRequest accepts a valid request and normalises stop to a list", () => {
  const parsed = parseChatRequest({
    model: "ignored-for-routing",
    messages: [{ role: "user", content: "Hi" }],
    stop: "END",
  });

  assertEquals(parsed.ok && parsed.value.stop, ["END"]);
});

Deno.test("parseChatRequest refuses streaming, system-only, bad roles and out-of-range values", () => {
  const streaming = parseChatRequest({ stream: true, messages: [{ role: "user", content: "x" }] });
  const systemOnly = parseChatRequest({ messages: [{ role: "system", content: "x" }] });
  const badRole = parseChatRequest({ messages: [{ role: "tool", content: "x" }] });
  const badTemp = parseChatRequest({ messages: [{ role: "user", content: "x" }], temperature: 9 });

  assertEquals(streaming, { ok: false, error: { kind: "invalid_request", detail: "streaming_unsupported" } });
  assertEquals(systemOnly, { ok: false, error: { kind: "invalid_request", detail: "no_user_message" } });
  assertEquals(badRole, { ok: false, error: { kind: "invalid_request", detail: "message_shape" } });
  assertEquals(badTemp, { ok: false, error: { kind: "invalid_request", detail: "parameter_out_of_range" } });
});

Deno.test("no built upstream call carries the key outside its auth header", () => {
  for (const format of ["openai_compatible", "google_gemini", "anthropic_messages"] as const) {
    const call = buildUpstreamCall(format, chat, "m", KEY);

    assertFalse(JSON.stringify(call.body).includes(KEY));
    assertStringIncludes(Object.values(call.headers).join(" "), KEY);
  }
});

// Model providers: one request shape (Gemini's generateContent body) for every caller, translated here to
// OpenAI-compatible chat completions (OpenAI, xAI Grok, OpenRouter, Groq, DeepSeek, Mistral, any custom base URL)
// and to Anthropic Messages. Keys come from three places, in this order of use:
//   1. the person's own key (BYOK), when they saved one;
//   2. site keys the owner added in the dashboard (table ocade_app_keys, encrypted);
//   3. environment secrets: any GEMINI_/OPENAI_/ANTHROPIC_/XAI_/GROQ_/OPENROUTER_/DEEPSEEK_/MISTRAL_ ...KEY.
// Calls rotate across keys and fall through to the next on 401/403/429/5xx, so one exhausted key never stops OCADE.
// deno-lint-ignore-file no-explicit-any
type Row = Record<string, any>;

export type Provider = "gemini" | "openai" | "anthropic" | "xai" | "openrouter" | "groq" | "deepseek" | "mistral" | "custom";
export type Key = { provider: Provider; secret: string; base: string; model?: string; source: "user" | "site" | "env"; id?: string; expires?: number };

export const BASES: Record<Provider, string> = {
  gemini: "https://generativelanguage.googleapis.com/v1beta",
  openai: "https://api.openai.com/v1",
  anthropic: "https://api.anthropic.com/v1",
  xai: "https://api.x.ai/v1",
  openrouter: "https://openrouter.ai/api/v1",
  groq: "https://api.groq.com/openai/v1",
  deepseek: "https://api.deepseek.com/v1",
  mistral: "https://api.mistral.ai/v1",
  custom: "",
};
// Used only when a key was saved without a model; the dashboard and BYOK pick from the provider's own model list.
const DEFAULT_MODEL: Record<Provider, string> = {
  gemini: "gemini-3.5-flash-lite", openai: "gpt-5-mini", anthropic: "claude-haiku-5-5", xai: "grok-4-fast",
  openrouter: "openrouter/auto", groq: "llama-3.3-70b-versatile", deepseek: "deepseek-chat", mistral: "mistral-small-latest", custom: "",
};
export const PROVIDERS = Object.keys(BASES) as Provider[];

/** Guesses the provider from a key's well-known prefix; null when the key does not say. */
export function detect(secret: string): Provider | null {
  const s = secret.trim();
  if (s.startsWith("AIza")) return "gemini";
  if (s.startsWith("sk-ant-")) return "anthropic";
  if (s.startsWith("xai-")) return "xai";
  if (s.startsWith("sk-or-")) return "openrouter";
  if (s.startsWith("gsk_")) return "groq";
  if (s.startsWith("sk-")) return "openai";
  return null;
}

// ---------- secrets at rest ----------
const enc = new TextEncoder();
let aes: Promise<CryptoKey> | null = null;
function cipherKey() {
  const seed = Deno.env.get("OCADE_KEY_SECRET") || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  aes ??= crypto.subtle.digest("SHA-256", enc.encode("ocade-provider-keys:" + seed))
    .then((raw) => crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]));
  return aes;
}
// Byte by byte: a paused chat (see chat() in index.ts) is too long to spread into one call.
const b64 = (bytes: Uint8Array) => {
  let text = "";
  for (const byte of bytes) text += String.fromCharCode(byte);
  return btoa(text);
};
const unb64 = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
export async function seal(secret: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await cipherKey(), enc.encode(secret)));
  return "v1:" + b64(iv) + ":" + b64(data);
}
export async function unseal(sealed: string): Promise<string | null> {
  try {
    const [v, iv, data] = sealed.split(":");
    if (v !== "v1") return null;
    return new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(iv) }, await cipherKey(), unb64(data)));
  } catch {
    return null;
  }
}

/** Every provider key in the environment, found by name, so a new secret is used without a code change. */
export function envKeys(): Key[] {
  const keys: Key[] = [];
  for (const [name, value] of Object.entries(Deno.env.toObject())) {
    const match = /^(GEMINI|GOOGLE|OPENAI|ANTHROPIC|XAI|GROK|OPENROUTER|GROQ|DEEPSEEK|MISTRAL)_(?:API_)?KEY(?:_[A-Z0-9]+)?$/.exec(name);
    if (!match || !value) continue;
    const named = ({ GOOGLE: "gemini", GROK: "xai" } as Record<string, Provider>)[match[1]] ?? match[1].toLowerCase() as Provider;
    keys.push({ provider: detect(value) ?? named, secret: value, base: BASES[detect(value) ?? named], source: "env" });
  }
  // Stable order: the PRIMARY/SECONDARY/... names sort into the order the owner set them up.
  return keys;
}

// ---------- translation ----------
function schemaOf(fn: Row) {
  return fn.parametersJsonSchema ?? fn.parameters ?? { type: "object", properties: {} };
}
function declarations(request: Row): Row[] {
  return (request.tools ?? []).flatMap((t: Row) => t.function_declarations ?? []);
}

function toOpenAI(request: Row, model: string): Row {
  const messages: Row[] = [];
  const system = (request.system_instruction?.parts ?? []).map((p: Row) => p.text ?? "").join("\n");
  const json = request.generationConfig?.responseMimeType === "application/json";
  if (system || json) messages.push({ role: "system", content: system + (json ? "\nReply with JSON only." + (request.generationConfig?.responseSchema ? " Schema: " + JSON.stringify(request.generationConfig.responseSchema) : "") : "") });
  const pending: string[] = [];
  let n = 0;
  for (const c of request.contents ?? []) {
    const parts: Row[] = c.parts ?? [];
    if (c.role === "model") {
      const calls = parts.filter((p) => p.functionCall).map((p) => {
        const id = `call_${n++}`;
        pending.push(id);
        return { id, type: "function", function: { name: p.functionCall.name, arguments: JSON.stringify(p.functionCall.args ?? {}) } };
      });
      const text = parts.map((p) => p.text ?? "").join("");
      messages.push({ role: "assistant", content: text || null, ...(calls.length ? { tool_calls: calls } : {}) });
      continue;
    }
    const content: Row[] = [];
    for (const p of parts) {
      if (p.functionResponse) {
        messages.push({ role: "tool", tool_call_id: pending.shift() ?? `call_${n++}`, content: JSON.stringify(p.functionResponse.response ?? {}).slice(0, 60_000) });
      } else if (p.inline_data || p.inlineData) {
        const d = p.inline_data ?? p.inlineData;
        const mime = d.mime_type ?? d.mimeType;
        const url = `data:${mime};base64,${d.data}`;
        content.push(mime.startsWith("image/") ? { type: "image_url", image_url: { url } }
          : { type: "file", file: { filename: d.name ?? "file.pdf", file_data: url } });
      } else if (p.text != null) content.push({ type: "text", text: p.text });
    }
    if (content.length) messages.push({ role: "user", content: content.every((x) => x.type === "text") ? content.map((x) => x.text).join("\n") : content });
  }
  const tools = declarations(request).map((fn) => ({ type: "function", function: { name: fn.name, description: fn.description ?? "", parameters: schemaOf(fn) } }));
  const body: Row = { model, messages, max_tokens: request.generationConfig?.maxOutputTokens ?? 4096 };
  if (tools.length) {
    body.tools = tools;
    if (request.tool_config?.function_calling_config?.mode === "ANY") body.tool_choice = "required";
  }
  if (json) body.response_format = { type: "json_object" };
  return body;
}

function fromOpenAI(result: Row): Row {
  const msg = result.choices?.[0]?.message ?? {};
  const parts: Row[] = [];
  if (msg.content) parts.push({ text: String(msg.content) });
  for (const call of msg.tool_calls ?? []) {
    let args = {};
    try { args = JSON.parse(call.function?.arguments || "{}"); } catch { /* model sent bad JSON: call with no arguments */ }
    parts.push({ functionCall: { name: call.function?.name, args } });
  }
  return { candidates: [{ content: { role: "model", parts }, finishReason: result.choices?.[0]?.finish_reason }] };
}

function toAnthropic(request: Row, model: string): Row {
  const messages: Row[] = [];
  const pending: string[] = [];
  let n = 0;
  for (const c of request.contents ?? []) {
    const blocks: Row[] = [];
    for (const p of c.parts ?? []) {
      if (p.functionCall) {
        const id = `toolu_${n++}`;
        pending.push(id);
        blocks.push({ type: "tool_use", id, name: p.functionCall.name, input: p.functionCall.args ?? {} });
      } else if (p.functionResponse) {
        blocks.push({ type: "tool_result", tool_use_id: pending.shift() ?? `toolu_${n++}`, content: JSON.stringify(p.functionResponse.response ?? {}).slice(0, 60_000) });
      } else if (p.inline_data || p.inlineData) {
        const d = p.inline_data ?? p.inlineData;
        const mime = d.mime_type ?? d.mimeType;
        blocks.push(mime === "application/pdf" ? { type: "document", source: { type: "base64", media_type: mime, data: d.data } }
          : { type: "image", source: { type: "base64", media_type: mime, data: d.data } });
      } else if (p.text) blocks.push({ type: "text", text: p.text });
    }
    if (blocks.length) messages.push({ role: c.role === "model" ? "assistant" : "user", content: blocks });
  }
  const json = request.generationConfig?.responseMimeType === "application/json";
  const system = (request.system_instruction?.parts ?? []).map((p: Row) => p.text ?? "").join("\n")
    + (json ? "\nReply with JSON only." + (request.generationConfig?.responseSchema ? " Schema: " + JSON.stringify(request.generationConfig.responseSchema) : "") : "");
  const body: Row = { model, messages, max_tokens: request.generationConfig?.maxOutputTokens ?? 4096 };
  if (system) body.system = system;
  const tools = declarations(request).map((fn) => ({ name: fn.name, description: fn.description ?? "", input_schema: schemaOf(fn) }));
  if (tools.length) {
    body.tools = tools;
    if (request.tool_config?.function_calling_config?.mode === "ANY") body.tool_choice = { type: "any" };
  }
  return body;
}

function fromAnthropic(result: Row): Row {
  const parts: Row[] = [];
  for (const b of result.content ?? []) {
    if (b.type === "text" && b.text) parts.push({ text: b.text });
    if (b.type === "tool_use") parts.push({ functionCall: { name: b.name, args: b.input ?? {} } });
  }
  return { candidates: [{ content: { role: "model", parts }, finishReason: result.stop_reason }] };
}

/** One call to one key. Returns the Gemini-shaped result, or the HTTP status that refused it. */
export async function call(key: Key, request: Row, model: string): Promise<Row | number> {
  const timeout = AbortSignal.timeout(90_000);
  let response: Response;
  if (key.provider === "gemini") {
    response = await fetch(`${key.base}/models/${encodeURIComponent(model)}:generateContent`, {
      method: "POST", headers: { "Content-Type": "application/json", "x-goog-api-key": key.secret }, body: JSON.stringify(request), signal: timeout });
    if (!response.ok) return (await response.body?.cancel(), response.status);
    return await response.json();
  }
  // Web search is Gemini's own tool; other providers answer from what they know.
  const plain = { ...request, tools: (request.tools ?? []).filter((t: Row) => t.function_declarations) };
  if (key.provider === "anthropic") {
    response = await fetch(`${key.base}/messages`, { method: "POST", signal: timeout,
      headers: { "Content-Type": "application/json", "x-api-key": key.secret, "anthropic-version": "2023-06-01" },
      body: JSON.stringify(toAnthropic(plain, model)) });
    if (!response.ok) return (await response.body?.cancel(), response.status);
    return fromAnthropic(await response.json());
  }
  response = await fetch(`${key.base}/chat/completions`, { method: "POST", signal: timeout,
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + key.secret }, body: JSON.stringify(toOpenAI(plain, model)) });
  if (!response.ok) return (await response.body?.cancel(), response.status);
  return fromOpenAI(await response.json());
}

/** The model a key runs for a request that asked for `wanted`. Gemini keys follow the chain; others their own model. */
export function modelsFor(key: Key, wanted: string, chain: string[]): string[] {
  if (key.provider === "gemini") return [...new Set([wanted, ...chain].filter((m) => m.startsWith("gemini")))];
  return [key.model || DEFAULT_MODEL[key.provider]].filter(Boolean);
}

let turn = 0;
/**
 * Tries keys in rotation and, per key, its models: 401/403/429/5xx move to the next key, 404 to the next model.
 * A malformed request (other 4xx) stops at once, since no other key will accept it.
 */
// Keys that just hit a rate limit rest before they are tried again: a minute at first, an hour when they keep
// failing (a daily quota such as Gemini's requests-per-day is spent). Kept per server instance.
const resting = new Map<string, { until: number; strikes: number }>();
const keyId = (k: Key) => k.id ?? k.provider + k.secret.slice(-8);
export function rest(key: Key, now = Date.now(), refused = false) {
  const prev = resting.get(keyId(key));
  // A refused key (401/403: revoked, suspended or blocked) rests an hour at once; retrying it only slows every call.
  const strikes = refused ? 3 : prev && now - prev.until < 600_000 ? prev.strikes + 1 : 1;
  resting.set(keyId(key), { until: now + (strikes >= 3 ? 3_600_000 : 60_000), strikes });
}
export const restingNow = (key: Key, now = Date.now()) => (resting.get(keyId(key))?.until ?? 0) > now;

/** The keys to try, each time starting with the next one, so the work and its cost are shared between them. */
function rotated(keys: Key[], resting: (k: Key) => boolean): Key[] {
  if (!keys.length) return [];
  const ready = keys.filter((k) => !resting(k));
  // When every key is resting, try them all anyway rather than fail outright.
  const pool = ready.length ? ready : keys;
  const start = turn++ % keys.length % pool.length;
  return [...pool.slice(start), ...pool.slice(0, start)];
}

export async function pass(keys: Key[], request: Row, wanted: string, chain: string[]): Promise<Row | string> {
  let last = "no provider key configured";
  const order = rotated(keys, restingNow);
  // The person's own key is always tried first and alone: their requests never spend site keys.
  for (const key of order) {
    for (const model of modelsFor(key, wanted, chain)) {
      let result: Row | number;
      try {
        result = await call(key, request, model);
      } catch (error) {
        last = error instanceof Error ? error.message.slice(0, 80) : "network";
        console.log("ocade-app.provider", key.provider, model, last);
        break;
      }
      if (typeof result !== "number") {
        if (result.candidates?.[0]?.content?.parts?.length) return result;
        last = `empty reply ${result.candidates?.[0]?.finishReason ?? "none"}`;
        console.log("ocade-app.provider", key.provider, model, last);
        break;
      }
      last = `provider ${result}`;
      console.log("ocade-app.provider", key.provider, model, key.source, result);
      if (result === 404) continue;
      if (result === 429) rest(key);
      if (result === 401 || result === 403) rest(key, Date.now(), true);
      if (![401, 403, 429].includes(result) && result < 500) throw new Error(last);
      break;
    }
  }
  return last;
}

/** Checks a key the way the provider sees it, and lists the models it can use. */
export async function test(provider: Provider, secret: string, base?: string): Promise<{ ok: boolean; status: number; models: string[]; message: string }> {
  const root = (provider === "custom" ? base : BASES[provider]) || "";
  if (!root) return { ok: false, status: 400, models: [], message: "Add the provider's https base URL." };
  const headers: Record<string, string> = provider === "gemini" ? { "x-goog-api-key": secret }
    : provider === "anthropic" ? { "x-api-key": secret, "anthropic-version": "2023-06-01" } : { Authorization: "Bearer " + secret };
  let response: Response;
  try {
    response = await fetch(`${root}/models${provider === "gemini" ? "?pageSize=200" : ""}`, { headers, redirect: "error", signal: AbortSignal.timeout(15_000) });
  } catch {
    return { ok: false, status: 0, models: [], message: "The provider could not be reached." };
  }
  if (!response.ok) {
    await response.body?.cancel();
    const message = response.status === 401 || response.status === 403 ? "The provider rejected this key."
      : response.status === 429 ? "The key works but is out of quota or rate limited right now."
      : `The provider answered ${response.status}.`;
    return { ok: response.status === 429, status: response.status, models: [], message };
  }
  const data = await response.json().catch(() => ({}));
  const list: Row[] = data.models ?? data.data ?? [];
  const models = list.map((m) => String(m.name ?? m.id ?? "").replace(/^models\//, ""))
    .filter((m) => m && (provider !== "gemini" || /gemini/.test(m))).slice(0, 300);
  return { ok: true, status: 200, models, message: `Connected. ${models.length} models available.` };
}

// ---------- pictures ----------
// Gemini's image models (and OpenAI's image model on OpenAI keys) make pictures and change them by words. Both cost
// $0.0336 for a picture of 1K, and Google's free plan makes none: aistudio.google.com/docs/pricing, 24 December 2026.
export const IMAGE_MODELS = ["gemini-nano-banana-3", "gemini-3.1-flash-lite-image"];
const ASPECTS = ["1:1", "2:3", "3:2", "3:4", "4:3", "4:5", "5:4", "9:16", "16:9", "21:9"];
/** The supported aspect ratio closest to width × height. */
const ratioOf = (a: string) => { const [w, h] = a.split(":").map(Number); return w / h; };
export function aspect(width: number, height: number): string {
  const want = Math.log((width || 1) / (height || 1));
  const off = (a: string) => Math.abs(Math.log(ratioOf(a)) - want);
  return ASPECTS.reduce((best, a) => (off(a) < off(best) ? a : best));
}

/** Pictures have a limit of their own, none at all on a free key: a key that has used it up rests for pictures, not for chats. */
const forPictures = (key: Key): Key => ({ ...key, id: "pictures:" + keyId(key) });
/** One picture from the first key that makes one: { mime, data } (base64), or why none could. With `from`, a changed copy of it. */
export async function image(keys: Key[], prompt: string, ratio: string, from?: { mime: string; data: string }): Promise<{ mime: string; data: string } | string> {
  let last = "no key that can make pictures";
  const usable = keys.filter((k) => k.provider === "gemini" || (k.provider === "openai" && !from));
  for (const key of rotated(usable, (k) => restingNow(k) || restingNow(forPictures(k)))) {
    const models = key.provider === "gemini" ? IMAGE_MODELS : ["gpt-image-1"];
    for (const model of models) {
      let response: Response;
      try {
        response = key.provider === "gemini"
          ? await fetch(`${key.base}/models/${encodeURIComponent(model)}:generateContent`, {
            method: "POST", signal: AbortSignal.timeout(120_000), headers: { "Content-Type": "application/json", "x-goog-api-key": key.secret },
            body: JSON.stringify({ contents: [{ role: "user", parts: [{ text: prompt }, ...(from ? [{ inline_data: { mime_type: from.mime, data: from.data } }] : [])] }],
              generationConfig: { responseModalities: ["IMAGE"], imageConfig: { aspectRatio: ratio, imageSize: "1K" } } }) })
          : await fetch(`${key.base}/images/generations`, {
            method: "POST", signal: AbortSignal.timeout(120_000), headers: { "Content-Type": "application/json", Authorization: "Bearer " + key.secret },
            body: JSON.stringify({ model, prompt, n: 1, size: ratio === "1:1" ? "1024x1024" : ratioOf(ratio) > 1 ? "1536x1024" : "1024x1536" }) });
      } catch (error) {
        last = error instanceof Error ? error.message.slice(0, 80) : "network";
        break;
      }
      if (!response.ok) {
        await response.body?.cancel();
        last = `provider ${response.status}`;
        console.log("ocade-app.image", key.provider, model, response.status);
        if (response.status === 404 || response.status === 400) continue;
        if (response.status === 429) rest(forPictures(key));
        if (response.status === 401 || response.status === 403) rest(key, Date.now(), true);
        break;
      }
      const out = await response.json();
      if (key.provider === "openai") {
        const b64 = out?.data?.[0]?.b64_json;
        if (b64) return { mime: "image/png", data: b64 };
      } else {
        for (const p of out?.candidates?.[0]?.content?.parts ?? []) {
          const d = p.inlineData ?? p.inline_data;
          if (d?.data && !p.thought) return { mime: d.mimeType ?? d.mime_type ?? "image/png", data: d.data };
        }
      }
      last = "no picture in the reply";
    }
  }
  return last;
}

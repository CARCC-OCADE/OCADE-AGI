// deno test --no-config --allow-env providers.test.ts
import { assertEquals } from "jsr:@std/assert@1";
import { aspect, call, detect, image, pass, restingNow, seal, unseal, type Key } from "./providers.ts";
import { parts } from "./files.ts";

const request = {
  system_instruction: { parts: [{ text: "be brief" }] },
  contents: [
    { role: "user", parts: [{ text: "list files" }, { inline_data: { mime_type: "image/png", data: "iVBORw0KGgo=" } }] },
    { role: "model", parts: [{ functionCall: { name: "list_files", args: {} } }] },
    { role: "user", parts: [{ functionResponse: { name: "list_files", response: { ok: true, output: "a.txt" } } }] },
  ],
  tools: [{ function_declarations: [{ name: "list_files", description: "List", parameters: { type: "object", properties: {} } }] }],
  tool_config: { function_calling_config: { mode: "ANY" } },
};

function fake(handler: (url: string, body: any) => unknown, status = 200) {
  globalThis.fetch = ((url: string, init: RequestInit) => {
    const out = handler(String(url), JSON.parse(String(init.body ?? "{}")));
    return Promise.resolve(new Response(JSON.stringify(out), { status }));
  }) as typeof fetch;
}

Deno.test("detect provider from key prefix", () => {
  assertEquals([detect("AIzaX"), detect("sk-ant-1"), detect("xai-1"), detect("sk-or-1"), detect("gsk_1"), detect("sk-proj-1"), detect("abc")],
    ["gemini", "anthropic", "xai", "openrouter", "groq", "openai", null]);
});

Deno.test("OpenAI-compatible translation keeps tool calls and images", async () => {
  let sent: any;
  fake((_url, body) => { sent = body; return { choices: [{ message: { content: null, tool_calls: [{ function: { name: "finish", arguments: "{\"summary\":\"ok\"}" } }] } }] }; });
  const key: Key = { provider: "openai", secret: "sk-1", base: "https://x", source: "site" };
  const out = await call(key, request, "m") as any;
  assertEquals(sent.messages[0], { role: "system", content: "be brief" });
  assertEquals(sent.messages[1].content[1].type, "image_url");
  assertEquals(sent.messages[2].tool_calls[0].function.name, "list_files");
  assertEquals(sent.messages[3].role, "tool");
  assertEquals(sent.messages[3].tool_call_id, sent.messages[2].tool_calls[0].id);
  assertEquals(sent.tool_choice, "required");
  assertEquals(out.candidates[0].content.parts[0].functionCall, { name: "finish", args: { summary: "ok" } });
});

Deno.test("Anthropic translation pairs tool_use and tool_result", async () => {
  let sent: any;
  fake((_url, body) => { sent = body; return { content: [{ type: "text", text: "hi" }] }; });
  const out = await call({ provider: "anthropic", secret: "sk-ant-1", base: "https://x", source: "site" }, request, "m") as any;
  assertEquals(sent.system, "be brief");
  assertEquals(sent.messages[1].content[0].type, "tool_use");
  assertEquals(sent.messages[2].content[0].tool_use_id, sent.messages[1].content[0].id);
  assertEquals(sent.tool_choice, { type: "any" });
  assertEquals(out.candidates[0].content.parts[0].text, "hi");
});

Deno.test("rotation moves past a refused key", async () => {
  const seen: string[] = [];
  globalThis.fetch = ((url: string, init: RequestInit) => {
    const key = (init.headers as Record<string, string>)["x-goog-api-key"];
    seen.push(key);
    return Promise.resolve(key === "bad" ? new Response("{}", { status: 429 })
      : new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: "ok" }] } }] })));
  }) as typeof fetch;
  const keys: Key[] = ["bad", "good"].map((secret) => ({ provider: "gemini", secret, base: "https://g", source: "env" }));
  const results = [await pass(keys, request, "gemini-3.5-flash-lite", []), await pass(keys, request, "gemini-3.5-flash-lite", [])];
  for (const r of results) assertEquals((r as any).candidates[0].content.parts[0].text, "ok");
});

Deno.test("sealed secrets round-trip", async () => {
  Deno.env.set("OCADE_KEY_SECRET", "test");
  assertEquals(await unseal(await seal("sk-secret")), "sk-secret");
  assertEquals(await unseal("v1:bad:data"), null);
});

Deno.test("attachments are checked by their bytes", () => {
  const pdf = btoa("%PDF-1.7 hello");
  assertEquals(typeof parts([{ name: "a.pdf", data: pdf }]), "object");
  assertEquals(parts([{ name: "a.pdf", data: btoa("MZ\x90\x00 exe") }]), "file_type");
  const out = parts([{ name: "x.pdf", data: btoa("%PDF-1.4 /OpenAction << /S /JavaScript /JS (app.alert(1)) /J#61vaScript >>") }]) as { parts: { inline_data?: { data: string } }[] };
  assertEquals(atob(out.parts[1].inline_data!.data), "%PDF-1.4 /XpenAction << /S /XavaScript /XS (app.alert(1)) /X#61vaScript >>");
  assertEquals(parts([{ name: "x", data: "not base64!" }]), "bad_file");
});

Deno.test("a key that hits a rate limit rests, longer when it keeps failing", async () => {
  const { rest, restingNow } = await import("./providers.ts");
  const key = { provider: "gemini" as const, secret: "AIzaTESTKEY12345678", base: "x", source: "site" as const, id: "k1" };
  const t = 1_000_000;
  assertEquals(restingNow(key, t), false);
  rest(key, t);
  assertEquals(restingNow(key, t + 30_000), true);
  assertEquals(restingNow(key, t + 61_000), false);
  rest(key, t + 61_000);
  rest(key, t + 122_000);
  assertEquals(restingNow(key, t + 122_000 + 30 * 60_000), true); // third strike: an hour
});

Deno.test("a refused key rests an hour at once", async () => {
  const { rest, restingNow } = await import("./providers.ts");
  const key = { provider: "gemini" as const, secret: "AIzaREFUSED000000000", base: "x", source: "env" as const };
  rest(key, 5_000_000, true);
  assertEquals(restingNow(key, 5_000_000 + 50 * 60_000), true);
  assertEquals(restingNow(key, 5_000_000 + 61 * 60_000), false);
});

Deno.test("pictures: the nearest aspect ratio, Gemini's inline image, a 404 model falls through to the next", async () => {
  assertEquals([aspect(1080, 1080), aspect(1920, 1080), aspect(1080, 1920), aspect(1080, 1350), aspect(2480, 3508)], ["1:1", "16:9", "9:16", "4:5", "2:3"]);
  const seen: string[] = [];
  globalThis.fetch = ((url: string, init: RequestInit) => {
    seen.push(String(url));
    const body = JSON.parse(String(init.body));
    if (String(url).includes("gemini-nano-banana-3")) return Promise.resolve(new Response("{}", { status: 404 }));
    assertEquals(body.generationConfig, { responseModalities: ["IMAGE"], imageConfig: { aspectRatio: "16:9", imageSize: "1K" } });
    return Promise.resolve(new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: "here" }, { inlineData: { mimeType: "image/png", data: "AAA" } }] } }] })));
  }) as typeof fetch;
  const gem: Key = { provider: "gemini", secret: "AIza-pic", base: "https://g", source: "site" };
  assertEquals(await image([gem], "a car", "16:9"), { mime: "image/png", data: "AAA" });
  assertEquals(seen.length, 2);
  // OpenAI keys use the images endpoint; keys of other providers are skipped.
  fake((url) => (url.endsWith("/images/generations") ? { data: [{ b64_json: "BBB" }] } : {}));
  const oa: Key = { provider: "openai", secret: "sk-pic", base: "https://o", source: "site" };
  const an: Key = { provider: "anthropic", secret: "sk-ant-pic", base: "https://a", source: "site" };
  assertEquals(await image([an, oa], "a car", "1:1"), { mime: "image/png", data: "BBB" });
  assertEquals(await image([an], "a car", "1:1"), "no key that can make pictures");
});

Deno.test("pictures: a change by words sends the picture along, and a free key's 429 does not rest it for chats", async () => {
  const gem: Key = { provider: "gemini", secret: "AIza-edit", base: "https://g", source: "site" };
  let sent: { contents: { parts: unknown[] }[] } | undefined;
  globalThis.fetch = ((_url: string, init: RequestInit) => {
    sent = JSON.parse(String(init.body));
    return Promise.resolve(new Response(JSON.stringify({ candidates: [{ content: { parts: [
      { thought: true, inlineData: { mimeType: "image/png", data: "DRAFT" } }, { inlineData: { mimeType: "image/png", data: "NEW" } }] } }] })));
  }) as typeof fetch;
  assertEquals(await image([gem], "make the sky red", "1:1", { mime: "image/png", data: "OLD" }), { mime: "image/png", data: "NEW" });
  assertEquals(sent?.contents[0].parts, [{ text: "make the sky red" }, { inline_data: { mime_type: "image/png", data: "OLD" } }]);
  globalThis.fetch = (() => Promise.resolve(new Response("{}", { status: 429 }))) as typeof fetch;
  assertEquals(await image([gem], "a car", "1:1"), "provider 429");
  assertEquals(restingNow(gem), false);
});

Deno.test("pictures: the keys take turns, and one that has used up its pictures is passed over", async () => {
  const keys = ["a", "b", "c"].map((id): Key => ({ provider: "gemini", secret: "AIza-" + id, base: "https://g", source: "site", id: "turn-" + id }));
  let asked: string[] = [];
  let spent = "";
  globalThis.fetch = ((_url: string, init: RequestInit) => {
    const key = (init.headers as Record<string, string>)["x-goog-api-key"];
    asked.push(key);
    if (key === spent) return Promise.resolve(new Response("{}", { status: 429 }));
    return Promise.resolve(new Response(JSON.stringify({ candidates: [{ content: { parts: [{ inlineData: { mimeType: "image/png", data: "P" } }] } }] })));
  }) as typeof fetch;
  for (let i = 0; i < 6; i++) await image(keys, "a car", "1:1");
  assertEquals([...asked].sort(), ["AIza-a", "AIza-a", "AIza-b", "AIza-b", "AIza-c", "AIza-c"]);
  spent = "AIza-b";
  asked = [];
  for (let i = 0; i < 6; i++) assertEquals(await image(keys, "a car", "1:1"), { mime: "image/png", data: "P" });
  assertEquals(asked.filter((k) => k === spent).length, 1);
});

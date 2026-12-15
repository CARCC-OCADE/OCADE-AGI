// ocade-app: web chat, computer pairing and the task loop for the tray Companion.
// Deployed with verify_jwt off because devices and CI authenticate with their own
// credentials; every route below checks its caller before touching data.
import { createClient } from "npm:@supabase/supabase-js@2.120.0";
import { createRemoteJWKSet, jwtVerify } from "npm:jose@5.9.6";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const KEYS = ["GEMINI_API_KEY_PRIMARY", "GEMINI_API_KEY_SECONDARY", "GEMINI_API_KEY_TERTIARY"]
  .map((name) => Deno.env.get(name)).filter((key): key is string => Boolean(key));
const MODELS = [...new Set([Deno.env.get("GEMINI_MODEL"), "gemini-3.5-flash-lite", "gemini-flash-latest", "gemini-2.5-flash"].filter(Boolean))] as string[];
const ORIGIN = "https://ocade.in";
const REPO = "CARCC-OCADE/OCADE-AGI";
// The workflows that call ci / ci-session. They run on pushes to main and claude/** branches and on
// manual dispatch, so the ref cannot be pinned to main; the workflow file and event are pinned instead.
const CI_WORKFLOWS = ["ocade-cloud-e2e.yml", "companion-cloud-e2e.yml", "ocade-site-audit.yml"]
  .map((file) => `${REPO}/.github/workflows/${file}@`);
const CI_EVENTS = new Set(["push", "workflow_dispatch"]);
const CI_EMAIL = "ci-runner@ocade.in";
const DAILY_CALLS = 200;
const CI_DAILY_TASKS = 120;
const MAX_TASK_STEPS = 30;
const github = createRemoteJWKSet(new URL("https://token.actions.githubusercontent.com/.well-known/jwks"));

const SYSTEM = `You are OCADE, an AI agent controlling the user's computer through the OCADE Companion.
Work step by step with the tools. Paths are relative to the OCADE workspace folder.
Fill documents with complete, specific, realistic content; never leave placeholders.
Before finish, re-read what you made and check every count and name the goal asks for; fix any shortfall first.
Call finish with a short summary when the goal is done, or fail if it cannot be done.`;

const TOOLS = [{
  function_declarations: [
    { name: "create_spreadsheet", description: "Create an .xlsx workbook. Each sheet has a name and rows (first row is headers).",
      parameters: { type: "object", properties: { path: { type: "string" }, sheets: { type: "array", items: { type: "object",
        properties: { name: { type: "string" }, rows: { type: "array", items: { type: "array", items: { type: "string" } } } },
        required: ["name", "rows"] } } }, required: ["path", "sheets"] } },
    { name: "write_file", description: "Write a UTF-8 text file.",
      parameters: { type: "object", properties: { path: { type: "string" }, content: { type: "string" } }, required: ["path", "content"] } },
    { name: "read_file", description: "Read a text file or summarise a workbook.",
      parameters: { type: "object", properties: { path: { type: "string" } }, required: ["path"] } },
    { name: "list_files", description: "List files in the workspace.", parameters: { type: "object", properties: {} } },
    { name: "open_path", description: "Open a workspace file with its default desktop application.",
      parameters: { type: "object", properties: { path: { type: "string" } }, required: ["path"] } },
    { name: "launch_app", description: "Launch a desktop application by name, e.g. notepad, TextEdit, calc, LibreOffice.",
      parameters: { type: "object", properties: { name: { type: "string" } }, required: ["name"] } },
    { name: "type_text", description: "Type text into the focused window.",
      parameters: { type: "object", properties: { text: { type: "string" } }, required: ["text"] } },
    { name: "press_keys", description: "Press a key or shortcut, e.g. [\"ctrl\",\"s\"] or [\"enter\"].",
      parameters: { type: "object", properties: { keys: { type: "array", items: { type: "string" } } }, required: ["keys"] } },
    { name: "wait", description: "Wait a number of seconds (max 10).",
      parameters: { type: "object", properties: { seconds: { type: "number" } }, required: ["seconds"] } },
    { name: "screenshot", description: "Capture the screen to a PNG in the workspace.",
      parameters: { type: "object", properties: { path: { type: "string" } }, required: ["path"] } },
    { name: "finish", description: "Report the goal as done.",
      parameters: { type: "object", properties: { summary: { type: "string" } }, required: ["summary"] } },
    { name: "fail", description: "Report the goal as impossible.",
      parameters: { type: "object", properties: { reason: { type: "string" } }, required: ["reason"] } },
  ],
}];

const PHONE_SYSTEM = `You are OCADE, an AI agent controlling the user's phone through the OCADE bubble.
Call read_screen first and after every action: it lists what is on screen with an index for each element.
Prefer tap with an element index; use x and y only for things the list does not show.
Use open_app to start apps by name. Never buy, pay, send messages or delete anything unless the goal says so.
Call finish with a short summary when the goal is done, or fail if it cannot be done.`;

const PHONE_TOOLS = [{
  function_declarations: [
    { name: "read_screen", description: "List the elements on screen, each with an index, its text and its position.",
      parameters: { type: "object", properties: {} } },
    { name: "tap", description: "Tap an element by its index from read_screen, or a point by x and y.",
      parameters: { type: "object", properties: { index: { type: "number" }, x: { type: "number" }, y: { type: "number" } } } },
    { name: "type_text", description: "Type text into the focused field, or into the field with this index.",
      parameters: { type: "object", properties: { text: { type: "string" }, index: { type: "number" } }, required: ["text"] } },
    { name: "swipe", description: "Scroll or swipe the screen: up, down, left or right.",
      parameters: { type: "object", properties: { direction: { type: "string", enum: ["up", "down", "left", "right"] } }, required: ["direction"] } },
    { name: "press", description: "Press a system button: back, home, recents or enter.",
      parameters: { type: "object", properties: { key: { type: "string", enum: ["back", "home", "recents", "enter"] } }, required: ["key"] } },
    { name: "open_app", description: "Open an installed app by its name, e.g. Settings, Chrome, Safari, Photos.",
      parameters: { type: "object", properties: { name: { type: "string" } }, required: ["name"] } },
    { name: "wait", description: "Wait a number of seconds (max 10).",
      parameters: { type: "object", properties: { seconds: { type: "number" } }, required: ["seconds"] } },
    { name: "finish", description: "Report the goal as done.",
      parameters: { type: "object", properties: { summary: { type: "string" } }, required: ["summary"] } },
    { name: "fail", description: "Report the goal as impossible.",
      parameters: { type: "object", properties: { reason: { type: "string" } }, required: ["reason"] } },
  ],
}];
const PHONES = new Set(["android", "ios"]);

function reply(status: number, body: unknown, origin = ""): Response {
  const headers: Record<string, string> = { "Content-Type": "application/json", "Cache-Control": "no-store" };
  if (origin === ORIGIN) {
    headers["Access-Control-Allow-Origin"] = ORIGIN;
    headers["Vary"] = "Origin";
  }
  return new Response(body === null ? null : JSON.stringify(body), { status, headers });
}

async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function newToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return "ocd_" + btoa(String.fromCharCode(...bytes)).replace(/[+/=]/g, (c) => ({ "+": "-", "/": "_", "=": "" })[c]!);
}

function bearer(request: Request): string {
  return (request.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
}

async function userFrom(request: Request): Promise<string | null> {
  const { data } = await db.auth.getUser(bearer(request));
  return data.user?.id ?? null;
}

async function deviceFrom(request: Request) {
  const token = bearer(request);
  if (!token.startsWith("ocd_")) return null;
  const { data } = await db.from("ocade_app_devices").select("id,user_id,platform").eq("token_hash", await sha256(token))
    .is("revoked_at", null).maybeSingle();
  if (data) await db.from("ocade_app_devices").update({ last_seen: new Date().toISOString() }).eq("id", data.id);
  return data;
}

async function findCi(): Promise<string | null> {
  return (await db.rpc("ocade_app_user_id", { p_email: CI_EMAIL })).data as string | null;
}

/**
 * Applies the admin portal's controls (portal_usage.banned / quota, portal_settings.chat_enabled),
 * then counts one model call against the user's UTC day. The CI user keeps its own budget, since
 * its Companion steps share its usage row. Returns the refusal, or null when the call may go ahead.
 */
async function admit(userId: string, webChat: boolean, origin = ""): Promise<Response | null> {
  const [usage, settings, ciId] = await Promise.all([
    db.from("portal_usage").select("banned").eq("user_id", userId).maybeSingle(),
    db.from("portal_settings").select("chat_enabled").eq("id", 1).single(),
    findCi(),
  ]);
  if (usage.error || settings.error) throw usage.error ?? settings.error;
  if (usage.data?.banned) return reply(403, { error: "banned" }, origin);
  // The portal's switch is labelled "Website chat" and gates only chat, as portal_reserve does.
  if (webChat && !settings.data.chat_enabled) return reply(503, { error: "chat_paused" }, origin);
  // portal_usage.quota (default 50) is the portal chat's own allowance; this app keeps its 200-call day.
  const limit = userId === ciId ? CI_DAILY_TASKS * MAX_TASK_STEPS : DAILY_CALLS;
  if (!(await spend(userId, limit))) return reply(429, { error: "daily_limit" }, origin);
  return null;
}

/** One atomic increment; the function returns null instead of true once the day is spent. */
async function spend(userId: string, limit: number): Promise<boolean> {
  const { data, error } = await db.rpc("ocade_app_spend", { p_user: userId, p_limit: limit });
  if (error) throw error;
  return data === true;
}

/** Fixed one-hour windows: per caller IP and across all callers. */
async function rateLimited(request: Request): Promise<boolean> {
  const ip = request.headers.get("cf-connecting-ip")?.trim() || "unknown";
  for (const [bucket, limit] of [["register:ip:" + await sha256(ip), 5], ["register:all", 500]] as const) {
    const { data, error } = await db.rpc("ocade_app_rate", { p_bucket: bucket, p_limit: limit });
    if (error) throw error;
    if (data !== true) return true;
  }
  return false;
}

/** Retries a whole pass over models and keys, because Gemini overload (429/503) is usually seconds long. */
async function gemini(body: Record<string, unknown>): Promise<Record<string, unknown>> {
  let last = "";
  for (const wait of [0, 3000, 8000]) {
    await new Promise((resolve) => setTimeout(resolve, wait));
    const result = await geminiPass(body);
    if (typeof result !== "string") return result;
    last = result;
  }
  throw new Error(last);
}

/** Tries each model, and each configured key in turn: 401/403/429/5xx move to the next key, 404 to the next model. */
async function geminiPass(body: Record<string, unknown>): Promise<Record<string, unknown> | string> {
  let last = "no provider key configured";
  for (const model of MODELS) {
    for (const key of KEYS) {
      const response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
        { method: "POST", headers: { "Content-Type": "application/json", "x-goog-api-key": key }, body: JSON.stringify(body) },
      );
      if (response.ok) {
        const result = await response.json();
        // deno-lint-ignore no-explicit-any
        if ((result as any).candidates?.[0]?.content?.parts?.length) return result;
        // deno-lint-ignore no-explicit-any
        last = `empty reply ${(result as any).candidates?.[0]?.finishReason ?? "none"}`;
        console.log("ocade-app.provider", model, last);
        break;
      }
      last = `provider ${response.status}`;
      console.log("ocade-app.provider", model, `key${KEYS.indexOf(key) + 1}`, response.status);
      await response.body?.cancel();
      if (response.status === 404) break;
      // A refused, exhausted or failing key moves to the next one; a malformed request will not improve.
      if (![401, 403, 429].includes(response.status) && response.status < 500) throw new Error(last);
    }
  }
  return last;
}

function validContents(value: unknown): value is unknown[] {
  return Array.isArray(value) && value.length > 0 && value.length <= 80 && JSON.stringify(value).length < 400_000;
}

async function chat(request: Request, origin: string, body: Record<string, unknown>) {
  const userId = await userFrom(request);
  if (!userId) return reply(401, { error: "sign_in_required" }, origin);
  const messages = body.messages;
  if (!Array.isArray(messages) || messages.length === 0 || messages.length > 60) return reply(400, { error: "bad_request" }, origin);
  const contents = messages.map((m) => ({
    role: m?.role === "assistant" ? "model" : "user",
    parts: [{ text: String(m?.text ?? "").slice(0, 20_000) }],
  }));
  const refusal = await admit(userId, true, origin);
  if (refusal) return refusal;
  const result = await gemini({
    system_instruction: { parts: [{ text: "You are OCADE, a precise and helpful assistant by CARCC." }] },
    contents, generationConfig: { maxOutputTokens: 4096 },
  });
  // deno-lint-ignore no-explicit-any
  const parts = (result as any).candidates?.[0]?.content?.parts ?? [];
  return reply(200, { text: parts.map((p: { text?: string }) => p.text ?? "").join("") }, origin);
}

/**
 * Supabase's sign-up email has no one-time code, so a new address is created confirmed first;
 * the sign-in email that follows carries the code. Holding the code is still the only way in.
 */
async function register(request: Request, origin: string, body: Record<string, unknown>) {
  const email = String(body.email ?? "").trim().toLowerCase();
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return reply(400, { error: "bad_email" }, origin);
  if (await rateLimited(request)) return reply(429, { error: "rate_limited" }, origin);
  if (!(await db.rpc("ocade_app_user_id", { p_email: email })).data) {
    const { error } = await db.auth.admin.createUser({ email, email_confirm: true });
    if (error && !/already/i.test(error.message)) throw error;
  }
  return reply(200, { ok: true }, origin);
}

async function pair(body: Record<string, unknown>) {
  const code = String(body.code ?? "").trim().toUpperCase();
  const name = String(body.name ?? "Computer").slice(0, 80) || "Computer";
  const platform = String(body.platform ?? "unknown").slice(0, 40) || "unknown";
  if (!/^[A-Z0-9]{8}$/.test(code)) return reply(400, { error: "bad_code" });
  const { data } = await db.from("ocade_app_pairing_codes").delete().eq("code_hash", await sha256(code))
    .gt("expires_at", new Date().toISOString()).select("user_id").maybeSingle();
  if (!data) return reply(404, { error: "code_expired" });
  const token = newToken();
  const { data: device, error } = await db.from("ocade_app_devices")
    .insert({ user_id: data.user_id, name, platform, token_hash: await sha256(token) }).select("id").single();
  if (error) throw error;
  return reply(200, { token, device_id: device.id });
}

// deno-lint-ignore no-explicit-any
type Row = Record<string, any>;

async function stepTask(device: Row, task: Row, body: Record<string, unknown>) {
  if (task.status !== "running") return reply(409, { error: "task_" + task.status });
  if (!validContents(body.contents)) return reply(400, { error: "bad_request" });
  // CI is already bounded by its daily task cap, each task by the companion's step cap.
  const refusal = await admit(device.user_id, false);
  if (refusal) return refusal;
  const phone = PHONES.has(String(device.platform).toLowerCase());
  const result = await gemini({
    system_instruction: { parts: [{ text: phone ? PHONE_SYSTEM : SYSTEM }] }, contents: body.contents, tools: phone ? PHONE_TOOLS : TOOLS,
    tool_config: { function_calling_config: { mode: "ANY" } }, generationConfig: { maxOutputTokens: 8192 },
  });
  // deno-lint-ignore no-explicit-any
  return reply(200, { content: (result as any).candidates?.[0]?.content ?? null });
}

async function reportTask(task: Row, body: Record<string, unknown>) {
  const update: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (body.entry !== undefined) {
    // deno-lint-ignore no-explicit-any
    const e = body.entry as any;
    const entry = { step: Number.isSafeInteger(e?.step) ? e.step : 0, action: String(e?.action ?? "").slice(0, 80),
      ok: e?.ok === true, output: String(e?.output ?? "").slice(0, 2000) };
    update.log = [...(task.log as unknown[]), entry].slice(-200);
  }
  if (["done", "failed"].includes(String(body.status))) {
    if (task.status !== "running") return reply(409, { error: "task_" + task.status });
    update.status = body.status;
    update.result = String(body.result ?? "").slice(0, 8000);
  }
  await db.from("ocade_app_tasks").update(update).eq("id", task.id);
  return reply(200, { status: update.status ?? task.status });
}

async function deviceRoute(request: Request, route: string, body: Record<string, unknown>) {
  const device = await deviceFrom(request);
  if (!device) return reply(401, { error: "device_revoked" });
  if (route === "poll") {
    const { data: task } = await db.from("ocade_app_tasks").select("id,goal").eq("device_id", device.id)
      .eq("status", "queued").order("created_at").limit(1).maybeSingle();
    if (!task) return reply(200, { task: null });
    await db.from("ocade_app_tasks").update({ status: "running", updated_at: new Date().toISOString() })
      .eq("id", task.id).eq("status", "queued");
    return reply(200, { task });
  }
  const taskId = String(body.task_id ?? "");
  const { data: task } = await db.from("ocade_app_tasks").select("id,goal,status,log")
    .eq("id", taskId).eq("device_id", device.id).maybeSingle();
  if (!task) return reply(404, { error: "no_task" });
  if (route === "step") return await stepTask(device, task, body);
  if (route === "status") return reply(200, { status: task.status, log: (task.log as unknown[]).length });
  if (route === "report") return await reportTask(task, body);
  return reply(404, { error: "not_found" });
}

async function fromThisRepo(request: Request): Promise<boolean> {
  try {
    const { payload } = await jwtVerify(bearer(request), github, {
      issuer: "https://token.actions.githubusercontent.com", audience: "ocade-app",
    });
    const workflow = String(payload.workflow_ref ?? "");
    return payload.repository === REPO && CI_EVENTS.has(String(payload.event_name))
      && CI_WORKFLOWS.some((prefix) => workflow.startsWith(prefix));
  } catch {
    return false;
  }
}

/**
 * A browser sign-in for the CI accounts (1 to 12), as a one-time magic-link token: the cloud tests sign in
 * through the real /app page, like a person following an email link.
 */
async function ciSession(request: Request, body: Record<string, unknown>) {
  if (!(await fromThisRepo(request))) return reply(401, { error: "oidc_rejected" });
  // Each parallel runner signs in its own accounts: a new magic link replaces the user's previous one.
  const account = Math.trunc(Number(body.account));
  if (!(account >= 1 && account <= 12)) return reply(400, { error: "bad_request" });
  const email = account === 1 ? CI_EMAIL : `ci-runner-${account}@ocade.in`;
  if (!(await db.rpc("ocade_app_user_id", { p_email: email })).data) {
    const { error } = await db.auth.admin.createUser({ email, email_confirm: true });
    if (error && !/already/i.test(error.message)) throw error;
  }
  const { data, error } = await db.auth.admin.generateLink({ type: "magiclink", email });
  if (error) throw error;
  return reply(200, { token_hash: data.properties.hashed_token });
}

/** GitHub Actions runners of this repository get a quota-limited CI user, device and task. */
async function ci(request: Request, body: Record<string, unknown>) {
  if (!(await fromThisRepo(request))) return reply(401, { error: "oidc_rejected" });
  const goal = String(body.goal ?? "").slice(0, 4000);
  if (!goal) return reply(400, { error: "bad_request" });
  let userId = await findCi();
  if (!userId) {
    const created = await db.auth.admin.createUser({ email: CI_EMAIL, email_confirm: true });
    userId = created.data.user?.id ?? await findCi(); // a parallel runner may have created it first
    if (!userId) throw created.error ?? new Error("ci user");
  }
  const since = new Date(Date.now() - 86_400_000).toISOString();
  const { count } = await db.from("ocade_app_tasks").select("id", { count: "exact", head: true })
    .eq("user_id", userId).gt("created_at", since);
  if ((count ?? 0) >= CI_DAILY_TASKS) return reply(429, { error: "daily_limit" });
  const token = newToken();
  const { data: device, error } = await db.from("ocade_app_devices").insert({
    user_id: userId, name: String(body.name ?? "CI runner").slice(0, 80),
    platform: String(body.platform ?? "ci").slice(0, 40), token_hash: await sha256(token),
  }).select("id").single();
  if (error) throw error;
  const { data: task } = await db.from("ocade_app_tasks").insert({ user_id: userId, device_id: device.id, goal })
    .select("id").single();
  return reply(200, { token, device_id: device.id, task_id: task!.id });
}

Deno.serve(async (request) => {
  const origin = request.headers.get("Origin") ?? "";
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: origin === ORIGIN ? {
      "Access-Control-Allow-Origin": ORIGIN, "Access-Control-Allow-Methods": "POST",
      "Access-Control-Allow-Headers": "authorization, content-type, apikey, x-client-info", "Access-Control-Max-Age": "600",
    } : {} });
  }
  if (request.method !== "POST") return reply(405, { error: "method" }, origin);
  const route = new URL(request.url).pathname.split("/").filter(Boolean).pop() ?? "";
  let body: Record<string, unknown>;
  try {
    const text = await request.text();
    if (text.length > 1_000_000) return reply(413, { error: "too_large" }, origin);
    body = text ? JSON.parse(text) : {};
  } catch {
    return reply(400, { error: "bad_json" }, origin);
  }
  try {
    if (route === "chat") return await chat(request, origin, body);
    if (route === "pair") return await pair(body);
    if (route === "register") return await register(request, origin, body);
    if (route === "ci") return await ci(request, body);
    if (route === "ci-session") return await ciSession(request, body);
    if (["poll", "step", "report", "status"].includes(route)) return await deviceRoute(request, route, body);
    return reply(404, { error: "not_found" }, origin);
  } catch (error) {
    console.log("ocade-app.error", route, error instanceof Error ? error.message.slice(0, 120) : "unknown");
    return reply(502, { error: "unavailable" }, origin);
  }
});

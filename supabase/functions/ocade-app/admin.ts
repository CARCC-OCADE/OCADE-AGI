// The owner dashboard's server side. Every action first asks the database who the caller is
// (public.ocade_my_staff, with the caller's own token), then checks the permission the action needs:
// the same roles and per-person grants the staff system already enforces (primary_owner, backup_owner,
// admin, support, billing, operations, read_only). Anyone but the Primary Owner also needs a second factor
// in this sign-in. Only then does the service role act, and every change lands in ocade_app_audit.
// deno-lint-ignore-file no-explicit-any
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2.120.0";
import { PROVIDERS, type Provider, detect, seal, test } from "./providers.ts";

type Row = Record<string, any>;
type Reply = (status: number, body: unknown) => Response;
type Me = { id: string; role: string; permissions: string[]; strong: boolean };

const OWNERS = new Set(["primary_owner", "backup_owner"]);
const FLAGS = ["online_chat", "offline_chat", "control", "swarm", "web_search", "voice", "attachments", "enhance", "share",
  "byok", "connectors", "canvas", "signups", "maintenance"];

async function whoAmI(request: Request): Promise<Me | null> {
  const auth = request.headers.get("Authorization") ?? "";
  const as = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: auth } }, auth: { persistSession: false, autoRefreshToken: false } });
  const { data: user } = await as.auth.getUser(auth.replace(/^Bearer\s+/i, ""));
  if (!user.user) return null;
  const { data } = await as.rpc("ocade_my_staff");
  const row = (data as Row[] | null)?.[0];
  if (!row) return null;
  return { id: user.user.id, role: row.role, permissions: row.permissions ?? [], strong: row.role === "primary_owner" || row.second_factor === true };
}

const can = (me: Me, permission: string) => me.strong && me.permissions.includes(permission);
const owner = (me: Me) => me.strong && OWNERS.has(me.role);

function days(n: number) {
  const out: string[] = [];
  for (let i = n - 1; i >= 0; i--) out.push(new Date(Date.now() - i * 86_400_000).toISOString().slice(0, 10));
  return out;
}
function perDay(rows: Row[], field: string, n = 30) {
  const counts = new Map(days(n).map((d) => [d, 0]));
  for (const r of rows) {
    const d = String(r[field] ?? "").slice(0, 10);
    if (counts.has(d)) counts.set(d, counts.get(d)! + (Number(r.n) || 1));
  }
  return [...counts].map(([day, count]) => ({ day, count }));
}

async function allUsers(db: SupabaseClient) {
  const users: Row[] = [];
  for (let page = 1; page <= 20; page++) {
    const { data, error } = await db.auth.admin.listUsers({ page, perPage: 500 });
    if (error) throw error;
    users.push(...data.users);
    if (data.users.length < 500) break;
  }
  return users;
}

async function settings(db: SupabaseClient, key: string) {
  return ((await db.from("ocade_app_settings").select("value").eq("key", key).maybeSingle()).data?.value ?? {}) as Row;
}

/** A date from the dashboard as an ISO timestamp, or null for none or nonsense. */
const when = (v: unknown) => {
  const d = v ? new Date(String(v)) : null;
  return d && !isNaN(+d) ? d.toISOString() : null;
};

type Action = { need: (me: Me) => boolean; run: (db: SupabaseClient, me: Me, body: Row) => Promise<unknown> };

const ACTIONS: Record<string, Action> = {
  whoami: { need: () => true, run: async (_db, me) => ({ role: me.role, permissions: me.permissions, strong: me.strong, owner: OWNERS.has(me.role) }) },

  overview: {
    need: (me) => can(me, "customers.read"),
    run: async (db) => {
      const since = new Date(Date.now() - 30 * 86_400_000).toISOString();
      const [users, tasks, meter, usage, payments, accounts, devices] = await Promise.all([
        allUsers(db),
        db.from("ocade_app_tasks").select("created_at,status").gt("created_at", since).limit(20000),
        db.from("ocade_app_meter").select("window_start,used,kind").gt("window_start", since).limit(20000),
        db.from("ocade_app_usage").select("day,calls,user_id").gt("day", since.slice(0, 10)).limit(20000),
        db.from("ocade_app_payments").select("amount_cents,status,created_at,currency").limit(20000),
        db.from("ocade_app_accounts").select("plan,plan_until,banned").limit(20000),
        db.from("ocade_app_devices").select("id", { count: "exact", head: true }).is("revoked_at", null),
      ]);
      const paid = (payments.data ?? []).filter((p) => p.status === "paid");
      const now = Date.now();
      return {
        totals: {
          users: users.length,
          new7: users.filter((u) => now - Date.parse(u.created_at) < 7 * 86_400_000).length,
          active7: new Set((usage.data ?? []).filter((u) => now - Date.parse(u.day) < 7 * 86_400_000).map((u) => u.user_id)).size,
          pro: (accounts.data ?? []).filter((a) => a.plan === "pro" && (!a.plan_until || Date.parse(a.plan_until) > now)).length,
          banned: (accounts.data ?? []).filter((a) => a.banned).length,
          devices: devices.count ?? 0,
          revenue_cents: paid.reduce((s, p) => s + p.amount_cents, 0),
          refunded_cents: (payments.data ?? []).filter((p) => p.status === "refunded").reduce((s, p) => s + p.amount_cents, 0),
          tasks30: (tasks.data ?? []).length,
          failed30: (tasks.data ?? []).filter((t) => t.status === "failed").length,
        },
        series: {
          signups: perDay(users, "created_at"),
          active: perDay([...new Map((usage.data ?? []).map((u) => [u.day + u.user_id, { day: u.day }])).values()], "day"),
          messages: perDay((meter.data ?? []).filter((m) => m.kind === "chat").map((m) => ({ window_start: m.window_start, n: m.used })), "window_start"),
          tasks: perDay(tasks.data ?? [], "created_at"),
          revenue: perDay(paid.map((p) => ({ created_at: p.created_at, n: p.amount_cents / 100 })), "created_at"),
        },
      };
    },
  },

  users: {
    need: (me) => can(me, "customers.read"),
    run: async (db) => {
      const [users, accounts, staff, devices, meter] = await Promise.all([
        allUsers(db),
        db.from("ocade_app_accounts").select("*").limit(20000),
        db.from("ocade_staff").select("user_id,role").limit(1000),
        db.from("ocade_app_devices").select("user_id").is("revoked_at", null).limit(20000),
        db.from("ocade_app_meter").select("user_id,kind,used").eq("window_start", (await db.rpc("ocade_app_window")).data).limit(20000),
      ]);
      const acc = new Map((accounts.data ?? []).map((a) => [a.user_id, a]));
      const roles = new Map((staff.data ?? []).map((s) => [s.user_id, s.role]));
      const devs = new Map<string, number>();
      for (const d of devices.data ?? []) devs.set(d.user_id, (devs.get(d.user_id) ?? 0) + 1);
      const used = new Map<string, Row>();
      for (const m of meter.data ?? []) used.set(m.user_id, { ...used.get(m.user_id), [m.kind]: m.used });
      return users.map((u) => {
        const a = acc.get(u.id) ?? {};
        return {
          id: u.id, email: u.email, created_at: u.created_at, last_sign_in_at: u.last_sign_in_at,
          confirmed: Boolean(u.email_confirmed_at), provider: u.app_metadata?.provider ?? "email",
          plan: a.plan ?? "free", plan_until: a.plan_until ?? null, extra_chat: a.extra_chat ?? 0, extra_tasks: a.extra_tasks ?? 0,
          banned: a.banned ?? false, terms_at: a.terms_at ?? null, role: roles.get(u.id) ?? null, devices: devs.get(u.id) ?? 0,
          used_chat: used.get(u.id)?.chat ?? 0, used_task: used.get(u.id)?.task ?? 0,
        };
      }).sort((x, y) => Date.parse(y.created_at) - Date.parse(x.created_at));
    },
  },

  "user-set": {
    need: (me) => can(me, "usage.manage") || can(me, "grants.manage"),
    run: async (db, me, body) => {
      const id = String(body.id ?? "");
      const patch: Row = { user_id: id };
      if (body.plan !== undefined) {
        if (!["free", "pro"].includes(body.plan)) throw new Error("bad_plan");
        patch.plan = body.plan;
        patch.plan_until = body.plan_until ? new Date(body.plan_until).toISOString() : null;
      }
      for (const k of ["extra_chat", "extra_tasks"]) {
        if (body[k] !== undefined) patch[k] = Math.max(0, Math.min(100000, Math.trunc(Number(body[k]) || 0)));
      }
      if (body.banned !== undefined) {
        if (!can(me, "accounts.manage")) throw new Error("forbidden");
        patch.banned = body.banned === true;
      }
      const { error } = await db.from("ocade_app_accounts").upsert(patch, { onConflict: "user_id" });
      if (error) throw error;
      return { ok: true, audit: { target: id, action: "user_set", detail: patch } };
    },
  },

  "user-reset-usage": {
    need: (me) => can(me, "usage.manage"),
    run: async (db, _me, body) => {
      const id = String(body.id ?? "");
      await db.from("ocade_app_meter").delete().eq("user_id", id).eq("window_start", (await db.rpc("ocade_app_window")).data);
      return { ok: true, audit: { target: id, action: "usage_reset" } };
    },
  },

  "user-delete": {
    need: (me) => can(me, "accounts.delete") || owner(me),
    run: async (db, me, body) => {
      const id = String(body.id ?? "");
      if (id === me.id) throw new Error("not_yourself");
      const { data: staff } = await db.from("ocade_staff").select("role").eq("user_id", id).maybeSingle();
      if (staff) throw new Error("remove_staff_role_first");
      const { error } = await db.auth.admin.deleteUser(id);
      if (error) throw error;
      return { ok: true, audit: { target: id, action: "user_delete", detail: { email: body.email ?? null } } };
    },
  },

  staff: {
    need: (me) => can(me, "staff.manage") || can(me, "customers.read"),
    run: async (db) => {
      const [{ data: staff }, users, { data: invites }] = await Promise.all([
        db.from("ocade_staff").select("user_id,role,granted,denied,created_at"),
        allUsers(db),
        db.from("ocade_staff_invites").select("*").is("accepted_at", null).is("withdrawn_at", null),
      ]);
      const email = new Map(users.map((u) => [u.id, u.email]));
      return { staff: (staff ?? []).map((s) => ({ ...s, email: email.get(s.user_id) })), invites: invites ?? [] };
    },
  },

  "flags-set": {
    need: owner,
    run: async (db, me, body) => {
      const current = await settings(db, "flags");
      const next: Row = { ...current };
      for (const k of FLAGS) if (typeof body.flags?.[k] === "boolean") next[k] = body.flags[k];
      await db.from("ocade_app_settings").upsert({ key: "flags", value: next, updated_at: new Date().toISOString(), updated_by: me.id });
      return { ok: true, flags: next, audit: { action: "flags_set", detail: body.flags } };
    },
  },

  "limits-set": {
    need: owner,
    run: async (db, me, body) => {
      const n = (v: unknown, max: number) => Math.max(0, Math.min(max, Math.trunc(Number(v) || 0)));
      const value = {
        window_minutes: Math.max(10, n(body.window_minutes, 60 * 24 * 7)),
        free: { chat: n(body.free?.chat, 100000), task: n(body.free?.task, 100000) },
        pro: { chat: n(body.pro?.chat, 100000), task: n(body.pro?.task, 100000) },
      };
      await db.from("ocade_app_settings").upsert({ key: "limits", value, updated_at: new Date().toISOString(), updated_by: me.id });
      return { ok: true, limits: value, audit: { action: "limits_set", detail: value } };
    },
  },

  "models-set": {
    need: owner,
    run: async (db, me, body) => {
      const clean = (s: unknown) => String(s ?? "").trim().replace(/[^\w.:/-]/g, "").slice(0, 120);
      const choices = (Array.isArray(body.choices) ? body.choices : []).slice(0, 12)
        .map((c: Row) => ({ id: clean(c.id).toLowerCase(), label: String(c.label ?? "").slice(0, 40), model: clean(c.model) }))
        .filter((c: Row) => c.id && c.label && c.model);
      const value = { default: clean(body.default) || "gemini-3.5-flash-lite", choices };
      await db.from("ocade_app_settings").upsert({ key: "models", value, updated_at: new Date().toISOString(), updated_by: me.id });
      return { ok: true, models: value, audit: { action: "models_set", detail: value } };
    },
  },

  keys: {
    need: owner,
    run: async (db) => {
      const { data } = await db.from("ocade_app_keys").select("id,provider,base_url,model,label,last_four,enabled,status,checked_at,created_at,expires_at")
        .is("owner", null).order("created_at");
      const env = Object.keys(Deno.env.toObject()).filter((n) => /_(API_)?KEY(_[A-Z0-9]+)?$/.test(n) && !/SUPABASE|SERVICE|ANON|RESEND|OCADE_KEY/.test(n));
      return { keys: data ?? [], env };
    },
  },

  "key-test": {
    need: owner,
    run: async (_db, _me, body) => {
      const secret = String(body.key ?? "").trim();
      const provider = (PROVIDERS.includes(body.provider) ? body.provider : detect(secret)) as Provider | null;
      if (!secret || !provider) return { ok: false, message: "Choose the provider for this key." };
      return { provider, ...(await test(provider, secret, body.base_url)) };
    },
  },

  "key-add": {
    need: owner,
    run: async (db, _me, body) => {
      const secret = String(body.key ?? "").trim();
      const provider = (PROVIDERS.includes(body.provider) ? body.provider : detect(secret)) as Provider | null;
      if (!secret || secret.length > 400 || !provider) throw new Error("bad_key");
      const base = provider === "custom" ? String(body.base_url ?? "").replace(/\/+$/, "") : null;
      const check = await test(provider, secret, base ?? undefined);
      if (!check.ok) return { ok: false, message: check.message };
      const { data, error } = await db.from("ocade_app_keys").insert({
        owner: null, provider, base_url: base, model: String(body.model ?? "").slice(0, 120) || null, label: String(body.label ?? "").slice(0, 60) || null,
        secret: await seal(secret), last_four: secret.slice(-4), status: check.message, checked_at: new Date().toISOString(),
        expires_at: when(body.expires_at),
      }).select("id").single();
      if (error) throw error;
      return { ok: true, id: data.id, models: check.models, audit: { action: "key_add", detail: { provider, last_four: secret.slice(-4) } } };
    },
  },

  "key-update": {
    need: owner,
    run: async (db, _me, body) => {
      const patch: Row = {};
      if (typeof body.enabled === "boolean") patch.enabled = body.enabled;
      if (body.model !== undefined) patch.model = String(body.model).slice(0, 120) || null;
      if (body.expires_at !== undefined) patch.expires_at = when(body.expires_at);
      if (body.remove === true) await db.from("ocade_app_keys").delete().eq("id", body.id).is("owner", null);
      else await db.from("ocade_app_keys").update(patch).eq("id", body.id).is("owner", null);
      return { ok: true, audit: { action: body.remove ? "key_remove" : "key_update", detail: { id: body.id, ...patch } } };
    },
  },

  notices: {
    need: (me) => can(me, "customers.read"),
    run: async (db) => (await db.from("ocade_app_notices").select("*").order("created_at", { ascending: false }).limit(50)).data ?? [],
  },

  "notice-add": {
    need: (me) => can(me, "execution.manage") || owner(me),
    run: async (db, me, body) => {
      const hours = Math.max(0, Math.min(24 * 90, Number(body.hours) || 0));
      const row = { title: String(body.title ?? "").trim().slice(0, 120), body: String(body.body ?? "").trim().slice(0, 2000),
        level: ["info", "update", "warning"].includes(body.level) ? body.level : "info", created_by: me.id,
        expires_at: hours ? new Date(Date.now() + hours * 3_600_000).toISOString() : null };
      if (!row.title) throw new Error("title_required");
      const { error } = await db.from("ocade_app_notices").insert(row);
      if (error) throw error;
      return { ok: true, audit: { action: "notice_add", detail: { title: row.title } } };
    },
  },

  "notice-remove": {
    need: (me) => can(me, "execution.manage") || owner(me),
    run: async (db, _me, body) => {
      await db.from("ocade_app_notices").delete().eq("id", body.id);
      return { ok: true, audit: { action: "notice_remove", detail: { id: body.id } } };
    },
  },

  payments: {
    need: (me) => can(me, "usage.read") || can(me, "grants.manage"),
    run: async (db) => ({
      payments: (await db.from("ocade_app_payments").select("*").order("created_at", { ascending: false }).limit(500)).data ?? [],
      provider: Deno.env.get("STRIPE_SECRET_KEY") ? "stripe" : null,
    }),
  },

  "payment-add": {
    need: (me) => can(me, "grants.manage"),
    run: async (db, me, body) => {
      const users = await allUsers(db);
      const email = String(body.email ?? "").trim().toLowerCase();
      const user = users.find((u) => (u.email ?? "").toLowerCase() === email);
      const row = { user_id: user?.id ?? null, email, amount_cents: Math.max(0, Math.round(Number(body.amount) * 100) || 0),
        currency: /^[A-Z]{3}$/.test(body.currency) ? body.currency : "USD", plan: body.plan === "pro" ? "pro" : null,
        provider: "manual", provider_ref: String(body.ref ?? "").slice(0, 120) || null, note: String(body.note ?? "").slice(0, 500) || null, created_by: me.id };
      const { error } = await db.from("ocade_app_payments").insert(row);
      if (error) throw error;
      if (row.plan === "pro" && user) {
        const until = new Date(Date.now() + Math.max(1, Number(body.days) || 7) * 86_400_000).toISOString();
        await db.from("ocade_app_accounts").upsert({ user_id: user.id, plan: "pro", plan_until: until }, { onConflict: "user_id" });
      }
      return { ok: true, audit: { target: user?.id, action: "payment_add", detail: { amount_cents: row.amount_cents, currency: row.currency } } };
    },
  },

  "payment-refund": {
    need: (me) => can(me, "grants.manage"),
    run: async (db, _me, body) => {
      const { data: p } = await db.from("ocade_app_payments").select("*").eq("id", body.id).maybeSingle();
      if (!p || p.status !== "paid") throw new Error("not_refundable");
      // A manual payment is refunded outside OCADE; this records it and ends the plan it bought.
      await db.from("ocade_app_payments").update({ status: "refunded", refunded_at: new Date().toISOString() }).eq("id", p.id);
      if (body.end_plan !== false && p.user_id) await db.from("ocade_app_accounts").update({ plan: "free", plan_until: null }).eq("user_id", p.user_id);
      return { ok: true, audit: { target: p.user_id, action: "payment_refund", detail: { id: p.id, amount_cents: p.amount_cents } } };
    },
  },

  audit: {
    need: (me) => can(me, "audit.read"),
    run: async (db) => {
      const [{ data: ours }, { data: staff }, users] = await Promise.all([
        db.from("ocade_app_audit").select("*").order("id", { ascending: false }).limit(300),
        db.from("ocade_admin_actions").select("actor,target_user,action,reason,created_at").order("created_at", { ascending: false }).limit(200),
        allUsers(db),
      ]);
      const email = new Map(users.map((u) => [u.id, u.email]));
      return [...(ours ?? []).map((a) => ({ at: a.created_at, actor: email.get(a.actor), target: email.get(a.target), action: a.action, detail: a.detail })),
        ...(staff ?? []).map((a) => ({ at: a.created_at, actor: email.get(a.actor), target: email.get(a.target_user), action: a.action, detail: { reason: a.reason } }))]
        .sort((x, y) => Date.parse(y.at) - Date.parse(x.at));
    },
  },
};

export async function admin(request: Request, db: SupabaseClient, body: Row, reply: Reply): Promise<Response> {
  const me = await whoAmI(request);
  if (!me) return reply(404, { error: "not_found" }); // the dashboard does not exist for anyone else
  const action = ACTIONS[String(body.action ?? "")];
  if (!action) return reply(400, { error: "unknown_action" });
  if (!action.need(me)) return reply(403, { error: me.strong ? "forbidden" : "second_factor_required" });
  try {
    const result = await action.run(db, me, body) as Row;
    if (result && typeof result === "object" && "audit" in result) {
      const { audit, ...rest } = result;
      await db.from("ocade_app_audit").insert({ actor: me.id, target: audit.target ?? null, action: audit.action, detail: audit.detail ?? {} });
      return reply(200, rest);
    }
    return reply(200, result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "failed";
    console.log("ocade-app.admin", body.action, message.slice(0, 120));
    return reply(400, { error: /^[a-z_]+$/.test(message) ? message : "failed" });
  }
}

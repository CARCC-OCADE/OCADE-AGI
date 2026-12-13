/**
 * Pinned Gemini model, controlled on the server rather than selected by a client.
 * The previous 3.1 Flash Lite returned UNAVAILABLE in real production-key tests.
 * The owner authorized restoring service; 3.5 Flash Lite was verified against
 * Google's catalog and real generation with token usage on 7 December 2026.
 * Change this pin with compatibility tests and deployment evidence.
 *
 * Capabilities re-checked on 13 December 2026 against Google's model page
 * (https://aistudio.google.com/docs/models/gemini-3.5-flash-lite, which
 * ai.google.dev/gemini-api/docs/models/gemini-3.5-flash-lite redirects to):
 * model code "gemini-3.5-flash-lite"; inputs "Text, Image, Video, Audio, and
 * PDF"; "Function calling" and "Structured outputs" supported; latest update
 * "July 2026". A live generation with a company key was not repeated here
 * (owner key required), so that check remains owner-blocked.
 *
 * `priority` orders candidates (lower first); `dailyRequestQuota` is advisory
 * for the caller's usage ledger; `keySlot` names which company key serves the
 * model. Null quota means no ceiling is claimed.
 */
export const ONLINE_MODEL_CATALOG = [
  {
    id: "gemini-3.5-flash-lite",
    status: "stable",
    provider: "google",
    checkedAt: "2026-12-07",
    capabilities: { vision: true, tools: true },
    priority: 0,
    dailyRequestQuota: null,
    keySlot: "primary",
    enabled: true,
  },
] as const;

/** Any model code a resolved catalogue routes; the pin is the fallback, not the only member. */
export type OnlineModelId = string;
export const DEFAULT_ONLINE_MODEL: OnlineModelId = "gemini-3.5-flash-lite";

/**
 * The gate every routed model passes: its code must be in the catalogue that
 * was resolved for this request (the registry, or the pin when there is none).
 */
export function isAllowedOnlineModel(
  value: string,
  models: readonly { readonly id: string }[] = ONLINE_MODEL_CATALOG,
): boolean {
  return models.some((model) => model.id === value);
}

/** Key-local failures may fail over; project quota must never rotate keys. */
export const PROVIDER_KEY_SLOTS = ["primary", "secondary", "tertiary"] as const;
export type ProviderKeySlot = (typeof PROVIDER_KEY_SLOTS)[number];
export const PROVIDER_KEY_ENVIRONMENT: Record<ProviderKeySlot, string> = {
  primary: "GEMINI_API_KEY_PRIMARY",
  secondary: "GEMINI_API_KEY_SECONDARY",
  tertiary: "GEMINI_API_KEY_TERTIARY",
};

/*
 * DATA-DRIVEN REGISTRY (owner config, read at request time, no redeploy).
 *
 * A registry document is plain JSON that the owner stores where the function can
 * read it at request time (the loader is injected; see `resolveOnlineModels`).
 * It can add or disable models and set their priority, capabilities, daily quota
 * and key slot. It can NOT carry a key value, an endpoint or an environment-variable
 * name: a key is referenced only by one of PROVIDER_KEY_SLOTS, and the slot-to-name
 * mapping stays in PROVIDER_KEY_ENVIRONMENT, so the three-name policy holds.
 *
 * Validation errors name a field path and a rule. They never echo a submitted value,
 * because a registry that was pasted in the wrong place must not leak what it held.
 */
export const ONLINE_MODEL_REGISTRY_VERSION = 1;
const MAX_REGISTRY_MODELS = 32;
const MAX_PRIORITY = 1000;
const MAX_DAILY_QUOTA = 100_000_000;
const ROUTABLE_STATUSES = ["stable", "preview"] as const;

const ENTRY_FIELDS: readonly string[] = [
  "id", "provider", "status", "checkedAt", "capabilities", "priority", "dailyRequestQuota", "keySlot", "enabled",
];

const CAPABILITY_FIELDS: readonly string[] = ["vision", "tools"];
const ID_PATTERN = /^[a-z0-9][a-z0-9._-]{1,99}$/;
const PROVIDER_PATTERN = /^[a-z][a-z0-9-]{1,39}$/;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
/** Shapes of real credentials. A string matching one is refused outright, whatever field it sits in. */
const CREDENTIAL_SHAPES = [/AIza[0-9A-Za-z_-]{20,}/, /sk-[A-Za-z0-9_-]{16,}/, /-----BEGIN /, /\bsb_secret_/];

export interface OnlineModelCapabilities {
  readonly vision: boolean;
  readonly tools: boolean;
}

export interface OnlineModelRecord {
  readonly id: string;
  readonly provider: string;
  readonly status: "stable" | "preview" | "deprecated";
  readonly checkedAt: string;
  readonly capabilities: OnlineModelCapabilities;
  readonly priority: number;
  readonly dailyRequestQuota: number | null;
  readonly keySlot: ProviderKeySlot;
  readonly enabled: boolean;
}

export type OnlineModelRegistryResult =
  | { readonly ok: true; readonly models: readonly OnlineModelRecord[] }
  | { readonly ok: false; readonly errors: readonly string[] };

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function looksLikeCredential(value: string): boolean {
  return CREDENTIAL_SHAPES.some((shape) => shape.test(value));
}

function checkCapabilities(value: unknown, at: string, errors: string[]): OnlineModelCapabilities | null {
  if (!isPlainObject(value) || Object.keys(value).some((key) => !CAPABILITY_FIELDS.includes(key))) {
    errors.push(`${at}.capabilities: must be an object with only vision and tools`);

    return null;
  }

  if (typeof value.vision !== "boolean" || typeof value.tools !== "boolean") {
    errors.push(`${at}.capabilities: vision and tools must be booleans`);

    return null;
  }

  return { vision: value.vision, tools: value.tools };
}

function checkEntryScalars(entry: Record<string, unknown>, at: string, errors: string[]): boolean {
  let valid = true;

  const fail = (message: string) => { errors.push(`${at}: ${message}`); valid = false; };

  if (typeof entry.id !== "string" || !ID_PATTERN.test(entry.id) || looksLikeCredential(entry.id)) {
    fail("id must be a lowercase model code");
  }

  if (typeof entry.provider !== "string" || !PROVIDER_PATTERN.test(entry.provider) || looksLikeCredential(entry.provider)) {
    fail("provider must be a lowercase provider name");
  }

  if (!ROUTABLE_STATUSES.some((status) => status === entry.status)) {
    fail("status must be stable or preview");
  }

  if (typeof entry.checkedAt !== "string" || !DATE_PATTERN.test(entry.checkedAt)) {
    fail("checkedAt must be a YYYY-MM-DD date");
  }

  if (!Number.isInteger(entry.priority) || (entry.priority as number) < 0 || (entry.priority as number) > MAX_PRIORITY) {
    fail(`priority must be an integer from 0 to ${MAX_PRIORITY}`);
  }

  const quota = entry.dailyRequestQuota;

  if (quota !== null && (!Number.isInteger(quota) || (quota as number) < 1 || (quota as number) > MAX_DAILY_QUOTA)) {
    fail(`dailyRequestQuota must be null or an integer from 1 to ${MAX_DAILY_QUOTA}`);
  }

  if (!PROVIDER_KEY_SLOTS.some((slot) => slot === entry.keySlot)) {
    fail("keySlot must be primary, secondary or tertiary");
  }

  if (typeof entry.enabled !== "boolean") {
    fail("enabled must be a boolean");
  }

  return valid;
}

function checkEntry(raw: unknown, index: number, errors: string[]): OnlineModelRecord | null {
  const at = `models[${index}]`;

  if (!isPlainObject(raw)) {
    errors.push(`${at}: must be an object`);

    return null;
  }

  // Unknown field NAMES are not echoed: a field name can be a pasted credential too.
  if (Object.keys(raw).some((key) => !ENTRY_FIELDS.includes(key))) {
    errors.push(`${at}: contains a field that is not part of the registry schema`);

    return null;
  }

  const scalarsValid = checkEntryScalars(raw, at, errors);
  const capabilities = checkCapabilities(raw.capabilities, at, errors);

  if (!scalarsValid || capabilities === null) {return null;}

  return {
    id: raw.id as string,
    provider: raw.provider as string,
    status: raw.status as "stable" | "preview",
    checkedAt: raw.checkedAt as string,
    capabilities,
    priority: raw.priority as number,
    dailyRequestQuota: raw.dailyRequestQuota as number | null,
    keySlot: raw.keySlot as ProviderKeySlot,
    enabled: raw.enabled as boolean,
  };
}

/** Parses and validates a registry document. Pure: no I/O, no environment reads. */
export function parseOnlineModelRegistry(raw: unknown): OnlineModelRegistryResult {
  if (!isPlainObject(raw) || raw.version !== ONLINE_MODEL_REGISTRY_VERSION || !Array.isArray(raw.models)) {
    return { ok: false, errors: [`document must be an object with version ${ONLINE_MODEL_REGISTRY_VERSION} and a models array`] };
  }

  if (raw.models.length === 0 || raw.models.length > MAX_REGISTRY_MODELS) {
    return { ok: false, errors: [`models must hold from 1 to ${MAX_REGISTRY_MODELS} entries`] };
  }

  const errors: string[] = [];
  const models = raw.models.map((entry, index) => checkEntry(entry, index, errors));
  const seen = new Set<string>();
  models.forEach((model) => {
    if (model === null) {return;}

    if (seen.has(model.id)) {errors.push(`models: duplicate id ${model.id}`);}
    seen.add(model.id);
  });

  if (errors.length > 0) {return { ok: false, errors };}

  return { ok: true, models: models as OnlineModelRecord[] };
}

export interface ResolvedOnlineModels {
  readonly models: readonly OnlineModelRecord[];
  readonly source: "registry" | "pinned";
  /** Count-free, value-free reasons a supplied registry was not used. Safe to log. */
  readonly errors: readonly string[];
}

/**
 * The pinned catalog unless a VALID registry is supplied. An absent or invalid
 * registry falls back to the pin, so a bad document can never take the product
 * offline or change what a request is served by.
 */
export function resolveOnlineModels(raw: unknown): ResolvedOnlineModels {
  const pinned: readonly OnlineModelRecord[] = ONLINE_MODEL_CATALOG;

  if (raw === undefined || raw === null) {return { models: pinned, source: "pinned", errors: [] };}
  const parsed = parseOnlineModelRegistry(raw);

  if (!parsed.ok) {return { models: pinned, source: "pinned", errors: parsed.errors };}

  return { models: parsed.models, source: "registry", errors: [] };
}

export interface OnlineModelNeed {
  readonly vision?: boolean;
  readonly tools?: boolean;
}

/**
 * Routable candidates for one request, best first: enabled, not deprecated, with
 * every capability the request needs, and not on a provider whose project quota
 * is exhausted. Ties break on id so the order is deterministic.
 *
 * Quota is per PROVIDER (a project), so a quota-exhausted provider drops all of its
 * models at once. Nothing here rotates a key within a provider: key-slot failover is
 * for key-local failures only, and it belongs to the caller.
 */
export function orderOnlineCandidates(
  models: readonly OnlineModelRecord[],
  need: OnlineModelNeed,
  exhaustedProviders: ReadonlySet<string> = new Set(),
): readonly OnlineModelRecord[] {
  const routable = models.filter((model) =>
    model.enabled &&
    model.status !== "deprecated" &&
    (!need.vision || model.capabilities.vision) &&
    (!need.tools || model.capabilities.tools) &&
    !exhaustedProviders.has(model.provider),
  );

  return [...routable].sort((a, b) => a.priority - b.priority || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/**
 * Providers whose project quota is spent today. A quota is per PROVIDER, so the
 * count is compared against the smallest quota any of its models declares.
 * `counts` is the per-provider call count for the current UTC day.
 */
export function exhaustedProviders(
  models: readonly OnlineModelRecord[],
  counts: Readonly<Record<string, number>>,
): ReadonlySet<string> {
  const limits = new Map<string, number>();

  for (const model of models) {
    if (model.dailyRequestQuota === null) {continue;}
    const current = limits.get(model.provider);

    limits.set(model.provider, current === undefined ? model.dailyRequestQuota : Math.min(current, model.dailyRequestQuota));
  }

  return new Set([...limits].filter(([provider, limit]) => (counts[provider] ?? 0) >= limit).map(([provider]) => provider));
}

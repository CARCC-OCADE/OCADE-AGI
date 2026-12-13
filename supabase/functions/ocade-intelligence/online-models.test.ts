import { assert, deepEqual, equal } from "../_testing/assert.ts";

import {
  DEFAULT_ONLINE_MODEL,
  exhaustedProviders,
  isAllowedOnlineModel,
  ONLINE_MODEL_CATALOG,
  ONLINE_MODEL_REGISTRY_VERSION,
  orderOnlineCandidates,
  resolveOnlineModels,
} from "./online-models.ts";

function entry(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: "gemini-test-flash",
    provider: "google",
    status: "stable",
    checkedAt: "2026-12-13",
    capabilities: { vision: true, tools: true },
    priority: 10,
    dailyRequestQuota: null,
    keySlot: "secondary",
    enabled: true,
    ...overrides,
  };
}

function registry(models: unknown[] = [entry()]): unknown {
  return { version: ONLINE_MODEL_REGISTRY_VERSION, models };
}

Deno.test("the pinned model is the fallback and is allowed by the gate", () => {
  equal(DEFAULT_ONLINE_MODEL, "gemini-3.5-flash-lite");
  assert(isAllowedOnlineModel(DEFAULT_ONLINE_MODEL));
  assert(!isAllowedOnlineModel("gemini-not-pinned"));
});

Deno.test("with no registry the pinned catalog is what routes", () => {
  const resolved = resolveOnlineModels(undefined);

  equal(resolved.source, "pinned");
  deepEqual(resolved.models.map((model) => model.id), [ONLINE_MODEL_CATALOG[0].id]);
});

Deno.test("a valid registry replaces the pin and gates the models it names", () => {
  const resolved = resolveOnlineModels(registry());

  equal(resolved.source, "registry");
  deepEqual(resolved.models.map((model) => model.id), ["gemini-test-flash"]);
  assert(isAllowedOnlineModel("gemini-test-flash", resolved.models));
  assert(!isAllowedOnlineModel("gemini-3.5-flash-lite", resolved.models));
});

Deno.test("an invalid registry keeps the pin and never echoes a credential-shaped value", () => {
  const secret = "AIzaSyFAKEFIXTUREKEY1234567890abcdefgh";
  const resolved = resolveOnlineModels(registry([entry({ id: secret })]));

  equal(resolved.source, "pinned");
  assert(resolved.errors.length > 0);
  assert(!resolved.errors.join("\n").includes(secret));
  equal(resolved.models[0].id, DEFAULT_ONLINE_MODEL);
});

Deno.test("candidates are filtered by need, ordered by priority then id, and drop exhausted providers", () => {
  const { models } = resolveOnlineModels(registry([
    entry({ id: "b-vision", priority: 5 }),
    entry({ id: "a-vision", priority: 5 }),
    entry({ id: "text-only", priority: 1, capabilities: { vision: false, tools: true } }),
    entry({ id: "off", priority: 0, enabled: false }),
    entry({ id: "other", provider: "other-vendor", priority: 9 }),
  ]));

  deepEqual(orderOnlineCandidates(models, { vision: true }).map((model) => model.id), ["a-vision", "b-vision", "other"]);
  deepEqual(orderOnlineCandidates(models, { vision: true }, new Set(["google"])).map((model) => model.id), ["other"]);
});

Deno.test("a provider is exhausted once a model's daily quota is spent by its usage", () => {
  const { models } = resolveOnlineModels(registry([entry({ dailyRequestQuota: 5 }), entry({ id: "other", provider: "other-vendor", dailyRequestQuota: 5 })]));

  deepEqual([...exhaustedProviders(models, { google: 5, "other-vendor": 4 })], ["google"]);
  deepEqual([...exhaustedProviders(models, {})], []);
});

import { assert, deepEqual, equal, match, rejects } from "../_testing/assert.ts";

import { buildHealthRecord } from "./operation-health.ts";

Deno.test("a refusal before any provider call records zero attempts", () => {
  const record = buildHealthRecord({
    component: "edge_function",
    operation: "generation",
    outcome: "refused",
    errorClass: "auth",
    attempts: 0,
  });

  equal(record.attempts, 0);
});

Deno.test("attempts stay a bounded count whatever the caller passes", () => {
  const observe = (attempts: number) =>
    buildHealthRecord({ component: "edge_function", operation: "generation", outcome: "failed", attempts }).attempts;

  equal(observe(500), 99);
  equal(observe(-3), 0);
  equal(observe(2), 2);
});

Deno.test("an unrecognised value is replaced by a fixed class and never copied into the record", () => {
  const record = buildHealthRecord({
    component: "edge_function",
    operation: "generation",
    outcome: "failed",
    errorClass: "user said my password is hunter2" as never,
    durationMs: 12,
    providerSlot: "primary",
    attempts: 1,
  });

  equal(record.errorClass, "internal");
  equal(record.latencyBucket, "under_100ms");
  assert(!JSON.stringify(record).includes("hunter2"));
});

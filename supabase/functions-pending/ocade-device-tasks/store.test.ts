/** Unit tests for the embedded-select normaliser used by createTaskStore.identify. */
import { test } from "node:test";
import assert from "node:assert/strict";

import { embeddedOne } from "./store.ts";

test("embeddedOne unwraps an array result", () => {
  assert.deepEqual(embeddedOne([{ kind: "desktop", revoked_at: null }]), { kind: "desktop", revoked_at: null });
});

test("embeddedOne passes an object through", () => {
  assert.deepEqual(embeddedOne({ kind: "phone", revoked_at: null }), { kind: "phone", revoked_at: null });
});

test("embeddedOne returns null for empty, null and undefined", () => {
  assert.equal(embeddedOne([]), null);
  assert.equal(embeddedOne(null), null);
  assert.equal(embeddedOne(undefined), null);
});

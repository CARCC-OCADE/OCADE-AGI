import { strict as assert } from "node:assert";

import { createWindowLimiter } from "./rate-limit.ts";

Deno.test("a window admits its limit, refuses the next call, and counts keys apart", () => {
  let now = 0;
  const admit = createWindowLimiter({ limit: 2, windowMs: 1_000, now: () => now });

  assert.deepEqual([admit("a"), admit("a"), admit("a")], [true, true, false]);
  assert.equal(admit("b"), true);
});

Deno.test("a window reopens exactly when it has lasted windowMs", () => {
  let now = 0;
  const admit = createWindowLimiter({ limit: 1, windowMs: 1_000, now: () => now });

  assert.equal(admit("a"), true);

  now = 999;
  assert.equal(admit("a"), false);

  now = 1_000;
  assert.equal(admit("a"), true);
});

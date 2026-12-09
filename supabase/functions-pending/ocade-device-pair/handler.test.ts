import { assert, assertEquals, assertFalse } from "jsr:@std/assert@^1.0.0";

import {
  handlePair,
  parseBindOutcome,
  parseOutcome,
  sha256Hex,
  sourceHash,
  type BindInput,
  type BindOutcome,
  type PairOutcome,
  type RedeemInput,
} from "./handler.ts";

const CODE = "123456";
const DEVICE_ID = "9b1d2c3e-4f50-4a6b-8c7d-9e0f1a2b3c4d";
const PAIR_BODY = { code: CODE, device_name: "  Studio Mac  ", platform: "macos" };

function post(body: unknown, headers: Record<string, string> = { "Content-Type": "application/json" }): Request {
  return new Request("https://example.test/functions/v1/ocade-device-pair", {
    method: "POST",
    headers,
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

function recorder(redeemOutcome: PairOutcome | Error, bindOutcome: BindOutcome | Error = { status: "invalid_code" }) {
  const redeemCalls: RedeemInput[] = [];
  const bindCalls: BindInput[] = [];

  return {
    redeemCalls,
    bindCalls,
    deps: {
      async redeem(input: RedeemInput): Promise<PairOutcome> {
        redeemCalls.push(input);
        if (redeemOutcome instanceof Error) {throw redeemOutcome;}

        return redeemOutcome;
      },
      async bind(input: BindInput): Promise<BindOutcome> {
        bindCalls.push(input);
        if (bindOutcome instanceof Error) {throw bindOutcome;}

        return bindOutcome;
      },
    },
  };
}

Deno.test("only POST is accepted", async () => {
  const { redeemCalls, bindCalls, deps } = recorder({ status: "invalid_code" });
  const response = await handlePair(new Request("https://example.test/", { method: "GET" }), deps);

  assertEquals(response.status, 405);
  assertEquals(redeemCalls.length + bindCalls.length, 0);
});

Deno.test("a JSON content type is required", async () => {
  const { redeemCalls, bindCalls, deps } = recorder({ status: "invalid_code" });
  const response = await handlePair(post(PAIR_BODY, { "Content-Type": "text/plain" }), deps);

  assertEquals(response.status, 415);
  assertEquals(redeemCalls.length + bindCalls.length, 0);
});

Deno.test("malformed bodies are refused before any database call, without echoing input", async () => {
  const bad: unknown[] = [
    "not json",
    { code: "12345" },
    { code: "12345a" },
    { code: 123456 },
    { code: CODE, device_name: "Studio" },
    { code: CODE, platform: "macos" },
    { ...PAIR_BODY, platform: "plan9" },
    { ...PAIR_BODY, device_name: "   " },
    { ...PAIR_BODY, device_name: "x".repeat(65) },
    { code: CODE, extra: true },
    ["array"],
  ];

  for (const body of bad) {
    const { redeemCalls, bindCalls, deps } = recorder({ status: "invalid_code" });
    const response = await handlePair(post(body), deps);
    const text = await response.text();

    assertEquals(response.status, 400, JSON.stringify(body));
    assertEquals(redeemCalls.length + bindCalls.length, 0);
    assertEquals(text, '{"error":"invalid_request"}');
  }
});

Deno.test("bodies over 1024 bytes are refused", async () => {
  const { redeemCalls, deps } = recorder({ status: "invalid_code" });
  const response = await handlePair(post({ ...PAIR_BODY, device_name: "a".repeat(2000) }), deps);

  assertEquals(response.status, 413);
  assertEquals(redeemCalls.length, 0);
});

Deno.test("browser bind with {code} returns the device and never a token", async () => {
  const { redeemCalls, bindCalls, deps } = recorder(
    { status: "invalid_code" },
    { status: "bound", deviceId: DEVICE_ID, name: "New device" },
  );
  const response = await handlePair(post({ code: CODE }), deps);
  const text = await response.text();
  const payload = JSON.parse(text);

  assertEquals(response.status, 200);
  assertEquals(payload, { device: { id: DEVICE_ID, name: "New device" } });
  assertFalse(text.includes("token"));
  assertFalse(text.includes(CODE));
  assertEquals(redeemCalls.length, 0);
  assertEquals(bindCalls[0].codeHash, await sha256Hex(CODE));
  assertFalse(JSON.stringify(bindCalls[0]).includes(CODE));
});

Deno.test("browser bind refusals are 401 invalid_code and 429 too_many_attempts", async () => {
  const refused = recorder({ status: "invalid_code" }, { status: "invalid_code" });
  const refusedResponse = await handlePair(post({ code: CODE }), refused.deps);

  assertEquals(refusedResponse.status, 401);
  assertEquals(await refusedResponse.json(), { error: "invalid_code" });

  const throttled = recorder({ status: "invalid_code" }, { status: "too_many_attempts" });
  const throttledResponse = await handlePair(post({ code: CODE }), throttled.deps);

  assertEquals(throttledResponse.status, 429);
  assertEquals(await throttledResponse.json(), { error: "too_many_attempts" });
});

Deno.test("companion redeem returns a device id and a token, and only hashes reach the database", async () => {
  const { redeemCalls, bindCalls, deps } = recorder({ status: "paired", deviceId: DEVICE_ID });
  const response = await handlePair(post(PAIR_BODY), deps);
  const payload = await response.json();

  assertEquals(response.status, 200);
  assertEquals(payload.device_id, DEVICE_ID);
  assert(/^[A-Za-z0-9_-]{43}$/.test(payload.token));
  assertEquals(bindCalls.length, 0);

  const [call] = redeemCalls;
  assertEquals(call.codeHash, await sha256Hex(CODE));
  assertEquals(call.tokenHash, await sha256Hex(payload.token));
  assertEquals(call.deviceName, "Studio Mac");
  assertEquals(call.platform, "macos");
  assertFalse(JSON.stringify(call).includes(CODE));
  assertFalse(JSON.stringify(call).includes(payload.token));
});

Deno.test("each companion pairing gets a fresh token", async () => {
  const { deps } = recorder({ status: "paired", deviceId: DEVICE_ID });
  const first = await (await handlePair(post(PAIR_BODY), deps)).json();
  const second = await (await handlePair(post(PAIR_BODY), deps)).json();

  assert(first.token !== second.token);
});

Deno.test("a refused companion code is 401 invalid_code and never echoes the code", async () => {
  const { deps } = recorder({ status: "invalid_code" });
  const response = await handlePair(post(PAIR_BODY), deps);
  const text = await response.text();

  assertEquals(response.status, 401);
  assertEquals(text, '{"error":"invalid_code"}');
  assertFalse(text.includes(CODE));
});

Deno.test("a throttled companion source is 429 too_many_attempts", async () => {
  const { deps } = recorder({ status: "too_many_attempts" });
  const response = await handlePair(post(PAIR_BODY), deps);

  assertEquals(response.status, 429);
  assertEquals(await response.json(), { error: "too_many_attempts" });
});

Deno.test("database failures are 503 with no detail", async () => {
  const failing = recorder(new Error("relation jarvis_devices exploded"), new Error("bind exploded"));
  const companion = await handlePair(post(PAIR_BODY), failing.deps);
  const browser = await handlePair(post({ code: CODE }), failing.deps);

  for (const response of [companion, browser]) {
    assertEquals(response.status, 503);
    assertEquals(await response.text(), '{"error":"service_unavailable"}');
  }
});

Deno.test("a malformed database answer is an error, not a guess", () => {
  assertEquals(parseOutcome({ status: "invalid_code" }), { status: "invalid_code" });
  assertEquals(parseOutcome({ status: "paired", device_id: DEVICE_ID }).status, "paired");
  assertEquals(parseBindOutcome({ status: "bound", device: { id: DEVICE_ID, name: "New device" } }).status, "bound");

  const badRedeem: unknown[] = [null, "paired", { status: "paired" }, { status: "paired", device_id: "not-a-uuid" }];
  const badBind: unknown[] = [null, { status: "bound" }, { status: "bound", device: { id: "x", name: "y" } }];

  for (const bad of badRedeem) {
    let threw = false;

    try { parseOutcome(bad); } catch { threw = true; }
    assert(threw, JSON.stringify(bad));
  }
  for (const bad of badBind) {
    let threw = false;

    try { parseBindOutcome(bad); } catch { threw = true; }
    assert(threw, JSON.stringify(bad));
  }
});

Deno.test("the source key is hashed and uses the address the trusted proxy appended, the last forwarded entry", async () => {
  const request = new Request("https://example.test/", { headers: { "x-forwarded-for": "203.0.113.9, 10.0.0.1" } });
  const key = await sourceHash(request);

  assertEquals(key, await sha256Hex("pair-source:10.0.0.1"));
  assertFalse(key.includes("10.0.0.1"));
  assertEquals(await sourceHash(new Request("https://example.test/")), await sha256Hex("pair-source:unknown"));
});

Deno.test("rotating a spoofed first forwarded entry does not change the source key", async () => {
  const keys = new Set<string>();

  for (let n = 1; n <= 20; n++) {
    keys.add(await sourceHash(new Request("https://example.test/", {
      headers: { "x-forwarded-for": `198.51.100.${n}, 10.0.0.1` },
    })));
  }
  assertEquals(keys.size, 1);
});

Deno.test("a client-supplied connecting-ip header does not change the source key", async () => {
  const plain = await sourceHash(new Request("https://example.test/", { headers: { "x-forwarded-for": "10.0.0.1" } }));
  const spoofed = await sourceHash(new Request("https://example.test/", {
    headers: { "x-forwarded-for": "10.0.0.1", "cf-connecting-ip": "198.51.100.77" },
  }));

  assertEquals(spoofed, plain);
});

Deno.test("rotating spoofed first entries reaches the database with one source key", async () => {
  const { bindCalls, deps } = recorder({ status: "invalid_code" }, { status: "invalid_code" });

  for (let n = 1; n <= 3; n++) {
    await handlePair(post({ code: CODE }, {
      "Content-Type": "application/json",
      "x-forwarded-for": `198.51.100.${n}, 10.0.0.1`,
    }), deps);
  }
  assertEquals(bindCalls.length, 3);
  assertEquals(new Set(bindCalls.map(call => call.sourceHash)).size, 1);
});

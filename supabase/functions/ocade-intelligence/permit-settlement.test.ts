import { assertEquals } from "jsr:@std/assert@^1.0.0";

import { type SettlementRpc, settleGenerationPermit } from "./permit-settlement.ts";

const INPUT = { userId: "user-1", idempotencyKey: "key-1", costHundredths: 100 };

function rpcReturning(finalize: () => Promise<Response>, release = async () => Response.json(true)) {
  const calls: string[] = [];
  const rpc: SettlementRpc = async (name) => {
    calls.push(name);

    return name === "ocade_finalize_generation_permit" ? finalize() : release();
  };

  return { rpc, calls };
}

function logs() {
  const lines: Record<string, string | number>[] = [];

  return { lines, log: (fields: Record<string, string | number>) => lines.push(fields) };
}

Deno.test("a failed finalize is logged, retried, and reconciled, not silent", async () => {
  const { rpc, calls } = rpcReturning(async () => new Response("upstream detail", { status: 500 }));
  const { lines, log } = logs();

  const outcome = await settleGenerationPermit(INPUT, rpc, log);

  assertEquals(outcome, "released");
  assertEquals(calls, [
    "ocade_finalize_generation_permit",
    "ocade_finalize_generation_permit",
    "ocade_release_generation_permit",
  ]);
  assertEquals(lines.filter((line) => line.outcome === "finalize_rejected").length, 2);
  assertEquals(lines.some((line) => line.outcome === "reconciled_release"), true);
  // The log carries the status and an enumerated outcome, never the upstream body.
  assertEquals(JSON.stringify(lines).includes("upstream detail"), false);
});

Deno.test("a finalize that throws is logged as a transport failure and reconciled", async () => {
  const { rpc } = rpcReturning(async () => {
    throw new Error("socket reset");
  });
  const { lines, log } = logs();

  assertEquals(await settleGenerationPermit(INPUT, rpc, log), "released");
  assertEquals(lines.some((line) => line.outcome === "finalize_transport_failed"), true);
});

Deno.test("a confirmed charge is logged as settled, with no release", async () => {
  const { rpc, calls } = rpcReturning(async () => Response.json([{ charged_hundredths: 100, outcome: "succeeded" }]));
  const { lines, log } = logs();

  assertEquals(await settleGenerationPermit(INPUT, rpc, log), "settled");
  assertEquals(calls, ["ocade_finalize_generation_permit"]);
  assertEquals(lines, [{ outcome: "settled", attempt: 1 }]);
});

Deno.test("an unsettled answer from the database is logged with its enumerated state and reconciled once", async () => {
  const { rpc, calls } = rpcReturning(async () => Response.json([{ charged_hundredths: 0, outcome: "missing" }]));
  const { lines, log } = logs();

  assertEquals(await settleGenerationPermit(INPUT, rpc, log), "released");
  assertEquals(calls.filter((name) => name === "ocade_finalize_generation_permit").length, 1);
  assertEquals(lines[0], { outcome: "finalize_unsettled", state: "missing", attempt: 1 });
});

Deno.test("a release the database refuses leaves the permit unreconciled, and that is logged", async () => {
  const { rpc } = rpcReturning(
    async () => new Response("", { status: 500 }),
    async () => new Response("", { status: 503 }),
  );
  const { lines, log } = logs();

  assertEquals(await settleGenerationPermit(INPUT, rpc, log), "unreconciled");
  assertEquals(lines.at(-1), { outcome: "reconciled_release", status: 503 });
});

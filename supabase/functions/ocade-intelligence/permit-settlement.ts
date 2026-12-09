/**
 * Charges a generation permit once its answer is complete, and reconciles it if the charge is
 * not confirmed. Pure apart from the injected RPC and log, so the status handling is testable.
 *
 * Settling is idempotent in the database: a key already succeeded answers "succeeded" again
 * without charging twice, so one retry is safe. When the charge still is not confirmed, the
 * permit is released. The release is a no-op on a permit that did settle, so a lost response
 * cannot leave a charged permit looking free, and a failed charge cannot leave a reservation
 * held until expiry without a record.
 *
 * Logs carry enumerated values only: never a body, a key, a user id or a permit id.
 */

export type SettlementRpc = (name: string, body: Record<string, unknown>) => Promise<Response>;

export type SettlementLog = (fields: Record<string, string | number>) => void;

export type SettlementOutcome = "settled" | "released" | "unreconciled";

/** The outcomes ocade_finalize_generation_permit and the permit table use. Anything else is logged as unknown. */
const KNOWN_PERMIT_STATES: ReadonlySet<string> = new Set(["succeeded", "reserved", "released", "expired", "missing"]);

const FINALIZE_ATTEMPTS = 2;

function firstRow(body: unknown): Record<string, unknown> | null {
  const row = Array.isArray(body) ? body[0] : undefined;

  return typeof row === "object" && row !== null && !Array.isArray(row) ? (row as Record<string, unknown>) : null;
}

export async function settleGenerationPermit(
  input: { readonly userId: string; readonly idempotencyKey: string; readonly costHundredths: number },
  rpc: SettlementRpc,
  log: SettlementLog,
): Promise<SettlementOutcome> {
  const settlement = { p_user_id: input.userId, p_idempotency_key: input.idempotencyKey };

  for (let attempt = 1; attempt <= FINALIZE_ATTEMPTS; attempt += 1) {
    let response: Response;

    try {
      response = await rpc("ocade_finalize_generation_permit", { ...settlement, p_cost_hundredths: input.costHundredths });
    } catch {
      log({ outcome: "finalize_transport_failed", attempt });
      continue;
    }

    if (!response.ok) {
      log({ outcome: "finalize_rejected", status: response.status, attempt });
      continue;
    }

    const row = firstRow(await response.json().catch(() => null));
    const state = typeof row?.outcome === "string" && KNOWN_PERMIT_STATES.has(row.outcome) ? row.outcome : "unknown";

    if (state === "succeeded") {
      log({ outcome: "settled", attempt });

      return "settled";
    }

    // The database answered, and the permit is not charged. A retry would get the same answer.
    log({ outcome: "finalize_unsettled", state, attempt });
    break;
  }

  try {
    const response = await rpc("ocade_release_generation_permit", { ...settlement, p_reason: "settle_unconfirmed" });

    log({ outcome: "reconciled_release", status: response.status });

    return response.ok ? "released" : "unreconciled";
  } catch {
    log({ outcome: "release_transport_failed" });

    return "unreconciled";
  }
}

/**
 * The one charge for a delivered answer. The server finalizes the permit the
 * moment the answer is complete, before the person is told it is finished.
 */
export type FinalizeResult = { ok: true } | { ok: false; detail: string };

/*
 * A FAILED CHARGE IS NEVER SILENT. The status used to be discarded, so a
 * rejected or unreachable finalize left a delivered answer uncharged with no
 * trace. The caller logs the detail; this module holds no logger.
 */
export async function finalizeGenerationPermit(
  input: { supabaseUrl: string; serviceKey: string; userId: string; idempotencyKey: string },
  transport: typeof fetch = fetch,
): Promise<FinalizeResult> {
  try {
    const response = await transport(`${input.supabaseUrl}/rest/v1/rpc/ocade_finalize_generation_permit`, {
      method: "POST",
      headers: {
        apikey: input.serviceKey,
        "Content-Type": "application/json",
        ...(!input.serviceKey.startsWith("sb_secret_")
          ? { Authorization: `Bearer ${input.serviceKey}` }
          : {}),
      },
      body: JSON.stringify({
        p_user_id: input.userId,
        p_idempotency_key: input.idempotencyKey,
        p_cost_hundredths: 100,
      }),
    });

    return response.ok ? { ok: true } : { ok: false, detail: String(response.status) };
  } catch (cause) {
    return { ok: false, detail: cause instanceof Error ? cause.name : "unknown" };
  }
}

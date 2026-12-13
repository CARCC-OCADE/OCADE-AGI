/**
 * Account server functions. Written for this app (not reconstructed from the bundle).
 *
 * The request runs as the caller (`requireSession`), so the second-factor check and row level
 * security apply. The RPC is called by name; its SQL is not in this repository.
 */
import { createServerFn } from "@tanstack/react-start";
import { requireSession } from "../security/session-guard";

export const requestAccountDeletion = createServerFn({ method: "POST" })
  .middleware([requireSession])
  .handler(async ({ context }) => {
    const { error } = await context.supabase.rpc("ocade_request_account_deletion");
    if (error) throw new Error(`Your deletion request could not be sent: ${error.message}`);
    return { ok: true as const };
  });

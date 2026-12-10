/**
 * Purge job STUB. Not scheduled and not deployed.
 *
 * Removes the auth user for every account whose 24 hour grace period has elapsed. Deleting the auth
 * user cascades to the application rows that reference auth.users with ON DELETE CASCADE. Before this
 * job is scheduled, every user-owned table must be checked for that cascade. The check is not done yet.
 *
 * To deploy: a separate edge function (for example ocade-account-purge), invoked by pg_cron or the
 * platform scheduler, that builds PurgeDeps from the service role. Its listRequested reads
 * profiles.deletion_requested_at. Its deleteAuthUser calls auth.admin.deleteUser.
 */
import { isPurgeDue } from "./state.ts";

export interface PendingAccount {
  readonly userId: string;
  readonly requestedAt: Date;
}

export interface PurgeDeps {
  /** Accounts with a deletion request still pending. Already-purged accounts are not listed. */
  listRequested(): Promise<PendingAccount[]>;
  deleteAuthUser(userId: string): Promise<void>;
  now(): Date;
}

export interface PurgeReport {
  readonly purged: number;
  readonly failed: number;
  readonly skipped: number;
}

/** Deletes each due account. One failure does not stop the others, and a failure is counted, not thrown. */
export async function purgeDueAccounts(deps: PurgeDeps): Promise<PurgeReport> {
  const now = deps.now();
  let purged = 0;
  let failed = 0;
  let skipped = 0;

  for (const account of await deps.listRequested()) {
    if (!isPurgeDue(account.requestedAt, now)) {
      skipped++;
      continue;
    }

    try {
      await deps.deleteAuthUser(account.userId);
      purged++;
    } catch {
      failed++;
    }
  }

  return { purged, failed, skipped };
}

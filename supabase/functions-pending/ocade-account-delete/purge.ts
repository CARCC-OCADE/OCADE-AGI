/**
 * The purge itself. Removes the auth user for every account whose 24 hour grace period has elapsed.
 * Deleting the auth user cascades to the rows that reference auth.users with ON DELETE CASCADE. The
 * cascade proof is tests-local/account_delete_cascade.test.sql. Its open exceptions are listed there.
 *
 * It runs only when the handler receives a POST with the platform secret key (handler.ts, index.ts).
 * Nothing in this folder schedules it: the caller does (README, "Purge job").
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

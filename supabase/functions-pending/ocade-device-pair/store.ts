/**
 * Supabase adapter for PairStore. Runs with the service role; it is the only Deno-specific file
 * besides index.ts. Errors are rethrown without the database message, so nothing leaks to a caller.
 */
import type { SupabaseClient } from "npm:@supabase/supabase-js@2.110.7";

import type { FailureWindow, LivePairing } from "./pairing.ts";
import type { PairStore } from "./handler.ts";
import { FAILURE_WINDOW_MS } from "./pairing.ts";

function unavailable(error: unknown): never {
  if (error) {throw new Error("pairing store unavailable");}

  throw new Error("pairing store returned no row");
}

export function createPairStore(db: SupabaseClient): PairStore {
  return {
    async livePairings(now) {
      const { data, error } = await db.from("ocade_device_pairings")
        .select("id,user_id,code_salt,code_hash")
        .is("consumed_at", null)
        .gt("expires_at", now.toISOString());

      if (error || !data) {unavailable(error);}

      return data.map((row: Record<string, string>): LivePairing => ({
        id: row.id, userId: row.user_id, salt: row.code_salt, hash: row.code_hash,
      }));
    },

    async insertPairing(row) {
      const { error } = await db.from("ocade_device_pairings").insert({
        user_id: row.userId, code_salt: row.salt, code_hash: row.hash, expires_at: row.expiresAt.toISOString(),
      });

      if (error) {unavailable(error);}
    },

    async consumePairing(id, now) {
      const { data, error } = await db.from("ocade_device_pairings")
        .update({ consumed_at: now.toISOString() })
        .eq("id", id)
        .is("consumed_at", null)
        .gt("expires_at", now.toISOString())
        .select("id");

      if (error) {unavailable(error);}

      return (data ?? []).length === 1;
    },

    async createDevice(userId, name, platform) {
      const { data, error } = await db.from("jarvis_devices")
        .insert({ user_id: userId, name, platform, kind: "agent", last_seen_at: new Date().toISOString() })
        .select("id")
        .single();

      if (error || !data) {unavailable(error);}

      return data.id as string;
    },

    async deleteDevice(deviceId) {
      const { error } = await db.from("jarvis_devices").delete().eq("id", deviceId);

      if (error) {unavailable(error);}
    },

    async insertToken(deviceId, userId, tokenHash) {
      const { error } = await db.from("ocade_device_tokens").insert({
        device_id: deviceId, user_id: userId, token_hash: tokenHash,
      });

      if (error) {unavailable(error);}
    },

    async failureWindow(clientHash): Promise<FailureWindow | null> {
      const { data, error } = await db.from("ocade_device_pair_throttle")
        .select("failures,window_started_at")
        .eq("client_hash", clientHash)
        .maybeSingle();

      if (error) {unavailable(error);}
      if (!data) {return null;}

      return { failures: Number(data.failures), startedAt: new Date(data.window_started_at) };
    },

    async recordFailure(clientHash) {
      const { error } = await db.rpc("ocade_device_pair_record_failure", {
        p_client_hash: clientHash, p_window_seconds: FAILURE_WINDOW_MS / 1000,
      });

      if (error) {unavailable(error);}
    },
  };
}

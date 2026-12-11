/**
 * Supabase adapter for TaskStore. Runs with the service role. Every device write is scoped to
 * device_id, so a device can never read or change another device's tasks. Errors are rethrown
 * without the database message.
 */
import type { SupabaseClient } from "npm:@supabase/supabase-js@2.110.7";

import type { DeviceIdentity, QueuedTask, TaskStore } from "./handler.ts";
import type { OwnedDevice, OwnerStore } from "./owner.ts";

function unavailable(error: unknown): never {
  if (error) {throw new Error("task store unavailable");}

  throw new Error("task store returned no row");
}

/** PostgREST types an embedded to-one select as an array; at runtime it may be an object. */
export function embeddedOne<T>(value: T | T[] | null | undefined): T | null {
  const row = Array.isArray(value) ? value[0] : value;

  return row ?? null;
}

export function createTaskStore(db: SupabaseClient): TaskStore {
  return {
    async identify(tokenHash): Promise<DeviceIdentity | null> {
      const { data, error } = await db.from("ocade_device_tokens")
        .select("device_id,user_id,revoked_at,device:jarvis_devices(kind,revoked_at)")
        .eq("token_hash", tokenHash)
        .maybeSingle();

      if (error) {unavailable(error);}
      const device = embeddedOne(data?.device);

      if (!data || data.revoked_at || !device || device.revoked_at) {return null;}

      return { deviceId: data.device_id, userId: data.user_id, kind: device.kind };
    },

    async listQueued(deviceId, limit): Promise<QueuedTask[]> {
      const { data, error } = await db.from("ocade_device_tasks")
        .select("id,capability,prompt,created_at")
        .eq("device_id", deviceId)
        .eq("status", "queued")
        .order("created_at", { ascending: true })
        .limit(limit);

      if (error) {unavailable(error);}

      return data ?? [];
    },

    async claim(taskId, deviceId, now): Promise<boolean> {
      const { data, error } = await db.from("ocade_device_tasks")
        .update({ status: "claimed", claimed_at: now.toISOString(), updated_at: now.toISOString() })
        .eq("id", taskId)
        .eq("device_id", deviceId)
        .eq("status", "queued")
        .select("id");

      if (error) {unavailable(error);}

      return (data ?? []).length === 1;
    },

    async statusOf(taskId, deviceId): Promise<string | null> {
      const { data, error } = await db.from("ocade_device_tasks")
        .select("status")
        .eq("id", taskId)
        .eq("device_id", deviceId)
        .maybeSingle();

      if (error) {unavailable(error);}

      return data ? (data.status as string) : null;
    },

    async transition(taskId, deviceId, from, to, reason, now): Promise<boolean> {
      const { data, error } = await db.from("ocade_device_tasks")
        .update({ status: to, reason, updated_at: now.toISOString() })
        .eq("id", taskId)
        .eq("device_id", deviceId)
        .eq("status", from)
        .select("id");

      if (error) {unavailable(error);}

      return (data ?? []).length === 1;
    },

    async pausedKeys(keys): Promise<string[]> {
      const { data, error } = await db.from("ocade_service_controls")
        .select("key,paused")
        .in("key", [...keys]);

      if (error) {unavailable(error);}

      return (data ?? []).filter((row) => row.paused === true).map((row) => row.key as string);
    },
  };
}

/**
 * Supabase adapter for OwnerStore. `asUser` builds a client that carries the caller's JWT, so the
 * device lookup is decided by the jarvis_devices RLS policy. Task rows go through the service-role
 * client because ocade_device_tasks has no authenticated grant; every query filters on user_id.
 */
export function createOwnerStore(db: SupabaseClient, asUser: (jwt: string) => SupabaseClient): OwnerStore {
  return {
    async ownedDevice(userJwt, deviceId): Promise<OwnedDevice | null> {
      const { data, error } = await asUser(userJwt).from("jarvis_devices")
        .select("id,revoked_at")
        .eq("id", deviceId)
        .maybeSingle();

      if (error) {unavailable(error);}

      return data ? { revoked: data.revoked_at !== null } : null;
    },

    async insertTask({ userId, deviceId, capability, prompt, now }): Promise<string> {
      const { data, error } = await db.from("ocade_device_tasks")
        .insert({
          user_id: userId,
          device_id: deviceId,
          capability,
          prompt,
          status: "queued",
          created_at: now.toISOString(),
          updated_at: now.toISOString(),
        })
        .select("id")
        .single();

      if (error || !data) {unavailable(error);}

      return data.id as string;
    },

    async ownedStatus(taskId, userId): Promise<string | null> {
      const { data, error } = await db.from("ocade_device_tasks")
        .select("status")
        .eq("id", taskId)
        .eq("user_id", userId)
        .maybeSingle();

      if (error) {unavailable(error);}

      return data ? (data.status as string) : null;
    },

    async ownerTransition(taskId, userId, from, to, now): Promise<boolean> {
      const { data, error } = await db.from("ocade_device_tasks")
        .update({ status: to, updated_at: now.toISOString() })
        .eq("id", taskId)
        .eq("user_id", userId)
        .eq("status", from)
        .select("id");

      if (error) {unavailable(error);}

      return (data ?? []).length === 1;
    },
  };
}

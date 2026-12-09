import type { RealtimeChannel, SupabaseClient } from "@supabase/supabase-js";
import {
  FUNCTION_DEVICE_TASKS,
  type TaskControlRequest,
  type TaskStartRequest,
  type TaskStartResponse,
} from "./contracts";
import { describeFunctionFailure } from "./function-errors";
import {
  isFinalDbStatus,
  PROGRESS_PAGE_SIZE,
  PROGRESS_POLL_INTERVAL_MS,
  parseProgressRow,
  statusFromDb,
} from "./task-progress";
import { supabase } from "./supabase";
import type { TaskEvent, TaskMode, TaskRunMode, TaskStatus } from "./task-state";

/**
 * The page depends only on this interface. The default implementation calls the
 * ocade-device-tasks edge function through the Supabase client for controls, and
 * reads progress rows from jarvis_task_events (RLS limits them to the signed-in owner).
 * Until the functions and tables are deployed, the page shows the "not connected yet"
 * messages returned here verbatim.
 */

export type TaskControl = "stop" | "pause" | "resume" | "takeOver";

export interface StartTaskInput {
  instruction: string;
  mode: TaskMode;
  runMode: TaskRunMode;
}

/** What the progress link is doing, so the page never shows an empty list as if it were loaded. */
export type TaskLink =
  | { state: "loading" }
  | { state: "live" }
  | { state: "notConnected"; message: string }
  | { state: "error"; message: string };

export interface TaskProgressListener {
  onEvent(event: TaskEvent): void;
  onStatus(status: TaskStatus): void;
  onLink(link: TaskLink): void;
}

export interface TaskTransport {
  start(input: StartTaskInput): Promise<{ taskId: string }>;
  control(taskId: string, control: TaskControl): Promise<void>;
  /** Returns an unsubscribe function. Progress is delivered in seq order, each row once. */
  subscribe(taskId: string, listener: TaskProgressListener): () => void;
}

export const TASK_NOT_CONFIGURED =
  "Tasks are unavailable because the site is missing its public Supabase settings. Nothing was started.";

export const TASK_PROGRESS_NOT_CONNECTED =
  "Task progress is not connected yet. The task event table is not available for this account, so no progress can be shown.";

/** PostgREST reports a missing table as PGRST205 (schema cache), Postgres as 42P01, and HTTP as 404. */
function isMissingTable(error: { code?: string }, status: number): boolean {
  return error.code === "PGRST205" || error.code === "42P01" || status === 404;
}

export function createSupabaseTaskTransport(client: SupabaseClient | null): TaskTransport {
  function requireClient(): SupabaseClient {
    if (!client) throw new Error(TASK_NOT_CONFIGURED);
    return client;
  }

  return {
    async start(input) {
      const body: TaskStartRequest = {
        action: "start",
        instruction: input.instruction,
        mode: input.mode,
        runMode: input.runMode,
      };
      const { data, error } = await requireClient().functions.invoke<TaskStartResponse>(FUNCTION_DEVICE_TASKS, {
        method: "POST",
        body,
      });
      if (error) throw new Error(describeFunctionFailure("Starting a task", FUNCTION_DEVICE_TASKS, error));
      if (typeof data?.taskId !== "string" || data.taskId === "") {
        throw new Error("The task service did not return a task id. Nothing was started.");
      }
      return { taskId: data.taskId };
    },

    async control(taskId, control) {
      const body: TaskControlRequest = { action: "control", taskId, control };
      const { error } = await requireClient().functions.invoke(FUNCTION_DEVICE_TASKS, { method: "POST", body });
      if (error) throw new Error(describeFunctionFailure("Changing the task", FUNCTION_DEVICE_TASKS, error));
    },

    subscribe(taskId, listener) {
      if (!client) {
        listener.onLink({ state: "notConnected", message: TASK_NOT_CONFIGURED });
        return () => undefined;
      }
      const db = client;
      // Highest seq delivered so far. Each poll asks only for rows above it, so a row is never
      // handed to the page twice even when the poll and the realtime channel both fire.
      let cursor = 0;
      let done = false;
      let polling = false;
      let timer: ReturnType<typeof setInterval> | undefined;
      let channel: RealtimeChannel | undefined;

      function finish() {
        done = true;
        if (timer !== undefined) clearInterval(timer);
        timer = undefined;
        if (channel) void db.removeChannel(channel);
        channel = undefined;
      }

      async function readRows() {
        const { data, error, status } = await db
          .from("jarvis_task_events")
          .select("seq, kind, text")
          .eq("task_id", taskId)
          .gt("seq", cursor)
          .order("seq", { ascending: true })
          .limit(PROGRESS_PAGE_SIZE);
        if (done) return;
        if (error) {
          listener.onLink(
            isMissingTable(error, status)
              ? { state: "notConnected", message: TASK_PROGRESS_NOT_CONNECTED }
              : { state: "error", message: "Task progress could not be loaded. It will retry." },
          );
          return;
        }
        for (const raw of data ?? []) {
          const row = parseProgressRow(raw);
          if (!row || row.seq <= cursor) continue;
          cursor = row.seq;
          listener.onEvent({ id: `progress:${row.seq}`, type: "progress", seq: row.seq, kind: row.kind, text: row.text });
        }
        listener.onLink({ state: "live" });
      }

      async function readStatus() {
        const { data, error } = await db.from("jarvis_tasks").select("status").eq("id", taskId).maybeSingle();
        if (done || error) return;
        const row = data as { status?: unknown } | null;
        if (!row) return;
        const status = statusFromDb(row.status);
        if (status) listener.onStatus(status);
        // Once the task is final no more rows can arrive, so the poll and the channel stop.
        if (isFinalDbStatus(row.status)) finish();
      }

      async function tick() {
        if (done || polling) return;
        polling = true;
        try {
          await readRows();
          if (!done) await readStatus();
        } catch {
          if (!done) listener.onLink({ state: "error", message: "Task progress could not be loaded. It will retry." });
        } finally {
          polling = false;
        }
      }

      listener.onLink({ state: "loading" });
      void tick();
      // Polling is the fallback that always runs. The realtime channel only makes an insert show
      // sooner; it is inert until the table is added to the supabase_realtime publication.
      timer = setInterval(() => void tick(), PROGRESS_POLL_INTERVAL_MS);
      channel = db
        .channel(`task-progress:${taskId}`)
        .on(
          "postgres_changes",
          { event: "INSERT", schema: "public", table: "jarvis_task_events", filter: `task_id=eq.${taskId}` },
          () => void tick(),
        )
        .subscribe();

      return finish;
    },
  };
}

/** Shared transport bound to the browser Supabase client (null when the build has no public config). */
export const taskTransport: TaskTransport = createSupabaseTaskTransport(supabase);

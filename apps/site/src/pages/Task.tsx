import { useEffect, useReducer, useState, type FormEvent } from "react";
import { safeFileUrl } from "../lib/safe-url";
import {
  canSubmit,
  initialTaskState,
  isActive,
  taskReducer,
  type TaskEvent,
  type TaskMode,
  type TaskRunMode,
  type TaskStatus,
} from "../lib/task-state";
import { edgeTargetFrom } from "../lib/edge";
import { isOnSiteOrigin } from "../lib/origin";
import { supabase, supabaseConfig } from "../lib/supabase";
import { DEVICE_COLUMNS, type JarvisDevice } from "../lib/contracts";
import { createTaskTransport, userMessageFor, type TaskControl, type TaskTransport } from "../lib/task-transport";

/** Reads the token at call time, so a refreshed session is used without rebuilding the page. */
async function currentAccessToken(): Promise<string | null> {
  if (!supabase) return null;
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token ?? null;
}

/** The server answers 403 to any Origin other than the site's, so this page sends nothing elsewhere. */
const siteTransport = createTaskTransport({
  target: supabaseConfig && isOnSiteOrigin(window.location.origin) ? edgeTargetFrom(supabaseConfig) : null,
  getAccessToken: currentAccessToken,
});

const STATUS_LABEL: Record<TaskStatus, string> = {
  idle: "No task yet",
  queued: "Queued",
  running: "Running",
  paused: "Paused",
  taken_over: "You have taken over",
  stopped: "Stopped",
  completed: "Completed",
  failed: "Failed",
};

function describeEvent(event: TaskEvent): string {
  switch (event.type) {
    case "log":
      return event.message;
    case "file":
      return `Produced file: ${event.name}`;
    case "result":
      return `Result: ${event.message}`;
    case "error":
      return `Error: ${event.message}`;
    case "complete":
      return "Task completed";
  }
}

/** RLS limits the rows to the signed-in user's computers; most recently seen first. */
async function loadOwnDevices(): Promise<JarvisDevice[]> {
  if (!supabase) return [];
  const { data, error } = await supabase.from("jarvis_devices").select(DEVICE_COLUMNS).order("last_seen_at", { ascending: false });
  if (error) throw new Error("devices");
  return (data ?? []) as unknown as JarvisDevice[];
}

export interface TaskPageProps {
  transport?: TaskTransport;
  loadDevices?: () => Promise<JarvisDevice[]>;
}

export function TaskPage({ transport = siteTransport, loadDevices = loadOwnDevices }: TaskPageProps) {
  const [state, dispatch] = useReducer(taskReducer, initialTaskState);
  const [instruction, setInstruction] = useState("");
  const [mode, setMode] = useState<TaskMode>("standard");
  const [runMode, setRunMode] = useState<TaskRunMode>("live");
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [devices, setDevices] = useState<JarvisDevice[] | null>(null);
  const [deviceId, setDeviceId] = useState("");

  useEffect(() => {
    let cancelled = false;
    loadDevices()
      .then((rows) => {
        if (cancelled) return;
        setDevices(rows);
        setDeviceId((current) => current || rows[0]?.id || "");
      })
      .catch(() => {
        if (cancelled) return;
        setDevices([]);
        setActionError("We could not load your computers. Refresh the page to try again.");
      });
    return () => {
      cancelled = true;
    };
  }, [loadDevices]);

  const { taskId } = state;
  useEffect(() => {
    if (!taskId) return;
    return transport.subscribe(taskId, (event) => dispatch({ type: "event", event }));
  }, [transport, taskId]);

  const submittable = canSubmit(state.status);
  const sendDisabled = busy || !submittable || instruction.trim() === "" || deviceId === "";

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = instruction.trim();
    if (sendDisabled || !text) return;
    setBusy(true);
    setActionError(null);
    try {
      const started = await transport.start({ deviceId, instruction: text, mode, runMode });
      dispatch({ type: "submit", taskId: started.taskId, mode, runMode });
      setInstruction("");
    } catch (err) {
      setActionError(userMessageFor(err));
    } finally {
      setBusy(false);
    }
  }

  async function control(kind: TaskControl) {
    if (!state.taskId || busy) return;
    setBusy(true);
    setActionError(null);
    try {
      await transport.control(state.taskId, kind);
      dispatch({ type: kind });
    } catch (err) {
      setActionError(userMessageFor(err));
    } finally {
      setBusy(false);
    }
  }

  const active = isActive(state.status);
  const canPause = state.status === "running";
  const canResume = state.status === "paused" || state.status === "taken_over";
  const canTakeOver = state.status === "queued" || state.status === "running" || state.status === "paused";

  return (
    <section className="stack-wide">
      <h1>Task</h1>

      <form onSubmit={send} className="stack">
        {devices !== null && devices.length === 0 ? (
          <p className="empty">No computer is connected. Connect one first, then send a task.</p>
        ) : (
          <>
            <label htmlFor="task-device">Computer</label>
            <select id="task-device" name="device" value={deviceId} onChange={(e) => setDeviceId(e.target.value)} disabled={active}>
              {(devices ?? []).map((device) => (
                <option key={device.id} value={device.id}>
                  {device.name}
                </option>
              ))}
            </select>
          </>
        )}
        <label htmlFor="task-instruction">Instruction</label>
        <textarea
          id="task-instruction"
          name="instruction"
          rows={5}
          value={instruction}
          onChange={(e) => setInstruction(e.target.value)}
          disabled={active}
        />

        <fieldset className="choice-group" disabled={!submittable}>
          <legend>Execution</legend>
          <label>
            <input type="radio" name="mode" value="standard" checked={mode === "standard"} onChange={() => setMode("standard")} />
            Standard
          </label>
          <label>
            <input type="radio" name="mode" value="swarm" checked={mode === "swarm"} onChange={() => setMode("swarm")} />
            Swarm
          </label>
        </fieldset>

        <fieldset className="choice-group" disabled={!submittable}>
          <legend>Run</legend>
          <label>
            <input type="radio" name="runMode" value="live" checked={runMode === "live"} onChange={() => setRunMode("live")} />
            Live
          </label>
          <label>
            <input
              type="radio"
              name="runMode"
              value="background"
              checked={runMode === "background"}
              onChange={() => setRunMode("background")}
            />
            Background
          </label>
        </fieldset>

        <div className="actions">
          <button type="submit" className="button primary" disabled={sendDisabled}>
            Send
          </button>
          <button type="button" className="button" onClick={() => void control("pause")} hidden={!canPause} disabled={busy}>
            Pause
          </button>
          <button type="button" className="button" onClick={() => void control("resume")} hidden={!canResume} disabled={busy}>
            Resume
          </button>
          <button type="button" className="button" onClick={() => void control("takeOver")} hidden={!canTakeOver} disabled={busy}>
            Take over
          </button>
          <button type="button" className="button danger-button" onClick={() => void control("stop")} hidden={!active} disabled={busy}>
            Stop
          </button>
        </div>
      </form>

      <p role="status">
        Status: <strong>{STATUS_LABEL[state.status]}</strong>
      </p>

      {actionError || state.error ? (
        <p role="alert" className="notice">
          {actionError ?? state.error}
        </p>
      ) : null}

      <section aria-labelledby="stream-heading">
        <h2 id="stream-heading">Event stream</h2>
        {state.events.length === 0 ? (
          <p className="empty">
            {state.taskId
              ? "No events yet. Events appear here as the task runs."
              : "No events yet. Send an instruction to start a task. Events appear here as it runs."}
          </p>
        ) : (
          <ol className="event-stream" aria-live="polite">
            {state.events.map((event) => (
              <li key={event.id}>{describeEvent(event)}</li>
            ))}
          </ol>
        )}
      </section>

      <section aria-labelledby="result-heading">
        <h2 id="result-heading">Result</h2>
        {state.result ? <p>{state.result}</p> : <p className="empty">No result yet. It appears here when the task finishes.</p>}
      </section>

      <section aria-labelledby="files-heading">
        <h2 id="files-heading">Produced files</h2>
        {state.files.length === 0 ? (
          <p className="empty">No files yet. Files appear here when a task produces them.</p>
        ) : (
          <ul>
            {state.files.map((file) => {
              const href = safeFileUrl(file.url);
              return (
                <li key={file.url}>
                  {href ? (
                    <a href={href} download={file.name} rel="noopener noreferrer">
                      {file.name}
                    </a>
                  ) : (
                    <span>{file.name} (link unavailable)</span>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </section>
  );
}

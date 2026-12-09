import { useEffect, useReducer, useState, type FormEvent } from "react";
import { supabaseConfig } from "../lib/supabase";
import { safeStorageFileUrl } from "../lib/safe-url";
import {
  canSubmit,
  initialTaskState,
  isActive,
  MAX_EVENTS,
  taskReducer,
  type ProgressKind,
  type TaskEvent,
  type TaskMode,
  type TaskRunMode,
  type TaskStatus,
} from "../lib/task-state";
import { taskTransport, type TaskControl, type TaskLink, type TaskTransport } from "../lib/task-transport";

/** Produced files are served from the project's storage, so that origin is the only one whose links render. */
const STORAGE_ORIGIN = supabaseConfig ? new URL(supabaseConfig.url).origin : null;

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

const KIND_LABEL: Record<ProgressKind, string> = {
  tool: "Tool",
  message: "Message",
  status: "Status update",
};

/** Plain text only: rows are rendered as React text children, never as HTML. */
function describeEvent(event: TaskEvent): string {
  switch (event.type) {
    case "log":
      return event.message;
    case "progress":
      return `${KIND_LABEL[event.kind]}: ${event.text}`;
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

function messageOf(err: unknown): string {
  return err instanceof Error ? err.message : "Something went wrong. Try again.";
}

/** The line shown in place of the list while no rows are rendered. */
function emptyStreamText(taskId: string | null, link: TaskLink): string | null {
  if (!taskId || link.state === "live") return "No events yet.";
  if (link.state === "loading") return "Loading task progress...";
  return null;
}

export interface TaskPageProps {
  transport?: TaskTransport;
}

export function TaskPage({ transport = taskTransport }: TaskPageProps) {
  const [state, dispatch] = useReducer(taskReducer, initialTaskState);
  const [instruction, setInstruction] = useState("");
  const [mode, setMode] = useState<TaskMode>("standard");
  const [runMode, setRunMode] = useState<TaskRunMode>("live");
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [link, setLink] = useState<TaskLink>({ state: "loading" });

  const { taskId } = state;
  useEffect(() => {
    if (!taskId) return;
    return transport.subscribe(taskId, {
      onEvent: (event) => dispatch({ type: "event", event }),
      onStatus: (status) => dispatch({ type: "sync", status }),
      onLink: setLink,
    });
  }, [transport, taskId]);

  const submittable = canSubmit(state.status);
  const sendDisabled = busy || !submittable || instruction.trim() === "";

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = instruction.trim();
    if (sendDisabled || !text) return;
    setBusy(true);
    setActionError(null);
    try {
      const started = await transport.start({ instruction: text, mode, runMode });
      dispatch({ type: "submit", taskId: started.taskId, mode, runMode });
      setInstruction("");
    } catch (err) {
      setActionError(messageOf(err));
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
      setActionError(messageOf(err));
    } finally {
      setBusy(false);
    }
  }

  const active = isActive(state.status);
  const canPause = state.status === "running";
  const canResume = state.status === "paused" || state.status === "taken_over";
  const canTakeOver = state.status === "queued" || state.status === "running" || state.status === "paused";
  const emptyText = emptyStreamText(taskId, link);

  return (
    <section className="stack-wide">
      <h1>Task</h1>

      <form onSubmit={send} className="stack">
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
        {link.state === "notConnected" || link.state === "error" ? <p>{link.message}</p> : null}
        {state.events.length === 0 ? (
          emptyText ? <p>{emptyText}</p> : null
        ) : (
          <>
            <ol className="event-stream" aria-live="polite">
              {state.events.map((event) => (
                <li key={event.id}>{describeEvent(event)}</li>
              ))}
            </ol>
            {state.events.length >= MAX_EVENTS ? <p>Showing the latest {MAX_EVENTS} events.</p> : null}
          </>
        )}
      </section>

      <section aria-labelledby="result-heading">
        <h2 id="result-heading">Result</h2>
        <p>{state.result ?? "No result yet."}</p>
      </section>

      <section aria-labelledby="files-heading">
        <h2 id="files-heading">Produced files</h2>
        {state.files.length === 0 ? (
          <p>No files yet.</p>
        ) : (
          <ul>
            {state.files.map((file) => {
              const href = safeStorageFileUrl(file.url, STORAGE_ORIGIN);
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

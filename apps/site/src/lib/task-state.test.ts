import { describe, expect, it } from "vitest";
import { initialTaskState, MAX_EVENTS, taskReducer, type TaskState } from "./task-state";

function submitted(): TaskState {
  return taskReducer(initialTaskState, { type: "submit", taskId: "t1", mode: "swarm", runMode: "background" });
}

describe("taskReducer", () => {
  it("queues a submitted task with its modes and clears the previous run", () => {
    const state = submitted();
    expect(state).toMatchObject({ status: "queued", taskId: "t1", mode: "swarm", runMode: "background", events: [] });
  });

  it("moves from queued to running on the first log event", () => {
    const state = taskReducer(submitted(), { type: "event", event: { id: "e1", type: "log", message: "start" } });
    expect(state.status).toBe("running");
    expect(state.events).toHaveLength(1);
  });

  it("pauses only while running and resumes only from paused or taken over", () => {
    const idle = taskReducer(initialTaskState, { type: "pause" });
    expect(idle.status).toBe("idle");
    expect(taskReducer(idle, { type: "resume" }).status).toBe("idle");

    const running = taskReducer(submitted(), { type: "event", event: { id: "e1", type: "log", message: "x" } });
    const paused = taskReducer(running, { type: "pause" });
    expect(paused.status).toBe("paused");
    expect(taskReducer(paused, { type: "resume" }).status).toBe("running");
    expect(taskReducer(paused, { type: "pause" }).status).toBe("paused");
  });

  it("lets the user take over an active run and hand control back", () => {
    const queued = submitted();
    const taken = taskReducer(queued, { type: "takeOver" });
    expect(taken.status).toBe("taken_over");
    expect(taskReducer(taken, { type: "resume" }).status).toBe("running");
  });

  it("ignores events that arrive after STOP", () => {
    const stopped = taskReducer(submitted(), { type: "stop" });
    expect(stopped.status).toBe("stopped");
    const after = taskReducer(stopped, { type: "event", event: { id: "late", type: "result", message: "late" } });
    expect(after).toBe(stopped);
    expect(after.result).toBeNull();
  });

  it("ignores stop when nothing is running", () => {
    expect(taskReducer(initialTaskState, { type: "stop" })).toBe(initialTaskState);
  });

  it("refuses a new submit while a run is still active", () => {
    const running = taskReducer(submitted(), { type: "event", event: { id: "e1", type: "log", message: "x" } });
    expect(taskReducer(running, { type: "submit", taskId: "t2", mode: "standard", runMode: "live" })).toBe(running);
  });

  it("drops a duplicate event id so a replayed stream does not double-count", () => {
    const running = taskReducer(submitted(), { type: "event", event: { id: "e1", type: "log", message: "x" } });
    expect(taskReducer(running, { type: "event", event: { id: "e1", type: "log", message: "x" } })).toBe(running);
  });

  it("records produced files and results, then completes", () => {
    let state = submitted();
    state = taskReducer(state, { type: "event", event: { id: "e1", type: "file", name: "a.txt", url: "https://x.test/a" } });
    state = taskReducer(state, { type: "event", event: { id: "e2", type: "result", message: "done" } });
    state = taskReducer(state, { type: "event", event: { id: "e3", type: "complete" } });
    expect(state.files).toEqual([{ name: "a.txt", url: "https://x.test/a" }]);
    expect(state.result).toBe("done");
    expect(state.status).toBe("completed");
  });

  it("fails on an error event and keeps the message", () => {
    const state = taskReducer(submitted(), { type: "event", event: { id: "e1", type: "error", message: "boom" } });
    expect(state).toMatchObject({ status: "failed", error: "boom" });
  });

  describe("progress rows", () => {
    const progress = (seq: number, text = `row ${seq}`) =>
      ({ id: `progress:${seq}`, type: "progress", seq, kind: "tool", text }) as const;

    function withRows(seqs: number[]): TaskState {
      return seqs.reduce((state, seq) => taskReducer(state, { type: "event", event: progress(seq) }), submitted());
    }

    it("merges rows that arrive out of order into seq order", () => {
      const state = withRows([3, 1, 2]);
      expect(state.events.map((e) => (e.type === "progress" ? e.seq : -1))).toEqual([1, 2, 3]);
    });

    it("drops a row whose seq is already held, even under a different id", () => {
      const state = withRows([1, 2]);
      const repeat = taskReducer(state, {
        type: "event",
        event: { id: "poll-copy-of-2", type: "progress", seq: 2, kind: "tool", text: "row 2" },
      });
      expect(repeat).toBe(state);
    });

    it("drops a row with a repeated id", () => {
      const state = withRows([1]);
      expect(taskReducer(state, { type: "event", event: progress(1) })).toBe(state);
    });

    it("keeps only the newest MAX_EVENTS rows", () => {
      let state = submitted();
      for (let seq = 1; seq <= MAX_EVENTS + 5; seq += 1) {
        state = taskReducer(state, { type: "event", event: progress(seq) });
      }
      expect(state.events).toHaveLength(MAX_EVENTS);
      expect(state.events[0]).toMatchObject({ seq: 6 });
      expect(state.events[state.events.length - 1]).toMatchObject({ seq: MAX_EVENTS + 5 });
    });

    it("moves a queued task to running on its first row", () => {
      expect(taskReducer(submitted(), { type: "event", event: progress(1) }).status).toBe("running");
    });
  });

  it("takes the status from the database for a task that has one", () => {
    expect(taskReducer(submitted(), { type: "sync", status: "paused" }).status).toBe("paused");
    const done = taskReducer(submitted(), { type: "sync", status: "completed" });
    expect(done.status).toBe("completed");
    expect(taskReducer(done, { type: "sync", status: "completed" })).toBe(done);
  });

  it("ignores a status sync when no task is open", () => {
    expect(taskReducer(initialTaskState, { type: "sync", status: "running" })).toBe(initialTaskState);
  });
});

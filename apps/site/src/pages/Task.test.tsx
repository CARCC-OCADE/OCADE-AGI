// @vitest-environment jsdom
import { FunctionsHttpError } from "@supabase/supabase-js";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FUNCTION_DEVICE_TASKS } from "../lib/contracts";
import type { TaskEvent, TaskStatus } from "../lib/task-state";
import type { TaskLink, TaskProgressListener } from "../lib/task-transport";
import { TaskPage } from "./Task";

const fake = vi.hoisted(() => ({
  client: {
    functions: { invoke: vi.fn() },
  },
}));

vi.mock("../lib/supabase", () => ({
  supabase: fake.client,
  supabaseConfig: { url: "https://project.supabase.test", publishableKey: "sb_publishable_test" },
}));

function fakeTransport() {
  const unsubscribe = vi.fn();
  let listener: TaskProgressListener | null = null;
  const transport = {
    start: vi.fn().mockResolvedValue({ taskId: "task-1" }),
    control: vi.fn().mockResolvedValue(undefined),
    subscribe: vi.fn((_taskId: string, next: TaskProgressListener) => {
      listener = next;
      return unsubscribe;
    }),
  };
  function current(): TaskProgressListener {
    if (!listener) throw new Error("no subscriber");
    return listener;
  }
  return {
    transport,
    unsubscribe,
    emit: (event: TaskEvent) => act(() => current().onEvent(event)),
    /** Delivers many events in one render, so a long backlog does not re-render once per row. */
    emitMany: (events: TaskEvent[]) =>
      act(() => {
        for (const event of events) current().onEvent(event);
      }),
    sync: (status: TaskStatus) => act(() => current().onStatus(status)),
    link: (next: TaskLink) => act(() => current().onLink(next)),
  };
}

async function sendInstruction(text: string) {
  fireEvent.change(screen.getByLabelText("Instruction"), { target: { value: text } });
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
  });
}

beforeEach(() => {
  fake.client.functions.invoke.mockReset();
});

afterEach(cleanup);

describe("TaskPage", () => {
  it("starts empty with Send disabled until an instruction is written", () => {
    const { transport } = fakeTransport();
    render(<TaskPage transport={transport} />);
    expect(screen.getByRole("status").textContent).toBe("Status: No task yet");
    expect(screen.getByText("No events yet.")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Send" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("sends the instruction with the chosen modes and subscribes to the new task", async () => {
    const { transport } = fakeTransport();
    render(<TaskPage transport={transport} />);
    fireEvent.click(screen.getByRole("radio", { name: "Swarm" }));
    fireEvent.click(screen.getByRole("radio", { name: "Background" }));
    await sendInstruction("Summarise my inbox");

    expect(transport.start).toHaveBeenCalledWith({
      instruction: "Summarise my inbox",
      mode: "swarm",
      runMode: "background",
    });
    expect(transport.subscribe).toHaveBeenCalledWith(
      "task-1",
      expect.objectContaining({ onEvent: expect.any(Function), onStatus: expect.any(Function), onLink: expect.any(Function) }),
    );
    expect(screen.getByRole("status").textContent).toBe("Status: Queued");
  });

  it("shows the transport error and stays idle when a start is refused", async () => {
    const { transport } = fakeTransport();
    transport.start.mockRejectedValue(new Error("Starting a task is not connected yet."));
    render(<TaskPage transport={transport} />);
    await sendInstruction("Summarise my inbox");

    expect(screen.getByRole("alert").textContent).toBe("Starting a task is not connected yet.");
    expect(screen.getByRole("status").textContent).toBe("Status: No task yet");
  });

  it("moves through events to completion and lists produced files only from the project's storage origin", async () => {
    const { transport, emit } = fakeTransport();
    render(<TaskPage transport={transport} />);
    await sendInstruction("Write a report");

    emit({ id: "e1", type: "log", message: "Reading sources" });
    expect(screen.getByRole("status").textContent).toBe("Status: Running");

    const storageUrl = "https://project.supabase.test/storage/v1/object/public/reports/report.pdf";
    emit({ id: "e2", type: "file", name: "report.pdf", url: storageUrl });
    emit({ id: "e3", type: "file", name: "bad.txt", url: "javascript:alert(1)" });
    emit({ id: "e6", type: "file", name: "foreign.pdf", url: "https://files.example.test/foreign.pdf" });
    expect(screen.getByRole("link", { name: "report.pdf" }).getAttribute("href")).toBe(storageUrl);
    expect(screen.getByText("bad.txt (link unavailable)")).toBeTruthy();
    expect(screen.getByText("foreign.pdf (link unavailable)")).toBeTruthy();
    expect(screen.queryByRole("link", { name: "foreign.pdf" })).toBeNull();

    emit({ id: "e4", type: "result", message: "Done" });
    emit({ id: "e5", type: "complete" });
    expect(screen.getByRole("status").textContent).toBe("Status: Completed");
    expect(screen.getByText("Done")).toBeTruthy();
  });

  it("pauses a running task and offers resume, take over and stop", async () => {
    const { transport, emit } = fakeTransport();
    render(<TaskPage transport={transport} />);
    await sendInstruction("Watch the build");
    emit({ id: "e1", type: "log", message: "Building" });

    // Hidden controls are excluded from role queries unless asked for explicitly.
    expect(screen.queryByRole("button", { name: "Resume" })).toBeNull();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Pause" }));
    });
    expect(transport.control).toHaveBeenCalledWith("task-1", "pause");
    expect(screen.getByRole("status").textContent).toBe("Status: Paused");
    expect(screen.getByRole("button", { name: "Resume" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Take over" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Stop" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Pause" })).toBeNull();
  });

  it("reports a control that the backend refuses and keeps the current status", async () => {
    const { transport, emit } = fakeTransport();
    transport.control.mockRejectedValue(new Error("Changing the task is not connected yet."));
    render(<TaskPage transport={transport} />);
    await sendInstruction("Watch the build");
    emit({ id: "e1", type: "log", message: "Building" });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Stop" }));
    });

    expect(screen.getByRole("alert").textContent).toBe("Changing the task is not connected yet.");
    expect(screen.getByRole("status").textContent).toBe("Status: Running");
  });

  it("says the task service is not connected yet by default, with no fake task created", async () => {
    fake.client.functions.invoke.mockResolvedValue({
      data: null,
      error: new FunctionsHttpError(new Response(null, { status: 404 })),
    });
    render(<TaskPage />);
    await sendInstruction("Summarise my inbox");

    expect(fake.client.functions.invoke).toHaveBeenCalledWith(FUNCTION_DEVICE_TASKS, {
      method: "POST",
      body: { action: "start", instruction: "Summarise my inbox", mode: "standard", runMode: "live" },
    });
    expect(screen.getByRole("alert").textContent).toBe(
      "Starting a task is not connected yet. The ocade-device-tasks service is not deployed, so nothing was changed.",
    );
    expect(screen.getByRole("status").textContent).toBe("Status: No task yet");
  });

  it("shows loading while the progress link is opening, then no events yet once it is live", async () => {
    const { transport, link } = fakeTransport();
    render(<TaskPage transport={transport} />);
    await sendInstruction("Summarise my inbox");

    link({ state: "loading" });
    expect(screen.getByText("Loading task progress...")).toBeTruthy();
    link({ state: "live" });
    expect(screen.getByText("No events yet.")).toBeTruthy();
  });

  it("says progress is not connected yet, and shows no events, when the table is missing", async () => {
    const { transport, link } = fakeTransport();
    render(<TaskPage transport={transport} />);
    await sendInstruction("Summarise my inbox");

    link({ state: "notConnected", message: "Task progress is not connected yet. Nothing to show." });
    expect(screen.getByText("Task progress is not connected yet. Nothing to show.")).toBeTruthy();
    expect(screen.queryByText("No events yet.")).toBeNull();
    expect(screen.queryByText("Loading task progress...")).toBeNull();
  });

  it("renders progress rows as plain text in seq order, drops repeats, and never builds markup", async () => {
    const { transport, emit } = fakeTransport();
    const { container } = render(<TaskPage transport={transport} />);
    await sendInstruction("Summarise my inbox");

    const row = (seq: number, kind: "tool" | "message" | "status", text: string): TaskEvent => ({
      id: `progress:${seq}`,
      type: "progress",
      seq,
      kind,
      text,
    });
    emit(row(2, "message", "Second"));
    emit(row(1, "tool", "<img src=x onerror=alert(1)>"));
    emit(row(2, "message", "Second"));

    const items = Array.from(container.querySelectorAll(".event-stream li")).map((li) => li.textContent);
    expect(items).toEqual(["Tool: <img src=x onerror=alert(1)>", "Message: Second"]);
    expect(container.querySelector(".event-stream img")).toBeNull();
  });

  it("caps the rendered list and says so", async () => {
    const { transport, emitMany } = fakeTransport();
    const { container } = render(<TaskPage transport={transport} />);
    await sendInstruction("Long task");

    const backlog: TaskEvent[] = [];
    for (let seq = 1; seq <= 205; seq += 1) {
      backlog.push({ id: `progress:${seq}`, type: "progress", seq, kind: "status", text: `step ${seq}` });
    }
    emitMany(backlog);
    const items = container.querySelectorAll(".event-stream li");
    expect(items).toHaveLength(200);
    expect(items[0]?.textContent).toBe("Status update: step 6");
    expect(screen.getByText("Showing the latest 200 events.")).toBeTruthy();
  });

  it("follows the task's status from the database", async () => {
    const { transport, sync } = fakeTransport();
    render(<TaskPage transport={transport} />);
    await sendInstruction("Summarise my inbox");
    expect(screen.getByRole("status").textContent).toBe("Status: Queued");

    sync("paused");
    expect(screen.getByRole("status").textContent).toBe("Status: Paused");
    sync("completed");
    expect(screen.getByRole("status").textContent).toBe("Status: Completed");
  });
});

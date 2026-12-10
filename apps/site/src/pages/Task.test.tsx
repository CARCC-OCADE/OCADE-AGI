// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TaskPage } from "./Task";
import type { TaskTransport } from "../lib/task-transport";

vi.mock("../lib/supabase", () => ({ supabaseConfig: null, supabase: null }));

const TASK_ID = "11111111-2222-4333-8444-555555555555";
const DEVICES = [
  { id: "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee", name: "Desk", platform: "linux", last_seen_at: null },
  { id: "bbbbbbbb-bbbb-4ccc-8ddd-eeeeeeeeeeee", name: "Laptop", platform: "darwin", last_seen_at: null },
];

afterEach(cleanup);

function fakeTransport() {
  const start = vi.fn(async () => ({ taskId: TASK_ID }));
  const transport: TaskTransport = { start, control: vi.fn(async () => undefined), subscribe: () => () => undefined };
  return { transport, start };
}

describe("TaskPage", () => {
  it("starts the task on the chosen computer", async () => {
    const { transport, start } = fakeTransport();
    render(<TaskPage transport={transport} loadDevices={async () => DEVICES} />);
    await screen.findByRole("option", { name: "Laptop" });
    fireEvent.change(screen.getByLabelText("Computer"), { target: { value: DEVICES[1].id } });
    fireEvent.change(screen.getByLabelText("Instruction"), { target: { value: "list files" } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await waitFor(() => expect(start).toHaveBeenCalled());
    expect(start).toHaveBeenCalledWith(expect.objectContaining({ deviceId: DEVICES[1].id, instruction: "list files" }));
  });

  it("blocks Send and says so when no computer is connected", async () => {
    const { transport } = fakeTransport();
    render(<TaskPage transport={transport} loadDevices={async () => []} />);
    await screen.findByText(/No computer is connected/);
    fireEvent.change(screen.getByLabelText("Instruction"), { target: { value: "x" } });
    expect((screen.getByRole("button", { name: "Send" }) as HTMLButtonElement).disabled).toBe(true);
  });
});

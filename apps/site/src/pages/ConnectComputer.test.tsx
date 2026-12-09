// @vitest-environment jsdom
import { FunctionsFetchError, FunctionsHttpError } from "@supabase/supabase-js";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { companionDownload } from "../lib/companion";
import { DEVICE_COLUMNS, FUNCTION_DEVICE_PAIR, RPC_ISSUE_PAIRING_CODE } from "../lib/contracts";
import { ConnectComputer } from "./ConnectComputer";

const fake = vi.hoisted(() => ({
  client: {
    from: vi.fn(),
    rpc: vi.fn(),
    functions: { invoke: vi.fn() },
  },
}));

vi.mock("../lib/supabase", () => ({ supabase: fake.client }));

const DEVICE = { id: "device-1", name: "Living room PC", platform: "linux", status: "online", last_seen_at: null };

function mockDeviceList(result: { data: unknown; error: unknown }) {
  const order = vi.fn(() => Promise.resolve(result));
  const select = vi.fn(() => ({ order }));
  fake.client.from.mockReturnValue({ select });
  return { select, order };
}

async function getCode() {
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Get pairing code" }));
  });
}

beforeEach(() => {
  fake.client.from.mockReset();
  fake.client.rpc.mockReset();
  fake.client.functions.invoke.mockReset();
  mockDeviceList({ data: [DEVICE], error: null });
});

afterEach(cleanup);

describe("ConnectComputer", () => {
  it("lists the signed-in user's computers, selecting only the public device columns", async () => {
    const { select } = mockDeviceList({ data: [DEVICE], error: null });
    fake.client.from.mockReturnValue({ select });
    render(<ConnectComputer />);

    expect(await screen.findByText("Living room PC")).toBeTruthy();
    expect(fake.client.from).toHaveBeenCalledWith("jarvis_devices");
    expect(select).toHaveBeenCalledWith(DEVICE_COLUMNS);
  });

  it("says so when there are no computers yet", async () => {
    mockDeviceList({ data: [], error: null });
    render(<ConnectComputer />);
    expect(await screen.findByText("No computers yet. Get a pairing code above to add one.")).toBeTruthy();
  });

  it("reports a failure to load the computer list", async () => {
    mockDeviceList({ data: null, error: { message: "permission denied" } });
    render(<ConnectComputer />);
    expect((await screen.findByRole("alert")).textContent).toBe(
      "Could not load your computers. permission denied",
    );
  });

  it("links to the companion installer", async () => {
    render(<ConnectComputer />);
    const link = await screen.findByRole("link", { name: "Download the OCADE companion" });
    expect(link.getAttribute("href")).toBe(companionDownload.url);
  });

  it("issues the code through the website RPC, shows it, and reserves the computer with a body of exactly the code", async () => {
    fake.client.rpc.mockResolvedValue({ data: "482915", error: null });
    fake.client.functions.invoke.mockResolvedValue({ data: { device: { id: "device-2", name: "Desk" } }, error: null });
    render(<ConnectComputer />);
    await screen.findByText("Living room PC");
    await getCode();

    expect(fake.client.rpc).toHaveBeenCalledWith(RPC_ISSUE_PAIRING_CODE);
    const [name, options] = fake.client.functions.invoke.mock.calls[0];
    expect(name).toBe(FUNCTION_DEVICE_PAIR);
    expect(options).toStrictEqual({ body: { code: "482915" } });
    expect(screen.getByText("482915")).toBeTruthy();
    expect(screen.getByRole("status").textContent).toBe(
      'Reserved "Desk". It shows as paired once the companion uses the code.',
    );
  });

  it("says pairing is not connected yet when the code function is not set up, and calls nothing else", async () => {
    fake.client.rpc.mockResolvedValue({ data: null, error: { code: "PGRST202", message: "not found" } });
    render(<ConnectComputer />);
    await screen.findByText("Living room PC");
    await getCode();

    expect(screen.getByRole("alert").textContent).toBe(
      "Pairing is not connected yet. The pairing code service is not set up on this project, so no code was issued.",
    );
    expect(fake.client.functions.invoke).not.toHaveBeenCalled();
    expect(screen.queryByText(/Your pairing code/)).toBeNull();
  });

  it("rejects a code response that is not six digits without reserving anything", async () => {
    fake.client.rpc.mockResolvedValue({ data: "12", error: null });
    render(<ConnectComputer />);
    await screen.findByText("Living room PC");
    await getCode();

    expect(screen.getByRole("alert").textContent).toBe(
      "Pairing failed. The server did not return a code. No code was issued.",
    );
    expect(fake.client.functions.invoke).not.toHaveBeenCalled();
  });

  it("keeps the code visible and says it still works in the companion when reserving fails as not deployed", async () => {
    fake.client.rpc.mockResolvedValue({ data: "482915", error: null });
    fake.client.functions.invoke.mockResolvedValue({
      data: null,
      error: new FunctionsHttpError(new Response(null, { status: 404 })),
    });
    render(<ConnectComputer />);
    await screen.findByText("Living room PC");
    await getCode();

    expect(screen.getByRole("alert").textContent).toBe(
      "Reserving the computer is not connected yet. The ocade-device-pair service is not deployed, so nothing was changed. The code still works in the companion.",
    );
    expect(screen.getByText("482915")).toBeTruthy();
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("says reserving is not connected yet when the function cannot be reached", async () => {
    fake.client.rpc.mockResolvedValue({ data: "482915", error: null });
    fake.client.functions.invoke.mockResolvedValue({ data: null, error: new FunctionsFetchError({}) });
    render(<ConnectComputer />);
    await screen.findByText("Living room PC");
    await getCode();

    expect(screen.getByRole("alert").textContent).toMatch(/^Reserving the computer is not connected yet\. /);
  });

  it("reports an empty success response from the reservation as unconfirmed, with the code still usable", async () => {
    fake.client.rpc.mockResolvedValue({ data: "482915", error: null });
    fake.client.functions.invoke.mockResolvedValue({ data: {}, error: null });
    render(<ConnectComputer />);
    await screen.findByText("Living room PC");
    await getCode();

    expect(screen.getByRole("alert").textContent).toBe(
      "The server did not confirm the computer slot. The code still works in the companion.",
    );
  });
});

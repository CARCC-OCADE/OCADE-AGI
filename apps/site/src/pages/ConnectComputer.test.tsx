// @vitest-environment jsdom
import { FunctionsFetchError, FunctionsHttpError } from "@supabase/supabase-js";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { companionDownload } from "../lib/companion";
import { DEVICE_COLUMNS, FUNCTION_DEVICE_PAIR } from "../lib/contracts";
import { ConnectComputer } from "./ConnectComputer";

const fake = vi.hoisted(() => ({
  client: {
    from: vi.fn(),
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

async function submitCode(code: string) {
  fireEvent.change(screen.getByLabelText("Six-digit pairing code"), { target: { value: code } });
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Pair computer" }));
  });
}

beforeEach(() => {
  fake.client.from.mockReset();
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
    expect(await screen.findByText("No computers yet. Pair one with the code above.")).toBeTruthy();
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

  it("refuses a malformed code without calling the server", async () => {
    render(<ConnectComputer />);
    await screen.findByText("Living room PC");
    await submitCode("12ab");
    expect(screen.getByRole("alert").textContent).toBe(
      "Enter the six-digit code shown by OCADE on your computer. Spaces and dashes are fine.",
    );
    expect(fake.client.functions.invoke).not.toHaveBeenCalled();
  });

  it("pairs with the normalised six-digit code and reports the new computer", async () => {
    fake.client.functions.invoke.mockResolvedValue({ data: { device: { id: "device-2", name: "Desk" } }, error: null });
    render(<ConnectComputer />);
    await screen.findByText("Living room PC");
    await submitCode("123-456");

    expect(fake.client.functions.invoke).toHaveBeenCalledWith(FUNCTION_DEVICE_PAIR, { body: { code: "123456" } });
    expect(screen.getByRole("status").textContent).toBe("Paired Desk.");
  });

  it("sends a browser pairing request whose body is exactly the code", async () => {
    fake.client.functions.invoke.mockResolvedValue({ data: { device: { id: "device-2", name: "Desk" } }, error: null });
    render(<ConnectComputer />);
    await screen.findByText("Living room PC");
    await submitCode("123456");

    const [name, options] = fake.client.functions.invoke.mock.calls[0];
    expect(name).toBe(FUNCTION_DEVICE_PAIR);
    expect(options).toStrictEqual({ body: { code: "123456" } });
  });

  it("says pairing is not connected yet when the function is not deployed", async () => {
    fake.client.functions.invoke.mockResolvedValue({
      data: null,
      error: new FunctionsHttpError(new Response(null, { status: 404 })),
    });
    render(<ConnectComputer />);
    await screen.findByText("Living room PC");
    await submitCode("123456");

    expect(screen.getByRole("alert").textContent).toBe(
      "Pairing is not connected yet. The ocade-device-pair service is not deployed, so nothing was changed.",
    );
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("says pairing is not connected yet when the function cannot be reached", async () => {
    fake.client.functions.invoke.mockResolvedValue({ data: null, error: new FunctionsFetchError({}) });
    render(<ConnectComputer />);
    await screen.findByText("Living room PC");
    await submitCode("123456");

    expect(screen.getByRole("alert").textContent).toMatch(/^Pairing is not connected yet\. /);
  });

  it("reports an empty success response as a failed pairing", async () => {
    fake.client.functions.invoke.mockResolvedValue({ data: {}, error: null });
    render(<ConnectComputer />);
    await screen.findByText("Living room PC");
    await submitCode("123456");

    expect(screen.getByRole("alert").textContent).toBe(
      "Pairing failed. The server did not return a computer. Nothing was changed.",
    );
  });
});

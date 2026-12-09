// @vitest-environment jsdom
import { FunctionsHttpError } from "@supabase/supabase-js";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FUNCTION_PROVIDER_KEYS } from "../lib/contracts";
import { Settings } from "./Settings";

const fake = vi.hoisted(() => ({
  client: {
    functions: { invoke: vi.fn() },
  },
}));

vi.mock("../lib/supabase", () => ({ supabase: fake.client }));

function switchToOwnKey() {
  fireEvent.click(screen.getByRole("radio", { name: "Bring your own key" }));
}

async function submitKey(key: string) {
  fireEvent.change(screen.getByLabelText("API key"), { target: { value: key } });
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Save key" }));
  });
}

beforeEach(() => {
  fake.client.functions.invoke.mockReset();
});

afterEach(cleanup);

describe("Settings", () => {
  it("defaults to OCADE Managed models and asks for no key", () => {
    render(<Settings />);
    expect((screen.getByRole("radio", { name: "OCADE Managed (default)" }) as HTMLInputElement).checked).toBe(true);
    expect(screen.getByText("OCADE Managed uses models included with your plan. No key is needed.")).toBeTruthy();
    expect(screen.queryByLabelText("API key")).toBeNull();
  });

  it("shows the key form when the user brings their own key", async () => {
    render(<Settings />);
    switchToOwnKey();
    expect(screen.getByLabelText("Provider")).toBeTruthy();
    expect((screen.getByLabelText("API key") as HTMLInputElement).type).toBe("password");
  });

  it("refuses a key that is too short without calling the server", async () => {
    render(<Settings />);
    switchToOwnKey();
    await submitKey("short");
    expect(screen.getByRole("alert").textContent).toBe(
      "That key looks too short. Paste the full key from your provider.",
    );
    expect(fake.client.functions.invoke).not.toHaveBeenCalled();
  });

  it("saves the key to the provider function, clears the field and shows only the last four characters", async () => {
    fake.client.functions.invoke.mockResolvedValue({
      data: { provider: "anthropic", lastFour: "1234" },
      error: null,
    });
    render(<Settings />);
    switchToOwnKey();
    await submitKey("sk-test-abcd1234");

    expect(fake.client.functions.invoke).toHaveBeenCalledWith(FUNCTION_PROVIDER_KEYS, {
      body: { provider: "anthropic", apiKey: "sk-test-abcd1234" },
    });
    expect((screen.getByLabelText("API key") as HTMLInputElement).value).toBe("");
    expect(screen.getByRole("status").textContent).toMatch(/^Saved anthropic key ending \S+1234\.$/);
    expect(screen.getByRole("status").textContent).not.toContain("sk-test");
  });

  it("says the key service is not connected yet when the function is not deployed", async () => {
    fake.client.functions.invoke.mockResolvedValue({
      data: null,
      error: new FunctionsHttpError(new Response(null, { status: 404 })),
    });
    render(<Settings />);
    switchToOwnKey();
    await submitKey("sk-test-abcd1234");

    expect(screen.getByRole("alert").textContent).toBe(
      "Saving the key is not connected yet. The ocade-provider-keys service is not deployed, so nothing was changed.",
    );
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("reports an empty response instead of showing a saved state", async () => {
    fake.client.functions.invoke.mockResolvedValue({ data: null, error: null });
    render(<Settings />);
    switchToOwnKey();
    await submitKey("sk-test-abcd1234");

    expect(screen.getByRole("alert").textContent).toBe("The key was not saved. No response from the server.");
    expect(screen.queryByRole("status")).toBeNull();
  });
});

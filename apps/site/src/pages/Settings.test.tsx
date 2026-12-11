// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { Session } from "@supabase/supabase-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AuthContext, type AuthState } from "../auth/AuthProvider";
import { Settings } from "./Settings";

// The page runs on the site origin only; jsdom's origin is localhost, so the check is pinned open here.
vi.mock("../lib/origin", () => ({
  SITE_ORIGIN: "https://ocade.in",
  isOnSiteOrigin: () => true,
}));

vi.mock("../lib/supabase", () => ({
  supabaseConfig: { url: "https://mock-project.supabase.test", publishableKey: "sb_publishable_test" },
  supabase: null,
}));

const KEY = "sk-test-ABCDEFGHIJKLMNOP1234";
const FUNCTION_URL = "https://mock-project.supabase.test/functions/v1/ocade-provider-keys";

const signedIn: AuthState = {
  ready: true,
  configured: true,
  endedDeliberately: false,
  endSession: async () => undefined,
  session: {
    access_token: "test-access-token",
    user: { id: "11111111-1111-4111-8111-111111111111", email: "member@example.test" },
  } as unknown as Session,
};

type Method = "GET" | "POST" | "DELETE";
interface Reply {
  status: number;
  body: unknown;
}

/** Answers each method with its reply. A missing method fails the test loudly. */
function installFetch(replies: Partial<Record<Method, Reply>>) {
  const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
    const method = (init?.method ?? "GET") as Method;
    const reply = replies[method];
    if (!reply) throw new Error(`Unexpected ${method} request`);
    return new Response(JSON.stringify(reply.body), {
      status: reply.status,
      headers: { "Content-Type": "application/json" },
    });
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

function callsWith(fetchMock: ReturnType<typeof installFetch>, method: Method) {
  return fetchMock.mock.calls.filter(([, init]) => (init?.method ?? "GET") === method);
}

function renderSettings() {
  return render(
    <AuthContext.Provider value={signedIn}>
      <Settings />
    </AuthContext.Provider>,
  );
}

async function openByok() {
  fireEvent.click(screen.getByLabelText("Bring your own key"));
}

/** Opens BYOK and waits until the status check has finished and Save is usable. */
async function openReadyByok() {
  await openByok();
  await waitFor(() => expect((screen.getByRole("button", { name: "Save key" }) as HTMLButtonElement).disabled).toBe(false));
}

function keyInput(): HTMLInputElement {
  return screen.getByLabelText("Provider API key") as HTMLInputElement;
}

function typeKey(value: string) {
  fireEvent.change(keyInput(), { target: { value } });
}

const consoleMethods = ["log", "info", "warn", "error", "debug"] as const;

beforeEach(() => {
  for (const method of consoleMethods) vi.spyOn(console, method).mockImplementation(() => undefined);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Settings provider key", () => {
  it("shows only the last four characters of a key saved earlier", async () => {
    installFetch({ GET: { status: 200, body: { configured: true, lastFour: "9f2c" } } });
    renderSettings();
    await openByok();

    const notice = await screen.findByText(/A key is saved, ending/);
    expect(notice.textContent).toContain("9f2c");
    expect(document.body.innerHTML).not.toContain("sk-test");
  });

  it("saves a key with a body of only the key, then clears the field and shows the last four", async () => {
    const fetchMock = installFetch({
      GET: { status: 200, body: { configured: false } },
      POST: { status: 200, body: { configured: true, lastFour: "1234" } },
    });
    renderSettings();
    await openReadyByok();
    typeKey(KEY);
    fireEvent.click(screen.getByRole("button", { name: "Save key" }));

    const status = await screen.findByRole("status");
    expect(status.textContent).toBe("Key saved, ending ••••••••1234.");

    const [[url, init]] = callsWith(fetchMock, "POST");
    expect(url).toBe(FUNCTION_URL);
    expect(init?.headers).toMatchObject({ Authorization: "Bearer test-access-token" });
    expect(JSON.parse(String(init?.body))).toEqual({ key: KEY });

    expect(keyInput().value).toBe("");
    expect(document.body.innerHTML).not.toContain(KEY);
    for (const method of consoleMethods) expect(console[method]).not.toHaveBeenCalled();
  });

  it.each([
    // provider_* family, as the function handler in supabase/functions emits it today.
    { server: "provider_refused", status: 400, code: "BYOK_KEY_REJECTED", copy: /did not accept this key/ },
    { server: "provider_quota", status: 429, code: "BYOK_PROVIDER_QUOTA", copy: /no quota left/ },
    { server: "provider_unavailable", status: 503, code: "BYOK_PROVIDER_UNAVAILABLE", copy: /could not be reached/ },
    // BYOK_* family, as docs/model-registry.md names it. The refused key is 401 there.
    { server: "BYOK_KEY_REJECTED", status: 401, code: "BYOK_KEY_REJECTED", copy: /did not accept this key/ },
    { server: "BYOK_PROVIDER_QUOTA", status: 429, code: "BYOK_PROVIDER_QUOTA", copy: /no quota left/ },
    { server: "BYOK_PROVIDER_UNAVAILABLE", status: 503, code: "BYOK_PROVIDER_UNAVAILABLE", copy: /could not be reached/ },
    { server: "service_unavailable", status: 503, code: "BYOK_SAVE_FAILED", copy: /could not save your key/ },
    { server: "authentication_required", status: 401, code: "BYOK_ACCESS_UNCONFIRMED", copy: /could not confirm access/ },
  ])("shows $code with recovery copy when the server answers $server", async ({ server, status, code, copy }) => {
    installFetch({
      GET: { status: 200, body: { configured: false } },
      POST: { status, body: { error: server } },
    });
    renderSettings();
    await openReadyByok();
    typeKey(KEY);
    fireEvent.click(screen.getByRole("button", { name: "Save key" }));

    const alert = await screen.findByRole("alert");
    const [message, reference] = Array.from(alert.querySelectorAll("p")).map((p) => p.textContent ?? "");
    expect(reference).toBe(`Reference code: ${code}`);
    expect(message).toMatch(copy);
    expect(message.split(/(?<=\.)\s+/)).toHaveLength(2);
    expect(within(alert).getByRole("button", { name: "Copy error details" })).toBeTruthy();

    // The field is cleared even on failure, so the key is never left on the page.
    expect(keyInput().value).toBe("");
    expect(document.body.innerHTML).not.toContain(KEY);
    expect(screen.queryByRole("status")).toBeNull();
    for (const method of consoleMethods) expect(console[method]).not.toHaveBeenCalled();
  });

  it("treats a 401 BYOK_KEY_REJECTED as a rejected key, not as an access-gate failure", async () => {
    installFetch({
      GET: { status: 200, body: { configured: false } },
      POST: { status: 401, body: { error: "BYOK_KEY_REJECTED" } },
    });
    renderSettings();
    await openReadyByok();
    typeKey(KEY);
    fireEvent.click(screen.getByRole("button", { name: "Save key" }));

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Reference code: BYOK_KEY_REJECTED");
    expect(alert.textContent).not.toContain("BYOK_ACCESS_UNCONFIRMED");
  });

  it("gives an unknown or key-shaped error code the generic save copy, never the code text", async () => {
    installFetch({
      GET: { status: 200, body: { configured: false } },
      POST: { status: 400, body: { error: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmn" } },
    });
    renderSettings();
    await openReadyByok();
    typeKey(KEY);
    fireEvent.click(screen.getByRole("button", { name: "Save key" }));

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Reference code: BYOK_SAVE_FAILED");
    expect(alert.textContent).not.toContain("ABCDEFGHIJ");
  });

  it("maps an inherited object property name to the generic save copy", async () => {
    installFetch({
      GET: { status: 200, body: { configured: false } },
      POST: { status: 400, body: { error: "constructor" } },
    });
    renderSettings();
    await openReadyByok();
    typeKey(KEY);
    fireEvent.click(screen.getByRole("button", { name: "Save key" }));

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Reference code: BYOK_SAVE_FAILED");
  });

  it("does not blame an expired session when the account is outside the access gate on load", async () => {
    installFetch({ GET: { status: 401, body: { error: "authentication_required" } } });
    renderSettings();
    await openByok();

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Reference code: BYOK_ACCESS_UNCONFIRMED");
    expect(alert.textContent).not.toMatch(/session has ended|check your connection/i);
  });

  it("shows a calm not-enabled state, no error and no form, for an account outside the access gate", async () => {
    installFetch({ GET: { status: 403, body: { error: "feature_not_enabled" } } });
    renderSettings();
    await openByok();

    expect(await screen.findByText(/not enabled for your account yet/i)).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByRole("button", { name: "Save key" })).toBeNull();
  });

  it("disables Save while the status is unavailable and enables it after a retry succeeds", async () => {
    const fetchMock = installFetch({ GET: { status: 503, body: { error: "service_unavailable" } } });
    renderSettings();
    await openByok();

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("BYOK_STATUS_UNAVAILABLE");
    expect(alert.textContent).toContain("saving is turned off");
    const save = screen.getByRole("button", { name: "Save key" }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);

    fetchMock.mockImplementation(
      async () => new Response(JSON.stringify({ configured: false }), { status: 200, headers: { "Content-Type": "application/json" } }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect((screen.getByRole("button", { name: "Save key" }) as HTMLButtonElement).disabled).toBe(false));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it.each([
    { server: "provider_refused", status: 400, code: "BYOK_KEY_REJECTED" },
    { server: "BYOK_KEY_REJECTED", status: 401, code: "BYOK_KEY_REJECTED" },
    { server: "provider_quota", status: 429, code: "BYOK_PROVIDER_QUOTA" },
    { server: "BYOK_PROVIDER_UNAVAILABLE", status: 503, code: "BYOK_PROVIDER_UNAVAILABLE" },
  ])("copies the $code reference for $server, never the key", async ({ server, status, code }) => {
    const writeText = vi.fn(async (_text: string) => undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    installFetch({
      GET: { status: 200, body: { configured: false } },
      POST: { status, body: { error: server } },
    });
    renderSettings();
    await openReadyByok();
    typeKey(KEY);
    fireEvent.click(screen.getByRole("button", { name: "Save key" }));
    fireEvent.click(await screen.findByRole("button", { name: "Copy error details" }));

    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
    const copied = JSON.parse(writeText.mock.calls[0][0]) as { code: string; route: string; timestamp: string };
    expect(copied.code).toBe(code);
    expect(copied.timestamp).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(writeText.mock.calls[0][0]).not.toContain(KEY);
  });

  it("shows only the last four characters when the server echoes a longer suffix", async () => {
    installFetch({ GET: { status: 200, body: { configured: true, lastFour: KEY } } });
    renderSettings();
    await openByok();

    const notice = await screen.findByText(/A key is saved, ending/);
    expect(notice.textContent).toBe("A key is saved, ending ••••••••1234.");
    expect(document.body.innerHTML).not.toContain("ABCDEFGH");
    expect(document.body.innerHTML).not.toContain(KEY);
  });

  it("shows only the last four characters after a save whose answer carries a full key", async () => {
    installFetch({
      GET: { status: 200, body: { configured: false } },
      POST: { status: 200, body: { configured: true, lastFour: KEY } },
    });
    renderSettings();
    await openReadyByok();
    typeKey(KEY);
    fireEvent.click(screen.getByRole("button", { name: "Save key" }));

    const status = await screen.findByRole("status");
    expect(status.textContent).toBe("Key saved, ending ••••••••1234.");
    expect(document.body.innerHTML).not.toContain("ABCDEFGH");
    expect(keyInput().value).toBe("");
  });

  it("asks for a complete key before sending anything", async () => {
    const fetchMock = installFetch({ GET: { status: 200, body: { configured: false } } });
    renderSettings();
    await openReadyByok();
    typeKey("short");
    fireEvent.click(screen.getByRole("button", { name: "Save key" }));

    expect(await screen.findByText(/That is not a complete key/)).toBeTruthy();
    expect(callsWith(fetchMock, "POST")).toHaveLength(0);
  });

  it("revokes the saved key only after the confirm dialog is confirmed", async () => {
    const fetchMock = installFetch({
      GET: { status: 200, body: { configured: true, lastFour: "9f2c" } },
      DELETE: { status: 200, body: { configured: false } },
    });
    renderSettings();
    await openByok();
    fireEvent.click(await screen.findByRole("button", { name: "Remove key" }));

    const dialog = await screen.findByRole("dialog", { name: "Remove this provider key?" });
    expect(callsWith(fetchMock, "DELETE")).toHaveLength(0);
    fireEvent.click(within(dialog).getByRole("button", { name: "Remove key" }));

    await waitFor(() => expect(callsWith(fetchMock, "DELETE")).toHaveLength(1));
    const [[url, init]] = callsWith(fetchMock, "DELETE");
    expect(url).toBe(FUNCTION_URL);
    expect(init?.body).toBeUndefined();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.queryByText(/A key is saved/)).toBeNull();
  });

  it("keeps the saved key when the revoke dialog is cancelled", async () => {
    const fetchMock = installFetch({
      GET: { status: 200, body: { configured: true, lastFour: "9f2c" } },
    });
    renderSettings();
    await openByok();
    fireEvent.click(await screen.findByRole("button", { name: "Remove key" }));

    const dialog = await screen.findByRole("dialog", { name: "Remove this provider key?" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(callsWith(fetchMock, "DELETE")).toHaveLength(0);
    expect(screen.getByText(/A key is saved, ending/)).toBeTruthy();
  });

  it("explains that a failed removal leaves the key saved", async () => {
    installFetch({
      GET: { status: 200, body: { configured: true, lastFour: "9f2c" } },
      DELETE: { status: 503, body: { error: "service_unavailable" } },
    });
    renderSettings();
    await openByok();
    fireEvent.click(await screen.findByRole("button", { name: "Remove key" }));
    const dialog = await screen.findByRole("dialog", { name: "Remove this provider key?" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Remove key" }));

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("It is still saved");
    expect(alert.textContent).toContain("Reference code: BYOK_REVOKE_FAILED");
    expect(screen.getByText(/A key is saved, ending/)).toBeTruthy();
  });
});

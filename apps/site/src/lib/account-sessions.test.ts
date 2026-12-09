import { describe, expect, it } from "vitest";
import {
  listAccountSessions,
  revokeAccountSession,
  sessionIdFromAccessToken,
  SessionRpcError,
  type SessionRpcClient,
} from "./account-sessions";

const USER = "00000000-0000-4000-8000-000000000001";
const SESSION_A = "aaaaaaaa-0000-4000-8000-000000000001";
const SESSION_B = "bbbbbbbb-0000-4000-8000-000000000002";

interface Call {
  name: string;
  args: Record<string, unknown>;
}

/** A mocked Supabase client that records each RPC and answers from a script. */
function mockClient(answer: (call: Call) => { data: unknown; error: { message: string } | null }) {
  const calls: Call[] = [];
  const client: SessionRpcClient = {
    rpc(name, args) {
      const call = { name, args };
      calls.push(call);
      return Promise.resolve(answer(call));
    },
  };
  return { client, calls };
}

const ROW_A = {
  session_id: SESSION_A,
  created_at: "2026-12-01T10:00:00Z",
  last_seen_at: "2026-12-09T09:00:00Z",
  expires_at: "2026-12-31T10:00:00Z",
  assurance: "aal1",
  user_agent: "Firefox",
  ip_address: "203.0.113.4",
};

describe("listAccountSessions", () => {
  it("calls the list RPC with the user id and returns the rows", async () => {
    const { client, calls } = mockClient(() => ({ data: [ROW_A], error: null }));
    const sessions = await listAccountSessions(client, USER);
    expect(calls).toEqual([{ name: "ocade_list_account_sessions", args: { p_user_id: USER } }]);
    expect(sessions).toEqual([ROW_A]);
  });

  it("drops rows that are not shaped like a session", async () => {
    const { client } = mockClient(() => ({
      data: [ROW_A, { session_id: "not-a-uuid", created_at: "x" }, null, { session_id: SESSION_B }],
      error: null,
    }));
    const sessions = await listAccountSessions(client, USER);
    expect(sessions.map((session) => session.session_id)).toEqual([SESSION_A]);
  });

  it("throws the RPC's message when the call fails, so the page can offer a retry", async () => {
    const { client } = mockClient(() => ({ data: null, error: { message: "permission denied for function" } }));
    await expect(listAccountSessions(client, USER)).rejects.toBeInstanceOf(SessionRpcError);
  });

  it("refuses a response that is not a list", async () => {
    const { client } = mockClient(() => ({ data: { oops: true }, error: null }));
    await expect(listAccountSessions(client, USER)).rejects.toThrow("unexpected shape");
  });
});

describe("revokeAccountSession", () => {
  it("calls the revoke RPC with the user id and the session id", async () => {
    const { client, calls } = mockClient(() => ({ data: 1, error: null }));
    await expect(revokeAccountSession(client, USER, SESSION_A)).resolves.toBe(1);
    expect(calls).toEqual([
      { name: "ocade_revoke_account_session", args: { p_user_id: USER, p_session_id: SESSION_A } },
    ]);
  });

  it("reports zero removed rows as zero, not as an error", async () => {
    const { client } = mockClient(() => ({ data: 0, error: null }));
    await expect(revokeAccountSession(client, USER, SESSION_B)).resolves.toBe(0);
  });

  it("does not call the RPC with a malformed session id", async () => {
    const { client, calls } = mockClient(() => ({ data: 1, error: null }));
    await expect(revokeAccountSession(client, USER, "x; drop table")).rejects.toBeInstanceOf(SessionRpcError);
    expect(calls).toHaveLength(0);
  });

  it("surfaces a failed revoke with its message", async () => {
    const { client } = mockClient(() => ({ data: null, error: { message: "boom" } }));
    await expect(revokeAccountSession(client, USER, SESSION_A)).rejects.toThrow("boom");
  });
});

describe("sessionIdFromAccessToken", () => {
  function tokenWith(payload: object): string {
    const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
    return `${encode({ alg: "HS256" })}.${encode(payload)}.sig`;
  }

  it("reads the session_id claim", () => {
    expect(sessionIdFromAccessToken(tokenWith({ session_id: SESSION_A }))).toBe(SESSION_A);
  });

  it("returns null for a missing, malformed or non-uuid claim, and for a token that is not a JWT", () => {
    expect(sessionIdFromAccessToken(tokenWith({ sub: USER }))).toBeNull();
    expect(sessionIdFromAccessToken(tokenWith({ session_id: "nope" }))).toBeNull();
    expect(sessionIdFromAccessToken("not-a-jwt")).toBeNull();
    expect(sessionIdFromAccessToken("a.!!!.c")).toBeNull();
  });
});

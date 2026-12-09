import { describe, expect, it } from "vitest";
import { isServiceKey, readSupabaseConfig } from "./env";

function jwt(payload: Record<string, unknown>): string {
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  return `${encode({ alg: "HS256", typ: "JWT" })}.${encode(payload)}.sig`;
}

describe("isServiceKey", () => {
  it("flags secret-prefixed keys and service_role JWTs", () => {
    expect(isServiceKey("sb_secret_abc")).toBe(true);
    expect(isServiceKey(jwt({ role: "service_role" }))).toBe(true);
  });

  it("accepts publishable keys and anon JWTs", () => {
    expect(isServiceKey("sb_publishable_abc")).toBe(false);
    expect(isServiceKey(jwt({ role: "anon" }))).toBe(false);
    expect(isServiceKey("not-a-jwt")).toBe(false);
  });
});

describe("readSupabaseConfig", () => {
  it("returns the public URL and key when both are present", () => {
    expect(
      readSupabaseConfig({ VITE_SUPABASE_URL: "https://p.supabase.co", VITE_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_x" }),
    ).toEqual({ url: "https://p.supabase.co", publishableKey: "sb_publishable_x" });
  });

  it("refuses a bundle that would ship a service key", () => {
    expect(
      readSupabaseConfig({ VITE_SUPABASE_URL: "https://p.supabase.co", VITE_SUPABASE_PUBLISHABLE_KEY: "sb_secret_x" }),
    ).toBeNull();
  });

  it("returns null when a value is missing or the URL is malformed", () => {
    expect(readSupabaseConfig({ VITE_SUPABASE_URL: "https://p.supabase.co" })).toBeNull();
    expect(readSupabaseConfig({ VITE_SUPABASE_URL: "not a url", VITE_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_x" })).toBeNull();
  });
});

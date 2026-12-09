import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "vite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/**
 * Builds the real site once into a temporary folder and inspects the output. The build
 * reads VITE_ variables from the environment, so this suite sets a canary value for a
 * variable the site must not ship, and a value for each public Supabase setting.
 */

const SITE_ROOT = fileURLToPath(new URL("../", import.meta.url));
const PUBLIC_URL = "https://canary-project.supabase.test";
const PUBLIC_KEY = "sb_publishable_canary_for_build_test";
const PRIVATE_CANARY = "canary-private-value-7c1e9a";
const CANARY_VARIABLES = {
  VITE_SUPABASE_URL: PUBLIC_URL,
  VITE_SUPABASE_PUBLISHABLE_KEY: PUBLIC_KEY,
  VITE_NOT_PUBLIC_CANARY: PRIVATE_CANARY,
};

let outDir: string;
const savedEnv: Record<string, string | undefined> = {};

function readOutput(): Map<string, string> {
  const files = new Map<string, string>();
  for (const name of readdirSync(join(outDir, "assets"))) {
    if (/\.(js|css)$/.test(name)) files.set(`assets/${name}`, readFileSync(join(outDir, "assets", name), "utf8"));
  }
  files.set("index.html", readFileSync(join(outDir, "index.html"), "utf8"));
  return files;
}

beforeAll(async () => {
  for (const [key, value] of Object.entries(CANARY_VARIABLES)) {
    savedEnv[key] = process.env[key];
    process.env[key] = value;
  }
  outDir = mkdtempSync(join(tmpdir(), "ocade-site-build-"));
  await build({ root: SITE_ROOT, logLevel: "silent", build: { outDir, emptyOutDir: true } });
}, 120_000);

afterAll(() => {
  for (const [key, value] of Object.entries(savedEnv)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  if (outDir) rmSync(outDir, { recursive: true, force: true });
});

describe("production bundle", () => {
  it("ships the public Supabase URL, so the canary build is a real check", () => {
    const shipped = [...readOutput().values()].some((text) => text.includes(PUBLIC_URL));
    expect(shipped).toBe(true);
  });

  it("does not ship a VITE_ variable that is not a public Supabase setting", () => {
    for (const [name, text] of readOutput()) {
      // Compare a boolean so a failure names the file, not the whole minified bundle.
      expect(text.includes(PRIVATE_CANARY), `${name} contains a non-public VITE_ value`).toBe(false);
    }
  });
});

describe("static host headers", () => {
  it("ships a _headers file with frame, sniffing and referrer policy", () => {
    const headers = readFileSync(join(outDir, "_headers"), "utf8");
    expect(headers).toContain("Content-Security-Policy: frame-ancestors 'none'");
    expect(headers).toContain("X-Content-Type-Options: nosniff");
    expect(headers).toContain("Referrer-Policy: strict-origin-when-cross-origin");
  });

  it("keeps the build-time CSP meta tag, which the _headers file does not replace", () => {
    expect(readFileSync(join(outDir, "index.html"), "utf8")).toContain('http-equiv="Content-Security-Policy"');
  });
});

/**
 * Pure pairing rules: code hashing, the failure window and body parsing. No I/O, so the Node
 * tests exercise the same code the edge function runs.
 */
import { hexEqual, sha256Hex } from "../_shared/crypto.ts";
import { isRecord } from "../_shared/http.ts";

export const CODE_TTL_MS = 10 * 60 * 1000;
export const MAX_FAILURES = 5;
export const FAILURE_WINDOW_MS = 10 * 60 * 1000;
export const PLATFORMS = ["linux", "macos", "windows"] as const;

const CODE = /^[0-9]{6}$/;

export interface LivePairing {
  readonly id: string;
  readonly userId: string;
  readonly salt: string;
  readonly hash: string;
}

export interface FailureWindow {
  readonly failures: number;
  readonly startedAt: Date;
}

export function codeHash(salt: string, code: string): Promise<string> {
  return sha256Hex(`${salt}:${code}`);
}

/**
 * The live pairing whose salted hash equals this code, or null. Every row is compared, with no early
 * exit, so the time taken does not reveal which row matched.
 */
export async function matchPairing(code: string, rows: readonly LivePairing[]): Promise<LivePairing | null> {
  let found: LivePairing | null = null;

  for (const row of rows) {
    if (hexEqual(await codeHash(row.salt, code), row.hash)) {found = row;}
  }

  return found;
}

/** Same boundary as ocade_device_pair_record_failure: the window is open up to and including its end. */
export function isThrottled(window: FailureWindow | null, now: Date): boolean {
  if (!window) {return false;}

  return window.failures >= MAX_FAILURES && now.getTime() - window.startedAt.getTime() <= FAILURE_WINDOW_MS;
}

export interface CompleteInput {
  readonly code: string;
  readonly deviceName: string;
  readonly platform: (typeof PLATFORMS)[number];
}

/** Parses the companion's completion body. Unknown fields are ignored. Returns null when invalid. */
export function parseCompleteBody(value: unknown): CompleteInput | null {
  if (!isRecord(value)) {return null;}

  const { code, device_name: name, platform } = value;

  if (typeof code !== "string" || !CODE.test(code)) {return null;}
  if (typeof name !== "string" || name.trim().length < 1 || name.trim().length > 64) {return null;}
  if (typeof platform !== "string" || !(PLATFORMS as readonly string[]).includes(platform)) {return null;}

  return { code, deviceName: name.trim(), platform: platform as (typeof PLATFORMS)[number] };
}

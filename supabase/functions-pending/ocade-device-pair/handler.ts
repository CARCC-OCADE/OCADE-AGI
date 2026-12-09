/**
 * ocade-device-pair request handler.
 *
 *   POST /start     (site, user JWT)  issues a six-digit code, valid for ten minutes
 *   POST /complete  (companion)       exchanges the code for a device token. The bare function
 *                                     root is an alias, because the companion posts there.
 *
 * Dependencies are injected so the Node tests drive the same handler the edge function runs.
 */
import { sha256Hex } from "../_shared/crypto.ts";
import { bearerToken, clientAddress, fail, json, originAllowed, preflight, readJson } from "../_shared/http.ts";
import {
  CODE_TTL_MS,
  codeHash,
  isThrottled,
  matchPairing,
  parseCompleteBody,
  type FailureWindow,
  type LivePairing,
} from "./pairing.ts";

const METHODS = "POST, OPTIONS";
const START_ATTEMPTS = 10;

export interface PairStore {
  livePairings(now: Date): Promise<LivePairing[]>;
  insertPairing(row: { userId: string; salt: string; hash: string; expiresAt: Date }): Promise<void>;
  /** Guarded: true only when the pairing was unconsumed and unexpired, and is now consumed. */
  consumePairing(id: string, now: Date): Promise<boolean>;
  createDevice(userId: string, name: string, platform: string): Promise<string>;
  deleteDevice(deviceId: string): Promise<void>;
  insertToken(deviceId: string, userId: string, tokenHash: string): Promise<void>;
  failureWindow(clientHash: string): Promise<FailureWindow | null>;
  recordFailure(clientHash: string): Promise<void>;
}

export interface PairDeps {
  readonly store: PairStore;
  verifyUser(token: string): Promise<string | null>;
  now(): Date;
  randomCode(): string;
  randomSalt(): string;
  randomToken(): string;
}

type Route = "start" | "complete";

/** Maps the request path to a route. The function name is stripped, so tests can pass a bare path. */
function routeOf(pathname: string): Route | null {
  const tail = pathname.replace(/^.*?\/ocade-device-pair(?=\/|$)/, "").replace(/\/+$/, "");

  if (tail === "/start") {return "start";}
  if (tail === "" || tail === "/complete") {return "complete";}

  return null;
}

export async function handleDevicePair(request: Request, deps: PairDeps): Promise<Response> {
  const route = routeOf(new URL(request.url).pathname);

  if (!route) {return fail(404, "not_found", METHODS);}
  if (request.method === "OPTIONS") {return preflight(METHODS);}
  if (!originAllowed(request, route === "start")) {return fail(403, "origin_not_allowed", METHODS);}
  if (request.method !== "POST") {return fail(405, "method_not_allowed", METHODS);}

  return route === "start" ? await start(request, deps) : await complete(request, deps);
}

/** Draws a code no live pairing already matches, so a completion can name exactly one account. */
async function freshCode(deps: PairDeps, live: LivePairing[]): Promise<string | null> {
  for (let attempt = 0; attempt < START_ATTEMPTS; attempt++) {
    const code = deps.randomCode();

    if (!(await matchPairing(code, live))) {return code;}
  }

  return null;
}

async function start(request: Request, deps: PairDeps): Promise<Response> {
  const token = bearerToken(request);
  const userId = token ? await deps.verifyUser(token) : null;

  if (!userId) {return fail(401, "authentication_required", METHODS);}

  const now = deps.now();
  const code = await freshCode(deps, await deps.store.livePairings(now));

  if (!code) {return fail(503, "service_unavailable", METHODS);}

  const salt = deps.randomSalt();
  const expiresAt = new Date(now.getTime() + CODE_TTL_MS);

  await deps.store.insertPairing({ userId, salt, hash: await codeHash(salt, code), expiresAt });

  return json(200, { code, expires_at: expiresAt.toISOString() }, METHODS);
}

async function complete(request: Request, deps: PairDeps): Promise<Response> {
  const parsed = await readJson(request);

  if (!parsed.ok) {
    return parsed.status === 413 ? fail(413, "request_too_large", METHODS) : fail(400, "invalid_request", METHODS);
  }

  const input = parseCompleteBody(parsed.value);

  if (!input) {return fail(400, "invalid_request", METHODS);}

  const now = deps.now();
  const client = await sha256Hex(clientAddress(request));
  const window = await deps.store.failureWindow(client);

  if (isThrottled(window, now)) {return fail(429, "too_many_attempts", METHODS);}

  const match = await matchPairing(input.code, await deps.store.livePairings(now));

  if (!match || !(await deps.store.consumePairing(match.id, now))) {
    await deps.store.recordFailure(client);

    return fail(401, "invalid_code", METHODS);
  }

  const deviceId = await deps.store.createDevice(match.userId, input.deviceName, input.platform);
  const token = deps.randomToken();

  try {
    await deps.store.insertToken(deviceId, match.userId, await sha256Hex(token));
  } catch (error) {
    await deps.store.deleteDevice(deviceId);
    throw error;
  }

  return json(200, { device_id: deviceId, token }, METHODS);
}

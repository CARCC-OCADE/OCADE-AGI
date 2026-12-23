// OAuth 2.1 for plugins: how OCADE signs a person in to another service's MCP server, as the MCP authorization
// spec describes it. Discovery (RFC 9728, RFC 8414), dynamic client registration (RFC 7591), PKCE with S256
// (RFC 7636), resource indicators (RFC 8707), issuer check (RFC 9207), refresh and revocation (RFC 7009).
// No database or environment access here, so the whole flow can be tested against a fake service.
// deno-lint-ignore-file no-explicit-any

export const REDIRECT = "https://ocade.in/plugins/callback";
const MAX_JSON = 200_000;

export type Service = {
  resource: string;
  issuer: string;
  authorize: string;
  token: string;
  register?: string;
  revoke?: string;
  scopes: string[];
  auth: string[];
  issInResponse: boolean;
};
export type Client = { id: string; secret?: string };
export type Tokens = { access: string; refresh?: string; expiresAt?: number; scope?: string };

/** Refuses anything but a public https address, so a plugin cannot point this function at a private network. */
export function publicHttps(raw: string): URL | null {
  try {
    const url = new URL(raw);
    const host = url.hostname.toLowerCase().replace(/\.$/, "");
    if (url.protocol !== "https:" || url.username || url.password) return null;
    if (!host.includes(".") || /\.(local|internal|localhost|home|lan|arpa)$/.test(host)) return null;
    if (/^[\d.]+$/.test(host) || host.includes(":") || host.startsWith("[")) return null; // IP literals
    return url;
  } catch {
    return null;
  }
}

const b64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
export const random = (bytes = 32) => b64url(crypto.getRandomValues(new Uint8Array(bytes)));
export const challenge = async (verifier: string) => b64url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))));

async function json(url: string, init: RequestInit = {}): Promise<any | null> {
  if (!publicHttps(url)) return null;
  const response = await fetch(url, { ...init, redirect: "error", signal: AbortSignal.timeout(12_000) });
  const text = (await response.text()).slice(0, MAX_JSON);
  if (!response.ok) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
const quiet = (url: string) => json(url, { headers: { Accept: "application/json" } }).catch(() => null);

/** `base` with a well-known name placed before its path, as RFC 8414 and RFC 9728 put it. */
const wellKnown = (base: URL, name: string) => {
  const path = base.pathname.replace(/\/$/, "");
  return [...new Set([`${base.origin}/.well-known/${name}${path}`, `${base.origin}/.well-known/${name}`])];
};
const list = (value: unknown) => Array.isArray(value) ? value.filter((x): x is string => typeof x === "string") : [];

/** What the MCP server says about itself (RFC 9728), or null. */
async function resourceMetadata(server: URL, hinted?: string): Promise<any | null> {
  for (const url of [hinted, ...wellKnown(server, "oauth-protected-resource")]) {
    const meta: any = url ? await quiet(url) : null;
    // A document that names another origin as its resource describes some other server.
    if (meta) return meta.resource && publicHttps(String(meta.resource))?.origin !== server.origin ? null : meta;
  }
  return null;
}

// GitHub signs people in with a classic OAuth app and does not publish its endpoints everywhere.
const GITHUB = { issuer: "https://github.com/login/oauth",
  authorization_endpoint: "https://github.com/login/oauth/authorize", token_endpoint: "https://github.com/login/oauth/access_token",
  code_challenge_methods_supported: ["S256"], token_endpoint_auth_methods_supported: ["client_secret_post"] };
const sameUrl = (a: string, b: string) => a.replace(/\/$/, "") === b.replace(/\/$/, "");

/** What the authorization server says about itself (RFC 8414 or OpenID), or null. */
async function issuerMetadata(issuer: URL): Promise<any | null> {
  if (sameUrl(issuer.href, GITHUB.issuer)) return GITHUB;
  for (const url of [...wellKnown(issuer, "oauth-authorization-server"), ...wellKnown(issuer, "openid-configuration"),
    issuer.href.replace(/\/$/, "") + "/.well-known/openid-configuration"]) {
    const as: any = await quiet(url);
    if (as?.authorization_endpoint && as?.token_endpoint) return as;
  }
  return null;
}
const point = (value: unknown) => typeof value === "string" ? publicHttps(value)?.href : undefined;

/** Finds the sign-in service of an MCP server. `challengeHeader` is the WWW-Authenticate header of its 401. */
export async function discover(server: URL, challengeHeader = ""): Promise<Service | null> {
  const meta = await resourceMetadata(server, /resource_metadata="?([^",\s]+)/i.exec(challengeHeader)?.[1]);
  // Servers from before RFC 9728 are their own authorization server.
  const issuer = publicHttps(list(meta?.authorization_servers)[0] ?? server.origin);
  const as = issuer && await issuerMetadata(issuer);
  if (!as) return null;
  const authorize = point(as.authorization_endpoint), token = point(as.token_endpoint);
  const methods = list(as.code_challenge_methods_supported);
  if (!authorize || !token || (methods.length && !methods.includes("S256"))) return null;
  if (as.issuer && meta && !sameUrl(String(as.issuer), issuer.href)) return null;
  const wanted = /scope="([^"]+)"/i.exec(challengeHeader)?.[1]?.split(" ");
  return {
    resource: String(meta?.resource ?? server.href),
    issuer: String(as.issuer ?? issuer.href),
    authorize, token, register: point(as.registration_endpoint), revoke: point(as.revocation_endpoint),
    scopes: (wanted ?? list(meta?.scopes_supported)).slice(0, 40),
    auth: list(as.token_endpoint_auth_methods_supported),
    issInResponse: as.authorization_response_iss_parameter_supported === true,
  };
}

/** Registers OCADE with a service that lets apps introduce themselves. Null when it does not. */
export async function register(service: Service): Promise<Client | null> {
  if (!service.register) return null;
  const method = !service.auth.length || service.auth.includes("none") ? "none"
    : service.auth.includes("client_secret_post") ? "client_secret_post" : "client_secret_basic";
  const reply = await json(service.register, {
    method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({
      client_name: "OCADE", client_uri: "https://ocade.in", logo_uri: "https://ocade.in/investor-assets/icon-512.png",
      redirect_uris: [REDIRECT], grant_types: ["authorization_code", "refresh_token"], response_types: ["code"],
      token_endpoint_auth_method: method, ...(service.scopes.length ? { scope: service.scopes.join(" ") } : {}),
    }),
  });
  return typeof reply?.client_id === "string" ? { id: reply.client_id, secret: typeof reply.client_secret === "string" ? reply.client_secret : undefined } : null;
}

export function authorizeUrl(service: Service, client: Client, state: string, codeChallenge: string): string {
  const url = new URL(service.authorize);
  const values: Record<string, string> = { response_type: "code", client_id: client.id, redirect_uri: REDIRECT, state,
    code_challenge: codeChallenge, code_challenge_method: "S256", resource: service.resource };
  if (service.scopes.length) values.scope = service.scopes.join(" ");
  for (const [key, value] of Object.entries(values)) url.searchParams.set(key, value);
  return url.href;
}

async function form(url: string, service: Service, client: Client, values: Record<string, string>): Promise<any> {
  if (!publicHttps(url)) throw new Error("oauth_failed");
  const headers: Record<string, string> = { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" };
  const body = new URLSearchParams(values);
  const post = !client.secret || service.auth.includes("client_secret_post");
  if (post) {
    body.set("client_id", client.id);
    if (client.secret) body.set("client_secret", client.secret);
  } else headers.Authorization = "Basic " + btoa(encodeURIComponent(client.id) + ":" + encodeURIComponent(client.secret!));
  const response = await fetch(url, { method: "POST", headers, body, redirect: "error", signal: AbortSignal.timeout(15_000) });
  const text = (await response.text()).slice(0, MAX_JSON);
  let reply: any = {};
  try {
    reply = JSON.parse(text || "{}");
  } catch { /* handled as a failure below */ }
  // GitHub answers a refused code with 200 and an error field.
  if (!response.ok || reply.error) throw new Error(reply.error === "invalid_grant" || reply.error === "bad_verification_code" ? "invalid_grant" : "oauth_failed");
  return reply;
}
function tokens(reply: any, now: number, previous?: string): Tokens {
  if (typeof reply.access_token !== "string" || (reply.token_type && !/^bearer$/i.test(reply.token_type))) throw new Error("oauth_failed");
  const seconds = Number(reply.expires_in);
  return { access: reply.access_token, refresh: typeof reply.refresh_token === "string" ? reply.refresh_token : previous,
    expiresAt: seconds > 0 ? now + seconds * 1000 : undefined, scope: typeof reply.scope === "string" ? reply.scope : undefined };
}

export const exchange = async (service: Service, client: Client, code: string, verifier: string, now = Date.now()): Promise<Tokens> =>
  tokens(await form(service.token, service, client, { grant_type: "authorization_code", code, redirect_uri: REDIRECT, code_verifier: verifier, resource: service.resource }), now);

export const refresh = async (service: Service, client: Client, token: string, now = Date.now()): Promise<Tokens> =>
  tokens(await form(service.token, service, client, { grant_type: "refresh_token", refresh_token: token, resource: service.resource }), now, token);

/** Tells the service to forget the sign-in. Best effort: removing the plugin must work even when this fails. */
export async function revoke(service: Service, client: Client, t: Tokens): Promise<void> {
  if (!service.revoke) return;
  await form(service.revoke, service, client, { token: t.refresh ?? t.access, token_type_hint: t.refresh ? "refresh_token" : "access_token" }).catch(() => {});
}

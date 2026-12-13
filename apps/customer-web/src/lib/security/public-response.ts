/**
 * Response hardening shared by every HTML and API response. Reconstructed from
 * `src/lib/security/public-response.ts` (bundle `__index.mjs`, `_ssr/ssr.mjs`).
 *
 * It reduces the blast radius of injection, framing and permission mistakes. It
 * does not, and must not claim to, stop anyone inspecting client code.
 */
import { getSupabaseBrowserConfiguration } from "../../integrations/supabase/configuration";
import { isolationHeadersFor } from "./isolation";

/** The Supabase origin, if configured, so `connect-src` allows exactly this project. */
function connectSources(): string {
  const sources = ["'self'", "blob:", "https://cloudflareinsights.com"];
  const configured = getSupabaseBrowserConfiguration().url;
  if (configured) {
    try {
      const { origin, host, protocol } = new URL(configured);
      sources.push(origin);
      // Realtime opens a WebSocket to the same host, and `https` does not cover `wss`.
      sources.push(`${protocol === "https:" ? "wss" : "ws"}://${host}`);
    } catch {
      /* an unparseable URL adds nothing; the client refuses to start without a valid one */
    }
  }
  return `connect-src ${sources.join(" ")}`;
}

function loopbackBackend(): boolean {
  const configured = getSupabaseBrowserConfiguration().url;
  try {
    const { protocol, hostname } = new URL(configured ?? "");
    return protocol === "http:" && (hostname === "127.0.0.1" || hostname === "localhost");
  } catch {
    return false;
  }
}

export function appCsp(): string {
  return [
    "default-src 'self'",
    "base-uri 'self'",
    "object-src 'none'",
    "frame-ancestors 'none'",
    "form-action 'self'",
    "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' blob: https://static.cloudflareinsights.com/beacon.min.js https://static.cloudflareinsights.com/beacon.min.js/",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    connectSources(),
    "worker-src 'self' blob:",
    "media-src 'self' blob: data:",
    ...(loopbackBackend() ? [] : ["upgrade-insecure-requests"]),
  ].join("; ");
}

export function defaultSecurityHeaders(): Record<string, string> {
  return {
    "content-security-policy": appCsp(),
    "strict-transport-security": "max-age=31536000",
    "cross-origin-opener-policy": "same-origin-allow-popups",
    "cross-origin-resource-policy": "same-origin",
    "origin-agent-cluster": "?1",
    "permissions-policy": "camera=(self), microphone=(self), geolocation=(), payment=(self), usb=(), browsing-topics=()",
    "referrer-policy": "strict-origin-when-cross-origin",
    "x-content-type-options": "nosniff",
    "x-frame-options": "DENY",
  };
}

/** Keep the response status and body; set only the headers the response has not set, except isolation,
 * which is a routing decision and always overrides. Omitting `pathname` yields the non-isolated defaults. */
export function withPublicSecurityHeaders(response: Response, pathname?: string): Response {
  const headers = new Headers(response.headers);
  for (const [name, value] of Object.entries(defaultSecurityHeaders())) {
    if (!headers.has(name)) headers.set(name, value);
  }
  const isolation = isolationHeadersFor(pathname ?? "/");
  headers.set("cross-origin-opener-policy", isolation["cross-origin-opener-policy"]);
  const coep = isolation["cross-origin-embedder-policy"];
  if (coep) headers.set("cross-origin-embedder-policy", coep);
  else headers.delete("cross-origin-embedder-policy");
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

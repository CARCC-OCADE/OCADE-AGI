/**
 * Service-role plumbing for the companion model function.
 *
 * Copied from the deployed functions so the behaviour is the same, not re-derived:
 *   - platformKey: ocade-provider-keys v2 (index.ts), with its legacy fallbacks.
 *   - createServiceClient: ocade-provider-keys v2 transport.ts (credentialRpc) and
 *     ocade-intelligence v16 index.ts. The service key travels in the apikey header. A
 *     legacy JWT-format service key is also sent as a Bearer token; sb_secret_ keys never are.
 *
 * The fetch and environment are passed in, so a test can run the same code without a network.
 */

export type EnvGetter = (name: string) => string | undefined;
export type Fetch = (input: string, init?: RequestInit) => Promise<Response>;

export interface ServiceClient {
  /** POST /rest/v1/rpc/<name>. Throws on a non-2xx answer; the message never carries the response body. */
  rpc(name: string, body: Record<string, unknown>): Promise<unknown>;
  /** GET /rest/v1/<pathAndQuery>. The caller supplies the query; interpolate only validated values. */
  get(pathAndQuery: string): Promise<unknown>;
}

export function platformKey(env: EnvGetter, plural: string, singular: string, legacy: string): string {
  let named = "";

  try {
    named = JSON.parse(env(plural) ?? "{}").default ?? "";
  } catch {
    /* The runtime may only expose the singular or legacy names. */
  }

  return named || env(singular) || env(legacy) || "";
}

export function serviceHeaders(serviceKey: string): Record<string, string> {
  return {
    apikey: serviceKey,
    ...(serviceKey.startsWith("sb_secret_") ? {} : { Authorization: `Bearer ${serviceKey}` }),
  };
}

export function createServiceClient(url: string, serviceKey: string, fetchImpl: Fetch): ServiceClient {
  return {
    async rpc(name, body) {
      const response = await fetchImpl(`${url}/rest/v1/rpc/${name}`, {
        method: "POST",
        headers: { ...serviceHeaders(serviceKey), "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(10_000),
      });

      if (!response.ok) {throw new Error("Service operation unavailable");}

      return response.status === 204 ? null : response.json();
    },

    async get(pathAndQuery) {
      const response = await fetchImpl(`${url}/rest/v1/${pathAndQuery}`, {
        headers: { ...serviceHeaders(serviceKey), Accept: "application/json" },
        signal: AbortSignal.timeout(10_000),
      });

      if (!response.ok) {throw new Error("Service read unavailable");}

      return response.json();
    },
  };
}

/**
 * One service-role call to a PostgREST RPC.
 *
 * The key travels in headers and never in the URL or the body. A legacy
 * service-role JWT still needs the bearer header on older projects; an
 * `sb_secret_` key must not be presented as a bearer JWT.
 */
export function serviceRpc(
  url: string,
  serviceKey: string,
  name: string,
  body: Record<string, unknown>,
  transport: typeof fetch = fetch,
  timeoutMs = 10_000,
): Promise<Response> {
  return transport(`${url}/rest/v1/rpc/${name}`, {
    method: "POST",
    headers: {
      apikey: serviceKey,
      "Content-Type": "application/json",
      ...(serviceKey.startsWith("sb_secret_") ? {} : { Authorization: `Bearer ${serviceKey}` }),
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
}

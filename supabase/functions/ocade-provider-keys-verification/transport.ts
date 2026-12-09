/** Keep server credentials in headers and accept PostgREST's empty void response. */
export async function credentialRpc(url: string, serviceKey: string, name: string,
  body: Record<string, unknown>, transport: typeof fetch = fetch): Promise<unknown> {
  const response = await transport(`${url}/rest/v1/rpc/${name}`, { method: 'POST',
    headers: { apikey: serviceKey, 'Content-Type': 'application/json',
      ...(!serviceKey.startsWith('sb_secret_') ? { Authorization: `Bearer ${serviceKey}` } : {}) },
    body: JSON.stringify(body), signal: AbortSignal.timeout(10000) })

  if (!response.ok) {throw new Error('Credential operation unavailable')}

  return response.status === 204 ? null : response.json()
}

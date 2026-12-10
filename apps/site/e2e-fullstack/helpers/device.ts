import { apiUrl, publishableKey } from "./env";

/** What the companion does (apps/companion/companion/pairing.py): POST the code with only the apikey header. */
export async function completePairing(code: string, deviceName: string): Promise<{ status: number; deviceId?: string; token?: string }> {
  const response = await fetch(`${apiUrl()}/functions/v1/ocade-device-pair`, {
    method: "POST",
    headers: { apikey: publishableKey(), "Content-Type": "application/json" },
    body: JSON.stringify({ code, device_name: deviceName, platform: "linux" }),
  });
  if (response.status !== 200) return { status: response.status };
  const body = (await response.json()) as { device_id: string; token: string };
  return { status: 200, deviceId: body.device_id, token: body.token };
}

/** Device-side call to ocade-device-tasks with the device token (never logged). */
export async function deviceTasks(token: string, path: string, init: { method?: string; body?: unknown } = {}): Promise<{ status: number; body: unknown }> {
  const response = await fetch(`${apiUrl()}/functions/v1/ocade-device-tasks${path}`, {
    method: init.method ?? "GET",
    headers: { apikey: publishableKey(), Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
  });
  return { status: response.status, body: await response.json().catch(() => null) };
}

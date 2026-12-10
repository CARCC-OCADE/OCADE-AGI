import { adminKey, apiUrl, publishableKey } from "./env";

function adminHeaders(): Record<string, string> {
  const key = adminKey();
  return {
    apikey: key,
    ...(key.startsWith("sb_secret_") ? {} : { Authorization: `Bearer ${key}` }),
    "Content-Type": "application/json",
  };
}

export interface SeededUser {
  id: string;
  email: string;
}

/** Creates a confirmed user through the auth admin API. Each journey seeds its own. */
export async function createUser(
  email: string,
  options: { password?: string; appMetadata?: Record<string, unknown> } = {},
): Promise<SeededUser> {
  const response = await fetch(`${apiUrl()}/auth/v1/admin/users`, {
    method: "POST",
    headers: adminHeaders(),
    body: JSON.stringify({
      email,
      email_confirm: true,
      ...(options.password ? { password: options.password } : {}),
      ...(options.appMetadata ? { app_metadata: options.appMetadata } : {}),
    }),
  });
  if (!response.ok) throw new Error(`admin create user failed: HTTP ${response.status}`);
  const body = (await response.json()) as { id: string };
  return { id: body.id, email };
}

export async function findUserByEmail(email: string): Promise<{ id: string } | null> {
  const response = await fetch(`${apiUrl()}/auth/v1/admin/users?per_page=1000`, { headers: adminHeaders() });
  if (!response.ok) throw new Error(`admin list users failed: HTTP ${response.status}`);
  const body = (await response.json()) as { users: { id: string; email?: string }[] };
  return body.users.find((user) => user.email?.toLowerCase() === email.toLowerCase()) ?? null;
}

export async function deleteUser(id: string): Promise<void> {
  await fetch(`${apiUrl()}/auth/v1/admin/users/${id}`, { method: "DELETE", headers: adminHeaders() });
}

/** Service-role read of a table through PostgREST. */
export async function restGet<T = Record<string, unknown>>(pathAndQuery: string): Promise<T[]> {
  const response = await fetch(`${apiUrl()}/rest/v1/${pathAndQuery}`, { headers: adminHeaders() });
  if (!response.ok) throw new Error(`REST read ${pathAndQuery.split("?")[0]} failed: HTTP ${response.status}`);
  return (await response.json()) as T[];
}

/** HTTP status of a password grant; used to prove a password reset really changed the password. */
export async function passwordGrantStatus(email: string, password: string): Promise<number> {
  const response = await fetch(`${apiUrl()}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: publishableKey(), "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  return response.status;
}

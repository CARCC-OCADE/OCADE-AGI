/**
 * Stands in for npm:@supabase/supabase-js in the Node boot test. Records each createClient call in
 * globalThis.__createClientCalls so the test can see which URL and key index.ts booted with.
 * Nothing here reaches the network.
 */
export function createClient(url, key) {
  globalThis.__createClientCalls.push({ url, key });

  return { auth: { getUser: async () => ({ data: { user: null }, error: new Error("stub") }) } };
}

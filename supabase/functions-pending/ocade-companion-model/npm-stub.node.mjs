/**
 * Stands in for npm:@supabase/supabase-js in the Node harness. The fake Auth answer comes from
 * globalThis.__fakeGetUser, which the harness sets. Nothing here reaches the network.
 */
export function createClient() {
  return {
    auth: {
      getUser: async (token) => globalThis.__fakeGetUser(token),
    },
  };
}

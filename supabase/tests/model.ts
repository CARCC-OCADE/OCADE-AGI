// Preloaded into the function under test: the AI provider is played by the test, everything else stays real.
const real = globalThis.fetch;
globalThis.fetch = ((input: string | URL | Request, init?: RequestInit) => {
  const url = String(input instanceof Request ? input.url : input);
  if (url.includes("generativelanguage.googleapis.com")) return real(Deno.env.get("TEST_MODEL")!, { method: "POST", body: init?.body });
  if (url.startsWith("https://fcm.googleapis.com/")) return real(Deno.env.get("TEST_PUSH")! + "?to=" + encodeURIComponent(url), init);
  return real(input, init);
}) as typeof fetch;

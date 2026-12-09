import { FunctionsFetchError, FunctionsHttpError, FunctionsRelayError } from "@supabase/supabase-js";

/**
 * Turns a failed edge-function call into a sentence the user can act on.
 *
 * Until a function is deployed, the gateway answers 404, or the browser cannot
 * reach it at all (a missing function often has no CORS headers, so it surfaces
 * as a fetch error). Both read as "not connected yet", never as a generic failure.
 * A 404 from a deployed function is treated the same way; no contract in
 * supabase/functions-pending uses 404, so that approximation is safe for now.
 *
 * Only the 404 case claims nothing changed. A 500 or a dropped connection can leave
 * a partial result, so those messages make no claim about state.
 */
export function describeFunctionFailure(feature: string, functionName: string, err: unknown): string {
  if (err instanceof FunctionsHttpError) {
    const status = err.context?.status;
    if (status === 404) {
      return `${feature} is not connected yet. The ${functionName} service is not deployed, so nothing was changed.`;
    }
    if (status === 401) {
      return `${feature} was refused because your sign-in was not accepted. Sign in again and retry.`;
    }
    return `${feature} failed. The ${functionName} service returned an error (status ${String(status ?? "unknown")}).`;
  }
  if (err instanceof FunctionsFetchError || err instanceof FunctionsRelayError) {
    return `${feature} is not connected yet. The ${functionName} service could not be reached. It may not be deployed yet, or the network failed.`;
  }
  return `${feature} failed. ${err instanceof Error ? err.message : "Something went wrong. Try again."}`;
}

/**
 * Turns a failed call to the pairing-code RPC (a PostgREST error) into a sentence. The RPC is one
 * transaction, so a failure means no code was issued. PGRST202 and 42883 mean the function does not
 * exist on this project yet, which is the same "not connected yet" state as a missing edge function.
 */
export function describePairingCodeFailure(err: unknown): string {
  const code = typeof err === "object" && err !== null && "code" in err ? String(err.code) : "";
  if (code === "PGRST202" || code === "42883") {
    return "Pairing is not connected yet. The pairing code service is not set up on this project, so no code was issued.";
  }
  if (code === "42501") {
    return "Pairing was refused because your sign-in was not accepted. Sign in again and retry. No code was issued.";
  }
  const detail = err instanceof Error && err.message ? ` ${err.message}.` : "";
  return `Pairing failed. Could not get a pairing code.${detail} No code was issued.`;
}

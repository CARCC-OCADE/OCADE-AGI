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

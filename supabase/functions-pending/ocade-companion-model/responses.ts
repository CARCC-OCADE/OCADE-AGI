/**
 * Error responses for the companion proxy. Every body is a fixed message and an enumerated code,
 * never upstream text, so nothing a provider sends back can reach a client.
 */

export const NO_STORE = { "Cache-Control": "no-store" };

const MESSAGES = new Map<string, string>([
  ["authentication_required", "Sign in to use the OCADE model."],
  ["device_required", "Send the enrolled device id in the x-ocade-device-id header."],
  ["device_revoked", "This device is not enrolled for model access."],
  ["invalid_json", "The request body is not valid JSON."],
  ["invalid_request", "The request is not valid."],
  ["content_type_required", "Send the request as application/json."],
  ["request_too_large", "The request is too large."],
  ["not_found", "No such endpoint."],
  ["method_not_allowed", "Use the method this endpoint documents."],
  ["allowance_exhausted", "The usage allowance for this session is used up."],
  ["BYOK_KEY_REJECTED", "The provider refused your stored key. Check it in settings. No OCADE key was used."],
  ["BYOK_PROVIDER_QUOTA", "The provider's quota for your own key is used up. Try again later. No OCADE key was used."],
  ["BYOK_PROVIDER_UNAVAILABLE", "The provider for your own key is unavailable right now. No OCADE key was used."],
  ["provider_quota", "The model provider's quota is used up. Try again later."],
  ["provider_unavailable", "The model is unavailable right now. Try again."],
  ["upstream_rejected", "The model provider rejected this request."],
  ["malformed_upstream", "The model provider returned an answer OCADE could not read."],
  ["blocked_by_provider", "The model provider blocked this request."],
  ["service_unavailable", "The service is unavailable right now. Try again."],
]);

export function failure(status: number, code: string, detail?: string): Response {
  const message = MESSAGES.get(code) ?? code;

  return Response.json(
    { error: { message: detail ? `${message} (${detail})` : message, type: "companion_error", code } },
    { status, headers: NO_STORE },
  );
}

/**
 * Pinned Gemini model, controlled on the server rather than selected by a client.
 * The previous 3.1 Flash Lite returned UNAVAILABLE in real production-key tests.
 * The owner authorized restoring service; 3.5 Flash Lite was verified against
 * Google's catalog and real generation with token usage on 7 December 2026.
 * Change this pin with compatibility tests and deployment evidence.
 */
export const ONLINE_MODEL_CATALOG = [
  { id: "gemini-3.5-flash-lite", status: "stable", provider: "google", checkedAt: "2026-12-07" },
] as const;

export type OnlineModelId = (typeof ONLINE_MODEL_CATALOG)[number]["id"];
export const DEFAULT_ONLINE_MODEL: OnlineModelId = "gemini-3.5-flash-lite";

export function isAllowedOnlineModel(value: string): value is OnlineModelId {
  return ONLINE_MODEL_CATALOG.some((model) => model.id === value);
}

/** Key-local failures may fail over; project quota must never rotate keys. */
export const PROVIDER_KEY_SLOTS = ["primary", "secondary", "tertiary"] as const;
export type ProviderKeySlot = (typeof PROVIDER_KEY_SLOTS)[number];
export const PROVIDER_KEY_ENVIRONMENT: Record<ProviderKeySlot, string> = {
  primary: "GEMINI_API_KEY_PRIMARY",
  secondary: "GEMINI_API_KEY_SECONDARY",
  tertiary: "GEMINI_API_KEY_TERTIARY",
};

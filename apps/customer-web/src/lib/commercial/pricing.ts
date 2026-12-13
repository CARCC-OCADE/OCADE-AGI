/**
 * The approved price anchors and the rule every displayed price must satisfy.
 * Reconstructed from `_ssr/pricing-CYEbIY17.mjs`.
 *
 * The prices are anchors, not conversions: USD, EUR and GBP carry the same figure on purpose.
 * Every displayed amount must end in 8 or 28, and a price that breaks the rule is refused, never
 * shown as a silent fallback.
 */

export type Currency = "USD" | "EUR" | "GBP" | "INR";
export type Tier = "free" | "pro" | "max";
export type Cadence = "weekly" | "monthly";

export interface PriceAmount {
  currency: Currency;
  /** Whole minor units (cents, pence, paise). */
  amountMinor: number;
}

export interface Plan {
  id: string;
  tier: Tier;
  cadence: Cadence | null;
  summary: string;
  prices: PriceAmount[];
}

export const PLANS: readonly Plan[] = [
  {
    id: "free",
    tier: "free",
    cadence: null,
    summary: "A real account with a fixed allowance, on your own device.",
    prices: [
      { currency: "USD", amountMinor: 0 },
      { currency: "EUR", amountMinor: 0 },
      { currency: "GBP", amountMinor: 0 },
      { currency: "INR", amountMinor: 0 },
    ],
  },
  {
    id: "pro_weekly",
    tier: "pro",
    cadence: "weekly",
    summary: "Pro capacity, charged weekly. Cancel any time.",
    prices: [
      { currency: "USD", amountMinor: 800 },
      { currency: "EUR", amountMinor: 800 },
      { currency: "GBP", amountMinor: 800 },
      { currency: "INR", amountMinor: 28800 },
    ],
  },
  {
    id: "pro_monthly",
    tier: "pro",
    cadence: "monthly",
    summary: "Pro capacity, charged monthly. Cancel any time.",
    prices: [
      { currency: "USD", amountMinor: 2800 },
      { currency: "EUR", amountMinor: 2800 },
      { currency: "GBP", amountMinor: 2800 },
      { currency: "INR", amountMinor: 188800 },
    ],
  },
  {
    id: "max_weekly",
    tier: "max",
    cadence: "weekly",
    summary: "Ten times Pro capacity, charged weekly. Cancel any time.",
    prices: [
      { currency: "USD", amountMinor: 2800 },
      { currency: "EUR", amountMinor: 2800 },
      { currency: "GBP", amountMinor: 2800 },
      { currency: "INR", amountMinor: 188800 },
    ],
  },
  {
    id: "max_monthly",
    tier: "max",
    cadence: "monthly",
    summary: "Ten times Pro capacity, charged monthly. Cancel any time.",
    prices: [
      { currency: "USD", amountMinor: 8800 },
      { currency: "EUR", amountMinor: 8800 },
      { currency: "GBP", amountMinor: 8800 },
      { currency: "INR", amountMinor: 588800 },
    ],
  },
];

export type PriceCheck = { valid: true; reason: string } | { valid: false; reason: string };

/** Does this amount satisfy the pricing rule? Free is valid by definition. */
export function checkPrice(amountMinor: number, currency: Currency = "USD"): PriceCheck {
  if (!Number.isSafeInteger(amountMinor) || amountMinor < 0) {
    return { valid: false, reason: "A price must use whole, non-negative minor units." };
  }
  if (amountMinor === 0) return { valid: true, reason: "Free." };
  const amount = amountMinor / 100;
  const text = new Intl.NumberFormat("en-US", {
    useGrouping: false,
    minimumFractionDigits: amountMinor % 100 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(amount);
  if (text.endsWith("28")) return { valid: true, reason: "Displayed price ends in 28." };
  if (text.endsWith("8")) return { valid: true, reason: "Displayed price ends in 8." };
  return { valid: false, reason: `Displayed ${currency} price ${text} must end in 8 or 28.` };
}

/** Formats a price for display. Throws on a price that breaks the rule rather than showing it. */
export function describePrice(price: PriceAmount): string {
  const check = checkPrice(price.amountMinor, price.currency);
  if (!check.valid) throw new Error(`Refusing to display an invalid price: ${check.reason}`);
  if (price.amountMinor === 0) return "Free";
  const amount = price.amountMinor / 100;
  return new Intl.NumberFormat(price.currency === "INR" ? "en-IN" : "en-US", {
    style: "currency",
    currency: price.currency,
    minimumFractionDigits: amount % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(amount);
}

const EURO_REGIONS = new Set([
  "AT", "BE", "CY", "DE", "EE", "ES", "FI", "FR", "GR", "HR", "IE", "IT", "LT", "LU", "LV", "MT", "NL", "PT", "SI", "SK",
]);

/** The currency for a region. Falls back to USD rather than guessing. */
export function currencyForRegion(regionCode: string | null | undefined): Currency {
  const region = (regionCode ?? "").toUpperCase();
  if (region === "IN") return "INR";
  if (region === "GB" || region === "UK") return "GBP";
  if (EURO_REGIONS.has(region)) return "EUR";
  return "USD";
}

/** The region from the browser locale, or null when it cannot be read. */
export function detectRegion(): string | null {
  if (typeof Intl === "undefined") return null;
  try {
    const locale = Intl.DateTimeFormat().resolvedOptions().locale ?? "";
    const match = /-([A-Z]{2})\b/.exec(locale.toUpperCase());
    return match ? match[1] : null;
  } catch {
    return null;
  }
}

export function priceFor(plan: Plan, currency: Currency): PriceAmount | undefined {
  return plan.prices.find((p) => p.currency === currency) ?? plan.prices.find((p) => p.currency === "USD");
}

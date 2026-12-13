/**
 * Pricing (`/pricing`). Reconstructed from `src/routes/pricing.tsx` (`_ssr/pricing-CYEbIY17.mjs`).
 *
 * PAYMENTS ARE DISABLED IN THIS RECONSTRUCTION. Paid cards show the approved price and say that
 * paid plans are not open and nothing is charged. There is no checkout path, no provider SDK and
 * no payment binding. The bundle's "your current plan" marker read the usage server function
 * (service-role backed) and is therefore omitted.
 */
import { useEffect, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { PublicPage } from "../components/PublicPage";
import {
  PLANS,
  currencyForRegion,
  describePrice,
  detectRegion,
  priceFor,
  type Cadence,
  type Currency,
  type Plan,
  type Tier,
} from "../lib/commercial/pricing";

export const Route = createFileRoute("/pricing")({
  head: () => ({
    meta: [
      { title: "Pricing — OCADE" },
      {
        name: "description",
        content: "OCADE plans: Free, Pro and Max. One question counts as one use, shared across every device you sign in on.",
      },
      { property: "og:title", content: "Pricing — OCADE" },
      { property: "og:description", content: "Free, Pro and Max. Weekly or monthly, in your own currency." },
    ],
  }),
  component: PricingPage,
});

const CURRENCIES: { code: Currency; label: string }[] = [
  { code: "USD", label: "USD" },
  { code: "EUR", label: "EUR" },
  { code: "GBP", label: "GBP" },
  { code: "INR", label: "INR" },
];

const TIER_ORDER: Tier[] = ["free", "pro", "max"];

const TIER_NAME: Record<Tier, string> = { free: "Free", pro: "Pro", max: "Max" };

function PricingPage() {
  const [cadence, setCadence] = useState<Cadence>("monthly");
  const [currency, setCurrency] = useState<Currency>("USD");
  const [chosen, setChosen] = useState(false);

  useEffect(() => {
    if (!chosen) setCurrency(currencyForRegion(detectRegion()));
  }, [chosen]);

  return (
    <PublicPage
      wide
      title="Pricing"
      intro="One question you ask counts as one use, however much work it takes OCADE to answer. Your allowance is shared across every device you sign in on."
    >
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div role="group" aria-label="Billing period" className="inline-flex rounded-full border border-border/70 p-1">
          {(["weekly", "monthly"] as const).map((value) => (
            <button
              key={value}
              type="button"
              onClick={() => setCadence(value)}
              aria-pressed={cadence === value}
              className="rounded-full px-3 py-1 text-[13px] capitalize text-muted-foreground aria-pressed:bg-accent aria-pressed:text-foreground"
            >
              {value}
            </button>
          ))}
        </div>
        <label className="flex items-center gap-2 text-[13px] text-muted-foreground">
          Currency
          <select
            value={currency}
            onChange={(event) => {
              setChosen(true);
              setCurrency(event.target.value as Currency);
            }}
            className="h-8 rounded-md border border-border/70 bg-transparent px-2 text-foreground"
          >
            {CURRENCIES.map((entry) => (
              <option key={entry.code} value={entry.code}>
                {entry.label}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="mt-8 grid gap-4 md:grid-cols-3">
        {TIER_ORDER.map((tier) => (
          <PlanCard key={tier} tier={tier} cadence={cadence} currency={currency} />
        ))}
      </div>
      <p className="mt-8 text-[13px] text-muted-foreground">
        Paid plans are not open yet, and nothing is charged. Prices are shown so you know what they will cost when they
        open.
      </p>
    </PublicPage>
  );
}

function PlanCard({ tier, cadence, currency }: { tier: Tier; cadence: Cadence; currency: Currency }) {
  const plan: Plan | undefined =
    tier === "free"
      ? PLANS.find((p) => p.tier === "free")
      : PLANS.find((p) => p.tier === tier && p.cadence === cadence);
  const price = plan ? priceFor(plan, currency) : undefined;
  return (
    <article className="flex flex-col rounded-xl border border-border/60 p-5">
      <h2 className="text-lg font-semibold text-foreground">{TIER_NAME[tier]}</h2>
      <p className="mt-1 text-sm text-muted-foreground">{plan?.summary}</p>
      <p className="mt-4 text-2xl font-semibold text-foreground">
        {price ? describePrice(price) : "—"}
        {tier !== "free" && price ? <span className="text-sm font-normal text-muted-foreground"> / {cadence === "weekly" ? "week" : "month"}</span> : null}
      </p>
      {tier === "free" ? null : (
        <p className="mt-auto pt-6 text-[13px] text-muted-foreground">Not available yet.</p>
      )}
    </article>
  );
}

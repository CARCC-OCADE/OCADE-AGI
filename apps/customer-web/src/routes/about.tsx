/**
 * About the founder (`/about`). Reconstructed from `src/routes/about.tsx` (`_ssr/about-Cgc8aQ8M.mjs`
 * and the route options in `_ssr/router-CbuqDVNT.mjs`). The JSON-LD block is kept as the bundle has it.
 */
import { createFileRoute } from "@tanstack/react-router";
import { PublicPage, PublicSection } from "../components/PublicPage";
import { PUBLIC_IDENTITY, FOUNDER_STRUCTURED_DATA } from "../lib/public-identity";

export const Route = createFileRoute("/about")({
  head: () => ({
    meta: [
      { title: "About the founder — OCADE" },
      { name: "description", content: "HAANS ANTONI is Founder, CEO and Chairman of CARCC and the creator of OCADE." },
      { property: "og:title", content: "About the founder — OCADE" },
      { property: "og:description", content: "The founder of CARCC and creator of OCADE." },
    ],
    scripts: [{ type: "application/ld+json", children: JSON.stringify(FOUNDER_STRUCTURED_DATA) }],
  }),
  component: AboutPage,
});

/** About is the FOUNDER page: the founder's record, with the company as the context it needs. */
function AboutPage() {
  return (
    <PublicPage
      title="About the founder"
      intro={`${PUBLIC_IDENTITY.founderAlternateName} is ${PUBLIC_IDENTITY.founderRoles} of ${PUBLIC_IDENTITY.brand} and the creator of ${PUBLIC_IDENTITY.product}.`}
    >
      <div className="flex items-center gap-4 rounded-lg p-4">
        <span
          role="img"
          aria-label={`${PUBLIC_IDENTITY.founderAlternateName} initials`}
          className="grid h-14 w-14 shrink-0 place-items-center rounded-full bg-secondary text-base font-semibold text-secondary-foreground"
        >
          HA
        </span>
        <div>
          <p className="text-sm font-semibold text-foreground">{PUBLIC_IDENTITY.founderAlternateName}</p>
          <p className="text-[13px] text-muted-foreground">{PUBLIC_IDENTITY.founderRoles}</p>
          <p className="mt-1 text-xs text-muted-foreground">
            {PUBLIC_IDENTITY.brand} · {PUBLIC_IDENTITY.plannedLaunchDate}
          </p>
        </div>
      </div>
      <PublicSection title="Role">
        <p>
          Haans Antoni leads {PUBLIC_IDENTITY.brand} and directs the product vision for OCADE. The formal founding and
          public launch record is {PUBLIC_IDENTITY.plannedLaunchDate}.
        </p>
      </PublicSection>
      <PublicSection title="Contribution record">
        <ul className="list-disc space-y-1.5 pl-5">
          <li>Created and directs OCADE's product vision.</li>
          <li>Established the {PUBLIC_IDENTITY.brand} and OCADE brand concepts.</li>
          <li>Leads product, safety and launch requirements.</li>
        </ul>
      </PublicSection>
      <PublicSection title="The company">
        <p>
          {PUBLIC_IDENTITY.brand} is the independent technology enterprise behind OCADE. Its tagline is{" "}
          <strong className="text-foreground">“{PUBLIC_IDENTITY.tagline}”</strong>. OCADE is pronounced “
          {PUBLIC_IDENTITY.productPronunciation}”.
        </p>
      </PublicSection>
    </PublicPage>
  );
}

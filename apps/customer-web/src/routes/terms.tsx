/** Terms & Conditions (`/terms`). Reconstructed from `src/routes/terms.tsx` (`_ssr/terms-BL52c8NT.mjs`). */
import { createFileRoute } from "@tanstack/react-router";
import { PublicPage, PublicSection } from "../components/PublicPage";
import { TERMS_META, TERMS_SECTIONS } from "../lib/legal/legal-content";
import { LegalBlocks } from "../components/LegalBlocks";

export const Route = createFileRoute("/terms")({
  head: () => ({
    meta: [
      { title: "Terms & Conditions — OCADE" },
      { name: "description", content: "Current Terms & Conditions for OCADE by CARCC." },
    ],
  }),
  component: TermsPage,
});

function TermsPage() {
  return (
    <PublicPage title={TERMS_META.title} intro={TERMS_META.summary}>
      <p className="mb-6 text-xs text-muted-foreground">{TERMS_META.eyebrow}</p>
      {TERMS_SECTIONS.map((section) => (
        <PublicSection key={section.title} title={section.title}>
          <LegalBlocks blocks={section.blocks} />
        </PublicSection>
      ))}
    </PublicPage>
  );
}

/** Privacy notice (`/privacy`). Reconstructed from `src/routes/privacy.tsx` (`_ssr/privacy-M8un5zH3.mjs`). */
import { createFileRoute } from "@tanstack/react-router";
import { PublicPage, PublicSection } from "../components/PublicPage";
import { PRIVACY_META, PRIVACY_SECTIONS } from "../lib/legal/legal-content";
import { LegalBlocks } from "../components/LegalBlocks";

export const Route = createFileRoute("/privacy")({
  head: () => ({
    meta: [
      { title: "Privacy Policy — OCADE" },
      { name: "description", content: "How OCADE by CARCC collects, stores and deletes your data." },
    ],
  }),
  component: PrivacyPage,
});

function PrivacyPage() {
  return (
    <PublicPage title={PRIVACY_META.title} intro={PRIVACY_META.summary}>
      <p className="mb-6 text-xs text-muted-foreground">{PRIVACY_META.eyebrow}</p>
      {PRIVACY_SECTIONS.map((section) => (
        <PublicSection key={section.title} title={section.title}>
          <LegalBlocks blocks={section.blocks} />
        </PublicSection>
      ))}
    </PublicPage>
  );
}

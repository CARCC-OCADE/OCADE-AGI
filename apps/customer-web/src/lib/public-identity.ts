/**
 * Company and product facts shown on public pages and in structured data.
 * Reconstructed from `COMPANY_FACTS` in `_ssr/router-CbuqDVNT.mjs`.
 */
export const COMPANY_FACTS = {
  companyName: "CARCC",
  companyAlternateName: "Carcc",
  productName: "OCADE",
  productFormalName: "OCADE by CARCC",
  tagline: "Command the Next Era.",
  founderName: "Haans Antoni",
  founderDisplayName: "HAANS ANTONI",
  founderLeadershipStatement: "HAANS ANTONI — CEO, Chairman and Founder",
  founderRoles: "CEO, Chairman and Founder",
  foundingDateIso: "2026-08-28",
  foundingDateLabel: "28 August 2026",
  launchAtIso: "2026-08-27T22:58:00Z",
  location: "Bengaluru, Karnataka, India",
  status: "launched",
  siteOrigin: "https://ocade.in",
} as const;

export const PUBLIC_IDENTITY = {
  brand: COMPANY_FACTS.companyName,
  brandAlternateName: COMPANY_FACTS.companyAlternateName,
  tagline: COMPANY_FACTS.tagline,
  product: COMPANY_FACTS.productName,
  productPronunciation: "OH-kayd",
  productMeaning: "Orbital-scale command and autonomous decision engine",
  founder: COMPANY_FACTS.founderName,
  founderAlternateName: COMPANY_FACTS.founderDisplayName,
  founderRoles: COMPANY_FACTS.founderRoles,
  plannedFoundingDate: COMPANY_FACTS.foundingDateIso,
  plannedLaunchDate: COMPANY_FACTS.foundingDateLabel,
  status: COMPANY_FACTS.status,
} as const;

export const FOUNDER_STRUCTURED_DATA = {
  "@context": "https://schema.org",
  "@type": "ProfilePage",
  mainEntity: {
    "@type": "Person",
    "@id": "https://ocade.in/#haans-antoni",
    name: PUBLIC_IDENTITY.founder,
    alternateName: PUBLIC_IDENTITY.founderAlternateName,
    jobTitle: PUBLIC_IDENTITY.founderRoles,
    url: "https://ocade.in/about",
    worksFor: {
      "@type": "Organization",
      "@id": "https://ocade.in/#organization",
      name: PUBLIC_IDENTITY.brand,
    },
  },
} as const;

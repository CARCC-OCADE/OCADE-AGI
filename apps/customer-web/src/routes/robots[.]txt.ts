/** `/robots.txt`. Reconstructed from `_ssr/router-CbuqDVNT.mjs` (`Route$13`). */
import { createFileRoute } from "@tanstack/react-router";
import { COMPANY_FACTS } from "../lib/public-identity";

export const Route = createFileRoute("/robots.txt")({
  server: {
    handlers: {
      GET: () => {
        const body = [
          "User-agent: *",
          "Allow: /",
          "Disallow: /api/",
          "Disallow: /auth",
          "Disallow: /home",
          "Disallow: /settings",
          "Disallow: /share",
          `Sitemap: ${COMPANY_FACTS.siteOrigin}/sitemap.xml`,
          "",
        ].join("\n");
        return new Response(body, {
          headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "public, max-age=3600" },
        });
      },
    },
  },
});

/**
 * `/sitemap.xml`. Lists only pages this application serves, at the fixed origin.
 * Reconstructed from `_ssr/router-CbuqDVNT.mjs` (`Route$12`).
 */
import { createFileRoute } from "@tanstack/react-router";
import { COMPANY_FACTS } from "../lib/public-identity";

const PUBLIC_PATHS = ["/", "/ocade-jarvis", "/about", "/pricing", "/help", "/privacy", "/terms"];

function escapeXml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

export const Route = createFileRoute("/sitemap.xml")({
  server: {
    handlers: {
      GET: () => {
        // The origin is fixed, not taken from the request: a request-derived origin served from
        // a second hostname would advertise that hostname to search engines.
        const urls = PUBLIC_PATHS.map(
          (path) => `  <url><loc>${escapeXml(new URL(path, COMPANY_FACTS.siteOrigin).href)}</loc></url>`,
        ).join("\n");
        const body = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
        return new Response(body, {
          headers: { "content-type": "application/xml; charset=utf-8", "cache-control": "public, max-age=3600" },
        });
      },
    },
  },
});

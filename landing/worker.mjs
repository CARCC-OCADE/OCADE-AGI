// Landing front for ocade.in. Serves the public site at /home and, until a visitor
// chooses "Continue with OCADE" (/enter sets a cookie), at "/". Everything else, and
// "/" for visitors with the cookie, passes to the existing app Worker via binding APP.
import page from "./page.html";

const SECURITY_TXT = `Contact: mailto:security@carcc.com
Policy: https://github.com/CARCC-OCADE/OCADE-AGI/blob/main/SECURITY.md
Preferred-Languages: en
Canonical: https://ocade.in/.well-known/security.txt
Expires: 2027-12-13T00:00:00.000Z
`;

const script = /<script>([\s\S]*?)<\/script>/.exec(page)[1];

async function sha256b64(text) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return btoa(String.fromCharCode(...new Uint8Array(d)));
}

let headersPromise;
function pageHeaders() {
  headersPromise ??= sha256b64(script).then((h) => ({
    "content-type": "text/html; charset=utf-8",
    "cache-control": "public, max-age=300",
    "content-security-policy":
      `default-src 'none'; script-src 'sha256-${h}' https://static.cloudflareinsights.com; script-src-attr 'none'; style-src 'unsafe-inline'; img-src 'self' data:; ` +
      `connect-src 'self' https://cloudflareinsights.com; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; upgrade-insecure-requests`,
    "strict-transport-security": "max-age=31536000",
    "x-content-type-options": "nosniff",
    "x-frame-options": "DENY",
    "referrer-policy": "strict-origin-when-cross-origin",
    "permissions-policy": "camera=(), microphone=(), geolocation=()",
  }));
  return headersPromise;
}

const hasAppCookie = (req) => /(?:^|;\s*)ocade_app=1(?:;|$)/.test(req.headers.get("cookie") ?? "");

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const safe = req.method === "GET" || req.method === "HEAD";
    if (url.hostname === "www.ocade.in") {
      url.hostname = "ocade.in";
      return Response.redirect(url.toString(), 301);
    }
    if (safe && url.pathname === "/.well-known/security.txt") {
      return new Response(SECURITY_TXT, { headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "public, max-age=3600" } });
    }
    if (safe && url.pathname === "/enter") {
      return new Response(null, {
        status: 302,
        headers: { location: "/", "set-cookie": "ocade_app=1; Path=/; Max-Age=31536000; Secure; SameSite=Lax", "cache-control": "no-store" },
      });
    }
    const isLanding = url.pathname === "/home" || (url.pathname === "/" && !hasAppCookie(req));
    if (safe && isLanding) {
      const res = new Response(req.method === "HEAD" ? null : page, { headers: await pageHeaders() });
      if (url.pathname === "/") res.headers.set("vary", "cookie");
      return res;
    }
    return env.APP.fetch(req);
  },
};

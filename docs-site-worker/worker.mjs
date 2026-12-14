// Serves the built Docusaurus site under ocade.in/docs/* from a KV namespace.
// Reversible by design: it owns only the /docs/* route; the landing Worker keeps "/".
const TYPES = {
  html: "text/html; charset=utf-8", css: "text/css; charset=utf-8", js: "text/javascript; charset=utf-8",
  json: "application/json; charset=utf-8", svg: "image/svg+xml", png: "image/png", jpg: "image/jpeg",
  webp: "image/webp", ico: "image/x-icon", woff2: "font/woff2", woff: "font/woff", txt: "text/plain; charset=utf-8",
  xml: "application/xml; charset=utf-8", map: "application/json",
};
const HEADERS = {
  "x-content-type-options": "nosniff",
  "strict-transport-security": "max-age=31536000",
  "referrer-policy": "strict-origin-when-cross-origin",
};

function candidates(pathname) {
  const key = pathname.replace(/^\/+/, "");
  if (key === "docs" || key === "docs/") return ["docs/index.html"];
  if (key.endsWith("/")) return [`${key}index.html`];
  return [key, `${key}.html`, `${key}/index.html`];
}

export default {
  async fetch(req, env) {
    if (req.method !== "GET" && req.method !== "HEAD") return new Response(null, { status: 405, headers: { allow: "GET, HEAD" } });
    const url = new URL(req.url);
    if (url.pathname === "/docs") return Response.redirect(`${url.origin}/docs/${url.search}`, 301);
    for (const key of candidates(decodeURIComponent(url.pathname))) {
      const body = await env.DOCS.get(key, { type: "arrayBuffer", cacheTtl: 300 });
      if (body === null) continue;
      const ext = key.split(".").pop();
      const immutable = /\/assets\//.test(key);
      return new Response(req.method === "HEAD" ? null : body, {
        headers: { ...HEADERS, "content-type": TYPES[ext] ?? "application/octet-stream",
          "cache-control": immutable ? "public, max-age=31536000, immutable" : "public, max-age=300" },
      });
    }
    const notFound = await env.DOCS.get("docs/404.html", { type: "arrayBuffer" });
    return new Response(notFound, { status: 404, headers: { ...HEADERS, "content-type": TYPES.html } });
  },
};

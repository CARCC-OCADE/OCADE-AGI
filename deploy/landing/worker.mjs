// Serve the landing page and desktop UI. Preserve account, policy and backend services.
import page from "./page.html";

const ROOT = "/home/desktop/";

const SECURITY_TXT = `Contact: mailto:security@carcc.com
Policy: https://github.com/CARCC-OCADE/OCADE-AGI/blob/main/SECURITY.md
Preferred-Languages: en
Canonical: https://ocade.in/.well-known/security.txt
Expires: 2027-12-13T00:00:00.000Z
`;

const SUPABASE = "https://sazhgaisyhkdbrooycdv.supabase.co";
const ANON = "sb_publishable_uFxUZNEZWZIWMB1T8CxXZQ_tyfgnkd9"; // public by design; RLS enforces access
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

const LEADS_PAGE = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Investor leads — OCADE</title>
<style>body{background:#000;color:#f5f5f7;font:16px system-ui,sans-serif;margin:0;padding:32px}table{border-collapse:collapse;width:100%;max-width:720px}td,th{border-bottom:1px solid #23232a;padding:10px;text-align:left}button{min-height:36px;cursor:pointer}</style></head>
<body><h1>Investor leads</h1><p id="s" role="status">Loading…</p><table id="t" hidden><thead><tr><th>Email</th><th>Received</th><th></th></tr></thead><tbody></tbody></table>
<script>
var K="sb-sazhgaisyhkdbrooycdv-auth-token",s=document.getElementById("s"),t=document.getElementById("t");
function tok(){try{var v=JSON.parse(localStorage.getItem(K));return v&&v.access_token}catch(e){return null}}
function h(){return{apikey:"${ANON}",authorization:"Bearer "+tok()}}
function load(){if(!tok()){s.textContent="Sign in to OCADE with the owner account first, then reopen this page.";return}
fetch("${SUPABASE}/rest/v1/investor_leads?select=id,email,created_at&order=created_at.desc",{headers:h()}).then(function(r){return r.ok?r.json():Promise.reject()}).then(function(rows){
t.hidden=false;var b=t.tBodies[0];b.textContent="";s.textContent=rows.length?rows.length+" lead(s)":"No leads yet (or this account is not the owner).";
rows.forEach(function(x){var r=b.insertRow();r.insertCell().textContent=x.email;r.insertCell().textContent=new Date(x.created_at).toLocaleString();var d=document.createElement("button");d.textContent="Delete";d.onclick=function(){fetch("${SUPABASE}/rest/v1/investor_leads?id=eq."+x.id,{method:"DELETE",headers:h()}).then(load)};r.insertCell().appendChild(d)})}).catch(function(){s.textContent="Could not load. Session expired or not the owner."})}
load();
</script></body></html>`;

const ORIGIN = "https://ocade.in";
const MAX_BODY = 2048;
const RATE_MAX = 5;
const RATE_WINDOW_MS = 60_000;
// Best-effort per-isolate throttle: isolates are not shared, so this only slows a single-isolate burst.
const hits = new Map();

function throttled(ip, now) {
  for (const [k, v] of hits) if (v.reset <= now) hits.delete(k);
  const e = hits.get(ip) ?? { n: 0, reset: now + RATE_WINDOW_MS };
  e.n += 1;
  hits.set(ip, e);
  return e.n > RATE_MAX ? Math.ceil((e.reset - now) / 1000) : 0;
}

async function investorInterest(req) {
  if (req.method !== "POST") return new Response(null, { status: 405, headers: { allow: "POST" } });
  const origin = req.headers.get("origin");
  if (origin !== null && origin !== ORIGIN) return new Response(null, { status: 403 });
  if (!/^application\/json\s*(;|$)/i.test(req.headers.get("content-type") ?? "")) return new Response(null, { status: 415 });
  const retry = throttled(req.headers.get("cf-connecting-ip") ?? "unknown", Date.now());
  if (retry) return new Response(null, { status: 429, headers: { "retry-after": String(retry) } });
  const declared = Number(req.headers.get("content-length") ?? 0);
  if (declared > MAX_BODY) return new Response(null, { status: 413 });
  const text = await req.text();
  if (new TextEncoder().encode(text).length > MAX_BODY) return new Response(null, { status: 413 });
  let body;
  try { body = JSON.parse(text); } catch { return new Response(null, { status: 400 }); }
  if (body === null || typeof body !== "object") return new Response(null, { status: 400 });
  if (body.website) return new Response(null, { status: 204 }); // honeypot
  const email = typeof body.email === "string" ? body.email.trim() : "";
  if (email.length > 254 || !EMAIL_RE.test(email)) return new Response(null, { status: 400 });
  const r = await fetch(`${SUPABASE}/rest/v1/investor_leads`, {
    method: "POST",
    headers: { apikey: ANON, authorization: `Bearer ${ANON}`, "content-type": "application/json", prefer: "return=minimal" },
    body: JSON.stringify({ email }),
  });
  // 409: address already registered; still a success for the visitor
  return new Response(null, { status: r.ok || r.status === 409 ? 204 : 502 });
}

// Own-markup extraction, not HTML sanitising: the CSP hash covers the one inline script.
function inlineScript(html) {
  const start = html.indexOf("<script>") + "<script>".length;
  return html.slice(start, html.indexOf("</script>", start));
}
const script = inlineScript(page);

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

// Retire the old chat shell. Keep account, authentication, policy and API routes.
const legacyPath = /^\/(?:chat|new|settings|app|desktop|home\/app|ocade-jarvis|library|offline\.html|_authenticated\/library)(?:\/|$)/i;
const desktopRedirect = () => new Response(null, {
  status: 302, headers: { location: ROOT, "Cache-Control": "private, no-store" }
});
// Replace the old root PWA worker on its next update without clearing private data.
const retireWorker = "self.addEventListener('install',e=>e.waitUntil(self.skipWaiting()));self.addEventListener('activate',e=>e.waitUntil(self.registration.unregister()));";

const hasAppCookie = (req) => /(?:^|;\s*)ocade_app=1(?:;|$)/.test(req.headers.get("cookie") ?? "");

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const safe = req.method === "GET" || req.method === "HEAD";
    if (url.hostname === "www.ocade.in") {
      url.hostname = "ocade.in";
      return Response.redirect(url.toString(), 301);
    }
    if (url.pathname === ROOT.slice(0, -1)) return Response.redirect(`${url.origin}${ROOT}${url.search}${url.hash}`, 301);
    // deploy/webapp-site serves the Webapp at ROOT; only its API path (ocade.in/home/desktop/api/*)
    // reaches this Worker. No OCADE gateway is hosted behind ocade.in, so it answers 503 and the app
    // shows its connect view.
    if (url.pathname.startsWith(`${ROOT}api/`)) {
      return Response.json({ error: "OCADE gateway unavailable" }, { status: 503, headers: { "cache-control": "no-store" } });
    }
    if (safe && url.pathname === "/sw.js") {
      return new Response(req.method === "HEAD" ? null : retireWorker, {
        headers: { "content-type": "application/javascript", "cache-control": "no-store" }
      });
    }
    if (safe && legacyPath.test(url.pathname)) return desktopRedirect();
    if (safe && url.pathname === "/" && url.search) {
      // Only explicit authentication callback parameters need the auth handler.
      const callback = ["code", "error", "token_hash", "access_token"].some(key => url.searchParams.has(key));
      if (callback) return env.APP.fetch(req);
      return desktopRedirect();
    }
    if (safe && url.pathname === "/.well-known/security.txt") {
      return new Response(SECURITY_TXT, { headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "public, max-age=3600" } });
    }
    if (url.pathname === "/api/investor-interest") return investorInterest(req);
    if (safe && url.pathname === "/investor-leads") {
      return new Response(LEADS_PAGE, { headers: {
        "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex",
        "content-security-policy": `default-src 'none'; script-src https://static.cloudflareinsights.com 'sha256-${await sha256b64(inlineScript(LEADS_PAGE))}'; style-src 'unsafe-inline'; connect-src ${SUPABASE} 'self' https://cloudflareinsights.com; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
        "strict-transport-security": "max-age=31536000",
        "x-content-type-options": "nosniff", "x-frame-options": "DENY", "referrer-policy": "no-referrer" } });
    }
    if (safe && url.pathname === "/enter") {
      return new Response(null, {
        status: 302,
        headers: { location: ROOT, "set-cookie": "ocade_app=1; Path=/; Max-Age=31536000; Secure; SameSite=Lax", "cache-control": "no-store" },
      });
    }
    if(safe && url.pathname==="/" && hasAppCookie(req) && !url.search)return new Response(null,{status:302,headers:{location:ROOT,"Cache-Control":"private,no-store","Vary":"Cookie"}});
    const isLanding = url.pathname === "/home" || (url.pathname === "/" && !hasAppCookie(req) && !url.searchParams.has("new"));
    if (safe && isLanding) {
      const res = new Response(req.method === "HEAD" ? null : page, { headers: await pageHeaders() });
      if (url.pathname === "/") res.headers.set("vary", "cookie");
      return res;
    }
    const response = await env.APP.fetch(req);
    if (safe && /^text\/html\b/i.test(response.headers.get("content-type") || "") &&
        !/^\/(?:auth|account|admin|reset-password|recovery|privacy|terms|about|help|pricing|api|oauth|_serverFn|_authenticated\/admin)(?:\/|$)/i.test(url.pathname)) {
      if (response.body) await response.body.cancel();
      return desktopRedirect();
    }
    return response;
  },
};


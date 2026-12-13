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

const SUPABASE = "https://sazhgaisyhkdbrooycdv.supabase.co";
const ANON = "sb_publishable_uFxUZNEZWZIWMB1T8CxXZQ_tyfgnkd9"; // public by design; RLS enforces access
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

const LEADS_PAGE = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Investor leads — OCADE</title>
<style>body{background:#0b0d10;color:#f2f4f7;font:16px system-ui,sans-serif;margin:0;padding:32px}table{border-collapse:collapse;width:100%;max-width:720px}td,th{border-bottom:1px solid #252a32;padding:10px;text-align:left}button{min-height:36px;cursor:pointer}</style></head>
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
    if (url.pathname === "/api/investor-interest") return investorInterest(req);
    if (safe && url.pathname === "/investor-leads") {
      return new Response(LEADS_PAGE, { headers: {
        "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex",
        "content-security-policy": `default-src 'none'; script-src https://static.cloudflareinsights.com 'sha256-${await sha256b64(inlineScript(LEADS_PAGE))}'; style-src 'unsafe-inline'; connect-src ${SUPABASE} 'self' https://cloudflareinsights.com; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
        "strict-transport-security": "max-age=31536000",
        "x-content-type-options": "nosniff", "x-frame-options": "DENY", "referrer-policy": "no-referrer" } });
    }
    if (safe && url.pathname === "/home/workspace.js") return new Response(String.raw`
(()=>{
const icon=path=>'<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+path+'"/></svg>';
const cards=[
['Plan a project','Turn a goal into milestones','M5 21V4m0 1c5-5 9 4 15-1v10c-6 5-10-4-15 1','Build a project plan with milestones, dependencies and a first step for '],
['Compare options','Weigh costs and trade-offs','M4 20V9h5v11zM15 20V4h5v16z','Compare the following options in a table, including cost, risks and trade-offs: '],
['Draft an email','Start with a clear first draft','M4 20l5-1L21 7l-4-4L5 15zM14 6l4 4','Draft a concise, professional email to ']];
function render(){
for(const b of document.querySelectorAll('main .glass button[aria-pressed]')){
 if(b.textContent.trim()==='Offline' && b.getAttribute('aria-pressed')==='false') b.hidden=true;
}
const h=document.querySelector('main h1'),wrap=h?.parentElement,field=wrap?.querySelector('textarea');
if(!field||!/^Ask OCADE$/.test(h.textContent.trim())){
if(!field||!wrap.classList.contains('ow-start')){document.querySelectorAll('.ow-nav,.ow-mark,.ow-cards').forEach(x=>x.remove());document.querySelectorAll('.ow-start').forEach(x=>x.classList.remove('ow-start'))}return}
if(wrap.classList.contains('ow-start'))return;wrap.classList.add('ow-start');h.textContent='What are we working on?';field.placeholder='Describe a task or ask a question';
const nav=document.createElement('div');nav.className='ow-nav';nav.innerHTML='<strong>Workspace</strong><a href="/library">Library</a><a href="/home">About OCADE</a>';wrap.append(nav);
const mark=document.createElement('div');mark.className='ow-mark';mark.innerHTML=icon('M12 2 22 12 12 22 2 12Z M7 12l5-5 5 5-5 5Z')+' OCADE / Work';h.before(mark);
const row=document.createElement('div');row.className='ow-cards';
for(const [title,desc,path,prompt] of cards){
const b=document.createElement('button');b.type='button';b.innerHTML=icon(path)+'<b>'+title+'</b><small>'+desc+'</small>';
b.onclick=()=>{const value=field.value;Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(field,value?value+'\n'+prompt:prompt);field.dispatchEvent(new Event('input',{bubbles:true}));field.focus();field.setSelectionRange(field.value.length,field.value.length)};row.append(b)}
wrap.append(row)}
let scheduled=false;new MutationObserver(()=>{if(!scheduled){scheduled=true;requestAnimationFrame(()=>{scheduled=false;render()})}}).observe(document.body,{childList:true,subtree:true});render()
})();
`, {headers:{"Content-Type":"text/javascript; charset=utf-8","Cache-Control":"no-cache","X-Content-Type-Options":"nosniff"}});
    if (safe && url.pathname === "/home/workspace.css") return new Response(String.raw`
body:has(aside[aria-label],aside nav) {--workspace-ink:#eef2fa;--workspace-accent:#a6bcff}
body>div:has(>aside nav) {background:#0e1015;color:#f2f4fa}
aside:has(nav){background:#11141b!important;border-color:#272c38!important;color:#e4e8f3;max-height:100dvh;position:sticky;top:0}
aside a[aria-label="OCADE home"]{display:flex;align-items:center;gap:12px;width:auto;overflow:visible}
aside a[aria-label="OCADE home"]:after{content:"OCADE";font-size:16px;font-weight:700;letter-spacing:.15em}
aside:has(nav)>div:first-child{height:76px;padding-left:22px}
aside nav a{color:#c5ccdb!important;margin-bottom:5px;border-radius:10px}
aside nav a:hover,aside nav a[aria-current=page]{background:#242b3b!important;color:white!important}
aside nav a:first-child{background:#cedbff!important;color:#101e42!important;font-weight:600;margin-bottom:20px;padding-left:16px}
aside .ocade-scroll{border-top:1px solid #292d38;padding-top:20px}
aside .ocade-scroll button{color:#aab3c5;font-size:13px}
aside input{background:#191d27!important;color:white!important;border-color:#343a48!important}
main:has(.ow-start){background:radial-gradient(ellipse at 64% 34%,#1a2440 0%,transparent 52%),#0d1017;color:white;position:relative;color-scheme:dark}
.ow-start{max-width:800px!important;text-align:left}
.ow-start h1{font-size:clamp(30px,3.25vw,49px);line-height:1.15;letter-spacing:-.045em;font-weight:550;text-align:left;color:#f5f7fc;margin:16px 0 26px}
.ow-start>.glass{background:#1b202c!important;border:1px solid #414b61;border-radius:21px;box-shadow:0 18px 50px #0003;padding:21px 19px 15px}
.ow-start>.glass:focus-within{border-color:#96b4ff;box-shadow:0 0 0 3px #8facff20}
.ow-start textarea{min-height:80px;font-size:17px;color:#f7f9ff}
.ow-start textarea::placeholder{color:#acb6c9}
.ow-start button{color:#c3cbe0}
.ow-start button[aria-label=Send]{background:#bad0ff;color:#121c33;border-radius:50%}
.ow-start button[aria-pressed=true]{background:#3a4866;color:white}
.ow-nav{display:flex;align-items:center;gap:18px;position:absolute;left:4%;right:4%;top:24px;color:#aeb9d1;font-size:13px}
.ow-nav strong{margin-right:auto;color:#e2e8f9;font-weight:550}
.ow-nav a:hover{text-decoration:underline}
.ow-mark{display:flex;align-items:center;gap:14px;color:#b0c6ff;font:600 11px/1.3 system-ui;letter-spacing:.18em;text-transform:uppercase}
.ow-cards{display:grid;grid-template-columns:repeat(3,1fr);gap:12px;margin-top:22px}
.ow-cards button{text-align:left;padding:17px;background:#161b26;border:1px solid #2a3242;border-radius:15px;transition:background .18s}
.ow-cards button:hover,.ow-cards button:focus-visible{background:#222c42;border-color:#627bab}
.ow-cards b,.ow-cards small{display:block}
.ow-cards b{font-size:15px;font-weight:550;color:#f0f3fc;margin:14px 0 5px}
.ow-cards small{color:#a9b5cc;font-size:13px;line-height:1.5}
.ow-cards svg{color:#a6bfff}
@media(max-width:767px){.ow-nav{display:none}.ow-cards{grid-template-columns:1fr;gap:8px}.ow-cards button{display:flex;align-items:center;gap:12px;padding:13px}.ow-cards b{margin:0}.ow-cards small{display:none}.ow-start>.glass{padding:14px 10px}.ow-start textarea{min-height:58px}}
@media(max-height:700px){.ow-nav{display:none}.ow-cards small{display:none}.ow-start{padding:18px 0}.ow-start textarea{min-height:42px}}
main div:has(>.ow-start){padding-bottom:3vh;overflow:auto}
@media(max-height:560px){main div:has(>.ow-start){justify-content:flex-start}}
main .glass button[hidden]{display:none!important}
aside nav a:first-child svg{color:#1d305b}

`, {headers:{"Content-Type":"text/css; charset=utf-8","Cache-Control":"no-cache","X-Content-Type-Options":"nosniff"}});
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
    const response = await env.APP.fetch(req);
    if (req.method !== "GET" || url.pathname !== "/" || response.status !== 200 || !response.headers.get("content-type")?.includes("text/html")) return response;
    const view = new HTMLRewriter().on("head", {element(el) {
      el.append('<link rel="stylesheet" href="/home/workspace.css"><script defer src="/home/workspace.js"></script>', {html:true});
    }}).transform(response);
    view.headers.set("Cache-Control","private, no-store");
    view.headers.delete("etag");
    return view;
  },
};

// Web Push (RFC 8291 aes128gcm + RFC 8292 VAPID) with WebCrypto only. The keys come from OCADE_VAPID_PUBLIC and
// OCADE_VAPID_PRIVATE (base64url, from `node scripts/vapid.mjs`); without them push is off and nothing else changes.
export type Subscription = { endpoint: string; p256dh: string; auth: string };
const enc = new TextEncoder();
const b64 = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/[+/=]/g, (c) => ({ "+": "-", "/": "_", "=": "" })[c]!);
const raw = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
const join = (...parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
};
async function hkdf(salt: Uint8Array, ikm: Uint8Array, info: Uint8Array, length: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey("raw", ikm as BufferSource, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt: salt as BufferSource, info: info as BufferSource }, key, length * 8));
}

/** Only the push services browsers use: a subscription address must not make this server call anything else. */
export function pushHost(endpoint: string): boolean {
  let url: URL;
  try { url = new URL(endpoint); } catch { return false; }
  return url.protocol === "https:" && !url.port &&
    /(^|\.)(fcm\.googleapis\.com|push\.services\.mozilla\.com|web\.push\.apple\.com|notify\.windows\.com)$/.test(url.hostname);
}

export async function encrypt(sub: Subscription, message: string): Promise<Uint8Array> {
  const theirs = raw(sub.p256dh);
  const pair = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]) as CryptoKeyPair;
  const ours = new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey));
  const peer = await crypto.subtle.importKey("raw", theirs as BufferSource, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: peer }, pair.privateKey, 256));
  const ikm = await hkdf(raw(sub.auth), shared, join(enc.encode("WebPush: info\0"), theirs, ours), 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, enc.encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(salt, ikm, enc.encode("Content-Encoding: nonce\0"), 12);
  const key = await crypto.subtle.importKey("raw", cek as BufferSource, "AES-GCM", false, ["encrypt"]);
  const body = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce as BufferSource }, key, join(enc.encode(message), new Uint8Array([2])) as BufferSource));
  const size = new Uint8Array(4);
  new DataView(size.buffer).setUint32(0, 4096);
  return join(salt, size, new Uint8Array([ours.length]), ours, body);
}

export async function vapid(endpoint: string, publicKey: string, privateKey: string, contact: string, now = Date.now()): Promise<string> {
  const point = raw(publicKey);
  const key = await crypto.subtle.importKey("jwk", { kty: "EC", crv: "P-256", d: privateKey, x: b64(point.slice(1, 33)), y: b64(point.slice(33, 65)) },
    { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const part = (o: unknown) => b64(enc.encode(JSON.stringify(o)));
  const body = part({ typ: "JWT", alg: "ES256" }) + "." + part({ aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: contact });
  const signature = new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, enc.encode(body)));
  return `vapid t=${body}.${b64(signature)}, k=${publicKey}`;
}

/** Sends one notification. Returns false when the address is gone for good, so the caller deletes it. */
export async function send(sub: Subscription, message: Record<string, unknown>, keys: { public: string; private: string; contact: string }): Promise<boolean> {
  if (!pushHost(sub.endpoint)) return false;
  const response = await fetch(sub.endpoint, { method: "POST", redirect: "error", signal: AbortSignal.timeout(8000),
    headers: { "Content-Encoding": "aes128gcm", "Content-Type": "application/octet-stream", TTL: "3600", Urgency: "high",
      Authorization: await vapid(sub.endpoint, keys.public, keys.private, keys.contact) },
    body: await encrypt(sub, JSON.stringify(message)) as BodyInit });
  await response.body?.cancel();
  return ![404, 410].includes(response.status);
}

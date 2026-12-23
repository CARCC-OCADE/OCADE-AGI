// Prints a new VAPID key pair for push notifications. Store both as Edge Function secrets; never commit them.
const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign'])
const jwk = await crypto.subtle.exportKey('jwk', pair.privateKey)
const point = Buffer.from(await crypto.subtle.exportKey('raw', pair.publicKey)).toString('base64url')
console.log(`OCADE_VAPID_PUBLIC=${point}\nOCADE_VAPID_PRIVATE=${jwk.d}`)

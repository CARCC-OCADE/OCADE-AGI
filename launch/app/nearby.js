// "Cafés near me": the one time OCADE asks where the person is. The browser asks first; "no", or Deny on the Permissions
// page, sends the question without a place. The place is rounded to about a kilometre and kept in memory only.
const NEAR = /\b(near|around|close to) (me|here)\b|\bnear ?by\b|\bnearest\b|मेरे (पास|आस ?पास|नज़दीक)|नज़दीकी|আমার কাছে|அருகில்|దగ్గరలో|जवळ(चे|पास)|નજીક|ಹತ್ತಿರ|അടുത്തുള്ള|ਨੇੜੇ|قریب/i
const places = new Map() // message id -> the line that goes with it

export async function addPlace(message) {
  if (!NEAR.test(message.text) || !navigator.geolocation || JSON.parse(localStorage.getItem('ocade.denied') || '[]').includes('location')) return
  const at = await new Promise(done => {
    setTimeout(done, 10000) // the browser's own time limit does not run while its question is open: an ignored one would hold the message forever
    navigator.geolocation.getCurrentPosition(p => done(p.coords), () => done(null), { timeout: 8000, maximumAge: 600000 })
  })
  if (at) places.set(message.id, `\n\n[The person is near latitude ${at.latitude.toFixed(2)}, longitude ${at.longitude.toFixed(2)}, by their permission for this question.]`)
}
export const placeOf = message => places.get(message.id) || ''

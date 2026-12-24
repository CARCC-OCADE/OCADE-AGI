// Product: the thing itself, large and lit, one promise beside it. With a real picture, use DATA instead of the drawn bottle.
import { during, ease, write, note } from 'kit'
const ctx = document.getElementById('stage').getContext('2d')
const U = Math.min(W, H) / 100, tall = H > W * 1.2
window.DUR = 6
window.render = t => {
  ctx.globalAlpha = 1
  const back = ctx.createLinearGradient(0, 0, W, H)
  back.addColorStop(0, '#f3dfcf'); back.addColorStop(1, '#e2b99a')
  ctx.fillStyle = back; ctx.fillRect(0, 0, W, H)
  const cx = tall ? W / 2 : W * 0.7, cy = tall ? H * 0.64 : H * 0.54, come = during(t, 0, 1.4)
  // A soft round light behind it
  const glow = ctx.createRadialGradient(cx, cy, 0, cx, cy, 48 * U)
  glow.addColorStop(0, 'rgba(255,250,240,.95)'); glow.addColorStop(1, 'rgba(255,250,240,0)')
  ctx.fillStyle = glow; ctx.fillRect(0, 0, W, H)
  ctx.save()
  ctx.translate(cx, cy + (1 - come) * 14 * U)
  ctx.globalAlpha = 0.25 * come; ctx.fillStyle = '#5a2f17'
  ctx.beginPath(); ctx.ellipse(0, 33 * U, 17 * U, 2.6 * U, 0, 0, 7); ctx.fill()
  ctx.globalAlpha = come
  ctx.rotate(Math.sin(t * 0.8) * 0.02)
  bottle(t)
  ctx.restore()
  const say = during(t, 0.9, 0.8), more = during(t, 1.8, 0.7), x = 8 * U, w = tall ? W - 16 * U : W * 0.42, y = tall ? 9 * U : H * 0.26
  ctx.globalAlpha = say
  write(ctx, 'Keeps tea hot till evening', { x, y: y + (1 - say) * 3 * U, w, h: 32 * U, size: 11 * U, font: 'Instrument Serif', weight: 400, color: '#3a1d0d', lead: 1.05 })
  ctx.globalAlpha = more
  write(ctx, 'Steel inside, clay outside', { x, y: y + 36 * U, w, size: 4.6 * U, color: '#5a3825' })
}
function bottle(t) {
  const body = ctx.createLinearGradient(-13 * U, 0, 13 * U, 0)
  for (const [at, c] of [[0, '#7c3a1d'], [0.3, '#c96f43'], [0.45, '#e39a6d'], [0.7, '#b55a31'], [1, '#6d3118']]) body.addColorStop(at, c)
  ctx.fillStyle = body
  ctx.beginPath(); ctx.roundRect(-13 * U, -16 * U, 26 * U, 49 * U, [9 * U, 9 * U, 4 * U, 4 * U]); ctx.fill()
  ctx.fillStyle = '#2e2a27'; ctx.beginPath(); ctx.roundRect(-7.5 * U, -27 * U, 15 * U, 12 * U, 2 * U); ctx.fill()
  // Light that wanders over it
  ctx.save(); ctx.beginPath(); ctx.roundRect(-13 * U, -16 * U, 26 * U, 49 * U, [9 * U, 9 * U, 4 * U, 4 * U]); ctx.clip()
  const x = -30 * U + ease.both(Math.min(1, Math.max(0, (t - 2.4) / 1.6))) * 60 * U, g = ctx.createLinearGradient(x - 6 * U, 0, x + 6 * U, 0)
  g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(0.5, 'rgba(255,255,255,.45)'); g.addColorStop(1, 'rgba(255,255,255,0)')
  ctx.fillStyle = g; ctx.fillRect(x - 6 * U, -16 * U, 12 * U, 49 * U); ctx.restore()
}
window.SOUND = ac => { for (const [i, hz] of [220, 277.2, 329.6, 440].entries()) note(ac, ac.destination, { hz, at: 0.2 + i * 0.25, long: 4, loud: 0.13 }) }

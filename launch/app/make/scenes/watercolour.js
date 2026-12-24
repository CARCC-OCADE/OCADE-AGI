// Watercolour: washes of thin, uneven layers on rough paper, spreading as if wet.
import { during, chance, ease, write } from 'kit'
import { createNoise2D } from 'noise'
const ctx = document.getElementById('stage').getContext('2d'), wave = createNoise2D(() => 0.37)
const U = Math.min(W, H) / 100
window.DUR = 6
/** One wash: many see-through shapes with wandering edges, a little darker at the rim. */
function wash(n, x, y, r, color, p) {
  if (!p) return
  for (let k = 0; k < 9; k++) {
    ctx.beginPath()
    for (let a = 0; a <= 72; a++) {
      const f = (a / 72) * Math.PI * 2, d = r * p * (0.82 + 0.05 * k * 0.6 + 0.24 * wave(Math.cos(f) * 1.4 + n * 9 + k * 0.13, Math.sin(f) * 1.4 + k * 0.13))
      ctx.lineTo(x + Math.cos(f) * d * 1.15, y + Math.sin(f) * d)
    }
    ctx.closePath()
    ctx.globalAlpha = 0.09; ctx.fillStyle = color; ctx.fill()
    if (k > 6) { ctx.globalAlpha = 0.12; ctx.lineWidth = 0.35 * U; ctx.strokeStyle = color; ctx.stroke() }
  }
}
// The paper's grain is worked out once; it never changes.
const paper = new OffscreenCanvas(W, H), pg = paper.getContext('2d')
pg.fillStyle = '#fbf8f0'; pg.fillRect(0, 0, W, H)
for (let i = 0; i < (W * H) / 260; i++) { pg.fillStyle = chance(i) > 0.5 ? 'rgba(120,100,70,.05)' : 'rgba(255,255,255,.5)'; pg.fillRect(chance(i + 0.3) * W, chance(i + 0.7) * H, 2, 2) }
window.render = t => {
  ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'
  ctx.drawImage(paper, 0, 0)
  ctx.globalCompositeOperation = 'multiply'
  const spread = (from, long) => during(t, from, long, ease.out)
  wash(1, W * 0.5, H * 0.3, 40 * U, '#f2b48c', spread(0, 2.4))
  wash(2, W * 0.66, H * 0.3, 13 * U, '#e4572e', spread(0.6, 1.6))
  wash(3, W * 0.22, H * 0.62, 34 * U, '#7fa6c9', spread(0.9, 2.2))
  wash(4, W * 0.62, H * 0.68, 38 * U, '#5b86a8', spread(1.3, 2.2))
  wash(5, W * 0.95, H * 0.66, 30 * U, '#7fa6c9', spread(1.6, 2.2))
  // Birds, each a brush stroke
  for (let i = 0; i < 5; i++) {
    const p = during(t, 2 + i * 0.2, 0.6), x = W * 0.24 + i * 6 * U + t * U, y = H * 0.24 + ((i * 7) % 11) * U, s = (2.2 + (i % 3)) * U, flap = Math.sin(t * 5 + i) * 0.5 * U
    ctx.globalAlpha = 0.75 * p; ctx.strokeStyle = '#33475b'; ctx.lineWidth = 0.5 * U; ctx.lineCap = 'round'
    ctx.beginPath(); ctx.moveTo(x - s, y - flap); ctx.quadraticCurveTo(x - s * 0.4, y - s * 0.6, x, y); ctx.quadraticCurveTo(x + s * 0.4, y - s * 0.6, x + s, y - flap); ctx.stroke()
  }
  ctx.globalCompositeOperation = 'source-over'
  ctx.globalAlpha = during(t, 2.6, 1)
  write(ctx, 'Morning at the lake', { x: 8 * U, y: H - 21 * U, w: W - 16 * U, h: 14 * U, size: 11 * U, font: 'Caveat', color: '#22384c', align: 'center', middle: true })
}

// Clean explainer: one idea, three steps joined by a line that draws itself.
import { during, ease, write, note, mix } from 'kit'
const ctx = document.getElementById('stage').getContext('2d')
const U = Math.min(W, H) / 100, tall = H > W * 0.9
const STEPS = [['Collect', 'Rain runs off the roof'], ['Clean', 'Sand and gravel filter it'], ['Use', 'Water for the garden']]
window.DUR = 7
window.render = t => {
  ctx.globalAlpha = 1
  ctx.fillStyle = '#f7f8fa'; ctx.fillRect(0, 0, W, H)
  const title = during(t, 0.1, 0.7)
  ctx.globalAlpha = title
  write(ctx, 'How a rain tank works', { x: 8 * U, y: 8 * U + (1 - title) * 3 * U, w: W - 16 * U, h: 22 * U, size: 9 * U, weight: 650, color: '#1c2530' })
  const spot = i => (tall ? [20 * U, mix(H * 0.42, H * 0.84, i / 2)] : [mix(W * 0.2, W * 0.8, i / 2), H * 0.5])
  // The line grows from step to step.
  ctx.globalAlpha = 1; ctx.lineCap = 'round'; ctx.lineWidth = 0.9 * U; ctx.strokeStyle = '#2f6fed'
  for (let i = 0; i < 2; i++) {
    const p = during(t, 1.5 + i * 1.3, 0.8, ease.both), [a, b] = [spot(i), spot(i + 1)]
    if (p) { ctx.beginPath(); ctx.moveTo(...a); ctx.lineTo(mix(a[0], b[0], p), mix(a[1], b[1], p)); ctx.stroke() }
  }
  STEPS.forEach(([name, text], i) => {
    const p = during(t, 0.9 + i * 1.3, 0.6, ease.over), [x, y] = spot(i), r = 9 * U * p * (1 + 0.02 * Math.sin(t * 2 + i))
    if (!p) return
    ctx.globalAlpha = 1
    ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fillStyle = '#ffffff'; ctx.fill(); ctx.lineWidth = 0.9 * U; ctx.stroke()
    drawing(i, x, y, U * 0.42 * p, t)
    ctx.globalAlpha = during(t, 1.2 + i * 1.3, 0.5)
    const box = tall ? { x: x + 14 * U, w: W - x - 22 * U, align: 'left' } : { x: x - W * 0.13, w: W * 0.26, align: 'center' }, top = tall ? y - 8 * U : y + 13 * U
    write(ctx, name, { ...box, y: top, size: 6 * U, weight: 650, color: '#1c2530' })
    write(ctx, text, { ...box, y: top + 7.6 * U, size: 4 * U, color: '#4a5666' })
  })
}
/** A drop, a filter and a leaf from a few lines, 24 units wide. */
function drawing(i, x, y, s, t) {
  ctx.save(); ctx.translate(x, y + Math.sin(t * 2 + i) * s); ctx.scale(s, s)
  ctx.lineWidth = 2; ctx.lineJoin = 'round'; ctx.strokeStyle = ctx.fillStyle = '#2f6fed'
  ctx.stroke(new Path2D(['M0-10C5-3 7 0 7 4a7 7 0 0 1-14 0C-7 0-5-3 0-10z', 'M-10-8H10L3 1V9L-3 6V1z', 'M-8 8C-9-4 0-9 9-9 9 1 4 9-8 8zM-8 8L2-2'][i]))
  ctx.restore()
}
window.SOUND = ac => [330, 392, 494].forEach((hz, i) => note(ac, ac.destination, { hz, at: 0.9 + i * 1.3, long: 1.8, loud: 0.25, wave: 'triangle' }))

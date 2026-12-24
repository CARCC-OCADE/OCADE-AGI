// Title card: words only. They rise line by line behind an edge nobody sees, then rest.
import { during, ease, lines, note } from 'kit'
const ctx = document.getElementById('stage').getContext('2d')
const U = Math.min(W, H) / 100
const TITLE = 'The river that turned back', SMALL = 'A story in four parts'
window.DUR = 5
window.render = t => {
  ctx.globalAlpha = 1
  ctx.fillStyle = '#14213d'; ctx.fillRect(0, 0, W, H)
  const size = 14 * U, lead = size * 1.06
  ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic'
  ctx.font = `400 ${size}px "Instrument Serif"`
  const rows = lines(ctx, TITLE, W - 20 * U), top = (H - rows.length * lead) / 2 - 3 * U
  rows.forEach((row, i) => {
    const p = during(t, 0.3 + i * 0.22, 1, ease.out)
    ctx.save()
    ctx.beginPath(); ctx.rect(0, top + i * lead, W, lead * 1.12); ctx.clip()
    ctx.fillStyle = '#fdf6e3'
    if (p > 0) ctx.fillText(row, 10 * U, top + i * lead + size * 0.86 + (1 - p) * lead * 1.1)
    ctx.restore()
  })
  const p = during(t, 1.4, 0.9, ease.both), y = top + rows.length * lead + 5 * U
  ctx.fillStyle = '#fca311'; ctx.fillRect(10 * U, y, 22 * U * p, 0.7 * U)
  ctx.globalAlpha = during(t, 1.9, 0.7)
  ctx.font = `500 ${4.4 * U}px Inter`; ctx.fillStyle = '#c9d3e6'
  ctx.fillText(SMALL, 10 * U, y + 8 * U)
  // The whole card breathes: a faint light crosses it slowly.
  ctx.globalAlpha = 1
  const x = W * (0.2 + t * 0.12), g = ctx.createRadialGradient(x, H * 0.3, 0, x, H * 0.3, W * 0.5)
  g.addColorStop(0, 'rgba(252,163,17,.10)'); g.addColorStop(1, 'rgba(252,163,17,0)')
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H)
}
window.SOUND = ac => { note(ac, ac.destination, { hz: 110, at: 0.2, long: 4.5, loud: 0.3 }); note(ac, ac.destination, { hz: 164.8, at: 0.5, long: 4.2, loud: 0.2 }); note(ac, ac.destination, { hz: 659, at: 1.5, long: 2, loud: 0.08 }) }

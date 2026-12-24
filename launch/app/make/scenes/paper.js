// Paper: flat pieces cut by hand, lying on each other with small shadows, moving like a puppet show.
import { during, ease, chance, write, note } from 'kit'
const ctx = document.getElementById('stage').getContext('2d')
const U = Math.min(W, H) / 100
window.DUR = 6
/** A piece of paper: the shadow first, then the colour. `points` are joined with slightly crooked straight cuts. */
function piece(points, color, high = 1) {
  const p = new Path2D()
  points.forEach(([x, y], i) => p.lineTo(x + (chance(i + high) - 0.5) * 0.8 * U, y + (chance(i * 3 + high) - 0.5) * 0.8 * U))
  p.closePath()
  ctx.save(); ctx.shadowColor = 'rgba(40,20,10,.35)'; ctx.shadowBlur = 1.4 * U * high; ctx.shadowOffsetY = 0.7 * U * high
  ctx.fillStyle = color; ctx.fill(p); ctx.restore()
}
const round = (x, y, r, n = 14) => Array.from({ length: n }, (_, i) => [x + Math.cos((i / n) * 6.283) * r, y + Math.sin((i / n) * 6.283) * r])
const hills = (base, high, n, move) => [[-5 * U, H + 5 * U], ...Array.from({ length: n + 1 }, (_, i) => [(i / n) * (W + 20 * U) - 10 * U + move, base - high * (0.35 + 0.65 * chance(i + n))]), [W + 5 * U, H + 5 * U]]
window.render = t => {
  ctx.globalAlpha = 1
  ctx.fillStyle = '#f6c667'; ctx.fillRect(0, 0, W, H)
  const rise = during(t, 0.2, 1.6, ease.over), step = Math.floor(t * 8) / 8 // moved by hand, eight times a second
  piece(round(W * 0.72, H * 0.62 - rise * H * 0.28, 13 * U), '#fff3d6', 1.4)
  piece(round(W * 0.72, H * 0.62 - rise * H * 0.28, 9.5 * U), '#ef7b45', 0.7)
  piece(hills(H * 0.68 + (1 - during(t, 0, 0.9)) * 40 * U, 16 * U, 5, 0), '#7aa095', 1.2)
  piece(hills(H * 0.8 + (1 - during(t, 0.2, 0.9)) * 40 * U, 15 * U, 7, Math.sin(step) * 0.4 * U), '#40798c', 1.3)
  // The boat on the front wave
  const x = W * (0.12 + 0.09 * step), y = H * 0.84 + Math.sin(step * 2) * U, show = during(t, 0.8, 0.8, ease.over)
  ctx.save(); ctx.translate(x, y + (1 - show) * 40 * U); ctx.rotate(Math.sin(step * 2 + 1) * 0.06)
  piece([[-0.4 * U, -26 * U], [0.6 * U, -26 * U], [0.6 * U, -4 * U], [-0.4 * U, -4 * U]], '#6b3e26', 0.5)
  piece([[1.4 * U, -25 * U], [13 * U, -8 * U], [1.4 * U, -8 * U]], '#fff8ea'); piece([[-1.4 * U, -22 * U], [-1.4 * U, -8 * U], [-10 * U, -8 * U]], '#f7d9c4')
  piece([[-13 * U, -5 * U], [14 * U, -5 * U], [9 * U, 3 * U], [-9 * U, 3 * U]], '#d1495b'); ctx.restore()
  piece(hills(H * 0.95 + (1 - during(t, 0.4, 0.9)) * 40 * U, 9 * U, 11, Math.sin(step + 2) * U), '#0b3954', 1.6)
  ctx.globalAlpha = during(t, 1.6, 0.6)
  write(ctx, 'Small boat, big sea', { x: 8 * U, y: 7 * U, w: W * 0.62, h: 28 * U, size: 11 * U, weight: 800, color: '#0b3954', lead: 1.05 })
}
window.SOUND = ac => [262, 330, 392, 330, 294, 349, 440, 392].forEach((hz, i) => note(ac, ac.destination, { hz, at: 0.8 + i * 0.55, long: 0.7, loud: 0.22, wave: 'triangle' }))

// Social clip: made for a phone and for no sound. One strong line at a time, on the beat, in the middle where no button hides it.
import { during, ease, write, note, shown } from 'kit'
const ctx = document.getElementById('stage').getContext('2d')
const U = Math.min(W, H) / 100
const SAY = [['Your phone', '#ffffff', '#5a31f4'], ['sleeps better', '#1a1423', '#ffd23f'], ['outside the bedroom', '#ffffff', '#0a7d5a']]
const BEAT = 1.8
window.DUR = SAY.length * BEAT
window.render = t => {
  const i = Math.min(SAY.length - 1, Math.floor(t / BEAT)), s = t - i * BEAT, [text, ink, paper] = SAY[i]
  ctx.globalAlpha = 1
  ctx.fillStyle = i ? SAY[i - 1][2] : paper; ctx.fillRect(0, 0, W, H)
  // The new colour opens from the middle as a circle.
  ctx.fillStyle = paper; ctx.beginPath(); ctx.arc(W / 2, H / 2, Math.hypot(W, H) / 2 * (i ? during(s, 0, 0.45, ease.out) : 1), 0, 7); ctx.fill()
  // Rings beat behind the words
  ctx.strokeStyle = ink; ctx.lineWidth = 0.6 * U
  for (let k = 0; k < 3; k++) { const p = (s / BEAT + k / 3) % 1; ctx.globalAlpha = 0.18 * (1 - p); ctx.beginPath(); ctx.arc(W / 2, H / 2, p * 70 * U, 0, 7); ctx.stroke() }
  const come = during(s, 0.1, 0.35, ease.over)
  ctx.save()
  ctx.translate(W / 2, H / 2); ctx.scale(0.8 + 0.2 * come, 0.8 + 0.2 * come); ctx.rotate((1 - come) * -0.05)
  ctx.globalAlpha = Math.min(1, come) * (i < SAY.length - 1 ? shown(s, 0, BEAT, 0.12) : 1)
  write(ctx, text, { x: -W / 2 + 8 * U, y: -24 * U, w: W - 16 * U, h: 48 * U, size: 19 * U, weight: 850, color: ink, align: 'center', middle: true, lead: 1.02 })
  ctx.restore()
  // How far the clip is
  ctx.globalAlpha = 0.9; ctx.fillStyle = ink; ctx.fillRect(8 * U, H - 6 * U, (W - 16 * U) * (t / DUR), 1 * U)
}
window.SOUND = ac => SAY.forEach((_, i) => { for (let k = 0; k < 4; k++) note(ac, ac.destination, { hz: k % 2 ? 220 : 65, at: i * BEAT + (k * BEAT) / 4, long: 0.25, loud: k % 2 ? 0.1 : 0.5 }); note(ac, ac.destination, { hz: [440, 554, 659][i], at: i * BEAT + 0.1, long: 0.9, loud: 0.18, wave: 'triangle' }) })

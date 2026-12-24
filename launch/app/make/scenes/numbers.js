// A short film about one number: bars grow, the figure counts up, a soft chord underneath. Works in any shape of picture.
const ctx = document.getElementById('stage').getContext('2d')
const U = Math.min(W, H) / 100, tall = H > W * 0.9
const YEARS = [['2022', 18], ['2023', 31], ['2024', 47], ['2025', 74]]
const clamp = v => Math.max(0, Math.min(1, v))
const ease = v => 1 - (1 - clamp(v)) ** 4
const part = (t, from, long) => ease((t - from) / long)
const write = (text, x, y, size, color, weight = 500, align = 'left') => {
  ctx.font = `${weight} ${size}px Inter`; ctx.fillStyle = color; ctx.textAlign = align; ctx.textBaseline = 'alphabetic'
  ctx.fillText(text, x, y)
}
window.DUR = 6
window.render = t => {
  ctx.globalAlpha = 1
  ctx.fillStyle = '#f4f1ea'; ctx.fillRect(0, 0, W, H)
  const left = 8 * U, right = W - 8 * U, base = H - 16 * U, top = tall ? H * 0.5 : 20 * U
  const from = tall ? left : W * 0.52, step = (right - from) / YEARS.length
  // Title and figure
  const a = part(t, 0.2, 0.8)
  ctx.globalAlpha = a
  write('Trees planted', left, 18 * U + (1 - a) * 4 * U, 6 * U, '#4d5a50')
  ctx.globalAlpha = part(t, 0.7, 0.5)
  write(String(Math.round(74 * part(t, 0.8, 2.4))) + ' million', left, 32 * U, 12 * U, '#17231b', 700)
  ctx.globalAlpha = part(t, 3.4, 0.8)
  write('Four times as many as in 2022', left, 42 * U, 4.4 * U, '#4d5a50')
  // Bars
  YEARS.forEach(([year, n], i) => {
    const g = part(t, 0.8 + i * 0.35, 1.2), x = from + i * step + step * 0.14, w = step * 0.72, h = (base - top) * (n / 80) * g
    ctx.globalAlpha = 1
    ctx.fillStyle = i === 3 ? '#1f7a4a' : '#b9cdb8'
    ctx.beginPath(); ctx.roundRect(x, base - h, w, h, [1.2 * U, 1.2 * U, 0, 0]); ctx.fill()
    ctx.globalAlpha = clamp(g * 2 - 0.6)
    write(String(n), x + w / 2, base - h - 2 * U, 4.4 * U, '#17231b', 600, 'center')
    ctx.globalAlpha = part(t, 0.5 + i * 0.1, 0.5)
    write(year, x + w / 2, base + 6 * U, 4 * U, '#4d5a50', 500, 'center')
  })
  // Leaves drift up; each place comes from the time alone.
  for (let i = 0; i < 14; i++) {
    const p = (i * 0.618 + t * (0.05 + (i % 5) * 0.012)) % 1, x = ((i * 0.377) % 1) * W + Math.sin(t + i) * 2 * U
    ctx.globalAlpha = 0.35 * Math.sin(p * Math.PI) * clamp(6 - t)
    ctx.fillStyle = '#1f7a4a'
    ctx.save(); ctx.translate(x, H - p * H); ctx.rotate(t * 0.5 + i)
    ctx.beginPath(); ctx.ellipse(0, 0, 1.6 * U, 0.7 * U, 0, 0, 7); ctx.fill(); ctx.restore()
  }
  ctx.globalAlpha = 1
}
window.SOUND = ac => {
  const out = ac.createGain()
  out.gain.setValueAtTime(0, 0); out.gain.linearRampToValueAtTime(0.5, 0.4); out.gain.setValueAtTime(0.5, 5); out.gain.linearRampToValueAtTime(0, 6)
  out.connect(ac.destination)
  const tone = (hz, at, long, loud, type = 'sine') => {
    const o = ac.createOscillator(), g = ac.createGain()
    o.type = type; o.frequency.value = hz
    g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(loud, at + 0.02); g.gain.exponentialRampToValueAtTime(0.001, at + long)
    o.connect(g).connect(out); o.start(at); o.stop(at + long)
  }
  for (const [i, hz] of [196, 246.9, 293.7].entries()) tone(hz, 0.1 + i * 0.03, 5.8, 0.16)
  for (const [i, hz] of [392, 493.9, 587.3, 784].entries()) tone(hz, 0.9 + i * 0.35, 1.6, 0.3, 'triangle') // one note for each bar
}

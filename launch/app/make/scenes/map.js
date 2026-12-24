// Map: a quiet world, one route that draws itself, the places named when it reaches them.
import * as d3 from 'd3'
import { countries, borders } from 'world'
import { during, ease, write, note } from 'kit'
const ctx = document.getElementById('stage').getContext('2d')
const U = Math.min(W, H) / 100, tall = H > W * 0.9
const STOPS = [['Kochi', [76.3, 9.9], 'right'], ['Muscat', [58.4, 23.6], 'left'], ['Alexandria', [29.9, 31.2], 'above']]
const area = { type: 'MultiPoint', coordinates: tall ? [[14, -8], [100, 45]] : [[0, 0], [95, 42]] }
const map = d3.geoNaturalEarth1().rotate([-54, 0]).fitExtent([[4 * U, 24 * U], [W - 4 * U, H - 6 * U]], area), draw = d3.geoPath(map, ctx)
const legs = STOPS.slice(1).map((s, i) => d3.geoInterpolate(STOPS[i][1], s[1]))
window.DUR = 7
window.render = t => {
  ctx.globalAlpha = 1
  ctx.fillStyle = '#e6eef0'; ctx.fillRect(0, 0, W, H)
  ctx.beginPath(); draw(countries); ctx.fillStyle = '#fbfaf6'; ctx.fill()
  ctx.beginPath(); draw(borders); ctx.strokeStyle = '#c3cdd0'; ctx.lineWidth = 0.25 * U; ctx.stroke()
  ctx.lineWidth = 0.9 * U; ctx.lineCap = 'round'; ctx.strokeStyle = '#c1121f'
  legs.forEach((leg, i) => {
    const p = during(t, 1.2 + i * 1.9, 1.7, ease.both)
    if (!p) return
    const line = Array.from({ length: 41 }, (_, k) => leg((k / 40) * p))
    ctx.beginPath(); draw({ type: 'LineString', coordinates: line }); ctx.stroke()
    if (p < 1) { const [x, y] = map(line.at(-1)); ctx.beginPath(); ctx.arc(x, y, 1.6 * U, 0, 7); ctx.fillStyle = '#c1121f'; ctx.fill() }
  })
  STOPS.forEach(([name, place, side], i) => {
    const p = during(t, i ? 1 + i * 1.9 + 0.1 : 0.7, 0.5, ease.over), [x, y] = map(place)
    if (!p) return
    ctx.globalAlpha = 1
    const pulse = (t * 0.8 + i * 0.3) % 1
    ctx.globalAlpha = 0.35 * (1 - pulse); ctx.fillStyle = '#c1121f'; ctx.beginPath(); ctx.arc(x, y, (1.6 + pulse * 4) * U, 0, 7); ctx.fill()
    ctx.globalAlpha = 1; ctx.beginPath(); ctx.arc(x, y, 1.6 * U * p, 0, 7); ctx.fill()
    ctx.globalAlpha = Math.min(1, p)
    const box = { right: [x + 3.4 * U, y - 3 * U, 'left'], left: [x - 33.4 * U, y - 3 * U, 'right'], above: [x - 15 * U, y - 9 * U, 'center'] }[side]
    write(ctx, name, { x: box[0], y: box[1], w: 30 * U, size: 4.8 * U, weight: 650, color: '#1d2d35', align: box[2] })
  })
  // A strip of plain colour keeps the title clear of the map.
  ctx.globalAlpha = 1; ctx.fillStyle = '#e6eef0'; ctx.fillRect(0, 0, W, 20 * U)
  ctx.globalAlpha = during(t, 0.1, 0.7)
  write(ctx, 'The old pepper route', { x: 8 * U, y: 6 * U, w: W - 16 * U, h: 12 * U, size: 8.5 * U, weight: 700, color: '#1d2d35', middle: true })
}
window.SOUND = ac => [0.7, 3, 4.9].forEach((at, i) => { note(ac, ac.destination, { hz: [293.7, 370, 440][i], at, long: 2, loud: 0.25 }) })

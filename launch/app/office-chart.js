// Charts as SVG text: column, bar, line, area, pie, doughnut and scatter, from { labels, series }. Used by the
// spreadsheet (live charts), and by documents and slides (inserted as pictures).
export const CHARTS = { column: 'Column', bar: 'Bar', line: 'Line', area: 'Area', pie: 'Pie', doughnut: 'Doughnut', scatter: 'Scatter' }
const PALETTE = ['#2c67c5', '#e08a1e', '#2f9e6e', '#cf4b4b', '#7a5fc7', '#1f9aa3', '#c4578f', '#64748b']
const esc = s => String(s).replace(/[<>&"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' })[c])
const short = n => (Math.abs(n) >= 1e9 ? +(n / 1e9).toFixed(1) + 'B' : Math.abs(n) >= 1e6 ? +(n / 1e6).toFixed(1) + 'M' : Math.abs(n) >= 1e4 ? +(n / 1e3).toFixed(1) + 'k' : String(+n.toFixed(2)))

/** A "nice" axis from lo to hi: { min, max, step }. */
function axis(lo, hi) {
  if (lo === hi) { lo -= 1; hi += 1 }
  const span = hi - lo
  const raw = span / 5
  const mag = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 2.5, 5, 10].map(m => m * mag).find(s => s >= raw) || mag * 10
  return { min: Math.floor(lo / step) * step, max: Math.ceil(hi / step) * step, step }
}

export function chartSvg({ labels, series }, type = 'column', title = '', W = 600, H = 340, stack = '') {
  const head = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" font-family="system-ui, sans-serif" role="img" aria-label="${esc(title || CHARTS[type] + ' chart')}"><rect width="${W}" height="${H}" fill="#fff"/>`
  const top = title ? 36 : 14
  let body = title ? `<text x="${W / 2}" y="24" text-anchor="middle" font-size="16" font-weight="600" fill="#111">${esc(title)}</text>` : ''
  const legend = series.length > 1 || type === 'pie' || type === 'doughnut'
  const names = type === 'pie' || type === 'doughnut' ? labels : series.map(s => s.name)
  if (legend) body += names.slice(0, 12).map((n, i) => `<rect x="${W - 140}" y="${top + i * 18}" width="10" height="10" fill="${PALETTE[i % PALETTE.length]}"/><text x="${W - 124}" y="${top + 9 + i * 18}" font-size="11" fill="#333">${esc(String(n).slice(0, 18))}</text>`).join('')
  const right = legend ? 150 : 16
  if (type === 'pie' || type === 'doughnut') {
    const values = (series[0]?.values || []).map(v => Math.max(0, v))
    const total = values.reduce((a, b) => a + b, 0) || 1
    const cx = (W - right) / 2 + 10
    const cy = (H + top) / 2
    const r = Math.min(W - right - 40, H - top - 20) / 2
    let a = -Math.PI / 2
    body += values.map((v, i) => {
      const da = (v / total) * Math.PI * 2
      const x1 = cx + r * Math.cos(a)
      const y1 = cy + r * Math.sin(a)
      a += da
      const x2 = cx + r * Math.cos(a)
      const y2 = cy + r * Math.sin(a)
      const mid = a - da / 2
      const pct = Math.round((v / total) * 100)
      const path = da >= Math.PI * 2 - 1e-9 ? `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${PALETTE[i % PALETTE.length]}"/>` : `<path d="M${cx},${cy} L${x1},${y1} A${r},${r} 0 ${da > Math.PI ? 1 : 0} 1 ${x2},${y2} Z" fill="${PALETTE[i % PALETTE.length]}" stroke="#fff" stroke-width="1.5"><title>${esc(labels[i])}: ${v}</title></path>`
      return path + (pct >= 5 ? `<text x="${cx + r * 0.65 * Math.cos(mid)}" y="${cy + r * 0.65 * Math.sin(mid) + 4}" text-anchor="middle" font-size="12" fill="#fff" font-weight="600">${pct}%</text>` : '')
    }).join('')
    if (type === 'doughnut') body += `<circle cx="${cx}" cy="${cy}" r="${r * 0.55}" fill="#fff"/>`
    return head + body + '</svg>'
  }
  // Stacked: each series starts where the one before it ended; at 100% every item fills the whole height.
  const sums = labels.map((_, i) => series.reduce((a, s) => a + Math.abs(s.values[i] || 0), 0) || 1)
  const share = (v, i) => (stack === 'percentStacked' ? (v / sums[i]) * 100 : v)
  const upto = (j, i) => { const v = series[j].values[i] || 0; let base = 0; for (let k = 0; k < j; k++) { const x = series[k].values[i] || 0; if ((x < 0) === (v < 0)) base += share(x, i) } return base }
  const ends = stack ? series.flatMap((s, j) => s.values.map((v, i) => upto(j, i) + share(v, i))) : series.flatMap(s => s.values)
  const [low, high] = ends.reduce(([a, b], v) => [Math.min(a, v), Math.max(b, v)], [0, 0])
  const ax = stack === 'percentStacked' && low === 0 ? { min: 0, max: 100, step: 20 } : axis(low, high)
  const L = 56
  const B = H - 40
  const plotW = W - L - right
  const plotH = B - top - 6
  const horizontal = type === 'bar'
  const scale = v => (horizontal ? L + ((v - ax.min) / (ax.max - ax.min)) * plotW : B - ((v - ax.min) / (ax.max - ax.min)) * plotH)
  for (let v = ax.min; v <= ax.max + ax.step / 2; v += ax.step) {
    const p = scale(v)
    body += horizontal ? `<line x1="${p}" y1="${top}" x2="${p}" y2="${B}" stroke="#e5e7eb"/><text x="${p}" y="${B + 16}" text-anchor="middle" font-size="11" fill="#555">${short(v)}</text>`
      : `<line x1="${L}" y1="${p}" x2="${L + plotW}" y2="${p}" stroke="#e5e7eb"/><text x="${L - 6}" y="${p + 4}" text-anchor="end" font-size="11" fill="#555">${short(v)}</text>`
  }
  const n = labels.length || 1
  const band = (horizontal ? plotH : plotW) / n
  const every = Math.ceil(n / Math.max(1, Math.floor((horizontal ? plotH : plotW) / 60)))
  labels.forEach((l, i) => {
    if (i % every) return
    body += horizontal ? `<text x="${L - 6}" y="${top + band * (i + 0.5) + 4}" text-anchor="end" font-size="11" fill="#333">${esc(String(l).slice(0, 10))}</text>`
      : `<text x="${L + band * (i + 0.5)}" y="${B + 16}" text-anchor="middle" font-size="11" fill="#333">${esc(String(l).slice(0, 12))}</text>`
  })
  const zero = scale(0)
  if (type === 'column' || type === 'bar') {
    const k = series.length
    const gap = band * 0.2
    const w = (band - gap) / (stack ? 1 : k)
    series.forEach((s, j) => s.values.forEach((v, i) => {
      const at = (horizontal ? top : L) + band * i + gap / 2 + (stack ? 0 : w * j)
      const from = stack ? scale(upto(j, i)) : zero
      const p = stack ? scale(upto(j, i) + share(v, i)) : scale(v)
      body += horizontal ? `<rect x="${Math.min(from, p)}" y="${at}" width="${Math.abs(p - from)}" height="${w}" fill="${PALETTE[j % PALETTE.length]}"><title>${esc(labels[i])}: ${v}</title></rect>`
        : `<rect x="${at}" y="${Math.min(from, p)}" width="${w}" height="${Math.abs(p - from)}" fill="${PALETTE[j % PALETTE.length]}"><title>${esc(labels[i])}: ${v}</title></rect>`
    }))
  } else {
    series.forEach((s, j) => {
      const pts = s.values.map((v, i) => [L + band * (i + 0.5), scale(stack ? upto(j, i) + share(v, i) : v)])
      const color = PALETTE[j % PALETTE.length]
      if (type === 'area') body += `<path d="M${pts[0]?.[0] ?? L},${zero} ${pts.map(p => 'L' + p.join(',')).join(' ')} L${pts.at(-1)?.[0] ?? L},${zero} Z" fill="${color}" fill-opacity=".25"/>`
      if (type !== 'scatter') body += `<polyline points="${pts.map(p => p.join(',')).join(' ')}" fill="none" stroke="${color}" stroke-width="2.5"/>`
      body += pts.map((p, i) => `<circle cx="${p[0]}" cy="${p[1]}" r="${type === 'scatter' ? 4 : 3}" fill="${color}"><title>${esc(labels[i])}: ${s.values[i]}</title></circle>`).join('')
    })
  }
  body += horizontal ? `<line x1="${zero}" y1="${top}" x2="${zero}" y2="${B}" stroke="#9ca3af"/>` : `<line x1="${L}" y1="${zero}" x2="${L + plotW}" y2="${zero}" stroke="#9ca3af"/>`
  return head + body + '</svg>'
}

/** An SVG string as a PNG data URL (for documents, slides and downloads). */
export async function svgToPng(svg, scale = 2) {
  const img = new Image()
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)
  await img.decode()
  const c = document.createElement('canvas')
  c.width = img.width * scale
  c.height = img.height * scale
  const g = c.getContext('2d')
  g.scale(scale, scale)
  g.drawImage(img, 0, 0)
  return c.toDataURL('image/png')
}

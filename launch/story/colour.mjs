// One design, several colours: every colour is the emerald page with its hues turned by the same angle, in the styles (at build
// time), in the pictures and in the 3D world, so nothing has to be drawn twice.
export const HUES = { emerald: 0, ocean: 42, violet: 108, gold: -112 }

/** The matrix of CSS hue-rotate(), row by row. */
export function hueMatrix(degrees) {
  const a = (degrees * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a)
  return [
    [0.213 + c * 0.787 - s * 0.213, 0.715 - c * 0.715 - s * 0.715, 0.072 - c * 0.072 + s * 0.928],
    [0.213 - c * 0.213 + s * 0.143, 0.715 + c * 0.285 + s * 0.14, 0.072 - c * 0.072 - s * 0.283],
    [0.213 - c * 0.213 - s * 0.787, 0.715 - c * 0.715 + s * 0.715, 0.072 + c * 0.928 + s * 0.072]
  ]
}
/** The page's styles in another colour. */
export function turnCss(css, degrees) {
  if (!degrees) return css
  const m = hueMatrix(degrees)
  const turn = rgb => m.map(row => Math.max(0, Math.min(255, Math.round(row[0] * rgb[0] + row[1] * rgb[1] + row[2] * rgb[2]))))
  return css
    .replace(/#([0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})\b/gi, (all, hex) => {
      const full = hex.length < 5 ? [...hex].map(c => c + c).join('') : hex
      const [r, g, b] = [0, 2, 4].map(i => parseInt(full.slice(i, i + 2), 16))
      return '#' + turn([r, g, b]).map(v => v.toString(16).padStart(2, '0')).join('') + full.slice(6)
    })
    .replace(/rgba?\((\d+)[ ,]+(\d+)[ ,]+(\d+)/g, (all, r, g, b) => 'rgb(' + turn([+r, +g, +b]).join(' ')).replace(/(rgb\(\d+ \d+ \d+),/g, '$1 /')
    + `:is(.art,.room):not(.live){filter:hue-rotate(${degrees}deg)}`
}

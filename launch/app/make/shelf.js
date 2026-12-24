// The shelf: every library a scene may import, one row each. build.mjs makes one file per row from the pinned packages, the
// model reads `good` (one line for all of them) and gets `example` only for those it asks for, make.js loads them, and
// Settings → Help lists them with their licences.
//   entry    what the file holds, for the bundler      needs   other rows it stands on
// A row earns its place when scenes need it and the browser cannot do it alone. Left out after a look on 24 December 2026:
//   GSAP: its licence forbids tools that let people build animations without code.   Remotion: paid for companies.
//   PixiJS (286 KB) and Paper.js (126 KB): canvas, SVG and three.js cover them.     ECharts (383 KB): d3 covers it in 95 KB.
//   Mermaid (932 KB), KaTeX, lottie-web: they need a page and cannot be drawn into a picture directly.
//   Tone.js (83 KB): the browser's own Web Audio is enough for window.SOUND.        HyperFrames, Motion Canvas: whole programs.
export const SHELF = [
  { name: 'kit', version: 'own', licence: 'MIT', by: 'CARCC', home: 'https://ocade.in', entry: "export * from './app/make/kit.js'",
    good: 'motion curves, timing, text that wraps and fits its box, simple notes; use it in nearly every scene',
    example: `import { during, ease, path, shown, write, note, chance } from 'kit'
const ctx = document.getElementById('stage').getContext('2d')
window.DUR = 4
window.render = t => {
  ctx.globalAlpha = 1; ctx.fillStyle = '#101418'; ctx.fillRect(0, 0, W, H)
  const p = during(t, 0.2, 0.8, ease.over)              // 0 to 1, starting at 0.2 s, 0.8 s long
  ctx.globalAlpha = Math.min(1, p)
  write(ctx, 'A title of any length', { x: W * 0.1, y: H * 0.3 + (1 - p) * 40, w: W * 0.8, h: H * 0.4, size: H * 0.14, weight: 700, color: '#ffffff', align: 'center', middle: true })
}
window.SOUND = ac => note(ac, ac.destination, { hz: 392, at: 0.2, long: 2, loud: 0.3 })` },
  { name: 'three', version: '0.187.0', licence: 'MIT', by: 'three.js authors', home: 'https://threejs.org', entry: "export * from 'three'",
    good: '3D: shapes, light, shadow, materials, camera moves',
    example: `import * as THREE from 'three'
const r = new THREE.WebGLRenderer({ canvas: document.getElementById('stage'), antialias: true, preserveDrawingBuffer: true })
r.setSize(W, H, false)
const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(40, W / H, 0.1, 100)
scene.background = new THREE.Color('#e9e4da')
const box = new THREE.Mesh(new THREE.TorusKnotGeometry(1, 0.35, 160, 24), new THREE.MeshStandardMaterial({ color: '#d1495b', roughness: 0.4 }))
const sun = new THREE.DirectionalLight('#ffffff', 3); sun.position.set(3, 5, 4)
scene.add(box, sun, new THREE.HemisphereLight('#ffffff', '#8a7f70', 1.5))
window.DUR = 4
window.render = t => {
  box.rotation.set(t * 0.4, t * 0.9, 0)                  // from the time alone, never += 
  camera.position.set(0, 0.6, 6); camera.lookAt(0, 0, 0)
  r.render(scene, camera)
}` },
  { name: 'three/addons', version: '0.187.0', licence: 'MIT', by: 'three.js authors', home: 'https://threejs.org', needs: ['three'],
    good: 'more for three: rounded boxes, environment light, glow and other effects after drawing',
    example: `import * as THREE from 'three'
import { RoomEnvironment } from 'three/addons'
const r = new THREE.WebGLRenderer({ canvas: document.getElementById('stage'), antialias: true, preserveDrawingBuffer: true })
r.setSize(W, H, false)
const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(35, W / H, 0.1, 100)
scene.environment = new THREE.PMREMGenerator(r).fromScene(new RoomEnvironment(), 0.04).texture
scene.background = new THREE.Color('#20242c')
const ball = new THREE.Mesh(new THREE.SphereGeometry(1, 64, 32), new THREE.MeshPhysicalMaterial({ color: '#f2b84b', metalness: 0.9, roughness: 0.2 }))
scene.add(ball)
window.DUR = 3
window.render = t => { camera.position.set(Math.sin(t) * 5, 1, Math.cos(t) * 5); camera.lookAt(0, 0, 0); r.render(scene, camera) }` },
  { name: 'd3', version: '7.9.2', licence: 'ISC', by: 'Mike Bostock', home: 'https://d3js.org', entry: "export * from 'd3'",
    good: 'charts and data: scales, axes, lines, areas, pies, trees, chords, map projections',
    example: `import * as d3 from 'd3'
const ctx = document.getElementById('stage').getContext('2d')
const data = [4, 9, 7, 14, 18, 16, 25], m = Math.min(W, H) * 0.12
const x = d3.scaleLinear([0, data.length - 1], [m, W - m]), y = d3.scaleLinear([0, d3.max(data)], [H - m, m]).nice()
const line = d3.line((d, i) => x(i), d => y(d)).curve(d3.curveMonotoneX).context(ctx)
window.DUR = 3
window.render = t => {
  ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, W, H)
  ctx.save(); ctx.beginPath(); ctx.rect(0, 0, m + (W - 2 * m) * Math.min(1, t / 2), H); ctx.clip()
  ctx.beginPath(); line(data); ctx.lineWidth = m * 0.08; ctx.strokeStyle = '#2457a6'; ctx.stroke(); ctx.restore()
}` },
  // world.json: Natural Earth's countries with the borders as India draws them (ne_10m_admin_0_countries_ind, public domain),
  // simplified. OCADE is made in India, where a map with other borders can be an offence.
  { name: 'world', version: '3.1.0', licence: 'ISC', by: 'Mike Bostock (topojson-client); map by Natural Earth, public domain', home: 'https://www.naturalearthdata.com', packages: ['topojson-client'],
    entry: "import { feature, mesh, merge } from 'topojson-client'; import w from './app/make/world.json'; export const countries = feature(w, w.objects.countries); export const land = merge(w, w.objects.countries.geometries); export const borders = mesh(w, w.objects.countries, (a, b) => a !== b)",
    good: 'the map of the world: countries with their English names (very small ones are missing), land and borders; draw it with d3',
    example: `import * as d3 from 'd3'
import { countries, borders } from 'world'
const ctx = document.getElementById('stage').getContext('2d')
window.DUR = 4
window.render = t => {
  const globe = d3.geoOrthographic().rotate([-78 + (1 - Math.min(1, t / 2)) * 60, -20]).fitExtent([[W * 0.1, H * 0.1], [W * 0.9, H * 0.9]], { type: 'Sphere' }), draw = d3.geoPath(globe, ctx)
  ctx.fillStyle = '#0d1b2a'; ctx.fillRect(0, 0, W, H)
  ctx.beginPath(); draw({ type: 'Sphere' }); ctx.fillStyle = '#1b3a57'; ctx.fill()
  for (const c of countries.features) { ctx.beginPath(); draw(c); ctx.fillStyle = c.properties.name === 'India' ? '#f2a541' : '#7c9a92'; ctx.fill() }
  ctx.beginPath(); draw(borders); ctx.strokeStyle = '#0d1b2a'; ctx.lineWidth = 1; ctx.stroke()
}` },
  { name: 'rough', version: '4.6.6', licence: 'MIT', by: 'Preet Shihn', home: 'https://roughjs.com', packages: ['roughjs'], entry: "export { default } from 'roughjs'",
    good: 'a hand-drawn look for shapes, arrows and fills',
    example: `import rough from 'rough'
const canvas = document.getElementById('stage'), ctx = canvas.getContext('2d'), pen = rough.canvas(canvas)
window.DUR = 3
window.render = t => {
  ctx.fillStyle = '#fbf7ec'; ctx.fillRect(0, 0, W, H)
  const seed = 1 + Math.floor(t * 6)                     // the line trembles six times a second
  pen.rectangle(W * 0.2, H * 0.25, W * 0.6, H * 0.5, { seed, roughness: 2, strokeWidth: 4, stroke: '#26323b', fill: '#f4a259', fillStyle: 'hachure' })
}` },
  { name: 'matter', version: '0.20.0', licence: 'MIT', by: 'Liam Brummitt and contributors', home: 'https://brm.io/matter-js/', packages: ['matter-js'], entry: "export { default } from 'matter-js'",
    good: 'things that fall, bounce, roll and pile up',
    example: `import Matter from 'matter'
const ctx = document.getElementById('stage').getContext('2d'), { Engine, Bodies, Composite } = Matter
window.DUR = 4
// Physics needs the moment before: work the whole film out first, then render only reads it.
const engine = Engine.create(), balls = Array.from({ length: 24 }, (_, i) => Bodies.circle(W * (0.3 + ((i * 37) % 40) / 100), -i * H * 0.08, H * 0.05, { restitution: 0.5 }))
Composite.add(engine.world, [...balls, Bodies.rectangle(W / 2, H * 1.02, W * 2, H * 0.1, { isStatic: true }), Bodies.rectangle(-20, H / 2, 40, H * 6, { isStatic: true }), Bodies.rectangle(W + 20, H / 2, 40, H * 6, { isStatic: true })])
const film = Array.from({ length: window.DUR * 60 + 1 }, () => { Engine.update(engine, 1000 / 60); return balls.map(b => [b.position.x, b.position.y]) })
window.render = t => {
  ctx.fillStyle = '#f7f3e9'; ctx.fillRect(0, 0, W, H)
  film[Math.min(film.length - 1, Math.round(t * 60))].forEach(([x, y], i) => { ctx.beginPath(); ctx.arc(x, y, H * 0.05, 0, 7); ctx.fillStyle = ['#e4572e', '#17bebb', '#ffc914'][i % 3]; ctx.fill() })
}` },
  { name: 'noise', version: '4.0.3', licence: 'MIT', by: 'Jonas Wagner', home: 'https://github.com/jwagner/simplex-noise.js', packages: ['simplex-noise'], entry: "export * from 'simplex-noise'",
    good: 'soft natural randomness: clouds, water, paper, drifting',
    example: `import { createNoise3D } from 'noise'
const ctx = document.getElementById('stage').getContext('2d'), wave = createNoise3D(() => 0.5)
window.DUR = 4
window.render = t => {
  ctx.fillStyle = '#0b1026'; ctx.fillRect(0, 0, W, H)
  for (let k = 0; k < 24; k++) {
    ctx.beginPath()
    for (let x = 0; x <= W; x += 8) ctx.lineTo(x, H * (0.2 + k * 0.026) + wave(x / W * 2, k * 0.08, t * 0.3) * H * 0.12)
    ctx.strokeStyle = 'hsl(' + (190 + k * 4) + ' 80% 65%)'; ctx.lineWidth = 2; ctx.stroke()
  }
}` }
]
/** What the maker itself is built with; a scene does not see it. */
export const TOOLS = [
  { name: 'Mediabunny', version: '1.66.8', licence: 'MPL-2.0', by: 'Vanilagy and contributors', home: 'https://github.com/Vanilagy/mediabunny', packages: ['mediabunny'], good: 'writes and reads video files' },
  { name: 'Lezer JavaScript', version: '1.5.8', licence: 'MIT', by: 'Marijn Haverbeke and others', home: 'https://github.com/lezer-parser/javascript', packages: ['@lezer/javascript'], good: 'reads the code of a scene before it runs' }
]
export const fileOf = name => '/app-lib/' + name.replace('/', '-') + '.js'
/** For the model: every library in one line. */
export const catalogue = () => SHELF.map(l => `${l.name}: ${l.good}`).join('\n')
/** For the model: how to use the ones it asked for. */
export const howTo = names => SHELF.filter(l => names.includes(l.name)).map(l => `// ${l.name}\n${l.example}`).join('\n\n')
